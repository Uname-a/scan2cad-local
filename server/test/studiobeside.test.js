// SPDX-License-Identifier: AGPL-3.0-only
// The reference beside a part in Studio, held by the engine (PARITY.md X9, src/studiobeside.js, src/studiolay.js): opened,
// the scan laid on it or it on the scan, compared, moved home, taken away, each one step undone; aligned again with it
// there; kept with the part and opened again, and one of a part saved before the engine held it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after as then, back, placed } from '../public/studio/rigid.js'
import { pairsPose } from '../src/cloud/register.js'
import { readFaces } from '../src/measured.js'
import { Studio } from '../src/studio.js'
import { layOnReference, lieOnReference, readReference } from '../src/studioref.js'
import { stlCorners } from '../src/verify.js'
import { zipFiles as zip } from '../src/zip.js'
import { removeMade, tempDir } from './revoproject.js'

after(removeMade)

/** A bracket no way round is like another: boxes [from, to]. */
const BOXES = [[[0, 0, 0], [60, 8, 20]], [[22, 8, 0], [34, 14, 16]], [[0, 8, 0], [10, 40, 20]]]
const trianglesOf = (move, scale = 1) =>
  BOXES.flatMap(([lo, hi]) =>
    [0, 1, 2].flatMap((a) => [0, 1].flatMap((side) => {
      const at = (u, v) => { const p = [0, 0, 0]; p[a] = (side ? hi : lo)[a]; p[(a + 1) % 3] = (u ? hi : lo)[(a + 1) % 3]; p[(a + 2) % 3] = (v ? hi : lo)[(a + 2) % 3]; return placed(move, p.map((x) => x * scale)) }
      const q = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
      return side ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[2], q[1]], [q[0], q[3], q[2]]]
    })),
  )
function writeStl(file, triangles) {
  const b = Buffer.alloc(84 + 50 * triangles.length)
  b.writeUInt32LE(triangles.length, 80)
  triangles.forEach((t, i) => t.flat().forEach((v, k) => b.writeFloatLE(v, 96 + 50 * i + 4 * k)))
  fs.writeFileSync(file, b)
  return file
}
const turn = (deg, t) => { const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]; return { r: [c, -s, 0, s, c, 0, 0, 0, 1], t } }
const I = turn(0, [0, 0, 0])
const json = (m) => ({ rotation: (m ?? I).r, translation: (m ?? I).t })
const near = (m, w, eps = 1e-6) => assert.ok([[0, 0, 0], [60, 0, 0], [0, 40, 20]].every((p) => Math.hypot(...placed(m, p).map((v, i) => v - placed(w, p)[i])) < eps), JSON.stringify([m, w]))
const code = (c) => (e) => e.code === c
/** Where the scan's file has the bracket. */
const LIES = turn(40, [120, -35, 18])

