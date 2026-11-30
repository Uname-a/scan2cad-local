// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Where each face of the part comes from: how much of it the scan backs.
// The part-side deviation readings (deviation-reference.ply) are spread
// evenly over the part's surface, each with the scan's distance or NaN where
// no scan is near; an even sample of them is probed for the face it lies on
// (reverse.body.probe), and each face is then
//   measured  — at least 80 % of it within ±T of the scan,
//   inferred  — under 20 % of it with any scan near (the model built it from
//               the part's own evidence: symmetry, repeats, the walls round it),
//   partial   — the rest: partly scanned, or scanned and off by more than T.
// Faces sum up per feature for the Features list and the report. What was
// left out of the scan (omitted) is listed beside it from the run's own
// records: the model's skipped regions, marker dots, areas marked to ignore.

import fs from 'node:fs'
import path from 'node:path'
import { deviationSampleApart } from './scanwork.js'

export const MEASURED = 0.8
export const INFERRED = 0.2
// The agent server cuts an answer past 40 000 characters (a probed point is
// about 225): 100 points a probe, and a probe cut short asked again in halves.
const PROBE_BATCH = 100

/** The folder Banana Scan saves a cut answer whole in, beside the project it has open (out/ during a change). */
export const ENGINE_WORK = 'banana-scan-work'

/**
 * A cut answer's file (saved whole by the engine in banana-scan-work), read and taken away: the file, then each folder
 * above it left empty, up to dir. A change left out/banana-scan-work behind, empty, among the part's files
 * (AUDIT-2026-11-30 R5). Only a file inside dir; never dir itself.
 */
export function dropWorkFile(file, dir) {
  const root = path.resolve(dir)
  const at = path.resolve(String(file ?? ''))
  if (!at.startsWith(root + path.sep)) return
  fs.rmSync(at, { force: true })
  for (let up = path.dirname(at); up.startsWith(root + path.sep); up = path.dirname(up)) {
    try {
      fs.rmdirSync(up)
    } catch {
      // Not empty (or gone): what is above it is not either.
      break
    }
  }
}

/** The engine's work folder in outDir gone when nothing is left in it: no empty folder among the part's files (R5). */
export function dropEmptyWork(outDir) {
  const work = path.join(outDir, ENGINE_WORK)
  const empty = (d) => {
    try {
      return fs.readdirSync(d, { withFileTypes: true }).every((e) => e.isDirectory() && empty(path.join(d, e.name)))
    } catch {
      return false
    }
  }
  if (empty(work)) fs.rmSync(work, { recursive: true, force: true })
}

/** Every step-th reading, up to max: indices into the readings. */
export function evenSample(count, max) {
  if (count <= max) return Array.from({ length: count }, (_, i) => i)
  const step = count / max
  return Array.from({ length: max }, (_, i) => Math.floor(i * step))
}

export function classOf({ n, seen, backed }) {
  if (!n) return 'unread'
  if (backed / n >= MEASURED) return 'measured'
  if (seen / n < INFERRED) return 'inferred'
  return 'partial'
}

/**
 * Faces and features from probed samples: samples [{ value, face: { key,
 * index, kind, feature } }], value the scan's distance or NaN. Faces with no
 * sample are not listed (too small for the sample to land on).
 */
export function tally(samples, T) {
  const faces = new Map()
  for (const s of samples) {
    if (!s.face) continue
    let f = faces.get(s.face.key)
    if (!f) faces.set(s.face.key, (f = { index: s.face.index, kind: s.face.kind, feature: s.face.feature ?? '?', n: 0, seen: 0, backed: 0 }))
    f.n++
    if (!Number.isNaN(s.value)) {
      f.seen++
      if (Math.abs(s.value) <= T) f.backed++
    }
  }
  const list = [...faces.values()].map((f) => ({ ...f, class: classOf(f) }))
  const features = new Map()
  for (const f of list) {
    let g = features.get(f.feature)
    if (!g) features.set(f.feature, (g = { feature: f.feature, faces: 0, measured: 0, partial: 0, inferred: 0, n: 0, seen: 0, backed: 0 }))
    g.faces++
    g[f.class]++
    g.n += f.n
    g.seen += f.seen
    g.backed += f.backed
  }
  const pct = (a, b) => (b ? Number(((100 * a) / b).toFixed(1)) : 0)
  const byFeature = [...features.values()].map((g) => ({
    feature: g.feature,
    faces: g.faces,
    measured: g.measured,
    partial: g.partial,
    inferred: g.inferred,
    // Shares of the feature's surface (the samples are spread evenly over it).
    backedPct: pct(g.backed, g.n),
    inferredPct: pct(g.n - g.seen, g.n),
  }))
  const n = list.reduce((a, f) => a + f.n, 0)
  const count = (c) => list.filter((f) => f.class === c).length
  return {
    samples: n,
    backedPct: pct(list.reduce((a, f) => a + f.backed, 0), n),
    inferredPct: pct(list.reduce((a, f) => a + f.n - f.seen, 0), n),
    faces: { measured: count('measured'), partial: count('partial'), inferred: count('inferred') },
    byFeature,
    list,
  }
}

