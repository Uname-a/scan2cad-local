// SPDX-License-Identifier: AGPL-3.0-only
// The synthetic reference parts: each a true shape in millimetres, the
// sizes a drawing would give it, and how its scan was made — the noise, the
// marker dots stuck on it, what the scanner could not see, a piece broken
// off, and where it sat in the scanner's coordinates. `through`: how many
// holes go through it, as its Euler number has them (measure.js holesThrough).
//
// Sizes are measured on a model (measure.js) along a line or in a plane
// through a point on the part: `thickness` — the solid's length along `dir`
// through `at`; `gap` — the empty space's; `extent` — first face to last; `diameter` — a round face round
// `axis` through `at`, from inside (`side: 'inner'`, a hole) or outside (a
// boss); `spacing` — the distance between two round faces' axes; `crest` and
// `root` — a thread's largest and smallest diameter round its axis.

import { box, cyl, diff, union, inter, plane, offset, shell, revolve, thread, custom, rough, compile, meshOf, sampleSurface, sampledExactly, gradient, vertexNormals, inRegion, rotationOf, applyRot, rng, volumeOf } from './shapes.js'

// The housing: a moulded cover, its sides drafted 1.5°, its top a shallow dome, its outside edges round R3.
const DRAFT = (1.5 * Math.PI) / 180
const domeTop = (x, y) => 16 + 3 * Math.exp(-(x * x) / (2 * 18 * 18) - (y * y) / (2 * 12 * 12))
const domeSlope = (x, y) => {
  const e = domeTop(x, y) - 16
  return [(-x / (18 * 18)) * e, (-y / (12 * 12)) * e]
}
/** The cover's outside: drafted sides and the dome, every edge round r (built shrunk by r, grown back by r). */
function housingOutside(r) {
  const side = (nx, ny, half) => {
    const n = [nx * Math.cos(DRAFT), ny * Math.cos(DRAFT), Math.sin(DRAFT)]
    return plane([nx * half - r * n[0], ny * half - r * n[1], -r * n[2]], n)
  }
  const top = custom((x, y, z) => {
    const [gx, gy] = domeSlope(x, y)
    return (z - domeTop(x, y)) / Math.sqrt(1 + gx * gx + gy * gy) + r
  })
  return offset(inter(side(1, 0, 35), side(-1, 0, 35), side(0, 1, 22.5), side(0, -1, 22.5), top, plane([0, 0, -6 + r], [0, 0, -1])), r)
}
const HOUSING_OUT = housingOutside(3)
const halfAt = (half, z) => half - z * Math.tan(DRAFT)
/** The dome wall's thickness straight down through (x, y): 2 mm square to the surface. */
const topWall = (x, y) => {
  const [gx, gy] = domeSlope(x, y)
  return 2 * Math.sqrt(1 + gx * gx + gy * gy)
}

// The bolt: an M10 × 1.5 hex bolt, 16 across flats, its thread 20 mm long with a 1 mm chamfer at the end.
const hexSlab = (deg, a = 8) => {
  const n = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0]
  return [plane([a * n[0], a * n[1], 0], n), plane([-a * n[0], -a * n[1], 0], n.map((c) => -c))]
}

// The leaning hexagons' axis, 25° off upright toward X, and one of them: a flats' distance from the axis through at, two flats facing Y.
const LEAN = [Math.sin((25 * Math.PI) / 180), 0, Math.cos((25 * Math.PI) / 180)]
const leaningHex = (at, a, from, to) => {
  const on = (t) => at.map((v, k) => v + t * LEAN[k])
  const flats = [0, 60, 120, 180, 240, 300].map((deg) => {
    const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
    const n = [s * LEAN[2], c, -s * LEAN[0]]
    return plane(at.map((v, k) => v + a * n[k]), n)
  })
  return inter(...flats, plane(on(from), LEAN.map((v) => -v)), plane(on(to), LEAN))
}

