// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Point clouds read a chunk at a time (R6, O9), PCD files by their header
// (R13), the heavy stages in a worker (O6), and the triangles made for the
// engine removed once it has wrapped them (O8).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readPointCloud, setReadChunk, lzfDecompress, cloudToSplats } from '../src/pointcloud.js'
import { closeCloud, writeMeshStl } from '../src/closecloud.js'
import { checkStl } from '../src/verify.js'
import { checkStlApart, closeCloudApart, cloudToSplatsApart } from '../src/cloudwork.js'
import { runPipeline } from '../src/pipeline.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cs-'))

/** n points on a box 40 × 30 × 20 with outward normals, from a fixed seed. */
function boxCloud(n) {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const P = new Float32Array(n * 3)
  const N = new Float32Array(n * 3)
  const [W, H, D] = [40, 30, 20]
  const areas = [W * H, W * H, W * D, W * D, H * D, H * D]
  const tot = areas.reduce((a, b) => a + b)
  for (let i = 0; i < n; i++) {
    let r = rnd() * tot
    let f = 0
    while (r > areas[f]) r -= areas[f++]
    const u = rnd()
    const v = rnd()
    const faces = [
      [[u * W, v * H, 0], [0, 0, -1]], [[u * W, v * H, D], [0, 0, 1]],
      [[u * W, 0, v * D], [0, -1, 0]], [[u * W, H, v * D], [0, 1, 0]],
      [[0, u * H, v * D], [-1, 0, 0]], [[W, u * H, v * D], [1, 0, 0]],
    ]
    P.set(faces[f][0], i * 3)
    N.set(faces[f][1], i * 3)
  }
  return { P, N, n }
}

const asText = ({ P, N, n }, normals = true) =>
  Array.from({ length: n }, (_, i) => `${P[i * 3]} ${P[i * 3 + 1]} ${P[i * 3 + 2]}${normals ? ` ${N[i * 3]} ${N[i * 3 + 1]} ${N[i * 3 + 2]}` : ''}`).join('\r\n')

/** Read at a 4 kB chunk, so every line and record that can cross a chunk's end does. */
function readSmallChunks(file) {
  const was = setReadChunk(4096)
  try {
    return readPointCloud(file)
  } finally {
    setReadChunk(was)
  }
}

function pcdHeader(fields, n, data) {
  return [
    '# .PCD v0.7 - Point Cloud Data file format',
    'VERSION 0.7',
    `FIELDS ${fields.map((f) => f[0]).join(' ')}`,
    `SIZE ${fields.map((f) => f[2]).join(' ')}`,
    `TYPE ${fields.map((f) => f[1]).join(' ')}`,
    `COUNT ${fields.map(() => 1).join(' ')}`,
    `WIDTH ${n}`,
    'HEIGHT 1',
    'VIEWPOINT 0 0 0 1 0 0 0',
    `POINTS ${n}`,
    `DATA ${data}`,
    '',
  ].join('\n')
}

// x y z, rgb packed in a float, normals, curvature: PCL's PointXYZRGBNormal, less its padding.
const FIELDS = [['x', 'F', 4], ['y', 'F', 4], ['z', 'F', 4], ['rgb', 'U', 4], ['normal_x', 'F', 4], ['normal_y', 'F', 4], ['normal_z', 'F', 4], ['curvature', 'F', 4]]

function pcdRecords({ P, N, n }, nanEvery = 0) {
  const body = Buffer.alloc(n * 32)
  for (let i = 0; i < n; i++) {
    const o = i * 32
    const gone = nanEvery && i % nanEvery === 0
    for (let a = 0; a < 3; a++) body.writeFloatLE(gone ? NaN : P[i * 3 + a], o + a * 4)
    body.writeUInt32LE(0x00c87828, o + 12)
    for (let a = 0; a < 3; a++) body.writeFloatLE(N[i * 3 + a], o + 16 + a * 4)
    body.writeFloatLE(0.01, o + 28)
  }
  return body
}

