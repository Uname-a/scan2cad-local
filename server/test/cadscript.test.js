// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's feature tree as FreeCAD and Fusion scripts (cadscript.js), from
// the bench's chamfered block as the built-in route left it (fixtures/
// block-tree.json: three slabs joined, two chamfers, four level parameters).
// Its FreeCAD macro was run in FreeCAD 1.1 and gave the STEP's solid exactly.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bodyKeys, cadScripts, loopsUsed, scriptPlan, solidworksMacro } from '../src/cadscript.js'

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

// ---- SOLIDWORKS (D1): the VBA module's shape, as far as can be checked without SOLIDWORKS.

/** VBA blocks closed in order (Sub/Function, multi-line If, For, Do, With), no line past VBA's 1023 characters. */
function vbaProblems(text) {
  const out = []
  const stack = []
  const seen = { proc: false }
  text.split('\r\n').forEach((raw, i) => {
    if (raw.length > 1023) out.push(`line ${i + 1} is ${raw.length} characters`)
    const l = raw.replace(/"([^"]|"")*"/g, '""').replace(/'.*$/, '').trim()
    if (!l) return
    const open = (k) => stack.push([k, i + 1])
    const close = (k) => {
      const top = stack.pop()
      if (!top || top[0] !== k) out.push(`line ${i + 1}: ${k} closes ${top ? `${top[0]} of line ${top[1]}` : 'nothing'}`)
    }
    // Module-level declarations only before the first procedure, as VBA takes them.
    if (!stack.length && /^(Dim|Const|Public|Private|Option) /.test(l) && seen.proc) out.push(`line ${i + 1}: a declaration after the first procedure`)
    if (/^(Sub|Function) \w+\(/.test(l)) seen.proc = true
    if (/^(Sub|Function) \w+\(/.test(l)) open(l.split(' ')[0])
    else if (/^End (Sub|Function)$/.test(l)) close(l.split(' ')[1])
    else if (/^If .* Then$/.test(l)) open('If')
    else if (/^End If$/.test(l)) close('If')
    else if (/^For /.test(l)) open('For')
    else if (/^Next\b/.test(l)) close('For')
    else if (/^Do\b/.test(l)) open('Do')
    else if (/^Loop\b/.test(l)) close('Do')
  })
  for (const [k, line] of stack) out.push(`${k} of line ${line} never closed`)
  return out
}

test('the block as a SOLIDWORKS macro: a Sub a step, its sketches on offset planes, nothing left open', () => {
  const { solidworks } = cadScripts('block "A"', tree)
  assert.deepEqual(vbaProblems(solidworks), [])
  assert.match(solidworks, /^' block "A": the part's feature tree, written by Scan2CAD Local for SOLIDWORKS\.\r\n/)
  assert.match(solidworks, /\r\nOption Explicit\r\n/)
  assert.match(solidworks, /\r\nSub main\(\)\r\n {4}If Not StartPart\(\) Then Exit Sub\r\n/)
  // Nine steps, each a Sub of its own, each called and checked.
  assert.equal((solidworks.match(/^Sub Step\d+\(\)$/gm) ?? []).length, 9)
  assert.equal((solidworks.match(/^ {4}StepErr = "": Step\d+: Check "/gm) ?? []).length, 9)
  // The first sketch: square to Z, 4.18 mm up, its lines and holes in mm.
  assert.match(solidworks, /BeginSketch "Sketch z level 1", 2, 4\.1832528114/)
  assert.match(solidworks, /^ {4}Ln -25\.162736258, -15\.1715947874, 4\.1832528114, -25\.162736258, 14\.8284052126, 4\.1832528114$/m)
  // The stray fitted line that closes no loop is left out, as in the other scripts.
  assert.doesNotMatch(solidworks, /Ln -0\.0825714071/)
  assert.match(solidworks, /^Option Explicit\r\n' SOLIDWORKS' API works in metres[^\r]*\r\nConst MM As Double = 0\.001\r\n/m)
  assert.match(solidworks, /^ {4}Ci -14\.163955394, -0\.1717898346, 4\.1832528114, 3\.295$/m)
  assert.match(solidworks, /^ {4}Extrude "[^"]+", "Sketch z level 1", "new", (True|False), /m)
  assert.match(solidworks, /^ {4}Combine "[^"]+", "(join|cut|intersect)", "b\d+", "b\d+(\|b\d+)*"$/m)
  assert.match(solidworks, /^ {4}BevelEdges "[^"]+", [\d.]+, "[-\d. |]+"$/m)
  // The name's quote doubled, as VBA writes one.
  assert.match(solidworks, /Finish "block ""A"""/)
  assert.doesNotMatch(solidworks, /\n(?<!\r\n)/, 'every line ends CRLF')
})

test('the SOLIDWORKS macro names what it leaves out, and its parameters as equations', () => {
  const plan = scriptPlan(tree)
  const steps = [...plan.steps, { kind: 'hole', name: 'Hole 1', body: 'b34', from: 'axis', at: [0, 0, 0], dir: [0, 0, 1], r: 2, depth: 5 }]
  const sw = cadScripts('x', { ...tree, features: [...tree.features, { id: 99, kind: 'thread', name: 'Thread M10' }] }).solidworks
  assert.match(sw, /^ {4}Note "Thread M10: a thread"$/m)
  const withHole = solidworksMacro({ name: 'x', steps, missed: [], parameters: [{ name: 't', expression: '6' }, { name: 'h', expression: 't*2' }, { name: 'bad name', expression: '1' }] })
  assert.match(withHole, /^ {4}Note "Hole 1: a hole \(the STEP has it\)"$/m)
  assert.match(withHole, /^ {4}AddGlobal "t", "6mm"$/m)
  assert.match(withHole, /^ {4}AddGlobal "h", """t""\*2"$/m)
  assert.match(withHole, /^ {4}Note "parameter bad name: not a name SOLIDWORKS takes"$/m)
  assert.deepEqual(vbaProblems(withHole), [])
})
