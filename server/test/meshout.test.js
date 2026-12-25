// SPDX-License-Identifier: AGPL-3.0-only
// The STL written as finely as its mesh closes (meshout.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RESOLUTIONS, FINER_TRIANGLES, exportClosed } from '../src/meshout.js'

// The file holds the resolution it was written at; the kernel refuses some, and does not answer others.
const go = async (closes, { refuses = [], silent = [], triangles = 1000 } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meshout-'))
  const file = path.join(dir, 'x.stl')
  const written = []
  const said = []
  const write = async (r) => {
    if (refuses.includes(r)) throw new Error(`${r} refused`)
    if (silent.includes(r)) throw new Error(`Mesh export failed: CAD kernel worker did not answer the "reference" request in 300 s; it was let go.`)
    written.push(r)
    fs.writeFileSync(file, r)
  }
  const check = async (f) => {
    const r = fs.readFileSync(f, 'utf8')
    return { manifold: closes.includes(r), triangles: r === 'normal' ? triangles : triangles * 4 }
  }
  try {
    const got = await exportClosed({ file, write, check, log: (m) => said.push(m) })
    return { got, written, said, left: fs.readFileSync(file, 'utf8'), files: fs.readdirSync(dir) }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('a closed mesh is written once, as ever', async () => {
  assert.deepEqual(await go(['normal']), { got: { resolution: 'normal', stalled: null }, written: ['normal'], said: [], left: 'normal', files: ['x.stl'] })
})

test('an open one is written again, as finely as it closes at, and that is said', async () => {
  const r = await go(['finest', 'draft'])
  assert.deepEqual([r.got.resolution, r.written, r.left, r.files], ['finest', ['normal', 'fine', 'finest'], 'finest', ['x.stl']])
  assert.match(r.said[0], /finest resolution: at normal and fine its mesh was open/)
  // One the engine refuses is passed over.
  assert.equal((await go(['finest'], { refuses: ['fine'] })).got.resolution, 'finest')
})

test('one that closes at none is put back at the usual resolution from its copy, with no request more', async () => {
  const r = await go([])
  assert.deepEqual([r.got, r.left, r.written, r.files], [{ resolution: 'normal', stalled: null }, 'normal', RESOLUTIONS, ['x.stl']])
  assert.match(r.said[0], /open at every resolution tried/)
})

test('the usual one refused is the export failing', async () => {
  await assert.rejects(go(['fine'], { refuses: ['normal'] }), /normal refused/)
})

test('the first resolution the kernel does not answer ends the trying, and the usual STL is kept (Mesh 1129_1)', async () => {
  const r = await go([], { silent: ['fine', 'finest', 'draft'] })
  assert.deepEqual([r.got, r.written, r.left, r.files], [{ resolution: 'normal', stalled: 'fine' }, ['normal'], 'normal', ['x.stl']])
  assert.match(r.said.at(-1), /did not answer the STL at the fine resolution: the STL is the normal one, open/)
  // Past one that was written open: the usual file is put back.
  const later = await go([], { silent: ['draft'] })
  assert.deepEqual([later.got.stalled, later.written, later.left], ['draft', ['normal', 'fine', 'finest'], 'normal'])
})

test('an open mesh already huge is not written finer: draft alone is tried', async () => {
  const r = await go(['fine', 'draft'], { triangles: FINER_TRIANGLES + 1 })
  assert.deepEqual([r.got.resolution, r.written, r.left], ['draft', ['normal', 'draft'], 'draft'])
  assert.match(r.said[0], /open at 300001 triangles: the finer resolutions are not tried/)
  // Huge only at the next: the finest is some five times that.
  const next = await go(['draft'], { triangles: FINER_TRIANGLES / 2 })
  assert.deepEqual([next.got.resolution, next.written], ['draft', ['normal', 'fine', 'draft']])
  assert.match(next.said[0], /open at 600000 triangles: the finer resolutions are not tried/)
})