const down = { normal: [0, 0, -1], minDot: 0.9 }
const z = [0, 0, 1]
// The wedge's slope (the plane's outward normal) and the lump on it: an ellipsoid 22 × 14 mm on the slope, 6 mm high, sunk 2 mm.
const SLOPE = [-0.3, 0, 1]
const lump = (() => {
  const L = Math.hypot(...SLOPE)
  const n = SLOPE.map((v) => v / L)
  const u = [n[2], 0, -n[0]]
  const c = [-8 - 2 * n[0], 0, 12 - 0.3 * 8 - 2 * n[2]]
  const r = [11, 7, 8]
  return (x, y, zz) => {
    const d = [x - c[0], y - c[1], zz - c[2]]
    const q = [d[0] * u[0] + d[2] * u[2], d[1], d[0] * n[0] + d[2] * n[2]].map((v, k) => v / r[k])
    return (Math.hypot(...q) - 1) * Math.min(...r)
  }
})()

export const PARTS = {
  plate: {
    title: 'Plate with four holes and a bore',
    through: 5,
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
    // A second scan (ROADMAP.md B8), the plate stood on its long edge: both faces seen, and the dots, but that edge.
    second: { hidden: [{ normal: [0, -1, 0], minDot: 0.9 }], pose: { rotate: [-150, 20, 10], move: [10, 20, 300] }, seed: 12 },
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
    through: 4,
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
    through: 1,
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
    through: 7,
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
    // A second scan (ROADMAP.md B8), the flange on its rim: the scanner tilted into the bore from both ends, its middle
    // and the underside seen; the side it stood on is not.
    second: { hidden: [{ normal: [0, -1, 0], minDot: 0.9 }], pose: { rotate: [80, -15, 60], move: [5, -25, 250] }, seed: 42 },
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
    through: 3,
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

  hexes: {
    title: 'Plate with a leaning hex boss and a leaning hex socket',
    through: 0,
    why: 'A hexagon standing 13 across and one let in 8 across, both leaning 25°, so that no profile along the part\'s axes makes them: only their faces do (SCANRULER-0.15.md SR7).',
    part: diff(union(box([-35, -22, 0], [35, 22, 10]), leaningHex([-18, 0, 10], 6.5, -6, 12)), leaningHex([18, 0, 10], 4, -5, 9)),
    bounds: [[-35, -22, 0], [35, 22, 25]],
    cell: 0.3,
    hidden: [down],
    markers: [{ at: [0, 15, 10], normal: z, d: 6 }],
    pose: { rotate: [12, -18, 33], move: [15, -40, 220] },
    seed: 91,
    dims: [
      { name: 'Thickness', kind: 'thickness', at: [0, -15, 5], dir: z, value: 10 },
      { name: 'Length', kind: 'extent', at: [0, 15, 5], dir: [1, 0, 0], value: 70 },
      { name: 'Boss, across flats', kind: 'thickness', at: [-18 + 8 * LEAN[0], 0, 10 + 8 * LEAN[2]], dir: [0, 1, 0], value: 13 },
      { name: 'Boss, across corners', kind: 'thickness', at: [-18 + 8 * LEAN[0], 0, 10 + 8 * LEAN[2]], dir: [LEAN[2], 0, -LEAN[0]], value: 13 / Math.cos(Math.PI / 6) },
      { name: 'Socket, across flats', kind: 'gap', at: [18 - 3 * LEAN[0], 0, 10 - 3 * LEAN[2]], dir: [0, 1, 0], value: 8 },
      { name: 'Socket, across corners', kind: 'gap', at: [18 - 3 * LEAN[0], 0, 10 - 3 * LEAN[2]], dir: [LEAN[2], 0, -LEAN[0]], value: 8 / Math.cos(Math.PI / 6) },
    ],
  },

  // Two whose photo shows what the scan does not (ROADMAP.md A10): photos drawn of the true part by photo.js.
  linklug: {
    title: 'Link whose broken eye had a lug',
    through: 4,
    why: 'The link again, but the eye broken off had a lug with a hole the other eye has not: its mirror does not give it, only a photo from before the break.',
    part: diff(
      union(box([-22, -12, 0], [22, 12, 5]), cyl('z', [-22, 0, 0], 12, 0, 5), cyl('z', [22, 0, 0], 12, 0, 5), box([17, 6, 0], [27, 21, 5])),
      cyl('z', [-22, 0, 0], 2.75, -1, 6),
      cyl('z', [22, 0, 0], 2.75, -1, 6),
      cyl('z', [0, 0, 0], 6, -1, 6),
      cyl('z', [22, 16.5, 0], 2.25, -1, 6),
    ),
    broken: rough([11, 0, 0], [1, 0.15, 0], 0.6, 5),
    job: { broken: { mode: 'whole' } },
    bounds: [[-34, -12, 0], [34, 21, 5]],
    cell: 0.25,
    hidden: [down],
    markers: [{ at: [-11, 6, 5], normal: z, d: 3 }],
    pose: { rotate: [8, -40, 160], move: [55, 10, 205] },
    seed: 57,
    photos: [{ shows: 'before', from: [0.25, -0.5, 1], note: 'The eye that broke off, before' }],
    dims: [
      { name: 'Thickness', kind: 'thickness', at: [-8, 8, 2.5], dir: z, value: 5 },
      { name: 'Eye hole Ø, kept', kind: 'diameter', side: 'inner', at: [-22, 0, 2.5], axis: z, value: 5.5 },
      { name: 'Eye hole Ø, broken off', kind: 'diameter', side: 'inner', at: [22, 0, 2.5], axis: z, value: 5.5 },
      { name: 'Centre bore Ø', kind: 'diameter', side: 'inner', at: [0, 0, 2.5], axis: z, value: 12 },
      { name: 'Eye spacing', kind: 'spacing', a: { at: [-22, 0, 2.5], axis: z }, b: { at: [22, 0, 2.5], axis: z }, value: 44 },
      { name: 'Overall length', kind: 'extent', at: [0, 0, 2.5], dir: [1, 0, 0], value: 68 },
      // Whether the lug is there at all: only the photo shows it, so its sizes are held loosely.
      { name: 'Lug there, its width', kind: 'extent', at: [22, 13.2, 2.5], dir: [1, 0, 0], value: 10, tol: 2.5 },
    ],
  },
  hexplate: {
    title: 'Plate with a hexagonal pocket underneath',
    through: 5,
    why: 'A plate whose Ø8.4 hole is let into a pocket for an M8 nut on the underside, which stood on the table: the scan shows a plain hole, the photo the hexagon.',
    part: diff(
      box([-30, -20, 0], [30, 20, 8]),
      cyl('z', [0, 0, 0], 4.2, -1, 9),
      inter(...[0, 60, 120].flatMap((deg) => hexSlab(deg, 6.6)), plane([0, 0, 4], [0, 0, 1]), plane([0, 0, -1], [0, 0, -1])),
      ...[[22, 12], [-22, 12], [22, -12], [-22, -12]].map(([x, y]) => cyl('z', [x, y, 0], 2.75, -1, 9)),
    ),
    bounds: [[-30, -20, 0], [30, 20, 8]],
    cell: 0.3,
    hidden: [down],
    markers: [{ at: [-10, 8, 8], normal: z, d: 6 }, { at: [12, -8, 8], normal: z, d: 6 }],
    pose: { rotate: [-14, 22, 60], move: [20, 35, 230] },
    seed: 59,
    photos: [{ shows: 'side', from: [0.3, 0.45, -1], up: [0, 1, 0], note: 'The underside: an M8 nut sits in it' }],
    dims: [
      { name: 'Thickness', kind: 'thickness', at: [15, 12, 4], dir: z, value: 8 },
      { name: 'Length', kind: 'extent', at: [0, 17, 6], dir: [1, 0, 0], value: 60 },
      { name: 'Width', kind: 'extent', at: [12, 0, 6], dir: [0, 1, 0], value: 40 },
      { name: 'Hole Ø', kind: 'diameter', side: 'inner', at: [0, 0, 6], axis: z, value: 8.4 },
      { name: 'Corner hole Ø', kind: 'diameter', side: 'inner', at: [22, 12, 4], axis: z, value: 5.5 },
      // Only the photo shows the pocket: an M8 nut is 13 across its flats and 6.5 high, let in 4 here.
      { name: 'Pocket, across flats', kind: 'gap', at: [0, 0, 2], dir: [1, 0, 0], value: 13.2, tol: 0.5 },
      { name: 'Pocket, across corners', kind: 'gap', at: [0, 0, 2], dir: [0, 1, 0], value: 13.2 / Math.cos(Math.PI / 6), tol: 0.6 },
      { name: 'Left over the pocket', kind: 'thickness', at: [5.2, 0, 6], dir: z, value: 4, tol: 1.5 },
    ],
  },

  housing: {
    title: 'Moulded cover: draft, rounds, a domed top, ribs',
    through: 0,
    why: 'A moulded cover with a 2 mm wall: its sides drafted 1.5°, a shallow freeform dome on top, R3 round its outside edges, three 1.2 mm ribs inside; open underneath.',
    hard: true,
    part: union(
      inter(shell(HOUSING_OUT, 2), plane([0, 0, 0], [0, 0, -1])),
      inter(union(box([11.4, -25, 5], [12.6, 25, 25]), box([-12.6, -25, 5], [-11.4, 25, 25]), box([-36, -0.6, 5], [36, 0.6, 25])), offset(HOUSING_OUT, -1.5)),
    ),
    bounds: [[-36, -23.5, 0], [36, 23.5, 19.2]],
    cell: 0.3,
    hidden: [down],
    markers: [{ at: [-22, 10, domeTop(-22, 10)], normal: z, d: 6 }],
    pose: { rotate: [-25, 30, 15], move: [-10, 40, 250] },
    seed: 61,
    dims: [
      { name: 'Length at the rim', kind: 'extent', at: [0, 8, 1.5], dir: [1, 0, 0], value: 2 * halfAt(35, 1.5) },
      { name: 'Length up the side (draft)', kind: 'extent', at: [0, 8, 12], dir: [1, 0, 0], value: 2 * halfAt(35, 12) },
      { name: 'Width at the rim', kind: 'extent', at: [5, 0, 1.5], dir: [0, 1, 0], value: 2 * halfAt(22.5, 1.5) },
      { name: 'Width up the side (draft)', kind: 'extent', at: [5, 0, 12], dir: [0, 1, 0], value: 2 * halfAt(22.5, 12) },
      { name: 'Dome top over the rib edge', kind: 'extent', at: [0, 0, 10], dir: z, value: 14 },
      { name: 'Wall, side', kind: 'thickness', at: [halfAt(35, 6) - 1, 8, 6], dir: [1, 0, 0], value: 2 / Math.cos(DRAFT) },
      { name: 'Wall, top', kind: 'thickness', at: [-5, 8, domeTop(-5, 8) - 1], dir: z, value: topWall(-5, 8) },
      { name: 'Rib', kind: 'thickness', at: [12, 8, 10], dir: [1, 0, 0], value: 1.2 },
    ],
  },

  bolt: {
    title: 'Hex bolt, M10 × 1.5',
    through: 0,
    why: 'A hex head and a threaded shank, a 1 mm chamfer at its end; scanned standing on its head.',
    hard: true,
    part: union(
      inter(...hexSlab(0), ...hexSlab(60), ...hexSlab(120), plane([0, 0, 0], [0, 0, -1]), plane([0, 0, 6.5], z)),
      cyl('z', [0, 0, 0], 5, 6, 11.5),
      inter(revolve('z', [0, 0, 0], [[0, 11], [5, 11], [5, 30.5], [4, 31.5], [0, 31.5]]), thread('z', [0, 0, 0], { from: 11.5, to: 31.5, major: 10, pitch: 1.5 })),
    ),
    bounds: [[-9.3, -9.3, 0], [9.3, 9.3, 31.5]],
    cell: 0.2,
    hidden: [down],
    markers: [],
    pose: { rotate: [65, -20, 40], move: [20, -35, 230] },
    seed: 67,
    dims: [
      { name: 'Across flats', kind: 'extent', at: [0, 0, 3], dir: [1, 0, 0], value: 16 },
      { name: 'Across corners', kind: 'extent', at: [0, 0, 3], dir: [0, 1, 0], value: 16 / Math.cos(Math.PI / 6) },
      { name: 'Head height', kind: 'extent', at: [7, 0, 3], dir: z, value: 6.5 },
      { name: 'Overall length', kind: 'extent', at: [0, 0, 15], dir: z, value: 31.5 },
      { name: 'Shank Ø', kind: 'diameter', side: 'outer', at: [0, 0, 9], axis: z, value: 10 },
      { name: 'Thread, crest Ø', kind: 'crest', at: [0, 0, 22], axis: z, value: 10, tol: 0.25 },
      { name: 'Thread, root Ø', kind: 'root', at: [0, 0, 22], axis: z, value: 10 - 2 * 0.6134 * 1.5, tol: 0.25 },
    ],
  },

  block: {
    title: 'Block with chamfers, counterbores and a pocket; a doubled scan',
    through: 2,
    why: 'A machined block, its top edges chamfered 1.5 mm, two M6 counterbores and a pocket; one side scanned twice, the passes 0.35 mm apart.',
    hard: true,
    part: diff(
      inter(box([-25, -15, 0], [25, 15, 14]), ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => plane([25 * x, 15 * y, 12.5], [x, y, 1]))),
      ...[14, -14].map((x) => revolve('z', [x, 0, 0], [[0, -1], [3.3, -1], [3.3, 8], [5.5, 8], [5.5, 15], [0, 15]])),
      box([-6, -5, 10], [6, 5, 15]),
    ),
    bounds: [[-25, -15, 0], [25, 15, 14]],
    cell: 0.3,
    hidden: [down],
    markers: [{ at: [-6, 10, 14], normal: z, d: 6 }],
    doubled: { region: { box: { min: [0, 14.5, -1], max: [26, 16, 15] } }, offset: 0.35 },
    pose: { rotate: [30, 5, -55], move: [40, 25, 215] },
    seed: 71,
    dims: [
      { name: 'Length', kind: 'extent', at: [0, 8, 7], dir: [1, 0, 0], value: 50 },
      { name: 'Width, single side', kind: 'extent', at: [-10, 0, 4], dir: [0, 1, 0], value: 30 },
      { name: 'Width, side scanned twice', kind: 'extent', at: [10, 0, 4], dir: [0, 1, 0], value: 30 },
      { name: 'Height', kind: 'extent', at: [-20, 8, 7], dir: z, value: 14 },
      { name: 'Length under the chamfer', kind: 'extent', at: [0, 8, 13.5], dir: [1, 0, 0], value: 48 },
      { name: 'Hole Ø', kind: 'diameter', side: 'inner', at: [14, 0, 4], axis: z, value: 6.6 },
      { name: 'Counterbore Ø', kind: 'diameter', side: 'inner', at: [14, 0, 11], axis: z, value: 11 },
      { name: 'Counterbore floor', kind: 'thickness', at: [18.4, 0, 4], dir: z, value: 8 },
      { name: 'Hole spacing', kind: 'spacing', a: { at: [14, 0, 4], axis: z }, b: { at: [-14, 0, 4], axis: z }, value: 28 },
      { name: 'Pocket floor', kind: 'thickness', at: [0, 0, 5], dir: z, value: 10 },
      { name: 'Pocket length', kind: 'gap', at: [0, 0, 12], dir: [1, 0, 0], value: 12 },
    ],
  },

  wedge: {
    title: 'Wedge with a moulded lump on its slope',
    through: 0,
    why: 'A block whose top slopes 1 in 3.3 along X, with a smooth lump standing on the slope that no profile makes: the base cut off at the slope, the lump a surface on it.',
    part: union(inter(box([-30, -15, 0], [30, 15, 22]), plane([0, 0, 12], SLOPE)), custom(lump)),
    bounds: [[-30, -15, 0], [30, 15, 22]],
    cell: 0.3,
    hidden: [down],
    markers: [{ at: [20, 8, 18], normal: SLOPE, d: 4 }],
    pose: { rotate: [12, -20, 70], move: [-30, 15, 220] },
    seed: 79,
    dims: [
      { name: 'Length', kind: 'extent', at: [0, 10, 1.5], dir: [1, 0, 0], value: 60 },
      { name: 'Width', kind: 'extent', at: [15, 0, 1.5], dir: [0, 1, 0], value: 30 },
      { name: 'Height at the high end', kind: 'extent', at: [27, 10, 10], dir: z, value: 12 + 0.3 * 27 },
    ],
  },

  corner: {
    title: 'Sheet corner bent two ways',
    through: 2,
    why: 'Sheet metal: a 2 mm sheet with a flange bent up along two edges at right angles to each other, R2 inside, the corner left open; a hole in the base and one in a flange. Its flat pattern has bend lines square to each other.',
    part: diff(
      union(
        box([0, 0, 0], [44, 34, 2]),
        inter(diff(cyl('y', [44, 0, 4], 4, 0, 34), cyl('y', [44, 0, 4], 2, -1, 35)), box([44, 0, 0], [48, 34, 4])),
        box([46, 0, 4], [48, 34, 16]),
        inter(diff(cyl('x', [0, 34, 4], 4, 0, 44), cyl('x', [0, 34, 4], 2, -1, 45)), box([0, 34, 0], [44, 38, 4])),
        box([0, 36, 4], [44, 38, 16]),
      ),
      cyl('z', [15, 17, 0], 2.5, -1, 3),
      cyl('x', [0, 17, 10], 2, 45, 49),
    ),
    bounds: [[0, 0, 0], [48, 38, 16]],
    cell: 0.3,
    hidden: [],
    markers: [{ at: [25, 25, 2], normal: z, d: 6 }],
    pose: { rotate: [20, -15, 30], move: [10, -20, 240] },
    seed: 83,
    job: { purpose: 'sheet' },
    dims: [
      { name: 'Gauge, base', kind: 'thickness', at: [25, 10, 1], dir: z, value: 2 },
      { name: 'Gauge, side', kind: 'thickness', at: [47, 10, 10], dir: [1, 0, 0], value: 2 },
      { name: 'Base and side across X', kind: 'extent', at: [24, 10, 1], dir: [1, 0, 0], value: 48 },
      { name: 'Side height', kind: 'extent', at: [47, 10, 8], dir: z, value: 16 },
      { name: 'Hole Ø, base', kind: 'diameter', side: 'inner', at: [15, 17, 1], axis: z, value: 5 },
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
  // A side scanned twice, the passes apart: the faces there copied out along their normals.
  const twice = []
  if (def.doubled) {
    for (let t = 0; t < keep.length; t += 3) {
      const ids = [keep[t], keep[t + 1], keep[t + 2]]
      const centre = [0, 1, 2].map((k) => (P[3 * ids[0] + k] + P[3 * ids[1] + k] + P[3 * ids[2] + k]) / 3)
      const n = [0, 1, 2].map((k) => (N[3 * ids[0] + k] + N[3 * ids[1] + k] + N[3 * ids[2] + k]) / 3)
      if (!inRegion(centre, n, [def.doubled.region])) continue
      twice.push(ids.map((i) => ({ p: [0, 1, 2].map((k) => P[3 * i + k] + N[3 * i + k] * def.doubled.offset), n: [N[3 * i], N[3 * i + 1], N[3 * i + 2]] })))
    }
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
  for (const tri of twice) {
    for (const v of tri) {
      tris.push(pos.length / 3)
      pos.push(...point(v.p))
      nrm.push(...dir(v.n))
    }
  }
  return { positions: Float64Array.from(pos), triangles: Uint32Array.from(tris), normals: Float64Array.from(nrm) }
}

/**
 * A part's second scan (its `second`: what that one did not see, and where the part sat then), made as the first is:
 * its own noise, and the surface taken at other places (another cell, the grid begun elsewhere), as no two scans fall
 * on the same points.
 */
export function makeSecond(def, second = def.second) {
  const by = [0.11, 0.07, 0.13]
  return makeScan({ ...def, cell: 0.9 * def.cell, bounds: [def.bounds[0].map((x, a) => x - by[a]), def.bounds[1]], ...second })
}

/**
 * The true surface, sampled about `spacing` mm apart, in the scan's
 * coordinates, each point marked `seen`, `hidden` (the scanner did not see
 * it) or `missing` (broken off).
 */
export function truthOf(def, spacing = 0.6) {
  const { points, normals } = sampledExactly(def.part) ? sampleSurface(def.part, spacing, def.seed + 1) : sampleByMesh(def, spacing)
  const chunk = def.broken ? compile(def.broken) : null
  const { point } = transform(def.pose)
  return points.map((p, i) => ({
    p: point(p),
    where: chunk && chunk(p[0], p[1], p[2]) < 0 ? 'missing' : inRegion(p, normals[i], def.hidden) ? 'hidden' : 'seen',
  }))
}

/** Points on the true surface about spacing apart: a fine mesh sampled by area, each point stepped onto the surface. */
function sampleByMesh(def, spacing) {
  const F = compile(def.part)
  const m = meshOf(F, def.bounds[0], def.bounds[1], Math.min(def.cell, 0.2))
  const P = m.positions
  const T = m.triangles
  const areas = []
  let total = 0
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    total += Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2
    areas.push(total)
  }
  const count = Math.round(total / (spacing * spacing))
  const r = rng(def.seed + 1)
  const points = []
  const normals = []
  for (let k = 0; k < count; k++) {
    const x = r() * total
    let lo = 0
    let hi = areas.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (areas[mid] < x) lo = mid + 1
      else hi = mid
    }
    const t = 3 * lo
    let u = r()
    let v = r()
    if (u + v > 1) {
      u = 1 - u
      v = 1 - v
    }
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    let q = [0, 1, 2].map((i) => P[a + i] + u * (P[b + i] - P[a + i]) + v * (P[c + i] - P[a + i]))
    for (let it = 0; it < 4; it++) {
      const d = F(q[0], q[1], q[2])
      if (Math.abs(d) < 1e-6) break
      const g = gradient(F, q[0], q[1], q[2])
      q = q.map((x, i) => x - d * g[i])
    }
    points.push(q)
    normals.push(gradient(F, q[0], q[1], q[2]))
  }
  return { points, normals }
}

/** The true part's signed distance, taking a point in the scan's coordinates. */
export function truthDistance(def) {
  const F = compile(def.part)
  const R = rotationOf(def.pose.rotate)
  return (q) => {
    const d = [q[0] - def.pose.move[0], q[1] - def.pose.move[1], q[2] - def.pose.move[2]]
    // Rᵀ·d: back into the part's own axes.
    const p = [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]]
    const f = F(p[0], p[1], p[2])
    if (Math.abs(f) > 1) return f
    const e = 1e-4
    const g = Math.hypot(F(p[0] + e, p[1], p[2]) - F(p[0] - e, p[1], p[2]), F(p[0], p[1] + e, p[2]) - F(p[0], p[1] - e, p[2]), F(p[0], p[1], p[2] + e) - F(p[0], p[1], p[2] - e)) / (2 * e)
    return g > 0.2 ? f / g : f
  }
}

/** The true volume, mm³: the part meshed finely (its edges rounded by a few hundredths). */
export function truthVolume(def) {
  return volumeOf(meshOf(compile(def.part), def.bounds[0], def.bounds[1], Math.min(def.cell, 0.2)))
}
