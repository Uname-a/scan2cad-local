// SPDX-License-Identifier: AGPL-3.0-only
// The maths of a shape drawn on the cleanup's view, shared by the page and the service: where a place falls on the
// screen through the camera the shape was drawn with, and whether it lies inside the shape. The points are found by it
// on the service (select.js), the mesh's triangles in the page and on the service (meshpick.js).

/** Where a point falls on screen: [x, y, depth] in normalised device coordinates, or null behind the camera. */
export function project(m, x, y, z, out) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  if (!(w > 1e-9)) return false
  out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w
  out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w
  out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
  return true
}

/** Whether (x, y) lies inside a polygon (even–odd), its corners' x and y each a list of their own. */
function inPolygon(xs, ys, x, y) {
  let inside = false
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
    const xi = xs[i]
    const yi = ys[i]
    if (yi > y !== ys[j] > y && x < ((xs[j] - xi) * (y - yi)) / (ys[j] - yi) + xi) inside = !inside
  }
  return inside
}

/** Cells a side in the grid a polygon is looked up in. */
const POLY_GRID = 512

/**
 * Whether (x, y) lies inside a polygon, quick for a lasso of many corners over millions of points (CLEANUP.md K65): a
 * grid over the polygon's box (within twice the view) marks each cell inside, outside, or on an edge, and only a point
 * in an edge cell, or off the grid, is tested corner by corner.
 */
export function polygonTest(poly) {
  const lx = Math.min(...poly.map((p) => p[0]))
  const hx = Math.max(...poly.map((p) => p[0]))
  const ly = Math.min(...poly.map((p) => p[1]))
  const hy = Math.max(...poly.map((p) => p[1]))
  const cornersX = Float64Array.from(poly, (p) => p[0])
  const cornersY = Float64Array.from(poly, (p) => p[1])
  const exact = (x, y) => x >= lx && x <= hx && y >= ly && y <= hy && inPolygon(cornersX, cornersY, x, y)
  if (poly.length < 12 && hx - lx < 4 && hy - ly < 4) return exact
  // The grid: the box, kept within [−2, 2] (twice the view); outside it, the exact test.
  const gx0 = Math.max(lx, -2)
  const gx1 = Math.min(hx, 2)
  const gy0 = Math.max(ly, -2)
  const gy1 = Math.min(hy, 2)
  if (!(gx1 > gx0 && gy1 > gy0)) return exact
  const G = POLY_GRID
  const cw = (gx1 - gx0) / G
  const ch = (gy1 - gy0) / G
  // 0 outside, 1 inside, 2 an edge runs through it (or next to it).
  const cell = new Uint8Array(G * G)
  // Inside or out at each cell's middle, row by row: where the edges cross the row, even–odd.
  const xs = []
  for (let r = 0; r < G; r++) {
    const y = gy0 + (r + 0.5) * ch
    xs.length = 0
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi)
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - gx0) / cw - 0.5))
      const c1 = Math.min(G - 1, Math.floor((xs[k + 1] - gx0) / cw - 0.5))
      for (let c = c0; c <= c1; c++) cell[r * G + c] = 1
    }
  }
  // Every cell an edge passes through, and its neighbours, is tested exactly.
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    let [ax, ay] = poly[j]
    let [bx, by] = poly[i]
    // Only the part of the edge over the grid.
    const steps = Math.ceil(Math.max(Math.abs(bx - ax) / cw, Math.abs(by - ay) / ch) * 2) + 1
    if (steps > 64 * G) {
      // A long edge far past the grid (a line's cut): walk only where it crosses the grid's box.
      const t = clipSegment(ax, ay, bx, by, gx0, gy0, gx1, gy1)
      if (!t) continue
      ;[ax, ay, bx, by] = [ax + (bx - ax) * t[0], ay + (by - ay) * t[0], ax + (bx - ax) * t[1], ay + (by - ay) * t[1]]
    }
    const n = Math.ceil(Math.max(Math.abs(bx - ax) / cw, Math.abs(by - ay) / ch) * 2) + 1
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n
      const y = ay + ((by - ay) * k) / n
      const c = Math.floor((x - gx0) / cw)
      const r = Math.floor((y - gy0) / ch)
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr
        const cc = c + dc
        if (rr >= 0 && rr < G && cc >= 0 && cc < G) cell[rr * G + cc] = 2
      }
    }
  }
  return (x, y) => {
    if (x < gx0 || x >= gx1 || y < gy0 || y >= gy1) return exact(x, y)
    const v = cell[Math.floor((y - gy0) / ch) * G + Math.floor((x - gx0) / cw)]
    return v === 2 ? exact(x, y) : v === 1
  }
}

/** Where a segment crosses a box: [t0, t1] along it, or null where it misses (Liang–Barsky). */
function clipSegment(ax, ay, bx, by, x0, y0, x1, y1) {
  let t0 = 0
  let t1 = 1
  const dx = bx - ax
  const dy = by - ay
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) t0 = Math.max(t0, r)
    else t1 = Math.min(t1, r)
    if (t0 > t1) return null
  }
  return [t0, t1]
}

/** Whether (x, y) lies inside a shape drawn on screen: { shape: 'rect' | 'polygon', points }. */
export function shapeTest({ shape, points }) {
  if (shape !== 'rect') return polygonTest(points)
  const [[x0, y0], [x1, y1]] = points
  const lx = Math.min(x0, x1)
  const hx = Math.max(x0, x1)
  const ly = Math.min(y0, y1)
  const hy = Math.max(y0, y1)
  return (x, y) => x >= lx && x <= hx && y >= ly && y <= hy
}
