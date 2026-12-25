// SPDX-License-Identifier: AGPL-3.0-only
// The part's own shape read off its STEP (bodyshape.js): how its faces bend, how they go on into each other across an
// edge, and how thick it is, on bodies whose numbers are known.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OcctKernel } from 'occt-wasm'
import { meetKind, readBodyShape, readWalls } from '../src/bodyshape.js'
import { readStepFaces } from '../src/stepfaces.js'

const k = await OcctKernel.init()
const V = (x, y, z) => ({ x, y, z })
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, wanted ${b}`)
const edgeAt = (shape, p) => shape.edges.find((e) => Math.hypot(...e.at.map((x, i) => x - p[i])) < 0.5)

/** A 40 × 30 × 20 block, the edge from (0, 0, 0) up rounded to 5 mm. */
const rounded = () => {
  const box = k.makeBox(40, 30, 20)
  const up = k.getSubShapes(box, 'edge').find((e) => {
    const { first, last } = k.curveParameters(e)
    const m = k.curvePointAtParam(e, (first + last) / 2)
    return Math.hypot(m.x, m.y) < 1e-6
  })
  return k.fillet(box, [up], 5)
}

test('a round is tangent to its walls and bends 5 mm against flat; a block’s own edges only touch, at 90°', async () => {
  const text = k.exportStep(rounded())
  const shape = await readBodyShape(text)
  assert.equal(shape.edges.length, 15)
  const seam = edgeAt(shape, [5, 0, 10])
  assert.equal(seam.kind, 'tangent')
  assert.ok(seam.deg < 0.001, `${seam.deg}`)
  near(Math.max(...seam.bends), 0.2, 1e-4, 'the round’s bend')
  near(Math.min(...seam.bends), 0, 1e-6, 'the wall’s bend')
  const far = edgeAt(shape, [40, 30, 10])
  assert.equal(far.kind, 'contact')
  near(far.deg, 90, 1e-6, 'a block’s corner')
  // The corners are the triangles' of the view, face by face.
  const faces = await readStepFaces(text)
  assert.equal(shape.bends.length, (2 * faces.positions.length) / 3)
  const round = faces.faces.findIndex((f) => f.kind === 'cylinder')
  const [from] = faces.faces[round].tris
  const c = faces.indices[3 * from]
  near(shape.bends[2 * c + 1], 0.2, 1e-4, 'bulging')
  near(shape.bends[2 * c], 0, 1e-6, 'straight along it')
  assert.ok(seam.faces.includes(round))
  assert.equal(seam.ends.length % 6, 0)
})

test('a bore bends in, one arc in two pieces goes on with its bend, and a slight kink is told from none', async () => {
  const bored = k.cut(k.makeBox(40, 40, 10), k.translate(k.makeCylinder(6, 10), 20, 20, 0))
  const shape = await readBodyShape(k.exportStep(bored))
  const faces = await readStepFaces(k.exportStep(bored))
  const c = faces.indices[3 * faces.faces.find((f) => f.kind === 'cylinder').tris[0]]
  near(shape.bends[2 * c], -1 / 6, 1e-4, 'a bore')
  // A half round drawn as two arcs of one circle, on a block.
  const half = [k.makeLineEdge(V(-10, 0, 0), V(10, 0, 0)), k.makeCircleArc(V(0, 0, 0), V(0, 0, 1), 10, 0, 1), k.makeCircleArc(V(0, 0, 0), V(0, 0, 1), 10, 1, Math.PI)]
  const domed = await readBodyShape(k.exportStep(k.extrude(k.makeFace(k.makeWire(half)), 0, 0, 10)))
  const join = edgeAt(domed, [10 * Math.cos(1), 10 * Math.sin(1), 5])
  assert.equal(join.kind, 'curvature')
  for (const b of join.bends) near(b, 0.1, 1e-4, 'both 10 mm')
  // Two walls 2° off each other.
  const [s, co] = [Math.sin((2 * Math.PI) / 180), Math.cos((2 * Math.PI) / 180)]
  const run = [V(0, 0, 0), V(20, 0, 0), V(20 + 20 * co, 20 * s, 0), V(20 + 20 * co, 30, 0), V(0, 30, 0)]
  const face = k.makeFace(k.makeWire(run.map((p, i) => k.makeLineEdge(p, run[(i + 1) % run.length]))))
  const kinked = await readBodyShape(k.exportStep(k.extrude(face, 0, 0, 10)))
  const kink = edgeAt(kinked, [20, 0, 5])
  assert.equal(kink.kind, 'contact')
  near(kink.deg, 2, 1e-4, 'the kink')
})

test('what two faces are to each other', () => {
  assert.equal(meetKind({ deg: 12, bends: null }), 'contact')
  assert.equal(meetKind({ deg: 0.1, bends: [0.2, 0] }), 'tangent')
  assert.equal(meetKind({ deg: 0.1, bends: [0.2, 0.199] }), 'curvature')
  assert.equal(meetKind({ deg: 0, bends: [0, 0.0005] }), 'curvature')
  assert.equal(meetKind({ deg: 0, bends: null }), 'tangent')
})

test('the material along a ray, from its skin to the next', async () => {
  assert.deepEqual(await readWalls(k.exportStep(rounded()), [{ at: [10, 10, 20], dir: [0, 0, -2] }, { at: [40, 10, 10], dir: [1, 0, 0] }]), [20, null])
  // A pipe 2 mm thick, from places 0.04 mm off its round faces, as triangles lie: outside, and in the bore.
  const pipe = k.exportStep(k.cut(k.makeCylinder(12, 30), k.makeCylinder(10, 30)))
  const { faces } = await readStepFaces(pipe)
  const [outer, bore] = [12, 10].map((r) => faces.findIndex((f) => f.radius === r))
  const [a, b] = await readWalls(pipe, [{ at: [11.96, 0, 10], dir: [-1, 0, 0], face: outer }, { at: [0, 9.96, 10], dir: [0, 1, 0], face: bore }])
  near(a, 2, 1e-3, 'from outside')
  near(b, 2, 2e-3, 'from the bore')
})
