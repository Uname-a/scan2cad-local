// SPDX-License-Identifier: AGPL-3.0-only
// The scan's mesh edited in Studio (studiomesh.js, PARITY.md X34, X35): the edits
// checked with every size given, one scan in a project put in place of another and
// back, the vertices numbered anew, and what stands beside the part.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dropMesh, joinMesh, keptMesh, meshAsBuilt, meshEdit, meshSaid, MESH_EDITS, MESH_FILE, nearestNumbers, nextMesh, packedIn, partMesh, takeMesh, zipOf } from '../src/studiomesh.js'
import { unzip } from '../src/scanfile.js'
import { zipFiles } from '../src/zip.js'

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-mesh-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
/** Points as the engine writes its edited mesh: a binary PLY, one triangle of the first three. */
function ply(points) {
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${points.length}\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar uint vertex_indices\nend_header\n`)
  const body = Buffer.alloc(points.length * 12 + 13)
  points.flat().forEach((v, i) => body.writeFloatLE(v, 4 * i))
  body.writeUInt8(3, points.length * 12)
  ;[0, 1, 2].forEach((v, i) => body.writeUInt32LE(v, points.length * 12 + 1 + 4 * i))
  return Buffer.concat([head, body])
}
/** A grid of 12 × 12 places 1 mm apart. */
const GRID = Array.from({ length: 144 }, (_, i) => [i % 12, Math.floor(i / 12), 0])
const project = (file, scan, data, more = {}, others = []) =>
  fs.writeFileSync(file, zipFiles([{ name: 'project.json', data: Buffer.from(JSON.stringify({ version: 3, scan, ...more })) }, { name: scan.member, data }, ...others]))
const read = (file) => {
  const m = unzip(fs.readFileSync(file), { max: 1e7 })
  const get = (n) => m.find((f) => f.name === n)?.data
  return { names: packedIn(fs.readFileSync(file)).map((f) => f.name), get, manifest: JSON.parse(get('project.json').toString()) }
}

test('an edit goes to the engine with every size given, and is refused where one is missing', () => {
  assert.deepEqual(meshEdit('smooth', { size: 6, limit: 1, keepEdges: true, vertices: [3, 4] }), {
    calls: [['mesh_smooth', { size: 6, limit: 1, keepEdges: true, region: { vertices: [3, 4] } }]],
    line: 'Smooth the mesh: bumps up to 6 mm, no point moved over 1 mm',
  })
  assert.throws(() => meshEdit('smooth', { size: 6, keepEdges: true }), { code: 'bad', message: /No further than/ })
  assert.throws(() => meshEdit('smooth', { size: 6, limit: 1, vertices: [] }), { code: 'bad', message: /nothing is selected/ })
  assert.throws(() => meshEdit('fill', { size: 6 }), { code: 'bad', message: /Patch/ })
  assert.throws(() => meshEdit('remesh', { size: 1 }), { code: 'bad' })
  assert.deepEqual(meshEdit('remesh', { size: 1, edgesDeg: 'none' }).calls, [['mesh_remesh', { size: 1, edgesDeg: 'none' }]])
  assert.deepEqual(meshEdit('reduce', { tolerance: 0.02, maxTriangles: 5000 }).calls.map(([n]) => n), ['mesh_reduce', 'mesh_apply_reduced'])
  assert.deepEqual(meshEdit('rim', { rim: [1, 2, 3], to: 'circle', diameter: 20, size: 4 }).calls, [['mesh_edit_rim', { rim: [1, 2, 3], to: 'circle', diameter: 20 }]])
  assert.throws(() => meshEdit('rim', { rim: [1, 2, 3], to: 'line' }), { code: 'bad' })
  assert.throws(() => meshEdit('split', { plane: 'XY', offset: 1, curve: [[0, 0, 0], [1, 0, 0]] }), { code: 'bad' })
  assert.throws(() => meshEdit('split', {}), { code: 'bad' })
  assert.throws(() => meshEdit('constructor', {}), { code: 'bad' })
})

test('only an edit the engine can show first is looked at first, and nothing but its first tool is asked', () => {
  assert.deepEqual(meshEdit('defeature', { vertices: [1] }, { preview: true }).calls, [['mesh_defeature', { region: { vertices: [1] }, preview: true }]])
  assert.throws(() => meshEdit('flip', {}, { preview: true }), { code: 'bad' })
  assert.deepEqual(Object.keys(MESH_EDITS).filter((k) => MESH_EDITS[k].looks), ['defeature', 'remesh', 'sharpen', 'rim', 'split'])
})

test('a zip read and written again holds the same', () => {
  const files = [{ name: 'project.json', data: Buffer.from('{}') }, { name: 'scan.stl', data: Buffer.alloc(5000, 7) }]
  const again = zipOf(packedIn(zipFiles(files)))
  assert.deepEqual(unzip(again, { max: 1e6 }).map(({ name, data }) => ({ name, data: Buffer.from(data) })), files)
  assert.equal(again.subarray(30, 42).toString(), 'project.json', 'the engine tells a project by its first file')
})

test('the nearest vertex by number, none past the reach', () => {
  assert.deepEqual([...nearestNumbers(Float32Array.from([0.2, 0, 0, 5.1, 5, 0, 50, 0, 0]), Float32Array.from(GRID.flat()), 1)], [0, 65, -1])
})

test('a part handed over: the scan as opened in its project, the edited mesh beside it, and both back when it is opened again', (t) => {
  const dir = temp(t)
  const at = (f) => path.join(dir, f)
  // The edited mesh: the grid the other way round, so that every number is another.
  const edited = ply(GRID.toReversed())
  fs.writeFileSync(at('scan-points.ply'), ply(GRID))
  const opened = { fileName: 'part.stl', member: 'scan.stl', units: 'mm', appliedAlignment: [1, 2], elements: [{ id: 1, source: { seeds: [5], selection: [0, 1, 2] } }] }
  project(at('part.bananascan'), opened, Buffer.from('the scan as opened'), { reverse: { features: [] } })
  const inUse = { fileName: 'part (edited)', member: 'scan.ply', appliedAlignment: [3, 4], elements: [{ id: 1, source: { seeds: [138], selection: [143, 142, 141] } }] }
  const network = { kind: 'network', region: { seed: [1, 2, 3] } }
  project(at('saved.bananascan'), inUse, edited, { mesh: { settings: { size: 3 }, edits: [{}], copy: { member: 'edited.ply' } }, reverse: { features: [{ kind: 'surface', region: [143, 0] }, network] } }, [
    { name: 'edited.ply', data: Buffer.from('a copy not in use') },
    { name: 'sketch.png', data: Buffer.from('a picture') },
  ])
  const places = { ply: at('scan-points.ply'), pose: null }
  assert.deepEqual(partMesh({ project: at('part.bananascan'), saved: at('saved.bananascan'), out: at('new.bananascan'), dir, edits: ['Smooth the mesh'], opened: places, at: 'then' }), { lost: 0 })
  const p = read(at('new.bananascan'))
  assert.deepEqual(p.names, ['project.json', 'scan.stl', 'sketch.png'])
  assert.equal(p.get('scan.stl').toString(), 'the scan as opened')
  assert.deepEqual(p.manifest.scan, { ...opened, appliedAlignment: [3, 4] }, 'the pose it was left in, and the numbers of the scan as opened')
  assert.deepEqual(p.manifest.reverse.features, [{ kind: 'surface', region: [0, 143] }, network])
  assert.deepEqual(p.manifest.mesh, { settings: { size: 3 } })

  assert.equal(keptMesh(dir), null, 'not the part’s before the part is made')
  assert.deepEqual(nextMesh(dir).edits, ['Smooth the mesh'])
  takeMesh(dir)
  assert.equal(nextMesh(dir), null)
  assert.deepEqual(fs.readFileSync(at(MESH_FILE)), edited)

  assert.deepEqual(joinMesh({ project: at('new.bananascan'), dir, out: at('open.bananascan'), opened: places }), { lost: 0 })
  const q = read(at('open.bananascan'))
  assert.deepEqual(q.names, ['project.json', 'scan.ply', 'sketch.png'])
  assert.deepEqual(Buffer.from(q.get('scan.ply')), edited)
  assert.deepEqual(q.manifest.scan.elements, inUse.elements)
  assert.equal(q.manifest.scan.fileName, 'part (edited)')

  // Another scan in the part's project: the mesh kept is none of it.
  project(at('other.bananascan'), opened, Buffer.from('another scan'))
  assert.deepEqual(joinMesh({ project: at('other.bananascan'), dir, out: at('no.bananascan') }), { other: true })
  assert.equal(fs.existsSync(at('no.bananascan')), false)
  // Handed over again with nothing edited: the part has no edited mesh any more.
  takeMesh(dir)
  assert.equal(keptMesh(dir), null)
  dropMesh(dir)
})

test('a scan scaled after its mesh was edited is as large as opened and as edited', (t) => {
  const dir = temp(t)
  const at = (f) => path.join(dir, f)
  project(at('part.bananascan'), { fileName: 'part.stl', member: 'scan.stl', scale: 25.4 }, Buffer.from('in inches'))
  const scaled = { factor: 1.01, references: [] }
  project(at('saved.bananascan'), { fileName: 'part', member: 'scan.ply', scale: 1.01, scaled }, ply(GRID))
  partMesh({ project: at('part.bananascan'), saved: at('saved.bananascan'), out: at('new.bananascan'), dir, edits: ['x'] })
  takeMesh(dir)
  const p = read(at('new.bananascan')).manifest.scan
  assert.ok(Math.abs(p.scale - 25.4 * 1.01) < 1e-9)
  assert.deepEqual(p.scaled, scaled)
  // Scaled once more with the scan as opened in it, as a change by hand does.
  project(at('part.bananascan'), { ...p, scale: 25.4 * 1.01 * 1.02, scaled: { factor: 1.01 * 1.02, references: [] } }, Buffer.from('in inches'))
  joinMesh({ project: at('part.bananascan'), dir, out: at('open.bananascan') })
  assert.ok(Math.abs(read(at('open.bananascan')).manifest.scan.scale - 1.01 * 1.02) < 1e-9)
})

test('the part’s papers name each edit once, with how many strokes alike', () => {
  assert.equal(meshSaid(null), null)
  assert.deepEqual(meshSaid({ edits: ['Smooth', 'Smooth', 'Smooth', 'Flip', 'Smooth'], at: 'now' }), { edits: ['Smooth (× 3)', 'Flip', 'Smooth'], at: 'now' })
})

test('back to the part as built, the mesh stays where the part had it before its first change', (t) => {
  const dir = temp(t)
  assert.equal(meshAsBuilt(dir, [{ at: '2026-12-25T10:00:00Z' }]), false, 'none kept')
  fs.writeFileSync(path.join(dir, MESH_FILE), 'ply')
  fs.writeFileSync(path.join(dir, 'studio-mesh.json'), JSON.stringify({ of: 'x', edits: ['Flip'], at: '2026-12-25T09:00:00Z' }))
  assert.equal(meshAsBuilt(dir, [{ at: '2026-12-25T10:00:00Z' }]), true)
  assert.equal(meshAsBuilt(dir, [{ at: '2026-12-25T08:00:00Z' }, { at: '2026-12-25T10:00:00Z' }]), false, 'edited after it')
})

test('Repair mends the triangles alone: the loose pieces are left to Remove islands', () => {
  const [[tool, args]] = meshEdit('repair', { size: 1 }).calls
  assert.equal(tool, 'mesh_repair')
  assert.equal(args.kinds.includes('smallPieces'), false)
  assert.ok(Math.abs(args.holePerimeter - Math.PI) < 1e-9)
  assert.throws(() => meshEdit('repair', {}), { code: 'bad' })
})