/** LZF as liblzf writes it, in its simplest form: literal runs of up to 32 bytes. */
function lzfLiterals(buf) {
  const parts = []
  for (let i = 0; i < buf.length; i += 32) {
    const run = buf.subarray(i, Math.min(buf.length, i + 32))
    parts.push(Buffer.from([run.length - 1]), run)
  }
  return Buffer.concat(parts)
}

test('a text cloud read in small chunks is the cloud read whole, lines crossing chunk ends and CR LF endings too', () => {
  const c = boxCloud(5000)
  const f = path.join(tmp, 'box.xyz')
  fs.writeFileSync(f, `# x y z nx ny nz\n${asText(c)}`) // no line end after the last point
  const whole = readPointCloud(f)
  const small = readSmallChunks(f)
  assert.equal(whole.count, 5000)
  assert.deepEqual(small.positions, whole.positions)
  assert.deepEqual(small.normals, whole.normals)
  assert.deepEqual(whole.positions, c.P)
  assert.deepEqual(whole.normals, c.N)
  // Colours in columns 4–6 are not normals; nor, past 200 rows, does a row without them make them so.
  const g = path.join(tmp, 'box-rgb.asc')
  fs.writeFileSync(g, Array.from({ length: 300 }, (_, i) => `${i} ${i % 7} 1, 200, 120, 40`).join('\n'))
  const rgb = readSmallChunks(g)
  assert.equal(rgb.count, 300)
  assert.equal(rgb.normals, null)
  assert.deepEqual([...rgb.positions.subarray(3, 6)], [1, 1, 1])
})

test('a binary PLY read in small chunks, an element with lists before its vertices, big-endian too', () => {
  const c = boxCloud(3000)
  for (const little of [true, false]) {
    const faces = 50
    const header = `ply\nformat binary_${little ? 'little' : 'big'}_endian 1.0\nelement face ${faces}\nproperty list uchar int vertex_indices\nelement vertex ${c.n}\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nproperty uchar red\nend_header\n`
    const faceBytes = Buffer.alloc(faces * 13)
    for (let k = 0; k < faces; k++) {
      faceBytes.writeUInt8(3, k * 13)
      for (let a = 0; a < 3; a++) little ? faceBytes.writeInt32LE(k + a, k * 13 + 1 + a * 4) : faceBytes.writeInt32BE(k + a, k * 13 + 1 + a * 4)
    }
    const body = Buffer.alloc(c.n * 25)
    for (let i = 0; i < c.n; i++) {
      for (let a = 0; a < 3; a++) {
        little ? body.writeFloatLE(c.P[i * 3 + a], i * 25 + a * 4) : body.writeFloatBE(c.P[i * 3 + a], i * 25 + a * 4)
        little ? body.writeFloatLE(c.N[i * 3 + a], i * 25 + 12 + a * 4) : body.writeFloatBE(c.N[i * 3 + a], i * 25 + 12 + a * 4)
      }
    }
    const f = path.join(tmp, `faces-first-${little}.ply`)
    fs.writeFileSync(f, Buffer.concat([Buffer.from(header, 'latin1'), faceBytes, body]))
    const r = readSmallChunks(f)
    assert.deepEqual(r.positions, c.P)
    assert.deepEqual(r.normals, c.N)
    assert.deepEqual(readPointCloud(f).positions, c.P)
    // Cut short: said so.
    const cut = path.join(tmp, `cut-${little}.ply`)
    fs.writeFileSync(cut, fs.readFileSync(f).subarray(0, fs.statSync(f).size - 30))
    assert.throws(() => readSmallChunks(cut), /shorter than its header says/)
  }
})

