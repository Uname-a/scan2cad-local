// SPDX-License-Identifier: AGPL-3.0-only
// A part scanned in pieces (pieces.js): the largest piece opened, the others
// placed on it and merged through the engine's Merge scans; one that cannot
// be placed left out and said so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describePieces, mergePieces, piecesOf } from '../src/pieces.js'
import { checkPiecePairs } from '../src/pieces.js'
import { JobStore } from '../src/jobs.js'
import { importScans, readState, setPoses, writeState } from '../src/cloud/clean.js'
import { scansIn } from '../src/cloud/cleanjobs.js'
import { poseOf } from '../bench/rawclouds.js'

test('the pieces: one file each (the richest format), no CAD, the largest first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-pieces-'))
  try {
    const file = (name, bytes) => {
      const f = path.join(dir, name)
      fs.writeFileSync(f, Buffer.alloc(bytes))
      return f
    }
    const top = file('top.ply', 300)
    const topStl = file('top.stl', 900)
    const under = file('underside.stl', 500)
    const cad = file('part.step', 5000)
    // As classifyInputs ranks them: 3MF, PLY, OBJ, STL, STEP.
    const pieces = piecesOf([top, topStl, under, cad])
    assert.deepEqual(pieces, [under, top])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

/** An engine that answers the merge tools, refusing to place `unplaceable`. */
function engine(unplaceable = new Set()) {
  const calls = []
  let open = null
  const call = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'mesh_merge_open') {
      open = path.basename(args.path)
      return { json: { other: { name: open } } }
    }
    if (tool === 'mesh_merge_place') {
      if (unplaceable.has(open)) throw Object.assign(new Error('The other scan could not be placed on this one by itself — too little of the two looks alike. Pick three points on each that are the same place.'), { code: 'failed' })
      return { json: { placement: { source: 'auto', overlap: 0.42, rms: 0.031, gate: 0.5, ambiguous: open === 'side.stl' } } }
    }
    if (tool === 'mesh_merge') return { json: { report: { added: 1000, doubled: 400 } } }
    return { json: {} }
  }
  const tryCall = async (tool, args) => call(tool, args).catch(() => null)
  return { calls, call, tryCall }
}

test('each other piece opened in its units, placed, merged less what it doubles; the merge taken into use', async () => {
  const e = engine()
  const done = await mergePieces({ others: ['/scans/underside.stl', '/scans/side.stl'], unitsOf: () => ({ units: 'mm' }), call: e.call, tryCall: e.tryCall, log: () => {} })
  assert.deepEqual(
    e.calls.map(([t]) => t),
    ['mesh_merge_open', 'mesh_merge_place', 'mesh_merge', 'mesh_merge_open', 'mesh_merge_place', 'mesh_merge', 'mesh_use_edited'],
  )
  assert.deepEqual(e.calls[0][1], { path: '/scans/underside.stl', units: 'mm' })
  assert.deepEqual(e.calls[2][1], { dropDoubled: true })
  assert.deepEqual(done[0], { file: 'underside.stl', merged: true, source: 'auto', overlap: 0.42, rms: 0.031, ambiguous: false, added: 1000, doubled: 400 })
  const told = describePieces(done)
  assert.match(told.prep.step, /merged 2 more scans of the part into this one: underside\.stl \(42 % on it, 0\.031 mm RMS\), side\.stl/)
  // side.stl placed, but another placement fitted nearly as well.
  assert.equal(told.warnings.length, 1)
  assert.match(told.warnings[0], /side\.stl was merged, but another placement/)
})

test('a piece in units the engine does not read is given to it as what it was made into', async () => {
  const e = engine()
  const opened = async (file, units) => (units === 'ft' ? { path: `/scans/in-${file.split('/').pop()}`, units: 'in' } : { path: file, units })
  await mergePieces({ others: ['/scans/underside.stl', '/scans/side.stl'], unitsOf: (f) => ({ units: f.includes('side.stl') && !f.includes('under') ? 'mm' : 'ft' }), opened, call: e.call, tryCall: e.tryCall, log: () => {} })
  assert.deepEqual(e.calls.filter(([t]) => t === 'mesh_merge_open').map(([, a]) => a), [{ path: '/scans/in-underside.stl', units: 'in' }, { path: '/scans/side.stl', units: 'mm' }])
})

