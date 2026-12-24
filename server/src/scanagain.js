// SPDX-License-Identifier: AGPL-3.0-only
// Scan again where the model asks (CAPTURE.md Y91). Once a part is measured
// against its scan, each place where the two part company is one of two: the
// model is wrong there, and the scan shows it; or the scan is missing, thin or
// noisy there, and no change to the model would be better than a guess. The
// second kind is listed: where, how large, from which side it is seen, so that
// a further scan of only those places can be added (addscan.js), which takes
// only what the first lacks and has the part built again only there.
//
// Read from the engine's own two sides of the comparison (deviation-reference
// .ply: over the part, NaN where no scan is near; deviation-scan.ply: over the
// scan) and the part's surface, in the run's axes. One task of the cleanup's
// worker (cloud/work.js).

import fs from 'node:fs'
import path from 'node:path'
import { stlCorners } from './verify.js'
import { readDeviationPly } from './deviation.js'
import { spacingOf } from './marks.js'
import { apart } from './cloud/work.js'
import { Grid } from './cloud/grid.js'
import { overSurface } from './cloud/placeadded.js'
import { sightOf } from '../public/places.js'

/** The places told, the largest first; and the least one worth a scan: mm², and samples of the part's surface. */
export const MAX_AGAIN = 8
const LEAST_MM2 = 10
const LEAST_SAMPLES = 8
/** A scan point within this many of the scan's spacings of the part's surface covers it there. */
const COVERS = 3
/** The scan is even enough for its points to say where it is thin: this share of what it backs lies by a point. A mesh made lighter has large triangles on its flats, its points say nothing. */
const EVEN = 0.95
/** Thin: under this share of the points usual round one. */
const THIN = 0.2
/** Nothing was scanned at a place where this share of it has no point near; thin else. */
const NONE = 0.6
/** The scan shows the place, the part being elsewhere: this share of the points it would have there lie off the part near it. */
const SHOWS_IT = 0.1
/** How far round a place its scan is looked for (mm). */
const ROUND = 5

const r2 = (v) => Math.round(v * 100) / 100
const facing = (x, y, z) => {
  const a = [Math.abs(x), Math.abs(y), Math.abs(z)]
  const k = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2
  return 2 * k + ([x, y, z][k] < 0 ? 1 : 0)
}
const inBox = (p, b, by = 0) => [0, 1, 2].every((k) => p[k] >= b.min[k] - by && p[k] <= b.max[k] + by)
const overlap = (a, b, by) => [0, 1, 2].every((k) => a.min[k] - by <= b.max[k] && b.min[k] - by <= a.max[k])

/**
 * reference, scan: the readings over the part and over the scan (deviation.js: { count, positions, values }); soup:
 * the part's triangles, nine numbers each; noisy: boxes that read noisy (scanadvice.js); skip: boxes left out (past a
 * break). Returns { places: [{ why: 'missing' | 'thin' | 'noisy', at, box, area (mm²; null for a noisy one), side,
 * inside, dir }], more }: side as the view's cube names it, '' where the face is not square to an axis; inside: the
 * part stands over it, a hole or a pocket; dir: from the place to an eye that sees it.
 */