/** An engine that holds a scan somewhere, a reference beside it and a history, as Banana Scan's own answers have them. */
function engineWith({ bounds }) {
  const e = { scan: null, beside: null, painted: null, workspace: 'reverse', features: [], past: [], future: [], refuse: null, stopAt: null, tolerance: 0.1, calls: [], auto: null }
  const snap = () => ({ scan: e.scan, beside: e.beside, features: e.features })
  const step = (fn) => { const was = snap(); fn(); e.past.push({ was, now: snap(), at: e.workspace }); e.future = [] }
  const moveBy = (m, { carry, onto }) => step(() => { e.scan = then(m, e.scan); if (e.beside && carry && !onto) e.beside = { ...e.beside, pose: then(m, e.beside.pose) } })
  const undo = () => { const s = e.past.pop(); Object.assign(e, s.was, { workspace: s.at }); e.future.push(s) }
  const box = () => { const P = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => placed(e.scan, [bounds[x][0], bounds[y][1], bounds[z][2]])))); return { min: [0, 1, 2].map((a) => Math.min(...P.map((p) => p[a]))), max: [0, 1, 2].map((a) => Math.max(...P.map((p) => p[a]))) } }
  const told = () => e.beside && { fileName: e.beside.name, triangles: e.beside.soup.length / 9, shown: e.beside.shown, pose: json(e.beside.pose), fit: null }
  const refused = (message) => Object.assign(new Error(message), { code: 'invalid_state' })
  const TOOLS = {
    session_state: () => ({ workspace: e.workspace, history: { undo: e.past.length ? 'a step' : null, redo: e.future.length ? 'a step' : null }, scan: { fileName: 'scan.stl', triangles: 0, vertices: 0, bounds: box(), appliedAlignment: e.scan && json(e.scan) }, deviation: { ...(e.beside ? { beside: told() } : {}), settings: { tolerance: e.tolerance } }, plugins: { reverse: { bodies: [] } } }),
    history_checkpoint: () => ({ checkpoint: `c${e.past.length}`, steps: e.past.length }),
    history_restore: ({ checkpoint }) => { const undone = []; while (e.past.length > Number(checkpoint.slice(1))) (undone.push('a step'), undo()); return { undone } },
    history_undo: () => { if (!e.past.length) throw refused('There is nothing to undo.'); undo(); return {} },
    history_redo: () => { const s = e.future.pop(); if (!s) throw refused('There is nothing to redo.'); Object.assign(e, s.now, { workspace: s.at }); e.past.push(s); return {} },
    deviation_open_reference: ({ path: file, beside, units }) => { assert.equal(beside, true); const soup = /\.stl$/.test(file) ? stlCorners(fs.readFileSync(file)) : new Float32Array(9); step(() => (e.beside = { name: path.basename(file), soup, units, pose: null, shown: true })); return { beside: told() } },
    deviation_settings: ({ tolerance }) => { step(() => (e.tolerance = tolerance)); return {} },
    deviation_remove_beside: () => { step(() => (e.beside = null)); return {} },
    view_set: ({ show }) => { e.beside = { ...e.beside, shown: show.beside }; return {} },
    deviation_align: ({ mode, pairs, carry }) => {
      if (mode === 'auto' && !e.auto) throw refused('No fit was found.')
      const own = mode === 'auto' ? then(e.auto, back(e.scan)) : (() => { const T = pairsPose(pairs.map((p) => p.scan), pairs.map((p) => p.reference)).pose; return { r: [T[0], T[4], T[8], T[1], T[5], T[9], T[2], T[6], T[10]], t: [T[12], T[13], T[14]] } })()
      // Closely: the bracket itself, where it is meant to be.
      const m = then(then(e.beside.pose, mode === 'auto' ? I : I), own)
      moveBy(m, { carry, onto: true })
      return { applied: json(m), beside: told() }
    },
    align_datum: ({ origin, secondary, primary, carry }) => {
      const [o, n] = [origin.point, primary.plane.normal.map((v) => -v)]
      const x = secondary.points[1].map((v, i) => v - secondary.points[0][i])
      const l = Math.hypot(...x)
      const X = x.map((v) => v / l)
      const Y = [n[1] * X[2] - n[2] * X[1], n[2] * X[0] - n[0] * X[2], n[0] * X[1] - n[1] * X[0]]
      const m = back({ r: [0, 1, 2].flatMap((i) => [X[i], Y[i], n[i]]), t: o })
      moveBy(m, { carry })
      return {}
    },
    deviation_measure: ({ show, of }) => { if (of === 'part') throw refused('There is no part to measure.'); e.painted = show ? of : null; e.workspace = 'deviation'; return { stats: { measured: 90, total: 100, withinTolerance: 80, tolerance: e.tolerance, rms: 0.02, mean: 0, min: -0.3, max: 0.4 }, range: { low: -0.2, high: 0.2 } } },
    workspace_set: ({ workspace }) => { e.workspace = workspace; return {} },
    view_render: () => ({}),
    reverse_feature_list: () => ({ features: e.features, build: 'built' }),
    reverse_feature_add: () => { step(() => (e.features = [...e.features, { id: 1, name: 'Plate', kind: 'extrude', status: 'ok' }])); return {} },
    project_load: () => { Object.assign(e, { past: [], future: [] }, e.kept ?? {}); return {} },
    project_save: ({ path: file }) => { e.kept = snap(); fs.writeFileSync(file, 'saved'); return {} },
  }
  return {
    e,
    engine: {
      tools: new Map(['reverse_feature_add', 'align_datum', 'history_undo', 'history_restore'].map((name) => [name, { name, annotations: { readOnlyHint: false }, inputSchema: { type: 'object', properties: {} } }])),
      ensurePage: async () => {},
      call: async (name, args = {}, { signal } = {}) => {
        if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
        e.calls.push(name)
        // Refused or not, it has turned to its deviation for it.
        if (e.refuse === name) { if (name.startsWith('deviation_')) e.workspace = 'deviation'; throw refused('The engine will not.') }
        if (/^deviation_(open|align)/.test(name)) e.workspace = 'deviation'
        const made = TOOLS[name]?.(args) ?? {}
        if (e.stopAt === name) { e.stopAt = null; e.stop(); throw Object.assign(new Error('Cancelled'), { code: 'cancelled' }) }
        return { json: made, text: '{}', images: name === 'view_render' ? [{ mime: 'image/png', data: 'AA' }] : [] }
      },
    },
  }
}

