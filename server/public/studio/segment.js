// SPDX-License-Identifier: AGPL-3.0-only
// A scan cut into its faces (PARITY.md X4): regions of triangles, each flat,
// round, a cone, a ball, a ring, pulled along a direction, turned about an
// axis, or free. By growing: a small patch where the surface bends least is
// fitted, what lies on that surface round it is taken in and the surface fitted
// again, until nothing more belongs; the flat ones first, for they are what
// most of the rest leans on. What no simple surface takes is free, unless its
// normals say it was pulled or turned.
//
// The page's worker runs it on the scan it shows, the service on the same
// triangles; a region kept is the triangles, and its numbers are worked out
// from them (describe), so one put together by hand is told the same way.

import { alikeAt, ballOf, bentMiss, missOf, offBy, planeOf, pulledAlong, ringOf, roundOf, turnedAbout } from './surfit.js'
import { pickMesh } from '../mesh/meshpick.js'
import { quantile, sheetOf } from './meshgraph.js'

export const KINDS = ['flat', 'round', 'cone', 'ball', 'ring', 'pulled', 'turned', 'free']
/** Triangles a fit is made on at most, and a guess at what kind a patch is. */
const FIT_ON = 500
const GUESS_ON = 150
/** A cone, a ring or a ball flatter than this over what is seen of it is told no better than the simpler one before it: the miss must fall to this share. */
const WORTH = 0.75
/** A cylinder this much larger than what is seen of it is a flat that bows. */
const SHALLOW = 40
/** How much further off its surface a face may lie that has no edge where the rules end it: a real part is warped, and moulds and prints wave. */
const WARP = [1, 2, 4]
/** Patches that make no flat, one after another, before the flats are taken for found. */
const MOST_FLAT = 600
/** Patches of one size, one after another, that come to nothing before it is left: a thread or a free face has thousands. */
const MOST_FAILED = 200
/** A guess that misses by so many times what a region may is not tried again on the better part of its places. */
const HOPELESS = 1.2
/** A region this many triangles wide or less is the edge between two others. */
const SLIM = 2.6
const DEG = Math.PI / 180

/**
 * What the slider asks for: fine 0 (few, large regions) to 1 (every small face). T: the part's tolerance, mm.
 * { off: how far a triangle may lie from its region's surface, mm; deg: and lean from it; crease: a turn this great from one triangle to the next is an edge, degrees; least: the smallest region, mm² }.
 */
export function rulesOf(sheet, { fine = 0.5, T = 0.1 } = {}) {
  const by = 2 ** (1 - 2 * fine)
  const off = Math.max(4 * sheet.noise, 0.4 * T, 0.02) * by
  return { off, deg: Math.min(30, 22 * by), crease: 20 * by, least: Math.max(2, 40 * sheet.step ** 2 * 0.5) * by * by, noise: sheet.noise }
}

const dotOf = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The middles and normals of some triangles, as the fits take them. */
function placesOf(sheet, list, n = list.length, most = FIT_ON) {
  const m = Math.min(n, most)
  const by = n / m
  const P = new Float64Array(3 * m)
  const N = new Float64Array(3 * m)
  for (let i = 0; i < m; i++) {
    const t = list[Math.floor(i * by)]
    for (let k = 0; k < 3; k++) {
      P[3 * i + k] = sheet.at[3 * t + k]
      N[3 * i + k] = sheet.N[3 * t + k]
    }
  }
  return { P, N }
}

const widthOf = (P) => {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], P[i])
    hi[i % 3] = Math.max(hi[i % 3], P[i])
  }
  return Math.hypot(...hi.map((v, i) => v - lo[i]))
}

/** The simplest surface that holds the places within the rules, with its miss; null where none does. only: one kind, whatever its miss. tried: takes down every kind fitted. */
export function surfaceOf({ P, N }, rules, only = null, tried = null) {
  const wide = widthOf(P)
  const fits = {
    flat: () => planeOf(P, N),
    round: () => roundOf(P, N),
    cone: () => roundOf(P, N, { cone: true }),
    ball: () => ballOf(P, N),
    ring: () => ringOf(P, N),
  }
  const good = (m) => m.rms <= rules.off / 2 && m.deg <= Math.max(6, rules.deg / 2)
  let best = null
  for (const [kind, fit] of Object.entries(fits)) {
    if (only && kind !== only) continue
    const s = fit()
    if (tried) tried[kind] = s
    if (!s) continue
    // So large against what is seen of it that nothing says it bends.
    if (!only && s.r > SHALLOW * wide) continue
    if (!only && s.kind === 'cone' && (s.halfAngle < 0.3 || s.halfAngle > 89)) continue
    const miss = missOf(s, P, N)
    if (only) return { ...s, miss }
    if (!good(miss)) continue
    if (!best) best = { ...s, miss }
    // Another only where the simpler one leaves a pattern the noise does not.
    else if (best.miss.rms > 1.6 * rules.noise && miss.rms < WORTH * best.miss.rms) best = { ...s, miss }
  }
  return best
}

