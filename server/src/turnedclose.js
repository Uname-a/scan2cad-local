// SPDX-License-Identifier: AGPL-3.0-only
// Where the open half profile of a turned part is closed over what no scan
// shows (CLEANUP.md K80). closeOpenChains (profile.js) carries an end off the
// scan's bounds on along its line to them, which is right for a bore whose
// middle was too deep to scan; but where all that was seen of the wall is a
// piece of a millimetre, the wall it is carried on as is made up: 25 mm of it
// on one Revo capture, 15 % of the part's surface and 3 mm from anything
// scanned. And a chain not joined to the longest is left out of the half
// profile, though the scan shows it: the core inside a sleeve.
//
// So where the first closing carries an end on further than its wall was
// seen, or leaves out a chain of some size, the other ways to close the
// profile are drawn too — an end closed straight across to the axis, the
// chains left out joined in — and the one kept makes up the least surface,
// turned about the axis, less what it takes in of what was scanned. Any
// other profile is closed as before, or left open where it was.

import { alongOf, boundsOf, closeOpenChains, endsOf, insidePoly } from './profile.js'

/** A chain left out counts where its surface turned about the axis is this share of the longest's. */
const LEFT_OUT = 0.05
/** Another closing is taken where it makes up less than this share of the surface the first does. */
const LESS = 0.8
/** The scan's points a closing may put on the wrong side beyond the fewest any does, of all of them. */
const WRONG = 0.02
/** The chains joined in at most, the largest of those left out. */
const JOINED = 3

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
/** The surface a line of the half section draws, turned about the axis (u = 0), mm². */
const turnedArea = (p, q) => Math.PI * (Math.abs(p[0]) + Math.abs(q[0])) * dist(p, q)
const pathArea = (pts) => pts.slice(1).reduce((s, q, k) => s + turnedArea(pts[k], q), 0)

/** The sketch's open chains, each { ids, ends: [A, B], path (A to B) }, with what they are joined by (lines not in the sketch, id null) in between. */
function openChains(pieces, bridges, eps) {
  const all = [...pieces, ...bridges.map((b, k) => ({ ...b, id: `bridge ${k}` }))]
  const byId = new Map(all.map((e) => [e.id, e]))
  const ends = all.flatMap(endsOf)
  const next = (e) => ends.find((f) => f.id !== e.id && dist(f.p, e.p) < eps) ?? null
  const done = new Set()
  const chains = []
  for (const A of ends) {
    if (done.has(A.id) || next(A)) continue
    const path = []
    const ids = []
    let cur = A
    let last = A
    while (cur && !done.has(cur.id)) {
      done.add(cur.id)
      ids.push(cur.id)
      path.push(...alongOf(byId.get(cur.id), cur.at).slice(path.length ? 1 : 0))
      last = ends.find((f) => f.id === cur.id && f.at !== cur.at)
      cur = next(last)
    }
    if (last !== A) chains.push({ ids, ends: [A, last], path })
  }
  return chains
}

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
/** A line without this much at either end, mm: there an end is moved on to the bounds, by hundredths, over its own piece. */
const ENDS = 0.2
const shorter = ([p, q]) => {
  const t = ENDS / Math.max(dist(p, q), 2 * ENDS)
  return [[0, 1].map((k) => p[k] + t * (q[k] - p[k])), [0, 1].map((k) => q[k] + t * (p[k] - q[k]))]
}
/** Whether a line drawn crosses a chain of the scan or another line drawn. A chain's own pieces are the fit's, and are not asked. */
const crosses = (drawn, chains) => {
  const lines = drawn.map(shorter)
  const pieces = chains.flatMap((c) => c.path.slice(1).map((q, k) => [c.path[k], q]))
  return lines.some(([p, q], i) => [...pieces, ...lines.slice(i + 1)].some(([r, s]) => cross(p, q, r) * cross(p, q, s) < 0 && cross(r, s, p) * cross(r, s, q) < 0))
}

/** Every order of up to `most` of the items, each either way round. */
function* ordersOf(items, most) {
  yield []
  if (!most) return
  for (const x of items) {
    const rest = items.filter((y) => y !== x)
    for (const more of ordersOf(rest, most - 1)) for (const back of [false, true]) yield [{ ...x, back }, ...more]
  }
}

/**
 * closeOpenChains for a half section to revolve about u = 0: the same answer, with { made (mm² made up), was (mm², the
 * first closing's), joined (chains taken in) } in `other` where another closing than the first was taken.
 */
