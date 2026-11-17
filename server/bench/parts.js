// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The synthetic reference parts: each a true shape in millimetres, the
// sizes a drawing would give it, and how its scan was made — the noise, the
// marker dots stuck on it, what the scanner could not see, a piece broken
// off, and where it sat in the scanner's coordinates.
//
// Sizes are measured on a model (measure.js) along a line or in a plane
// through a point on the part: `thickness` — the solid's length along `dir`
// through `at`; `gap` — the empty space's; `extent` — first face to last; `diameter` — a round face round
// `axis` through `at`, from inside (`side: 'inner'`, a hole) or outside (a
// boss); `spacing` — the distance between two round faces' axes.

import { box, cyl, diff, union, rough, compile, meshOf, sampleSurface, vertexNormals, inRegion, rotationOf, applyRot, rng, volumeOf } from './shapes.js'

const down = { normal: [0, 0, -1], minDot: 0.9 }
const z = [0, 0, 1]

export const PARTS = {
  plate: {
    title: 'Plate with four holes and a bore',
    why: 'A machined plate: flat faces, through holes, a bore; marker dots on top, the underside unseen (it sat on the table).',
    part: diff(
      box([-40, -25, 0], [40, 25, 6]),
      ...[[32, 17], [-32, 17], [32, -17], [-32, -17]].map(([x, y]) => cyl('z', [x, y, 0], 3.3, -1, 7)),
      cyl('z', [0, 0, 0], 10, -1, 7),
    ),
    bounds: [[-40, -25, 0], [40, 25, 6]],
    cell: 0.3,
    hidden: [down],
    markers: [
      { at: [-18, 8, 6], normal: z, d: 6 },
      { at: [20, -8, 6], normal: z, d: 6 },
      { at: [-5, -17, 6], normal: z, d: 3 },
      { at: [12, 14, 6], normal: z, d: 3 },
    ],
    pose: { rotate: [18, -27, 41], move: [35, -62, 214] },
    seed: 11,
    dims: [
      { name: 'Thickness', kind: 'thickness', at: [0, -20, 3], dir: z, value: 6 },
      { name: 'Length', kind: 'extent', at: [0, -21, 3], dir: [1, 0, 0], value: 80 },
      { name: 'Width', kind: 'extent', at: [-20, 0, 3], dir: [0, 1, 0], value: 50 },
      { name: 'Bore Ø', kind: 'diameter', side: 'inner', at: [0, 0, 3], axis: z, value: 20 },
      { name: 'Hole Ø, front right', kind: 'diameter', side: 'inner', at: [32, 17, 3], axis: z, value: 6.6 },
      { name: 'Hole Ø, back left', kind: 'diameter', side: 'inner', at: [-32, -17, 3], axis: z, value: 6.6 },
      { name: 'Hole spacing, long', kind: 'spacing', a: { at: [32, 17, 3], axis: z }, b: { at: [-32, 17, 3], axis: z }, value: 64 },
      { name: 'Hole spacing, short', kind: 'spacing', a: { at: [32, 17, 3], axis: z }, b: { at: [32, -17, 3], axis: z }, value: 34 },
    ],
  },

  bracket: {
    title: 'Bent sheet bracket',
    why: 'Sheet metal: a 3 mm gauge folded to an L, a pair of holes in each leg; the underside unseen.',
    part: diff(
      union(box([0, 0, 0], [50, 40, 3]), box([0, 0, 0], [50, 3, 30])),
      cyl('z', [15, 25, 0], 2.75, -1, 4),
      cyl('z', [35, 25, 0], 2.75, -1, 4),
      cyl('y', [15, 0, 20], 2.75, -1, 4),
      cyl('y', [35, 0, 20], 2.75, -1, 4),
    ),
    bounds: [[0, 0, 0], [50, 40, 30]],
    cell: 0.3,
    hidden: [down],
    markers: [{ at: [25, 33, 3], normal: z, d: 6 }],
    pose: { rotate: [-33, 12, -70], move: [-20, 45, 260] },
    seed: 23,
    dims: [
      { name: 'Gauge, base', kind: 'thickness', at: [25, 32, 1.5], dir: z, value: 3 },
      { name: 'Gauge, upright', kind: 'thickness', at: [25, 1.5, 12], dir: [0, 1, 0], value: 3 },
      { name: 'Base depth', kind: 'thickness', at: [5, 20, 1.5], dir: [0, 1, 0], value: 40 },
      { name: 'Upright height', kind: 'thickness', at: [5, 1.5, 15], dir: z, value: 30 },
      { name: 'Hole Ø, base', kind: 'diameter', side: 'inner', at: [15, 25, 1.5], axis: z, value: 5.5 },
      { name: 'Hole Ø, upright', kind: 'diameter', side: 'inner', at: [35, 1.5, 20], axis: [0, 1, 0], value: 5.5 },
      { name: 'Hole spacing, base', kind: 'spacing', a: { at: [15, 25, 1.5], axis: z }, b: { at: [35, 25, 1.5], axis: z }, value: 20 },
    ],
  },

  shaft: {
    title: 'Stepped shaft with a cross hole',
    why: 'A turned part, three diameters and a cross hole; scanned standing on its wide end (unseen), given as a point cloud.',
    part: diff(
      union(cyl('z', [0, 0, 0], 10, 0, 15), cyl('z', [0, 0, 0], 6, 14, 40), cyl('z', [0, 0, 0], 4, 39, 50)),
      cyl('y', [0, 0, 30], 2, -8, 8),
    ),
    bounds: [[-10, -10, 0], [10, 10, 50]],
    cell: 0.25,
    hidden: [down],
    markers: [],
    format: 'ply',
    pose: { rotate: [74, 8, -15], move: [12, 30, 240] },
    seed: 37,
    dims: [
      { name: 'Ø20 shoulder', kind: 'diameter', side: 'outer', at: [0, 0, 7.5], axis: z, value: 20 },
      { name: 'Ø12 journal', kind: 'diameter', side: 'outer', at: [0, 0, 22], axis: z, value: 12 },
      { name: 'Ø8 end', kind: 'diameter', side: 'outer', at: [0, 0, 45], axis: z, value: 8 },
      { name: 'Cross hole Ø', kind: 'diameter', side: 'inner', at: [0, 0, 30], axis: [0, 1, 0], value: 4 },
      { name: 'Overall length', kind: 'extent', at: [0, 0, 25], dir: z, value: 50 },
      { name: 'Shoulder length', kind: 'thickness', at: [8, 0, 7.5], dir: z, value: 15 },
    ],
  },

  flange: {
    title: 'Flange with a boss and a bolt circle',
    why: 'A disc and boss with a deep bore — its middle too deep to scan — and six bolt holes on a 46 mm circle.',
    part: diff(
      union(cyl('z', [0, 0, 0], 30, 0, 8), cyl('z', [0, 0, 0], 15, 7, 20)),
      cyl('z', [0, 0, 0], 8, -1, 21),
      ...[30, 90, 150, 210, 270, 330].map((a) => cyl('z', [23 * Math.cos((a * Math.PI) / 180), 23 * Math.sin((a * Math.PI) / 180), 0], 3.3, -1, 9)),
    ),
    bounds: [[-30, -30, 0], [30, 30, 20]],
    cell: 0.3,
    hidden: [down, { inCyl: { axis: 'z', at: [0, 0, 0], r: 8.5, from: 4, to: 13 } }],
    markers: [
      { at: [23, 0, 8], normal: z, d: 6 },
      { at: [-23, 0, 8], normal: z, d: 6 },
      { at: [0, 11.5, 20], normal: z, d: 3 },
    ],
    pose: { rotate: [-12, 50, 95], move: [-48, -15, 230] },
    seed: 41,
    dims: [
      { name: 'Flange Ø', kind: 'diameter', side: 'outer', at: [0, 0, 4], axis: z, value: 60 },
      { name: 'Boss Ø', kind: 'diameter', side: 'outer', at: [0, 0, 14], axis: z, value: 30 },
      { name: 'Bore Ø, seen end', kind: 'diameter', side: 'inner', at: [0, 0, 17], axis: z, value: 16 },
      { name: 'Bore Ø, unseen middle', kind: 'diameter', side: 'inner', at: [0, 0, 9], axis: z, value: 16 },
      { name: 'Bolt hole Ø', kind: 'diameter', side: 'inner', at: [23 * Math.cos(Math.PI / 6), 23 * Math.sin(Math.PI / 6), 4], axis: z, value: 6.6 },
      { name: 'Bolt circle (opposite holes)', kind: 'spacing', a: { at: [23 * Math.cos(Math.PI / 6), 23 * Math.sin(Math.PI / 6), 4], axis: z }, b: { at: [-23 * Math.cos(Math.PI / 6), -23 * Math.sin(Math.PI / 6), 4], axis: z }, value: 46 },
      { name: 'Flange thickness', kind: 'thickness', at: [22, 0, 4], dir: z, value: 8 },
      { name: 'Overall height', kind: 'thickness', at: [11, 0, 10], dir: z, value: 20 },
    ],
  },

  link: {
    title: 'Link with one end broken off',
    why: 'A symmetric link, one eye snapped off along a rough break: run as a broken part, rebuilt whole by its mirror.',
    part: diff(
      union(box([-22, -12, 0], [22, 12, 5]), cyl('z', [-22, 0, 0], 12, 0, 5), cyl('z', [22, 0, 0], 12, 0, 5)),
      cyl('z', [-22, 0, 0], 2.75, -1, 6),
      cyl('z', [22, 0, 0], 2.75, -1, 6),
      cyl('z', [0, 0, 0], 6, -1, 6),
    ),
    broken: rough([11, 0, 0], [1, 0.15, 0], 0.6, 5),
    job: { broken: { mode: 'whole' } },
    bounds: [[-34, -12, 0], [34, 12, 5]],
    cell: 0.25,
    hidden: [down],
    markers: [{ at: [-11, 6, 5], normal: z, d: 3 }],
    pose: { rotate: [8, -40, 160], move: [55, 10, 205] },
    seed: 53,
    dims: [
      { name: 'Thickness', kind: 'thickness', at: [-8, 8, 2.5], dir: z, value: 5 },
      { name: 'Eye hole Ø, kept', kind: 'diameter', side: 'inner', at: [-22, 0, 2.5], axis: z, value: 5.5 },
      { name: 'Eye hole Ø, broken off', kind: 'diameter', side: 'inner', at: [22, 0, 2.5], axis: z, value: 5.5 },
      { name: 'Centre bore Ø', kind: 'diameter', side: 'inner', at: [0, 0, 2.5], axis: z, value: 12 },
      { name: 'Eye spacing', kind: 'spacing', a: { at: [-22, 0, 2.5], axis: z }, b: { at: [22, 0, 2.5], axis: z }, value: 44 },
      { name: 'Overall length', kind: 'extent', at: [0, 0, 2.5], dir: [1, 0, 0], value: 68 },
    ],
  },
}

