// SPDX-License-Identifier: AGPL-3.0-only
// A measuring plan's parts side by side (CAPTURE.md Y92), from its history
// (plans.js): each dimension across the parts with its limits, a warning
// when it drifts towards one before a part fails, and from thirty parts on
// the capability figures, with how far each can be trusted.
//
// A part is known by its serial number, typed, scanned into the field or in
// its details file; without one each scan is a part, and counted. One
// measured again counts as it came out last. Only what was measured alike is
// one row of values: to the limits the plan has now, by the same datums, on
// the same CAD part. The others are counted and left out.
//
// Nothing here is surer than the values it stands on. Each value's ± (95 in
// 100) may be the same way on every part, the scanner's own error being one:
// it moves the mean, and with it Cpk; and few parts say little about the
// scatter. Both are in the figures' own range, and only a range wholly over
// or under what is asked is said to be capable or not.

import crypto from 'node:crypto'
import { csvOf } from './csv.js'

/** Parts from which Cp and Cpk are given, and the Cpk that is asked. */
export const ENOUGH = 30
export const CAPABLE = 1.33
/** Parts from which a drift can be told, and the last so many it is looked for in, each with Student's t one side in 10,000 for a straight line through them. */
const WINDOWS = [[8, 8.025], [12, 5.694], [18, 4.791], [27, 4.352]]
export const DRIFT_FROM = WINDOWS[0][0]
/** Of two neighbouring parts' difference, the scatter: 2/√π. */
const D2 = 1.128
const round = (v, d = 6) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null)
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]

/** What a run's values are read by, in a few letters (history.jsonl laid): its CAD part and its datums, or the best fit. Two runs with the same are one row of values. */
export const laidBy = (sha256, datums = null) => crypto.createHash('sha256').update(JSON.stringify([sha256 ?? null, datums])).digest('hex').slice(0, 12)

/** The parts of a history (newest first, as plans.history gives it), the first measured first: { no, number, line }, each as it came out last. again: runs a later one of the same part took the place of. */
export function partsIn(history) {
  const parts = new Map()
  let again = 0
  for (const l of history) {
    const key = l.serial ? `no ${l.serial.toLowerCase()}` : `job ${l.job}`
    if (parts.has(key)) again++
    else parts.set(key, l)
  }
  // The oldest first before they are sorted: two measured in the same millisecond stay in the order they came.
  const list = [...parts.values()].reverse().sort((a, b) => a.at.localeCompare(b.at)).map((line, i) => ({ no: i + 1, number: line.serial ?? null, line }))
  return { parts: list, again }
}

/** A straight line through values one part apart: { slope, se, now }, now its value at the last. */
function lineOf(y) {
  const n = y.length
  const mx = (n - 1) / 2
  const my = mean(y)
  let sxx = 0
  let sxy = 0
  for (let i = 0; i < n; i++) (sxx += (i - mx) ** 2), (sxy += (i - mx) * (y[i] - my))
  const slope = sxy / sxx
  const left = y.reduce((s, v, i) => s + (v - my - slope * (i - mx)) ** 2, 0)
  return { slope, se: Math.sqrt(left / (n - 2) / sxx), now: my + slope * mx }
}

/**
 * Whether the last values run towards a limit: { towards, perPart, over, from, to } — over the last so many parts, and
 * the limit (less a value's own ±, from where on a part can no longer be told) reached in from–to more; null where they
 * do not, or are too few to tell. A line is one only where it stands clear of the scatter, and near only where it gets
 * there within as many parts more as it was seen over: a slow one far from its limit is no warning.
 */
export function driftOf(values, { lower, upper, u = 0 }) {
  for (const [n, t] of WINDOWS) {
    if (values.length < n) break
    const { slope, se, now } = lineOf(values.slice(-n))
    if (!slope || Math.abs(slope) <= t * se) continue
    const limit = slope > 0 ? upper : lower
    if (!Number.isFinite(limit)) continue
    const room = Math.max(0, (limit - now) * Math.sign(slope) - u)
    const [s, e] = [Math.abs(slope), 2 * se]
    if (room / s > n) continue
    return { towards: slope > 0 ? 'upper' : 'lower', limit, perPart: round(slope), over: n, from: Math.floor(room / (s + e)), to: Math.ceil(room / (s - e)) }
  }
  return null
}

