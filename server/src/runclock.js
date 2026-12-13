// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A run's clock (GPU.md GP1): where its seconds went, kept in its result, so
// two runs compare on time stage by stage and a change meant to make a run
// faster is judged on the stage it was for. Before, the one clock was the
// run's whole time, and a log's gaps had the AI model's thinking in them.
//
// result.clock, seconds to a tenth:
//   stages     { open: 2.1, repair: 4, model: 812.3, … } — each stage of the
//              run (pipeline.js stage()), in the order it was first entered.
//   engine     { seconds, calls, tools: { deviation_measure: { calls, seconds }, … } }
//              — the app's own calls to the engine, in whichever stage.
//   modelling  { thinking, tools, calls, byTool: { reverse_feature_add: { calls, seconds }, … } }
//              — with an AI model, within "model": the seconds its answers
//              were waited for, and the seconds its tool calls took (the
//              checks the app makes on a call's answer among them). What is
//              left of the stage is the app's own work round them.
// A run picked up from its checkpoint goes on counting from what it had.

const tenth = (ms) => Math.round(ms / 100) / 10
const msOf = (seconds) => (Number.isFinite(seconds) ? seconds * 1000 : 0)

/** { name: { calls, seconds } } as { name: { calls, ms } }, and back. */
const toolsMs = (tools) => Object.fromEntries(Object.entries(tools ?? {}).map(([k, v]) => [k, { calls: v?.calls ?? 0, ms: msOf(v?.seconds) }]))
const toolsSeconds = (tools) => Object.fromEntries(Object.entries(tools).map(([k, v]) => [k, { calls: v.calls, seconds: tenth(v.ms) }]))
const sum = (tools, key) => Object.values(tools).reduce((s, v) => s + v[key], 0)

function count(tools, name, ms) {
  const t = (tools[name] ??= { calls: 0, ms: 0 })
  t.calls++
  t.ms += ms
}

/**
 * The clock of one AI model's run of turns (agent.js): the time its answers
 * were waited for, and each tool call's. snapshot() is what it has so far, in
 * milliseconds, for runClock's agent().
 */
export function agentClock({ now = Date.now, onChange = () => {} } = {}) {
  const c = { thinking: 0, tools: 0, byTool: {} }
  const snapshot = () => structuredClone(c)
  return {
    snapshot,
    /** fn awaited, its time counted as the model's. */
    async thinking(fn) {
      const t0 = now()
      try {
        return await fn()
      } finally {
        c.thinking += now() - t0
        onChange(snapshot())
      }
    },
    /** A tool call that took ms. */
    tool(name, ms) {
      c.tools += ms
      count(c.byTool, name, ms)
      onChange(snapshot())
    },
  }
}

/** The clock of a run, written into result.clock as it goes. */
export function runClock(result, { now = Date.now } = {}) {
  let stages = {}
  let engine = {}
  let modelling = null
  let open = null
  let t0 = 0

  const write = () => {
    result.clock = {
      stages: Object.fromEntries(Object.entries(stages).map(([k, ms]) => [k, tenth(ms)])),
      engine: { seconds: tenth(sum(engine, 'ms')), calls: sum(engine, 'calls'), tools: toolsSeconds(engine) },
      ...(modelling ? { modelling: { thinking: tenth(modelling.thinking), tools: tenth(modelling.tools), calls: sum(modelling.byTool, 'calls'), byTool: toolsSeconds(modelling.byTool) } } : {}),
    }
  }
  /** The open stage's time so far, counted. */
  const settle = () => {
    if (open === null) return
    const t = now()
    stages[open] = (stages[open] ?? 0) + (t - t0)
    t0 = t
  }

  return {
    /** What a run cut short had counted (its checkpoint's result.clock): this run adds to it. */
    from(clock) {
      stages = Object.fromEntries(Object.entries(clock?.stages ?? {}).map(([k, s]) => [k, msOf(s)]))
      engine = toolsMs(clock?.engine?.tools)
      const m = clock?.modelling
      modelling = m ? { thinking: msOf(m.thinking), tools: msOf(m.tools), byTool: toolsMs(m.byTool) } : null
      write()
    },
    /** A stage begins, the one before it ends. The same stage named again (its progress told) goes on. */
    stage(name) {
      settle()
      if (open !== name) {
        open = name
        t0 = now()
        stages[name] ??= 0
      }
      write()
    },
    /** One of the app's own calls to the engine, timed whether it answers or throws. */
    async engine(tool, fn) {
      const t = now()
      try {
        return await fn()
      } finally {
        count(engine, tool, now() - t)
        settle()
        write()
      }
    },
    /** For one run of an AI model's turns: a function taking its clock so far (agentClock snapshot), added to what was counted before it. */
    agent() {
      const before = modelling ?? { thinking: 0, tools: 0, byTool: {} }
      return (snap) => {
        const byTool = structuredClone(before.byTool)
        for (const [k, v] of Object.entries(snap.byTool ?? {})) {
          const t = (byTool[k] ??= { calls: 0, ms: 0 })
          t.calls += v.calls
          t.ms += v.ms
        }
        modelling = { thinking: before.thinking + (snap.thinking ?? 0), tools: before.tools + (snap.tools ?? 0), byTool }
        settle()
        write()
      }
    },
    /** The run is over: the last stage ends. */
    stop() {
      settle()
      open = null
      write()
    },
  }
}

/** The stages of a clock with their seconds, longest first; the tools of one of its lists likewise. */
export const longest = (map, key = (v) => v) => Object.entries(map ?? {}).sort((a, b) => key(b[1]) - key(a[1]))

/**
 * A run that failed or was cancelled writes no result: where its seconds went, for the log (which stays English).
 * Null for a run that ended within a second, which has nothing to say.
 */
export function stoppedWords(clock) {
  const stages = longest(clock?.stages).filter(([, s]) => s >= 0.1)
  if (stages.reduce((sum, [, s]) => sum + s, 0) < 1) return null
  const tools = longest(clock.engine?.tools, (v) => v.seconds).filter(([, v]) => v.seconds >= 0.1).slice(0, 5)
  const engine = tools.length ? `; ${clock.engine.seconds} s of it in the app's calls to the engine (${tools.map(([k, v]) => `${k} ${v.seconds} s ×${v.calls}`).join(', ')})` : ''
  const m = clock.modelling
  const model = m ? `; the AI model waited for ${m.thinking} s, its tool calls ${m.tools} s` : ''
  return `Time until the run stopped: ${stages.map(([k, s]) => `${k} ${s} s`).join(', ')}${engine}${model}`
}