function rig({ scale = 1, T = 0.1 } = {}) {
  const root = tempDir('s2c-beside-')
  const dir = path.join(root, 'j1')
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'out', 'Part.bananascan'), 'x')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ tolerance: { T } }))
  const scan = writeStl(path.join(root, 'scan.stl'), trianglesOf(LIES, scale))
  const P = stlCorners(fs.readFileSync(scan))
  const bounds = [0, 1].map((side) => [0, 1, 2].map((a) => { let v = side ? -Infinity : Infinity; for (let i = a; i < P.length; i += 3) v = side ? Math.max(v, P[i]) : Math.min(v, P[i]); return v }))
  const { e, engine } = engineWith({ bounds })
  const list = { j1: { id: 'j1', name: 'Part', status: 'done', finished: 'f1' } }
  const jobs = { get: (id) => list[id] ?? null, dirOf: (id) => path.join(root, id), engineFree: () => {}, edit: (id) => ((list[id].status = 'queued'), list[id]) }
  const logs = []
  // Which way round is looked for in studioref.test.js, which takes its time: here it is known, and half a millimetre off.
  const roughly = ({ file }) => (Math.abs(readFaces(file).soup.reduce((m, v) => Math.max(m, v), 0) / 60 / scale - 1) > 0.01 ? null : { ambiguous: false, move: then({ r: I.r, t: [0.5, 0, 0] }, back({ ...LIES })) })
  // The scan of points alone stands in for the engine's triangles: its places come off the file made here.
  const from = (o) => ({ ...o, scan: { stl: scan, move: o.scan.move } })
  const steps = { waitForBodies: async () => ({ solids: 1 }), measure: async () => ({}), readFaces: async () => null, readReference, layOnReference: async (o) => (o.how === 'rough' ? roughly(o) : layOnReference(from(o))), lieOnReference: async (o) => lieOnReference(from(o)) }
  const studio = new Studio({ engine, jobs, steps, log: (l) => logs.push(l) })
  e.stop = () => studio.stop('j1')
  const send = (name, move = null, k = 1, units) => {
    const file = studio.uploadTo('j1', `reference-${name}`)
    writeStl(file, trianglesOf(move, k))
    return studio.setReference('j1', file, name, units)
  }
  return { studio, e, dir, list, logs, send }
}
const files = (dir) => fs.readdirSync(dir).filter((f) => /^studio-reference/.test(f)).sort()