/**
 * Cp and Cpk, from the scatter between neighbouring parts (their moving range, as for parts measured one at a time), and
 * Ppk, from all of it, a drift too. Each with its range at 95 in 100: what so many parts can say of a scatter, and in
 * Cpk and Ppk the mean off by a value's own ±. A dimension with one limit has no Cp. verdict: Cpk and Ppk against CAPABLE,
 * 'untold' where a range has it within.
 */
export function capabilityOf(values, { lower, upper, u = 0 }) {
  if (values.length < ENOUGH) return null
  const n = values.length
  const m = mean(values)
  const all = Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1))
  const near = mean(values.slice(1).map((v, i) => Math.abs(v - values[i]))) / D2
  if (!(near > 0)) return null
  const room = Math.min(Number.isFinite(upper) ? upper - m : Infinity, Number.isFinite(lower) ? m - lower : Infinity)
  if (!Number.isFinite(room)) return null
  // The moving range says about 0.62 as much as the plain scatter of the same parts.
  const of = (sigma, know) => {
    const k = room / (3 * sigma)
    return { k, by: Math.hypot(1.96 * Math.sqrt(1 / (9 * n) + (k * k) / (2 * know)), u / (3 * sigma)) }
  }
  const cpk = of(near, 0.62 * (n - 1))
  const ppk = of(all, n - 1)
  const cp = Number.isFinite(lower) && Number.isFinite(upper) ? (upper - lower) / (6 * near) : null
  const cpBy = cp === null ? null : (1.96 * cp) / Math.sqrt(2 * 0.62 * (n - 1))
  // Both are asked: parts that drift or come in batches lie close to their neighbours, and Cpk alone would call them good.
  const [low, high] = [Math.min(cpk.k - cpk.by, ppk.k - ppk.by), Math.min(cpk.k + cpk.by, ppk.k + ppk.by)]
  return { cp: round(cp, 3), cpU: round(cpBy, 3), cpk: round(cpk.k, 3), cpkU: round(cpk.by, 3), ppk: round(ppk.k, 3), ppkU: round(ppk.by, 3), asked: CAPABLE, verdict: low >= CAPABLE ? 'in' : high < CAPABLE ? 'out' : 'untold' }
}

const limitsOf = (kind, x) => (kind === 'points' ? { lower: -x.tolMm, upper: x.tolMm } : { lower: x.lower ?? null, upper: x.upper ?? null })
const same = (a, b) => (a === null || a === undefined ? b === null || b === undefined : Number.isFinite(b) && Math.abs(a - b) < 1e-9)

/** What a plan measures that has a size to chart: its points' deviations and its sizes; a face's share within its tolerance is none. T: the part's tolerance, for a point with none of its own. */
const dimensionsOf = (plan) => [
  ...plan.measure.points.map((p) => ({ kind: 'points', id: p.id, name: p.name, of: 'deviation', nominal: 0, ...limitsOf('points', { tolMm: p.tolMm ?? plan.tolerance }) })),
  ...plan.measure.sizes.map((s) => ({ kind: 'sizes', id: s.id, name: s.name, of: s.kind, nominal: s.nominal ?? null, ...limitsOf('sizes', s) })),
]

/**
 * What runs of a plan (their lines, in the order asked) read of each of its dimensions: [{ …the dimension, readings: [{ of:
 * the line, value, u, verdict }], others, unread }]. Only what was measured alike is among them; others are counted.
 */
export function readingsOf(plan, lines) {
  const datums = plan.alignment?.how === 'datums' ? plan.alignment.datums : null
  const laid = laidBy(plan.part.sha256, datums)
  // A line from before it was written down: by best fit, as all were.
  const was = datums ? null : laid
  return dimensionsOf(plan).map((d) => {
    const readings = []
    let others = 0
    let unread = 0
    for (const line of lines) {
      const x = line.items?.find((i) => i.kind === d.kind && i.id === d.id)
      if (!x) continue
      const l = limitsOf(d.kind, x)
      if ((line.laid ?? was) !== laid || !same(l.lower, d.lower) || !same(l.upper, d.upper)) others++
      else if (!Number.isFinite(x.value)) unread++
      else readings.push({ of: line, value: x.value, u: x.u ?? null, verdict: x.verdict })
    }
    return { ...d, readings, others, unread }
  })
}

