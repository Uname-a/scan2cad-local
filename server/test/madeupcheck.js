// SPDX-License-Identifier: AGPL-3.0-only
// A finished check of a made-up scan against a made-up CAD part, as the run leaves it in the job's folder: a plate
// 40 × 30 × 10 with a Ø10 and a Ø6 hole through it, and a scan of it made as told. For the tests of what is measured
// on one (measured.test.js, plans.test.js, measureacc.test.js).
import fs from 'node:fs'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'

/** The plate's STEP. thick: another height; hole: another diameter of the large hole. */
export async function plateStep({ thick = 10, hole = 10 } = {}) {
  const k = await OcctKernel.init()
  const drill = (d, x) => k.translate(k.makeCylinder(d / 2, thick + 4), x, 15, -2)
  const step = k.exportStep(k.cut(k.cut(k.makeBox(40, 30, thick), drill(hole, 12)), drill(6, 30)))
  k.releaseAll()
  return step
}

const HOLES = [[12, 15, 5], [30, 15, 3]]

/**
 * A scan of the plate: [{ p, n }], a point each step mm. The part as made: thick and hole as the scan has them, spoil(p,
 * n) how far each point is off its surface along its normal, seen(p) whether the scanner saw it.
 */
export function plateScan({ step = 0.4, thick = 10, hole = 10, spoil = () => 0, seen = () => true } = {}) {
  const out = []
  const put = (p, n) => {
    if (!seen(p)) return
    const d = spoil(p, n)
    out.push({ p: p.map((v, i) => v + d * n[i]), n })
  }
  const radii = [hole / 2, 3]
  const inHole = (x, y) => HOLES.some(([cx, cy], i) => Math.hypot(x - cx, y - cy) < radii[i])
  for (let x = step / 2; x < 40; x += step)
    for (let y = step / 2; y < 30; y += step) {
      if (inHole(x, y)) continue
      put([x, y, thick], [0, 0, 1])
      put([x, y, 0], [0, 0, -1])
    }
  for (let z = step / 2; z < thick; z += step) {
    for (let x = step / 2; x < 40; x += step) (put([x, 0, z], [0, -1, 0]), put([x, 30, z], [0, 1, 0]))
    for (let y = step / 2; y < 30; y += step) (put([0, y, z], [-1, 0, 0]), put([40, y, z], [1, 0, 0]))
    HOLES.forEach(([cx, cy], i) => {
      for (let a = 0; a < 2 * Math.PI; a += step / radii[i]) put([cx + radii[i] * Math.cos(a), cy + radii[i] * Math.sin(a), z], [-Math.cos(a), -Math.sin(a), 0])
    })
  }
  return out
}

const ply = (props, count, write, stride) => {
  const body = Buffer.alloc(stride * count)
  for (let i = 0; i < count; i++) write(body, stride * i, i)
  return Buffer.concat([Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${count}\n${props.map((p) => `property ${p}\n`).join('')}end_header\n`), body])
}

/** The scan's files in dir as the engine writes them: its points with their normals, and their distance from the part (distance: p => mm). */
export function writeScan(dir, scan, distance) {
  const floats = (b, o, list) => list.forEach((v, i) => b.writeFloatLE(v, o + 4 * i))
  fs.writeFileSync(path.join(dir, 'scan-points.ply'), ply(['x', 'y', 'z', 'nx', 'ny', 'nz'].map((k) => `float ${k}`), scan.length, (b, o, i) => floats(b, o, [...scan[i].p, ...scan[i].n]), 24))
  fs.writeFileSync(
    path.join(dir, 'deviation-scan.ply'),
    ply(['float x', 'float y', 'float z', 'float deviation', 'uchar measured'], scan.length, (b, o, i) => {
      floats(b, o, [...scan[i].p, distance(scan[i])])
      b.writeUInt8(1, o + 16)
    }, 17),
  )
}

/** How far a point of the plate's scan stands off the 40 × 30 × 10 plate with its Ø10 and Ø6 holes, by the face it is of. */
export function offPlate({ p, n }) {
  if (n[2]) return n[2] > 0 ? p[2] - 10 : -p[2]
  if (Math.abs(n[0]) === 1 && (Math.abs(p[0]) < 1 || Math.abs(p[0] - 40) < 1)) return n[0] > 0 ? p[0] - 40 : -p[0]
  if (Math.abs(n[1]) === 1 && (Math.abs(p[1]) < 1 || Math.abs(p[1] - 30) < 1)) return n[1] > 0 ? p[1] - 30 : -p[1]
  const [cx, cy, r] = p[0] < 21 ? HOLES[0] : HOLES[1]
  return r - Math.hypot(p[0] - cx, p[1] - cy)
}

/** A job's folder with a finished check in it: the STEP, the scan's files, the result and the papers' folder. */
export async function madeUpCheck(dir, { scan = plateScan(), step = null, result = {} } = {}) {
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'input', 'plate.step'), step ?? (await plateStep()))
  writeScan(dir, scan, offPlate)
  const verdict = { pass: true, untold: false, withinT: 99.6, T: 0.1, passPct: 99, errorMm: null, words: 'Pass: 99.6 % of the scan within ±0.1 mm of the CAD part (the mark is 99 %).' }
  const made = { name: 'plate', status: 'done', route: 'inspect', scanFile: 'plate.stl', finished: '2026-12-23T10:00:00.000Z', tolerance: { T: 0.1, why: 'given' }, review: { withinT: 99.6, rms: 0.02, p95: 0.05, places: [] }, warnings: [], inspect: { reference: 'plate.step', fit: { rms: 0.02, matched: 5000 }, check: null, verdict }, ...result }
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(made))
  fs.writeFileSync(path.join(dir, 'out', 'plate_REPORT.md'), '# plate\n')
  return made
}

/** Random numbers the same each time. */
export function seeded(seed) {
  let s = seed | 0
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd())
  return { rnd, gauss }
}
