// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Every format out (CLEANUP.md K62): glTF beside GLB, FBX, LAS, and the
// markers as Shining's P3 and Revo Scan's .mkf. Each read back by this app's
// readers (K61). The FBX, glTF and GLB were also opened in Blender 5.0 on
// 7 December 2026: right size, upright, colour kept (CLEANUP.md K62).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MARKER_FORMATS, MESH_FORMATS, CLOUD_FORMATS, writeCloudAs, writeMeshAs, writeMarkersAs, fbxBytes } from '../src/cloud/files.js'
import { readMesh, readFbxTree } from '../src/cloud/meshread.js'
import { readPointCloud } from '../src/pointcloud.js'
import { readMarkerList } from '../src/cloud/markerfile.js'
import { cleanedMarkers } from '../src/cloud/markersout.js'
import { meshSettings, readState, writeState, resultFile, cleanDir } from '../src/cloud/clean.js'
import { writeCloud } from '../src/cloud/store.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-formats-out-'))

/** A binary STL of a sphere-ish mesh: a UV sphere of radius r (mm) about c, rings × segments. */
function sphereStl(file, { r = 12, c = [5, -3, 20], rings = 12, segs = 24 } = {}) {
  const at = (i, j) => {
    const th = (Math.PI * i) / rings
    const ph = (2 * Math.PI * j) / segs
    return [c[0] + r * Math.sin(th) * Math.cos(ph), c[1] + r * Math.sin(th) * Math.sin(ph), c[2] + r * Math.cos(th)]
  }
  const tris = []
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const [a, b, cc, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
      if (i > 0) tris.push([a, b, d])
      if (i < rings - 1) tris.push([d, b, cc])
    }
  const buf = Buffer.alloc(84 + 50 * tris.length)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, k) => t.forEach((p, q) => p.forEach((x, a) => buf.writeFloatLE(x, 84 + 50 * k + 12 + 12 * q + 4 * a))))
  fs.writeFileSync(file, buf)
  return tris.length
}

const boxOf = (P, n) => [0, 1, 2].map((a) => {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, P[3 * i + a])
    hi = Math.max(hi, P[3 * i + a])
  }
  return [lo, hi]
})

test('the formats offered: GLTF and FBX among the meshes, LAS among the clouds, P3 and MKF for the markers', () => {
  for (const f of ['glb', 'gltf', 'fbx']) assert.ok(MESH_FORMATS.includes(f))
  assert.ok(CLOUD_FORMATS.includes('las'))
  assert.deepEqual(MARKER_FORMATS, ['p3', 'mkf'])
  // A cleanup takes the markers' formats with the cloud's; no other.
  const state = { scans: [], steps: [], undo: [], redo: [], mesh: { cloudFormats: ['ply'] } }
  assert.deepEqual(meshSettings(state, { cloudFormats: ['las', 'p3', 'mkf'] }).mesh.cloudFormats, ['ply', 'las', 'p3', 'mkf'])
  assert.throws(() => meshSettings(state, { cloudFormats: ['dxf'] }), /markers: p3, mkf/)
})

