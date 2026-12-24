// SPDX-License-Identifier: AGPL-3.0-only
// The papers the app writes, in inches (STUDIO.md W52): the report, the inspection, a cleanup's report, a section's
// picture and the parts' CSV; in millimetres each is what it was, and nothing kept on disk turns with them.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renderInspection } from '../src/inspection.js'
import { renderReport } from '../src/report.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'
import { sectionSvg } from '../src/sections.js'
import { partsCsv } from '../src/partsout.js'
import { sizesOf } from '../src/locale.js'
import { Settings } from '../src/settings.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-inches-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const R = {
  name: 'plate 5 mm', status: 'target_reached', route: 'profile', scanFile: 'plate 5 mm.stl', finished: '2026-12-23T10:00:00Z',
  scan: { triangles: 1000, size: 76.2, units: 'in' },
  tolerance: { T: 0.1, why: "the ideal ±0.1 mm; the scan's scatter (3 σ = 0.02 mm) needs no more" },
  review: { withinT: 97.7, rms: 0.05, p95: 0.08, target: { got: 97.7, target: 90, tolerance: 0.1 }, missing: { volume: 16387.064, share: 0.06 }, excess: { volume: 0, share: 0 }, places: [{ n: 1, kind: 'missing', mm3: 16387.064, maxDepth: 0.254, area: 645.16, at: [25.4, 50.8, 0], face: { madeBy: 'Slab 5 mm' } }] },
  standards: [{ side: 'bore', feature: 'Hole', count: 4, built: 6.35, measured: 6.34, standard: { label: 'M6 × 20 mm' }, verdict: 'kept' }],
  stl: { manifold: true, triangles: 12, volume: 16387.064, bodyVolume: 16387.064, file: 'p.stl' }, step: { file: 'p.step' },
  markers: [{ diameter: 6.35, height: 0.254, center: [25.4, 0, 0], filled: true }],
  prep: [], warnings: ['A wall is 1.27 mm thick'], hints: [{ kind: 'feature', point: [25.4, 0, 0], text: 'a 5 mm boss' }],
}

/** No length is left in mm but in the names, and where the files' own unit is said. */
const noMm = (text) => assert.deepEqual(text.replace(/plate 5 mm|M6 × 20 mm|a 5 mm boss/g, '').match(/.{0,40}\bmm[²³]?(?!\w).{0,20}/g), null)

test('the inspection in inches: its sizes, places, areas and sentences, and names as they are', () => {
  const html = renderInspection(R, { outDir: tmp, base: 'p', sizes: 'in' })
  for (const said of ['Ø0.2500', 'Ø0.2496', '0.0100', '±0.0039 in', '1.000, 2.000, 0.000', 'plate 5 mm.stl', 'M6 × 20 mm', 'Lengths in inches']) assert.ok(html.includes(said), said)
  noMm(html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' '))
  assert.equal(renderInspection(R, { outDir: tmp, base: 'p', sizes: 'mm' }), renderInspection(R, { outDir: tmp, base: 'p' }))
  assert.ok(renderInspection(R, { outDir: tmp, base: 'p' }).includes('Ø6.35'))
})

test('the report in inches says so, and what it was told in mm it says in inches', () => {
  const md = renderReport(R, { sizes: 'in' })
  for (const said of ['in inches; the STEP, STL and 3MF are in millimetres', '0.2500', '0.0100', '±0.0039 in', '0.0500 in thick', 'plate 5 mm', 'M6 × 20 mm', 'a 5 mm boss']) assert.ok(md.includes(said), said)
  noMm(md)
  assert.equal(renderReport(R, { sizes: 'mm' }), renderReport(R))
  assert.doesNotMatch(renderReport(R), /inches/)
})

test('a cleanup’s report in inches', () => {
  const state = { scans: [{ k: 0, name: 'a.ply', count: 10, units: 'mm' }], steps: [], current: { steps: [] }, mesh: { steps: [], current: { triangles: 12, closed: true, area: 645.16, volume: 16387.064, edge: 0.508, box: { size: [25.4, 50.8, 76.2] }, spikes: { moved: 3, largest: 0.254 }, files: ['a.stl'] } } }
  const r = reportOf(state, { name: 'a' })
  const html = reportHtml(r, { sizes: 'in' })
  assert.match(html, /Area 1\.000 in², volume 1\.000 in³, 1\.000 × 2\.000 × 3\.000 in across\./)
  assert.match(html, /the furthest 0\.0100 in/)
  assert.match(html, /@page \{ size: A4; margin: 16mm \}/, 'the paper itself is not turned')
  assert.equal(reportHtml(r, { sizes: 'mm' }), reportHtml(r))
})

test('a section’s picture in inches: its label, and a bar of whole inches', () => {
  const s = { plane: 'XY', level: 50, offset: 25.4, part: [{ closed: false, pieces: [{ kind: 'line', a: [0, 0], b: [76.2, 0] }] }], scan: [[0, 0.1, 0.1]], stats: { withinT: 100, max: 0.254, T: 0.1 } }
  const svg = sectionSvg(s, { sizes: 'in' })
  assert.match(svg, /= 1\.0+ in\)/)
  assert.match(svg, /worst 0\.0100 in/)
  assert.match(svg, />(1|2|5|0\.[125]) in<\/text>/)
  assert.doesNotMatch(svg, / mm/)
  assert.equal(sectionSvg(s, { sizes: 'mm' }), sectionSvg(s))
})

test('the parts’ CSV names its unit in its head, and carries it', () => {
  const jobs = { dirOf: () => tmp }
  const parts = [{ id: 'a', name: 'p', status: 'done', result: { withinT: 98, T: 0.254, rms: 0.0254 } }]
  const [head, line] = partsCsv(jobs, parts, { sizes: 'in' }).split('\r\n')
  assert.match(head, /Tolerance \(in\)/)
  assert.doesNotMatch(head, /\(mm\)/)
  assert.match(line, /,98,0\.01,/)
  const [mmHead, mmLine] = partsCsv(jobs, parts).split('\r\n')
  assert.match(mmHead, /Tolerance \(mm\).*rms \(mm\)/)
  assert.match(mmLine, /,98,0\.254,/)
})

test('the setting: millimetres to begin with, kept as chosen, nothing but the two', () => {
  const file = path.join(tmp, 'settings.json')
  const s = new Settings(file)
  assert.equal(sizesOf(s.get()), 'mm')
  assert.equal(sizesOf(s.update({ ui: { sizes: 'in' } })), 'in')
  assert.equal(sizesOf(new Settings(file).get()), 'in')
  assert.equal(s.update({ ui: { level: 'engineer' } }).ui.sizes, 'in')
  assert.equal(s.update({ ui: { sizes: 'furlong' } }).ui.sizes, 'mm')
})