/** What was left out of the scan, from the run's own records. */
export function omittedOf(result) {
  const out = []
  for (const s of result?.agent?.finish?.skipped ?? []) out.push({ what: s.region, why: s.reason })
  if (result?.markers?.length) out.push({ what: `${result.markers.length} marker dot${result.markers.length === 1 ? '' : 's'}`, why: 'tracking marks, not part of the part' })
  if (result?.clip) out.push({ what: 'the scan outside the box kept', why: 'cut away in Prepare the scan' })
  if (result?.marked?.points) out.push({ what: `${result.marked.points.toLocaleString('en')} of the scan's ${result.marked.of.toLocaleString('en')} points (${result.marked.sharePct} %)`, why: 'marked with the brush or lasso as not the part' })
  for (const h of result?.hints ?? []) if (h.kind === 'ignore' && h.used) out.push({ what: `the scan within ${h.radius} mm of (${h.point.map((v) => v.toFixed(1)).join(', ')})`, why: h.text ? `marked to ignore: ${h.text}` : 'marked to ignore' })
  return out
}

/**
 * The part's provenance, after the deviation readings are written: sampled,
 * probed, tallied, written to provenance.json. Null without part-side
 * readings or when the probe is refused.
 */
export async function partProvenance({ dir, T, result, tryCall, log = () => {}, max = 2500 }) {
  const file = path.join(dir, 'deviation-reference.ply')
  if (!fs.existsSync(file) || !(T > 0)) return null
  // Read and sampled in a worker (scanwork.js): the readings sampled, in order.
  let readings
  try {
    readings = await deviationSampleApart(file, max)
  } catch {
    return null
  }
  const picks = Array.from({ length: readings.values.length }, (_, j) => j)
  const samples = []
  const probe = async (chunk) => {
    const points = chunk.map((k) => [readings.positions[3 * k], readings.positions[3 * k + 1], readings.positions[3 * k + 2]].map((v) => Number(v.toFixed(4))))
    const r = await tryCall('reverse_body_probe', { points }, { quiet: true })
    // A cut answer is saved whole beside the part (out/banana-scan-work/): not the person's file, taken away, its
    // folder too once empty (dropWorkFile).
    if (r?.json?.truncated && typeof r.json.file === 'string') dropWorkFile(r.json.file, dir)
    if (r?.json?.truncated && chunk.length > 1) {
      const half = Math.ceil(chunk.length / 2)
      return (await probe(chunk.slice(0, half))) && probe(chunk.slice(half))
    }
    if (!Array.isArray(r?.json?.points) || r.json.points.length !== chunk.length) return false
    r.json.points.forEach((p, j) => {
      const face = p.face ? { key: `${p.body?.id ?? 0}/${p.face.index}`, index: p.face.index, kind: p.face.kind, feature: p.face.madeBy?.name } : null
      samples.push({ value: readings.values[chunk[j]], face })
    })
    return true
  }
  for (let i = 0; i < picks.length; i += PROBE_BATCH) {
    if (!(await probe(picks.slice(i, i + PROBE_BATCH)))) {
      log('Where the part comes from: the faces could not be read')
      return null
    }
  }
  const t = tally(samples, T)
  const omitted = omittedOf(result)
  fs.writeFileSync(path.join(dir, 'provenance.json'), JSON.stringify({ T, ...t, omitted }, null, 1))
  log(`Where the part comes from: ${t.backedPct} % of its surface within ±${T} mm of the scan, ${t.inferredPct} % with no scan near (inferred); faces ${t.faces.measured} measured, ${t.faces.partial} partial, ${t.faces.inferred} inferred`)
  const { list, ...summary } = t
  return { T, ...summary, omitted }
}
