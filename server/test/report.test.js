// SPDX-License-Identifier: AGPL-3.0-only
// The report says what it prints in one voice: the cost in its currency, a moulded part not also called sheet metal (report.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { builtMoulded, renderReport } from '../src/report.js'

const base = {
  name: 'bracket.stl',
  status: 'done',
  route: 'agent',
  tolerance: { T: 0.1, why: "the ideal ±0.1 mm; the scan's scatter (3 σ = 0.02 mm) needs no more; sheet metal, 1.3 mm gauge" },
  review: { withinT: 88.9 },
  qa: { rims: 0, sheet: 1.305, notes: ['Sheet metal: two skins 1.31 mm apart over 93 % of the area (p5–p95 1.12–1.53 mm).'] },
  warnings: [],
  prep: [],
}

test('the model’s cost is in dollars, the whole run’s and each model’s (AUDIT-2026-11-30 V12)', () => {
  const usage = { turns: 64, input: 4750000, output: 60000, cost: 1.3144, costKnown: true, byModel: { a: { turns: 63, input: 1, output: 1, cost: 1.29, costKnown: true }, b: { turns: 1, input: 1, output: 1, cost: 0.0244, costKnown: true } } }
  const md = renderReport({ ...base, agent: { model: 'a', usage, finish: {} } })
  assert.match(md, /\| Model use \| 64 turns, 4750000 in \/ 60000 out tokens, \$1\.31 \|/)
  assert.match(md, /\| — a \| 63 turns, 1 in \/ 1 out tokens, \$1\.29 \|/)
  assert.match(md, /\| — b \| .*, \$0\.02 \|/)
  // A cost not known is not printed at all.
  assert.doesNotMatch(renderReport({ ...base, agent: { model: 'a', usage: { ...usage, costKnown: false, byModel: {} }, finish: {} } }), /\$1\.31/)
})

test('a place off the scan is said in words, by the side the scan lies on, as the inspection PDF says it (STUDIO.md W45)', () => {
  const at = { mm3: 1, maxDepth: 0.3, at: [1, 2, 3] }
  const places = [{ n: 1, kind: 'off', mean: 0.2, ...at }, { n: 2, kind: 'off', mean: -0.2, ...at }, { n: 3, kind: 'excess', ...at }]
  const kinds = (more) => [...renderReport({ ...base, ...more, review: { ...base.review, places } }).matchAll(/^\| \d \| ([^|]+) \| 1 \|/gm)].map((m) => m[1])
  assert.deepEqual(kinds(), ['Material missing', 'Material extra', 'Material extra'])
  assert.deepEqual(kinds({ inspect: { reference: 'a.step', fit: null } }), ['Beyond the CAD part', 'Short of the CAD part', 'Short of the CAD part'])
})

test('a part built moulded is not also called sheet metal by the scan check (AUDIT-2026-11-30 R5)', () => {
  // As the fridge bracket's run had it: the scan check's two skins, the model's moulded part.
  const r = { ...base, agent: { model: 'm', finish: { archetype: 'injection-moulded bracket', summary: 'A moulded bracket.' } } }
  assert.equal(builtMoulded(r), true)
  const md = renderReport(r)
  assert.doesNotMatch(md, /sheet gauge/)
  assert.match(md, /\| Tolerance T \| ±0\.1 mm \(.*needs no more; walls 1\.3 mm thick \(built as a moulded part, not sheet metal\)\) \|/)
  assert.match(md, /- Open rims: 0 · walls 1\.305 mm thick \(built as a moulded part, not sheet metal\)/)
  assert.match(md, /- Sheet metal: two skins 1\.31 mm apart .* \(built as a moulded part: the two skins are its walls\)/)
  // The built-in route's moulded shell says the same.
  assert.equal(builtMoulded({ ...base, profile: { moulded: { wall: 1.3 } } }), true)
  // And its solid moulded part (leaningsolid.js), which says how it was made.
  const solid = { ...base, profile: { options: [], kept: 'Moulded solid', leaning: { axis: 'z', words: 'pulled along Z, drafted 2°: a base, 1 boss; R1 ×12' } } }
  assert.equal(builtMoulded(solid), true)
  assert.match(renderReport(solid), /Moulded, a solid: pulled along Z, drafted 2°: a base, 1 boss; R1 ×12\./)
  // Built the same way, its walls upright: not moulded, nor said to be.
  const upright = { ...solid, profile: { ...solid.profile, leaning: { axis: 'z', words: 'along Z: a base, 1 boss; R1 ×12', draftDeg: [] } } }
  assert.equal(builtMoulded(upright), false)
  assert.match(renderReport(upright), /A solid, its walls upright: along Z: a base, 1 boss; R1 ×12\..*edges rounded last: the rounds and the levels are each a number/)
  // A part built as sheet metal, or with nothing said, keeps the scan check's words.
  for (const archetype of ['bent sheet-metal bracket', 'bracket', undefined]) {
    const s = { ...base, agent: { model: 'm', finish: { archetype } } }
    assert.equal(builtMoulded(s), false, String(archetype))
    const text = renderReport(s)
    assert.match(text, /sheet gauge 1\.305 mm/)
    assert.match(text, /needs no more; sheet metal, 1\.3 mm gauge\)/)
    assert.doesNotMatch(text, /built as a moulded part/)
  }
  assert.equal(builtMoulded({ agent: { finish: { archetype: 'die-cast housing' } } }), true)
  assert.equal(builtMoulded({ agent: { finish: { archetype: 'molded cover' } } }), true)
})