export function placesToScan({ reference, scan, T, soup, noisy = [], skip = [] }) {
  const part = overSurface(soup, 40_000)
  const each = part.area / part.n
  const at = (P, i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < soup.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], soup[i])
    hi[i % 3] = Math.max(hi[i % 3], soup[i])
  }
  const diag = Math.hypot(...lo.map((v, k) => hi[k] - v)) || 1
  // What the engine read at each sample of the part: its nearest reading's.
  const readings = new Grid(reference.positions, reference.count, Math.max(0.5, 2 * spacingOf(reference.positions, reference.count)))
  const value = new Float32Array(part.n)
  const out = [0]
  for (let i = 0; i < part.n; i++) {
    const k = readings.closest(...at(part.P, i), diag, out)
    value[i] = k < 0 ? NaN : reference.values[k]
  }
  // How many of the scan's points lie round each sample.
  const r = COVERS * spacingOf(scan.positions, scan.count)
  const points = new Grid(scan.positions, scan.count, r)
  const round = new Uint32Array(part.n)
  for (let i = 0; i < part.n; i++) points.near(...at(part.P, i), r, () => void round[i]++)
  const backed = []
  for (let i = 0; i < part.n; i++) if (Math.abs(value[i]) <= T) backed.push(round[i])
  const even = backed.length > 100 && backed.filter((n) => n > 0).length >= EVEN * backed.length
  const usual = backed.sort((a, b) => a - b)[Math.floor(backed.length / 2)] ?? 0
  const whyAt = (i) => {
    if (Number.isNaN(value[i])) return 'missing'
    if (!even) return null
    if (!round[i]) return 'missing'
    return round[i] < THIN * usual ? 'thin' : null
  }

  // Samples of one kind that look one way, joined through cells beside each other.
  const cell = Math.max(1.5, diag / 60)
  const cells = new Map()
  for (let i = 0; i < part.n; i++) {
    const why = whyAt(i)
    const f = facing(part.N[3 * i], part.N[3 * i + 1], part.N[3 * i + 2])
    const c = at(part.P, i).map((v) => Math.floor(v / cell))
    const key = `${f},${c}`
    let x = cells.get(key)
    if (!x) cells.set(key, (x = { f, c, n: 0, missing: [], thin: [] }))
    x.n++
    if (why) x[why].push(i)
  }
  const bad = (x) => x.missing.length + x.thin.length >= x.n / 2
  const seen = new Set()
  let found = []
  for (const [key, x] of cells) {
    if (!bad(x) || seen.has(key)) continue
    seen.add(key)
    const heap = [x]
    const mine = []
    let none = 0
    const rim = new Set()
    while (heap.length) {
      const y = heap.pop()
      none += y.missing.length
      mine.push(...y.missing, ...y.thin)
      for (let d = 0; d < 27; d++) {
        const k = `${x.f},${y.c[0] + (d % 3) - 1},${y.c[1] + (Math.floor(d / 3) % 3) - 1},${y.c[2] + Math.floor(d / 9) - 1}`
        const z = cells.get(k)
        if (!z || seen.has(k)) continue
        if (bad(z)) {
          seen.add(k)
          heap.push(z)
        } else rim.add(z)
      }
    }
    // The cells the patch only reaches into.
    for (const y of rim) mine.push(...y.missing, ...y.thin)
    found.push({ why: none >= NONE * mine.length ? 'missing' : 'thin', mine })
  }
  const boxOf = (mine) => ({ min: [0, 1, 2].map((k) => mine.reduce((m, i) => Math.min(m, part.P[3 * i + k]), Infinity)), max: [0, 1, 2].map((k) => mine.reduce((m, i) => Math.max(m, part.P[3 * i + k]), -Infinity)) })
  /** The sample nearest the middle of a patch: on the part, where the middle of a ring is not. */
  const middle = (mine) => {
    const mid = [0, 1, 2].map((k) => mine.reduce((s, i) => s + part.P[3 * i + k], 0) / mine.length)
    let best = mine[0]
    let least = Infinity
    for (const i of mine) {
      const d = Math.hypot(...at(part.P, i).map((v, k) => v - mid[k]))
      if (d < least) [best, least] = [i, d]
    }
    return at(part.P, best)
  }
  const worth = (mine) => mine.length >= LEAST_SAMPLES && mine.length * each >= LEAST_MM2
  // Small ones go only once a bore's four quarters are one.
  found = found.filter((p) => p.mine.length >= 3).map((p) => ({ ...p, box: boxOf(p.mine) }))
  found.sort((a, b) => b.mine.length - a.mine.length)
  const surface = { positions: soup, index: null }
  const within = (a, b) => [0, 1, 2].every((k) => a.min[k] >= b.min[k] - cell && a.max[k] <= b.max[k] + cell)
  const places = []
  for (const p of found) {
    if (places.length >= 4 * MAX_AGAIN) break
    if (!worth(p.mine) && !places.some((q) => q.why === p.why && overlap(q.box, p.box, cell))) continue
    if (skip.some((b) => overlap(b, p.box, 0))) continue
    const mid = middle(p.mine)
    const sight = sightOf(mid, surface)
    // A bore's quarters are one place, and a pocket's floor goes with its walls.
    const into = places.find((q) => q.why === p.why && overlap(q.box, p.box, cell) && ((q.inside && sight?.inside) || (q.inside && within(p.box, q.box)) || (sight?.inside && within(q.box, p.box))))
    if (into) {
      into.mine.push(...p.mine)
      into.box = boxOf(into.mine)
      Object.assign(into, { inside: true, side: '' })
      continue
    }
    if (!worth(p.mine)) continue
    places.push({ ...p, at: mid, side: sight?.inside ? '' : (sight?.side ?? ''), inside: Boolean(sight?.inside), dir: sight?.dir ?? null })
  }

  // The scan is there, off the part: the model is wrong, and the review's own places say so.
  const seenArea = each * value.reduce((n, v) => n + (Number.isNaN(v) ? 0 : 1), 0)
  const perMm2 = scan.count / Math.max(1, seenArea)
  const kept = places.filter((p) => {
    let off = 0
    for (let i = 0; i < scan.count; i++) if (!(Math.abs(scan.values[i]) <= T) && inBox(at(scan.positions, i), p.box, ROUND)) off++
    return off < Math.max(12, SHOWS_IT * p.mine.length * each * perMm2)
  })
  const told = kept.map(({ why, mine, box, at: q, side, inside, dir }) => ({ why, at: q.map(r2), box: { min: box.min.map(r2), max: box.max.map(r2) }, area: Math.round(mine.length * each), side, inside, dir: dir?.map(r2) ?? null }))
  for (const b of noisy) {
    const mid = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2)
    const sight = sightOf(mid, surface)
    if (sight) told.push({ why: 'noisy', at: sight.at.map(r2), box: { min: b.min.map(r2), max: b.max.map(r2) }, area: null, side: sight.inside ? '' : sight.side, inside: sight.inside, dir: sight.dir.map(r2) })
  }
  return { places: told.slice(0, MAX_AGAIN), more: Math.max(0, told.length - MAX_AGAIN) }
}