test('a scan as the reference: opened, the scan laid on it by nothing said, each one step undone and done again', async () => {
  const { studio, e, dir, send } = rig()
  await studio.open('j1')
  await assert.rejects(studio.changeReference('j1', { lay: { how: 'best' } }), code('bad'))
  const { state } = await send('other.stl')
  assert.deepEqual([state.reference.name, state.reference.seq, state.reference.pose, state.reference.laid, state.reference.units, state.steps, state.did.at(-1)], ['other.stl', 1, null, false, 'mm', 1, 'Reference: other.stl'])
  assert.deepEqual([e.beside.shown, e.workspace], [false, 'reverse'], 'the engine’s own pictures are of the part alone')
  assert.equal(readFaces(studio.referenceFile('j1', 1)).indices.length, 3 * 36)
  const got = await studio.changeReference('j1', { lay: { how: 'best' } })
  // Fitted closely by the engine, which this one does only as near as it is given: within the rough fit.
  near(got.state.scan.pose, back(LIES), 0.6)
  assert.deepEqual([got.laid.moved, got.laid.unsure, got.state.reference.laid, got.state.reference.pose, got.state.steps], ['scan', false, true, null, 2])
  let now = (await studio.undo('j1')).state
  assert.deepEqual([now.scan.pose, now.reference.laid, e.workspace], [null, false, 'reverse'])
  now = (await studio.redo('j1')).state
  assert.deepEqual([now.reference.laid, e.workspace], [true, 'reverse'])
  await studio.undo('j1')
  now = (await studio.undo('j1')).state
  assert.deepEqual([now.reference, now.steps], [null, 0])
  assert.equal(files(dir).length, 2, 'its faces are there to be brought back')
  assert.equal((await studio.redo('j1')).state.reference.name, 'other.stl')
  assert.equal((await studio.changeReference('j1', { remove: true })).state.reference, null)
  assert.equal((await studio.undo('j1')).state.reference.name, 'other.stl')
  await studio.discard('j1')
})

const PAIRS = [[60, 0, 0], [0, 40, 20], [34, 14, 16]]
const pairsAt = (scan, reference = null) => PAIRS.map((p) => ({ scan: placed(scan, placed(LIES, p)), reference: placed(reference, p) }))

test('laid by pairs with a part modelled: the reference moves to the scan, or the part goes along; aligned again they all do', async () => {
  const { studio, e, send } = rig()
  await studio.open('j1')
  await studio.call('j1', 'reverse_feature_add', { feature: { name: 'Plate' } })
  await send('other.stl')
  // To the scan: a copy of it, one step more, the scan where it was.
  let r = await studio.changeReference('j1', { lay: { how: 'points', pairs: pairsAt(null), moves: 'reference' } })
  near(r.state.reference.pose, LIES)
  assert.deepEqual([r.state.scan.pose, r.state.reference.laid, r.state.reference.seq, r.state.steps, e.beside.pose], [null, true, 1, 3, null])
  assert.deepEqual([r.laid.near, r.laid.within, r.laid.pairs], [100, 100, [0, 0, 0]])
  const at = placed(LIES, [60, 0, 0])
  assert.ok(Array.from({ length: e.beside.soup.length / 3 }, (_, i) => [...e.beside.soup.subarray(3 * i, 3 * i + 3)]).some((p) => Math.hypot(...p.map((v, i) => v - at[i])) < 1e-4), 'the copy lies there itself')
  // Aligned again with the part: all go.
  const move = turn(90, [5, 0, 0])
  const datum = { origin: { point: placed(back(move), [0, 0, 0]) }, secondary: { points: [placed(back(move), [0, 0, 0]), placed(back(move), [50, 0, 0])] }, primary: { plane: { normal: [0, 0, -1] } }, carry: true }
  r = await studio.call('j1', 'align_datum', datum)
  near(r.state.reference.pose, then(move, LIES))
  assert.equal(r.state.reference.laid, true, 'the scan lies on it as before')
  // The engine tells its poses rounded: carried about, they still lie together.
  e.scan = { r: e.scan.r.map((v) => +v.toFixed(6)), t: e.scan.t.map((v) => +(v + 2e-4).toFixed(4)) }
  assert.equal((await studio.call('j1', 'reverse_feature_add', { feature: { name: 'Rib' } })).state.reference.laid, true)
  await studio.undo('j1')
  r = { state: (await studio.undo('j1')).state }
  near(r.state.reference.pose, LIES)
  // Home again; then the scan to it, by its pairs alone, the part along.
  r = await studio.changeReference('j1', { home: true })
  assert.deepEqual([r.state.reference.pose, r.state.reference.laid], [null, false])
  const { steps } = r.state
  r = await studio.changeReference('j1', { lay: { how: 'points', pairs: pairsAt(null), close: false } })
  near(r.state.scan.pose, back(LIES), 1e-3)
  assert.deepEqual([r.state.reference.pose, r.state.reference.laid], [null, true], 'it stands where its file has it')
  assert.equal(r.state.steps, steps + 2, 'the window makes them one')
  await studio.discard('j1')
})