test('a cleaned copy of a piece is told by the piece’s own name, and its pairs found by it', async () => {
  const e = engine()
  const asked = []
  const own = new Map([['underside.stl', 'underside.ply']])
  const done = await mergePieces({
    others: ['/job/s2c-cleaned-pieces/1/underside.stl'],
    unitsOf: () => ({ units: 'mm' }),
    nameOf: (f) => own.get(path.basename(f)) ?? path.basename(f),
    pairsOf: (name) => {
      asked.push(name)
      return null
    },
    call: e.call,
    tryCall: e.tryCall,
    log: () => {},
  })
  assert.deepEqual(asked, ['underside.ply'])
  assert.equal(done[0].file, 'underside.ply')
  assert.equal(e.calls[0][1].path, '/job/s2c-cleaned-pieces/1/underside.stl')
})

test('a piece that cannot be placed is let go and said so; nothing to take into use when none merged', async () => {
  const e = engine(new Set(['underside.stl']))
  const done = await mergePieces({ others: ['/scans/underside.stl'], unitsOf: () => ({ units: 'in' }), call: e.call, tryCall: e.tryCall, log: () => {} })
  assert.deepEqual(
    e.calls.map(([t]) => t),
    ['mesh_merge_open', 'mesh_merge_place', 'mesh_merge_clear'],
  )
  assert.equal(e.calls[0][1].units, 'in')
  assert.equal(done[0].merged, false)
  const told = describePieces(done)
  assert.equal(told.prep, null)
  assert.match(told.warnings[0], /^underside\.stl was not merged \(The other scan could not be placed .* looks alike\.\)\. The part is modelled without/)
  assert.doesNotMatch(told.warnings[0], /Pick three points/)
})

test('an engine without Merge scans: the piece left out, the part modelled from the rest', async () => {
  const e = engine()
  const call = async (tool, args) => {
    if (tool === 'mesh_merge_open') throw Object.assign(new Error('Unknown tool mesh_merge_open.'), { code: 'unknown_tool' })
    return e.call(tool, args)
  }
  const done = await mergePieces({ others: ['/scans/underside.stl'], unitsOf: () => ({ units: 'mm' }), call, tryCall: e.tryCall, log: () => {} })
  assert.deepEqual(done, [{ file: 'underside.stl', merged: false, why: 'Unknown tool mesh_merge_open.' }])
  assert.match(describePieces(done).warnings[0], /^underside\.stl was not merged \(Unknown tool mesh_merge_open\.\)/)
})

test('a cancelled run stops at once', async () => {
  const e = engine()
  const call = async (tool, args) => {
    if (tool === 'mesh_merge_place') throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
    return e.call(tool, args)
  }
  await assert.rejects(mergePieces({ others: ['/a.stl'], unitsOf: () => ({ units: 'mm' }), call, tryCall: e.tryCall, log: () => {} }), /cancelled/)
})