test('GLB, glTF and FBX: the mesh read back the same size, every vertex with its normal and its colour', () => {
  const stl = path.join(tmp, 'sphere.stl')
  const tris = sphereStl(stl)
  const madeUp = new Uint8Array(tris)
  madeUp[0] = 1
  for (const format of ['glb', 'gltf', 'fbx']) {
    const file = path.join(tmp, `sphere.${format}`)
    const r = writeMeshAs(stl, file, format, { madeUp })
    assert.equal(r.triangles, tris)
    const m = readMesh(file)
    assert.equal(m.count, r.vertices, format)
    assert.equal(m.triangles.length / 3, tris, format)
    // glTF in metres (its node scales the mm down), FBX in mm by its unit.
    const k = format === 'fbx' ? 1 : 1000
    const box = boxOf(m.positions, m.count).map(([lo, hi]) => [+(lo * k).toFixed(3), +(hi * k).toFixed(3)])
    assert.deepEqual(box, [[-7, 17], [-15, 9], [8, 32]], format)
    // Normals point out of the sphere.
    for (let i = 0; i < m.count; i++) {
      const p = [0, 1, 2].map((a) => m.positions[3 * i + a] * k - [5, -3, 20][a])
      const dot = (p[0] * m.normals[3 * i] + p[1] * m.normals[3 * i + 1] + p[2] * m.normals[3 * i + 2]) / Math.hypot(...p)
      assert.ok(dot > 0.95, `${format} vertex ${i}: ${dot}`)
    }
    // Made-up amber on the first triangle's corners, the scanned grey elsewhere.
    const cols = new Set([...Array(m.count).keys()].map((i) => m.colors.subarray(3 * i, 3 * i + 3).join(',')))
    assert.ok(cols.has('242,158,33'), `${format} ${[...cols]}`)
    assert.equal(cols.size, 2, format)
  }
})

test('a glTF is one file: its buffer in a data URI, whole, whatever the lengths of its parts', () => {
  const stl = path.join(tmp, 'odd.stl')
  sphereStl(stl, { rings: 7, segs: 11 })
  const file = path.join(tmp, 'odd.gltf')
  writeMeshAs(stl, file, 'gltf')
  const json = JSON.parse(fs.readFileSync(file, 'utf8'))
  const uri = json.buffers[0].uri
  assert.match(uri, /^data:application\/octet-stream;base64,/)
  assert.equal(Buffer.from(uri.split(',')[1], 'base64').length, json.buffers[0].byteLength)
  assert.ok(json.meshes[0].primitives[0].attributes.NORMAL !== undefined)
  // Y up, as glTF is: turned a quarter about x, scaled into metres.
  assert.deepEqual(json.nodes[0].rotation.map((v) => +v.toFixed(6)), [-0.707107, 0, 0, 0.707107])
})

test('FBX: binary 7.4, its header, FileId, CreationTime and footer as Autodesk and Blender read them; its unit mm', () => {
  const P = Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0])
  const T = Uint32Array.from([0, 1, 2])
  const b = fbxBytes({ positions: P, triangles: T, normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]), colours: null, name: 'tri' })
  assert.equal(b.subarray(0, 23).toString('latin1'), `Kaydara FBX Binary  ${String.fromCharCode(0, 26, 0)}`)
  assert.equal(b.readUInt32LE(23), 7400)
  assert.deepEqual([...b.subarray(b.length - 16)], [0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b])
  assert.equal(b.readUInt32LE(b.length - 16 - 120 - 4), 7400)
  // The version after padding to 16 bytes.
  assert.equal((b.length - 16 - 120 - 4) % 16, 0)
  const tree = readFbxTree(b)
  assert.deepEqual(tree.map((n) => n.name), ['FBXHeaderExtension', 'FileId', 'CreationTime', 'Creator', 'GlobalSettings', 'Documents', 'References', 'Definitions', 'Objects', 'Connections'])
  assert.equal(tree.find((n) => n.name === 'CreationTime').props[0], '1970-01-01 10:00:00:000')
  const unit = tree.find((n) => n.name === 'GlobalSettings').children.find((n) => n.name === 'Properties70').children.find((p) => p.props[0] === 'UnitScaleFactor')
  assert.equal(unit.props[4], 0.1)
  const geo = tree.find((n) => n.name === 'Objects').children.find((n) => n.name === 'Geometry')
  assert.equal(geo.props[1], 'tri\u0000\u0001Geometry')
  assert.deepEqual([...geo.children.find((n) => n.name === 'PolygonVertexIndex').props[0]], [0, 1, -3])
})

