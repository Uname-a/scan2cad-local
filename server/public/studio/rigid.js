// SPDX-License-Identifier: AGPL-3.0-only
// Poses of the scan, as the state gives them: { r: nine numbers, a row after a
// row, t: three }, from the scan file's axes to the part's; null for none. The
// scan's triangles are fetched once in the pose they had then, and lie in the
// view, are cut and are picked by the move from that pose to the one now.

const I = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }

/** a after b. */
export function after(a, b) {
  const [p, q] = [a ?? I, b ?? I]
  const r = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => p.r[3 * i] * q.r[j] + p.r[3 * i + 1] * q.r[3 + j] + p.r[3 * i + 2] * q.r[6 + j]))
  return { r, t: [0, 1, 2].map((i) => p.r[3 * i] * q.t[0] + p.r[3 * i + 1] * q.t[1] + p.r[3 * i + 2] * q.t[2] + p.t[i]) }
}
/** The way back. */
export function back(a) {
  const { r, t } = a ?? I
  const u = [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]]
  return { r: u, t: [0, 1, 2].map((i) => -(u[3 * i] * t[0] + u[3 * i + 1] * t[1] + u[3 * i + 2] * t[2])) }
}
/** The move from one pose to another, or null where they are the same. */
export function between(from, to) {
  if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) return null
  return after(to, back(from))
}
export const placed = (m, p) => (m ? [0, 1, 2].map((i) => m.r[3 * i] * p[0] + m.r[3 * i + 1] * p[1] + m.r[3 * i + 2] * p[2] + m.t[i]) : p)
/** A direction, or a point's way from another: turned, not moved. */
export const pointed = (m, d) => (m ? [0, 1, 2].map((i) => m.r[3 * i] * d[0] + m.r[3 * i + 1] * d[1] + m.r[3 * i + 2] * d[2]) : d)
/** A place on an edge of a patch, { at, normal, out }, as it lay before a move. */
export const before = (m, { at, normal, out }) => {
  const b = m && back(m)
  return { at: placed(b, at), normal: pointed(b, normal), out: pointed(b, out) }
}
/** The engine's pose of a coordinate system, twelve numbers, a row of four after a row: its own coordinates to the part's. */
export const rigidOf = (pose) => (Array.isArray(pose) && pose.length === 12 ? { r: [0, 1, 2].flatMap((i) => pose.slice(4 * i, 4 * i + 3)), t: [3, 7, 11].map((i) => pose[i]) } : null)
/** The same of a system as the engine names one: { origin, x, y, z }. */
export const systemMove = ({ origin, x, y, z }) => ({ r: [0, 1, 2].flatMap((i) => [x[i], y[i], z[i]]), t: [...origin] })
/** As three.js has a matrix: sixteen numbers, a column after a column. */
export const columns = (m) => {
  const { r, t } = m ?? I
  return [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, ...t, 1]
}
