// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's feature tree as FreeCAD and Fusion scripts (cadscript.js), from
// the bench's chamfered block as the built-in route left it (fixtures/
// block-tree.json: three slabs joined, two chamfers, four level parameters).
// Its FreeCAD macro was run in FreeCAD 1.1 and gave the STEP's solid exactly.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bodyKeys, cadScripts, loopsUsed, scriptPlan } from '../src/cadscript.js'

const tree = JSON.parse(fs.readFileSync(new URL('./fixtures/block-tree.json', import.meta.url), 'utf8'))

test('a slab sketch keeps the loops its extrude picks and their holes, not a stray fitted piece', () => {
  const sk = tree.features.find((f) => f.name === 'Sketch z level 1')
  const keep = loopsUsed(tree.features).get(sk.id)
  assert.deepEqual([...keep].sort((a, b) => a - b), [2, 3, 4, 5, 10, 11])
})

test('bodies by number or by name: a boolean stands for the body it was made on', () => {
  const key = bodyKeys([
    { id: 4, kind: 'extrude', name: 'Body X' },
    { id: 9, kind: 'boolean', name: 'Joined', body: 4 },
  ])
  assert.equal(key(4), 'b4')
  assert.equal(key('Body X'), 'b4')
  assert.equal(key('Joined'), 'b4')
  assert.equal(key([7, 8]), 'b7')
})

test('the block: every step scripted, the slabs\' lengths bound to their level parameters', () => {
  const plan = scriptPlan(tree)
  assert.deepEqual(plan.missed, [])
  assert.deepEqual(
    plan.steps.map((s) => s.kind),
    ['sketch', 'extrude', 'sketch', 'extrude', 'sketch', 'extrude', 'boolean', 'chamfer', 'chamfer'],
  )
  const { freecad, fusion } = cadScripts('block', tree)
  assert.match(freecad, /sheet\.setAlias\('B2', "z_level_2"\)/)
  assert.match(freecad, /setExpression\("LengthFwd", "Parameters\.z_level_2 - 4\.18/)
  assert.match(freecad, /Part::Chamfer/)
  assert.doesNotMatch(freecad, /Not rebuilt here/)
  assert.match(fusion, /^STEPS = \[/m)
  assert.match(fusion, /def run\(context\):/)
})

test('what a script cannot build is named, the rest kept', () => {
  const plan = scriptPlan({ features: [...tree.features, { id: 99, kind: 'thread', name: 'Thread M10', body: 34 }, { id: 98, kind: 'draft', name: 'Draft 1' }] })
  assert.deepEqual(plan.missed, ['Thread M10: a thread', 'Draft 1: a draft'])
  assert.match(cadScripts('block', { features: [...tree.features, { id: 99, kind: 'thread', name: 'Thread M10' }] }).freecad, /# Not rebuilt here \(the STEP has them\): Thread M10: a thread\./)
})
