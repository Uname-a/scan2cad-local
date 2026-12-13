// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The bench's results as a text table: one run, or several side by side to
// compare models or changes on the same parts. Cost and time are written as
// the app's own comparison of two runs writes them (src/compare.js).

import { clock, money } from '../src/compare.js'

const pct = (x) => (x == null ? '—' : `${(100 * x).toFixed(1)} %`)
const mm = (x) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(3)}`)

function row(p) {
  const dims = p.dims ?? []
  const judged = dims.filter((d) => d.pass !== null)
  const ok = judged.filter((d) => d.pass).length
  const errs = dims.filter((d) => d.error !== null)
  const worst = errs.length ? errs.reduce((a, b) => (Math.abs(b.error) > Math.abs(a.error) ? b : a)) : null
  const missing = dims.filter((d) => d.measured === null).length
  const c = p.surface?.cover ?? {}
  const cover = p.surface ? [c.seen, c.hidden, c.missing].map((x) => (x == null ? '·' : pct(x))).join(' / ') : '—'
  return {
    status: p.status,
    sizes: judged.length ? `${ok}/${judged.length}${missing ? ` (${missing} not found)` : ''}` : '—',
    worst: worst ? `${mm(worst.error)} ${worst.name}` : '—',
    fit: pct(p.surface?.fit),
    cover,
    volume: p.surface?.volume?.error == null ? '—' : `${p.surface.volume.error >= 0 ? '+' : ''}${(100 * p.surface.volume.error).toFixed(2)} %`,
    cost: money(p.cost),
    time: clock(p.seconds),
  }
}

function render(head, rows) {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)))
  const line = (cells) => cells.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd()
  return [line(head), line(w.map((n) => '-'.repeat(n))), ...rows.map(line)].join('\n')
}

/**
 * Where each part's seconds went (the run's clock, src/runclock.js): every stage, the app's own calls to the engine
 * (within the stages), and with an AI model the seconds its answers were waited for and its tool calls took (within
 * "model"). Null where no part has a clock (results kept before 13 December 2026).
 */
export function times(runs) {
  const many = runs.length > 1
  const clocked = runs.flatMap((r) => r.parts).filter((p) => p.clock?.stages)
  if (!clocked.length) return null
  const stages = [...new Set(clocked.flatMap((p) => Object.keys(p.clock.stages)))]
  const model = clocked.some((p) => p.clock.modelling)
  const s = (x) => (Number.isFinite(x) ? x.toFixed(1) : '—')
  const head = [...(many ? ['Run'] : []), 'Part', ...stages, 'engine calls', ...(model ? ['model waited for', 'model tools'] : [])]
  const rows = []
  for (const part of [...new Set(runs.flatMap((r) => r.parts.map((p) => p.part)))]) {
    for (const run of runs) {
      const c = run.parts.find((x) => x.part === part)?.clock
      if (!c?.stages) continue
      rows.push([...(many ? [run.label] : []), part, ...stages.map((k) => s(c.stages[k])), s(c.engine?.seconds), ...(model ? [s(c.modelling?.thinking), s(c.modelling?.tools)] : [])])
    }
  }
  return render(head, rows)
}

/** One run, or several compared part by part. */
export function table(runs) {
  const many = runs.length > 1
  const head = [...(many ? ['Run'] : []), 'Part', 'Status', 'Sizes in tol', 'Worst size error', 'Fit', 'Cover seen / unseen / broken', 'Volume', 'Cost', 'Time']
  const parts = [...new Set(runs.flatMap((r) => r.parts.map((p) => p.part)))]
  const rows = []
  for (const part of parts) {
    for (const run of runs) {
      const p = run.parts.find((x) => x.part === part)
      if (!p) continue
      const r = row(p)
      rows.push([...(many ? [run.label] : []), part, r.status, r.sizes, r.worst, r.fit, r.cover, r.volume, r.cost, r.time])
    }
  }
  const out = [render(head, rows)]
  if (many) {
    const sum = runs.map((run) => {
      const dims = run.parts.flatMap((p) => p.dims ?? []).filter((d) => d.pass !== null)
      const cost = run.parts.reduce((s, p) => s + (p.cost?.usd ?? 0), 0)
      const secs = run.parts.reduce((s, p) => s + p.seconds, 0)
      return [run.label, run.model, `${dims.filter((d) => d.pass).length}/${dims.length}`, `$${cost.toFixed(2)}`, `${Math.round(secs / 60)} min`]
    })
    out.push('', render(['Run', 'Model', 'Sizes in tol', 'Cost', 'Time'], sum))
  } else {
    const off = runs[0].parts.flatMap((p) => (p.dims ?? []).filter((d) => d.pass === false || (d.measured === null && d.value !== null)).map((d) => `  ${p.part}: ${d.name} — ${d.value} wanted, ${d.measured === null ? 'not found on the model' : `${d.measured} measured (${mm(d.error)}, tolerance ±${d.tol})`}`))
    const unjudged = runs[0].parts.flatMap((p) => (p.dims ?? []).filter((d) => d.value === null).map((d) => `  ${p.part}: ${d.name} — ${d.measured ?? 'not found'} on the model (no measured value given)`))
    if (off.length) out.push('', 'Sizes outside tolerance:', ...off)
    if (unjudged.length) out.push('', 'Sizes to check against calipers:', ...unjudged)
  }
  const clocks = times(runs)
  if (clocks) out.push('', 'Seconds by stage:', clocks)
  return out.join('\n')
}
