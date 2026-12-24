// SPDX-License-Identifier: AGPL-3.0-only
// A scan added to a part already built (addscan.js, ROADMAP.md B8): what a request may hold, what is said where it is
// refused, the merge held where the scan was placed; and the part as it stood after a refusal, a cancel, a full disk,
// the app stopping, and a build that comes out worse.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JobStore } from '../src/jobs.js'
import { howMade } from '../src/versions.js'
import { ADDED, addRequest, addable, fitsWorse, mendedAt, mergeAt, poseInFile, rebuildInstruction, rebuildPlan, refusalWords } from '../src/addscan.js'
import { addedLines, heldWords, placeWords } from '../src/addedwords.js'
import { applyTo } from '../src/cloud/register.js'
import { apartness } from '../public/samepoints.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-addscan-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const GB = 1024 ** 3

test('a request: its file sent first, three pairs or more, known units', () => {
  const ok = { id: '0123abcd', file: 'under.stl' }
  assert.deepEqual(addRequest(ok), { id: '0123abcd', file: 'under.stl', units: null, pairs: null, across: null, shows: 'unseen', rebuild: true })
  assert.equal(addRequest({ ...ok, across: 6.02 }).across, 6.02)
  for (const across of [0, -1, '6', NaN, 1e6]) assert.throws(() => addRequest({ ...ok, across }), /calipers/)
  assert.equal(addRequest({ ...ok, file: '../../x/under.stl' }).file, 'under.stl')
  assert.throws(() => addRequest({ file: 'under.stl' }), /send it first/)
  assert.throws(() => addRequest({ ...ok, id: '../up' }), /send it first/)
  assert.throws(() => addRequest({ ...ok, units: 'furlong' }), /units/)
  assert.throws(() => addRequest({ ...ok, file: 'part.step' }), /drawing/)
  assert.throws(() => addRequest({ ...ok, pairs: [{ scan: [0, 0, 0], part: [0, 0, 0] }] }), /three or more/)
  assert.equal(addable('scan.ply').ok, true)
  assert.equal(addable('notes.pdf').ok, false)
})

test('a refusal says why and what to do', () => {
  const say = (p) => refusalWords({ overlap: 0.04, onPart: 0.9, inside: 0, loose: [], ...p })
  assert.match(say({ why: 'little' }), /only 4 % of it lies on surface the first one has.*marker dots/)
  assert.match(say({ why: 'loose', loose: [{ how: 'along', axis: 'Z' }] }), /slide along Z.*made up/)
  assert.match(say({ why: 'loose', loose: [{ how: 'round', axis: 'X' }] }), /turn about X/)
  assert.match(say({ why: 'loose', loose: [{ how: 'round', axis: 'X' }, { how: 'along', axis: 'Z' }] }), /what calipers read across the part along Z/)
  assert.ok(!say({ why: 'loose', loose: [{ how: 'along', axis: 'X' }, { how: 'along', axis: 'Z' }] }).includes('calipers'))
  assert.match(say({ why: 'across', least: 6.04 }), /one of the scans alone is 6 mm from its face/)
  assert.match(say({ why: 'ambiguous', ways: 2 }), /2 different ways/)
  assert.match(say({ why: 'conflict', inside: 0.2 }), /20 % of the one passes through/)
  assert.match(say({ why: 'points', rms: 3.14 }), /3\.1 mm/)
})

test('a place is kept in the first file’s own millimetres, for a run from the start', () => {
  const c = Math.cos(0.5)
  const s = Math.sin(0.5)
  const frame = { rotation: [c, -s, 0, s, c, 0, 0, 0, 1], translation: [5, -3, 12] }
  const T = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 7, 8, 9, 1]
  const scale = 1.01
  const P = poseInFile(T, frame, scale)
  const y = [10, 20, 30]
  const run = applyTo(T, ...y.map((v) => v * scale))
  const inFile = applyTo(P, ...y)
  const back = [0, 1, 2].map((a) => frame.rotation[3 * a] * inFile[0] * scale + frame.rotation[3 * a + 1] * inFile[1] * scale + frame.rotation[3 * a + 2] * inFile[2] * scale + frame.translation[a])
  for (let a = 0; a < 3; a++) assert.ok(Math.abs(back[a] - run[a]) < 1e-9)
})

