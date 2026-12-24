// SPDX-License-Identifier: AGPL-3.0-only
// What a landed scan still lacks, told by the bridge (capture/seenkept.js,
// CAPTURE.md Y42), and the faces of the CAD part kept for its scans that none
// of them has seen (Y78): with a made-up brand, the readings given.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { packFaces } from '../src/stepfaces.js'
import { removeMade, tempDir } from './revoproject.js'

after(removeMade)
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** A brand whose projects are folders of one ply each. */
const brand = {
  id: 'made',
  name: 'Made',
  software: 'Made Scan',
  about: '',
  defaultFolder: () => null,
  newProjects: () => [],
  readProject: () => null,
  companions: () => [],
  markerSize: () => null,
}

/** A square plate's two sides as a faces.bin: two faces of 10 × 10 mm. */
function twoFaces(file) {
  const quad = (z, up) => (up ? [[0, 0, z], [10, 0, z], [10, 10, z], [0, 10, z]] : [[0, 0, z], [0, 10, z], [10, 10, z], [10, 0, z]])
  const corners = [...quad(1, true), ...quad(0, false)]
  const face = (k) => ({ kind: 'plane', area: 100, at: [5, 5, k ? 0 : 1], way: [0, 0, k ? -1 : 1], meets: [], tris: [2 * k, 2] })
  fs.writeFileSync(file, packFaces({ faces: [face(0), face(1)], positions: Float32Array.from(corners.flat()), normals: new Float32Array(24), indices: Uint32Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]), edges: new Float32Array(0) }))
}

function bridgeWith(look) {
  const told = []
  const settings = { get: () => ({ addons: { made: true }, scanners: {} }), update: () => {} }
  const asked = []
  const b = makeScannerBridge({
    settings,
    jobs: {},
    makeJob: () => null,
    broadcast: (m) => told.push(m),
    brands: [brand],
    folders: { made: tempDir('s2c-seen-') },
    devices: false,
    look: (task, args) => (asked.push([task, args]), look(args)),
    readStep: async ({ step, file }) => {
      if (!fs.readFileSync(step, 'utf8').startsWith('ISO')) throw new Error('no faces')
      twoFaces(file)
    },
  })
  const scan = (rel, mtime = 1) => ({ kind: 'cloud', rel, file: path.join('x', rel), name: rel, mtime, bytes: 10 })
  const project = { id: 'p1', name: 'Plate', settings: { mode: 'laser' }, scans: [scan('a.ply'), scan('b.ply')] }
  b.watches.get('made').find = (id, rel) => {
    const s = id === 'p1' && project.scans.find((x) => x.rel === rel)
    return s ? { project, scan: s } : null
  }
  return { b, told, asked, project }
}
const settled = () => new Promise((ok) => setTimeout(ok, 20))

/** The routes as the service calls them. */
async function call(b, method, url, body) {
  const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), { method, url })
  let out = null
  await b.route(req, {}, new URL(url, 'http://x'), { send: (_r, status, x) => (out = { status, ...x }), readJson: async () => JSON.parse(body || '{}') })
  return out
}

test('a scan that lands is read once, and what it lacks is told with its words', async () => {
  const { b, told, asked, project } = bridgeWith(async () => ({ lacks: [{ kind: 'side', area: 4800, dir: [0, 0, -1] }, { kind: 'deep', holes: [{ dia: 8, deep: 9, at: [0, 0, 0], dir: [0, 0, -1] }], more: 0 }], cad: null }))
  await b.landed(brand, project, project.scans[0])
  await settled()
  const m = told.find((x) => x.type === 'scan-seen')
  assert.equal(m.scan.rel, 'a.ply')
  assert.deepEqual(m.seen.lacks.map((f) => f.say.vars), [{ area: 4800 }, { n: 1, dia: 8, deep: 9 }])
  assert.match(m.seen.lacks[1].say.key, /than crossed lines/)
  assert.equal(m.seen.cad, null)
  // A mesh made of it says nothing more; asked again, nothing is read again until the file is another.
  await b.landed(brand, project, { ...project.scans[0], kind: 'mesh', rel: 'm.ply' })
  await b.seen('made', { project: 'p1', rel: 'a.ply' })
  assert.equal(asked.length, 1)
  project.scans[0].mtime = 2
  await b.seen('made', { project: 'p1', rel: 'a.ply' })
  assert.equal(asked.length, 2)
  // A reading that fails is not in the scan's way.
  const bad = bridgeWith(async () => { throw new Error('no') })
  await bad.b.landed(brand, bad.project, bad.project.scans[0])
  await settled()
  assert.deepEqual(bad.told.map((x) => x.type), ['scan-landed'])
  assert.equal((await call(bad.b, 'POST', '/api/scanners/made/seen', '{"project":"p1","rel":"gone"}')).status, 404)
  b.stop()
  bad.b.stop()
})