test('one never laid on goes along with the part, and the scan is laid on it where its file has it', async () => {
  const { studio, send } = rig()
  await studio.open('j1')
  await send('other.stl')
  const move = turn(0, [0, 0, 9])
  let r = await studio.call('j1', 'align_datum', { origin: { point: [0, 0, -9] }, secondary: { points: [[0, 0, -9], [1, 0, -9]] }, primary: { plane: { normal: [0, 0, -1] } }, carry: true })
  near(r.state.reference.pose, move)
  assert.equal(r.state.reference.laid, false)
  r = await studio.changeReference('j1', { lay: { how: 'points', pairs: pairsAt(move, move) } })
  assert.equal(r.state.reference.pose, null)
  await studio.discard('j1')
})

test('what goes wrong leaves the part as it was: a scan not found, pairs in a line, the engine’s refusal; what is asked for wrongly', async () => {
  const { studio, e, send } = rig({ scale: 25.4 })
  await studio.open('j1')
  await send('other.stl')
  const was = JSON.stringify([e.scan, e.beside.pose, e.past.length])
  await assert.rejects(studio.changeReference('j1', { lay: { how: 'best' } }), /not found on that reference/)
  await assert.rejects(studio.changeReference('j1', { lay: { how: 'points', close: false, pairs: [0, 1, 2].map((i) => ({ scan: [i, 0, 0], reference: [i, 0, 0] })) } }), /line/)
  e.refuse = 'deviation_align'
  await assert.rejects(studio.changeReference('j1', { lay: { how: 'points', pairs: pairsAt(null) } }), /will not/)
  assert.equal(e.workspace, 'reverse', 'a picture of the part taken next is no picture of a deviation')
  e.refuse = 'deviation_open_reference'
  await assert.rejects(send('no.stl'), /will not/)
  e.refuse = null
  assert.equal(e.workspace, 'reverse')
  assert.equal(JSON.stringify([e.scan, e.beside.pose, e.past.length]), was)
  assert.equal(studio.view('j1').state.steps, 1)
  for (const lay of [{ how: 'near' }, { how: 'points', pairs: [] }, { how: 'points', pairs: [{ scan: [0, 0], reference: [0, 0, 0] }] }, { how: 'datums', faces: ['a'] }, { moves: 'part' }]) await assert.rejects(studio.changeReference('j1', { lay }), code('bad'))
  await assert.rejects(studio.changeReference('j1', { units: 'ft' }), code('bad'))
  await assert.rejects(send('x.stl', null, 1, 'ft'), code('bad'))
  // In inches: the same faces 25.4 times as large, in the place of the old; and now it is found.
  let r = await studio.changeReference('j1', { units: 'in' })
  assert.deepEqual([r.state.reference.units, r.state.reference.size, r.state.reference.seq, r.state.steps], ['in', [1524, 1016, 508], 2, 2])
  assert.equal((await studio.undo('j1')).state.reference.units, 'mm')
  await studio.redo('j1')
  r = await studio.changeReference('j1', { lay: { how: 'best' } })
  assert.equal(r.laid.moved, 'scan')
  await studio.discard('j1')
})