/** The same with the edge let go: the third of the places lying worst on the first of it are left out, and it is fitted to the rest. */
function guessOf(places, rules) {
  const tried = {}
  const s = surfaceOf(places, rules, null, tried)
  if (s) return s
  let best = null
  for (const kind of ['round', 'cone', 'ball', 'ring']) {
    let some = places
    let f = null
    for (let k = 0; k < 2; k++) {
      f = k ? surfaceOf(some, rules, kind) : tried[kind]
      if (!f) break
      // Two thirds of it nowhere near what was fitted to it all: the third left out is not what spoils it.
      if (!k && f.kind !== 'flat' && missOf(f, places.P, places.N).rms > HOPELESS * rules.off) f = null
      if (!f) break
      some = nearest(f, places, 0.67)
    }
    if (!f || f.r > SHALLOW * widthOf(some.P) || (kind === 'cone' && (f.halfAngle < 0.3 || f.halfAngle > 89))) continue
    const miss = missOf(f, some.P, some.N)
    if (miss.rms <= rules.off / 2 && miss.deg <= 6 && (!best || miss.rms < WORTH * best.miss.rms)) best = { ...f, miss }
    if (best && best.miss.rms < 1.6 * rules.noise) break
  }
  return best
}
/** The share of the places that lie best on a surface, by how far off and how leant. */
function nearest(s, { P, N }, share) {
  const n = P.length / 3
  const sign = s.kind === 'flat' || s.out ? 1 : -1
  const worst = Array.from({ length: n }, (_, i) => {
    const [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
    return Math.abs(offBy(s, x, y, z)) + 0.3 * (1 - sign * alikeAt(s, x, y, z, N[3 * i], N[3 * i + 1], N[3 * i + 2]))
  })
  const cap = quantile(worst, share)
  const kept = worst.flatMap((v, i) => (v <= cap ? [i] : []))
  const of = (A) => Float64Array.from(kept.flatMap((i) => [A[3 * i], A[3 * i + 1], A[3 * i + 2]]))
  return { P: of(P), N: of(N) }
}

/** How much the surface bends at each triangle: the most it turns to a neighbour two over, degrees a mm. */
function bends(sheet) {
  const { count, over, N, at } = sheet
  const out = new Float32Array(count)
  for (let t = 0; t < count; t++) {
    let most = 0
    for (let e = 0; e < 3; e++) {
      const s = over[3 * t + e]
      if (s < 0) {
        most = Math.max(most, 0.02)
        continue
      }
      for (let f = 0; f < 3; f++) {
        const q = over[3 * s + f]
        if (q < 0 || q === t) continue
        const x = N[3 * q] - N[3 * t]
        const y = N[3 * q + 1] - N[3 * t + 1]
        const z = N[3 * q + 2] - N[3 * t + 2]
        const d = Math.hypot(at[3 * q] - at[3 * t], at[3 * q + 1] - at[3 * t + 1], at[3 * q + 2] - at[3 * t + 2]) || 1e-6
        most = Math.max(most, Math.sqrt(x * x + y * y + z * z) / d)
      }
    }
    out[t] = most
  }
  return out
}

/** Triangles in the order they are begun from: where the surface bends least first, by 256 steps of it. */
function orderOf(bend) {
  const cap = quantile(Array.from({ length: Math.min(bend.length, 20000) }, (_, i) => bend[Math.floor((i * bend.length) / Math.min(bend.length, 20000))]), 0.98) || 1
  const n = new Uint32Array(257)
  const bin = (v) => Math.min(255, Math.floor((255 * v) / cap))
  for (let t = 0; t < bend.length; t++) n[bin(bend[t]) + 1]++
  for (let i = 0; i < 256; i++) n[i + 1] += n[i]
  const order = new Uint32Array(bend.length)
  for (let t = 0; t < bend.length; t++) order[n[bin(bend[t])]++] = t
  return order
}

/** What the segmenting needs of a mesh whatever the slider says, made once: kept on the sheet. */
export const ready = (sheet) => (sheet.order ??= orderOf((sheet.bend ??= bends(sheet))))

/** Work done in steps, all of it at once. */
export function atOnce(steps) {
  for (;;) {
    const { value, done } = steps.next()
    if (done) return value
  }
}

/**
 * The scan in regions, in steps to pause between: { label: a region's number a triangle (0: none), regions: [{ id, … as describe says }] , rules }.
 */
function* segment(sheet, how = {}) {
  const rules = rulesOf(sheet, how)
  const { count, over, N, at, area } = sheet
  const order = ready(sheet)
  const { bend } = sheet
  const label = new Int32Array(count)
  // Which try a triangle was last taken into, and the tries that came to nothing: none begins again in one of its triangles.
  const seen = new Int32Array(count)
  const spent = new Uint8Array(count)
  const queue = new Uint32Array(count)
  let round = 0
  let next = 1
  const surfaces = []

  /** Triangles round one, joined, none of a region yet, that turn little from it: a patch to guess from. */
  function patch(from, most, deg) {
    round++
    const least = Math.cos(deg * DEG)
    let tail = 0
    queue[tail++] = from
    seen[from] = round
    for (let head = 0; head < tail && tail < most; head++) {
      const t = queue[head]
      for (let e = 0; e < 3 && tail < most; e++) {
        const s = over[3 * t + e]
        if (s < 0 || label[s] || seen[s] === round) continue
        if (N[3 * from] * N[3 * s] + N[3 * from + 1] * N[3 * s + 1] + N[3 * from + 2] * N[3 * s + 2] < least) continue
        seen[s] = round
        queue[tail++] = s
      }
    }
    return tail
  }

  /** All that is of no region yet and joined to one without an edge of the part between. */
  function joinedTo(from) {
    round++
    const least = Math.cos(rules.crease * DEG)
    let tail = 0
    queue[tail++] = from
    seen[from] = round
    for (let head = 0; head < tail; head++) {
      const t = queue[head]
      for (let e = 0; e < 3; e++) {
        const s = over[3 * t + e]
        if (s < 0 || label[s] || seen[s] === round) continue
        if (N[3 * t] * N[3 * s] + N[3 * t + 1] * N[3 * s + 1] + N[3 * t + 2] * N[3 * s + 2] < least) continue
        seen[s] = round
        queue[tail++] = s
      }
    }
    return tail
  }

  /** All that lies on a surface, joined to the one begun from: how many, in queue. The surface is fitted again as it grows. */
  function grow(from, s0, off = rules.off) {
    let s = s0
    let tail = 0
    for (let pass = 0; pass < 2; pass++) {
      round++
      const least = Math.cos(rules.deg * DEG)
      const kind = s.kind
      let again = 400
      tail = 0
      queue[tail++] = from
      seen[from] = round
      for (let head = 0; head < tail; head++) {
        const t = queue[head]
        for (let e = 0; e < 3; e++) {
          const q = over[3 * t + e]
          if (q < 0 || label[q] || seen[q] === round) continue
          const o = 3 * q
          if (Math.abs(offBy(s, at[o], at[o + 1], at[o + 2])) > off) continue
          const d = alikeAt(s, at[o], at[o + 1], at[o + 2], N[o], N[o + 1], N[o + 2])
          if ((kind === 'flat' || s.out ? d : -d) < least) continue
          seen[q] = round
          queue[tail++] = q
        }
        if (pass === 0 && tail > again) {
          again = tail * 3
          s = surfaceOf(placesOf(sheet, queue, tail), rules, kind) ?? s
        }
      }
      if (tail < 4) break
      s = surfaceOf(placesOf(sheet, queue, tail), rules, kind) ?? s
    }
    return { tail, s }
  }

  const areaOf = (n) => {
    let a = 0
    for (let i = 0; i < n; i++) a += area[queue[i]]
    return a
  }
  /**
   * How a region just grown ends: its edge, and how much of that is no end of the face: it goes on as smoothly, and bends no
   * more there than inside (into a round beside it, it does). open: only where what follows is of no region yet.
   */
  function ends(n, deg, open) {
    const least = Math.cos(deg * DEG)
    const by = Math.max(1, Math.floor(n / 500))
    const inside = []
    for (let i = 0; i < n; i += by) inside.push(bend[queue[i]])
    const mid = quantile(inside, 0.5)
    const most = 2.5 * mid + 0.004
    // Nor much less: a round runs out into the face beside it.
    const few = 0.4 * mid - 0.004
    let [edge, on] = [0, 0]
    for (let i = 0; i < n; i++) {
      const t = queue[i]
      for (let e = 0; e < 3; e++) {
        const q = over[3 * t + e]
        if (q >= 0 && seen[q] === round) continue
        edge++
        if (q < 0 || (open && label[q]) || N[3 * t] * N[3 * q] + N[3 * t + 1] * N[3 * q + 1] + N[3 * t + 2] * N[3 * q + 2] < least) continue
        // A little further on, clear of the edge.
        let far = q
        for (let f = 0; f < 3; f++) if (over[3 * q + f] >= 0 && seen[over[3 * q + f]] !== round) far = over[3 * q + f]
        if (bend[far] < most && bend[far] > few) on++
      }
    }
    return { on, edge }
  }

  /**
   * A flat grown on a face that bends: it stops where the bend leaves it, with the surface going on as smoothly beyond, and
   * bows inside. A flat face whose edges are rounded goes on smoothly too, and does not bow; one a little warped bows, and ends at edges.
   */
  function onBend(n, s) {
    const { on, edge } = ends(n, 6, false)
    if (on < 0.25 * edge) return false
    const { P, N: M } = placesOf(sheet, queue, n)
    const flat = missOf(s, P, M)
    return bentMiss(s, P) < (on > 0.6 * edge && flat.rms > 1.6 * rules.noise ? 0.92 : 0.75) * flat.rms
  }

  /** A round face grown on a free one: it ends in the midst of what goes on as smoothly, and lies on it with a pattern. */
  function onFree(n, s) {
    const { on, edge } = ends(n, 9, true)
    return on > 0.35 * edge && (s.miss?.rms ?? 0) > 1.4 * rules.noise
  }

  function take(n, s) {
    for (let i = 0; i < n; i++) label[queue[i]] = next
    surfaces[next++] = s
  }

  // ---- the flat ones
  let failed = 0
  for (const t of order) {
    if (label[t] || spent[t]) continue
    if (failed > MOST_FLAT) break
    yield
    const n = patch(t, GUESS_ON, rules.deg / 3)
    if (n < 12) {
      spent[t] = 1
      failed += 0.1
      continue
    }
    const s = surfaceOf(placesOf(sheet, queue, n, GUESS_ON), rules, 'flat')
    if (!s || s.miss.rms > rules.off / 2) {
      for (let i = 0; i < n / 4; i++) spent[queue[i]] = 1
      failed++
      continue
    }
    // One that stops in the midst of the face may be a face a little warped: with more room it reaches its edges, or it is no flat.
    let g = null
    let bent = true
    for (const by of WARP) {
      g = grow(t, s, by * rules.off)
      if (g.tail < 12 || areaOf(g.tail) < rules.least) break
      bent = onBend(g.tail, g.s)
      if (!bent) break
    }
    if (!bent) {
      take(g.tail, g.s)
      failed = 0
    } else {
      for (let i = 0; i < g.tail; i++) spent[queue[i]] = 1
      failed++
    }
  }

  // ---- the rest: what a patch is, then all of it
  spent.fill(0)
  for (const size of [900, 220, 60]) {
    failed = 0
    for (const t of order) {
      if (label[t] || spent[t]) continue
      if (failed > MOST_FAILED) break
      yield
      const n = patch(t, size, 75)
      const fits = n >= Math.min(size / 3, 40) ? guessOf(placesOf(sheet, queue, n, GUESS_ON), rules) : null
      if (!fits || fits.kind === 'flat') {
        // Its near ones would say the same.
        for (let i = 0; i < Math.min(n, size / 2); i++) spent[queue[i]] = 1
        failed++
        continue
      }
      let g = null
      let free = true
      for (const by of WARP) {
        g = grow(t, fits, by * rules.off)
        if (g.tail < 20 || areaOf(g.tail) < rules.least) break
        free = onFree(g.tail, g.s)
        if (!free) break
      }
      if (!free) {
        take(g.tail, g.s)
        failed = 0
      } else {
        for (let i = 0; i < Math.max(1, g.tail / 2); i++) spent[queue[i]] = 1
        failed++
      }
    }
    spent.fill(0)
  }

  yield
  // ---- a strip along an edge, a triangle or two wide: the edge itself, rounded by the scanner. What it lies by takes it.
  const crumbs = []
  const slim = new Set()
  {
    const own = new Float64Array(next)
    const rim = new Float64Array(next)
    for (let t = 0; t < count; t++) {
      if (!label[t]) continue
      own[label[t]] += area[t]
      for (let e = 0; e < 3; e++) if (over[3 * t + e] < 0 || label[over[3 * t + e]] !== label[t]) rim[label[t]] += 0.8 * sheet.step
    }
    for (let id = 1; id < next; id++) if (own[id] < SLIM * sheet.step * rim[id] * 0.5) slim.add(id)
  }
  for (let t = 0; t < count; t++) if (slim.has(label[t])) (label[t] = -1), crumbs.push(t)

  // ---- what is left: joined runs of it, free or not; the crumbs go to what they lie on, or to none
  for (let t = 0; t < count; t++) {
    if (label[t]) continue
    const n = joinedTo(t)
    let rim = 0
    for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) if (over[3 * queue[i] + e] < 0 || seen[over[3 * queue[i] + e]] !== round) rim += 0.8 * sheet.step
    const a = areaOf(n)
    if (a >= 2 * rules.least && a >= SLIM * sheet.step * rim * 0.5) take(n, null)
    else {
      for (let i = 0; i < n; i++) (label[queue[i]] = -1), crumbs.push(queue[i])
    }
  }
  settle(sheet, label, surfaces, crumbs, rules)
  yield
  joined(sheet, label, surfaces, rules)
  yield
  islands(sheet, label, surfaces)
  threads(sheet, label, surfaces)
  return { label, rules, surfaces, kinds: new Map(surfaces.flatMap((s, id) => (id ? [[id, s?.kind ?? null]] : []))) }
}