test('against the CAD part kept, what any of its scans saw counts, until it is taken away', async () => {
  const saw = { 'a.ply': 0, 'b.ply': 1 }
  const { b, asked, project } = bridgeWith(async ({ file, faces }) => {
    if (!faces) return { lacks: [], cad: null }
    const which = saw[path.basename(file)]
    // Each face has as many of the part's points: the first half of them the top's.
    const n = 40_000
    return { lacks: [], cad: { fits: true, T: I, on: 1, rms: 0.01, alike: false, seen: Uint8Array.from({ length: n }, (_, i) => Number((i < n / 2) === (which === 0))) } }
  })
  assert.equal((await call(b, 'PUT', '/api/scanners/made/cad?name=plate.stl', 'ISO-10303-21;')).status, 400)
  assert.equal((await call(b, 'PUT', '/api/scanners/made/cad?name=plate.step', 'nothing')).status, 400)
  assert.equal(b.status()[0].cad, null)
  assert.deepEqual(await call(b, 'PUT', '/api/scanners/made/cad?name=plate.step', 'ISO-10303-21;'), { status: 200, name: 'plate.step', faces: 2 })
  assert.deepEqual(b.status()[0].cad, { name: 'plate.step', faces: 2 })
  const one = await b.seen('made', { project: 'p1', rel: 'a.ply' })
  assert.deepEqual([one.cad.unseen, one.cad.unseenList, one.cad.scans, one.cad.share], [[2], '2', 1, 0.5])
  assert.ok(one.cad.dots.length > 100 && one.cad.dots.every((d) => d[3] === 2 && d[2] === 0), 'the places not seen, on the scan, by their face')
  const two = await b.seen('made', { project: 'p1', rel: 'b.ply' })
  assert.deepEqual([two.cad.unseen, two.cad.scans, two.cad.dots], [[], 2, []])
  assert.equal(asked.length, 2)
  // Taken away: its files too, and the scans say nothing of it.
  const dir = path.dirname(asked[0][1].faces)
  assert.ok(fs.existsSync(dir))
  assert.equal((await call(b, 'DELETE', '/api/scanners/made/cad')).cad, null)
  assert.ok(!fs.existsSync(dir))
  assert.equal((await b.seen('made', { project: 'p1', rel: 'a.ply' })).cad, null)
  assert.equal(asked.length, 2)
  project.scans.length = 0
  b.stop()
})

test('where the markers go, asked of the service: by size, by STEP, and only with an add-on on', async () => {
  const { b, asked } = bridgeWith(async () => ({ on: 'part', dots: [{ p: [0, 0, 0], n: [0, 0, 1], up: false }], apart: 30, short: 0, findings: 0 }))
  const r = await call(b, 'POST', '/api/scanners/markers', '{"size":[200,100,50]}')
  assert.deepEqual([r.status, r.say.length, asked[0][0], asked[0][1]], [200, 2, 'planMarkers', { size: [200, 100, 50], faces: null, markerSize: 6 }])
  assert.equal((await call(b, 'PUT', '/api/scanners/markers?name=plate.step&markerMm=3', 'ISO-10303-21;')).status, 200)
  assert.equal(asked[1][1].markerSize, 3)
  assert.ok(!fs.existsSync(path.dirname(asked[1][1].faces)), 'its copy deleted')
  b.stop()
})
