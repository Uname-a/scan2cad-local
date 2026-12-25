// SPDX-License-Identifier: AGPL-3.0-only
// Fits held to what was meant (PARITY.md X11), without the page: from faces of
// the scan, each fitted free, to the relations they nearly keep — one
// direction, one size, one axis, a bolt circle, one plane, the zero point — and
// the round and the standard numbers near their own. What is held is fitted
// again with the rest left free, and how much worse each face then misses its
// scan is told in units of its own scatter: under 1 the scan cannot tell the
// two apart. Places and directions in the part's axes, mm.

import { nearestStandard } from '../mesh/standardsizes.js'
import { across, ballOf, cross, dot, least, offBy, planeOf, roundOf, unit } from './surfit.js'

const DEG = 180 / Math.PI
/** Taken unasked up to so many scatters; offered up to so many. */
export const TAKE = 1
export const OFFER = 3
/** A scan with no scatter to speak of still has the triangles' own, mm. */
const LEAST_NOISE = 0.002
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

const sub = (a, b) => a.map((v, i) => v - b[i])
const plus = (a, d, k) => a.map((v, i) => v + k * d[i])
/** What of a goes square to d. */
const beside = (a, d) => plus(a, d, -dot(a, d))
const angle = (a, b) => Math.acos(Math.min(1, Math.abs(dot(a, b)))) * DEG
const rmsOf = (s, P) => {
  let e = 0
  for (let i = 0; i < P.length; i += 3) e += offBy(s, P[i], P[i + 1], P[i + 2]) ** 2
  return Math.sqrt(e / (P.length / 3))
}
const wayOf = (s) => s.normal ?? s.axis ?? null
const mean = (list, w) => list.reduce((t, v, i) => t + v * w[i], 0) / w.reduce((a, b) => a + b, 0)

/** A face fitted free: { id, kind, P, N } → with s (its surface), noise (its scatter, mm), n, middle, reach (half its size across its direction's turning); null where the places make none. */
export function freed({ id, kind, P, N }) {
  const s = kind === 'flat' ? planeOf(P, N) : kind === 'ball' ? ballOf(P, N) : roundOf(P, N, { cone: kind === 'cone' })
  if (!s) return null
  const n = P.length / 3
  const middle = [0, 0, 0]
  for (let i = 0; i < P.length; i++) middle[i % 3] += P[i] / n
  return { id, kind, P, N, s, n, middle, noise: Math.max(LEAST_NOISE, rmsOf(s, P)) }
}

/**
 * A round, coned or ball face held as it came out, as the numbers roundmaths.js paramsOf takes: as long as the scan has it, its
 * middle there. A cone read to its very point is so long that it does not go past it.
 */
export function numbersOf({ kind, P }, s) {
  if (kind === 'ball') return { kind: 'sphere', d: 2 * s.r, at: s.at }
  let [lo, hi] = [Infinity, -Infinity]
  for (let i = 0; i < P.length; i += 3) {
    const h = dot([P[i] - s.at[0], P[i + 1] - s.at[1], P[i + 2] - s.at[2]], s.axis)
    lo = Math.min(lo, h)
    hi = Math.max(hi, h)
  }
  const lean = kind === 'cone' ? Math.tan(s.halfAngle / DEG) : 0
  if (lean) lo = Math.max(lo, -s.r / lean)
  const h = (lo + hi) / 2
  return { kind: kind === 'cone' ? 'cone' : 'cylinder', d: 2 * (s.r + lean * h), ...(lean ? { halfAngle: s.halfAngle } : {}), length: hi - lo, at: plus(s.at, s.axis, h), dir: s.axis }
}

/**
 * A face fitted again with some of it held: dir (its normal or axis, either way round), r, k (a cone's half angle, degrees);
 * what is not given stays free. Its surface, as surfit.js has them.
 */