export function closeTurned(entities, box, { samples = [], eps = 1e-5, ...opts } = {}) {
  const first = closeOpenChains(entities, box, { ...opts, eps, samples, only: 'longest' })
  // Left open, the route reads the profile again, finer: better than a floor drawn across a ring to have it closed.
  if (!first.closed) return first
  const pieces = (entities ?? []).filter((e) => e && e.id != null)
  const size = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1])
  const { onBox } = boundsOf(box, Math.max(1, 0.04 * size))
  const chains = openChains(pieces, first.add.slice(0, first.bridged), eps)
  const byId = new Map(pieces.map((e) => [e.id, e]))
  const main = chains.filter((c) => c.ids.some((id) => byId.has(id) && !first.drop.includes(id))).sort((a, b) => b.path.length - a.path.length)[0]
  if (!main) return first
  const mainArea = pathArea(main.path)
  // What the first closing carries on further than its wall was seen, and what it leaves out.
  const carried = Object.entries(first.set).some(([id, to]) => {
    const e = byId.get(Number(id)) ?? byId.get(id)
    return e?.kind === 'line' && Object.entries(to).some(([at, q]) => dist(e[at], q) > Math.max(dist(e.a, e.b), 0.04 * size, 1))
  })
  const others = chains.filter((c) => c !== main && c.ids.every((id) => first.drop.includes(id)) && pathArea(c.path) >= LEFT_OUT * mainArea).sort((a, b) => pathArea(b.path) - pathArea(a.path)).slice(0, JOINED)
  if (!carried && !others.length) return first

  // How many of the scan's points an outline has on the wrong side.
  const step = Math.min(0.5, 0.02 * Math.min(box.max[0] - box.min[0], box.max[1] - box.min[1]))
  const wrong = (ring) => samples.reduce((s, { p, n }) => s + (insidePoly([p[0] - step * n[0], p[1] - step * n[1]], ring) && !insidePoly([p[0] + step * n[0], p[1] + step * n[1]], ring) ? 0 : 1), 0)
  // An end near the bounds goes on to them, any other stays where the scan ends.
  const seat = (e) => ({ e, ...(onBox(e) ?? { q: e.p, along: false }) })
  const seats = new Map(chains.flatMap((c) => c.ends.map((e) => [e, seat(e)])))
  const [A, B] = main.ends
  // The first closing drawn as an outline: from B's place to A's.
  const placeIn = (e) => first.set[e.id]?.[e.at] ?? e.p
  const firstRing = [...main.path]
  let at = placeIn(B)
  const firstMade = turnedArea(B.p, at) + turnedArea(A.p, placeIn(A)) + first.add.reduce((s, l) => s + turnedArea(l.a, l.b), 0)
  firstRing.splice(0, 1, placeIn(A))
  firstRing.splice(-1, 1, at)
  const left = first.add.slice(first.bridged)
  while (left.length) {
    const k = left.findIndex((l) => dist(l.a, at) < eps || dist(l.b, at) < eps)
    if (k < 0) break
    const [l] = left.splice(k, 1)
    at = dist(l.a, at) < eps ? l.b : l.a
    firstRing.push(at)
  }
  const firstWrong = wrong(firstRing)
  const bridged = first.add.slice(0, first.bridged)
  const bridgesArea = bridged.reduce((s, l) => s + turnedArea(l.a, l.b), 0)

  const ways = []
  for (const order of ordersOf(others, others.length)) {
    const seq = [{ ...main, back: false }, ...order]
    const links = seq.map((c, k) => {
      const d = seq[(k + 1) % seq.length]
      return [seats.get(c.ends[c.back ? 0 : 1]), seats.get(d.ends[d.back ? 1 : 0])]
    })
    // One link by way of the axis, or none: twice, and the part is two.
    for (let axial = -1; axial < links.length; axial++) {
      let made = bridgesArea
      const ring = []
      const add = []
      let fine = true
      seq.forEach((c, k) => {
        ring.push(...(c.back ? [...c.path].reverse() : c.path))
        const [P, Q] = links[k]
        const via = k === axial ? [[0, P.q[1]], [0, Q.q[1]]] : []
        // An end of the outline to its own other end: along a side of the bounds alone, else it is a wall no one saw.
        if (seq.length === 1 && !via.length && Math.abs(P.q[1] - Q.q[1]) > eps) fine = false
        const pts = [...(P.along ? [] : [P.e.p]), P.q, ...via, Q.q, ...(Q.along ? [] : [Q.e.p])]
        made += pathArea([P.e.p, P.q, ...via, Q.q, Q.e.p])
        ring.push(...pts)
        for (let i = 0; i + 1 < pts.length; i++) if (dist(pts[i], pts[i + 1]) > eps) add.push({ kind: 'line', a: [...pts[i]], b: [...pts[i + 1]] })
      })
      if (!fine) continue
      if (!crosses(add.map((l) => [l.a, l.b]), seq)) ways.push({ score: made - order.reduce((s, c) => s + pathArea(c.path), 0), made, off: wrong(ring), add, order, links })
    }
  }
  // The scan's points say which can be; of those, the least surface made up.
  const allowed = Math.min(firstWrong, ...ways.map((w) => w.off)) + WRONG * samples.length
  const best = ways.filter((w) => w.off <= allowed).sort((a, b) => a.score - b.score)[0]
  if (!best || (firstWrong <= allowed && best.score > LESS * firstMade)) return first
  const kept = new Set([...main.ids, ...best.order.flatMap((c) => c.ids)])
  const set = {}
  for (const s of best.links.flat()) if (s.along && dist(s.e.p, s.q) > eps) set[s.e.id] = { ...(set[s.e.id] ?? {}), [s.e.at]: s.q }
  return {
    set,
    add: [...bridged, ...best.add],
    drop: pieces.filter((e) => !kept.has(e.id)).map((e) => e.id),
    closed: 1,
    bridged: first.bridged,
    other: { made: Math.round(best.made), was: Math.round(firstMade), joined: best.order.length },
  }
}

/** That another closing was taken, for the log. */
export const closingWords = ({ made, was, joined }) => `closed ${joined ? `through ${joined} more piece${joined === 1 ? '' : 's'} of the scan` : 'across to the axis'}: ${made} mm² of its surface made up${was > made ? `, not ${was}` : ''}`
