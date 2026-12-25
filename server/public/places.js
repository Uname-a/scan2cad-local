// SPDX-License-Identifier: AGPL-3.0-only
// The places over tolerance (STUDIO.md W45): the one list of them, for the
// inspection report on paper (server inspection.js), the part's page
// (app/places.js) and Studio's Review (studio/places.js), and how each is said
// in plain words. And where one is looked at from: the side of the part it is
// on, and a way to it that nothing of the part stands in. No page is needed
// here, so the service and the tests read it as it is.

import { mark } from './i18n.js'

const finite = (at) => Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)

/**
 * The places of a review (result.json's review, or the engine's own answer), in its order and by its numbers:
 * [{ n, kind, mm, mm3, area, at, region, madeBy }]. kind: 'missing' (the part has too little there), 'excess' (too
 * much) or 'carried' (a broken part carried on past the break, where the scan ends: no fault; server pastbreak.js). A face that only stands off the scan (the engine's 'off') is the one or the other by the side the scan lies on.
 */
export function placesOf(review) {
  return (review?.places ?? []).map((p, i) => ({
    n: p.n ?? i + 1,
    kind: p.pastBreak ? 'carried' : p.kind === 'excess' || (p.kind === 'off' && p.mean < 0) ? 'excess' : 'missing',
    mm: Number.isFinite(p.maxDepth) ? p.maxDepth : null,
    mm3: Number.isFinite(p.mm3) ? p.mm3 : null,
    area: Number.isFinite(p.area) ? p.area : null,
    at: finite(p.at) ? p.at : null,
    region: p.region ?? '',
    madeBy: p.face?.madeBy ?? '',
    // The scan wants there, not the model (server scanagain.js): 'missing', 'thin' or 'noisy'; not there where it shows the place.
    ...(p.scan ? { scan: p.scan } : {}),
  }))
}

/** What is wrong at a place. inspect: the part is the person's own CAD part, which the scan is held against. */
export function wrongAt(place, t, { inspect = false } = {}) {
  if (place.kind === 'carried') return t(mark('The scan ends here; the part was carried on'))
  if (inspect) return place.kind === 'excess' ? t(mark('Short of the CAD part')) : t(mark('Beyond the CAD part'))
  return place.kind === 'excess' ? t(mark('Material extra')) : t(mark('Material missing'))
}

const ON = {
  top: mark('on the top face'),
  bottom: mark('on the bottom face'),
  front: mark('on the front face'),
  back: mark('on the back face'),
  left: mark('on the left face'),
  right: mark('on the right face'),
}
const TOWARD = {
  top: mark('on a face that looks up'),
  bottom: mark('on a face that looks down'),
  front: mark('on a face that looks to the front'),
  back: mark('on a face that looks to the back'),
  left: mark('on a face that looks to the left'),
  right: mark('on a face that looks to the right'),
}
/** Where a place is, as sightOf found it. */
export function whereWords(sight, t) {
  if (!sight) return ''
  if (sight.inside) return t(mark('in a hole or a pocket'))
  if (!sight.side) return t(mark('on a slanted or round face'))
  return t((sight.outer ? ON : TOWARD)[sight.side])
}

/** What the scan has at a place where it is the scan that wants, not the model (CAPTURE.md Y91); '' else. */
export function scanAt(place, t) {
  if (place.scan === 'noisy') return t(mark('The scan reads noisy here: scan it again before the part is changed.'))
  if (place.scan) return t(mark('The scan has too little here to tell: scan it again before the part is changed.'))
  return ''
}

/** A place in one plain sentence: "Material missing, 0.4 mm deep, on the top face." num writes a number the page's way. */
export function placeSentence(place, sight, { t, num, inspect = false }) {
  const what = wrongAt(place, t, { inspect })
  // How deep and on which face says nothing of an end the scan does not have.
  if (place.kind === 'carried') return `${what}.`
  const where = whereWords(sight, t)
  if (place.mm === null) return where ? t(mark('{what}, {where}.'), { what, where }) : `${what}.`
  const mm = num(place.mm, 2)
  return where ? t(mark('{what}, {mm} mm deep, {where}.'), { what, mm, where }) : t(mark('{what}, {mm} mm deep.'), { what, mm })
}

// ---- where it is looked at from

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(...a)
  return l > 0 ? a.map((v) => v / l) : null
}

/** The sides as the view's cube names them: Z up, the front toward −Y. */
const SIDES = [
  ['right', 0, 1],
  ['left', 0, -1],
  ['back', 1, 1],
  ['front', 1, -1],
  ['top', 2, 1],
  ['bottom', 2, -1],
]
/** The view's usual way of looking, from the front, the right and above (navstyles.js VIEWS.iso). */
const ISO = unit([1, -1.4, 0.9])
/** A face within this of square to an axis looks along it: the cosine of 20°. */
const SQUARE = Math.cos(Math.PI / 9)
/** The ways tried, 26 round the place. */
const ROUND = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => unit([x, y, z])))).filter(Boolean)

