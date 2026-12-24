// SPDX-License-Identifier: AGPL-3.0-only
// Several parts in one scan (ROADMAP A9): which scans are asked about and
// which not, each part written out where it lay, the jobs made of them, and
// one STEP that holds them all in place.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JobStore } from '../src/jobs.js'
import { LOOK_SHAPE, readLook } from '../src/look.js'
import { PARTS_FACTS, PARTS_LABELS, askable, dropParts, keptParts, readParts, splitScan } from '../src/partsplit.js'
import { scanTriangles } from '../src/scanfile.js'
import { findParts } from '../src/severalparts.js'
import { assemblyOf, assemblyStep, placeOf, siblingsOf, stepText } from '../src/stepassembly.js'
import { readPointCloud } from '../src/pointcloud.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-parts-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))

// ---- Scenes: boxes and a table, as a scanner leaves them.
const joined = (...all) => {
  const P = []
  const T = []
  for (const m of all) {
    const n = P.length / 3
    P.push(...m.P)
    T.push(...m.T.map((v) => v + n))
  }
  return { P: Float32Array.from(P), T: Uint32Array.from(T), n: P.length / 3, N: null }
}
/** A box at [x, y, z], its sides [w, d, h]; faces left out by name: x0 x1 y0 y1 z0 z1. */
function box([x, y, z], [w, d, h], without = []) {
  const P = []
  for (const k of [0, h]) for (const [a, b] of [[0, 0], [w, 0], [w, d], [0, d]]) P.push(x + a, y + b, z + k)
  const faces = { z0: [0, 3, 2, 1], z1: [4, 5, 6, 7], y0: [0, 1, 5, 4], x1: [1, 2, 6, 5], y1: [2, 3, 7, 6], x0: [3, 0, 4, 7] }
  const T = []
  for (const [k, [a, b, c, e]] of Object.entries(faces)) if (!without.includes(k)) T.push(a, b, c, a, c, e)
  return { P, T }
}
/** A table top at z over [x0, x1] × [y0, y1], left out under the boxes [x, y, w, d]. */
function table([x0, x1, y0, y1], z, under = [], step = 2) {
  const P = []
  const T = []
  const nx = Math.round((x1 - x0) / step)
  const ny = Math.round((y1 - y0) / step)
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) P.push(x0 + i * step, y0 + j * step, z)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const [cx, cy] = [x0 + (i + 0.5) * step, y0 + (j + 0.5) * step]
      if (under.some(([x, y, w, d]) => cx > x && cx < x + w && cy > y && cy < y + d)) continue
      const a = j * (nx + 1) + i
      T.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1)
    }
  }
  return { P, T }
}
const count = (scene, mm) => findParts(scene, mm).parts.length

const FEET = [[20, 20, 60, 40], [110, 30, 40, 30]]
const onTable = () => joined(box([20, 20, 5], [60, 40, 20], ['z0']), box([110, 30, 5], [40, 30, 25], ['z0']), table([0, 180, 0, 90], 5, FEET))

test('two parts on one table are asked about, with their sizes; the table is neither', () => {
  const r = findParts(onTable())
  assert.equal(r.parts.length, 2)
  assert.equal(r.left.table, true)
  const sizes = r.parts.map((p) => p.max.map((v, a) => v - p.min[a]))
  for (const want of [[60, 40, 20], [40, 30, 25]]) assert.ok(sizes.some((s) => s.every((v, a) => Math.abs(v - want[a]) < 0.6)), `${want} among ${JSON.stringify(sizes)}`)
})

test('the table taken off before, two parts are still two, open underneath the same way', () => {
  assert.equal(count(joined(box([0, 0, 0], [60, 40, 20], ['z0']), box([90, 0, 0], [40, 30, 25], ['z0']))), 2)
  // One turned over: a patch open another way is no part beside the first.
  assert.equal(count(joined(box([0, 0, 0], [60, 40, 20], ['z0']), box([90, 0, 30], [40, 30, 25], ['x0', 'y0', 'z1']))) < 2, true)
})