export function heldFit(f, { dir = null, r = null, k = null } = {}) {
  const { s, P, middle } = f
  if (f.kind === 'flat') return { ...s, at: middle, normal: dir ? (dot(dir, s.normal) < 0 ? dir.map((v) => -v) : dir) : s.normal }
  const axis = f.kind === 'ball' ? null : dir ? (dot(dir, s.axis) < 0 ? dir.map((v) => -v) : dir) : s.axis
  const ways = axis ? across(axis) : AXES
  const from = axis ? middle : s.at
  const m = ways.length
  const start = ways.map((w) => dot(sub(s.at, from), w))
  const cone = f.kind === 'cone'
  const x0 = [...start, ...(r === null ? [s.r] : []), ...(cone && k === null ? [Math.tan(s.halfAngle / DEG)] : [])]
  const read = (x) => ({ at: ways.reduce((p, w, i) => plus(p, w, x[i]), from), r: r ?? x[m], t: !cone ? 0 : k !== null ? Math.tan(k / DEG) : x.at(-1) })
  const x = least(x0, (now, J = null) => {
    const g = read(now)
    const by = 1 / Math.sqrt(1 + g.t * g.t)
    const out = new Float64Array(f.n)
    for (let i = 0; i < f.n; i++) {
      const w = [P[3 * i] - g.at[0], P[3 * i + 1] - g.at[1], P[3 * i + 2] - g.at[2]]
      const h = axis ? dot(w, axis) : 0
      const q = axis ? plus(w, axis, -h) : w
      const l = Math.hypot(...q) || 1e-9
      out[i] = (l - g.r - g.t * h) * by
      if (!J) continue
      ways.forEach((d, j) => (J[j][i] = (-dot(q, d) / l) * by))
      let j = m
      if (r === null) J[j++][i] = -by
      if (cone && k === null) J[j][i] = -h * by - out[i] * g.t * by * by
    }
    return out
  })
  const g = read(x)
  return { ...s, at: g.at, r: g.r, ...(axis ? { axis } : {}), ...(cone ? { halfAngle: Math.atan(g.t) * DEG } : {}) }
}

/** How much worse a face misses its scan on that surface than on its own, in its own scatters. */
export const costOf = (f, s) => Math.sqrt(Math.max(0, rmsOf(s, f.P) ** 2 - rmsOf(f.s, f.P) ** 2)) / f.noise

/** How a surface lies to a face's places: { rms, form: the furthest over it and under it together (the last half per cent each way left out), within: the share within ±T, misses }. */
export function toldOf(f, s, T) {
  const misses = new Float32Array(f.n)
  let within = 0
  for (let i = 0; i < f.n; i++) {
    misses[i] = offBy(s, f.P[3 * i], f.P[3 * i + 1], f.P[3 * i + 2])
    if (Math.abs(misses[i]) <= T) within++
  }
  const sorted = Float32Array.from(misses).sort()
  const cut = Math.floor(0.005 * f.n)
  return { rms: rmsOf(s, f.P), form: sorted[f.n - 1 - cut] - sorted[cut], within: (100 * within) / f.n, misses }
}

const near = (v, step) => Number((Math.round(v / step) * step).toFixed(6))
/**
 * The numbers beside a free one: { v, off (in scatters), standard: its name or null }, the round ones first; steps: the
 * round numbers' steps, the coarsest first; side: 'bore' or 'boss' for the standard sizes, else none.
 */
export function offersFor(free, noise, { steps = [0.5, 0.1], side = null, by = 1 } = {}) {
  const std = side ? nearestStandard(free, side, { round: false }) : null
  const list = steps.map((s) => ({ v: near(free, s), standard: null }))
  if (std) list.splice(1, 0, { v: std.d, standard: std.label })
  const out = []
  for (const o of list) {
    if (!(o.v > 0)) continue
    const had = out.find((x) => Math.abs(x.v - o.v) < 1e-6)
    if (had) had.standard ??= o.standard
    else out.push({ ...o, off: (Math.abs(o.v - free) * by) / noise })
  }
  return out
}
/** The one taken unasked: the first the scan cannot tell from its own; null: none, the free one stays. */
const likely = (offers) => offers.find((o) => o.off <= TAKE)?.v ?? null

// ---- relations

/** Things in heaps: each to the first heap it is near enough to, else a new one. */
function heaped(list, fits) {
  const heaps = []
  for (const x of list) {
    const h = heaps.find((q) => fits(q, x))
    if (h) h.push(x)
    else heaps.push([x])
  }
  return heaps
}
const key = (kind, list, more = '') => `${kind}:${list.map((f) => f.id).join()}${more}`

