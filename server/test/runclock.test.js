// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A run's clock (runclock.js, GPU.md GP1): each stage's seconds, the app's own engine calls, and within the modelling
// the AI model's time apart from its tool calls' — in the result, the report and the bench's table.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentClock, longest, runClock, stoppedWords } from '../src/runclock.js'
import { renderReport } from '../src/report.js'
import { table, times } from '../bench/table.js'

/** A clock the test moves by hand, in milliseconds. */
function hand() {
  let t = 1000
  return { now: () => t, pass: (ms) => (t += ms) }
}

test('each stage has its seconds, a stage named again goes on, and the last ends at stop', () => {
  const h = hand()
  const result = {}
  const clock = runClock(result, { now: h.now })
  clock.stage('open')
  h.pass(2100)
  clock.stage('model')
  h.pass(30000)
  // The progress told: the same stage, still open.
  clock.stage('model')
  assert.equal(result.clock.stages.model, 30)
  h.pass(12340)
  clock.stage('export')
  h.pass(940)
  clock.stop()
  assert.deepEqual(result.clock.stages, { open: 2.1, model: 42.3, export: 0.9 })
  assert.deepEqual(Object.keys(result.clock.stages), ['open', 'model', 'export'])
  // Stopped: time passing after it is no stage's.
  h.pass(5000)
  clock.stop()
  assert.equal(result.clock.stages.export, 0.9)
  assert.equal(result.clock.modelling, undefined)
})

test("the app's own engine calls are counted by tool, a call that throws too", async () => {
  const h = hand()
  const result = {}
  const clock = runClock(result, { now: h.now })
  clock.stage('verify')
  const answer = await clock.engine('deviation_measure', async () => {
    h.pass(5200)
    return 'readings'
  })
  assert.equal(answer, 'readings')
  await clock.engine('view_render', async () => h.pass(800))
  await assert.rejects(
    clock.engine('deviation_measure', async () => {
      h.pass(1000)
      throw new Error('refused')
    }),
    /refused/,
  )
  assert.deepEqual(result.clock.engine, { seconds: 7, calls: 3, tools: { deviation_measure: { calls: 2, seconds: 6.2 }, view_render: { calls: 1, seconds: 0.8 } } })
  // The open stage's seconds are in the result while it runs: a checkpoint saved now has them.
  assert.equal(result.clock.stages.verify, 7)
})

test("the model's waits and its tool calls, each told as it is counted", async () => {
  const h = hand()
  const result = {}
  const clock = runClock(result, { now: h.now })
  clock.stage('model')
  const agent = agentClock({ now: h.now, onChange: clock.agent() })
  await agent.thinking(async () => h.pass(20000))
  agent.tool('reverse_feature_add', 1500)
  agent.tool('batch', 4000)
  agent.tool('reverse_feature_add', 500)
  // A wait that fails (the provider down) is still the model's time.
  await assert.rejects(agent.thinking(async () => {
    h.pass(3000)
    throw new Error('overloaded')
  }))
  assert.deepEqual(result.clock.modelling, { thinking: 23, tools: 6, calls: 3, byTool: { reverse_feature_add: { calls: 2, seconds: 2 }, batch: { calls: 1, seconds: 4 } } })
  assert.deepEqual(longest(result.clock.modelling.byTool, (v) => v.seconds).map(([k]) => k), ['batch', 'reverse_feature_add'])
})

test('a run picked up from its checkpoint goes on counting from what it had', async () => {
  const h = hand()
  const first = {}
  const a = runClock(first, { now: h.now })
  a.stage('open')
  h.pass(3000)
  a.stage('model')
  await a.engine('scan_qa', async () => h.pass(2000))
  const told = a.agent()
  told({ thinking: 10000, tools: 4000, byTool: { element_fit: { calls: 2, ms: 4000 } } })
  h.pass(14000)
  a.stage('model')
  // The checkpoint is the result as it stands; the run is cut short here.
  const saved = structuredClone(first)

  const result = { ...saved }
  const b = runClock(result, { now: h.now })
  b.from(saved.clock)
  b.stage('open')
  h.pass(1000)
  b.stage('model')
  b.agent()({ thinking: 5000, tools: 1000, byTool: { element_fit: { calls: 1, ms: 600 }, finish: { calls: 1, ms: 400 } } })
  h.pass(6000)
  b.stop()
  assert.deepEqual(result.clock.stages, { open: 4, model: 22 })
  assert.deepEqual(result.clock.engine, { seconds: 2, calls: 1, tools: { scan_qa: { calls: 1, seconds: 2 } } })
  assert.deepEqual(result.clock.modelling, { thinking: 15, tools: 5, calls: 4, byTool: { element_fit: { calls: 3, seconds: 4.6 }, finish: { calls: 1, seconds: 0.4 } } })
})