test('closed parts are told anywhere, and in the units of the file', () => {
  const inches = joined(box([0, 0, 0], [2, 1, 1]), box([4, 2, 3], [1, 1, 1]))
  const r = findParts(inches, 25.4)
  assert.equal(r.parts.length, 2)
  assert.deepEqual(r.parts[0].size.map(Math.round), [51, 25, 25])
  assert.ok(Math.abs(r.parts[1].min[2] - 3) < 0.05, 'its box in the file’s units')
})

test('one part is not asked about: alone, with specks and marker blocks, in tatters', () => {
  assert.equal(count(joined(box([0, 0, 0], [60, 40, 20]))), 0)
  assert.equal(count(joined(box([20, 20, 5], [60, 40, 20], ['z0']), table([0, 180, 0, 90], 5, [FEET[0]]))) < 2, true)
  // Specks, and a block too small beside the part.
  assert.equal(count(joined(box([0, 0, 0], [60, 40, 20]), box([70, 0, 0], [6, 6, 6]), box([80, 20, 0], [1, 1, 1]))) < 2, true)
  // Its top scanned but for a strip across it: two pieces, no side between them.
  assert.equal(count(joined(box([0, 0, 0], [40, 40, 10], ['x1', 'z0']), box([44, 0, 0], [40, 40, 10], ['x0', 'z0']))) < 2, true)
  // A bore's wall apart from its part: inside it.
  assert.equal(count(joined(box([0, 0, 0], [60, 40, 20]), box([20, 10, 2], [20, 20, 16]))) < 2, true)
})

test('a scrap at the table’s rim is no part', () => {
  const at = [0, 160, 0, 90]
  assert.equal(count(joined(box([20, 20, 5], [60, 40, 20], ['z0']), box([150, 30, 5], [30, 30, 25], ['z0']), table(at, 5, [FEET[0], [150, 30, 30, 30]]))) < 2, true)
})

// ---- Read for the window, and written out.
function writeStl(file, { P, T }) {
  const n = T.length / 3
  const buf = Buffer.alloc(84 + 50 * n)
  buf.writeUInt32LE(n, 80)
  for (let t = 0, o = 84; t < n; t++, o += 50) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) buf.writeFloatLE(P[3 * T[3 * t + k] + a], o + 12 + 12 * k + 4 * a)
  fs.writeFileSync(file, buf)
}
function folder(name, scene) {
  const dir = fs.mkdtempSync(path.join(root, 'job-'))
  fs.mkdirSync(path.join(dir, 'input'))
  if (scene) writeStl(path.join(dir, 'input', name), scene)
  return { dir, inputDir: path.join(dir, 'input') }
}

test('what is found is kept beside the look, a colour’s number for each triangle drawn; other units read it again', () => {
  const at = folder('two.stl', onTable())
  readLook(at)
  assert.equal(keptParts(at.dir, at.inputDir), null)
  const facts = readParts(at)
  assert.deepEqual(facts.parts.map((p) => p.k), [1, 2])
  assert.deepEqual(keptParts(at.dir, at.inputDir), facts)
  const labels = fs.readFileSync(path.join(at.dir, PARTS_LABELS))
  const shape = fs.readFileSync(path.join(at.dir, LOOK_SHAPE))
  assert.equal(labels.length, shape.length / 36)
  assert.deepEqual([...new Set(labels)].sort(), [0, 1, 2])
  assert.equal(keptParts(at.dir, at.inputDir, { units: 'in' }), null)
  dropParts(at.dir)
  assert.equal(fs.existsSync(path.join(at.dir, PARTS_FACTS)), false)
})