/** A plan's parts and its dimensions across them: { parts, again, enough, dimensions: [{ name, of, nominal, lower, upper, values: [{ no, value, u, verdict }], others, unread, drift, tooFew, capability, … }] }. */
export function chartsOf(plan, history) {
  const { parts, again } = partsIn(history)
  const noOf = new Map(parts.map((p) => [p.line, p.no]))
  const dimensions = readingsOf(plan, parts.map((p) => p.line)).map(({ readings, ...d }) => {
    const { others, unread } = d
    const values = readings.map(({ of, ...x }) => ({ no: noOf.get(of), ...x }))
    const v = values.map((x) => x.value)
    // A value with no ± of its own is not taken for a sure one: nothing is worked out from it.
    const us = values.map((x) => x.u)
    const known = us.every(Number.isFinite)
    const at = { lower: d.lower, upper: d.upper, u: known && us.length ? median(us) : 0 }
    // One out already is said by its own verdict.
    const drift = known && values.at(-1)?.verdict !== 'out' ? driftOf(v, at) : null
    const m = v.length ? mean(v) : null
    return { ...d, values, others, unread, mean: round(m), u: known && us.length ? round(at.u) : null, scatter: v.length > 1 ? round(Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1))) : null, drift, tooFew: v.length < DRIFT_FROM, capability: known ? capabilityOf(v, at) : null }
  })
  return { parts: parts.map(({ no, number, line }) => ({ no, number, at: line.at, scan: line.scan, job: line.job, error: line.error ?? null, pass: line.pass })), again, enough: ENOUGH, asked: CAPABLE, dimensions }
}

/** The drifts there are, by their dimension's name and way: what a run is said to have brought. */
export const driftsIn = (charts) => charts.dimensions.filter((d) => d.drift).map((d) => ({ id: d.id, name: d.name, ...d.drift }))

const RESULT = { in: 'pass', out: 'fail', untold: 'cannot be told', none: 'not measured' }
/** The lot as a CSV: what the plan is, a line a dimension with its figures, then a line a part with its values. */
export function lotCsv(plan, history) {
  const c = chartsOf(plan, history)
  const { parts } = partsIn(history)
  const rows = [['plan', plan.name], ['plan_rev', plan.rev], ['cad_part', plan.part.file], ...Object.entries(plan.fields ?? {}), ['parts', parts.length], ['units', 'mm, deg'], []]
  rows.push(['dimension', 'what', 'nominal', 'lower', 'upper', 'parts', 'left_out', 'not_read', 'mean', 'plus_minus', 'std_dev', 'min', 'max', 'cp', 'cp_plus_minus', 'cpk', 'cpk_plus_minus', 'ppk', 'ppk_plus_minus', `cpk_and_ppk_at_least_${CAPABLE}`, 'drift'])
  for (const d of c.dimensions) {
    const k = d.capability
    const v = d.values.map((x) => x.value)
    const drift = d.drift ? `towards the ${d.drift.towards} limit, ${d.drift.perPart} a part over the last ${d.drift.over}` : d.tooFew ? 'cannot be told' : 'none seen'
    rows.push([d.name, d.of, d.nominal, d.lower, d.upper, v.length, d.others, d.unread, d.mean, d.u, d.scatter, ...(v.length ? [Math.min(...v), Math.max(...v)] : ['', '']), k?.cp, k?.cpU, k?.cpk, k?.cpkU, k?.ppk, k?.ppkU, k ? { in: 'yes', out: 'no', untold: 'cannot be told' }[k.verdict] : 'cannot be told', drift])
  }
  const cols = [...c.dimensions, ...plan.measure.faces.map((f) => ({ kind: 'faces', id: f.id, name: f.name }))]
  rows.push([], ['part', 'number', 'when', 'scan', 'plan_rev', 'result', 'within_pct', ...cols.flatMap((d) => [d.kind === 'faces' ? `${d.name} within_pct` : d.name, `${d.name} ±`, `${d.name} result`])])
  for (const { no, number, line: l } of parts) {
    const item = (d) => l.items?.find((x) => x.kind === d.kind && x.id === d.id)
    rows.push([no, number, l.at, l.scan, l.rev, l.error ? 'not measured' : l.pass === true ? 'pass' : l.pass === false ? 'fail' : 'cannot be told', l.withinT, ...cols.flatMap((d) => [item(d)?.value, item(d)?.u, RESULT[item(d)?.verdict] ?? ''])])
  }
  return csvOf(rows)
}
