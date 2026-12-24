// SPDX-License-Identifier: AGPL-3.0-only
// The scans scripts/studio-tools.mjs tries Studio's tools on: a made-up part
// that has something for each of them to find — a plate, one corner of it round, with a ball, a cone, a
// threaded post, a bore, a slot, a gear, a bent bar and a lump no sketch describes.
// Where each stands is in AT, in the scan's own coordinates, for the script to
// aim at. And a pebble, for the tool that covers a whole scan with patches. Not
// reference parts: the bench scores neither.

import { makeScan } from './parts.js'
import { box, custom, cyl, diff, inter, polygonDistance, revolve, thread, union } from './shapes.js'

const z = 'z'
/** Where each thing on the plate stands, mm. */
export const AT = {
  top: 8,
  plate: { min: [-60, -35, 0], max: [60, 35, 8] },
  corner: { at: [60, 35], r: 5 },
  ball: { centre: [-45, 20, 15], r: 9 },
  cone: { base: [-45, -18, 8], r1: 10, r2: 5, top: 22 },
  thread: { at: [-15, -20], from: 8, to: 28, major: 12, pitch: 1.75 },
  bore: { at: [-15, 22], r: 5 },
  slot: { at: [2, -28], length: 18, width: 6 },
  lump: { centre: [-18, 0, 8], r: [9, 7, 5] },
  gear: { at: [32, -12], teeth: 18, module: 2, from: 8, to: 20, bore: 8 },
  bar: { r: 3, start: [12, 26, 8], corner: [12, 26, 32], end: [50, 26, 32], bend: 10 },
}

/** A spur gear's outline, the tooth 0 and its two neighbours whole: enough for the one turned to stand at 0. */
function teeth({ teeth: n, module: m }) {
  const pitch = (n * m) / 2
  const base = pitch * Math.cos((20 * Math.PI) / 180)
  const [tip, root] = [pitch + m, pitch - 1.25 * m]
  const inv = (r) => (r <= base ? 0 : Math.sqrt((r / base) ** 2 - 1) - Math.acos(base / r))
  /** Half a tooth's angle at a radius. */
  const half = (r) => Math.PI / (2 * n) + inv(pitch) - inv(r)
  const at = (r, a) => [r * Math.cos(a), r * Math.sin(a)]
  const flank = Array.from({ length: 9 }, (_, i) => Math.max(root, base * 0.999) + ((tip - Math.max(root, base * 0.999)) * i) / 8)
  const outline = [[0, 0]]
  for (const k of [-1, 0, 1]) {
    const a = (2 * Math.PI * k) / n
    outline.push(at(root, a - half(root)), ...flank.map((r) => at(r, a - half(r))), at(tip, a), ...flank.toReversed().map((r) => at(r, a + half(r))), at(root, a + half(root)))
  }
  return outline
}

function gear(g) {
  const outline = teeth(g)
  const step = (2 * Math.PI) / g.teeth
  const far = (g.teeth * g.module) / 2 + g.module
  return custom((x, y, h) => {
    const [dx, dy] = [x - g.at[0], y - g.at[1]]
    const r = Math.hypot(dx, dy)
    const slab = Math.max(g.from - 1 - h, h - g.to)
    if (r > far + 2 || slab > 2) return Math.max(r - far, slab)
    const turned = Math.atan2(dy, dx)
    const a = turned - step * Math.round(turned / step)
    return Math.max(polygonDistance(outline, r * Math.cos(a), r * Math.sin(a)), slab, g.bore / 2 - r)
  })
}

/** A round bar up from the plate, round a bend and level to its end. */
function bar({ r, start, corner, end, bend }) {
  const top = corner[2] - bend
  const over = corner[0] + bend
  return custom((x, y, h) => {
    const dy = y - corner[1]
    const [u, v] = [x - over, h - top]
    if (v < 0) return Math.max(Math.hypot(x - corner[0], dy) - r, start[2] - 1 - h)
    if (u > 0) return Math.max(Math.hypot(h - corner[2], dy) - r, x - end[0])
    return Math.hypot(Math.hypot(u, v) - bend, dy) - r
  })
}

function ellipsoid(centre, r) {
  return custom((...p) => {
    const d = p.map((v, i) => (v - centre[i]) / r[i])
    const k = Math.hypot(...d)
    const g = Math.hypot(...d.map((v, i) => v / r[i]))
    return g ? (k * (k - 1)) / g : -Math.min(...r)
  })
}

const { plate, ball, cone, bore, lump, slot } = AT
const [slotEnd, slotR] = [(slot.length - slot.width) / 2, slot.width / 2]
const post = AT.thread

export const TOOL_PART = {
  title: 'A plate with something for each of Studio’s tools',
  part: union(
    diff(box(plate.min, plate.max), cyl(z, [...bore.at, 0], bore.r, -1, 9), custom((x, y, h) => Math.max(Math.hypot(Math.max(0, Math.abs(x - slot.at[0]) - slotEnd), y - slot.at[1]) - slotR, -1 - h, h - 9)), cyl(z, [...AT.gear.at, 0], AT.gear.bore / 2, -1, 9), diff(box([55, 30, -1], [61, 36, 9]), cyl(z, [55, 30, 0], AT.corner.r, -2, 10))),
    custom((x, y, h) => Math.hypot(x - ball.centre[0], y - ball.centre[1], h - ball.centre[2]) - ball.r),
    revolve(z, [cone.base[0], cone.base[1], 0], [[0, 7], [cone.r1, 7], [cone.r1, 8], [cone.r2, cone.top], [0, cone.top]]),
    inter(cyl(z, [...post.at, 0], post.major / 2, 7, post.to), thread(z, [...post.at, 0], { from: 7, to: post.to, major: post.major, pitch: post.pitch })),
    ellipsoid(lump.centre, lump.r),
    gear(AT.gear),
    bar(AT.bar),
  ),
  bounds: [[-60, -35, 0], [60, 35, 36]],
  cell: 0.4,
  hidden: [],
  markers: [],
  pose: { rotate: [0, 0, 0], move: [0, 0, 0] },
  seed: 83,
  dims: [],
}

/** A smooth closed shape and nothing else. */
const PEBBLE = {
  ...TOOL_PART,
  title: 'A pebble',
  part: ellipsoid([0, 0, 0], [20, 14, 9]),
  bounds: [[-20, -14, -9], [20, 14, 9]],
  cell: 0.6,
}

/** Their scans: { positions, triangles, normals }. */
export const toolScan = () => makeScan(TOOL_PART)
export const pebbleScan = () => makeScan(PEBBLE)
