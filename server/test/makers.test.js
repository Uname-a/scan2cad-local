// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Which feature made each face of the finished part (makers.js), read from the engine, kept beside the part and put on
// the STEP's faces by what each face is; what an older part's sample of faces can be relied on for; and what the page
// lights for a feature picked in the list (public/facemesh.js lights, outline).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { MADE_FILE, keepMakers, madeFrom, matchMakers, readMakers, sampledMakers, withFrom } from '../src/makers.js'
import { facesHeader, packFaces, partFaces, readStepFaces, writeStepFaces } from '../src/stepfaces.js'
import { lights, outline, parseFaces } from '../public/facemesh.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-makers-'))

/** A 20 × 10 × 5 box, its corner on the origin, as a STEP. */
const k = await OcctKernel.init()
const STEP = k.exportStep(k.makeBox(20, 10, 5))
k.releaseAll()
const { faces: BOX } = await readStepFaces(STEP)
/** The box's faces as the engine lists them, its own way round: the top made by feature 7, the rest by 2. */
const listed = (faces = BOX) =>
  [...faces].reverse().map((f, index) => ({ index, kind: f.kind, centroid: f.at.map((v) => v + 0.003), area: f.area, normal: f.way, madeBy: { id: f.way[2] > 0.9 ? 7 : 2, name: 'x' } }))
const engine = (bodies) => async (tool, args) => (assert.equal(tool, 'reverse_body_describe'), assert.equal(args.edges, false), { json: { bodies } })
const top = BOX.findIndex((f) => f.way[2] > 0.9)

test('every face finds its feature by what it is, in whatever order the engine lists it, over all the bodies', async () => {
  const far = listed(BOX.map((f) => ({ ...f, at: [f.at[0] + 100, f.at[1], f.at[2]] }))).map((f) => ({ ...f, madeBy: { id: 9 } }))
  const made = await readMakers(engine([{ name: 'B', faceList: far }, { name: 'A', faceList: listed() }]))
  assert.equal(made.length, 12)
  const by = matchMakers(BOX, made)
  assert.deepEqual(by, BOX.map((_, i) => (i === top ? 7 : 2)))
  // One the engine does not have is nobody's, and takes no other's.
  const other = [...BOX, { ...BOX[0], at: [0, 0, 400] }]
  assert.deepEqual(matchMakers(other, made), [...by, null])
})

test('kept beside the part and put on its STEP’s faces, read again when it is kept anew; nothing kept where the engine says nothing', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'out'))
  fs.writeFileSync(path.join(dir, 'out', 'Part.step'), STEP)
  const result = { step: { file: 'Part.step' } }
  const get = async () => facesHeader(await partFaces(dir, result, { read: writeStepFaces }))
  const none = await get()
  assert.deepEqual([none.all, none.faces.some((f) => 'by' in f)], [false, false])
  assert.equal(await keepMakers(engine([{ faceList: listed() }]), dir), 6)
  const now = await get()
  assert.deepEqual([now.all, now.faces[top].by, now.faces.filter((f) => f.by === 2).length], [true, 7, 5])
  assert.equal(await keepMakers(async () => { throw new Error('no such tool') }, dir), 0)
  assert.equal(fs.existsSync(path.join(dir, MADE_FILE)), false, 'the last part’s are not left')
  await assert.rejects(keepMakers(async () => { throw Object.assign(new Error('Cancelled'), { code: 'cancelled' }) }, dir), /Cancelled/)
})

test('an older part: its sample of faces, by number, where all that was kept of them bears it out', () => {
  const tree = { features: [{ id: 2, name: 'Plate' }, { id: 7, name: 'Cap' }] }
  const list = BOX.map((f, index) => ({ index, kind: 'plane', feature: index === top ? 'Cap' : 'Plate' })).slice(0, 5)
  const angles = { elements: [{ kind: 'plane', dir: [0, 0, -1], at: [3, 3, 5], faceList: [{ index: top }] }] }
  const by = sampledMakers(BOX, { provenance: { list }, angles, tree, bodies: 1 })
  assert.deepEqual(by, BOX.map((_, i) => (i === 5 ? null : i === top ? 7 : 2)))
  const refused = (o) => assert.equal(sampledMakers(BOX, { provenance: { list }, angles, tree, bodies: 1, ...o }), null)
  refused({ bodies: 2 }) // numbered by body
  refused({ provenance: null })
  refused({ provenance: { list: [...list, list[0]] } })
  refused({ provenance: { list: list.map((f) => ({ ...f, kind: 'cylinder' })) } })
  refused({ angles: { elements: [{ ...angles.elements[0], at: [3, 3, 4] }] } }) // the face there lies elsewhere
})

test('what a feature is made from: its sketches, and the surfaces a split cuts with, not the body it changes', () => {
  assert.deepEqual(madeFrom({ kind: 'extrude', sketchId: 3 }), [3])
  assert.deepEqual(madeFrom({ kind: 'loft', sketches: [4, 5] }), [4, 5])
  assert.deepEqual(madeFrom({ kind: 'sweep', profile: 4, path: 5 }), [4, 5])
  assert.deepEqual(madeFrom({ kind: 'sweep', profile: 4, route: { points: [] } }), [4])
  assert.deepEqual(madeFrom({ kind: 'split', body: 2, tools: [{ kind: 'body', id: 6 }, 8] }), [6, 8])
  assert.deepEqual(madeFrom({ kind: 'boolean', body: 2, tool: [6] }), [])
  const dir = tmp()
  const tree = { features: [{ id: 3, name: 'S' }, { id: 4, name: 'E' }] }
  assert.deepEqual(withFrom(tree, dir), tree)
  fs.writeFileSync(path.join(dir, 'cad-tree.json'), JSON.stringify({ features: [{ id: 3, kind: 'sketch' }, { id: 4, kind: 'extrude', sketchId: 3 }] }))
  assert.deepEqual(withFrom(tree, dir).features, [{ id: 3, name: 'S' }, { id: 4, name: 'E', from: [3] }])
})

test('picked in the list: a feature’s own faces, else those of the features made from it, else none', () => {
  const list = [{ id: 1 }, { id: 2, from: [1] }, { id: 3 }, { id: 4, from: [3] }, { id: 5, from: [4] }, { id: 6 }]
  const by = new Set([2, 5, undefined])
  assert.deepEqual(lights(2, list, by), [2])
  assert.deepEqual(lights(1, list, by), [2])
  assert.deepEqual(lights(3, list, by), [5])
  assert.deepEqual(lights(6, list, by), [])
  // Two made of each other, which a tree never has: no loop.
  assert.deepEqual(lights(1, [{ id: 1, from: [2] }, { id: 2, from: [1] }], new Set()), [])
})

test('the line round a feature’s faces: their outer sides, not the ones they share', async () => {
  const b = packFaces(await readStepFaces(STEP), { all: true })
  const read = parseFaces(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  assert.equal(read.all, true)
  const length = (which) => {
    const e = outline(read, which)
    let sum = 0
    for (let i = 0; i < e.length; i += 6) sum += Math.hypot(e[i] - e[i + 3], e[i + 1] - e[i + 4], e[i + 2] - e[i + 5])
    return Math.round(sum)
  }
  const front = read.faces.findIndex((f) => f.way[1] < -0.9)
  assert.equal(length([top]), 60)
  assert.equal(length([top, front]), 60 + 50 - 40)
  assert.equal(length(read.faces.map((_, i) => i)), 0)
})