/** The directions the faces share: { key, kind: 'way', members, dir, axis: 0 | 1 | 2 | null, square: to another of them, deg: how far off the furthest lies, off }. */
function waysOf(faces) {
  const swing = (f, dir) => costOf(f, heldFit(f, { dir }))
  // The surest direction first: the longer the face for its scatter.
  const sure = (f) => Math.min(...AXES.map((_, i) => costOf(f, heldFit(f, { dir: unit(plus(wayOf(f.s), across(wayOf(f.s))[i % 2], 0.01)) }))))
  const list = faces.filter((f) => wayOf(f.s)).map((f) => ({ f, sure: sure(f) })).sort((a, b) => b.sure - a.sure).map((x) => x.f)
  const fits = (lead, f) => angle(wayOf(lead.s), wayOf(f.s)) < 5 && swing(f, wayOf(lead.s)) <= OFFER
  // A short one is near enough to several: it goes to the one it lies nearest to, not to the first.
  const leads = heaped(list, ([lead], f) => fits(lead, f)).map(([lead]) => lead)
  const nearest = (f) => (leads.includes(f) ? f : leads.filter((x) => fits(x, f)).sort((a, b) => swing(f, wayOf(a.s)) - swing(f, wayOf(b.s)))[0])
  const heaps = leads.map((lead) => [lead, ...faces.filter((f) => f !== lead && list.includes(f) && nearest(f) === lead)])
  const out = []
  for (const members of heaps) {
    const own = wayOf(members[0].s)
    const axis = AXES.findIndex((a) => angle(a, own) < 5 && swing(members[0], a) <= OFFER)
    let dir = axis >= 0 ? AXES[axis] : own
    // Square to those before it, where it nearly is.
    let square = false
    if (axis < 0) {
      const to = out.filter((w) => Math.abs(angle(w.dir, own) - 90) < 5)
      const [a, b] = to.map((w) => w.dir)
      const q = a && (b && Math.abs(dot(a, b)) < 1e-9 ? cross(a, b) : unit(beside(own, a)))
      if (q && swing(members[0], q) <= OFFER) (dir = dot(q, own) < 0 ? q.map((v) => -v) : q), (square = true)
    }
    if (members.length < 2 && axis < 0 && !square) continue
    const all = faces.filter((f) => members.includes(f))
    out.push({ key: key('way', all), kind: 'way', members: all.map((f) => f.id), dir, axis: axis < 0 ? null : axis, square, deg: Math.max(...members.map((f) => angle(dir, wayOf(f.s)))), off: Math.max(...members.map((f) => swing(f, dir))) })
  }
  return out
}

/** Evenly spaced on a circle, or as nearly: angles (degrees) → { n: places round it, first, at: each one's angle, off: the furthest from its own, degrees }; null where they are not. */
export function evenly(angles) {
  const sorted = [...angles].sort((a, b) => a - b)
  const gap = Math.min(...sorted.map((a, i) => (i ? a - sorted[i - 1] : a + 360 - sorted.at(-1))))
  const n = Math.round(360 / gap)
  if (!(n >= 2 && n <= 72)) return null
  const step = 360 / n
  const t = angles.map((a) => ((a / 360) * n * 2 * Math.PI))
  const first = ((Math.atan2(t.reduce((s, x) => s + Math.sin(x), 0), t.reduce((s, x) => s + Math.cos(x), 0)) / (2 * Math.PI)) * step + step) % step
  const at = angles.map((a) => first + Math.round((a - first) / step) * step)
  return { n, first, at, off: Math.max(...angles.map((a, i) => Math.abs(a - at[i]))) }
}