/** Neighbours that are one face after all, begun from two sides of it: put together where one surface holds both. */
function joined(sheet, label, surfaces, rules) {
  const to = new Map()
  const root = (id) => {
    while (to.has(id)) id = to.get(id)
    return id
  }
  const sizes = new Map()
  for (const l of label) if (l > 0) sizes.set(l, (sizes.get(l) ?? 0) + 1)
  const lists = new Map([...sizes].map(([id, n]) => [id, { at: new Uint32Array(n), n: 0 }]))
  for (let t = 0; t < label.length; t++) {
    const l = lists.get(label[t])
    if (l) l.at[l.n++] = t
  }
  const some = (id, n) => {
    const { at } = lists.get(id)
    return Array.from({ length: Math.min(n, at.length) }, (_, i) => at[Math.floor((i * at.length) / Math.min(n, at.length))])
  }
  for (const m of meetings(sheet, label).sort((p, q) => q.length - p.length)) {
    const [a, b] = [root(m.a), root(m.b)]
    if (a === b || Math.abs(m.angleDeg) > 14) continue
    const [s, r] = [surfaces[a], surfaces[b]]
    if (!s && !r) to.set(b, a)
    else {
      const [big, small] = (sizes.get(a) ?? 0) >= (sizes.get(b) ?? 0) ? [a, b] : [b, a]
      const kind = surfaces[big]?.kind
      if (!kind) continue
      const total = sizes.get(a) + sizes.get(b)
      // Each with its share, the smaller with enough to be heard.
      const share = Math.max(60, Math.round((400 * sizes.get(small)) / total))
      const list = [...some(big, 400), ...some(small, share)]
      const f = surfaceOf(placesOf(sheet, list), rules, kind)
      if (!f) continue
      const own = placesOf(sheet, some(small, share))
      const near = nearest(f, own, 0.75)
      // Two flats that run on into each other all but in line are one face, warped: the room a warped one had is theirs.
      const room = s && r && kind === 'flat' && r.kind === s.kind && dotOf(s.normal, r.normal) > Math.cos(4 * DEG) && Math.abs(m.angleDeg) < 4 ? 2 * rules.off : Math.max(rules.off / 2, 1.5 * rules.noise)
      if (f.miss.rms > room || missOf(f, near.P, near.N).rms > 1.3 * room) continue
      surfaces[big] = f
      to.set(small, big)
    }
    const [k, l] = to.has(b) && to.get(b) === a ? [a, b] : to.get(a) === b ? [b, a] : [a, b]
    const A = lists.get(k)
    const B = lists.get(l)
    const all = new Uint32Array(A.at.length + B.at.length)
    all.set(A.at)
    all.set(B.at, A.at.length)
    lists.set(k, { at: all, n: all.length })
    sizes.set(k, all.length)
  }
  if (to.size) for (let t = 0; t < label.length; t++) if (label[t] > 0) label[t] = root(label[t])
}

