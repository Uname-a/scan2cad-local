// SPDX-License-Identifier: AGPL-3.0-only
// A finished check of a made-up scan against a made-up CAD part, as the run leaves it in the job's folder: a plate
// 40 × 30 × 10 with a Ø10 and a Ø6 hole through it, and a scan of it made as told. For the tests of what is measured
// on one (measured.test.js, plans.test.js, measureacc.test.js).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { elementOf } from '../src/measured.js'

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

const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i])

/** What a made-up scanner does to a point: its scatter, its smooth error (waves about L long, rms its size) and scale. */
export function scanner({ rnd, gauss }, size) {
  const way = () => {
    const v = [gauss(), gauss(), gauss()]
    const l = Math.hypot(...v)
    return v.map((x) => x / l)
  }
  const wave = (L, rms) => {
    const waves = Array.from({ length: 10 }, () => ({ k: way().map((v) => (2 * Math.PI * v) / (L * (0.7 + 0.6 * rnd()))), f: 2 * Math.PI * rnd() }))
    return (p) => waves.reduce((s, w) => s + rms * Math.sqrt(0.2) * Math.cos(w.k[0] * p[0] + w.k[1] * p[1] + w.k[2] * p[2] + w.f), 0)
  }
  const sigma = 0.004 + 0.03 * rnd()
  const together = rnd() < 0.6 ? wave(0.8 + 5 * rnd(), sigma * (0.3 + rnd())) : () => 0
  // One in five scans by a scanner with no smooth error, and none said.
  const rmsMm = rnd() < 0.8 ? 0.005 + 0.03 * rnd() : 0
  const uPct = rmsMm ? 0.01 + 0.05 * rnd() : 0
  const L = size * (0.3 + 3 * rnd())
  // Carrying the surface along whole, or pushing it along its normal.
  const carried = rnd() < 0.5
  const e = Array.from({ length: carried ? 3 : 1 }, () => wave(L, rmsMm))
  const times = 1 + (gauss() * uPct) / 200
  const off = (p, n) => together(p) + sigma * gauss() + (carried ? e[0](p) * n[0] + e[1](p) * n[1] + e[2](p) * n[2] : e[0](p))
  return { off, times, check: rmsMm ? { rmsMm, uPct } : null, spoil: (p, n) => add(p, n, off(p, n)).map((v) => v * times), way }
}

/** How often a stated ± covers the truth, by name: { all, count, covers }. */
export const tallies = () => {
  const all = {}
  const count = (name, truth, r) => {
    assert.ok(r, `${name}: not read`)
    const g = (all[name] ??= { n: 0, in: 0, parts: [] })
    g.n++
    const part = Math.abs(r.value - truth) / r.u
    if (part <= 1) g.in++
    g.parts.push(part)
  }
  const covers = (gs = Object.values(all)) => (100 * gs.reduce((s, g) => s + g.in, 0)) / gs.reduce((s, g) => s + g.n, 0)
  return { all, count, covers }
}

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
/** A place put on an element of a CAD part (measured.js elementOf) along the way it faces: { p, n }. */
export function onto(e, q) {
  if (e.kind === 'plane') return { p: add(q, e.n, dot(add(e.at, q, -1), e.n)), n: e.n }
  const s = e.side === 'bore' ? -1 : 1
  const d = add(q, e.at, -1)
  const z = e.axis ? dot(d, e.axis) : 0
  const r = e.axis ? add(d, e.axis, -z) : d
  const l = Math.hypot(...r)
  const out = r.map((v) => v / l)
  if (e.kind !== 'cone') return { p: add(add(e.at, e.axis ?? out, z), out, e.radius), n: out.map((v) => s * v) }
  const c = 1 / Math.hypot(1, e.slope)
  return { p: add(add(e.at, e.axis, z), out, e.radius + e.slope * z), n: add(out, e.axis, -e.slope).map((v) => s * c * v) }
}

/** The surface of a CAD part (measured.js readFaces) as points, one each `each` mm², on its true rounds and not on their facets: [{ p, n, face }]. */
export function surfaceOf(part, s, each = 0.2) {
  const out = []
  part.faces.forEach((f, i) => {
    const e = elementOf(part, [i])
    for (let t = f.tris[0]; t < f.tris[0] + f.tris[1]; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => [...part.soup.subarray(9 * t + 3 * k, 9 * t + 3 * k + 3)])
      const [u, v] = [add(b, a, -1), add(c, a, -1)]
      const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
      for (let n = Math.floor(area / each + s.rnd()); n > 0; n--) {
        let [x, y] = [s.rnd(), s.rnd()]
        if (x + y > 1) [x, y] = [1 - x, 1 - y]
        out.push({ ...onto(e, add(add(a, u, x), v, y)), face: i })
      }
    }
  })
  return out
}