test('pieces placed in a cleanup come back to the part as pairs that place them so (K54)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-placepieces-'))
  try {
    // A box 60 × 40 × 20 mm: its top half one piece, its bottom half the other, each in its own file's frame. The
    // under piece's file holds the points moved by P⁻¹: P places it on the top.
    const P = poseOf([170, 15, 40], [30, -12, 8])
    const apply = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r])
    const inv = (m) => {
      const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0]
      return [...r, ...[0, 1, 2].map((a) => -(r[a] * m[12] + r[4 + a] * m[13] + r[8 + a] * m[14])), 1]
    }
    const times = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[4 * k + (i % 4)] * b[4 * Math.floor(i / 4) + k], 0))
    let seed = 7
    const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    const half = (n, top) => {
      const P3 = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        const face = Math.floor(r() * 5)
        const u = r()
        const v = r()
        const z = top ? 10 + 10 * v : 10 * v
        const p = face === 0 ? [60 * u, 40 * v, top ? 20 : 0] : face === 1 ? [0, 40 * u, z] : face === 2 ? [60, 40 * u, z] : face === 3 ? [60 * u, 0, z] : [60 * u, 40, z]
        P3.set(p, 3 * i)
      }
      return P3
    }
    const top = half(3000, true)
    const under = half(2000, false)
    const Pi = inv(P)
    for (let i = 0; i < 2000; i++) under.set(apply(Pi, under.subarray(3 * i, 3 * i + 3)), 3 * i)
    const settings = { get: () => ({ calibration: { list: [{ id: 'cal', name: 'cal', apply: 'axes', axes: { factors: [1.01, 1, 0.99] } }] } }) }
    const store = new JobStore({
      dir: path.join(dir, 'jobs'),
      engine: {},
      settings,
      runners: {
        run: async () => ({ status: 'done', warnings: [] }),
        clean: async (spec) => {
          writeState(spec.dir, { ...readState(spec.dir), scans: importScans(spec.dir, scansIn(path.join(spec.dir, 'input'))) })
          return { status: 'done', warnings: [] }
        },
      },
    })
    const part = store.create({ name: 'box', pieces: true, calibration: 'cal' })
    // As meshes, as a run takes pieces: a small triangle at each point.
    const stl = (file, P3, n) => {
      const out = ['solid piece']
      for (let i = 0; i < n; i++) {
        const [x, y, z] = P3.subarray(3 * i, 3 * i + 3)
        out.push('facet normal 0 0 1', 'outer loop', `vertex ${x} ${y} ${z}`, `vertex ${x + 0.1} ${y} ${z}`, `vertex ${x} ${y + 0.1} ${z}`, 'endloop', 'endfacet')
      }
      fs.writeFileSync(path.join(store.dirOf(part.id), 'input', file), `${out.join('\n')}\nendsolid piece\n`)
    }
    stl('top.stl', top, 3000)
    stl('under.stl', under, 2000)
    assert.throws(() => store.placePieces(store.create({ name: 'one', pieces: false }).id), /not dropped as pieces/)
    const c = store.placePieces(part.id)
    for (let i = 0; i < 200 && ['queued', 'running'].includes(store.get(c.id).status); i++) await new Promise((ok) => setTimeout(ok, 10))
    assert.deepEqual(store.get(c.id).piecesFor, { job: part.id, name: 'box', first: 'top.stl' })
    assert.equal(store.placePieces(part.id).id, c.id)
    // Placed in the cleanup, the first moved too: what counts is where the under piece lies on the top.
    const Q = poseOf([5, -10, 30], [100, 50, -20])
    const cDir = store.dirOf(c.id)
    const state = readState(cDir)
    assert.deepEqual(state.scans.map((x) => x.name), ['top.stl', 'under.stl'])
    writeState(cDir, setPoses(state, { 0: Q, 1: times(Q, P) }))
    const back = store.piecesToPart(c.id)
    assert.deepEqual(back.pieces, [{ name: 'under.stl', moved: true }])
    const pairs = store.get(part.id).piecePairs['under.stl']
    assert.equal(pairs.length, 4)
    assert.deepEqual(checkPiecePairs({ 'under.stl': pairs }), { 'under.stl': pairs })
    // Each pair: a point of the under piece and where P puts it, both stretched by the calibration as the run does.
    const k = [1.01, 1, 0.99]
    for (const { other, mesh } of pairs) {
      const placed = apply(P, other.map((v, a) => v / k[a])).map((v, a) => v * k[a])
      assert.ok(Math.hypot(...placed.map((v, a) => v - mesh[a])) < 1e-3, `${placed} against ${mesh}`)
    }
    // Spread over the piece, not along a line: the four span more than 30 mm each way.
    const spread = [0, 1, 2].map((a) => Math.max(...pairs.map((q) => q.other[a])) - Math.min(...pairs.map((q) => q.other[a])))
    assert.ok(spread.filter((d) => d > 15).length >= 2, `spread ${spread}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