/** What faces nearly keep, each with how far off it is: the list the box offers. on: those the scan cannot tell from exact. */
export function relationsOf(faces) {
  const ways = waysOf(faces)
  const byId = new Map(faces.map((f) => [f.id, f]))
  const dirs = new Map(ways.flatMap((w) => w.members.map((id) => [id, w])))
  const s = new Map(faces.map((f) => [f.id, heldFit(f, { dir: dirs.get(f.id)?.dir ?? null })]))
  const out = [...ways]
  const add = (r) => r.off <= OFFER && out.push(r)
  const moved = (f, at) => costOf(f, { ...s.get(f.id), at })
  const wAll = (list) => list.map((f) => f.n / f.noise ** 2)

  // One size: bores with bores, bosses with bosses.
  const round = faces.filter((f) => f.kind === 'round' || f.kind === 'ball')
  const sizes = heaped([...round].sort((a, b) => a.s.r - b.s.r), (q, f) => q[0].kind === f.kind && q[0].s.out === f.s.out && Math.abs(s.get(f.id).r - mean(q.map((x) => s.get(x.id).r), q.map(() => 1))) <= OFFER * Math.max(f.noise, q[0].noise))
    .filter((q) => q.length > 1)
    .map((q) => faces.filter((f) => q.includes(f)))
  for (const q of sizes) {
    const r = mean(q.map((f) => s.get(f.id).r), wAll(q))
    const rs = q.map((f) => 2 * s.get(f.id).r)
    add({ key: key('size', q), kind: 'size', members: q.map((f) => f.id), spread: Math.max(...rs) - Math.min(...rs), off: Math.max(...q.map((f) => costOf(f, heldFit(f, { dir: dirs.get(f.id)?.dir ?? null, r })))) })
  }

  for (const w of ways) {
    const list = w.members.map((id) => byId.get(id))
    const turned = list.filter((f) => f.kind !== 'flat')
    const across = (f) => beside(s.get(f.id).at, w.dir)
    const lift = (f, c) => plus(c, w.dir, dot(s.get(f.id).at, w.dir))
    // On one axis.
    const axes = heaped(turned, (q, f) => Math.hypot(...sub(across(q[0]), across(f))) <= OFFER * Math.max(f.noise, q[0].noise) * 1.5)
    const middles = axes.map((q) => [0, 1, 2].map((i) => mean(q.map((f) => across(f)[i]), wAll(q))))
    axes.forEach((q, i) => {
      if (q.length < 2) return
      add({ key: key('axis', q), kind: 'axis', needs: w.key, members: q.map((f) => f.id), mm: Math.max(...q.map((f) => Math.hypot(...sub(across(f), middles[i])))), off: Math.max(...q.map((f) => moved(f, lift(f, middles[i])))) })
    })
    // Round a circle: holes of one size about another's axis, or about their own middle.
    for (const q of sizes) {
      const holes = q.filter((f) => w.members.includes(f.id) && f.kind === 'round')
      if (holes.length < 3) continue
      const tries = axes.flatMap((a, i) => (a.some((f) => holes.includes(f)) ? [] : [{ about: a[0].id, c: middles[i] }]))
      const best = tries.map((x) => {
        const far = holes.map((f) => Math.hypot(...sub(across(f), x.c)))
        const mid = [...far].sort((a, b) => a - b)[far.length >> 1]
        const on = holes.filter((_, i) => Math.abs(far[i] - mid) <= OFFER * holes[i].noise)
        return { ...x, on, mm: Math.max(...on.map((f) => Math.abs(Math.hypot(...sub(across(f), x.c)) - mid))) }
      }).filter((x) => x.on.length >= 3).sort((a, b) => b.on.length - a.on.length || a.mm - b.mm)[0]
      const ring = best ?? (holes.length > 3 ? { about: null, on: holes, ...ringOn(holes.map(across), w.dir) } : null)
      if (!ring?.c) continue
      const [u, v] = framed(w.dir)
      const R = mean(ring.on.map((f) => Math.hypot(...sub(across(f), ring.c))), wAll(ring.on))
      const even = evenly(ring.on.map((f) => (Math.atan2(dot(sub(across(f), ring.c), v), dot(sub(across(f), ring.c), u)) * DEG + 360) % 360))
      const cost = Math.max(...ring.on.map((f) => moved(f, lift(f, plus(ring.c, unit(sub(across(f), ring.c)), R)))))
      const base = { needs: w.key, members: ring.on.map((f) => f.id), about: ring.about }
      const circle = { ...base, key: key('circle', ring.on, `@${ring.about}`), kind: 'circle', mm: ring.mm, off: cost }
      add(circle)
      if (even && cost <= OFFER) add({ ...base, needs: circle.key, key: key('even', ring.on), kind: 'even', n: even.n, deg: even.off, off: (((even.off / DEG) * R) / Math.min(...ring.on.map((f) => f.noise))) * Math.SQRT1_2 })
    }
    // In one plane.
    const flats = list.filter((f) => f.kind === 'flat')
    const height = (f) => dot(s.get(f.id).at, w.dir)
    for (const q of heaped([...flats].sort((a, b) => height(a) - height(b)), (p, f) => height(f) - height(p[0]) <= OFFER * Math.max(f.noise, p[0].noise))) {
      if (q.length < 2) continue
      const h = mean(q.map(height), wAll(q))
      add({ key: key('level', q), kind: 'level', needs: w.key, members: q.map((f) => f.id), mm: Math.max(...q.map((f) => Math.abs(height(f) - h))), off: Math.max(...q.map((f) => moved(f, plus(s.get(f.id).at, w.dir, h - height(f))))) })
    }
    // Through the zero point: an axis, the axes made one, a plane.
    if (w.axis !== null) {
      for (const [q, c] of axes.map((a, i) => [a, middles[i]])) {
        const mm = Math.hypot(...c)
        if (mm < 1) add({ key: key('zero', q), kind: 'zero', needs: w.key, members: q.map((f) => f.id), mm, off: Math.max(...q.map((f) => moved(f, lift(f, [0, 0, 0])))) })
      }
      for (const f of flats) if (Math.abs(height(f)) < 1) add({ key: key('zero', [f]), kind: 'zero', needs: w.key, members: [f.id], mm: Math.abs(height(f)), off: moved(f, plus(s.get(f.id).at, w.dir, -height(f))) })
    }
  }
  return out.map((r) => ({ ...r, on: r.off <= TAKE }))
}

