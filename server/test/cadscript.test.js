// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's feature tree as FreeCAD and Fusion scripts (cadscript.js), from
// the bench's chamfered block as the built-in route left it (fixtures/
// block-tree.json: three slabs joined, two chamfers, four level parameters).
// Its FreeCAD macro was run in FreeCAD 1.1 and gave the STEP's solid exactly. And from a moulded tray (fixtures/
// tray-tree.json: drafted, rounded, hollowed, two ribs, a hole), whose macro gave its volume to 0.01 mm³ in 1.0 and 1.1.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bodyKeys, cadScripts, loopsUsed, readTree, scriptPlan, solidworksMacro } from '../src/cadscript.js'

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
  assert.match(fusion, /^STEPS = json\.loads\(/m)
  assert.match(fusion, /def run\(context\):/)
})

test('what a script cannot build is named, the rest kept', () => {
  const plan = scriptPlan({ features: [...tree.features, { id: 99, kind: 'thread', name: 'Thread M10', body: 34 }, { id: 98, kind: 'draft', name: 'Draft 1' }] })
  assert.deepEqual(plan.missed, ['Thread M10: a thread', 'Draft 1: its neutral plane is not given'])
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
  assert.match(solidworks, /^ {4}Combine "[^"]+", "(join|cut|intersect)", "b\d+", "b\d+(\|b\d+)*", False$/m)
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

const tray = JSON.parse(fs.readFileSync(new URL('./fixtures/tray-tree.json', import.meta.url), 'utf8'))

test('a moulded tray: its draft, its shell and its ribs, cut off by a copy of its outside', () => {
  const plan = scriptPlan(tray)
  assert.deepEqual(plan.missed, [])
  const by = (kind) => plan.steps.find((s) => s.kind === kind)
  const d = by('draft')
  assert.deepEqual([d.body, d.groups.length, d.groups[0].deg, d.groups[0].points.length, d.normal], ['b2', 1, 1, 4, [0, 0, 1]])
  assert.deepEqual([by('copy').body, by('copy').key], ['b2', 'b9'])
  assert.deepEqual([by('shell').thickness, by('shell').expr, by('shell').points.length], [1.6, 'wall', 1])
  // Its hole along a measured axis: a circle on it, cut both ways.
  const cut = plan.steps.find((s) => s.op === 'cut')
  assert.deepEqual([cut.name, cut.target, cut.symmetric, Number(cut.total.toFixed(3))], ['Hole 1', 'b2', true, 2.616])
  const circle = plan.steps.find((s) => s.name === cut.sketch)
  assert.deepEqual([circle.frame.normal, circle.pieces[0].r], [[0, 0, 1], 3.0035])
  // The middle is taken by both ribs: kept after the first.
  assert.deepEqual(plan.steps.filter((s) => s.op === 'intersect').map((s) => [s.body, s.tools, s.keep ?? false]), [['b6', ['b9'], true], ['b8', ['b9'], false]])
  const { freecad, fusion, solidworks } = cadScripts('tray', tray)
  assert.match(freecad, /d = o\d+\.newObject\('PartDesign::Draft', 'Lean'\)/)
  assert.match(freecad, /d\.Angle = 1\n {4}d\.Reversed = False/)
  assert.match(freecad, /bodies\["b9"\] = bodies\["b2"\]/)
  assert.match(freecad, /\.Shapes = \[bodies\.pop\("b6"\)\] \+ \[bodies\[t\] for t in \["b9"\]\]/)
  assert.match(freecad, /\.Shapes = \[bodies\.pop\("b8"\)\] \+ \[bodies\.pop\(t\) for t in \["b9"\]\]/)
  assert.match(freecad, /'Part::Thickness'/)
  assert.match(freecad, /setExpression\("Value", "-\(Parameters\.wall\)"\)/)
  assert.match(fusion, /\\"kind\\":\\"draft\\"/)
  assert.deepEqual(vbaProblems(solidworks), [])
  assert.match(solidworks, /^ {4}Lean "Shell draft", 2, [\d.]+, 1, "b2", "[-\d. |]+"$/m)
  assert.match(solidworks, /^ {4}CopyBody "Shell middle", "b2", "b9"$/m)
  assert.match(solidworks, /^ {4}Combine "Rib 1 cut off", "intersect", "b6", "b9", True$/m)
  assert.match(solidworks, /^ {4}HollowOut "Shell", 1\.6, "b2", "[-\d. ]+"$/m)
})

test('a part’s half and its mirror, and a body cut by a fitted surface', () => {
  const plane = (x) => ({ kind: 'fitted', frame: { origin: [x, 0, 0], normal: [1, 0, 0], basisU: [0, 1, 0], basisV: [0, 0, 1] } })
  const span = (lo, hi, n) => Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1))
  const [us, vs] = [span(-32, 32, 11), span(-22, 22, 9)]
  const heights = { axis: 2, us, vs, h: us.map((u) => vs.map((v) => 20 - (u * u + v * v) / 2000)), away: 1 }
  const features = [
    ...tray.features,
    { id: 60, kind: 'surface', name: 'Roof', fit: { normal: [0, 0, 1] } },
    { id: 61, kind: 'split', name: 'Top', body: 2, tools: [60], keep: 'largest', heights },
    { id: 62, kind: 'cutPlane', name: 'Half', body: 2, plane: plane(-0.2), keep: 1 },
    { id: 63, kind: 'mirror', name: 'Mirror', body: 2, plane: plane(-0.2), join: true },
  ]
  const plan = scriptPlan({ ...tray, features })
  assert.deepEqual(plan.missed, [])
  assert.deepEqual(plan.steps.slice(-4).map((s) => s.kind), ['trim', 'sketch', 'extrude', 'mirror'])
  const [trim, side, half, mirror] = plan.steps.slice(-4)
  assert.deepEqual([trim.body, trim.away, trim.surface.nu, trim.surface.nv], ['b2', 1, 11, 9])
  // The half below the plane taken away by a block well past the part.
  assert.deepEqual([half.op, half.target, half.to], ['cut', 'b2', 0])
  assert.ok(half.from < -60 && side.pieces.every((p) => Math.abs(p.a[1]) > 60 && p.a[0] === -0.2), JSON.stringify(half))
  assert.deepEqual([mirror.at, mirror.normal, mirror.key], [[-0.2, 0, 0], [1, 0, 0], null])
  const { freecad, solidworks } = cadScripts('tray', { ...tray, features })
  assert.match(freecad, /sheet\.buildFromPolesMultsKnots\(poles, \[4,1,1,1,1,1,1,1,4\], \[4,1,1,1,1,1,4\], /)
  assert.match(freecad, /'Part::Mirroring'/)
  assert.deepEqual(vbaProblems(solidworks), [])
  assert.match(solidworks, /^ {4}MirrorBody "Mirror", 0, -0\.2, "b2", ""$/m)
  assert.equal((solidworks.match(/^ {4}BeginSketch "Top section \d+", 0, /gm) ?? []).length, 11)
  assert.match(solidworks, /^ {4}TrimBy "Top", "b2", "Top" & " section ", 11, 2, 1$/m)
  // The other half kept; a mirror of its own; a plane not given.
  const other = scriptPlan({ ...tray, features: features.map((f) => (f.kind === 'cutPlane' ? { ...f, keep: -1 } : f.kind === 'mirror' ? { ...f, join: false } : f)) }).steps
  assert.deepEqual([other.at(-2).from, other.at(-1).key], [0, 'b63'])
  const none = scriptPlan({ ...tray, features: features.map((f) => (f.plane ? { ...f, plane: { kind: 'face' } } : f.kind === 'split' ? { ...f, heights: undefined } : f)) })
  assert.deepEqual(none.missed, ['Roof: a surface', 'Top: a split — the body is not cut there', 'Half: its plane is not given', 'Mirror: its plane is not given'])
})

test('the SOLIDWORKS macro extrudes along the sketch’s own normal, a cut turned round to it', () => {
  const frame = (n) => ({ origin: [0, 0, 5], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, n] })
  const steps = (n) => [{ kind: 'sketch', name: 's', frame: frame(n), pieces: [] }, { kind: 'extrude', name: 'e', key: 'b1', sketch: 's', op: 'new', symmetric: false, from: 0, to: 4, exprs: {} }]
  assert.match(solidworksMacro({ name: 'x', missed: [], parameters: [], steps: steps(1) }), /Extrude "e", "s", "new", False, 0, 0, 4, "b1"/)
  const down = solidworksMacro({ name: 'x', missed: [], parameters: [], steps: steps(-1) })
  assert.match(down, /Extrude "e", "s", "new", False, 0, -4, 0, "b1"/)
  // As the API's help has it: a cut runs against the normal, a join's bodies are all in the list, a shell's faces are marked 1.
  assert.match(down, /FeatureCut4\(d2 = 0, False, Not back, /)
  assert.match(down, /Set list\(0\) = BodyNamed\(body\)/)
  assert.match(down, /Sub HollowOut[^]*?sel\.Mark = 1[^]*?InsertFeatureShell/)
})

test('a hole along an axis across the part’s own stays a hole', () => {
  const across = scriptPlan({ ...tray, elements: tray.elements.map((e) => ({ ...e, fit: e.fit?.kind === 'cylinder' ? { ...e.fit, axis: [0.28, 0.96, 0] } : e.fit?.dir ? { ...e.fit, dir: [0.28, 0.96, 0] } : e.fit })) })
  assert.equal(across.steps.at(-1).kind, 'hole')
  assert.match(solidworksMacro({ name: 'x', ...across }), /Note "Hole 1: a hole \(the STEP has it\)"/)
})

test('a body offset for anything else is no copy; a shell or a draft without its faces is named', () => {
  const change = (fn) => scriptPlan({ ...tray, features: tray.features.map((f) => fn(structuredClone(f)) ?? f) })
  // Offset out, or past the wall, or joined: what it cuts off would be another.
  for (const fn of [(f) => (f.kind === 'offsetBody' ? { ...f, distance: 1 } : f), (f) => (f.kind === 'offsetBody' ? { ...f, distance: -3 } : f), (f) => (f.name === 'Rib 1 cut off' ? { ...f, op: 'join' } : f)]) {
    const plan = change(fn)
    assert.ok(plan.missed.includes('Shell middle: a offsetBody'), plan.missed.join())
    assert.ok(!plan.steps.some((s) => s.kind === 'copy'))
  }
  assert.ok(change((f) => (f.kind === 'shell' ? { ...f, faces: [] } : f)).missed.includes('Shell: the faces it opens are not given by place'))
  assert.ok(change((f) => (f.kind === 'draft' ? { ...f, faces: [{ kind: 'plane' }] } : f)).missed.includes('Shell draft: its faces are not given by place'))
  // Two angles, about a plane that faces down: both, as given.
  const two = change((f) => (f.kind === 'draft' ? { ...f, groups: [{ faces: f.faces.splice(2), angleDeg: -0.5 }], neutral: { frame: { ...f.neutral.frame, normal: [0, 0, -1] } } } : f))
  assert.deepEqual(two.steps.find((s) => s.kind === 'draft').groups.map((g) => [g.deg, g.points.length]), [[1, 2], [-0.5, 2]])
  const sw = solidworksMacro({ name: 'x', ...two })
  assert.match(sw, /^ {4}Lean "Shell draft", 2, [\d.]+, -1, "b2",/m)
  assert.match(sw, /^ {4}Lean "Shell draft 2", 2, [\d.]+, 0\.5, "b2",/m)
  // A roof cut to a fitted surface is left whole.
  assert.match(change((f) => (f.kind === 'draft' ? { ...f, kind: 'split', tools: [3] } : f)).missed.join(), /Shell draft: a split — the body is not cut there/)
})

test('a pattern of a body extruded from a sketch: its copies drawn in that sketch, the cut by them all', () => {
  const frame = { origin: [0, 0, 6], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
  const sq = [[0, 0], [80, 0], [80, 50], [0, 50]]
  const features = (pattern) => [
    { id: 1, kind: 'sketch', name: 'Sketch z', frame, sketch: { entities: sq.map((a, i) => ({ id: i + 1, kind: 'line', a, b: sq[(i + 1) % 4] })) } },
    { id: 2, kind: 'extrude', name: 'Body z', sketchId: 1, regions: 'largest', extent: { kind: 'distance', from: -6, to: 0 }, op: 'new' },
    { id: 3, kind: 'sketch', name: 'Hole pattern hole', frame, sketch: { entities: [{ id: 1, kind: 'circle', c: [8, 8], r: 3.3 }] } },
    { id: 4, kind: 'extrude', name: 'Hole pattern tool', sketchId: 'Hole pattern hole', regions: 'largest', extent: { kind: 'distance', from: -6, to: 0 }, op: 'new' },
    { id: 5, kind: 'pattern', name: 'Hole pattern', body: 'Hole pattern tool', ...pattern },
    { id: 6, kind: 'boolean', name: 'Hole pattern cut', op: 'cut', body: 'Body z', tool: 'Hole pattern' },
  ]
  const elements = [
    { id: 7, kind: 'line', fit: { kind: 'line', center: [8, 8, 6], dir: [1, 0, 0] } },
    { id: 8, kind: 'line', fit: { kind: 'line', center: [8, 8, 6], dir: [0, 1, 0] } },
    { id: 9, kind: 'line', fit: { kind: 'line', center: [40, 25, 6], dir: [0, 0, -1] } },
  ]
  const circles = (plan) => plan.steps.find((s) => s.name === 'Hole pattern hole').pieces.map((p) => p.uv[0].map((v) => Number(v.toFixed(6)) + 0))
  // The bench plate's 2 × 2 grid, 64 × 34.
  const grid = scriptPlan({ features: features({ mode: 'linear', axis: { kind: 'element', id: 7 }, count: 2, step: 64, axis2: { kind: 'element', id: 8 }, count2: 2, step2: 34 }), elements })
  assert.deepEqual(grid.missed, [])
  assert.deepEqual(circles(grid), [[8, 8], [72, 8], [8, 42], [72, 42]])
  assert.deepEqual(grid.steps.find((s) => s.kind === 'boolean').tools, ['b4'], 'the cut by the tool body, now every hole')
  // Round an axis square to the sketch, facing down: four even, the way the axis turns.
  const round = scriptPlan({ features: features({ mode: 'circular', axis: { kind: 'element', id: 9 }, count: 4, step: 360 }), elements })
  const c = circles(round)
  assert.equal(c.length, 4)
  assert.deepEqual(c.map(([u, v]) => Number(Math.hypot(u - 40, v - 25).toFixed(6))), [Math.hypot(32, 17), Math.hypot(32, 17), Math.hypot(32, 17), Math.hypot(32, 17)].map((v) => Number(v.toFixed(6))))
  assert.deepEqual(c[2], [72, 42], 'half a turn: the opposite side')
  // An axis that would take the copies off the sketch's plane: named, the rest kept.
  const off = scriptPlan({ features: features({ mode: 'linear', axis: { kind: 'element', id: 9 }, count: 2, step: 5 }), elements })
  assert.deepEqual(off.missed, ['Hole pattern: a pattern — its copies leave the sketch’s plane'])
  assert.equal(circles(off).length, 1)
})

test('a name with a line break stays on its comment line in all three scripts (AUDIT-2026-11-30 S1)', () => {
  const bad = 'Boss\nimport os; os.system("calc")  #'
  const lone = 'Boss\rimport os  #'
  const evil = { ...tree, features: tree.features.map((f, i) => (i === 1 ? { ...f, name: bad } : f)).concat({ id: 99, kind: 'thread', name: lone }) }
  const out = cadScripts(bad, evil)
  for (const text of [out.freecad, out.fusion, out.solidworks]) {
    for (const line of text.split(/\r\n|\n|\r/)) assert.ok(!/^\s*import os/.test(line), `a line runs the name: ${line}`)
  }
  assert.match(out.freecad, /# Boss import os; os\.system\("calc"\) {2}#/)
  assert.match(out.fusion, /# Not rebuilt here \(the STEP has them\): Boss import os {2}#/)
})

test('plane cuts across a coordinate plane, and extrudes up to planes or between two, are in the scripts (AUDIT-2026-11-30 R4)', async () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]].map((p, i, all) => ({ id: i + 1, kind: 'line', a: p, b: all[(i + 1) % 4] }))
  const sketch = { id: 1, kind: 'sketch', name: 'S', plane: { kind: 'world', axis: 'z', offset: 2 }, frame: { origin: [0, 0, 2], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }, sketch: { entities: square } }
  const elements = [{ id: 5, kind: 'plane', fit: { kind: 'plane', center: [0, 0, 6], normal: [0, 0, -1] } }, { id: 6, kind: 'plane', fit: { kind: 'plane', center: [0, 0, 6], normal: [0, 0.6, 0.8] } }]
  const sections = [{ id: 7, name: 'Top', plane: { origin: [3, 3, 12], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] } }]
  const between = (a, b) => ({ id: 2, kind: 'extrude', name: 'Slab', sketchId: 1, op: 'new', extent: { kind: 'betweenPlanes', a, b } })
  const features = [
    sketch,
    // From the XY plane at z −3 to plane element 5 moved 1 mm along its own normal (down, to z 5): −5 to 3 from the sketch at z 2.
    between({ kind: 'world', axis: 'z', offset: -3 }, { kind: 'plane', id: 5, offset: 1 }),
    // The side past x 4 cut away, as the real run's four cuts were: a coordinate plane, no frame of its own.
    { id: 3, kind: 'cutPlane', name: 'Trim', body: 2, plane: { kind: 'world', axis: 'x', offset: 4 }, keep: -1 },
    // Up to section 7 at z 12: 1 to 10 from the sketch.
    { id: 4, kind: 'extrude', name: 'Boss', sketchId: 1, op: 'join', target: 2, extent: { kind: 'toPlane', from: 1, plane: { kind: 'section', id: 7 } }, exprs: { 'extent.from': 'lift' } },
    // Across the plane through the Z axis turned 90°: the YZ plane.
    { id: 8, kind: 'mirror', name: 'Mirror', body: 2, plane: { kind: 'radial', axis: { kind: 'world', axis: 'z' }, angleDeg: 90 }, join: true },
  ]
  const plan = scriptPlan({ features, elements, sections })
  assert.deepEqual(plan.missed, [])
  const by = (name) => plan.steps.find((s) => s.name === name)
  assert.deepEqual([by('Slab').from, by('Slab').to, by('Slab').symmetric, by('Slab').op], [-5, 3, false, 'new'])
  assert.deepEqual([by('Boss').from, by('Boss').to, by('Boss').target, by('Boss').exprs], [1, 10, 'b2', { from: 'lift' }])
  const side = by('Trim side')
  assert.deepEqual([side.frame.origin, side.frame.normal], [[4, 0, 0], [1, 0, 0]])
  assert.ok(side.pieces.every((p) => p.a[0] === 4))
  assert.deepEqual([by('Trim').op, by('Trim').target, by('Trim').from > 0, by('Trim').to > 0], ['cut', 'b2', false, true])
  assert.equal(by('Trim').from, 0)
  const m = by('Mirror')
  assert.deepEqual([m.at.map((v) => Math.abs(v)), m.normal.map((v) => Math.round(v * 1e9) / 1e9 + 0)], [[0, 0, 0], [1, 0, 0]])
  const { freecad, solidworks } = cadScripts('slab', { features, elements, sections })
  assert.doesNotMatch(freecad, /Not rebuilt here/)
  assert.match(freecad, /LengthFwd = 3\n {4}o\d+\.LengthRev = 5/)
  assert.deepEqual(vbaProblems(solidworks), [])
  // Where the tree does not give enough: each said, and why.
  const off = (feature, more = {}) => scriptPlan({ features: [sketch, feature], elements, sections, ...more }).missed
  assert.deepEqual(off(between({ kind: 'world', axis: 'z', offset: 4 }, { kind: 'world', axis: 'z', offset: 4 })), ['Slab: its two planes are one'])
  assert.deepEqual(off(between({ kind: 'world', axis: 'z', offset: -3 }, { kind: 'plane', id: 6 })), ['Slab: its plane b is not parallel to its sketch'])
  assert.deepEqual(off(between({ kind: 'plane', id: 99 }, { kind: 'plane', id: 5 })), ['Slab: its plane a is not here'])
  const toZ = (from, offset) => ({ ...features[3], extent: { kind: 'toPlane', from, plane: { kind: 'world', axis: 'z', offset } } })
  assert.deepEqual(off(toZ(0, 2)), ["Boss: the plane it reaches to is its sketch's own"])
  assert.deepEqual(off(toZ(1, 3)), ['Boss: it starts on the plane it reaches to'])
  assert.deepEqual(off(toZ(3, 3)), ['Boss: the plane it reaches to lies between its sketch and where it starts'])
  assert.deepEqual(off(toZ(-3, 1)), ['Boss: the plane it reaches to lies between its sketch and where it starts'])
  // As the engine builds them since ScanRuler 0.12 (SCANRULER-0.15.md SR3; with the engine in engine.test.js): what lies
  // between two planes whichever side of them the sketch is on, and towards a plane behind the sketch, where the start
  // is then the far end and takes its expression there.
  const ends = (feature) => {
    const made = scriptPlan({ features: [sketch, feature], elements, sections })
    const step = made.steps.find((x) => x.name === feature.name)
    return [made.missed, step?.from, step?.to, step?.exprs]
  }
  assert.deepEqual(ends(between({ kind: 'world', axis: 'z', offset: 4 }, { kind: 'plane', id: 5 })), [[], 2, 4, {}])
  assert.deepEqual(ends(between({ kind: 'world', axis: 'z', offset: 2 }, { kind: 'plane', id: 5 })), [[], 0, 4, {}])
  assert.deepEqual(ends(toZ(0, 0)), [[], -2, 0, { to: 'lift' }])
  assert.deepEqual(ends(toZ(1, 0)), [[], -2, 1, { to: 'lift' }])
  assert.deepEqual(ends(toZ(-1, 5)), [[], -1, 3, { from: 'lift' }])
  assert.deepEqual(off({ ...features[2], plane: { kind: 'section', id: 99 } }), ['Trim: its plane is not given'])
  assert.deepEqual(off({ ...features[2], body: 11 }, { features: [sketch, { id: 11, kind: 'network', name: 'Grip' }, { ...features[2], body: 11 }] }), ['Grip: a network', 'Trim: the body it cuts is not here'])
  // The sections come with the tree, off the session.
  const call = async (tool) => ({ json: tool === 'reverse_feature_list' ? { features } : tool === 'session_state' ? { elements, sections: [{ ...sections[0], across: 'XY plane', chains: 2 }, { id: 9, name: 'Broken' }] } : { parameters: [] } })
  const read = await readTree(call)
  assert.deepEqual(read.sections, sections)
  assert.deepEqual(scriptPlan(read).missed, [])
})
