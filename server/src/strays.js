// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Loose sheets of scan lying over a part's surface: a patch the scanner's
// software meshed a little off the surface and never joined to it — the
// toy grip of 2026-11-29 carried one, 9 mm across, 2 mm off a surface that
// was closed beneath it. Removing islands takes only specks (a hundredth of
// the part across), so a sheet that size stayed, and every fit near it read
// a second skin. A sheet is told by the scan round it: each of its points
// has the part's surface within a few millimetres, and the part's surface
// there is whole, no open rim of its own near the sheet. A piece of the part
// the scan left apart (a bore's wall, cut off from the face by the rim the
// scanner missed) has the gap's rim beside it, and stays.

import fs from 'node:fs'
import path from 'node:path'

/** A sheet lies this close to the part's surface, as a share of the scan's diagonal (4.5 mm on a 150 mm part)… */
export const STRAY_NEAR = 0.03
/** …but never closer than this means, nor further, mm. */
const NEAR_MM = [1, 6]
/** This share of a sheet's points at the least has the part's surface that near. */
const STRAY_COVERED = 0.9
/** All the sheets together hold less than this share of the scan's triangles: more is no stray. */
export const STRAY_SHARE = 0.02
/** A sheet's points read, at the most. */
const SAMPLE = 400

/**
 * The scan's pieces from its triangles' corners (nine numbers each, stlCorners), and which are loose sheets over the
 * largest one: { triangles, diagonal, near, strays: [{ triangles, size, centre }], cut } or null with one piece or none
 * to take. cut: the size across (mm, a bounding box's diagonal, as mesh.remove_islands measures a piece) that every sheet
 * is smaller than and every other piece larger — null where a piece that is no sheet is smaller than a sheet, which
 * removing by size would take too.
 */
