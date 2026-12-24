// SPDX-License-Identifier: AGPL-3.0-only
// How the sketch editor's sheet is looked at (sketcher.js, sketchscan.js;
// STUDIO.md W67). One view for the sketch and the scan under it, so the two
// stay together: { c: [u, v] the sheet's place in the middle, k: pixels a
// millimetre, turn: null while the sheet is seen square, else { yaw, pitch, w }
// — how far round it is seen from, radians, and how far off the sheet the
// middle lies, mm }.
//
// The sheet's own axes: u, v and w = u × v, towards the one who looks at it
// square. The view has no perspective: a millimetre is k pixels at any depth.

/** Seen flatter than this (the sine of the angle to the sheet), a place on the sheet cannot be told from the pointer. */
const FLAT = 0.12

/** The view's directions in the sheet's axes: r to the right of the screen, up, and n towards the eye. */
export function lookOf(turn) {
  if (!turn) return { r: [1, 0, 0], up: [0, 1, 0], n: [0, 0, 1] }
  const [cy, sy, cp, sp] = [Math.cos(turn.yaw), Math.sin(turn.yaw), Math.cos(turn.pitch), Math.sin(turn.pitch)]
  return { r: [cy, 0, -sy], up: [-sp * sy, cp, -sp * cy], n: [cp * sy, sp, cp * cy] }
}

/** The view turned by a drag of (dx, dy) pixels: the side dragged towards comes round. */
export function turned(view, dx, dy, per = 0.008) {
  const was = view.turn ?? { yaw: 0, pitch: 0, w: 0 }
  const pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, was.pitch + dy * per))
  return { ...view, turn: { ...was, yaw: was.yaw - dx * per, pitch } }
}

/** The view moved by a drag of (dx, dy) pixels. */
export function panned(view, dx, dy) {
  const { r, up } = lookOf(view.turn)
  const by = [0, 1, 2].map((i) => (-dx * r[i] + dy * up[i]) / view.k)
  return { ...view, c: [view.c[0] + by[0], view.c[1] + by[1]], turn: view.turn && { ...view.turn, w: view.turn.w + by[2] } }
}

/** Another scale, the place at (x, y) — pixels from the middle, y down — staying where it is. */
export function zoomed(view, k, x = 0, y = 0) {
  const f = 1 / view.k - 1 / k
  return { ...panned({ ...view, k: 1 }, -x * f, -y * f), k }
}

/** The place on the sheet at (x, y), pixels from the middle, y down; null where the sheet is seen too flat for one. */
export function onSheet(view, x, y) {
  if (!view.turn) return [view.c[0] + x / view.k, view.c[1] - y / view.k]
  const { r, up, n } = lookOf(view.turn)
  if (Math.abs(n[2]) < FLAT) return null
  const [a, b] = [x / view.k + r[2] * view.turn.w, -y / view.k + up[2] * view.turn.w]
  // r · d = a and up · d = b for d = [du, dv], r having no part along v.
  const du = a / r[0]
  return [view.c[0] + du, view.c[1] + (b - up[0] * du) / up[1]]
}

/** Where a place in the sheet's axes lies on the screen: [x, y] pixels from the middle, y down, and how near the eye, mm. */
export function onScreen(view, p) {
  const { r, up, n } = lookOf(view.turn)
  const d = [p[0] - view.c[0], p[1] - view.c[1], (p[2] ?? 0) - (view.turn?.w ?? 0)]
  const dot = (v) => v[0] * d[0] + v[1] * d[1] + v[2] * d[2]
  return [dot(r) * view.k, -dot(up) * view.k, dot(n)]
}

/** The sheet turned as an SVG transform on what is drawn at (u, −v), the picture's middle at (c, −c): '' while it is square. */
export function sheetMatrix(view) {
  if (!view.turn) return ''
  const { r, up } = lookOf(view.turn)
  const [u, v, w] = [...view.c, view.turn.w]
  return `matrix(${r[0]} ${-up[0]} ${-r[1]} ${up[1]} ${u - (r[0] * u + r[1] * v + r[2] * w)} ${-v + (up[0] * u + up[1] * v + up[2] * w)})`
}

/** A sheet's frame ({ origin, basisU, basisV }) as the matrix that takes the part's axes to the sheet's, row by row. */
export function toSheetMatrix({ origin, basisU: u, basisV: v }) {
  const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const row = (d) => [...d, -(d[0] * origin[0] + d[1] * origin[1] + d[2] * origin[2])]
  return [...row(u), ...row(v), ...row(w), 0, 0, 0, 1]
}

