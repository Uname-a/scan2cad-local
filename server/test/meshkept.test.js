// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// "Clean the scan": a scan that came as a mesh kept as a mesh (CLEANUP.md
// K24) — its own triangles, less those a step took a corner of, for STL, OBJ,
// 3MF and PLY (ASCII and binary); refused for a point cloud, or where a step
// moved the points.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scanTriangles } from '../src/scanfile.js'
import { keptTriangles } from '../src/cloud/kept.js'
import { apart } from '../src/cloud/work.js'
import { addStep, readState, replay, writeState } from '../src/cloud/clean.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { stlCorners } from '../src/verify.js'
import { zipFiles } from '../src/zip.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-meshkept-'))

/** A grid of squares, n × n, 1 mm each, on z = 0: its vertices and triangles. */
function sheet(n = 20) {
  const v = []
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push([i, j, 0])
  const t = []
  const at = (i, j) => j * (n + 1) + i
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) t.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)])
  return { v, t }
}

const writers = {
  stl(file, { v, t }) {
    const buf = Buffer.alloc(84 + t.length * 50)
    buf.writeUInt32LE(t.length, 80)
    t.forEach((tri, k) => tri.forEach((q, c) => v[q].forEach((x, a) => buf.writeFloatLE(x, 84 + k * 50 + 12 + c * 12 + a * 4))))
    fs.writeFileSync(file, buf)
  },
  obj(file, { v, t }) {
    fs.writeFileSync(file, `${v.map((p) => `v ${p.join(' ')}`).join('\n')}\n${t.map((q) => `f ${q.map((i) => i + 1).join(' ')}`).join('\n')}\n`)
  },
  ply(file, { v, t }) {
    fs.writeFileSync(file, `ply\nformat ascii 1.0\nelement vertex ${v.length}\nproperty float x\nproperty float y\nproperty float z\nelement face ${t.length}\nproperty list uchar int vertex_indices\nend_header\n${v.map((p) => p.join(' ')).join('\n')}\n${t.map((q) => `3 ${q.join(' ')}`).join('\n')}\n`)
  },
  plyb(file, { v, t }) {
    const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${v.length}\nproperty float x\nproperty float y\nproperty float z\nelement face ${t.length}\nproperty list uchar uint vertex_indices\nend_header\n`, 'latin1')
    const body = Buffer.alloc(v.length * 12 + t.length * 13)
    v.forEach((p, i) => p.forEach((x, a) => body.writeFloatLE(x, i * 12 + a * 4)))
    t.forEach((q, k) => {
      const o = v.length * 12 + k * 13
      body.writeUInt8(3, o)
      q.forEach((i, c) => body.writeUInt32LE(i, o + 1 + c * 4))
    })
    fs.writeFileSync(file, Buffer.concat([head, body]))
  },
  '3mf'(file, { v, t }) {
    const model = `<?xml version="1.0"?><model unit="millimeter"><resources><object id="1"><mesh><vertices>${v.map((p) => `<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`).join('')}</vertices><triangles>${t.map((q) => `<triangle v1="${q[0]}" v2="${q[1]}" v3="${q[2]}"/>`).join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`
    fs.writeFileSync(file, zipFiles([{ name: '3D/3dmodel.model', data: Buffer.from(model) }]))
  },
}

test('each mesh format’s triangles read, their corners in the order its points are read', () => {
  const s = sheet(12)
  for (const [kind, write] of Object.entries(writers)) {
    const f = path.join(tmp, `s.${kind === 'plyb' ? 'ply' : kind}`)
    write(f, s)
    const r = scanTriangles(f)
    assert.equal(r.triangles.length, s.t.length * 3, kind)
    // The first triangle's corners where the file put them.
    const c = [...r.triangles.subarray(0, 3)].map((i) => [...r.positions.subarray(3 * i, 3 * i + 3)].map(Number))
    assert.deepEqual(c, s.t[0].map((i) => s.v[i]), kind)
  }
  assert.equal(stlCorners(fs.readFileSync(path.join(tmp, 's.stl'))).length, s.t.length * 9)
})

test('a mesh scan cleaned and kept as scanned: its triangles less those a step took a corner of', async () => {
  for (const kind of ['stl', 'obj', 'plyb']) {
    const dir = path.join(tmp, `job-${kind}`)
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
    const s = sheet(20)
    writers[kind](path.join(dir, 'input', `sheet.${kind === 'plyb' ? 'ply' : kind}`), s)
    await runClean({ dir, name: 'sheet' }, { log: () => {}, stage: () => {} })
    // A 5 × 5 mm square taken out of its middle: the triangles with a corner in it go.
    let st = addStep(readState(dir), { op: 'delete', params: { selection: { kind: 'box', min: [7.5, 7.5, -1], max: [12.5, 12.5, 1] } } }).state
    st.current = replay(dir, st)
    writeState(dir, st)
    const r = keptTriangles(dir)
    // Vertices 8..12 in x and y (25) are taken; every triangle touching one goes.
    const gone = s.t.filter((q) => q.some((i) => s.v[i][0] >= 8 && s.v[i][0] <= 12 && s.v[i][1] >= 8 && s.v[i][1] <= 12)).length
    assert.equal(r.of, 800, kind)
    assert.equal(r.kept, 800 - gone, kind)
    assert.equal(fs.readFileSync(path.join(dir, 'clean', 'mesh-raw.stl')).readUInt32LE(80), r.kept)
    // The same in the worker, as the mesh asks it (K49 F1, F3: off the service's own thread).
    assert.deepEqual(await apart('kept', { jobDir: dir }), r)
  }
})

test('as scanned refused for a point cloud, and where a step moved the points', async () => {
  const dir = path.join(tmp, 'cloud')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'input', 'pts.xyz'), sheet(10).v.map((p) => p.join(' ')).join('\n'))
  await runClean({ dir, name: 'pts' }, { log: () => {}, stage: () => {} })
  assert.throws(() => keptTriangles(dir), /a point cloud, not a mesh/)
  const moved = path.join(tmp, 'job-stl')
  let st = addStep(readState(moved), { op: 'scale', params: { factor: 1.01 } }).state
  st.current = replay(moved, st)
  writeState(moved, st)
  assert.throws(() => keptTriangles(moved), /a step moved its points/)
})
