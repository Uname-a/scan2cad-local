// SPDX-License-Identifier: AGPL-3.0-only
// An element fitted to made-up points as the engine fits one, and what element_evidence answers of it (Banana Scan
// core/fit/evidence.ts): least squares on the points' distance from the surface, those over three times the scatter left
// out until no more are; the fit's numbers named u, v, w about its middle; a bore's normals out of its axis, not of the
// material. For the tests of the ± of the engine's elements (trust.js).
import { across, invert } from '../src/featurefit.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => a.map((v) => v / Math.hypot(...a))
const KEYS = { plane: ['offset', 'slopeU', 'slopeV'], sphere: ['radius', 'moveU', 'moveV', 'moveW'], cylinder: ['radius', 'moveU', 'moveV', 'tiltU', 'tiltV'] }

/** What a surface says at a point: how far off it, the way out, its row. */
function read(kind, f, u, v, p) {
  const d = sub(p, f.at)
  if (kind === 'plane') return { off: dot(d, f.dir), out: f.dir, row: [1, dot(d, u), dot(d, v)] }
  if (kind === 'sphere') {
    const out = unit(d)
    return { off: Math.hypot(...d) - f.radius, out, row: [1, ...out] }
  }
  const z = dot(d, f.dir)
  const out = unit(add(d, f.dir, -z))
  const tilt = (to) => dot(out, to) * z - dot(out, f.dir) * dot(to, d)
  return { off: dot(d, out) - f.radius, out, row: [1, dot(out, u), dot(out, v), tilt(u), tilt(v)] }
}

let last = 0
/**
 * points: [x, y, z] each; start: { kind, at, dir?, radius?, side? }, near what they lie on. Returns { el, ev }: the element
 * as session_state lists it, and element_evidence's answer with up to most of its points. cut: the fit's own cut-off, 0 for none.
 */
export function fitted(points, start, { cut = 3, most = 6000 } = {}) {
  const { kind } = start
  const k = KEYS[kind].length
  let f = { at: start.at, dir: start.dir ?? [0, 0, 1], radius: start.radius ?? 0 }
  let used = points
  let [u, v] = [[1, 0, 0], [0, 1, 0]]
  let sigma = 0
  let inv = null
  for (let clip = 0; clip < 20; clip++) {
    for (let pass = 0; pass < 6; pass++) {
      if (kind !== 'sphere') [u, v] = across(f.dir)
      const m = Array.from({ length: k }, () => new Array(k).fill(0))
      const b = new Array(k).fill(0)
      let ss = 0
      for (const p of used) {
        const { off, row } = read(kind, f, u, v, p)
        ss += off * off
        for (let i = 0; i < k; i++) {
          b[i] += row[i] * off
          for (let j = 0; j < k; j++) m[i][j] += row[i] * row[j]
        }
      }
      sigma = Math.sqrt(ss / used.length)
      inv = invert(m)
      if (!inv) return null
      const c = inv.map((r) => r.reduce((s, x, i) => s + x * b[i], 0))
      if (kind === 'plane') f = { ...f, at: add(f.at, f.dir, c[0]), dir: unit(add(add(f.dir, u, -c[1]), v, -c[2])) }
      else if (kind === 'sphere') f = { ...f, radius: f.radius + c[0], at: add(f.at, c.slice(1)) }
      else f = { radius: f.radius + c[0], at: add(add(f.at, u, c[1]), v, c[2]), dir: unit(add(add(f.dir, u, c[3]), v, c[4])) }
      if (!(f.radius >= 0) || Math.max(...c.map(Math.abs)) > 1e3) return null
    }
    const kept = cut ? used.filter((p) => Math.abs(read(kind, f, u, v, p).off) <= cut * sigma) : used
    if (kept.length === used.length) break
    used = kept
  }
  // Its middle: the points' own along the axis, or on the plane.
  if (kind !== 'sphere') {
    const mid = used.reduce((s, p) => add(s, p), [0, 0, 0]).map((x) => x / used.length)
    const z = dot(sub(mid, f.at), f.dir)
    f.at = kind === 'plane' ? add(mid, f.dir, -z) : add(f.at, f.dir, z)
    ;[u, v] = across(f.dir)
  }
  const id = ++last
  const given = Math.min(most, used.length)
  const pick = Array.from({ length: given }, (_, i) => read(kind, f, u, v, used[Math.floor(((i + 0.5) * used.length) / given)]))
  const at = Array.from({ length: given }, (_, i) => used[Math.floor(((i + 0.5) * used.length) / given)])
  const fit = { kind, center: f.at, ...(kind === 'plane' ? { normal: f.dir } : kind === 'cylinder' ? { axis: f.dir, radius: f.radius } : { radius: f.radius }), sigma, usedPoints: used.length }
  return {
    el: { id, name: `${kind} ${id}`, kind, status: 'done', fit, source: { type: 'fitted', method: 'gaussian', sigmaCutoff: cut } },
    ev: {
      at: f.at,
      directions: { u, v, w: kind === 'sphere' ? cross(u, v) : f.dir },
      parameters: KEYS[kind].map((key) => ({ key })),
      covariance: inv,
      coverage: {},
      used: used.length,
      sigma,
      ...(kind === 'plane' ? {} : { side: start.side ?? 'outside' }),
      points: { given, of: used.length, at: at.flat(), normals: pick.flatMap((r) => r.out), residuals: pick.map((r) => r.off), rows: pick.flatMap((r) => r.row) },
    },
  }
}

const RAD = 180 / Math.PI
/** What the engine reads between elements: the kinds the tests ask for. */
export function dimension(type, ...of) {
  const [a, b] = of.map(({ fit }) => ({ at: fit.center, dir: fit.normal ?? fit.axis, r: fit.radius }))
  const between = (x, y) => Math.atan2(Math.hypot(...cross(x, y)), dot(x, y)) * RAD
  const acute = (x, y) => Math.min(between(x, y), 180 - between(x, y))
  const far = (p, l) => Math.hypot(...cross(sub(p, l.at), l.dir))
  const value = {
    'size-diameter': () => 2 * a.r,
    'dist-plane-plane': () => Math.abs(dot(sub(a.at, b.at), b.dir)),
    'dist-axis-axis': () => far(a.at, b),
    'dist-point-axis': () => far(a.at, b),
    'dist-axis-plane': () => dot(sub(a.at, b.at), b.dir),
    'dist-point-plane': () => dot(sub(a.at, b.at), b.dir),
    'dist-point-point': () => Math.hypot(...sub(a.at, b.at)),
    'angle-plane-plane': () => between(a.dir, b.dir),
    'angle-axis-plane': () => 90 - acute(a.dir, b.dir),
    'angle-axis-axis': () => acute(a.dir, b.dir),
  }[type]()
  return { id: 1, name: type, type, refs: of.map((e) => e.id), value, unit: type.startsWith('angle') ? '°' : 'mm' }
}
