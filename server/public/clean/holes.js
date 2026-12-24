// SPDX-License-Identifier: AGPL-3.0-only
// The holes of a cleanup's mesh as one list to walk (CLEANUP.md K83): those
// open, those filled and those left open on purpose. The engine numbers the
// rims afresh each time the mesh is made, so a hole is known by where it is and
// how long round, not by its number. The service's mesh steps read this too
// (cloud/meshops.js); no page is needed here.

/** What is kept of a hole to know it again. */
export const holeOf = ({ centre, across, perimeter, kind, normal }) => ({ centre: centre.map(Number), across: Number(across) || 0, perimeter: Number(perimeter) || 0, kind: kind ?? null, normal: normal ?? null })

/**
 * How far apart two holes are, mm, where they can be the same one, else null: a mesh made again finer, or smoothed,
 * moves a rim a little.
 */
function apart(a, b) {
  const long = Math.max(a.perimeter, b.perimeter)
  if (Math.abs(a.perimeter - b.perimeter) > Math.max(0.3, 0.25 * long)) return null
  const d = Math.hypot(...[0, 1, 2].map((i) => a.centre[i] - b.centre[i]))
  return d <= Math.max(0.3, long / 12) ? d : null
}

/** For each hole wanted, the one of a list that it is, or null; the nearest first, none taken twice. */
export function matchHoles(wanted, list) {
  const pairs = []
  wanted.forEach((w, i) =>
    list.forEach((h, j) => {
      const d = apart(w, h)
      if (d !== null) pairs.push([d, i, j])
    }),
  )
  const out = wanted.map(() => null)
  const used = new Set()
  for (const [, i, j] of pairs.sort((a, b) => a[0] - b[0])) {
    if (out[i] || used.has(j)) continue
    out[i] = list[j]
    used.add(j)
  }
  return out
}

/** The holes of a list that none of others is. */
export function lessHoles(list, others) {
  if (!others.length) return list
  const taken = new Set(matchHoles(others, list))
  return list.filter((h) => !taken.has(h))
}

/** The openings asked to be left open: [{ id (the step's), ...hole }]. */
export const leftOpen = (steps) => (steps ?? []).filter((s) => s.enabled && s.op === 'leave').map((s) => ({ id: s.id, ...s.params }))

/**
 * The mesh's holes, the widest first: [{ centre, across, perimeter, kind, normal, state ('open' | 'left' | 'filled'),
 * number (the engine's, of one that is open), step (filled: the step that did it), one (it was filled by itself) }].
 */
export function holesOf(mesh) {
  const c = mesh?.current
  if (!c) return []
  const open = c.holes?.list ?? []
  const left = new Set(matchHoles(leftOpen(mesh.steps), open))
  const on = new Map((mesh.steps ?? []).filter((s) => s.enabled).map((s) => [s.id, s]))
  let filled = [
    ...(c.half?.holes ?? []).map((h) => ({ ...h, step: null, one: false })),
    ...(c.steps ?? []).filter((d) => on.has(d.id)).flatMap((d) => (d.did?.holes ?? []).map((h) => ({ ...h, step: d.id, one: Boolean(on.get(d.id).params?.of) }))),
  ]
  // One the fill could not close is among those open still.
  filled = lessHoles(filled, open)
  return [...open.map((h) => ({ ...h, state: left.has(h) ? 'left' : 'open' })), ...filled.map((h) => ({ ...h, state: 'filled' }))].sort((a, b) => b.across - a.across || a.centre[0] - b.centre[0] || a.centre[1] - b.centre[1])
}

/** The way to look at a hole: along its normal, from the side with fewer of the points in front of it. */
export function wayToHole(hole, positions) {
  const n = hole.normal ?? [0, 0, 1]
  const reach = 0.6 * hole.across
  const off = Math.max(0.05 * hole.across, 0.2)
  const front = [0, 0]
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const d = [positions[i] - hole.centre[0], positions[i + 1] - hole.centre[1], positions[i + 2] - hole.centre[2]]
    const h = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
    if (Math.abs(h) < off) continue
    if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] - h * h < reach * reach) front[h > 0 ? 0 : 1]++
  }
  // As many on both sides: from above, or the front.
  const up = Math.abs(n[2]) > 0.3 ? n[2] > 0 : n[1] < 0
  const plus = front[0] === front[1] ? up : front[0] < front[1]
  return n.map((v) => (plus ? v : -v))
}