test('a PCD file by its header: binary, ascii and binary_compressed; NaN points left out', () => {
  const c = boxCloud(2000)
  const recs = pcdRecords(c, 10)
  const keep = (a) => Float32Array.from({ length: c.n * 3 }, (_, k) => a[k]).filter((_, k) => Math.floor(k / 3) % 10 !== 0)
  const wantP = keep(c.P)
  const wantN = keep(c.N)

  const bin = path.join(tmp, 'bin.pcd')
  fs.writeFileSync(bin, Buffer.concat([Buffer.from(pcdHeader(FIELDS, c.n, 'binary'), 'latin1'), recs]))
  for (const r of [readPointCloud(bin), readSmallChunks(bin)]) {
    assert.equal(r.count, 1800)
    assert.equal(r.format, 'pcd binary')
    assert.deepEqual(r.positions, wantP)
    assert.deepEqual(r.normals, wantN)
  }

  const asc = path.join(tmp, 'asc.pcd')
  const lines = Array.from({ length: c.n }, (_, i) => {
    const gone = i % 10 === 0
    return `${gone ? 'nan nan nan' : `${c.P[i * 3]} ${c.P[i * 3 + 1]} ${c.P[i * 3 + 2]}`} 4.2108e+06 ${c.N[i * 3]} ${c.N[i * 3 + 1]} ${c.N[i * 3 + 2]} 0.01`
  })
  fs.writeFileSync(asc, pcdHeader(FIELDS, c.n, 'ascii') + lines.join('\n') + '\n')
  const a = readSmallChunks(asc)
  assert.equal(a.format, 'pcd ascii')
  assert.deepEqual(a.positions, wantP)
  assert.deepEqual(a.normals, wantN)

  // binary_compressed: the fields one after another, each for every point, LZF-compressed.
  const soa = Buffer.alloc(recs.length)
  let o = 0
  for (let f = 0; f < FIELDS.length; f++) for (let i = 0; i < c.n; i++, o += 4) recs.copy(soa, o, i * 32 + f * 4, i * 32 + f * 4 + 4)
  const packed = lzfLiterals(soa)
  const sizes = Buffer.alloc(8)
  sizes.writeUInt32LE(packed.length, 0)
  sizes.writeUInt32LE(soa.length, 4)
  const cmp = path.join(tmp, 'cmp.pcd')
  fs.writeFileSync(cmp, Buffer.concat([Buffer.from(pcdHeader(FIELDS, c.n, 'binary_compressed'), 'latin1'), sizes, packed]))
  const z = readSmallChunks(cmp)
  assert.equal(z.format, 'pcd binary_compressed')
  assert.deepEqual(z.positions, wantP)
  assert.deepEqual(z.normals, wantN)

  // Without normals the cloud has none (they are estimated); a DATA it does not know is refused by name.
  const xyz = path.join(tmp, 'xyz.pcd')
  const plain = Buffer.alloc(c.n * 12)
  for (let k = 0; k < c.n * 3; k++) plain.writeFloatLE(c.P[k], k * 4)
  fs.writeFileSync(xyz, Buffer.concat([Buffer.from(pcdHeader(FIELDS.slice(0, 3), c.n, 'binary'), 'latin1'), plain]))
  assert.equal(readPointCloud(xyz).normals, null)
  assert.deepEqual(readPointCloud(xyz).positions, c.P)
  const odd = path.join(tmp, 'odd.pcd')
  fs.writeFileSync(odd, pcdHeader(FIELDS.slice(0, 3), c.n, 'binary_zstd'))
  assert.throws(() => readPointCloud(odd), /PCD DATA binary_zstd: not a format this reads/)
  const cutPcd = path.join(tmp, 'cut.pcd')
  fs.writeFileSync(cutPcd, fs.readFileSync(bin).subarray(0, fs.statSync(bin).size - 100))
  assert.throws(() => readPointCloud(cutPcd), /PCD file ends after 1996 of its 2000 points/)
})