test('what only the engine finds is taken, and said to be unsure', async () => {
  const { studio, e, send } = rig()
  await studio.open('j1')
  await send('other.stl')
  studio.steps.layOnReference = async () => null
  await assert.rejects(studio.changeReference('j1', { lay: { how: 'best' } }), /not found/)
  e.auto = back(LIES)
  const r = await studio.changeReference('j1', { lay: { how: 'best' } })
  assert.deepEqual([r.laid.unsure, r.laid.near, r.state.steps], [true, 100, 2])
  near(r.state.scan.pose, back(LIES))
  await studio.discard('j1')
})

test('compared by the engine, its own comparison and workspace put back, no step made; a refusal in its words', async () => {
  const { studio, e, send } = rig()
  await studio.open('j1')
  await send('other.stl')
  const r = await studio.changeReference('j1', { compare: 'scan' })
  assert.deepEqual([r.compared.near, r.compared.within, r.compared.tolerance, r.compared.image.mime, r.state.steps], [90, 80, 0.1, 'image/png', 1])
  assert.deepEqual([e.painted, e.workspace], [null, 'reverse'])
  await assert.rejects(studio.changeReference('j1', { compare: 'part' }), /no part to measure/)
  await assert.rejects(studio.changeReference('j1', { compare: 'both' }), code('bad'))
  assert.deepEqual([e.painted, e.workspace], [null, 'reverse'])
  await studio.discard('j1')
})

test('stopped midway: the scan and the reference as they were, no colours left painted', async () => {
  const { studio, e, send } = rig()
  await studio.open('j1')
  await send('other.stl')
  for (const [at, ask] of [['deviation_measure', { compare: 'scan' }], ['view_render', { compare: 'scan' }], ['deviation_align', { lay: { how: 'points', pairs: pairsAt(null) } }], ['deviation_open_reference', { lay: { how: 'points', pairs: pairsAt(null), moves: 'reference' } }]]) {
    e.stopAt = at
    await assert.rejects(studio.changeReference('j1', ask), code('stopped'), at)
    assert.deepEqual([e.painted, e.workspace, e.scan, e.beside.name, e.past.length], [null, 'reverse', null, 'other.stl', 1], at)
    assert.deepEqual([studio.view('j1').state.steps, studio.view('j1').state.reference.laid], [1, false], at)
  }
  await studio.discard('j1')
})

test('what is compared is counted by the part’s own tolerance, in the same step as the reference', async () => {
  const { studio, send } = rig({ T: 0.25 })
  await studio.open('j1')
  await send('other.stl')
  assert.equal((await studio.changeReference('j1', { compare: 'scan' })).compared.tolerance, 0.25)
  await studio.discard('j1')
})

test('a 3MF is read in the unit it says, whatever is asked: as large here as in the engine', async () => {
  const { studio } = rig()
  await studio.open('j1')
  const file = studio.uploadTo('j1', 'reference-inch.3mf')
  const model = '<model unit="inch"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="2" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>'
  fs.writeFileSync(file, zip([{ name: '3D/3dmodel.model', data: Buffer.from(model) }]))
  const { state } = await studio.setReference('j1', file, 'inch.3mf', 'in')
  assert.deepEqual([state.reference.size, state.reference.units], [[25.4, 50.8, 0], null])
  await assert.rejects(studio.changeReference('j1', { units: 'cm' }), code('bad'))
  await studio.discard('j1')
})

test('a file itself called "part (2)" is not taken for the second one opened', async () => {
  const { studio, send } = rig()
  await studio.open('j1')
  await send('part (2).stl')
  const { state } = await send('part.stl', null, 2)
  assert.deepEqual([state.reference.name, state.reference.size], ['part.stl', [120, 80, 40]])
  await studio.discard('j1')
})