/** MetroY-like scan noise, mm (one standard deviation, along the surface normal). */
export const NOISE_MM = 0.015
const DOT_HEIGHT_MM = 0.1

const transform = (pose) => {
  const R = rotationOf(pose.rotate)
  return { R, point: (p) => applyRot(R, p).map((c, i) => c + pose.move[i]), dir: (d) => applyRot(R, d) }
}

/** A dimension with its places moved into the scan's coordinates. */
export function posedDim(d, pose) {
  const T = transform(pose)
  const place = (s) => ({ ...s, at: T.point(s.at), ...(s.axis ? { axis: T.dir(s.axis) } : {}), ...(s.dir ? { dir: T.dir(s.dir) } : {}) })
  return d.kind === 'spacing' ? { ...d, a: place(d.a), b: place(d.b) } : place(d)
}

/**
 * The scan of a part as the scanner would leave it: the surface of the part
 * (broken, when it is), marker dots standing proud, noise, the faces it did
 * not see removed, moved to where it sat. { positions, triangles, normals }.
 */
export function makeScan(def, { noise = NOISE_MM } = {}) {
  const shape = def.broken ? diff(def.part, def.broken) : def.part
  const F = compile(shape)
  const mesh = meshOf(F, def.bounds[0], def.bounds[1], def.cell)
  const P = mesh.positions
  const N = vertexNormals(mesh)
  // The faces it did not see, judged on the clean surface.
  const T = mesh.triangles
  const keep = []
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    const centre = [0, 1, 2].map((k) => (P[a + k] + P[b + k] + P[c + k]) / 3)
    const e1 = [0, 1, 2].map((k) => P[b + k] - P[a + k])
    const e2 = [0, 1, 2].map((k) => P[c + k] - P[a + k])
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1
    if (!inRegion(centre, n.map((x) => x / l), def.hidden)) keep.push(T[t], T[t + 1], T[t + 2])
  }
  // Marker dots: the surface inside each disc lifted by the dot's thickness.
  for (const m of def.markers ?? []) {
    for (let v = 0; v < P.length; v += 3) {
      const rel = [P[v] - m.at[0], P[v + 1] - m.at[1], P[v + 2] - m.at[2]]
      const h = rel[0] * m.normal[0] + rel[1] * m.normal[1] + rel[2] * m.normal[2]
      const radial = Math.hypot(rel[0] - h * m.normal[0], rel[1] - h * m.normal[1], rel[2] - h * m.normal[2])
      const facing = N[v] * m.normal[0] + N[v + 1] * m.normal[1] + N[v + 2] * m.normal[2]
      if (Math.abs(h) < 0.05 && radial <= m.d / 2 && facing > 0.95) for (let k = 0; k < 3; k++) P[v + k] += m.normal[k] * DOT_HEIGHT_MM
    }
  }
  const r = rng(def.seed)
  for (let v = 0; v < P.length; v += 3) {
    const g = noise * r.gauss()
    for (let k = 0; k < 3; k++) P[v + k] += N[v + k] * g
  }
  // Drop the vertices no kept face uses, and move it all to where it sat.
  const used = new Int32Array(P.length / 3).fill(-1)
  const pos = []
  const nrm = []
  const tris = []
  const { point, dir } = transform(def.pose)
  for (const i of keep) {
    if (used[i] < 0) {
      used[i] = pos.length / 3
      pos.push(...point([P[3 * i], P[3 * i + 1], P[3 * i + 2]]))
      nrm.push(...dir([N[3 * i], N[3 * i + 1], N[3 * i + 2]]))
    }
    tris.push(used[i])
  }
  return { positions: Float64Array.from(pos), triangles: Uint32Array.from(tris), normals: Float64Array.from(nrm) }
}

