// SPDX-License-Identifier: AGPL-3.0-only
// The part's edges as they run on into each other (PARITY.md X40): the edges
// that go on smoothly from one (its tangent chain), those round a face (its
// loop), and the corners where edges end. Plain functions of the lines between
// two faces as shell-stage.js reads them off the part's triangles: { faces: [a,
// b], ends: six numbers a segment, in any order }.

const key = (E, i) => `${Math.round(E[i] * 1e3)},${Math.round(E[i + 1] * 1e3)},${Math.round(E[i + 2] * 1e3)}`
const place = (E, i) => [E[i], E[i + 1], E[i + 2]]
const minus = (a, b) => a.map((v, k) => v - b[k])
const unit = (v) => {
  const l = Math.hypot(...v) || 1
  return v.map((x) => x / l)
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How far an edge may turn where it goes on into the next and still be smooth, degrees. */
export const SMOOTH_DEG = 8

/** One edge walked from end to end: { faces, places (in order), closed, ends: two of { key, at, out: the way it leaves by there } (none where it is closed) }. */
export function runOf({ faces, ends: E }) {
  const at = new Map()
  const near = new Map()
  const link = (a, b) => near.set(a, [...(near.get(a) ?? []), b])
  for (let i = 0; i < E.length; i += 6) {
    const [a, b] = [key(E, i), key(E, i + 3)]
    if (a === b) continue
    at.set(a, place(E, i))
    at.set(b, place(E, i + 3))
    link(a, b)
    link(b, a)
  }
  const tips = [...near.keys()].filter((k) => near.get(k).length === 1)
  const closed = !tips.length
  const walk = [tips[0] ?? near.keys().next().value]
  const seen = new Set(walk)
  for (;;) {
    const next = near.get(walk.at(-1))?.find((k) => !seen.has(k))
    if (next === undefined) break
    seen.add(next)
    walk.push(next)
  }
  const places = walk.map((k) => at.get(k))
  // On a curve the first piece leans half a step from the way the curve sets out: carried on by what it turns to the next.
  const out = (a, b, c) => {
    const first = unit(minus(a, b))
    return c ? unit(minus(first.map((v) => 1.5 * v), unit(minus(b, c)).map((v) => 0.5 * v))) : first
  }
  const n = places.length
  return { faces, places, closed, ends: closed || n < 2 ? [] : [{ key: walk[0], at: places[0], out: out(places[0], places[1], places[2]) }, { key: walk[n - 1], at: places[n - 1], out: out(places[n - 1], places[n - 2], places[n - 3]) }] }
}

/** All the edges walked, and by a corner's key those that end there: { runs, at }. */
export function edgeNet(list) {
  const runs = list.map(runOf)
  const at = new Map()
  runs.forEach((r, i) => r.ends.forEach((e, k) => at.set(e.key, [...(at.get(e.key) ?? []), [i, k]])))
  return { runs, at }
}

/** Walked on from edge i both ways, next(run, end) naming the end that goes on from there: [its number, which end] or undefined. */
function walked({ runs }, i, next) {
  const got = [i]
  for (const from of [1, 0]) {
    let [r, k] = [i, from]
    for (;;) {
      const on = runs[r].ends[k] && next(r, runs[r].ends[k])
      if (!on || got.includes(on[0])) break
      got.push(on[0])
      ;[r, k] = [on[0], 1 - on[1]]
    }
  }
  return got
}

/** The edges that go on smoothly from edge i, itself first. */
export function chainOf(net, i, deg = SMOOTH_DEG) {
  const least = Math.cos((deg * Math.PI) / 180)
  return walked(net, i, (r, end) => {
    const on = (net.at.get(end.key) ?? []).filter(([j]) => j !== r).map(([j, k]) => ({ to: [j, k], by: -dot(end.out, net.runs[j].ends[k].out) }))
    const best = on.sort((a, b) => b.by - a.by)[0]
    return best?.by >= least ? best.to : undefined
  })
}

/** The edges round a face, those of the outline edge i lies on (a hole in the face has one of its own), itself first. */
export const loopOf = (net, i, face) => walked(net, i, (r, end) => (net.at.get(end.key) ?? []).find(([j]) => j !== r && net.runs[j].faces.includes(face)))

/** A place on an edge that names it well: where two of its pieces meet in the middle, or the middle of a straight one. */
export function middleOf({ places }) {
  const n = places.length
  return n > 2 ? places[n >> 1] : places[0].map((v, k) => (v + places[n - 1][k]) / 2)
}

/** The corners of some edges, or of all of them, each once. */
export function cornersOf(net, which = net.runs.keys()) {
  const got = new Map()
  for (const i of which) for (const e of net.runs[i].ends) got.set(e.key, e.at)
  return [...got.values()]
}
