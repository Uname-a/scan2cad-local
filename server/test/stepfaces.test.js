// SPDX-License-Identifier: AGPL-3.0-only
// The faces of a STEP for the 3D view (stepfaces.js), written by the service and read by the page
// (public/facemesh.js): each face with its own triangles, the faces it meets, and a colour no face beside it has.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { facesHeader, packFaces, partFaces, readStepFaces, shownStep, writeStepFaces } from '../src/stepfaces.js'
import { PALETTE, faceColours, parseFaces, touching } from '../public/facemesh.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-faces-'))

/** A 20 × 10 × 5 box, its corner on the origin, as a STEP. */
async function boxStep() {
  const k = await OcctKernel.init()
  const step = k.exportStep(k.makeBox(20, 10, 5))
  k.releaseAll()
  return step
}
const STEP = await boxStep()
/** The bytes as the page's fetch gives them. */
const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)

test('a box: six flat faces, each with its size, its place and the four it meets, and twelve edges', async () => {
  const got = await readStepFaces(STEP)
  assert.equal(got.faces.length, 6)
  assert.ok(got.faces.every((f) => f.kind === 'plane' && f.meets.length === 4))
  assert.deepEqual(got.faces.map((f) => Math.round(f.area)).sort((a, b) => a - b), [50, 50, 100, 100, 200, 200])
  const top = got.faces.find((f) => f.way[2] > 0.9)
  assert.deepEqual(top.at.map(Math.round), [10, 5, 5])
  assert.equal(got.edges.length, 12 * 6)
})

test('put in the run’s axes: the places and the ways turned with it, the sizes kept', async () => {
  // A quarter turn about X, and 100 mm along X.
  const got = await readStepFaces(STEP, { matrix: [1, 0, 0, 100, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1] })
  const was = got.faces.find((f) => f.way[1] < -0.9)
  assert.deepEqual(was.at.map(Math.round), [110, -5, 5])
  assert.equal(Math.round(was.area), 200)
})

test('written and read by the page: the same faces, every triangle on one of them, no corner shared by two', async () => {
  const got = await readStepFaces(STEP)
  const read = parseFaces(buffer(packFaces(got, { stamp: 'x' })))
  assert.deepEqual(read.faces, got.faces)
  assert.deepEqual([...read.positions], [...got.positions])
  assert.deepEqual([...read.edges], [...got.edges])
  assert.ok(read.faceOf.every((f) => f >= 0))
  const of = new Map()
  read.indices.forEach((corner, i) => {
    const face = read.faceOf[Math.floor(i / 3)]
    assert.equal(of.get(corner) ?? face, face)
    of.set(corner, face)
  })
  assert.throws(() => parseFaces(new ArrayBuffer(4)))
  assert.throws(() => parseFaces(buffer(Buffer.from('solid an STL, not faces'))))
})

test('no two faces that meet have the same colour, and the same part is coloured the same', async () => {
  const { faces } = await readStepFaces(STEP)
  const of = faceColours(faces)
  faces.forEach((f, i) => f.meets.forEach((j) => assert.notEqual(of[i], of[j])))
  assert.ok(of.every((c) => c >= 0 && c < PALETTE.length))
  assert.deepEqual(faceColours(faces), of)
  // More neighbours than colours: still one each.
  const star = [{ area: 9, meets: [1, 2, 3] }, ...[1, 2, 3].map(() => ({ area: 1, meets: [0, 1, 2, 3] }))]
  assert.ok(faceColours(star, 2).every((c) => c === 0 || c === 1))
})

test('faces picked hang together, or not', () => {
  const row = [{ meets: [1] }, { meets: [0, 2] }, { meets: [1] }]
  assert.equal(touching(row, [0, 1, 2]), true)
  assert.equal(touching(row, [0, 2]), false)
  assert.equal(touching(row, [1]), true)
})

test('a part’s faces are read once, and again when its STEP is another; a part without one has none', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'out'))
  const file = path.join(dir, 'out', 'Part.step')
  let reads = 0
  const read = (o) => (reads++, writeStepFaces(o))
  assert.equal(await partFaces(dir, { step: { file: 'Part.step' } }, { read }), null)
  fs.writeFileSync(file, STEP)
  const result = { step: { file: 'Part.step' } }
  const [a, b] = await Promise.all([partFaces(dir, result, { read }), partFaces(dir, result, { read })])
  assert.equal(a, b)
  assert.equal(facesHeader(a).faces.length, 6)
  await partFaces(dir, result, { read })
  assert.equal(reads, 1)
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000))
  await partFaces(dir, result, { read })
  assert.equal(reads, 2)
  assert.equal(shownStep(dir, { step: { file: '../Part.step' } }), null)
  assert.equal(facesHeader(file), null)
})

test('a scan checked against the person’s own CAD part: the faces are of the STEP that came with it', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'input'))
  fs.writeFileSync(path.join(dir, 'input', 'Drawn.step'), STEP)
  const result = { inspect: { reference: 'Drawn.step' }, step: null }
  assert.equal(shownStep(dir, result), path.join(dir, 'input', 'Drawn.step'))
  assert.equal(facesHeader(await partFaces(dir, result, { read: writeStepFaces })).faces.length, 6)
  assert.equal(shownStep(dir, { inspect: { reference: '../Drawn.step' } }), null)
  assert.equal(shownStep(dir, { inspect: { reference: 'Gone.step' } }), null)
})
