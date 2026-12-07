// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A made-up scanner for the calibration and line tests (CAPTURE.md Y111,
// Y106): two cameras turned towards each other with lenses of their own,
// laser lines that are known planes fanning from a projector between them,
// and a single line that is a known sheet; written as a Revo Scan param
// folder in the layout of docs/capture-frames-file.md. renderFrame draws what
// the two cameras would see of those lines on a known surface, so a point
// worked out from the pictures can be checked against where it truly is.
import fs from 'node:fs'
import path from 'node:path'
import { toRaw } from '../src/capture/brands/revopoint/calibration.js'
import { tempDir } from './revoproject.js'

export const F = 1820.98, CY = 599.52, CXL = 384.6, B = 128.545, CXR = 1200.76
export const SERIAL = 'MADEUPSERIAL12345' // 17 characters, as the scanner's
export const STAMP = '20261118173159'

const f32 = (vals) => { const b = Buffer.alloc(4 * vals.length); vals.forEach((v, i) => b.writeFloatLE(v, 4 * i)); return b }
const rotY = (deg) => { const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c] }
const mul = (a, b) => Array.from({ length: 9 }, (_, n) => { const r = Math.floor(n / 3), c = n % 3; return a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c] })
// M takes a straightened pixel to a ray of the camera as it is: a rotation times the straightened camera's inverse.
const kInv = (cx) => [1 / F, 0, -cx / F, 0, 1 / F, -CY / F, 0, 0, 1]
export const LENS_L = { cx: 793.56, cy: 596.32, fx: 1824.94, fy: 1824.94, k: [-0.061, 0.094, 0.00007, -0.0005, -0.002], M: mul(rotY(-10.5), kInv(CXL)) }
export const LENS_R = { cx: 806.2, cy: 601.1, fx: 1822.1, fy: 1822.3, k: [-0.058, 0.088, -0.0001, 0.0003, -0.001], M: mul(rotY(10.5), kInv(CXR)) }
function mapparam(l) {
  const b = Buffer.alloc(148)
  ;[1200, 1600, 5].forEach((v, i) => b.writeInt32LE(v, 4 * i))
  ;[1, 0, 0, 0, 1, 0, 0, 0, 1, l.cx, l.cy, l.fx, l.fy, ...l.k, 0, 0, 0, 0, 0, 0, 0, ...l.M].forEach((v, i) => b.writeFloatLE(v, 12 + 4 * i))
  return b
}

// Laser lines as planes X = slope·Z + x0 + tilt·Y in the left straightened camera. As on the scanner (read from its
// curves, CAPTURE.md Y106): each family's planes meet in a line near the cameras' own plane, 60 to 70 mm from the
// left camera, not midway between the cameras; the cross lines lean about 30° one way or the other, the parallel
// ones stand upright. A plane's partner, forward (left column to right) and backward, is then straight in the
// column and the row: d·u + e·v + f, the curved terms zero.
const fan = (n, from, by, x0, tilt) => Array.from({ length: n }, (_, i) => [from + by * i, x0, tilt])
export const CROSS17 = fan(17, -0.29, 0.038, 70, -0.58)
export const PARALLEL15 = fan(15, -0.183, 0.0305, 60, 0.012)
export const PLANES = CROSS17.slice(6, 9)
export const PARALLEL = PARALLEL15.slice(6, 8)
function partnerCoefs([slope, x0, tilt = 0], forward) {
  // forward: uR = uL - cxL + cxR - F·B·((uL - cxL)/F - slope - tilt·(v - cy)/F)/x0
  const k = B / x0
  if (forward) return [0, 0, 0, 1 - k, k * tilt, -CXL + CXR + k * CXL + F * k * slope - k * tilt * CY]
  // backward, from the right picture: X - B = slope·Z + x0 - B + tilt·Y, the same form with x0 - B, centres swapped.
  const k2 = -B / (x0 - B)
  return [0, 0, 0, 1 - k2, k2 * tilt, -CXR + CXL + k2 * CXR + F * k2 * slope - k2 * tilt * CY]
}
export const CORNERS = [647.8, 30.9, 661.7, 1183.1, 877.9, 1750.5, 850.8, -522.1]
function lineRecord(plane, forward) {
  const c = partnerCoefs(plane, forward)
  const out = []
  for (let k = 0; k < 5; k++) out.push(240 * k, 240 * (k + 1), ...c)
  return [...out, ...CORNERS]
}
// The single line: a sheet X = a·Y² + b·Y·Z + c·Z² + d·Y + e·Z + f, in mm.
export const SHEET = [1.254e-6, 8.035e-7, -5.02e-7, 0.01176, 0.0303, 48.131]
export const sheetX = (s, Y, Z) => s[0] * Y * Y + s[1] * Y * Z + s[2] * Z * Z + s[3] * Y + s[4] * Z + s[5]