/** Two directions square to dir to count angles by: from X where it is Z's, and so on round. */
export function framed(dir) {
  const k = dir.findIndex((v) => Math.abs(v) > 1 - 1e-9)
  return k < 0 ? across(dir) : [AXES[(k + 1) % 3], AXES[(k + 2) % 3]]
}
/** The circle through places in a plane square to dir: { c, mm: the furthest off it }. */
function ringOn(places, dir) {
  const [u, v] = framed(dir)
  const m = [0, 1, 2].map((i) => mean(places.map((p) => p[i]), places.map(() => 1)))
  const x = least([0, 0, mean(places.map((p) => Math.hypot(...sub(p, m))), places.map(() => 1))], ([a, b, R], J = null) =>
    Float64Array.from(places, (p, i) => {
      const w = plus(plus(sub(p, m), u, -a), v, -b)
      const l = Math.hypot(...w) || 1e-9
      if (J) (J[0][i] = -dot(w, u) / l), (J[1][i] = -dot(w, v) / l), (J[2][i] = -1)
      return l - R
    }),
  )
  const c = plus(plus(m, u, x[0]), v, x[1])
  return { c, mm: Math.max(...places.map((p) => Math.abs(Math.hypot(...sub(p, c)) - x[2]))) }
}

// ---- made exact

/**
 * The faces with the relations of on (their keys) held and the numbers chosen: { surfaces: id → surface, numbers: [{ key,
 * kind: 'size' | 'angle' | 'circle' | 'height', members, from (a height's: the face it is taken from, null for the zero point), free, noise, offers,
 * v: the one held, null while its own is }] }. set: key → a number, or null for the free one; none said, the likeliest.
 */
