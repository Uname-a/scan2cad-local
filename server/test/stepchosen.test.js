// SPDX-License-Identifier: AGPL-3.0-only
// A STEP with what was chosen in it (stepchosen.js, PARITY.md X39): made from files the CAD kernel wrote, and read by it again.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { back } from '../public/studio/rigid.js'
import { chosenStep, exportChosen, intoSystem, liesThere, readBack, readText, stepBodies, stepChoice, writeChosenStep } from '../src/stepchosen.js'

const { OcctKernel } = await import('occt-wasm')
const k = await OcctKernel.init()
const solid = (s) => k.getSubShapes(s, 'solid')[0]

/** Three bodies: a plate with a bore and rounded edges, a hollow block with a hollow inside, and a ring turned from a spline. */
function sample(schema = 'AP214') {
  const bored = solid(k.cut(k.makeBox(40, 30, 10), k.translate(k.makeCylinder(5, 30), 20, 15, -5)))
  const plate = k.fillet(bored, k.getSubShapes(bored, 'edge').slice(0, 1), 2)
  const block = k.translate(solid(k.cut(k.makeBox(20, 20, 20), k.translate(k.makeSphere(6), 10, 10, 10))), 60, 0, 0)
  const spline = k.interpolatePoints([[10, 0], [12, 4], [9, 9], [11, 14]].map(([x, z]) => ({ x, y: 0, z })))
  const wire = k.makeWire([spline, k.makeLineEdge({ x: 11, y: 0, z: 14 }, { x: 5, y: 0, z: 14 }), k.makeLineEdge({ x: 5, y: 0, z: 14 }, { x: 5, y: 0, z: 0 }), k.makeLineEdge({ x: 5, y: 0, z: 0 }, { x: 10, y: 0, z: 0 })])
  const ring = k.translate(k.revolve(k.makeFace(wire), { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } }, 2 * Math.PI), 0, 80, 0)
  const doc = k.createXCAFDocument()
  doc.addShape(plate, { name: "Plate; #1 'a'", color: [1, 0, 0] })
  doc.addShape(block, { name: 'Gehäuse', color: [0.2, 0.4, 0.6] })
  doc.addShape(ring, { name: 'Ring' })
  try {
    return doc.exportSTEP({ schema })
  } finally {
    doc.close()
  }
}
// As the engine writes a file: bytes of UTF-8, read here a byte a letter.
const latin = (s) => Buffer.from(s, 'utf8').toString('latin1')
const text = latin(sample())
const near = (a, b, off = 1e-6) => assert.ok(Math.abs(a - b) <= off * Math.max(Math.abs(b), 1), `${a} is not ${b}`)

test('the bodies of a STEP are read by name and colour', () => {
  assert.deepEqual(stepBodies(text), [
    { n: 1, name: "Plate; #1 'a'", colour: '#ff0000', surface: false },
    { n: 2, name: 'Gehäuse', colour: '#336699', surface: false },
    { n: 3, name: 'Ring', colour: null, surface: false },
  ])
  assert.equal(readText("\\X2\\00E4\\X0\\ \\X\\E4 it''s"), "ä ä it's")
  assert.throws(() => stepBodies('ISO-10303-21;\nDATA;\nENDSEC;'), /no body/)
})

test('one body taken is that body and nothing of the others', async () => {
  const whole = await readBack(text)
  const each = []
  for (const n of [1, 2, 3]) {
    const one = chosenStep(text, { bodies: [n] })
    assert.equal(stepBodies(one.text).length, 1)
    assert.equal(stepBodies(one.text)[0].name, stepBodies(text)[n - 1].name)
    assert.equal(stepBodies(one.text)[0].colour, stepBodies(text)[n - 1].colour)
    const got = await readBack(one.text)
    assert.equal(got.solids, 1)
    assert.ok(got.valid)
    each.push(got)
    assert.ok(one.text.length < text.length / 1.2)
  }
  near(each.reduce((a, b) => a + b.volume, 0), whole.volume)
  assert.equal(each.reduce((a, b) => a + b.faces, 0), whole.faces)
  assert.throws(() => chosenStep(text, { bodies: [4] }), /no body 4/)
})