/** The whole of it, in the worker: the readings and the part's STL (in the run's axes) read from their files. */
export const scanAgainFrom = ({ reference, scan, stl, ...how }) => placesToScan({ reference: readDeviationPly(reference), scan: readDeviationPly(scan), soup: Float32Array.from(stlCorners(fs.readFileSync(stl))), ...how })

/** Each of the review's places, by what the scan has there: scan: 'missing', 'thin' or 'noisy' where it is the scan that wants, nothing where the model is off. */
export function sortPlaces(places, again) {
  return (places ?? []).map((p) => {
    // More on the scan than on the part: the scan is there, and shows it. Noise can still be all there is to it.
    const by = p.pastBreak || !p.at ? null : again.find((a) => (a.why === 'noisy' || p.kind === 'excess') && inBox(p.at, a.box, 0.5))
    const { scan: _, ...rest } = p
    return by ? { ...rest, scan: by.why } : rest
  })
}

/** Of the places asked for before a scan was added, how many it filled: { of, seen }; null with none. */
export function filled(asked, now) {
  const before = (asked ?? []).filter((p) => p.why !== 'noisy')
  if (!before.length) return null
  const still = before.filter((p) => (now ?? []).some((q) => q.why !== 'noisy' && q.area >= 0.5 * p.area && overlap(q.box, p.box, 0)))
  return { of: before.length, seen: before.length - still.length }
}

const FROM = { top: 'from above', bottom: 'from below: turn the part over', front: 'from the front', back: 'from the back', left: 'from the left', right: 'from the right' }
/** A place in plain English, for the log, the command line and MCP. */
export function againWords(p) {
  const what = { missing: 'nothing was scanned', thin: 'the scan is thin', noisy: 'the scan reads noisy' }[p.why]
  const where = `at (${p.at.join(', ')}) mm${p.area === null ? '' : `, ${p.area} mm²`}`
  const how = p.inside ? 'in a hole or a pocket: tilt the scanner so that it sees in, with a single laser line where it has one' : (FROM[p.side] ?? 'square to the face there')
  return `${what} ${where}; scan it again ${how}${p.why === 'noisy' ? ', after a light coat of scanning spray if it is shiny, dark or clear' : ''}`
}

/**
 * A finished part's places to scan again, worked out from the readings just written (pipeline.js finishPart): put on
 * the result as scanAgain ({ places, more }), each of the review's places sorted by it, and the scan added last told
 * how many of the places asked for it filled. whole: a broken part's whole body, the piece being its export.
 */
export async function askAgain({ dir, T, result, whole = null, tryCall, log = () => {}, run = apart }) {
  const last = result.addedScans?.at(-1)
  const asked = last?.asked
  if (last) delete last.asked
  delete result.scanAgain
  const [reference, scan] = ['reference', 'scan'].map((side) => path.join(dir, `deviation-${side}.ply`))
  // A CAD part a scan is checked against is the person's own: nothing is added to it.
  if (result.inspect || !result.frame || !(T > 0) || ![reference, scan].every((f) => fs.existsSync(f))) return
  const stl = path.join(dir, 'scan-again.stl')
  try {
    if (!(await tryCall('reverse_export_stl', { path: stl, resolution: 'normal', ...(whole ? { bodies: [whole] } : {}) }, { quiet: true })) || !fs.existsSync(stl)) return
    // Read before the part was laid in axes of its own, the noisy faces' places are not where they were.
    const noisy = result.realigned ? [] : (result.scanAdvice ?? []).flatMap((a) => (a.kind === 'noisy' ? (a.boxes ?? []) : []))
    const skip = (result.review?.places ?? []).filter((p) => p.pastBreak && p.box).map((p) => p.box)
    const again = await run('scanAgain', { reference, scan, stl, T, noisy, skip }, { log })
    result.scanAgain = again
    if (result.review?.places) result.review.places = sortPlaces(result.review.places, again.places)
    const how = asked ? filled(asked, again.places) : null
    if (how) last.filled = how
    for (const p of again.places) log(`Scan again: ${againWords(p)}`)
    if (again.more) log(`Scan again: ${again.more} smaller places more`)
  } catch (err) {
    if (err.code === 'cancelled') throw err
    log(`Where to scan again could not be read: ${err.message}`)
  } finally {
    fs.rmSync(stl, { force: true })
  }
}