test('LAS: 1.2, read back in metres to the micrometre, with colour and intensity; without colour, point format 0', () => {
  const n = 300
  const c = { count: n, positions: new Float32Array(3 * n), colors: new Uint8Array(3 * n), intensity: new Float32Array(n) }
  for (let i = 0; i < n; i++) {
    c.positions.set([i * 0.37 - 40, (i % 13) * 1.5, -i * 0.01 + 1200], 3 * i)
    c.colors.set([i % 256, 255 - (i % 256), 9], 3 * i)
    c.intensity[i] = i / n
  }
  const file = path.join(tmp, 'cloud.las')
  writeCloudAs(file, c, 'las')
  const back = readPointCloud(file)
  assert.equal(back.count, n)
  assert.match(back.format, /las 1\.2, point format 2/)
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) assert.ok(Math.abs(back.positions[3 * i + a] * 1000 - c.positions[3 * i + a]) < 2e-3, `${i} ${a}`)
  assert.deepEqual([...back.colors.subarray(0, 9)], [...c.colors.subarray(0, 9)])
  assert.ok(back.intensity[150] > back.intensity[10])
  const bare = path.join(tmp, 'bare.las')
  writeCloudAs(bare, { count: n, positions: c.positions, colors: null, intensity: null }, 'las')
  assert.match(readPointCloud(bare).format, /point format 0/)
  assert.equal(fs.statSync(bare).size, 227 + 20 * n)
})

test("markers as a P3 and an .mkf, read back by the marker readers; a cleaned scan's markers with their surface's normal", () => {
  const markers = [{ centre: [1, 2, 3], normal: [0, 0, 1] }, { centre: [10, -4, 0.5], normal: [0, 1, 0] }]
  for (const format of MARKER_FORMATS) {
    const file = path.join(tmp, `m.${format}`)
    assert.equal(writeMarkersAs(file, markers, format), 2)
    assert.deepEqual(readMarkerList(file, fs.readFileSync(file)).markers, markers, format)
  }
  // A cleanup whose markers step took two dots off a flat scan: each written with the plane's normal, up as its points face.
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  fs.mkdirSync(cleanDir(dir), { recursive: true })
  const pos = []
  const nrm = []
  for (let x = -20; x <= 20; x += 0.5)
    for (let y = -20; y <= 20; y += 0.5) {
      pos.push(x, y, 0.2 * x)
      nrm.push(-0.2, 0, 1)
    }
  writeCloud(resultFile(dir), { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), count: pos.length / 3 })
  writeState(dir, { ...readState(dir), current: { steps: [{ id: 'a', did: { dots: [{ centre: [0, 0, 0], d: 6 }, { centre: [10, 5, 2], d: 3 }] } }] } })
  const got = cleanedMarkers(dir)
  assert.equal(got.length, 2)
  const want = [-0.2, 0, 1].map((v) => v / Math.hypot(0.2, 1))
  for (const m of got) assert.ok(m.normal.every((v, a) => Math.abs(v - want[a]) < 1e-3), JSON.stringify(m))
  assert.deepEqual(got[1].centre, [10, 5, 2])
})

test('a cleanup run writes the formats asked: an FBX scan in, LAS out; markers asked of a scan with none said, not written', async () => {
  const { runClean } = await import('../src/cloud/cleanjobs.js')
  const dir = fs.mkdtempSync(path.join(tmp, 'run-'))
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.copyFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'k61', 'blender.fbx'), path.join(dir, 'input', 'cube.fbx'))
  writeState(dir, meshSettings(readState(dir), { cloudFormats: ['las', 'p3'] }))
  const lines = []
  await runClean({ dir, name: 'cube', units: null }, { log: (l) => lines.push(l), stage: () => {} })
  const out = fs.readdirSync(path.join(dir, 'out'))
  assert.ok(out.includes('cube_clean.las'), out.join(', '))
  assert.ok(!out.includes('cube_clean.p3'))
  assert.ok(lines.some((l) => l === 'No markers on the cleaned scan: no P3 written'), lines.join('\n'))
  // The cube's 8 corners, with their colour: point format 2, 26 bytes each.
  assert.equal(fs.statSync(path.join(dir, 'out', 'cube_clean.las')).size, 227 + 26 * 8)
})
