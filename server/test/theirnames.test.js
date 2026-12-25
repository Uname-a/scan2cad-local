// SPDX-License-Identifier: AGPL-3.0-only
// "Where is it here?" (PARITY.md X45): Design X's and QuickSurface's names for things, each with an answer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

globalThis.location ??= { hash: '' }
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {} } })
globalThis.document ??= { addEventListener() {}, querySelector: () => null }
const { THEIRS } = await import('../public/theirnames.js')
const { placeOf, theirsFor } = await import('../public/whereis.js')
const { commandOf } = await import('../public/studio/commands.js')
const plan = fs.readFileSync(new URL('../../PARITY.md', import.meta.url), 'utf8')

test('Studio’s tools in short, for the main window, are those of its ribbon (node scripts/studio-tool-list.mjs)', async () => {
  const { FILE, studioTools } = await import('../scripts/studio-tool-list.mjs')
  assert.equal(fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n'), await studioTools())
})

test('each answer is a tool there is, a place, or an entry of the plan', () => {
  for (const x of THEIRS) {
    assert.ok(x.command || x.at || x.item, x.names[0])
    if (x.command) assert.ok(commandOf(x.command), `${x.names[0]}: ${x.command}`)
    if (x.item) assert.match(plan, new RegExp(`\\*\\*${x.item} · `), x.names[0])
    assert.ok(placeOf(x).length > 3)
  }
  const names = THEIRS.flatMap((x) => x.names.map((n) => `${n}/${x.whose}`))
  assert.equal(new Set(names).size, names.length, 'no name twice')
})

test('the commands the plan names are found by name, each with this app’s own', () => {
  const at = (typed) => theirsFor(typed)[0]
  assert.match(placeOf(at('Auto Segment')), /Cut into regions/)
  assert.equal(at('Mesh Fit').command, 'surface')
  assert.equal(at('accuracy analyzer').command, 'accuracy')
  assert.match(placeOf(at('LiveTransfer')), /scripts.*X36/)
  assert.match(placeOf(at('Curve Pattern')), /^Pattern of features/)
  assert.match(placeOf(at('Blend curves')), /Not here yet.*X15/)
  // Those the plan names in its text, less what is a kind of thing and no command.
  const named = 'Align Wizard,Quick Align,Interactive Alignment,Datum Match,Best Fit,Quick Fit,Symmetry Plane,Show Mirrored Points,Mesh Sketch,3D Mesh Sketch,3D Sketch,Silhouette Range,Auto Sketch,Auto Sketcher,Sketch Assistant,Smart Dimension,Corner Trim,Auto Fillet,Mesh Outline,Extrusion Wizard,Revolve Wizard,Sweep Wizard,Pipe Wizard,Loft Wizard,Refit,Emboss,Auto Surface,Exact Surfacing,Free Form,Fit Surface,Live Deviation Analyzer,Publish to PDF,QSConnect,QUICKSURFACE AI,Healing Wizard,Global Remesh,Decimate,Subdivide,Smart Brush,Enhance Shape,Defeature,De-feature,Remove Markers,Rewrap,Shrink Wrap,Edit Boundaries,Align Between Scan Data,Prepare Scan,Geometry Classification,Extend to Similar,Quick Modeling,Up To Region,Auto constrain primitives,Mesh Buildup Wizard,Magic wand,Mouse Help,LiveCapture,Hybrid modelling'.split(',')
  for (const n of named) {
    assert.ok(new RegExp(n.replace(/ /g, '\\s+'), 'i').test(plan), `the plan names ${n}`)
    assert.ok(THEIRS.some((x) => x.names.some((m) => m.toLowerCase() === n.toLowerCase())), n)
  }
  assert.deepEqual(theirsFor('no such thing at all'), [])
})