test('LZF: literal runs and back references, as liblzf writes them', () => {
  // "abcabcabcabc": 3 literals, then a back reference of 9 bytes 3 back.
  const packed = Buffer.from([2, 0x61, 0x62, 0x63, (7 << 5) | 0, 9 - 2 - 7, 2])
  assert.equal(lzfDecompress(packed, 12).toString('latin1'), 'abcabcabcabc')
  // Length 3 back 3: ctrl (1 << 5), offset 2.
  assert.equal(lzfDecompress(Buffer.from([1, 0x78, 0x79, 1 << 5, 1]), 5).toString('latin1'), 'xyxyx')
  assert.throws(() => lzfDecompress(Buffer.from([0, 0x61, 1 << 5, 5]), 4), /do not decompress/)
})

test('a large-ish text cloud streamed in 1 MB chunks: the same points, in arrays about the size of its points', () => {
  const c = boxCloud(200000)
  const f = path.join(tmp, 'large.xyz')
  fs.writeFileSync(f, asText(c) + '\n')
  assert.ok(fs.statSync(f).size > 8e6)
  const was = setReadChunk(1 << 20)
  try {
    const r = readPointCloud(f)
    assert.equal(r.count, 200000)
    assert.deepEqual(r.positions, c.P)
    assert.deepEqual(r.normals, c.N)
    // Its arrays about the size of its points: room allocated once, from the lines in its first 64 kB.
    assert.ok(r.positions.buffer.byteLength <= 200000 * 12 * 1.0625)
  } finally {
    setReadChunk(was)
  }
})

test('the worker gives what the service thread gave: splats, the closed skin and the STL check', async () => {
  const c = boxCloud(6000)
  const f = path.join(tmp, 'w.xyz')
  fs.writeFileSync(f, asText(c, false))
  const here = cloudToSplats(f, path.join(tmp, 'here-points.stl'))
  const logs = []
  const apart = await cloudToSplatsApart(f, path.join(tmp, 'apart-points.stl'), { log: (l) => logs.push(l) })
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'apart-points.stl')), fs.readFileSync(path.join(tmp, 'here-points.stl')))
  assert.deepEqual({ ...apart, file: null }, { ...here, file: null })
  assert.ok(apart.data.positions instanceof Float32Array && apart.data.normals instanceof Float32Array)
  assert.ok(logs.some((l) => /6,000 points/.test(l)) && logs.includes('Estimating normals'))

  const data = { positions: c.P, normals: c.N, count: c.n }
  const closed = closeCloud(data)
  writeMeshStl(path.join(tmp, 'here-closed.stl'), { positions: closed.positions, triangles: closed.scanned })
  const shut = await closeCloudApart(data, path.join(tmp, 'apart-closed.stl'))
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'apart-closed.stl')), fs.readFileSync(path.join(tmp, 'here-closed.stl')))
  assert.deepEqual(shut, { triangles: closed.scanned.length / 3, cell: closed.cell, spacing: closed.spacing, inferredArea: closed.inferredArea, openArea: closed.openArea })
  assert.equal(closed.openArea, 0, 'points strewn at random all round: nothing is taken for a side never scanned')
  assert.equal(c.P.length, 18000, 'the caller keeps its points')

  assert.deepEqual(await checkStlApart(path.join(tmp, 'here-closed.stl')), checkStl(path.join(tmp, 'here-closed.stl')))
  await assert.rejects(checkStlApart(path.join(tmp, 'none.stl')), /ENOENT/)
})

