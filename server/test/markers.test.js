// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// MetroY marker dots: found on planes and curved faces, at both sizes, and
// nothing taken that is not a dot.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findMarkerDots } from '../src/markers.js'

/** A seeded normal noise, so every run sees the same scan. */
function noise(seed = 1) {
  let s = seed
  const uni = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296
  return (sigma) => sigma * Math.sqrt(-2 * Math.log(uni())) * Math.cos(2 * Math.PI * uni())
}

/** A flat scan 40 × 40 mm, 0.25 mm apart, with bumps: z = bump(x, y) + noise. */
function plane(bump = () => 0, { sigma = 0.008, half = 20, step = 0.25 } = {}) {
  const n = noise(7)
  const pos = []
  const nrm = []
  for (let x = -half; x <= half; x += step)
    for (let y = -half; y <= half; y += step) {
      pos.push(x, y, bump(x, y) + n(sigma))
      nrm.push(0, 0, 1)
    }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), count: pos.length / 3 }
}

/** A disc of diameter d standing h proud at (cx, cy), with a 0.15 mm edge. */
const disc = (cx, cy, d, h) => (x, y) => {
  const r = Math.hypot(x - cx, y - cy)
  return r <= d / 2 - 0.15 ? h : r <= d / 2 ? (h * (d / 2 - r)) / 0.15 : 0
}

test('a 6 mm and a 3 mm dot on a noisy flat face are found, where they are', () => {
  const six = disc(8, 6, 6, 0.12)
  const three = disc(-9, -7, 3, 0.08)
  const scan = plane((x, y) => six(x, y) + three(x, y))
  const t0 = Date.now()
  const dots = findMarkerDots(scan.positions, scan.normals, scan.count)
  const ms = Date.now() - t0
  assert.equal(dots.length, 2, JSON.stringify(dots))
  const big = dots.find((d) => d.diameter === 6)
  const small = dots.find((d) => d.diameter === 3)
  assert.ok(Math.hypot(big.center[0] - 8, big.center[1] - 6) < 0.3, `6 mm at ${big.center}`)
  assert.ok(Math.hypot(small.center[0] + 9, small.center[1] + 7) < 0.3, `3 mm at ${small.center}`)
  assert.ok(Math.abs(big.height - 0.12) < 0.02)
  assert.ok(Math.abs(small.height - 0.08) < 0.02)
  assert.ok(ms < 8000, `${ms} ms for ${scan.count} points`)
})

test('a dot on a curved face (a 25 mm radius cylinder) is found against the curve', () => {
  const R = 25
  const n = noise(3)
  const pos = []
  const nrm = []
  for (let a = -0.8; a <= 0.8; a += 0.25 / R)
    for (let y = -15; y <= 15; y += 0.25) {
      const along = a * R
      const r = Math.hypot(along - 2, y - 1)
      const h = r <= 2.85 ? 0.1 : r <= 3 ? (0.1 * (3 - r)) / 0.15 : 0
      const rr = R + h + n(0.008)
      pos.push(rr * Math.sin(a), y, rr * Math.cos(a))
      nrm.push(Math.sin(a), 0, Math.cos(a))
    }
  const dots = findMarkerDots(Float32Array.from(pos), Float32Array.from(nrm), pos.length / 3)
  assert.equal(dots.length, 1, JSON.stringify(dots))
  assert.equal(dots[0].diameter, 6)
  assert.ok(Math.abs(dots[0].height - 0.1) < 0.02)
})

test('nothing that is not a dot is taken: a plain face, a strip, a boss, a dimple, a dot cut by the edge', () => {
  assert.equal(findMarkerDots(...Object.values(plane())).length, 0, 'plain noisy face')
  const strip = plane((x) => (Math.abs(x) < 3 ? 0.12 : 0))
  assert.equal(findMarkerDots(strip.positions, strip.normals, strip.count).length, 0, 'a raised strip 6 mm wide')
  const boss = plane(disc(0, 0, 6, 1.5))
  assert.equal(findMarkerDots(boss.positions, boss.normals, boss.count).length, 0, 'a 6 mm boss 1.5 mm tall is a feature')
  const dimple = plane(disc(0, 0, 6, -0.12))
  assert.equal(findMarkerDots(dimple.positions, dimple.normals, dimple.count).length, 0, 'a dimple')
  const edge = plane(disc(19, 0, 6, 0.12))
  assert.equal(findMarkerDots(edge.positions, edge.normals, edge.count).length, 0, 'a dot at the edge of the face, its ring broken')
})