/**
 * A small patch in the midst of a free face, called flat or a ball because it bows no more than the noise there, is that
 * face's: most of its edge is no edge, the face going on as smoothly and bending as it does.
 */
function islands(sheet, label, surfaces) {
  const { over, N, bend, area } = sheet
  const least = Math.cos(9 * DEG)
  const own = new Float64Array(surfaces.length)
  const bends = surfaces.map(() => [])
  for (let t = 0; t < label.length; t++) {
    if (label[t] <= 0) continue
    own[label[t]] += area[t]
    if (bends[label[t]].length < 2000) bends[label[t]].push(bend[t])
  }
  const most = bends.map((b) => (b.length ? 2.5 * quantile(b, 0.5) + 0.004 : 0))
  const rim = new Int32Array(surfaces.length)
  const into = new Map()
  for (let t = 0; t < label.length; t++) {
    const a = label[t]
    if (a <= 0 || !surfaces[a]) continue
    for (let e = 0; e < 3; e++) {
      const q = over[3 * t + e]
      if (q >= 0 && label[q] === a) continue
      rim[a]++
      if (q < 0 || label[q] <= 0 || surfaces[label[q]] || own[label[q]] < 3 * own[a]) continue
      if (N[3 * t] * N[3 * q] + N[3 * t + 1] * N[3 * q + 1] + N[3 * t + 2] * N[3 * q + 2] < least) continue
      let far = q
      for (let f = 0; f < 3; f++) if (over[3 * q + f] >= 0 && label[over[3 * q + f]] === label[q]) far = over[3 * q + f]
      if (bend[far] > most[a]) continue
      const by = into.get(a) ?? new Map()
      by.set(label[q], (by.get(label[q]) ?? 0) + 1)
      into.set(a, by)
    }
  }
  const to = new Map()
  for (const [a, by] of into) for (const [b, n] of by) if (n > 0.5 * rim[a]) to.set(a, b)
  if (to.size) for (let t = 0; t < label.length; t++) label[t] = to.get(label[t]) ?? label[t]
}