export function strayPieces(corners) {
  const nt = corners.length / 9
  if (!(nt > 0)) return null
  // The corners welded where they are the same point, as the engine reads the file.
  const ids = new Map()
  const tv = new Uint32Array(nt * 3)
  const xyz = []
  for (let c = 0; c < nt * 3; c++) {
    const k = `${corners[3 * c]},${corners[3 * c + 1]},${corners[3 * c + 2]}`
    let v = ids.get(k)
    if (v === undefined) {
      v = xyz.length / 3
      ids.set(k, v)
      xyz.push(corners[3 * c], corners[3 * c + 1], corners[3 * c + 2])
    }
    tv[c] = v
  }
  ids.clear()
  const nv = xyz.length / 3
  const parent = new Uint32Array(nv)
  for (let v = 0; v < nv; v++) parent[v] = v
  const find = (v) => {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]]
      v = parent[v]
    }
    return v
  }
  for (let t = 0; t < nt; t++) {
    const a = find(tv[3 * t])
    for (const b of [find(tv[3 * t + 1]), find(tv[3 * t + 2])]) if (b !== a) parent[b] = a
  }
  // Each piece: its triangles and its box.
  const pieces = new Map()
  for (let t = 0; t < nt; t++) {
    const r = find(tv[3 * t])
    let p = pieces.get(r)
    if (!p) pieces.set(r, (p = { root: r, triangles: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }))
    p.triangles++
  }
  if (pieces.size < 2) return null
  for (let v = 0; v < nv; v++) {
    const p = pieces.get(find(v))
    if (!p) continue
    for (let k = 0; k < 3; k++) {
      const x = xyz[3 * v + k]
      if (x < p.min[k]) p.min[k] = x
      if (x > p.max[k]) p.max[k] = x
    }
  }
  const all = [...pieces.values()]
  for (const p of all) p.size = Math.hypot(p.max[0] - p.min[0], p.max[1] - p.min[1], p.max[2] - p.min[2])
  const main = all.reduce((a, b) => (b.triangles > a.triangles ? b : a))
  // Folded, not spread: a scan of many specks has more pieces than a call takes arguments (AUDIT-2026-11-30 V9).
  const lo = [0, 1, 2].map((k) => all.reduce((m, p) => Math.min(m, p.min[k]), Infinity))
  const hi = [0, 1, 2].map((k) => all.reduce((m, p) => Math.max(m, p.max[k]), -Infinity))
  const diagonal = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  const near = Math.min(NEAR_MM[1], Math.max(NEAR_MM[0], STRAY_NEAR * diagonal))
  // The open rims of the largest piece: its edges one triangle has.
  const edges = new Map()
  for (let t = 0; t < nt; t++) {
    if (find(tv[3 * t]) !== main.root) continue
    for (let e = 0; e < 3; e++) {
      const a = tv[3 * t + e]
      const b = tv[3 * t + ((e + 1) % 3)]
      const key = a < b ? a * nv + b : b * nv + a
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  const rim = []
  for (const [key, n] of edges) {
    if (n !== 1) continue
    rim.push(Math.floor(key / nv), key % nv)
  }
  edges.clear()
  // The largest piece's points on a grid a cell near across, for the nearest of them.
  const cell = near
  const grid = new Map()
  const gk = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`
  for (let v = 0; v < nv; v++) {
    if (find(v) !== main.root) continue
    const k = gk(xyz[3 * v], xyz[3 * v + 1], xyz[3 * v + 2])
    const list = grid.get(k)
    if (list) list.push(v)
    else grid.set(k, [v])
  }
  const hasNear = (x, y, z) => {
    const [cx, cy, cz] = [x, y, z].map((q) => Math.floor(q / cell))
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
      for (const v of grid.get(`${cx + a},${cy + b},${cz + d}`) ?? []) {
        if (Math.hypot(xyz[3 * v] - x, xyz[3 * v + 1] - y, xyz[3 * v + 2] - z) <= near) return true
      }
    }
    return false
  }
  // Each other piece's points, a sample of them evenly through.
  const members = new Map(all.filter((p) => p !== main).map((p) => [p.root, []]))
  for (let v = 0; v < nv; v++) members.get(find(v))?.push(v)
  for (const p of all) {
    if (p === main) continue
    const vs = members.get(p.root)
    const step = Math.max(1, Math.floor(vs.length / SAMPLE))
    let n = 0
    let hit = 0
    for (let i = 0; i < vs.length; i += step) {
      n++
      if (hasNear(xyz[3 * vs[i]], xyz[3 * vs[i] + 1], xyz[3 * vs[i] + 2])) hit++
    }
    // Whole beneath: no open rim of the largest piece within near of the sheet's box.
    const whole = !rim.some((v) => [0, 1, 2].every((k) => xyz[3 * v + k] >= p.min[k] - near && xyz[3 * v + k] <= p.max[k] + near))
    p.stray = n > 0 && hit / n >= STRAY_COVERED && whole && p.size < main.size
  }
  const strays = all.filter((p) => p.stray)
  if (!strays.length) return null
  const share = strays.reduce((s, p) => s + p.triangles, 0) / nt
  if (share >= STRAY_SHARE) return null
  const largest = strays.reduce((m, p) => Math.max(m, p.size), -Infinity)
  const cut = largest * 1.001 + 1e-3
  const clean = all.every((p) => p.stray || p.size >= cut)
  const round = (x) => Math.round(x * 1000) / 1000
  return {
    triangles: nt,
    diagonal: round(diagonal),
    near: round(near),
    strays: strays.map((p) => ({ triangles: p.triangles, size: round(p.size), centre: p.min.map((x, k) => round((x + p.max[k]) / 2)) })),
    cut: clean ? round(cut + 0.0005) : null,
  }
}

/**
 * The repair stage's loose sheets taken out (strayPieces): the scan as it stands written out and read here, and every
 * sheet removed in one mesh.remove_islands at the size between them and the rest. edited: whether the scan has an edited
 * copy (its edits so far are read, not the scan as opened). read: the file's pieces read (strayPiecesApart, off the
 * service's thread). Returns strayPieces' answer with removed: true, or null.
 */
export async function removeStrays({ dir, edited, tryCall, read, log = () => {} }) {
  const file = path.join(dir, 'strays-scan.stl')
  let found
  try {
    const out = edited ? await tryCall('mesh_export', { part: 'edited', path: file }, { quiet: true }) : await tryCall('export_stl', { path: file }, { quiet: true })
    if (!out || !fs.existsSync(file)) return null
    found = await read(file)
  } finally {
    fs.rmSync(file, { force: true })
  }
  if (!found) return null
  const n = found.strays.length
  const words = `${n} loose sheet${n === 1 ? '' : 's'} of scan lying within ${found.near} mm of the surface (${found.strays.map((s) => `${s.size} mm across`).join(', ')})`
  if (found.cut === null) {
    log(`Strays: ${words}, left: a smaller piece is no sheet, and removing by size would take it too`)
    return null
  }
  if (!(await tryCall('mesh_remove_islands', { size: found.cut }))) return null
  log(`Strays: removed ${words}`)
  return { ...found, removed: true }
}