test('each part is written out where it lay, whole, the table in neither', () => {
  const at = folder('two.stl', onTable())
  readLook(at)
  const facts = readParts(at)
  const out = splitScan({ ...at, wanted: [1, 2] })
  assert.equal(out.length, 2)
  for (const p of out) {
    const m = scanTriangles(p.file)
    assert.equal(m.triangles.length / 3, 10, 'five sides, two triangles each')
    const lo = [0, 1, 2].map((a) => Math.min(...Array.from(m.positions).filter((_, i) => i % 3 === a)))
    assert.ok([[20, 20, 5], [110, 30, 5]].some((c) => c.every((v, a) => v === lo[a])), String(lo))
  }
  assert.equal(facts.parts.length, 2)
  assert.throws(() => splitScan({ ...at, wanted: [3] }), /no part 3/)
})

test('a point cloud is taken apart with what its points carry', () => {
  const at = folder()
  const lines = []
  for (const [x, w] of [[0, 30], [50, 24]]) {
    for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) {
      const [u, v] = [i / 40, j / 40]
      for (const f of [0, 1]) lines.push([x + w * u, 30 * v, 20 * f], [x + w * u, 30 * f, 20 * v], [x + w * f, 30 * u, 20 * v])
    }
  }
  fs.writeFileSync(path.join(at.inputDir, 'two.ply'), `ply\nformat ascii 1.0\nelement vertex ${lines.length}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n${lines.map((p) => `${p.join(' ')} ${p[0] < 40 ? '200 10 10' : '10 10 200'}`).join('\n')}\n`)
  readLook(at)
  assert.equal(readParts(at).parts.length, 2)
  const out = splitScan({ ...at, wanted: [1, 2] })
  assert.equal(out.reduce((s, p) => s + p.count, 0), lines.length)
  for (const p of out) {
    const c = readPointCloud(p.file)
    assert.equal(c.count, p.count)
    assert.equal(new Set(Array.from({ length: c.count }, (_, i) => c.colors[3 * i])).size, 1, 'one part’s colour alone')
  }
  assert.doesNotMatch(fs.readFileSync(out[0].file).subarray(0, 200).toString('latin1'), /\bmm\b/, 'no unit claimed')
})

test('nothing is asked where the scan is already said to be cut, cleaned, checked or in pieces', () => {
  assert.equal(askable({}), true)
  for (const job of [{ purpose: 'clean' }, { purpose: 'inspect' }, { pieces: true }, { broken: {} }, { plan: {} }, { prepare: { box: [[0, 0, 0]] } }, { prepare: { marks: {} } }]) assert.equal(askable(job), false, JSON.stringify(job))
})

// ---- The jobs made of them.
test('each part is a job of its own: the details and its hints, exported where it lay, one group; the scan’s own not run', () => {
  const jobs = new JobStore({ dir: fs.mkdtempSync(path.join(root, 'jobs-')), run: async () => {}, settings: null })
  const started = []
  jobs.start = (id) => started.push(id)
  const j = jobs.create({ name: 'Two v1.2', description: 'cast', tolerance: 0.2, units: null, fields: { material: 'steel', serial: '0012' } })
  j.hints = [{ id: 'a', kind: 'feature', text: 'bore', at: [5, 5, 5] }, { id: 'b', kind: 'feature', text: 'slot', at: [55, 5, 5] }, { id: 'c', kind: 'ignore', at: [500, 0, 0], radius: 4 }]
  j.calipers = [{ id: 'q', what: 'x', a: [0, 0, 0], b: [10, 0, 0], true: 10.1 }]
  const files = ['one', 'two'].map((n) => path.join(jobs.dirOf(j.id), `${n}.stl`))
  for (const f of files) fs.writeFileSync(f, 'x')
  const made = jobs.splitInto(j.id, [{ file: files[0], min: [0, 0, 0], max: [10, 10, 10] }, { file: files[1], min: [50, 0, 0], max: [60, 10, 10] }], { units: 'in' })
  assert.deepEqual(started, made.map((c) => c.id))
  assert.deepEqual(made.map((c) => c.name), ['Two v1 2 part 1', 'Two v1 2 part 2'])
  for (const [i, c] of made.entries()) {
    assert.equal(c.scanFrame, true)
    assert.equal(c.units, 'in')
    assert.equal(c.tolerance, 0.2)
    assert.equal(c.description, 'cast')
    assert.equal(c.group, 'Two v1.2')
    assert.deepEqual(c.hints.map((h) => h.id), [['a'], ['b']][i])
    assert.equal(c.calipers.length, 1)
    assert.deepEqual(fs.readdirSync(path.join(jobs.dirOf(c.id), 'input')), [`Two v1 2 part ${i + 1}.stl`])
    assert.deepEqual(c.fields, { material: 'steel' }, "the scan's serial number is no part's")
    assert.deepEqual(jobs.summary(c).splitFrom, { id: j.id, name: 'Two v1.2', k: i + 1, of: 2 })
  }
  assert.equal(j.status, 'draft')
  assert.deepEqual(jobs.summary(j).splitInto, made.map((c) => c.id))
  assert.deepEqual(siblingsOf(jobs, made[1]).map((c) => c.id), made.map((c) => c.id))
  // A part deleted: named no more; all of them, and the scan can be asked about again.
  for (const c of made) jobs.remove(c.id, { forever: true })
  assert.equal(jobs.summary(j).splitInto, undefined)
})

