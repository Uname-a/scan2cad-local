// SPDX-License-Identifier: AGPL-3.0-only
// A scan file's units: chosen, said in its header, or millimetres; a small
// part with no unit stated gets a hint, never a change. And no source file
// carries a raw control character (an escape typed as one: a regex's \b
// written as a backspace silently stopped matching once).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENGINE_UNITS, MM_PER, UNITS, chooseUnits, unitInText, unitsFromHeader, unitsHint } from '../src/units.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-units-'))
const file = (name, content) => {
  const p = path.join(tmp, name)
  fs.writeFileSync(p, content)
  return p
}
const binaryStl = (header) => {
  const b = Buffer.alloc(84)
  b.write(header.padEnd(80, '\0'), 0, 'latin1')
  return b
}

test('a unit named in text', () => {
  assert.equal(unitInText('Exported by CAD, units: inch'), 'in')
  assert.equal(unitInText('solid part (millimeters)'), 'mm')
  assert.equal(unitInText('comment units = cm'), 'cm')
  assert.equal(unitInText('Exported in Revo Scan 5'), null, '"in" as a word is not inches')
  assert.equal(unitInText(''), null)
})

test('"units in mm" is millimetres, not inches (AUDIT-2026-11-30 V4)', () => {
  assert.equal(unitInText('# Units in millimeters'), 'mm')
  assert.equal(unitInText('solid part (units in mm)'), 'mm')
  assert.equal(unitInText('units in cm'), 'cm')
  assert.equal(unitInText('units in inches'), 'in')
  assert.equal(unitInText('units: in'), 'in')
  assert.equal(unitInText('units=in'), 'in')
  assert.equal(unitInText('units in use: 3'), null)
  assert.equal(unitInText('units: mm (converted from inches)'), 'mm')
  assert.equal(unitInText('Units: m'), 'm')
})

test('feet: named as the unit, never read off the word alone (CAPTURE.md Y53)', () => {
  assert.deepEqual(['units: ft', 'Units = feet', 'units in feet', 'units: foot'].map(unitInText), ['ft', 'ft', 'ft', 'ft'])
  assert.equal(unitInText('solid table feet'), null, 'what the part is, not its unit')
  assert.equal(unitInText('units: feature size'), null)
  assert.equal(chooseUnits(file('ft.stl', binaryStl('units=ft')), null).units, 'ft')
  assert.equal(MM_PER.ft, 304.8)
  // The engine reads no feet: the pipeline opens a copy in inches.
  assert.deepEqual(UNITS.filter((u) => !ENGINE_UNITS.includes(u)), ['ft'])
})

test('headers: a binary and an ASCII STL, a PLY comment, an OBJ comment', () => {
  assert.equal(unitsFromHeader(file('a.stl', binaryStl('STL exported, units=in'))), 'in')
  assert.equal(unitsFromHeader(file('b.stl', binaryStl('Revo Scan 5 export'))), null)
  assert.equal(unitsFromHeader(file('c.stl', 'solid part millimeters\nfacet normal 0 0 1\nendsolid\n')), 'mm')
  assert.equal(unitsFromHeader(file('d.ply', 'ply\nformat ascii 1.0\ncomment units: inch\nelement vertex 0\nend_header\n')), 'in')
  assert.equal(unitsFromHeader(file('e.obj', '# Units: cm\nv 0 0 0\n')), 'cm')
})

test('the order: chosen, then the header, then millimetres; a 3MF scales itself', () => {
  const said = file('f.stl', binaryStl('units=in'))
  const silent = file('g.stl', binaryStl('scan'))
  assert.deepEqual(chooseUnits(said, 'mm'), { units: 'mm', from: 'as chosen' })
  assert.deepEqual(chooseUnits(said, null), { units: 'in', from: "the file's header" })
  assert.equal(chooseUnits(silent, null).units, 'mm')
  assert.match(chooseUnits(silent, null).from, /^assumed/)
  assert.equal(chooseUnits(file('h.3mf', 'x'), 'in').units, 'mm', 'a 3MF is scaled by Banana Scan by the unit it declares')
})

test('a tiny part read as mm because nothing was said gets an inch hint; nothing else does', () => {
  const assumed = { units: 'mm', from: 'assumed: the file does not say' }
  assert.deepEqual(unitsHint([3.5, 2, 0.5], assumed), { sizeMm: [3.5, 2, 0.5], ifInches: [88.9, 50.8, 12.7] })
  assert.equal(unitsHint([88.9, 50.8, 12.7], assumed), null, 'a normal-sized part')
  assert.equal(unitsHint([3.5, 2, 0.5], { units: 'mm', from: 'as chosen' }), null, 'mm chosen: no doubt')
  assert.equal(unitsHint([3.5, 2, 0.5], { units: 'mm', from: "the file's header" }), null, 'the header said so')
})

test('no source file carries a raw control character', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const dirs = ['server/src', 'server/public', 'server/test', 'desktop', 'scripts']
  const bad = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) {
        if (!['node_modules', 'vendor', 'build'].includes(e.name)) walk(p)
      } else if (/\.(js|cjs|mjs|html|css|json|nsh|yml)$/.test(e.name)) {
        const text = fs.readFileSync(p, 'utf8')
        if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) bad.push(path.relative(root, p))
      }
    }
  }
  for (const d of dirs) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d))
  assert.deepEqual(bad, [])
})