test('merged only where the engine leaves it; the scan opened beside the part let go else', async () => {
  const holds = [[0, 0, 0], [80, 0, 0], [0, 50, 0]]
  const engine = (translation) => {
    const calls = []
    const call = async (tool) => {
      calls.push(tool)
      if (tool === 'mesh_merge_place') return { json: { placement: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation } } }
      if (tool === 'mesh_merge') return { json: { report: { added: 40, doubled: 3 } } }
      return { json: {} }
    }
    return { calls, call, tryCall: call }
  }
  const good = engine([0, 0.001, 0])
  const r = await mergeAt({ file: 'x.stl', holds, ...good })
  assert.equal(r.added, 40)
  assert.deepEqual(good.calls, ['mesh_merge_open', 'mesh_merge_place', 'mesh_merge', 'mesh_use_edited'])
  const bad = engine([0, 0, 0.3])
  await assert.rejects(mergeAt({ file: 'x.stl', holds, ...bad }), /0\.300 mm off/)
  assert.deepEqual(bad.calls, ['mesh_merge_open', 'mesh_merge_place', 'mesh_merge_clear'])
})

const place = { at: [0, 0, 0.1], box: { min: [-40, -25, 0], max: [40, 25, 0.2] }, area: 3700, mean: 0.5, worst: 0.62, beyond: false }

