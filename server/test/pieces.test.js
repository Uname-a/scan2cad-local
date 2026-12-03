// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part scanned in pieces (pieces.js): the largest piece opened, the others
// placed on it and merged through the engine's Merge scans; one that cannot
// be placed left out and said so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describePieces, mergePieces, piecesOf } from '../src/pieces.js'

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