/** The point of the triangle a, b, c nearest p. */
function nearestOn(p, a, b, c) {
  const [ab, ac, ap] = [sub(b, a), sub(c, a), sub(p, a)]
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)]
  if (d1 <= 0 && d2 <= 0) return a
  const bp = sub(p, b)
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)]
  if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, ab, d1 / (d1 - d3))
  const cp = sub(p, c)
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)]
  if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, ac, d2 / (d2 - d6))
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)))
  const all = va + vb + vc
  return all ? add(add(a, ab, vb / all), ac, vc / all) : a
}

/**
 * How to look at a place: { at (on the part's surface), dir (from the place to the eye), side, outer, inside, size (the part's, corner to corner) }, or null
 * without a surface. surface: { positions, index } (index null: three corners a triangle). side: 'top', … where the face
 * there is about square to an axis, else ''; outer: it is the part's own top (or bottom, …), not a face lower down that
 * looks the same way; inside: the part stands over it, as in a bore. dir is the first of the ways to it with nothing of
 * the part between: a little to one side of straight on, which shows the depth; straight on; then any other.
 */
export function sightOf(at, surface) {
  const P = surface?.positions
  if (!finite(at) || !P?.length) return null
  const I = surface.index ?? null
  const count = (I ? I.length : P.length / 3) / 3
  const corner = (t, k) => {
    const v = 3 * (I ? I[3 * t + k] : 3 * t + k)
    return [P[v], P[v + 1], P[v + 2]]
  }
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (let i = 0; i < P.length; i++) {
    const k = i % 3
    if (P[i] < min[k]) min[k] = P[i]
    if (P[i] > max[k]) max[k] = P[i]
  }
  const size = Math.hypot(...sub(max, min))
  let best = Infinity
  let on = null
  let normal = null
  // The faces it is as near to as to the nearest: on a rim, those on both sides of it.
  let near = []
  const slack = 1e-4 * size
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)]
    // Passed over where its box is further off than the nearest yet.
    let far = 0
    for (let k = 0; k < 3; k++) {
      const d = Math.max(Math.min(a[k], b[k], c[k]) - at[k], at[k] - Math.max(a[k], b[k], c[k]), 0)
      far += d * d
    }
    if (Math.sqrt(far) > Math.sqrt(best) + slack) continue
    const q = nearestOn(at, a, b, c)
    const d = sub(q, at)
    const dd = dot(d, d)
    if (Math.sqrt(dd) > Math.sqrt(best) + slack) continue
    const n = unit(cross(sub(b, a), sub(c, a)))
    if (!n) continue
    near.push({ dd, q, n })
    if (dd < best) [best, on, normal] = [dd, q, n]
  }
  if (!on) return null

  /** Nothing of the part between the place and an eye that way. */
  const lift = 1e-3 * size
  let from = null
  const clear = (dir) => {
    for (let t = 0; t < count; t++) {
      const a = corner(t, 0)
      const [e1, e2] = [sub(corner(t, 1), a), sub(corner(t, 2), a)]
      const h = cross(dir, e2)
      const det = dot(e1, h)
      if (Math.abs(det) < 1e-12) continue
      const s = sub(from, a)
      const u = dot(s, h) / det
      if (u < 0 || u > 1) continue
      const q = cross(s, e1)
      const v = dot(dir, q) / det
      if (v < 0 || u + v > 1) continue
      if (dot(e2, q) / det > 0) return false
    }
    return true
  }
  // Of the faces that meet there, the one seen straight on: a ring's floor before the wall of the hole in it.
  near = near.filter((x) => Math.sqrt(x.dd) <= Math.sqrt(best) + slack)
  for (const x of near.slice(0, 40)) {
    from = add(x.q, x.n, lift)
    if (!clear(x.n)) continue
    ;[on, normal] = [x.q, x.n]
    break
  }
  from = add(on, normal, lift)
  const aside = unit(add(normal, ISO, 0.5))
  // Along the face, and a little off it: the way out of a deep bore.
  const along = SIDES.map(([, k, sign]) => unit(add([0, 1, 2].map((x) => (x === k ? sign : 0)), normal, 0.25))).filter(Boolean)
  const others = [...ROUND, ...along].filter((d) => dot(d, normal) > 0.1).sort((x, y) => dot(y, normal) - dot(x, normal))
  const inside = !clear(normal)
  const dir = [aside, ...(inside ? [] : [normal]), ...others].find(clear) ?? aside
  const square = SIDES.find(([, k, s]) => s * normal[k] >= SQUARE)
  const outer = Boolean(square) && Math.abs((square[2] > 0 ? max : min)[square[1]] - on[square[1]]) <= Math.max(0.5, 0.03 * (max[square[1]] - min[square[1]]))
  return { at: on, dir, side: square?.[0] ?? '', outer, inside, size }
}

/**
 * Walls of the part too thin to be meant (server fins.js, hair: a few hundredths of a millimetre): a cut that stopped a
 * hair short, a hole closed by it. fins: the result's. [{ n, at, mm (how thick), size }], as many as were found.
 */
export const skinsOf = (fins) => (fins?.list ?? []).filter((f) => f.hair).map((f, i) => ({ n: i + 1, at: f.at, mm: f.thickMm?.[1] ?? 0, size: f.sizeMm }))