/** The scan's readings against the part, as the engine writes them: rows of x, y, z, how far off. */
function readings(dir, rows) {
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${rows.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`
  const body = Buffer.alloc(17 * rows.length)
  rows.forEach((r, i) => {
    for (let k = 0; k < 4; k++) body.writeFloatLE(r[k], 17 * i + 4 * k)
    body.writeUInt8(1, 17 * i + 16)
  })
  fs.writeFileSync(path.join(dir, 'deviation-scan.ply'), Buffer.concat([Buffer.from(head), body]))
}
const PLAIN = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0] }
/** Twenty readings at the place, on of them on the part, and the rest of the scan well on it. */
const rows = (on, to = (p) => p) => [
  ...Array.from({ length: 20 }, (_, i) => [...to([i, 0, 0.1]), i < on ? 0.02 : 0.5]),
  ...Array.from({ length: 200 }, (_, i) => [...to([i / 5, 0, 6]), 0.01]),
]

test('built again, the place is judged and not the whole part’s fit, whichever way the part now lies', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'mended-'))
  const was = path.join(dir, 'was')
  fs.mkdirSync(was)
  const write = (d, r) => fs.writeFileSync(path.join(d, 'result.json'), JSON.stringify(r))
  write(was, { frame: PLAIN, tolerance: { T: 0.1 }, addedScans: [{ places: [place] }] })
  readings(was, rows(1))
  // Turned a quarter about Z and moved, as a later run may leave it.
  const turned = { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [5, 0, 30] }
  const to = ([x, y, z]) => [-y + 5, x, z + 30]
  write(dir, { frame: turned })
  readings(dir, rows(20, to))
  assert.deepEqual(mendedAt(dir, was), { mended: true, was: 0.05, now: 1 })
  readings(dir, rows(4, to))
  assert.equal(mendedAt(dir, was).mended, false)
  fs.rmSync(path.join(dir, 'deviation-scan.ply'))
  assert.deepEqual(mendedAt(dir, was), { mended: false, was: 0.05, now: null }, 'not known to be mended: not kept')
})

test('how it is built again: by the model, by the built-in route, or not', () => {
  const result = (more = {}) => ({ route: 'profile', addedScans: [{ file: 'u.stl', places: [place] }], ...more })
  assert.deepEqual(rebuildPlan({ result: { addedScans: [{ places: [] }] }, llm: true }), { how: null, why: 'fits' })
  assert.equal(rebuildPlan({ result: result(), request: { rebuild: false }, llm: true }).why, 'off')
  assert.equal(rebuildPlan({ result: result(), llm: true }).how, 'model')
  assert.equal(rebuildPlan({ result: result(), llm: false }).how, 'builtin')
  assert.equal(rebuildPlan({ result: result({ edits: [{}] }), llm: false }).why, 'hand', 'a run from the start would lose what was changed by hand')
  assert.equal(rebuildPlan({ result: result({ route: 'agent' }), llm: false }).why, 'nomodel')
  const picked = result()
  picked.addedScans.at(-1).byHand = [{ how: 'along', axis: 'Z' }]
  assert.deepEqual(rebuildPlan({ result: picked, llm: true }), { how: null, why: 'picked' }, 'no model paid for what the picking made of it')
  const said = rebuildInstruction(result().addedScans[0])
  assert.match(said, /one place/)
  assert.match(said, /0\.5 mm outside the part/)
  assert.match(said, /leave every other feature/)
  assert.match(placeWords({ ...place, mean: null, beyond: true }), /far from any face/)
  assert.equal(fitsWorse({ withinT: 98, T: 0.1 }, { withinT: 98.3, T: 0.1 }), false)
  assert.equal(fitsWorse({ withinT: 90, T: 0.1 }, { withinT: 98.3, T: 0.1 }), true)
  assert.equal(fitsWorse({ withinT: 99, T: 0.3 }, { withinT: 98.3, T: 0.1 }), true)
  assert.equal(fitsWorse({ withinT: null, T: 0.1 }, { withinT: 98.3, T: 0.1 }), true)
})

test('what an added scan told, for the command line and MCP', () => {
  assert.deepEqual(addedLines({}), [])
  const a = { file: 'u.stl', source: 'markers', dots: 5, overlap: 0.42, rms: 0.02, freshArea: 3900, taken: null, before: { inferredPct: 38 }, places: [] }
  assert.deepEqual(addedLines({ addedScans: [a], provenance: { inferredPct: 2 } }), ['Added u.stl, placed by 5 marker dots both scans have: 42 % of it on the first scan, 0.02 mm RMS; 3900 mm² the first did not see.', 'Of the part 2 % is without a scan now, 38 % before.', 'The part fits it.'])
  assert.match(addedLines({ addedScans: [{ ...a, places: [place], rebuilt: true }] }).join('\n'), /at 1 place, and the part was built again:\n {2}round/)
})

test('what no scan holds of an added scan’s place is said: a size typed, points picked', () => {
  assert.deepEqual(heldWords({}), [])
  assert.match(heldWords({ across: { mm: 6.02, axis: 'Z' } })[0], /along Z is the 6\.02 mm read with calipers, not one the scans measured/)
  assert.match(heldWords({ byHand: [{ how: 'round', axis: 'X' }, { how: 'along', axis: 'Z' }] })[0], /from turning about X and along Z/)
})

test('a version says that a scan was added since the last change', () => {
  assert.deepEqual(howMade({ edits: [{ at: '2026-01-01', changes: ['x'] }], addedScans: [{ at: '2026-01-02', file: 'u.stl' }] }), { kind: 'scan', changes: [], file: 'u.stl' })
  assert.equal(howMade({ edits: [{ at: '2026-01-03', changes: ['x'] }], addedScans: [{ at: '2026-01-02', file: 'u.stl' }] }).kind, 'changed')
  assert.equal(howMade({ addedScans: [{ at: '2026-01-02', file: 'u.stl', rebuilt: true }] }).kind, 'built')
})

/** A store whose runs and changes write a STEP and a result; hooks tell what each does. */
function part(hooks = {}, { settings = {}, free = () => 100 * GB } = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'store-'))
  let k = 0
  const asked = []
  const write = (spec, more = {}) => {
    k++
    const out = path.join(spec.dir, 'out')
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(path.join(out, 'p.step'), `part ${k}`)
    const r = { route: 'profile', finished: new Date(Date.UTC(2026, 11, 23, 10, 0, k)).toISOString(), status: 'done', warnings: [], review: { withinT: 98 }, tolerance: { T: 0.1 }, ...more }
    fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify({ frame: PLAIN, ...r }))
    readings(spec.dir, rows(asked.length > 2 ? (hooks.mends ?? 0) : 0))
    return r
  }
  const runners = {
    run: async (spec, ctx) => (asked.push('run'), hooks.run ? hooks.run(spec, ctx, write, asked) : write(spec, { addedScans: spec.added.length ? spec.added.map((a) => ({ ...a, rebuilt: true })) : undefined })),
    edit: async (spec, request, ctx) => {
      asked.push(request.addScan ? 'add' : request.instruction ? 'words' : 'edit')
      if (request.instruction) return write(spec, { edits: [{ instruction: request.instruction, changes: ['x'] }], addedScans: spec.added?.map((a) => ({ ...a, rebuilt: true })), status: 'changed' })
      return hooks.add ? hooks.add(spec, request, ctx, write) : write(spec, { addedScans: [{ id: request.addScan.id, file: request.addScan.file, at: 'now', places: hooks.places ?? [] }] })
    },
  }
  const opt = { dir, engine: null, settings: { get: () => settings, keyFor: () => 'k', baseUrlFor: () => null }, free, runners }
  const store = new JobStore(opt)
  const job = store.create({ name: 'p.stl' })
  fs.writeFileSync(store.inputPath(job.id, 'p.stl'), 'first scan')
  const idle = async () => {
    for (let i = 0; i < 300 && (store.running || store.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
  }
  const send = (name = 'under.stl', id = 'aaaa0001') => {
    const d = path.join(store.dirOf(job.id), ADDED, id)
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, name), 'second scan')
    return { id, file: name }
  }
  return { store, id: job.id, idle, send, asked, opt, step: () => fs.readFileSync(path.join(store.dirOf(job.id), 'out', 'p.step'), 'utf8'), at: () => store.get(job.id), kept: (id = 'aaaa0001') => fs.existsSync(path.join(store.dirOf(job.id), ADDED, id)) }
}

test('added: the part before is a version, the first scan untouched, and a run from the start is given it', async () => {
  const p = part()
  p.store.start(p.id)
  await p.idle()
  p.send('sent.stl', 'bbbb0002')
  p.store.addScan(p.id, p.send())
  await p.idle()
  assert.equal(p.at().status, 'done')
  assert.deepEqual([p.kept(), p.kept('bbbb0002')], [true, false], 'a file sent and never added goes')
  assert.deepEqual(p.store.versions(p.id).versions.map((v) => [v.n, v.how.kind]), [[1, 'built']])
  assert.equal(p.store.versions(p.id).now.how.kind, 'scan')
  assert.deepEqual(fs.readdirSync(path.join(p.store.dirOf(p.id), 'input')), ['p.stl'])
  assert.deepEqual(p.at().added.map((a) => a.file), ['under.stl'])
  assert.equal(p.at().result.added.file, 'under.stl')
  assert.deepEqual(p.asked, ['run', 'add'], 'it fits: nothing built again')
  p.store.start(p.id)
  await p.idle()
  assert.deepEqual(p.at().added.map((a) => a.file), ['under.stl'])
  // Back to the part before: the scan is not one of its own any more.
  p.store.toVersion(p.id, 1)
  assert.equal(p.at().added.length, 0)
})

test('refused, the part is as it was, files and all; the file of the scan goes', async () => {
  const p = part({
    add: async (spec) => {
      fs.writeFileSync(path.join(spec.dir, 'out', 'p.step'), 'half written')
      throw Object.assign(new Error('it could not be placed on the first scan.'), { code: 'not-placed' })
    },
  })
  p.store.start(p.id)
  await p.idle()
  p.store.addScan(p.id, p.send())
  await p.idle()
  assert.equal(p.step(), 'part 1')
  assert.equal(p.at().status, 'done')
  assert.match(p.at().error, /^The scan was not added: it could not be placed/)
  assert.equal(p.kept(), false)
  assert.equal(p.at().added, undefined)
})

test('one that could not be placed is kept, to be placed by hand; left out, or another refused, its file goes', async () => {
  const p = part({
    add: async (spec, request, ctx, write) => {
      if (request.addScan.across) return write(spec, { addedScans: [{ id: request.addScan.id, file: request.addScan.file, at: 'now', places: [], across: { mm: request.addScan.across, axis: 'Z' } }] })
      throw Object.assign(new Error('it could not be placed surely'), { code: 'not-placed', place: { placed: false, why: 'loose', loose: [{ how: 'round', axis: 'X' }, { how: 'along', axis: 'Z' }] } })
    },
  })
  p.store.start(p.id)
  await p.idle()
  p.store.addScan(p.id, p.send())
  await p.idle()
  assert.deepEqual(p.store.summary(p.at()).refusedScan, { id: 'aaaa0001', file: 'under.stl', units: null, shows: 'unseen', rebuild: true, why: 'loose', words: 'it could not be placed surely', along: 'Z' })
  assert.equal(p.kept(), true)
  // Another one refused takes its place.
  p.store.addScan(p.id, p.send('other.stl', 'aaaa0002'))
  await p.idle()
  assert.deepEqual([p.kept(), p.kept('aaaa0002')], [false, true])
  assert.throws(() => p.store.leaveScan(p.id, 'aaaa0001'), /not waiting/)
  // Sent again with the calipers' figure, it is added, and nothing waits any more.
  p.store.addScan(p.id, { id: 'aaaa0002', file: 'other.stl', across: 6 })
  await p.idle()
  assert.equal(p.at().refusedScan, undefined)
  assert.equal(p.at().added.length, 1)
  assert.equal(p.kept('aaaa0002'), true)
  p.store.addScan(p.id, p.send('third.stl', 'aaaa0003'))
  await p.idle()
  p.store.leaveScan(p.id, 'aaaa0003')
  assert.deepEqual([p.kept('aaaa0003'), p.at().refusedScan, p.kept('aaaa0002')], [false, undefined, true])
})

test('the same distances on both scans: how far they differ', () => {
  const a = [[0, 0, 0], [10, 0, 0], [0, 20, 0]]
  assert.equal(apartness(a, a.map(([x, y, z]) => [z + 5, x, y])), 0)
  assert.ok(Math.abs(apartness(a, [[0, 0, 0], [10.5, 0, 0], [0, 20, 0]]) - 0.5) < 1e-9)
  assert.equal(apartness([[1, 2, 3]], [[0, 0, 0]]), 0)
})

test('cancelled part way, and a full disk: the part is as it was', async () => {
  let begun
  const started = new Promise((r) => (begun = r))
  const p = part({
    add: (spec, _r, ctx) =>
      new Promise((_, no) => {
        fs.writeFileSync(path.join(spec.dir, 'out', 'p.step'), 'half written')
        ctx.signal.addEventListener('abort', () => no(Object.assign(new Error('Cancelled'), { code: 'cancelled' })))
        begun()
      }),
  })
  p.store.start(p.id)
  await p.idle()
  p.store.addScan(p.id, p.send())
  await started
  p.store.cancel(p.id)
  await p.idle()
  assert.equal(p.step(), 'part 1')
  assert.deepEqual([p.at().status, p.at().error], ['done', null])
  assert.equal(p.kept(), false)

  let room = 100 * GB
  const full = part({}, { free: () => room })
  full.store.start(full.id)
  await full.idle()
  room = 0
  assert.throws(() => full.store.addScan(full.id, full.send()), /disk|room|space/i)
  assert.equal(full.step(), 'part 1')
  assert.equal(full.at().status, 'done')
  assert.deepEqual(full.asked, ['run'], 'nothing begun without a version to go back to')
})

test('the app stopping while it is added: the part as it was, the scan offered again', async () => {
  const p = part({ add: () => new Promise(() => {}) })
  p.store.start(p.id)
  await p.idle()
  p.store.addScan(p.id, p.send())
  for (let i = 0; i < 50 && p.at().status !== 'running'; i++) await new Promise((r) => setTimeout(r, 5))
  fs.writeFileSync(path.join(p.store.dirOf(p.id), 'out', 'p.step'), 'half written')
  // Another start of the app reads the folder as the stop left it.
  const next = new JobStore({ ...p.opt, runners: {} })
  const j = next.get(p.id)
  assert.equal(p.step(), 'part 1')
  assert.equal(j.status, 'done')
  assert.match(j.error, /before the scan was added/)
  assert.equal(j.interrupted.request.addScan.file, 'under.stl')
  assert.equal(p.kept(), true)
})

test('where it shows otherwise the built-in route builds it again, and a part no better is not kept', async () => {
  const p = part({ places: [place], mends: 20 })
  p.store.start(p.id)
  await p.idle()
  p.store.addScan(p.id, p.send())
  await p.idle()
  assert.deepEqual(p.asked, ['run', 'add', 'run'])
  assert.equal(p.step(), 'part 3')
  assert.equal(p.at().rebuild, undefined)
  assert.equal(p.at().result.added.rebuilt, true)
  assert.deepEqual(p.store.versions(p.id).versions.map((v) => v.how.kind), ['scan', 'built'])

  const still = part({ places: [place], run: (spec, _c, write, asked) => write(spec, asked.length > 1 ? { review: { withinT: 99 } } : {}) })
  still.store.start(still.id)
  await still.idle()
  still.store.addScan(still.id, still.send())
  await still.idle()
  assert.equal(still.step(), 'part 2', 'it fits a little better as a whole, the place as it was')
  assert.match(still.at().error, /not mended/)

  const worse = part({ places: [place], mends: 20, run: (spec, _c, write, asked) => write(spec, asked.length > 1 ? { review: { withinT: 70 } } : {}) })
  worse.store.start(worse.id)
  await worse.idle()
  worse.store.addScan(worse.id, worse.send())
  await worse.idle()
  assert.equal(worse.step(), 'part 2', 'the part with the scan added, not the one built again')
  assert.match(worse.at().error, /fits worse/)
  assert.equal(worse.at().status, 'done')

  const fails = part({ places: [place], run: (spec, _c, write, asked) => {
    if (asked.length === 1) return write(spec)
    fs.rmSync(path.join(spec.dir, 'out'), { recursive: true, force: true })
    throw new Error('no profile found')
  } })
  fails.store.start(fails.id)
  await fails.idle()
  fails.store.addScan(fails.id, fails.send())
  await fails.idle()
  assert.equal(fails.step(), 'part 2')
  assert.match(fails.at().error, /could not be built again.*no profile found/)
  assert.equal(fails.at().status, 'done')
  assert.deepEqual(fails.at().added.map((a) => a.file), ['under.stl'])
})

test('the app stopping while it is built again: the part with the scan added', async () => {
  const p = part({ places: [place], run: (spec, _c, write, asked) => (asked.length === 1 ? write(spec) : new Promise(() => {})) })
  p.store.start(p.id)
  await p.idle()
  p.store.addScan(p.id, p.send())
  for (let i = 0; i < 200 && !(p.asked.length === 3); i++) await new Promise((r) => setTimeout(r, 5))
  fs.rmSync(path.join(p.store.dirOf(p.id), 'out'), { recursive: true, force: true })
  const j = new JobStore({ ...p.opt, runners: {} }).get(p.id)
  assert.equal(p.step(), 'part 2')
  assert.equal(j.status, 'done')
  assert.match(j.error, /that scan in it/)
  assert.equal(j.rebuild, undefined)
})

test('with an AI model set up the model is asked, in the places’ words; never for a part the built-in route was asked for', async () => {
  const settings = { pipeline: { useLlm: true }, llm: { provider: 'openrouter', model: 'a/b' } }
  const p = part({ places: [place] }, { settings })
  p.store.start(p.id, { asked: true })
  await p.idle()
  p.store.addScan(p.id, p.send())
  await p.idle()
  assert.deepEqual(p.asked, ['run', 'add', 'words'])
  const kept = () => JSON.parse(fs.readFileSync(path.join(p.store.dirOf(p.id), 'result.json'), 'utf8'))
  assert.match(kept().edits[0].instruction, /outside the part/)
  // The model's change stands, but the place it left as it was is not said to be built again.
  assert.deepEqual([p.at().status, p.at().result.added.rebuilt, kept().addedScans[0].rebuilt], ['changed', false, false])

  const well = part({ places: [place], mends: 20 }, { settings })
  well.store.start(well.id, { asked: true })
  await well.idle()
  well.store.addScan(well.id, well.send())
  await well.idle()
  assert.equal(well.at().result.added.rebuilt, true)

  const free = part({ places: [place] }, { settings })
  free.at().llm = { provider: 'none' }
  free.store.start(free.id, { asked: true })
  await free.idle()
  free.store.addScan(free.id, free.send())
  await free.idle()
  assert.deepEqual(free.asked, ['run', 'add', 'run'])

  const off = part({ places: [place] }, { settings })
  off.store.start(off.id, { asked: true })
  await off.idle()
  off.store.addScan(off.id, { ...off.send(), rebuild: false })
  await off.idle()
  assert.deepEqual(off.asked, ['run', 'add'])
})
