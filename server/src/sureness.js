// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// How sure the scan itself is (CAPTURE.md Y20). A cloud fused here from a
// scanner's saved frames (capture/fuse.js, Y19) keeps, for each point, how
// many frames saw it and how far their points scattered along its normal. A
// cleanup keeps both (cloud/clean.js writePly). Read here:
// - the scan's own scatter, over the points two frames or more saw: the
//   tolerance reading takes it instead of a guess from the mesh's roughness
//   (pipeline.js chooseTolerance);
// - where the frames disagree by more than a third of the tolerance (their
//   3 σ past it), in mm and in which places, for the scan check and the
//   reports, instead of every point being taken as sure as the next;
// - the share seen by one frame only, whose place no other frame checked.
// A scan without them (any other) gives null: nothing is made up for it.

import { mark } from '../public/i18n.js'

/** The most places said where the scan is unsure. */
export const MAX_PLACES = 5
/** A share of the scan unsure past which the scan check warns. */
export const WARN_UNSURE_PCT = 5
/** A share seen by one frame only past which the scan check warns. */
export const WARN_ONE_PCT = 50

const pct = (a, b) => (b ? Number(((100 * a) / b).toFixed(1)) : 0)
const mm = (v) => Number(v.toFixed(4))

/** The scatter a frames' disagreement must pass to count as unsure: a third of the tolerance, to 0.001 mm. */
export const unsureLimit = (T) => Number((Math.max(0.003, T) / 3).toFixed(3))

/**
 * A fused cloud's sureness in sum ({ count, frames, scatter }), or null where it has none: { points, onePct (seen by one
 * frame only), checked (the others), medianMm and p95Mm (their scatter) }. medianMm and p95Mm are null where no point
 * was seen twice.
 */
export function surenessOf(cloud) {
  if (!cloud?.scatter || !cloud?.frames || !cloud.count) return null
  const n = cloud.count
  const s = new Float32Array(n)
  let m = 0
  for (let i = 0; i < n; i++) if (cloud.frames[i] >= 2 && Number.isFinite(cloud.scatter[i])) s[m++] = cloud.scatter[i]
  const seen = s.subarray(0, m).sort()
  const q = (f) => (m ? mm(seen[Math.min(m - 1, Math.floor(f * (m - 1)))]) : null)
  return { points: n, onePct: pct(n - m, n), checked: m, medianMm: q(0.5), p95Mm: q(0.95) }
}

/**
 * Where the frames disagree by more than limitMm: { limitMm, pct (of the points seen twice or more), places: [{ at
 * ([x, y, z], the cloud's own coordinates, mm), mm (their mean scatter), pct (of the unsure points) }] }, the places
 * the boxes of a tenth of the scan's size (2 mm at least) that hold most of them, at most MAX_PLACES.
 */
export function unsurePlaces(cloud, limitMm, { most = MAX_PLACES } = {}) {
  const { count: n, positions: P, frames, scatter } = cloud
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = P[3 * i + a]
      if (v < lo[a]) lo[a] = v
      if (v > hi[a]) hi[a] = v
    }
  }
  const size = Math.max(2, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 10)
  const cells = new Map()
  let checked = 0
  let unsure = 0
  for (let i = 0; i < n; i++) {
    if (!(frames[i] >= 2)) continue
    checked++
    const sc = scatter[i]
    if (!(sc > limitMm)) continue
    unsure++
    const k = [0, 1, 2].map((a) => Math.floor((P[3 * i + a] - lo[a]) / size)).join(',')
    let c = cells.get(k)
    if (!c) cells.set(k, (c = { n: 0, x: 0, y: 0, z: 0, s: 0 }))
    c.n++
    c.x += P[3 * i]
    c.y += P[3 * i + 1]
    c.z += P[3 * i + 2]
    c.s += sc
  }
  const places = [...cells.values()]
    .sort((a, b) => b.n - a.n)
    .filter((c) => c.n >= Math.max(5, 0.01 * unsure))
    .slice(0, most)
    .map((c) => ({ at: [c.x / c.n, c.y / c.n, c.z / c.n].map((v) => Number(v.toFixed(1))), mm: mm(c.s / c.n), pct: pct(c.n, unsure) }))
  return { limitMm, pct: pct(unsure, checked), places }
}

/**
 * The scan check's warnings from the scan's sureness (sure: surenessOf and unsurePlaces together, places in the run's
 * axes), as scancheck.js scanWarnings words its own: [{ kind, text, say }].
 */
export function surenessWarnings(sure) {
  if (!sure) return []
  const out = []
  if (sure.unsure && sure.unsure.pct >= WARN_UNSURE_PCT) {
    const where = sure.unsure.places
      .slice(0, 3)
      .map((p) => `(${p.at.join(', ')})`)
      .join(', ')
    const vars = { mm: sure.unsure.limitMm, pct: sure.unsure.pct, where: where || '—' }
    out.push({
      kind: 'unsure',
      say: { key: mark('The frames that saw the scan disagree by more than {mm} mm over {pct} % of it, most at {where} mm: the scan is least sure there, and so is anything read there.'), vars },
      text: `The frames that saw the scan disagree by more than ${vars.mm} mm over ${vars.pct} % of it, most at ${vars.where} mm: the scan is least sure there, and so is anything read there.`,
    })
  }
  if (sure.onePct >= WARN_ONE_PCT) {
    out.push({
      kind: 'one-frame',
      say: { key: mark('{pct} % of the scan was seen by one frame only: no other frame checked where those points lie. Fuse it again at a larger point distance, or scan those places again.'), vars: { pct: sure.onePct } },
      text: `${sure.onePct} % of the scan was seen by one frame only: no other frame checked where those points lie. Fuse it again at a larger point distance, or scan those places again.`,
    })
  }
  return out
}

/** The reports' line on it, in the report's language (t from translatorFor; n a number as the report writes it), or null. */
export function surenessWords(sure, t, n = String) {
  if (!sure) return null
  const parts = [
    sure.medianMm === null
      ? t(mark('No point of it was seen by two frames: how sure it is cannot be read.'))
      : t(mark('The frames that saw each point disagreed by {median} mm at the median, {p95} mm at the 95th percentile; {one} % of it was seen by one frame only.'), { median: n(sure.medianMm), p95: n(sure.p95Mm), one: n(sure.onePct) }),
  ]
  if (sure.unsure) {
    const places = sure.unsure.places.map((p) => t(mark('({at}) mm, {mm} mm'), { at: p.at.join(', '), mm: n(p.mm) }))
    parts.push(
      sure.unsure.pct
        ? t(mark('More than {limit} mm, a third of the tolerance, over {pct} % of it{where}.'), { limit: n(sure.unsure.limitMm), pct: n(sure.unsure.pct), where: places.length ? `: ${places.join('; ')}` : '' })
        : t(mark('Nowhere more than {limit} mm, a third of the tolerance.'), { limit: n(sure.unsure.limitMm) }),
    )
  }
  return parts.join(' ')
}