test('gone back to a version kept with another reference: that one, under its name and laid as it was', async () => {
  const { studio, e, dir, list, send } = rig()
  await studio.open('j1')
  await send('first.stl')
  await studio.changeReference('j1', { lay: { how: 'points', pairs: pairsAt(null), moves: 'reference' } })
  await studio.keep('j1')
  const { kept } = e
  list.j1.status = 'done'
  await studio.open('j1')
  await send('other.stl')
  await studio.keep('j1')
  list.j1.status = 'done'
  e.kept = kept
  const { state } = await studio.open('j1')
  assert.deepEqual([state.reference.name, state.reference.laid], ['first.stl', true])
  near(state.reference.pose, LIES)
  await studio.discard('j1')
  assert.equal(files(dir).length, 3)
})

test('kept with the part and opened again; what no session goes back to is let go of', async () => {
  const { studio, e, dir, list, send } = rig()
  await studio.open('j1')
  await send('first.stl')
  await send('other.stl')
  await studio.changeReference('j1', { lay: { how: 'points', pairs: pairsAt(null), moves: 'reference' } })
  await studio.keep('j1')
  list.j1.status = 'done'
  assert.deepEqual(files(dir), ['studio-reference-2.bin', 'studio-references.json'])
  const { state } = await studio.open('j1')
  near(state.reference.pose, LIES)
  assert.deepEqual([state.reference.name, state.reference.laid, state.steps, state.canUndo], ['other.stl', true, 0, false])
  // Thrown away: at the next opening only what the part was kept with is left.
  await send('third.stl')
  await studio.discard('j1')
  await studio.open('j1')
  assert.deepEqual(files(dir), ['studio-reference-2.bin', 'studio-references.json'])
  await studio.discard('j1')
  // A copy of the part, whose folder knows nothing of it: read out of the project.
  for (const f of files(dir)) fs.rmSync(path.join(dir, f))
  fs.writeFileSync(path.join(dir, 'out', 'Part.bananascan'), zip([{ name: 'project.json', data: Buffer.from(JSON.stringify({ beside: { fileName: e.kept.beside.name, member: 'beside.stl', shown: false } })) }, { name: 'beside.stl', data: fs.readFileSync(writeStl(path.join(dir, 'b.stl'), trianglesOf(LIES))) }]))
  const copy = (await studio.open('j1')).state
  assert.deepEqual([copy.reference.name, copy.reference.pose, copy.reference.triangles], [e.kept.beside.name, null, 36])
  await studio.discard('j1')
})

test('a part saved before the engine held it: its reference stands beside it as it did, no step of the person’s', async () => {
  const { studio, e, dir, list } = rig()
  const from = writeStl(path.join(dir, 'old.stl'), trianglesOf(null))
  const got = await readReference({ from, file: path.join(dir, 'studio-reference.bin') })
  const note = { name: 'bracket.step', ...got, pose: LIES, seq: 3, places: [], at: 0 }
  fs.writeFileSync(path.join(dir, 'studio-reference.json'), JSON.stringify(note))
  let { state } = await studio.open('j1')
  assert.deepEqual([state.reference.name, state.reference.laid, state.steps, state.canUndo, state.changed], ['bracket.step', true, 0, false, false])
  near(state.reference.pose, LIES)
  assert.ok(studio.referenceFile('j1', state.reference.seq))
  await assert.rejects(studio.undo('j1'), code('refused'))
  await studio.changeReference('j1', { home: true })
  ;({ state } = await studio.reset('j1'))
  near(state.reference.pose, LIES)
  await studio.discard('j1')
  assert.ok(fs.existsSync(path.join(dir, 'studio-reference.json')), 'nothing kept: it is as it was')
  // Taken away and kept: gone for good.
  await studio.open('j1')
  await studio.changeReference('j1', { remove: true })
  await studio.keep('j1')
  list.j1.status = 'done'
  assert.deepEqual(files(dir), ['studio-references.json'])
  assert.equal((await studio.open('j1')).state.reference, null)
  assert.equal(e.beside, null)
  await studio.discard('j1')
})