/** Slivers that meet, this many or more, may be a thread. */
const THREAD = 6

/**
 * A thread is no many small faces: narrow regions that meet one another, and whose normals all fit one screw about one axis,
 * are put together as one free one. What was turned with no rise is left as it is: those are steps and grooves.
 */
function threads(sheet, label, surfaces) {
  const { over, area, step } = sheet
  const own = new Float64Array(surfaces.length)
  const rim = new Float64Array(surfaces.length)
  const beside = new Map()
  for (let t = 0; t < label.length; t++) {
    const a = label[t]
    if (a <= 0) continue
    own[a] += area[t]
    for (let e = 0; e < 3; e++) {
      const b = over[3 * t + e] < 0 ? -1 : label[over[3 * t + e]]
      if (b === a) continue
      rim[a] += 0.8 * step
      if (b > 0) beside.set(a, (beside.get(a) ?? new Set()).add(b))
    }
  }
  const narrow = (id) => own[id] > 0 && 2 * own[id] < 8 * step * rim[id]
  const done = new Set()
  const to = new Map()
  for (const start of beside.keys()) {
    if (done.has(start) || !narrow(start)) continue
    const some = new Set([start])
    for (const id of some) for (const b of beside.get(id) ?? []) if (narrow(b)) some.add(b)
    for (const id of some) done.add(id)
    if (some.size < THREAD) continue
    const list = []
    for (let t = 0; t < label.length; t++) if (some.has(label[t])) list.push(t)
    const { P, N } = placesOf(sheet, list, list.length, 2000)
    const turn = turnedAbout(P, N)
    if (!turn || turn.off > 9 || Math.abs(turn.pitch) < 0.05) continue
    for (const id of some) to.set(id, start)
    surfaces[start] = null
  }
  if (to.size) for (let t = 0; t < label.length; t++) label[t] = to.get(label[t]) ?? label[t]
}

/** Triangles a mesh is cut into regions on, about: a larger one is first made coarser. */
const MOST = 250000

/**
 * The mesh coarser: its places put together by cells of a grid: { mesh (as meshpick.js pickMesh takes it: its positions),
 * at: the cell of each corner of the fine one, cells, of: the cells of each corner of the coarse one }.
 */
function coarser(mesh, area, most) {
  const { positions: P, count, corners } = mesh
  let whole = 0
  for (let t = 0; t < count; t++) whole += area[t]
  const cell = Math.sqrt((2.2 * whole) / most)
  const n = corners.count
  const at = new Int32Array(n)
  let size = 1024
  while (size < 2 * n) size *= 2
  const table = new Int32Array(size).fill(-1)
  const keys = []
  const sum = []
  for (let v = 0; v < n; v++) {
    const o = 3 * corners.first[v]
    const k = [Math.floor(P[o] / cell), Math.floor(P[o + 1] / cell), Math.floor(P[o + 2] / cell)]
    let h = (Math.imul(k[0], 73856093) ^ Math.imul(k[1], 19349663) ^ Math.imul(k[2], 83492791)) >>> 0
    h = (h ^ (h >>> 13)) & (size - 1)
    let c = table[h]
    while (c >= 0 && (keys[3 * c] !== k[0] || keys[3 * c + 1] !== k[1] || keys[3 * c + 2] !== k[2])) {
      h = (h + 1) & (size - 1)
      c = table[h]
    }
    if (c < 0) {
      c = table[h] = sum.length / 4
      keys.push(...k)
      sum.push(0, 0, 0, 0)
    }
    sum[4 * c] += P[o]
    sum[4 * c + 1] += P[o + 1]
    sum[4 * c + 2] += P[o + 2]
    sum[4 * c + 3]++
    at[v] = c
  }
  const out = []
  const of = []
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [at[corners.of[3 * t]], at[corners.of[3 * t + 1]], at[corners.of[3 * t + 2]]]
    if (a === b || b === c || a === c) continue
    for (const x of [a, b, c]) {
      out.push(sum[4 * x] / sum[4 * x + 3], sum[4 * x + 1] / sum[4 * x + 3], sum[4 * x + 2] / sum[4 * x + 3])
      of.push(x)
    }
  }
  return { positions: Float32Array.from(out), of, at, cells: sum.length / 4 }
}