test('a part that cannot be made leaves none behind', () => {
  const jobs = new JobStore({ dir: fs.mkdtempSync(path.join(root, 'jobs-')), run: async () => {}, settings: null })
  const j = jobs.create({ name: 'Two' })
  const file = path.join(jobs.dirOf(j.id), 'one.stl')
  fs.writeFileSync(file, 'x')
  assert.throws(() => jobs.splitInto(j.id, [{ file, min: [0, 0, 0], max: [1, 1, 1] }, { file: `${file}.gone`, min: [0, 0, 0], max: [1, 1, 1] }]))
  assert.deepEqual(jobs.list().map((x) => x.id), [j.id])
})

// ---- One STEP of them all.
/** A STEP as the kernel writes one, a point its only geometry. */
const kernelStep = (x, name = 'Solid 1') => `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('Open CASCADE Model'),'2;1');
FILE_NAME('a','2026-01-01T00:00:00',('Author'),('x'),'p','o','Unknown');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));
ENDSEC;
DATA;
#1 = APPLICATION_PROTOCOL_DEFINITION('international standard',
  'automotive_design',2000,#2);
#2 = APPLICATION_CONTEXT(
  'core data; not #9 for ''design'' processes');
#3 = SHAPE_DEFINITION_REPRESENTATION(#4,#10);
#4 = PRODUCT_DEFINITION_SHAPE('','',#5);
#5 = PRODUCT_DEFINITION('design','',#6,#9);
#6 = PRODUCT_DEFINITION_FORMATION('','',#7);
#7 = PRODUCT('${name}','${name}','',(#8));
#8 = PRODUCT_CONTEXT('',#2,'mechanical');
#9 = PRODUCT_DEFINITION_CONTEXT('part definition',#2,'design');
#10 = ADVANCED_BREP_SHAPE_REPRESENTATION('',(#11),#12);
#11 = CARTESIAN_POINT('',(${x}.,0.,0.));
#12 = ( GEOMETRIC_REPRESENTATION_CONTEXT(3) REPRESENTATION_CONTEXT('','') );
ENDSEC;
END-ISO-10303-21;
`
/** Every entity by its number: { type, refs }, each number given once, each reference to one there is. */
function read(text) {
  const by = new Map()
  for (const m of text.matchAll(/^#(\d+)=\s*(.*);$/gm)) {
    assert.ok(!by.has(m[1]), `#${m[1]} given twice`)
    by.set(m[1], m[2])
  }
  for (const [id, body] of by) for (const r of body.replace(/'(?:[^']|'')*'/g, '').matchAll(/#(\d+)/g)) assert.ok(by.has(r[1]), `#${id} names #${r[1]}, not in the file`)
  return by
}

test('two parts’ STEPs are one assembly: every entity numbered anew, each part a named component where it lay', () => {
  const place = placeOf({ rotation: [0, 1, 0, -1, 0, 0, 0, 0, 1], translation: [10, 20, 30] })
  assert.deepEqual(place.origin.map((v) => v + 0), [20, -10, -30])
  const text = assemblyStep('Böx', [{ name: "O'Neil", text: kernelStep(1) }, { name: 'part #7; two', text: kernelStep(2), place }], { at: new Date(0) })
  const all = [...read(text.replace(/\n {2}/g, ' ')).values()]
  const of = (type) => all.filter((b) => b.startsWith(`${type}(`))
  assert.equal(of('APPLICATION_CONTEXT').length, 1, 'one for them all')
  assert.equal(of('PRODUCT').length, 3)
  assert.ok(of('PRODUCT').some((b) => b.startsWith("PRODUCT('O''Neil','O''Neil'")))
  assert.ok(of('PRODUCT').some((b) => b.startsWith("PRODUCT('part #7; two'")))
  assert.ok(of('PRODUCT').some((b) => b.startsWith("PRODUCT('B\\X2\\00F6\\X0\\x'")))
  assert.equal(of('NEXT_ASSEMBLY_USAGE_OCCURRENCE').length, 2)
  assert.equal(of('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION').length, 2)
  assert.ok(text.includes("CARTESIAN_POINT('',(20.,-10.,-30.))"))
  assert.match(text, /FILE_SCHEMA\(\('AUTOMOTIVE_DESIGN \{ 1 0 10303 214 1 1 1 1 \}'\)\);/)
  assert.throws(() => assemblyStep('x', [{ name: 'a', text: 'nothing' }]), /not a STEP file/)
})

test('a name is written so that no text ends early', () => {
  assert.equal(stepText("a'b\\c\nd"), "a''b\\\\c d")
  assert.equal(stepText('部😀'), '\\X2\\90E8\\X0\\\\X4\\0001F600\\X0\\')
})

test('one STEP is offered once two of the scan’s parts are finished, from any of them', () => {
  const jobs = new JobStore({ dir: fs.mkdtempSync(path.join(root, 'jobs-')), run: async () => {}, settings: null })
  jobs.start = () => {}
  const j = jobs.create({ name: 'Pair' })
  const made = jobs.splitInto(j.id, [1, 2, 3].map((n) => {
    const file = path.join(jobs.dirOf(j.id), `${n}.stl`)
    fs.writeFileSync(file, 'x')
    return { file, min: [0, 0, 0], max: [1, 1, 1] }
  }))
  const finish = (c, n) => {
    fs.writeFileSync(path.join(jobs.dirOf(c.id), 'out', 'p.step'), kernelStep(n))
    fs.writeFileSync(path.join(jobs.dirOf(c.id), 'result.json'), JSON.stringify({ exportFrame: 'scan' }))
    Object.assign(c, { status: 'target_reached', outputs: ['p.step'] })
  }
  finish(made[0], 1)
  assert.equal(assemblyOf(jobs, made[0]), null)
  finish(made[2], 3)
  for (const from of [j, made[0], made[1]]) {
    const a = assemblyOf(jobs, from)
    assert.equal(a.name, 'Pair')
    assert.deepEqual([a.parts, a.of], [2, 3])
    assert.match(a.text, /'Pair part 3'/)
  }
})

test('a CAD kernel opens that STEP as both parts, each where its own file has it, one from the run’s axes placed', async () => {
  const { OcctKernel } = await import('occt-wasm')
  const k = await OcctKernel.init()
  // The kernel's first file and its second are numbered alike: kept apart by the numbering anew.
  const one = k.exportStep(k.translate(k.makeBox(10, 20, 30), 100, 0, 5))
  const two = k.exportStep(k.makeCylinder(4, 12))
  // A run that turned the scan a quarter about X and moved it: p = R·q + t.
  const frame = { rotation: [1, 0, 0, 0, 0, -1, 0, 1, 0], translation: [-50, 0, 0] }
  const whole = k.importStep(assemblyStep('Pair', [{ name: 'Böx', text: one }, { name: 'pin', text: two, place: placeOf(frame) }]))
  const solids = k.getSubShapes(whole, 'solid').map((s) => ({ b: k.getBoundingBox(s, false), v: k.getVolume(s) }))
  assert.equal(solids.length, 2)
  const [box, pin] = solids.sort((a, b) => b.v - a.v)
  const near = (b, min, max) => assert.ok(['x', 'y', 'z'].every((c, i) => Math.abs(b[`${c}min`] - min[i]) < 0.01 && Math.abs(b[`${c}max`] - max[i]) < 0.01), JSON.stringify(b))
  near(box.b, [100, 0, 5], [110, 20, 35])
  // The pin stood on z = 0 to 12 in the run: q = Rᵀ·(p − t).
  near(pin.b, [46, 0, -4], [54, 12, 4])
  k.releaseAll()
})

// ---- Over the service.
test('GET and POST /api/jobs/<id>/parts: asked once, the parts named made and in line; the assembly once two are finished', async () => {
  const tmp = fs.mkdtempSync(path.join(root, 'svc-'))
  process.env.SCANLOCAL_DATA_DIR = tmp
  process.env.SCANLOCAL_PORT = '0'
  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false })
  try {
    svc.jobs.setQueue({ paused: true })
    const call = async (p, body) => {
      const r = await fetch(new URL(p, svc.url), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      return { status: r.status, body: /json/.test(r.headers.get('content-type')) ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers }
    }
    const j = svc.jobs.create({ name: 'Pair' })
    writeStl(path.join(svc.jobs.dirOf(j.id), 'input', 'pair.stl'), onTable())
    const at = `/api/jobs/${j.id}`
    let r = await call(`${at}/parts`)
    assert.deepEqual([r.status, r.body.ask, r.body.parts.map((p) => p.k), r.body.left.table], [200, true, [1, 2], true])
    r = await call(`${at}/parts/shape`)
    assert.equal(r.status, 200)
    assert.equal(r.body.length, (await call(`${at}/look`)).body.shown.count)
    assert.equal((await call(`${at}/parts`, { parts: [7] })).status, 400)
    assert.equal((await call(`${at}/assembly`)).status, 404)
    r = await call(`${at}/parts`, { parts: [2, 1, 1] })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual(r.body.jobs.map((c) => [c.name, c.status, c.group, c.scanFrame, c.units]), [['Pair part 1', 'queued', 'Pair', true, 'mm'], ['Pair part 2', 'queued', 'Pair', true, 'mm']])
    assert.equal((await call(`${at}/parts`)).body.ask, false)
    assert.equal((await call(`${at}/parts`, { parts: [1] })).status, 409)
    const { OcctKernel } = await import('occt-wasm')
    const k = await OcctKernel.init()
    for (const c of r.body.jobs) {
      const job = svc.jobs.get(c.id)
      svc.jobs.cancel(c.id)
      fs.writeFileSync(path.join(svc.jobs.dirOf(c.id), 'out', 'x.step'), k.exportStep(k.makeBox(1, 1, 1)))
      fs.writeFileSync(path.join(svc.jobs.dirOf(c.id), 'result.json'), JSON.stringify({ exportFrame: 'scan' }))
      Object.assign(job, { status: 'target_reached', outputs: ['x.step'] })
    }
    k.releaseAll()
    r = await call(`${at}/assembly`)
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-disposition'), /Pair_assembly\.step/)
    assert.match(r.body.toString('latin1'), /NEXT_ASSEMBLY_USAGE_OCCURRENCE\('2','Pair part 2'/)
  } finally {
    await svc.close()
  }
})