test('AP242 is written as the kernel writes it, and back', async () => {
  const plain = (s) => s.replace(/\s+/g, '').replace(/FILE_NAME\(.*?\);/, '')
  const both = [latin(sample('AP242')), text]
  // The same statements as the kernel's own file of the other protocol, in its order.
  for (const [from, to, schema] of [[text, both[0], 'AP242'], [both[0], text, 'AP214']]) assert.equal(plain(chosenStep(from, { schema }).text), plain(to))
  assert.match(chosenStep(text, { schema: 'AP242' }).text, /AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF/)
})

test('without names and colours, and under a name given', () => {
  const bare = chosenStep(text, { names: false, colours: false })
  assert.deepEqual(stepBodies(bare.text).map((b) => [b.name, b.colour]), [['Body 1', null], ['Body 2', null], ['Body 3', null]])
  assert.doesNotMatch(bare.text, /COLOUR|Plate|Geh/)
  const one = chosenStep(text, { bodies: [3], title: "M8 flange's" })
  assert.equal(stepBodies(one.text)[0].name, "M8 flange's")
  assert.match(one.text, /FILE_NAME\('M8 flange''s'/)
  // Of several, the name is the file's alone.
  assert.equal(stepBodies(chosenStep(text, { title: 'Both' }).text)[0].name, "Plate; #1 'a'")
})

test('surfaces alone are the solids’ own faces, a hollow’s with them, with no solid', async () => {
  const made = chosenStep(text, { what: 'surfaces' })
  assert.ok(made.bodies.every((b) => b.surface) && stepBodies(made.text).every((b) => b.surface))
  assert.deepEqual(stepBodies(made.text).map((b) => b.colour), ['#ff0000', '#336699', null])
  const [was, now] = [await readBack(text), await readBack(made.text)]
  assert.equal(now.solids, 0)
  assert.equal(now.faces, was.faces)
  near(now.area, was.area)
})

test('in inches it opens at the same size', async () => {
  const made = chosenStep(text, { units: 'in' })
  assert.match(made.text, /CONVERSION_BASED_UNIT\('INCH'/)
  assert.doesNotMatch(made.text, /PCURVE/)
  // The plate's 40 mm.
  assert.match(made.text, /CARTESIAN_POINT\('',\(1\.5748031496063,/)
  const [was, now] = [await readBack(text), await readBack(made.text)]
  assert.ok(now.valid)
  assert.equal(now.solids, 3)
  assert.equal(now.faces, was.faces)
  near(now.volume, was.volume)
  near(now.area, was.area)
  // A size it does not know is not guessed at.
  assert.throws(() => chosenStep(text.replace(/CIRCLE\('',(#\d+),5\.\)/, "CLOTHOID_CURVE('',$1,5.)"), { units: 'in' }), /not written in inches here \(clothoid curve\)/)
})

test('in another coordinate system every shape goes along: the scanner’s, and one named (PARITY.md X8)', async () => {
  // A quarter turn about Z and a push: what the scan file has at p lies at the part's (r p + t).
  const frame = { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [100, 20, -5], mmPerUnit: 1 }
  const systems = [{ name: 'Fixture', origin: [10, 0, 0], x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] }]
  const box = (t) => {
    const s = k.importStep(t)
    const b = k.getBoundingBox(s)
    return { b: [b.xmin, b.ymin, b.zmin, b.xmax, b.ymax, b.zmax], v: k.getVolume(s), ok: k.isValid(s) }
  }
  const one = chosenStep(text, { bodies: [1] }).text
  const was = box(one)
  const at = (corner) => corner(was.b.slice(0, 3)).map((v, i) => [v, corner(was.b.slice(3))[i]]).map((p) => p.sort((a, b) => a - b))
  const check = (move, corner) => {
    const now = box(chosenStep(text, { bodies: [1] }, move).text)
    near(now.v, was.v)
    assert.ok(now.ok)
    at(corner).forEach(([lo, hi], i) => { near(now.b[i], lo, 1e-4); near(now.b[i + 3], hi, 1e-4) })
  }
  check(intoSystem('scanner', { frame }), ([x, y, z]) => [y - 20, -(x - 100), z + 5])
  check(intoSystem('Fixture', { frame, systems }), ([x, y, z]) => [z, x - 10, y])
  // Files that are the scanner's already: nothing to move for it, and the named one from there.
  assert.equal(intoSystem('scanner', { frame, exportFrame: 'scan' }), null)
  check(intoSystem('Fixture', { frame, systems, exportFrame: 'scan' }), ([x, y, z]) => [z - 5, -y + 100 - 10, x + 20])
  assert.equal(intoSystem(null, null), null)
  assert.throws(() => intoSystem('Nope', { frame, systems }), /no coordinate system “Nope”/)
  assert.throws(() => intoSystem('scanner', null), /no coordinate system/)
  assert.throws(() => stepChoice({ system: 3 }), /Name the coordinate system/)
})

test('a shape written in the wrong place is noticed, though its area, faces and volume are right (PARITY.md X8)', async (tt) => {
  const move = intoSystem('Fixture', { systems: [{ name: 'Fixture', origin: [10, 0, 3], x: [0.8, 0.6, 0], y: [0, 0, 1], z: [0.6, -0.8, 0] }] })
  const was = await readBack(text)
  for (const choice of [{}, { units: 'in' }, { what: 'surfaces' }, { units: 'in', what: 'surfaces', schema: 'AP242' }]) assert.ok(liesThere(was, await readBack(chosenStep(text, choice, move).text), move), JSON.stringify(choice))
  // Not moved; moved by the way back; moved but not turned; turned otherwise about the same middle.
  assert.ok(!liesThere(was, was, move))
  assert.ok(!liesThere(was, await readBack(chosenStep(text, {}, back(move)).text), move))
  assert.ok(!liesThere(was, await readBack(chosenStep(text, {}, { ...move, r: [1, 0, 0, 0, 1, 0, 0, 0, 1] }).text), move))
  assert.ok(!liesThere(was, { ...was, corners: was.corners.map(([x, y, z]) => [2 * was.at[0] - x, 2 * was.at[1] - y, z]) }, null))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stepchosen-'))
  tt.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const [from, to] = ['a.step', 'b.step'].map((f) => path.join(dir, f))
  fs.writeFileSync(from, text, 'latin1')
  assert.deepEqual((await writeChosenStep({ from, to, choice: { units: 'in', bodies: [2, 3] }, move })).checked, true)
  // A move that stretches: refused, and nothing is written.
  fs.rmSync(to)
  await assert.rejects(writeChosenStep({ from, to, move: { ...move, r: move.r.map((v) => 1.001 * v) } }), /not the same part in that coordinate system/)
  assert.ok(!fs.existsSync(to))
})

test('what cannot be is refused before anything is written', () => {
  for (const [bad, words] of [[{ schema: 'AP203' }, /schema: AP214 or AP242/], [{ units: 'ft' }, /units/], [{ what: 'mesh' }, /what/], [{ bodies: [] }, /at least one body/], [{ bodies: ['1'] }, /at least one body/]]) assert.throws(() => stepChoice(bad), (e) => words.test(e.message) && e.status === 400)
})

test('a file is written, read back where its shapes were written anew, and one not the same is not kept', async (tt) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stepchosen-'))
  tt.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const from = path.join(dir, 'a.step')
  fs.writeFileSync(from, text, 'latin1')
  const to = path.join(dir, 'b.step')
  assert.deepEqual(await writeChosenStep({ from, to, choice: { bodies: [2] } }), { bodies: [{ name: 'Gehäuse', surface: false }], checked: false })
  assert.equal((await writeChosenStep({ from, to, choice: { units: 'in', what: 'surfaces', schema: 'AP242' } })).checked, true)
  // A part the engine holds: written by it, then as chosen; its own file is gone.
  const asked = []
  const call = async (tool, args) => (asked.push([tool, { ...args, path: 0 }]), fs.writeFileSync(args.path, text, 'latin1'))
  const got = await exportChosen({ call, write: writeChosenStep, dir: path.join(dir, 'out'), name: 'flange M8', bodies: [11, 12], units: 'mm', schema: 'AP242', title: 'flange M8' })
  assert.deepEqual(asked, [['reverse_export_step', { path: 0, bodies: [11, 12] }]])
  assert.equal(path.basename(got.file), 'flange M8.step')
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')), ['flange M8.step'])
  // With nothing chosen but the protocol, the engine's own file as it wrote it: a variant's (variants.js).
  asked.length = 0
  const own = await exportChosen({ call, dir: path.join(dir, 'out'), name: 'M8', schema: 'AP242' })
  assert.deepEqual([own, asked], [{ file: path.join(dir, 'out', 'M8.step') }, [['reverse_export_step', { path: 0, schema: 'AP242' }]]])
  assert.equal(fs.readFileSync(own.file, 'latin1'), text)
})