test('a scan whose mesh was edited in Studio is said so, and that the part is not measured against it (PARITY.md X34)', () => {
  const md = renderReport({ ...base, meshEdited: { edits: ['Remove islands: up to 2 mm'], at: 'then' } })
  assert.match(md, /\| Mesh edited in Studio \| Remove islands: up to 2 mm\. For modelling only: the part is measured against the scan as opened \|/)
  assert.doesNotMatch(renderReport(base), /as opened/)
})

test('a part the built-in route made after the model left no solid: the model’s summary and figures not given as the part’s', () => {
  const finish = { status: 'not_done', summary: 'Added extrusion for main body.', withinT: 95.3, tolerance: 0.15 }
  const md = renderReport({ ...base, route: 'agent+profile', agent: { model: 'q', finish } })
  assert.match(md, /The AI model left no closed solid, so the part was built by the built-in route below\. The model's own summary, not borne out by the part: "Added extrusion for main body\."/)
  assert.doesNotMatch(md, /model reported/)
  // The model's own part keeps both.
  const own = renderReport({ ...base, agent: { model: 'q', finish } })
  assert.match(own, /model reported 95\.3 % within its own ±0\.15 mm/)
  assert.match(own, /\nAdded extrusion for main body\.\n/)
})

test('the built-in part kept over the model’s worse one: said, the model’s summary and figures not given as the part’s', () => {
  const finish = { status: 'not_done', summary: 'Added bosses.', withinT: 82, tolerance: 0.15 }
  const md = renderReport({ ...base, seedKept: { model: 80.2, seed: 94.1 }, agent: { model: 'q', finish } })
  assert.match(md, /The AI model's part fitted the scan less well \(80\.2 % against 94\.1 %\), so the built-in route's part it started from is kept\. The model's own summary, not borne out by the part: "Added bosses\."/)
  assert.doesNotMatch(md, /model reported/)
  assert.match(renderReport({ ...base, seedKept: { model: null, seed: 94.1 }, agent: { model: 'q', finish } }), /The AI model's part was no closed solid, so the built-in route's part/)
})

test('a part built with no AI model had no target set: the report does not call it not done, nor print volumes not measured (STUDIO.md W87)', () => {
  const built = { ...base, status: 'not_done', route: 'profile' }
  assert.match(renderReport(built), /\*\*Verdict: no target set\*\*/)
  assert.match(renderReport({ ...built, agent: { model: 'm', finish: {} } }), /\*\*Verdict: not done\*\*/)
  assert.doesNotMatch(renderReport(built), /Missing \/ excess volume/)
  assert.match(renderReport({ ...built, review: { ...base.review, missing: { volume: 2 }, excess: { volume: 0 } } }), /Missing \/ excess volume \| 2 \/ 0 mm³/)
})

test('what the angle check left out as a gear’s own is said under Angles, with the count (STUDIO.md W91)', () => {
  const angles = { off: 0, limitDeg: 0.5, windowDeg: 2, faces: { checked: 9, read: 9, ok: 9, off: 0, unread: 0 }, pairs: { checked: 2, exact: 2, ok: 2, off: 0, asScanned: 0, look: 0 }, elements: [], pairList: [] }
  const gear = { gear: 'Gear', feet: 36, whole: 1, rootDiameter: 38.62, baseDiameter: 42.29 }
  const both = renderReport({ ...base, angles: { ...angles, teeth: [gear] } })
  assert.match(both, /Not judged, and not counted above: 36 flat feet of the teeth of Gear, between its root circle Ø38\.62 and its base circle Ø42\.29, and 1 face of its teeth made whole\. Inside its base circle .* A tooth made whole is built as the others are/)
  assert.doesNotMatch(renderReport({ ...base, angles: { ...angles, teeth: [{ ...gear, whole: 0 }] } }), /A tooth made whole/)
  assert.doesNotMatch(renderReport({ ...base, angles }), /Not judged/)
})