/**
 * The true surface, sampled about `spacing` mm apart, in the scan's
 * coordinates, each point marked `seen`, `hidden` (the scanner did not see
 * it) or `missing` (broken off).
 */
export function truthOf(def, spacing = 0.6) {
  const { points, normals } = sampleSurface(def.part, spacing, def.seed + 1)
  const chunk = def.broken ? compile(def.broken) : null
  const { point } = transform(def.pose)
  return points.map((p, i) => ({
    p: point(p),
    where: chunk && chunk(p[0], p[1], p[2]) < 0 ? 'missing' : inRegion(p, normals[i], def.hidden) ? 'hidden' : 'seen',
  }))
}

/** The true part's signed distance, taking a point in the scan's coordinates. */
export function truthDistance(def) {
  const F = compile(def.part)
  const R = rotationOf(def.pose.rotate)
  return (q) => {
    const d = [q[0] - def.pose.move[0], q[1] - def.pose.move[1], q[2] - def.pose.move[2]]
    // Rᵀ·d: back into the part's own axes.
    const p = [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]]
    return F(p[0], p[1], p[2])
  }
}

/** The true volume, mm³: the part meshed finely (its edges rounded by a few hundredths). */
export function truthVolume(def) {
  return volumeOf(meshOf(compile(def.part), def.bounds[0], def.bounds[1], Math.min(def.cell, 0.2)))
}
