// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Two runs of a part side by side (AUDIT F5): the score, the deviation, the
// cost and the time of each, and which is better at each, as the bench
// compares runs of its parts (bench/table.js, which shares the money and
// clock forms below). A run here is a job: "Run again with…" makes the
// second beside the first (jobs.js runAgain).

/** Dollars as the bench writes them: "≥" when a call's cost was not told, $0 when there was none. */
export function money(cost) {
  if (!cost) return '$0'
  return `${cost.known ? '' : '≥'}$${Number(cost.usd ?? 0).toFixed(2)}`
}

/** A run's time as m:ss. */
export function clock(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const num = (x) => (Number.isFinite(x) ? x : null)
/** A volume of the review, mm³: the engine gives { volume, share } (reverse_body_review's volume.missing / .excess); a bare number is taken as it is (AUDIT-2026-11-30 V11). */
const volumeOf = (v) => num(v && typeof v === 'object' ? v.volume : v)

/** What a run did, from its job record and its result.json. */
export function runFacts(job, result) {
  const r = result ?? {}
  const usage = r.agent?.usage ?? null
  const t0 = Date.parse(r.started)
  // A change made later moves the finish, not the start: how long the run took is not told any more.
  const t1 = r.edits?.length || r.reverted ? NaN : Date.parse(r.finished)
  return {
    id: job.id,
    name: job.name,
    status: job.status,
    route: r.route ?? null,
    model: r.agent?.model ?? (r.route === 'profile' ? null : (job.llm?.model ?? null)),
    builtIn: r.route === 'profile',
    T: num(r.tolerance?.T),
    withinT: num(r.review?.withinT),
    rms: num(r.review?.rms),
    p95: num(r.review?.p95),
    missing: volumeOf(r.review?.missing),
    excess: volumeOf(r.review?.excess),
    cost: usage ? { usd: usage.cost ?? 0, known: usage.costKnown !== false } : null,
    seconds: Number.isFinite(t0) && Number.isFinite(t1) ? (t1 - t0) / 1000 : null,
    turns: usage?.turns ?? 0,
    warnings: (r.warnings ?? []).length,
    watertight: r.stl?.manifold ?? null,
    finished: r.finished ?? job.finished ?? null,
  }
}

/** The rows compared: each figure, and which run is better at it (higher or lower wins), or null for a tie or unknown. */
const ROWS = [
  { key: 'withinT', better: 'high' },
  { key: 'rms', better: 'low' },
  { key: 'p95', better: 'low' },
  { key: 'missing', better: 'low' },
  { key: 'excess', better: 'low' },
  { key: 'cost', better: 'low', value: (f) => (f.cost ? f.cost.usd : 0) },
  { key: 'seconds', better: 'low' },
  { key: 'warnings', better: 'low' },
]

/**
 * Two runs compared: { runs: [a, b] (runFacts), rows: [{ key, a, b, better: 'a' | 'b' | null }], sameT }.
 * Scores held to different tolerances are not compared (better null), and sameT says so.
 */
export function compareRuns(a, b) {
  const sameT = a.T !== null && a.T === b.T
  const rows = ROWS.map(({ key, better, value }) => {
    const va = value ? value(a) : a[key]
    const vb = value ? value(b) : b[key]
    let win = null
    const scored = ['withinT', 'rms', 'p95'].includes(key)
    if (va !== null && vb !== null && va !== vb && (!scored || sameT)) win = (better === 'high' ? va > vb : va < vb) ? 'a' : 'b'
    return { key, a: va, b: vb, better: win }
  })
  return { runs: [a, b], rows, sameT }
}