export function madeExact(faces, relations, on, set = new Map()) {
  const holds = (r) => on.has(r.key) && (!r.needs || holds(relations.find((x) => x.key === r.needs)))
  const rules = relations.filter(holds)
  const of = (kind) => rules.filter((r) => r.kind === kind)
  const byId = new Map(faces.map((f) => [f.id, f]))
  const dir = new Map(of('way').flatMap((r) => r.members.map((id) => [id, r.dir])))
  const numbers = []
  const chosen = (n) => {
    n.v = set.has(n.key) ? set.get(n.key) : likely(n.offers)
    numbers.push(n)
    return n.v ?? n.free
  }
  const weight = (ids) => ids.map((id) => byId.get(id).n / byId.get(id).noise ** 2)
  const s = new Map()

  // Sizes, those that are one together.
  const taken = new Set()
  for (const ids of [...of('size').map((r) => r.members), ...faces.map((f) => [f.id])]) {
    const list = ids.filter((id) => !taken.has(id)).map((id) => byId.get(id))
    if (!list.length) continue
    for (const f of list) taken.add(f.id)
    const [f] = list
    const own = list.map((x) => heldFit(x, { dir: dir.get(x.id) ?? null }))
    const noise = Math.min(...list.map((x) => x.noise))
    if (f.kind === 'flat') s.set(f.id, own[0])
    else if (f.kind === 'cone') {
      const free = own[0].halfAngle
      const offers = offersFor(free, 1, { steps: [5, 1, 0.5] }).map((o) => ({ ...o, off: costOf(f, heldFit(f, { dir: dir.get(f.id) ?? null, k: o.v })) }))
      const k = chosen({ key: `angle:${f.id}`, kind: 'angle', members: [f.id], free, noise, offers })
      s.set(f.id, heldFit(f, { dir: dir.get(f.id) ?? null, k }))
    } else {
      const free = 2 * mean(own.map((x) => x.r), weight(list.map((x) => x.id)))
      const d = chosen({ key: `size:${f.id}`, kind: 'size', members: list.map((x) => x.id), free, noise, offers: offersFor(free, noise, { side: f.kind === 'ball' ? null : f.s.out ? 'boss' : 'bore', by: 0.5 }) })
      for (const x of list) s.set(x.id, heldFit(x, { dir: dir.get(x.id) ?? null, r: d / 2 }))
    }
  }

  // Where they stand: axes made one, then the zero point, then the circles about them.
  const shift = (id, d, c) => s.set(id, { ...s.get(id), at: plus(c, d, dot(s.get(id).at, d)) })
  const place = (id) => beside(s.get(id).at, dir.get(id))
  for (const r of of('axis')) {
    const c = [0, 1, 2].map((i) => mean(r.members.map((id) => place(id)[i]), weight(r.members)))
    for (const id of r.members) shift(id, dir.get(id), c)
  }
  for (const r of of('zero')) {
    const flat = byId.get(r.members[0]).kind === 'flat'
    // Axes held to one go together, whichever of them was found near the zero point.
    const all = new Set([...r.members, ...of('axis').filter((a) => a.members.some((id) => r.members.includes(id))).flatMap((a) => a.members)])
    for (const id of all) flat ? s.set(id, { ...s.get(id), at: place(id) }) : shift(id, dir.get(id), [0, 0, 0])
  }
  for (const r of of('circle')) {
    const d = dir.get(r.members[0])
    const at = r.members.map(place)
    const c = r.about !== null ? place(r.about) : ringOn(at, d).c
    const w = weight(r.members)
    const free = 2 * mean(at.map((p) => Math.hypot(...sub(p, c))), w)
    const noise = Math.min(...r.members.map((id) => byId.get(id).noise))
    const R = chosen({ key: `circle:${r.members[0]}`, kind: 'circle', members: r.members, free, noise, offers: offersFor(free, noise, { by: 0.5 }) }) / 2
    const [u, v] = framed(d)
    let angles = at.map((p) => (Math.atan2(dot(sub(p, c), v), dot(sub(p, c), u)) * DEG + 360) % 360)
    if (of('even').some((e) => e.needs === r.key)) {
      const e = evenly(angles)
      // Its first at a whole degree, where the scan cannot tell.
      const whole = Math.round(e.first)
      const turn = ((Math.abs(whole - e.first) / DEG) * R) / noise <= TAKE ? whole - e.first : 0
      angles = e.at.map((a) => a + turn)
    }
    r.members.forEach((id, i) => shift(id, d, plus(plus(c, u, R * Math.cos(angles[i] / DEG)), v, R * Math.sin(angles[i] / DEG))))
  }

  // Flat faces of one direction: those in one plane together, the others at a round height from the first.
  for (const way of of('way')) {
    const d = way.dir
    const flats = faces.filter((f) => f.kind === 'flat' && way.members.includes(f.id)).map((f) => f.id)
    const levels = [...of('level').filter((r) => r.needs === way.key).map((r) => r.members)]
    for (const id of flats) if (!levels.some((l) => l.includes(id))) levels.push([id])
    levels.sort((a, b) => Math.min(...a.map((id) => flats.indexOf(id))) - Math.min(...b.map((id) => flats.indexOf(id))))
    let base = null
    for (const ids of levels) {
      const zero = of('zero').some((r) => ids.includes(r.members[0]))
      let h = zero ? 0 : mean(ids.map((id) => dot(s.get(id).at, d)), weight(ids))
      // The first from the zero point, where the direction is one of the part's own.
      const from = base ?? (way.axis !== null ? { id: null, h: 0 } : null)
      if (from && !zero) {
        const noise = Math.min(...ids.map((id) => byId.get(id).noise))
        const free = Math.abs(h - from.h)
        const v = chosen({ key: `height:${ids[0]}`, kind: 'height', members: ids, from: from.id, free, noise, offers: offersFor(free, noise) })
        h = from.h + Math.sign(h - from.h) * v
      }
      base ??= { id: ids[0], h }
      for (const id of ids) s.set(id, { ...s.get(id), at: plus(s.get(id).at, d, h - dot(s.get(id).at, d)) })
    }
  }
  return { surfaces: s, numbers }
}