/** Points (x y z in turn) put through such a matrix: float32. */
export function placedOn(m, xyz) {
  const out = new Float32Array(xyz.length - (xyz.length % 3))
  for (let i = 0; i < out.length; i += 3) for (let j = 0; j < 3; j++) out[i + j] = m[4 * j] * xyz[i] + m[4 * j + 1] * xyz[i + 1] + m[4 * j + 2] * xyz[i + 2] + m[4 * j + 3]
  return out
}

/**
 * The scan's place under the pointer, in the sheet's axes, or null: its nearest corner or point within reach pixels,
 * else (a mesh) where the pointer meets a triangle. Seen turned, the one in front. at: [x, y] pixels from the middle;
 * within: only what lies so near the sheet, mm (0: all).
 */
export function scanUnder(view, { points, mesh = false }, at, { reach = 9, within = 0 } = {}) {
  const { r, up, n } = lookOf(view.turn)
  const { k } = view
  const [cx, cy, cz] = [...view.c, view.turn?.w ?? 0]
  const far = within > 0 ? within : Infinity
  const [ax, ay] = [at[0] / k, -at[1] / k]
  const lim = (reach / k) ** 2
  const X = (i) => r[0] * (points[i] - cx) + r[1] * (points[i + 1] - cy) + r[2] * (points[i + 2] - cz) - ax
  const Y = (i) => up[0] * (points[i] - cx) + up[1] * (points[i + 1] - cy) + up[2] * (points[i + 2] - cz) - ay
  const near = (i) => n[0] * points[i] + n[1] * points[i + 1] + n[2] * points[i + 2]
  const met = []
  let front = -Infinity
  for (let i = 0; i + 2 < points.length; i += 3) {
    if (Math.abs(points[i + 2]) > far) continue
    const [x, y] = [X(i), Y(i)]
    const d = x * x + y * y
    if (d > lim) continue
    met.push([i, d])
    if (view.turn) front = Math.max(front, near(i))
  }
  // Seen square the depth does not matter; turned, those behind the ones in front are not meant.
  let hit = null
  if (mesh) {
    for (let i = 0; i + 8 < points.length; i += 9) {
      const [x0, y0, x1, y1, x2, y2] = [X(i), Y(i), X(i + 3), Y(i + 3), X(i + 6), Y(i + 6)]
      const [a, b, c] = [x1 * y2 - x2 * y1, x2 * y0 - x0 * y2, x0 * y1 - x1 * y0]
      const sum = a + b + c
      if (!sum || !((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0))) continue
      const p = [0, 1, 2].map((j) => (a * points[i + j] + b * points[i + 3 + j] + c * points[i + 6 + j]) / sum)
      if (Math.abs(p[2]) > far) continue
      const z = n[0] * p[0] + n[1] * p[1] + n[2] * p[2]
      if (!hit || z > hit.z) hit = { p, z }
    }
  }
  const shows = view.turn ? Math.max(hit?.z ?? -Infinity, mesh ? -Infinity : front) - (4 * reach) / k : -Infinity
  let best = null
  for (const [i, d] of met) if ((!best || d < best[1]) && near(i) >= shows) best = [i, d]
  return best ? [points[best[0]], points[best[0] + 1], points[best[0] + 2]] : (hit?.p ?? null)
}

/**
 * The edges of a mesh's walls, those that stand square to the sheet or nearly: seen square they have no width, so they
 * are drawn as lines — a bore under a face shows as its rim. Float32, two ends a line.
 */
export function wallEdges(points, steep = 0.3) {
  const out = []
  for (let i = 0; i + 8 < points.length; i += 9) {
    const a = [points[i + 3] - points[i], points[i + 4] - points[i + 1], points[i + 5] - points[i + 2]]
    const b = [points[i + 6] - points[i], points[i + 7] - points[i + 1], points[i + 8] - points[i + 2]]
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    const l = Math.hypot(...n)
    if (!l || Math.abs(n[2]) > steep * l) continue
    for (const [p, q] of [[0, 3], [3, 6], [6, 0]]) out.push(points[i + p], points[i + p + 1], points[i + p + 2], points[i + q], points[i + q + 1], points[i + q + 2])
  }
  return Float32Array.from(out)
}
