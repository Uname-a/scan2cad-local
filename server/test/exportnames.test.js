// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Export choices (AUDIT F14): the files' naming pattern and the STL in inches.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dropRenamed, outputBase, stepSchema, stlInches } from '../src/exportnames.js'
import { DEFAULTS, checkValues } from '../src/settings.js'

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-names-'))
const job = { id: '20261117-101500-abc123', name: 'Bracket left.stl', preset: 'Alu 6061' }

test('the naming pattern: the part, the day it was added, the job, its preset; safe as a file name', () => {
  assert.equal(outputBase('{name}', job, 'Bracket_left'), 'Bracket_left', 'the default: as before')
  assert.equal(outputBase('', job, 'Bracket_left'), 'Bracket_left')
  assert.equal(outputBase('{date}_{name}', job, 'x'), '2026-11-17_Bracket_left')
  assert.equal(outputBase('{preset}-{name}-{id}', job, 'x'), 'Alu_6061-Bracket_left-20261117-101500-abc123')
  assert.equal(outputBase('{name} rev.2', job, 'x'), 'Bracket_left_rev.2')
  assert.equal(outputBase('{preset}_{name}', { ...job, preset: null }, 'x'), 'Bracket_left', 'no preset: no stray separator')
  assert.equal(outputBase('{nope}<>{name}', job, 'x'), 'nope_Bracket_left', 'an unknown word stays as text')
  assert.equal(outputBase('{preset}', { ...job, preset: null }, 'fallback'), 'fallback', 'left empty: the part name')
  // The preset read from the job's record when the run's spec does not carry it.
  const dir = scratch()
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ preset: 'Cast' }))
  assert.equal(outputBase('{preset}_{name}', { id: job.id, name: 'hub.stl', dir }, 'x'), 'Cast_hub')
})

test('a pattern never gives back a name Windows keeps for a device (AUDIT-2026-11-30 S15)', () => {
  const nul = { ...job, name: 'nul.stl', preset: null }
  assert.equal(outputBase('{name}_{preset}', nul, 'nul_'), 'nul_')
  assert.equal(outputBase('{name}', nul, 'nul_'), 'nul_', 'the default is the part name as made safe before')
  assert.equal(outputBase('{preset}', { ...job, preset: 'COM1' }, 'x'), 'COM1_')
  assert.equal(outputBase('{preset}.{name}', { ...job, preset: 'aux' }, 'x'), 'aux_.Bracket_left')
  assert.equal(outputBase('{name}_{preset}', { ...job, name: 'console.stl', preset: null }, 'x'), 'console', 'only the whole stem')
  assert.equal(outputBase('{name}_v2', nul, 'x'), 'nul_v2')
})

/** A binary STL of these triangles: [[nx,ny,nz, x1,y1,z1, x2,y2,z2, x3,y3,z3], …]. */
function stl(tris) {
  const b = Buffer.alloc(84 + 50 * tris.length)
  b.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((v, k) => b.writeFloatLE(v, 84 + 50 * i + 4 * k)))
  return b
}

test('the STL in inches: every vertex / 25.4, normals as they are; a text STL is not taken', () => {
  const dir = scratch()
  const mm = path.join(dir, 'part.stl')
  fs.writeFileSync(mm, stl([[0, 0, 1, 0, 0, 0, 25.4, 0, 0, 0, 50.8, 0]]))
  const r = stlInches(mm, path.join(dir, 'part_inches.stl'))
  assert.deepEqual(r, { file: 'part_inches.stl', triangles: 1 })
  const b = fs.readFileSync(path.join(dir, 'part_inches.stl'))
  const f = (k) => Math.round(b.readFloatLE(84 + 4 * k) * 1e6) / 1e6
  assert.deepEqual([f(2), f(6), f(10)], [1, 1, 2])
  assert.match(b.toString('latin1', 0, 80), /inches/)
  fs.writeFileSync(mm, 'solid part\nendsolid part\n')
  assert.equal(stlInches(mm, path.join(dir, 'x.stl')), null)
})

test('files of an earlier name go when the pattern changed; the new ones and other files stay', () => {
  const dir = scratch()
  for (const f of ['old.step', 'old.stl', 'new.step', 'new.stl', 'part_REPORT.md']) fs.writeFileSync(path.join(dir, f), 'x')
  dropRenamed(dir, ['old.step', 'old.stl', 'new.stl', null, '../outside.txt'], ['new.step', 'new.stl', false])
  assert.deepEqual(fs.readdirSync(dir).sort(), ['new.step', 'new.stl', 'part_REPORT.md'])
})

test('the STEP is AP214 unless AP242 is asked for; a setting that is neither is AP214', () => {
  assert.deepEqual([stepSchema('AP242'), stepSchema('AP214'), stepSchema(undefined)], [{ schema: 'AP242' }, {}, {}])
  const kept = (v) => checkValues({ ...structuredClone(DEFAULTS), pipeline: { ...DEFAULTS.pipeline, stepSchema: v } }).pipeline.stepSchema
  assert.deepEqual(['AP242', 'AP203', 5].map(kept), ['AP242', 'AP214', 'AP214'])
})