/** The coarser mesh of one, of about so many triangles, made once: kept on its sheet. */
function coarseOf(mesh, sheet, most) {
  const all = (sheet.coarse ??= new Map())
  if (!all.has(most)) {
    const got = coarser(mesh, sheet.area, most)
    all.set(most, { ...got, sheet: sheetOf(pickMesh(got.positions)) })
  }
  return all.get(most)
}

/** A first look at a mesh's regions while the slider is moved: cut on a coarser one of about so many triangles, where it has more than twice as many. */
export const GLANCE = 80000
/** What a first look needs, made while nobody waits for it. */
export const readyToGlance = (mesh, sheet) => ready(coarseOf(mesh, sheet, GLANCE).sheet)

/**
 * A mesh in regions, whatever its size, in steps to pause between: { label, rules, kinds }. One of millions of triangles is
 * cut on a coarser one of about `most`, and each of its triangles goes to the region there whose surface it lies on best.
 * sheet: the mesh's own (meshgraph.js).
 */
export function* segmentMesh(mesh, sheet, how = {}, most = MOST) {
  if (mesh.count <= 1.6 * most) return yield* segment(sheet, how)
  const c = coarseOf(mesh, sheet, most)
  const got = yield* segment(c.sheet, how)
  yield
  // The regions that meet in each cell: four at most.
  const near = new Int32Array(4 * c.cells)
  for (let k = 0; k < c.of.length; k++) {
    const l = got.label[(k / 3) | 0]
    const o = 4 * c.of[k]
    for (let i = 0; i < 4 && l > 0; i++) {
      if (near[o + i] === l) break
      if (near[o + i]) continue
      near[o + i] = l
      break
    }
  }
  const { at, N, count } = sheet
  const { of } = mesh.corners
  const label = new Int32Array(count)
  const some = []
  for (let t = 0; t < count; t++) {
    some.length = 0
    for (let k = 0; k < 3; k++) {
      const o = 4 * c.at[of[3 * t + k]]
      for (let i = 0; i < 4 && near[o + i]; i++) if (!some.includes(near[o + i])) some.push(near[o + i])
    }
    if (some.length < 2) {
      label[t] = some[0] ?? 0
      continue
    }
    let best = Infinity
    const o = 3 * t
    for (const l of some) {
      const s = got.surfaces[l]
      const off = s ? Math.abs(offBy(s, at[o], at[o + 1], at[o + 2])) + 0.5 * c.sheet.step * (1 - (s.kind === 'flat' || s.out ? 1 : -1) * alikeAt(s, at[o], at[o + 1], at[o + 2], N[o], N[o + 1], N[o + 2])) : got.rules.off
      if (off < best) (best = off), (label[t] = l)
    }
  }
  return { ...got, label }
}

/** Crumbs taken in by the region beside each whose surface it lies nearest, ring by ring; what lies on none is of none. */
function settle(sheet, label, surfaces, crumbs, rules) {
  const { over, at } = sheet
  let left = crumbs
  for (let k = 0; k < 12 && left.length; k++) {
    const to = []
    const rest = []
    for (const t of left) {
      let best = 0
      let d = 6 * rules.off
      for (let e = 0; e < 3; e++) {
        const q = over[3 * t + e]
        if (q < 0 || label[q] <= 0) continue
        const s = surfaces[label[q]]
        const off = s ? Math.abs(offBy(s, at[3 * t], at[3 * t + 1], at[3 * t + 2])) : 5 * rules.off
        if (off < d) (d = off), (best = label[q])
      }
      if (best) to.push(t, best)
      else rest.push(t)
    }
    if (!to.length) break
    for (let i = 0; i < to.length; i += 2) label[to[i]] = to[i + 1]
    left = rest
  }
  for (const t of left) label[t] = 0
}

/** The numbers a region is listed by: its kind and surface, unless its kind is given (kinds: by region). was: segment's own kinds. */
export function describe(sheet, label, rules, { kinds = new Map(), was = new Map(), only = null } = {}) {
  const lists = new Map()
  const sizes = new Map()
  for (let t = 0; t < label.length; t++) if (label[t] > 0) sizes.set(label[t], (sizes.get(label[t]) ?? 0) + 1)
  for (const [id, n] of sizes) if (!only || only.has(id)) lists.set(id, { list: new Uint32Array(n), n: 0, area: 0, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] })
  for (let t = 0; t < label.length; t++) {
    const l = label[t] > 0 && lists.get(label[t])
    if (!l) continue
    l.list[l.n++] = t
    l.area += sheet.area[t]
    for (let k = 0; k < 3; k++) {
      const v = sheet.at[3 * t + k]
      if (v < l.box[k]) l.box[k] = v
      if (v > l.box[3 + k]) l.box[3 + k] = v
    }
  }
  const deep = depths(sheet, label)
  return [...lists].map(([id, { list, n, area, box }]) => {
    const places = placesOf(sheet, list, n)
    const given = kinds.get(id) ?? null
    const s = told(places, rules, given, was.get(id))
    return { id, ...s, ...(given ? { given: true } : {}), triangles: n, area, box: { min: box.slice(0, 3), max: box.slice(3) }, seed: seedOf(sheet, deep, list, n) }
  })
}