test('in the worker the service keeps answering, and cancelling stops it', async () => {
  const c = boxCloud(150000)
  const f = path.join(tmp, 'busy.xyz')
  fs.writeFileSync(f, asText(c, false))
  let worst = 0
  let last = performance.now()
  const tick = setInterval(() => {
    const now = performance.now()
    worst = Math.max(worst, now - last)
    last = now
  }, 10)
  const t0 = performance.now()
  await cloudToSplatsApart(f, path.join(tmp, 'busy-points.stl'))
  const took = performance.now() - t0
  clearInterval(tick)
  assert.ok(took > 300, `the work took ${took.toFixed(0)} ms: too little to tell`)
  // On the service's thread it held every timer for all of it; here only the machine's load delays one.
  assert.ok(worst < took / 4, `the service's thread was held ${worst.toFixed(0)} ms of ${took.toFixed(0)}`)

  const ac = new AbortController()
  const run = cloudToSplatsApart(f, path.join(tmp, 'cancelled-points.stl'), { signal: ac.signal })
  setTimeout(() => ac.abort(), 50)
  await assert.rejects(run, (err) => err.code === 'cancelled')
})

/** An engine that opens, wraps and inspects, then stops the run at scan_qa: enough for ingest, open and wrap. */
function wrappingEngine(seen) {
  const json = (j) => ({ json: j })
  return {
    ensurePage: async () => {},
    call: async (tool, args) => {
      seen.push({ tool, args, inputFiles: seen.inputDir ? fs.readdirSync(seen.inputDir).sort() : [] })
      if (tool === 'session_reset') return json({})
      if (tool === 'scan_open') return json({ scan: { triangles: 100, size: 50 } })
      if (tool === 'mesh_wrap') return json({ report: { shells: 1, volume: 24000 } })
      if (tool === 'mesh_inspect') return json({ bounds: { min: [0, 0, 0], max: [40, 30, 20] }, open: 0, triangles: 5000, volume: 24000 })
      if (tool === 'mesh_use_edited') return json({})
      throw Object.assign(new Error('stop here'), { code: 'cancelled' })
    },
  }
}

test('the triangles made for the engine leave input/ once it has wrapped them; ones a stopped run left are not taken for a mesh', async () => {
  const dir = path.join(tmp, 'job')
  const input = path.join(dir, 'input')
  fs.mkdirSync(input, { recursive: true })
  const c = boxCloud(4000)
  fs.writeFileSync(path.join(input, 'part.xyz'), asText(c))
  // Left by a run stopped before its wrap: a mesh in input/, by name the cloud's.
  fs.writeFileSync(path.join(input, 'part-points.stl'), Buffer.alloc(84))
  fs.writeFileSync(path.join(input, 'part-closed.stl'), Buffer.alloc(84))
  const seen = []
  seen.inputDir = input
  const job = { id: 'j1', name: 'part', dir }
  const settings = { get: () => ({ pipeline: {} }) }
  await assert.rejects(runPipeline(job, { engine: wrappingEngine(seen), settings, log: () => {}, stage: () => {} }), /stop here/)
  const open = seen.find((s) => s.tool === 'scan_open')
  assert.equal(path.basename(open.args.path), 'part-points.stl')
  assert.deepEqual(open.inputFiles, ['part-points.stl', 'part.xyz'], 'the stale closed skin went; the triangles were made anew')
  assert.ok(fs.statSync(open.args.path, { throwIfNoEntry: false }) === undefined, 'gone after the wrap')
  assert.ok(seen.some((s) => s.tool === 'mesh_wrap'), 'wrapped as a cloud, not opened as a mesh')
  assert.deepEqual(fs.readdirSync(input), ['part.xyz'])
})

test('a run that fails before the wrap leaves no triangles behind either', async () => {
  const dir = path.join(tmp, 'job-failed')
  const input = path.join(dir, 'input')
  fs.mkdirSync(input, { recursive: true })
  fs.writeFileSync(path.join(input, 'part.xyz'), asText(boxCloud(3000)))
  const engine = { ensurePage: async () => { throw new Error('no engine') }, call: async () => ({ json: {} }) }
  const settings = { get: () => ({ pipeline: {} }) }
  await assert.rejects(runPipeline({ id: 'j2', name: 'part', dir }, { engine, settings, log: () => {}, stage: () => {} }), /no engine/)
  assert.deepEqual(fs.readdirSync(input), ['part.xyz'])
})
