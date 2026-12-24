// SPDX-License-Identifier: AGPL-3.0-only
// A photo of a synthetic reference part, drawn from its true shape (ROADMAP.md
// A10): what a person's telephone would show of it, for a part whose scan does
// not show all of it. Rays marched to the surface, a light over the shoulder,
// a table's grey behind; written as a PNG. No size stands in it.

import zlib from 'node:zlib'
import { compile, gradient } from './shapes.js'

const norm = (v) => {
  const l = Math.hypot(...v) || 1
  return v.map((c) => c / l)
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The part as seen from a side (from: towards the camera; up), width × height, RGB bytes. */
export function drawPart(def, { from, up = [0, 0, 1], width = 1000, height = 750 }) {
  const F = compile(def.part)
  const [lo, hi] = def.bounds
  const mid = lo.map((v, k) => (v + hi[k]) / 2)
  const reach = Math.hypot(...hi.map((v, k) => v - lo[k])) / 2
  const back = norm(from)
  const right = norm(cross(up, back))
  const top = cross(back, right)
  const far = 4 * reach
  const eye = mid.map((v, k) => v + far * back[k])
  const half = (1.05 * reach) / far
  const light = norm(back.map((v, k) => v + 0.6 * top[k] - 0.5 * right[k]))
  const out = Buffer.alloc(3 * width * height)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const u = ((2 * (i + 0.5)) / width - 1) * half
      const v = ((1 - (2 * (j + 0.5)) / height) * half * height) / width
      const d = norm(right.map((r, k) => r * u + top[k] * v - back[k]))
      let t = far - 1.2 * reach
      let hit = false
      for (let n = 0; n < 160 && t < far + 1.2 * reach; n++) {
        const s = F(eye[0] + t * d[0], eye[1] + t * d[1], eye[2] + t * d[2])
        if (s < 0.01) {
          hit = true
          break
        }
        // The distance of a shape put together may be a little too large at its corners: not the whole of it.
        t += Math.max(0.01, 0.9 * s)
      }
      let c = [206 - (30 * j) / height, 208 - (30 * j) / height, 212 - (30 * j) / height]
      if (hit) {
        const p = eye.map((e, k) => e + t * d[k])
        const n = norm(gradient(F, p[0], p[1], p[2], 1e-3))
        const lit = 0.28 + 0.62 * Math.max(0, dot(n, light)) + 0.1 * Math.max(0, dot(n, back))
        c = [150 * lit + 20, 158 * lit + 22, 172 * lit + 26]
      }
      for (let k = 0; k < 3; k++) out[3 * (j * width + i) + k] = Math.max(0, Math.min(255, Math.round(c[k])))
    }
  }
  return { width, height, rgb: out }
}

/** RGB bytes as a PNG. */
export function pngOf({ width, height, rgb }) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const b = Buffer.alloc(body.length + 8)
    b.writeUInt32BE(data.length, 0)
    body.copy(b, 4)
    b.writeUInt32BE(zlib.crc32(body), body.length + 4)
    return b
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8
  head[9] = 2
  const rows = Buffer.alloc((3 * width + 1) * height)
  for (let j = 0; j < height; j++) rgb.copy(rows, (3 * width + 1) * j + 1, 3 * width * j, 3 * width * (j + 1))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