/** What some places are, as a region says it: { kind, at, axis | normal | dir, r, …, rms (mm), deg }. given: held to that kind; was: the kind it was grown as, null for one no simple surface took, undefined where that is not known. */
export function told(places, rules, given = null, was = undefined) {
  const { P, N } = places
  const loose = { ...rules, off: 1.6 * rules.off, deg: 1.3 * rules.deg }
  const simple = ['flat', 'round', 'cone', 'ball', 'ring']
  const s = !given || simple.includes(given) ? surfaceOf(places, loose, given ?? was ?? null) : null
  if (s && (given || was || (was === undefined ? s.miss.rms <= loose.off / 2 : s.kind !== 'flat' && s.miss.rms <= rules.off / 2))) {
    const { miss, ...rest } = s
    return { ...rest, rms: miss.rms, deg: miss.deg }
  }
  const mean = [0, 1, 2].map((k) => P.reduce((t, v, i) => (i % 3 === k ? t + (3 * v) / P.length : t), 0))
  const pull = !given || given === 'pulled' ? pulledAlong(N) : null
  if (pull && (given || (pull.off < 2.5 && pull.draftDeg < 20))) return { kind: 'pulled', at: mean, dir: pull.dir, draftDeg: pull.draftDeg, rms: null, deg: pull.off }
  const turn = !given || given === 'turned' ? turnedAbout(P, N) : null
  if (turn && (given || (turn.off < 2.5 && Math.abs(turn.pitch) < 0.05))) return { kind: 'turned', at: turn.at, axis: turn.axis, rms: null, deg: turn.off }
  return { kind: 'free', at: mean, rms: null, deg: null }
}

/** How many triangles each lies in from the border of its region (0 on it). */
function depths({ over, count }, label) {
  const deep = new Int32Array(count).fill(-1)
  const queue = new Uint32Array(count)
  let tail = 0
  for (let t = 0; t < count; t++) {
    if (label[t] <= 0) continue
    for (let e = 0; e < 3; e++) {
      const q = over[3 * t + e]
      if (q >= 0 && label[q] === label[t]) continue
      deep[t] = 0
      queue[tail++] = t
      break
    }
  }
  for (let head = 0; head < tail; head++) {
    const t = queue[head]
    for (let e = 0; e < 3; e++) {
      const q = over[3 * t + e]
      if (q >= 0 && deep[q] < 0 && label[q] === label[t]) (deep[q] = deep[t] + 1), (queue[tail++] = q)
    }
  }
  return deep
}

/** The triangle furthest in from a region's border, by its middle: what stands for it where a place of it is asked for. */
function seedOf(sheet, deep, list, n) {
  let best = list[0]
  for (let i = 1; i < n; i++) if (deep[list[i]] > deep[best]) best = list[i]
  return [0, 1, 2].map((k) => sheet.at[3 * best + k])
}

/**
 * The regions that meet: [{ a, b, length (mm, about), angleDeg (between the surfaces along where they meet: 0 is smooth, +
 * an outer edge, - an inner one) }].
 */