export function section(number, kind, records) {
  const doubles = records[0].length, lines = records.length / 2
  const head = Buffer.from([10, 0, 0, 0, kind, lines, doubles, number, 2, 4])
  head.writeUInt16LE(records.length * doubles * 8, 2)
  const body = Buffer.alloc(records.length * doubles * 8)
  records.flat().forEach((v, i) => body.writeDoubleLE(v, 8 * i))
  return Buffer.concat([head, body])
}
const both = (planes) => [...planes.map((p) => lineRecord(p, true)), ...planes.map((p) => lineRecord(p, false))]
/** A section of laser lines that are planes, both ways round. */
export const lineSection = (number, kind, planes) => section(number, kind, both(planes))
export function metroExtra({ sections } = {}) {
  const head = Buffer.alloc(34)
  head.write(SERIAL, 0, 'latin1')
  head.write(STAMP, 18, 'latin1')
  const secs = sections ?? [
    section(0, 1, both(PLANES)),
    section(1, 1, both(PLANES)),
    section(2, 2, both(PARALLEL)),
    section(3, 3, [[...SHEET, ...CORNERS], [...SHEET.slice(0, 5), SHEET[5] - B, ...CORNERS]]),
  ]
  head[32] = 8
  head[33] = secs.length
  return Buffer.concat([head, ...secs])
}
/** A project folder holding only the calibration's files; skip leaves some out. */
export function makeParam({ extra = metroExtra(), skip = [] } = {}) {
  const dir = tempDir('s2c-calibration-')
  const p = path.join(dir, 'param')
  fs.mkdirSync(p)
  const files = {
    'Pl.bin': f32([0, F, 0, CXL, 0, F, CY, 0, 0, 1]),
    'Q.bin': f32([1, 0, 0, -CXL, 0, 1, 0, -CY, 0, 0, 0, F, 0, 0, 1 / B, (CXR - CXL) / B]),
    'mapparamL.bin': mapparam(LENS_L),
    'mapparamR.bin': mapparam(LENS_R),
    'metroExtra.bin': extra,
  }
  for (const [name, b] of Object.entries(files)) if (!skip.includes(name)) fs.writeFileSync(path.join(p, name), b)
  return dir
}

/** A surface Z = z0 + gx·X + gy·Y, in mm, and the distance of a point from it. */
export const surface = (z0, gx = 0, gy = 0) => ({ z0, z: (X, Y) => z0 + gx * X + gy * Y, off: (p) => Math.abs(p[2] - (z0 + gx * p[0] + gy * p[1])) / Math.hypot(1, gx, gy) })
/** Two flat levels with a step between them at X = at: near (left of it) and far, mm; off is the depth from the level. */
export const step = (near, far, at = 0) => ({ z0: near, z: (X) => (X < at ? near : far), off: (p) => Math.min(Math.abs(p[2] - near), Math.abs(p[2] - far)) })

/**
 * A laser frame as the scanner sends it (two 8-bit pictures of width × height, the left above the right, byte 18
 * the line family) of laser lines lighting a surface. lines: functions X = g(Y, Z) in the left straightened camera.
 * Each line is drawn across each row where it crosses, as a bright ridge of the given width (sigma) and height,
 * on a dim, slightly uneven background. Lines that leave the picture or the depths 50–2000 mm are not drawn.
 */
export function renderFrame(cal, { family, lines, on, sigma = 1.3, peak = 190, width = 1600, height = 1200 }) {
  const frame = Buffer.alloc(2 * width * height)
  let seed = 12345
  for (let i = 0; i < frame.length; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0
    frame[i] = 10 + (seed >>> 29)
  }
  const { f, cxLeft, cxRight, cy, baseline } = cal.pair
  // The point of a line at height Y on the surface: Z = z(X, Y) with X = g(Y, Z), by a few steps.
  const pointAt = (g, Y) => {
    let Z = on.z0
    for (let n = 0; n < 25; n++) Z = on.z(g(Y, Z), Y)
    return [g(Y, Z), Y, Z]
  }
  const views = [
    { lens: cal.left, base: 0, see: (p) => [(f * p[0]) / p[2] + cxLeft, (f * p[1]) / p[2] + cy] },
    { lens: cal.right, base: width * height, see: (p) => [(f * (p[0] - baseline)) / p[2] + cxRight, (f * p[1]) / p[2] + cy] },
  ]
  for (const g of lines) for (const view of views) {
    const rawAt = (Y) => { const p = pointAt(g, Y); return toRaw(view.lens, ...view.see(p)) }
    const loY = -400, hiY = 400
    const yLo = rawAt(loY)[1], yHi = rawAt(hiY)[1]
    for (let r = 0; r < height; r++) {
      if (r < Math.min(yLo, yHi) || r > Math.max(yLo, yHi)) continue
      let a = loY, b = hiY
      for (let n = 0; n < 40; n++) { const m = (a + b) / 2; if ((rawAt(m)[1] < r) === (yLo < yHi)) a = m; else b = m }
      const Y = (a + b) / 2
      const p = pointAt(g, Y)
      if (p[2] < 50 || p[2] > 2000) continue
      const x = rawAt(Y)[0]
      if (x < 8 || x > width - 8) continue
      for (let i = Math.floor(x - 4 * sigma); i <= Math.ceil(x + 4 * sigma); i++) {
        const o = view.base + r * width + i
        frame[o] = Math.min(255, frame[o] + Math.round(peak * Math.exp(-((i - x) ** 2) / (2 * sigma * sigma))))
      }
    }
  }
  frame[18] = family
  return frame
}

/** A plane X = slope·Z + x0 + tilt·Y as a line for renderFrame. */
export const planeLine = ([slope, x0, tilt = 0]) => (Y, Z) => slope * Z + x0 + tilt * Y
/** How far a point is from a plane of the rig, in X. */
export const offPlane = ([slope, x0, tilt = 0], p) => Math.abs(p[0] - (slope * p[2] + x0 + tilt * p[1]))
/** The single line's sheet as a line for renderFrame. */
export const sheetLine = (s = SHEET) => (Y, Z) => sheetX(s, Y, Z)