const CLOCK = {
  stages: { open: 2.1, repair: 4, model: 812.3, export: 12, verify: 9.9 },
  engine: { seconds: 31.4, calls: 9, tools: { deviation_measure: { calls: 2, seconds: 20.5 }, view_render: { calls: 6, seconds: 9 }, export_step: { calls: 1, seconds: 1.9 } } },
  modelling: { thinking: 600, tools: 190.2, calls: 41, byTool: { reverse_body_review: { calls: 12, seconds: 80 }, reverse_feature_add: { calls: 29, seconds: 110.2 } } },
}

test('the report says where the time went, and says nothing of a run with no clock', () => {
  const R = { name: 'plate', status: 'done', route: 'agent', scanFile: 'plate.stl', finished: '2026-12-13', scan: { triangles: 100, size: 20 }, tolerance: { T: 0.1, why: 'given' }, warnings: [] }
  const md = renderReport({ ...R, clock: CLOCK })
  assert.match(md, /## Time\n\n\| Step \| Time \|\n\|---\|---\|\n\| opening the scan \| 2\.1 s \|/)
  assert.match(md, /\| modelling \| 13:32 \|/)
  assert.match(md, /Of the modelling, 10:00 was spent waiting for the AI model and 3:10 in its tool calls\./)
  assert.match(md, /Its longest tool calls: reverse_feature_add 1:50 \(29×\), reverse_body_review 1:20 \(12×\)\./)
  assert.match(md, /The app itself called the engine for 31\.4 s\. The longest: deviation_measure 20\.5 s \(2×\), view_render 9 s \(6×\), export_step 1\.9 s \(1×\)\./)
  assert.ok(md.indexOf('## Time') < md.indexOf('## Files'))
  // The built-in route: no model, so no line of its time.
  const builtIn = renderReport({ ...R, route: 'profile', clock: { stages: CLOCK.stages, engine: CLOCK.engine } })
  assert.match(builtIn, /## Time/)
  assert.doesNotMatch(builtIn, /waiting for the AI model/)
  assert.doesNotMatch(renderReport(R), /## Time/)
  // In another language the heading and the steps are its own.
  const de = renderReport({ ...R, clock: CLOCK }, { lang: 'de' })
  assert.match(de, /## Zeit/)
  assert.doesNotMatch(de, /opening the scan|waiting for the AI model|\{\w+\}/)
})

test("the bench's table has the seconds by stage, for the parts that have a clock", () => {
  const part = (name, clock) => ({ part: name, status: 'done', seconds: 125, cost: null, dims: [], surface: null, clock })
  assert.equal(times([{ label: 'a', model: 'built-in', parts: [part('plate', null)] }]), null)
  assert.doesNotMatch(table([{ label: 'a', model: 'built-in', parts: [part('plate', null)] }]), /Seconds by stage/)
  const one = table([{ label: 'a', model: 'x', parts: [part('plate', CLOCK), part('old', null)] }])
  assert.match(one, /Seconds by stage:\nPart\s+open\s+repair\s+model\s+export\s+verify\s+engine calls\s+model waited for\s+model tools\n/)
  assert.match(one, /plate\s+2\.1\s+4\.0\s+812\.3\s+12\.0\s+9\.9\s+31\.4\s+600\.0\s+190\.2/)
  // Two runs side by side: a stage one of them did not have is a dash.
  const builtIn = { stages: { open: 1.5, wrap: 3, model: 20 }, engine: { seconds: 10, calls: 4, tools: {} } }
  const two = times([{ label: 'a', model: 'x', parts: [part('plate', CLOCK)] }, { label: 'b', model: 'built-in', parts: [part('plate', builtIn)] }])
  assert.match(two, /Run\s+Part\s+open\s+repair\s+model\s+export\s+verify\s+wrap\s+engine calls/)
  assert.match(two, /b\s+plate\s+1\.5\s+—\s+20\.0\s+—\s+—\s+3\.0\s+10\.0\s+—\s+—/)
})

test('a run stopped with no result says in the log where its seconds went', () => {
  const h = hand()
  const result = {}
  const clock = runClock(result, { now: h.now })
  clock.stage('open')
  h.pass(12000)
  clock.stage('repair')
  return clock
    .engine('mesh_fill_holes', async () => h.pass(1112000))
    .then(() => clock.engine('scan_qa', async () => h.pass(40)))
    .then(() => {
      clock.stop()
      assert.equal(stoppedWords(result.clock), "Time until the run stopped: repair 1112 s, open 12 s; 1112 s of it in the app's calls to the engine (mesh_fill_holes 1112 s ×1)")
      assert.match(stoppedWords({ ...CLOCK }), /; the AI model waited for 600 s, its tool calls 190\.2 s$/)
      // Ended at once (a key refused, a file not found): nothing to say.
      assert.equal(stoppedWords({ stages: { ingest: 0.2 }, engine: { seconds: 0, calls: 0, tools: {} } }), null)
      assert.equal(stoppedWords(undefined), null)
    })
})
