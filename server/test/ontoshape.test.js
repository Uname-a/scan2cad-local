// SPDX-License-Identifier: AGPL-3.0-only
// What is selected on a mesh laid onto the plane or the cylinder that fits it (src/cloud/ontoshape.js, CLEANUP.md K92).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pickMesh } from '../public/mesh/meshpick.js'
import { ontoShape, ontoShapeStl } from '../src/cloud/ontoshape.js'
import { stlPositions } from '../src/cloud/triangles.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-onto-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A sheet of squares n × m, each two triangles, its corners where at(i, j) says: nine numbers a triangle. */
function sheet(n, m, at) {
  const P = []
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) P.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1))
  return P
}
const ball = (centre, radius) => ({ kind: 'sphere', centre, radius })
/** A flat plate 40 mm square leaning in the space, with a dent 0.6 mm deep in its middle. */
const lean = ([x, y, z]) => [x * Math.cos(0.3) - z * Math.sin(0.3) + 5, y - 7, x * Math.sin(0.3) + z * Math.cos(0.3) + 2]
const dented = sheet(40, 40, (i, j) => lean([i, j, -0.6 * Math.exp(-((i - 20) ** 2 + (j - 20) ** 2) / 8)]))

test('a dent goes back to the plate it is in, which it does not pull the fit off', () => {
  const mesh = pickMesh(Float32Array.from(dented))
  const { did, changed } = ontoShape(mesh, ball(lean([20, 20, 0]), 12), 'plane')
  assert.ok(Math.abs(did.max - 0.6) < 0.03, `the dent's bottom moved ${did.max} mm`)
  assert.ok(did.median < 0.02, `the rest ${did.median} mm`)
  assert.equal(did.past, true)
  assert.ok(changed.length > did.triangles, 'the triangles beside it follow the corners they share')
  // Flat again, where it was selected: along the plate's own normal.
  const n = lean([0, 0, 1]).map((v, a) => v - lean([0, 0, 0])[a])
  const o = lean([0, 0, 0])
  let worst = 0
  for (let c = 0; c < mesh.positions.length / 3; c++) worst = Math.max(worst, Math.abs([0, 1, 2].reduce((s, a) => s + (mesh.positions[3 * c + a] - o[a]) * n[a], 0)))
  assert.ok(worst < 0.03, `at most ${worst} mm off the plate`)
})

test('a round face comes round again, its radius said, a bore told from a boss', () => {
  for (const side of [1, -1]) {
    // Half a tube of Ø20, a bump 0.3 mm on it; turned inside out it is a bore.
    const P = sheet(60, 30, (i, j) => {
      const a = (side * Math.PI * i) / 60
      const r = 10 + 0.3 * Math.exp(-((i - 30) ** 2 + (j - 15) ** 2) / 10)
      return [r * Math.cos(a), r * Math.sin(a), j]
    })
    const mesh = pickMesh(Float32Array.from(P))
    const { did } = ontoShape(mesh, ball([0, 0, 15], 40), 'cylinder')
    assert.ok(Math.abs(did.radius - 10) < 0.02, `radius ${did.radius}`)
    assert.equal(did.side, side > 0 ? 'boss' : 'bore')
    for (let c = 0; c < mesh.positions.length / 3; c++) assert.ok(Math.abs(Math.hypot(mesh.positions[3 * c], mesh.positions[3 * c + 1]) - 10) < 0.03)
  }
})

test('two faces at once, both sides of a wall, a flat face as a round one and too few triangles are refused', () => {
  const corner = pickMesh(Float32Array.from([...sheet(20, 20, (i, j) => [i, j, 0]), ...sheet(20, 20, (i, j) => [0, j, i])]))
  assert.throws(() => ontoShape(corner, ball([0, 10, 0], 60), 'plane'), /no one flat face/)
  const wall = pickMesh(Float32Array.from([...sheet(20, 20, (i, j) => [i, j, 1]), ...sheet(20, 20, (i, j) => [j, i, 0])]))
  assert.throws(() => ontoShape(wall, ball([10, 10, 0], 60), 'plane'), /no one flat face/)
  const flat = pickMesh(Float32Array.from(sheet(20, 20, (i, j) => [i, j, 0])))
  assert.throws(() => ontoShape(flat, ball([10, 10, 0], 60), 'cylinder'), /No cylinder fits|too little/)
  assert.throws(() => ontoShape(flat, ball([0, 0, 0], 0.5), 'plane'), /Too few/)
  assert.throws(() => ontoShape(flat, ball([90, 0, 0], 1), 'plane'), /no triangle/)
})

test('the file: only the triangles with a corner moved are written over, their normals with them', () => {
  const n = dented.length / 9
  const buf = Buffer.alloc(84 + 50 * n)
  buf.writeUInt32LE(n, 80)
  dented.forEach((v, i) => buf.writeFloatLE(v, 96 + 50 * Math.floor(i / 9) + 4 * (i % 9)))
  const [from, to] = [path.join(tmp, 'a.stl'), path.join(tmp, 'b.stl')]
  fs.writeFileSync(from, buf)
  const did = ontoShapeStl(from, to, ball(lean([20, 20, 0]), 12), 'plane')
  const after = fs.readFileSync(to)
  assert.equal(after.length, buf.length)
  let same = 0
  for (let t = 0; t < n; t++) if (after.subarray(84 + 50 * t, 134 + 50 * t).equals(buf.subarray(84 + 50 * t, 134 + 50 * t))) same++
  assert.ok(same > n / 2 && same <= n - did.triangles, `${same} of ${n} as they were`)
  // Joined as before: as many corners.
  assert.equal(pickMesh(stlPositions(after)).corners.count, 41 * 41)
})