export function meetings(sheet, label) {
  const { over, N, at, step, count } = sheet
  const by = new Map()
  // The surface a little way in from the edge: the scanner rounds the edge itself.
  const inFrom = (t, away) => {
    for (let k = 0; k < 3; k++) {
      let far = 0
      let to = t
      for (let e = 0; e < 3; e++) {
        const q = over[3 * t + e]
        if (q < 0 || label[q] !== label[t]) continue
        const d = Math.hypot(at[3 * q] - at[3 * away], at[3 * q + 1] - at[3 * away + 1], at[3 * q + 2] - at[3 * away + 2])
        if (d > far) (far = d), (to = q)
      }
      t = to
    }
    return t
  }
  for (let t = 0; t < count; t++) {
    const a = label[t]
    if (a <= 0) continue
    for (let e = 0; e < 3; e++) {
      const s = over[3 * t + e]
      if (s < t) continue
      const b = label[s]
      if (b <= 0 || b === a) continue
      const key = a < b ? a * 1e6 + b : b * 1e6 + a
      const m = by.get(key) ?? { a: Math.min(a, b), b: Math.max(a, b), n: 0, deg: [] }
      m.n++
      if (m.deg.length < 400) {
        const [i, j] = [inFrom(t, s), inFrom(s, t)]
        const d = N[3 * i] * N[3 * j] + N[3 * i + 1] * N[3 * j + 1] + N[3 * i + 2] * N[3 * j + 2]
        // Out where the neighbour falls away under this one's plane.
        let fall = 0
        for (let k = 0; k < 3; k++) fall += (at[3 * j + k] - at[3 * i + k]) * N[3 * i + k]
        m.deg.push(((Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI) * (fall > 0 ? -1 : 1))
      }
      by.set(key, m)
    }
  }
  return [...by.values()].filter((m) => m.n >= 3).map(({ a, b, n, deg }) => ({ a, b, length: n * step * 0.8, angleDeg: quantile(deg, 0.5) }))
}

/** Two axes on one line, within so many degrees and mm. */
function inLine(a, b, deg, mm) {
  const d = Math.abs(a.axis[0] * b.axis[0] + a.axis[1] * b.axis[1] + a.axis[2] * b.axis[2])
  if (d < Math.cos(deg * DEG)) return false
  const w = a.at.map((v, i) => v - b.at[i])
  const h = w[0] * b.axis[0] + w[1] * b.axis[1] + w[2] * b.axis[2]
  return Math.sqrt(Math.max(0, w[0] ** 2 + w[1] ** 2 + w[2] ** 2 - h * h)) < mm
}

/**
 * Regions that were one step of making: those turned about one axis, and walls that run on into one another pulled along
 * one direction: [{ kind: 'turned', at, axis, regions } | { kind: 'pulled', dir, draftDeg, regions }].
 */
export function runsOf(regions, meets) {
  const out = []
  const free = new Set(regions.filter((r) => r.axis && ['round', 'cone', 'ring', 'turned'].includes(r.kind)).map((r) => r.id))
  const by = new Map(regions.map((r) => [r.id, r]))
  for (const lead of [...regions].filter((r) => free.has(r.id)).sort((a, b) => b.area - a.area)) {
    if (!free.has(lead.id)) continue
    // A short band knows its direction less well than a long one: held to the longest.
    const same = regions.filter((r) => free.has(r.id) && inLine(r, lead, 3, Math.max(0.15, 0.02 * (lead.r ?? 5))))
    for (const r of same) free.delete(r.id)
    if (same.length > 1) out.push({ kind: 'turned', at: lead.at, axis: lead.axis, regions: same.map((r) => r.id) })
  }
  // Walls: flat, round, cone or pulled, joined smoothly into a chain with one direction they all lean to alike.
  const wall = (r) => ['flat', 'round', 'cone', 'pulled'].includes(r.kind)
  const next = new Map()
  for (const m of meets) {
    if (Math.abs(m.angleDeg) > 14 || !wall(by.get(m.a)) || !wall(by.get(m.b))) continue
    for (const [x, y] of [[m.a, m.b], [m.b, m.a]]) next.set(x, [...(next.get(x) ?? []), y])
  }
  const done = new Set()
  for (const start of next.keys()) {
    const r = by.get(start)
    if (done.has(start) || r.kind === 'flat') continue
    const dir = r.dir ?? r.axis
    const lean = leanOf(r, dir)
    const chain = new Set([start])
    for (const id of chain) for (const q of next.get(id) ?? []) if (!chain.has(q) && !done.has(q) && leansAlike(by.get(q), dir, lean)) chain.add(q)
    if (chain.size < 2) continue
    for (const id of chain) done.add(id)
    const flip = lean < 0 ? -1 : 1
    out.push({ kind: 'pulled', dir: dir.map((v) => v * flip), draftDeg: Math.abs(lean), regions: [...chain] })
  }
  return [...out, ...drafted(regions, meets)]
}

/** How far a wall may lean to the way it is pulled, degrees; and walls that lean less than this are square: a block's could be pulled along any of three ways. */
const MOST_DRAFT = 8
const LEAST_DRAFT = 0.4

/**
 * Walls that meet at edges and were pulled out of a mould: three or more round a corner after another, outer or inner,
 * that all lean alike to one way. The way is no face's: it is the one they lean alike to.
 */
function drafted(regions, meets) {
  const flats = regions.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)
  const by = new Map(flats.map((r) => [r.id, r]))
  const ways = []
  for (const a of flats.slice(0, 10)) {
    for (const b of flats.slice(0, 10)) {
      const c = [a.normal[1] * b.normal[2] - a.normal[2] * b.normal[1], a.normal[2] * b.normal[0] - a.normal[0] * b.normal[2], a.normal[0] * b.normal[1] - a.normal[1] * b.normal[0]]
      const l = Math.hypot(...c)
      if (l > 0.6 && !ways.some((w) => Math.abs(dotOf(w, c)) > l * Math.cos(5 * DEG))) ways.push(c.map((v) => v / l))
    }
  }
  const out = []
  const used = new Set()
  for (const way of ways) {
    const wall = (id) => by.has(id) && !used.has(id) && Math.abs(leanOf(by.get(id), way)) < MOST_DRAFT + 2
    for (const sign of [1, -1]) {
      const beside = new Map()
      for (const { a, b, angleDeg } of meets) if (sign * angleDeg > 14 && wall(a) && wall(b)) for (const [x, y] of [[a, b], [b, a]]) beside.set(x, [...(beside.get(x) ?? []), y])
      const done = new Set()
      for (const start of beside.keys()) {
        if (done.has(start)) continue
        const some = new Set([start])
        for (const id of some) for (const q of beside.get(id)) some.add(q)
        for (const id of some) done.add(id)
        // One that leans otherwise is no wall of this pull.
        let list = [...some].map((id) => by.get(id))
        for (;;) {
          if (list.length < 3) break
          const pull = pulledAlong(Float64Array.from(list.flatMap((r) => r.normal)))
          const lean = list.map((r) => Math.abs(leanOf(r, pull.dir) - pull.draftDeg))
          const worst = Math.max(...lean)
          if (worst < 0.5) {
            if (pull.draftDeg > LEAST_DRAFT && pull.draftDeg < MOST_DRAFT && Math.abs(dotOf(pull.dir, way)) > 0.98) {
              for (const r of list) used.add(r.id)
              out.push({ kind: 'pulled', dir: pull.dir, draftDeg: pull.draftDeg, regions: list.map((r) => r.id) })
            }
            break
          }
          list = list.filter((_, i) => lean[i] !== worst)
        }
      }
    }
  }
  return out
}
/** The degrees a region's normals look along a direction: its draft. */
function leanOf(r, dir) {
  const d = (a) => a[0] * dir[0] + a[1] * dir[1] + a[2] * dir[2]
  if (r.kind === 'flat') return Math.asin(Math.max(-1, Math.min(1, d(r.normal)))) / DEG
  if (r.kind === 'cone') return -Math.sign(d(r.axis)) * r.halfAngle * (r.out ? 1 : -1)
  return r.kind === 'pulled' ? Math.sign(d(r.dir)) * r.draftDeg : 0
}
function leansAlike(r, dir, lean) {
  const own = r.dir ?? r.axis
  if (own && Math.abs(own[0] * dir[0] + own[1] * dir[1] + own[2] * dir[2]) < Math.cos(3 * DEG)) return false
  return Math.abs(leanOf(r, dir) - lean) < 1.2
}

