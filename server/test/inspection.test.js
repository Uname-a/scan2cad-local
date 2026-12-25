// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renderInspection, writeInspection } from '../src/inspection.js'
import { judge } from '../src/standards.js'
import { placesOf } from '../public/places.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const result = {
  name: 'Bracket <A>',
  status: 'target_reached',
  finished: '2026-11-17T04:00:00Z',
  scanFile: 'bracket.stl',
  scan: { triangles: 1000, size: 50 },
  tolerance: { T: 0.1, why: "3 σ of the scan's noise" },
  review: { withinT: 97.7, rms: 0.05, p95: 0.08, missing: { volume: 2, share: 0.06 }, excess: { volume: 0, share: 0 }, target: { target: 90, tolerance: 0.1, next: 'not done: 1 feature patch over T (0.27 mm) — model it, or say so in the chat' }, places: [{ n: 1, kind: 'missing', mm3: 2, maxDepth: 0.27, area: 18, at: [1, 2, 3], face: { madeBy: 'Chamfer' } }, { n: 2, kind: 'excess', mm3: 1, maxDepth: 0.12, at: [4, 5, 6] }] },
  provenance: { T: 0.1, backedPct: 86.4, inferredPct: 5.8, byFeature: [{ feature: 'Base', faces: 6, measured: 5, partial: 1, inferred: 0, backedPct: 90 }] },
  standards: [{ side: 'bore', feature: 'Hole', count: 2, built: 6.6, measured: 6.58, standard: { label: 'M6 clearance, medium' }, verdict: 'snapped to Ø6.6' }],
  agent: { model: 'OpenRouter · openai/gpt-6.1-sol', usage: { turns: 40, cost: 0.6, costKnown: true }, finish: { inferred: [{ region: 'Underside', evidence: 'not scanned', at: [0, 0, 0] }], choices: [{ built: 'R2 rounds', other: 'R1.9 as measured' }] } },
  scanChecks: [{ text: 'Two layers of scan, 0.35 mm apart' }],
  prep: [{ step: 'removed 2 marker dots' }],
  stl: { manifold: true, bodyVolume: 1234.5 },
}

test('the inspection report: verdict, numbers, the colour map with its callouts, sizes, provenance', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-insp-'))
  fs.writeFileSync(path.join(dir, 'p_deviation.png'), PNG)
  const html = renderInspection(result, { outDir: dir, base: 'p' })
  assert.match(html, /Bracket &lt;A&gt;/)
  assert.match(html, /Target reached/)
  assert.match(html, /target 90 % within ±0.1 mm/)
  assert.match(html, /97\.7 %/)
  assert.match(html, /data:image\/png;base64,/)
  assert.match(html, /class="legend"/)
  assert.match(html, /<span class="pin missing">1<\/span>/)
  assert.match(html, /<span class="pin excess">2<\/span>/)
  assert.match(html, /M6 clearance, medium/)
  assert.match(html, /Surface measured/)
  assert.match(html, /Inferred: Underside/)
  assert.match(html, /Two layers of scan/)
  assert.match(html, /\$0\.60/)
  // Said once, escaped once: no &amp;#39;
  assert.match(html, /scan&#39;s noise/)
  assert.doesNotMatch(html, /&amp;#39;/)
  // The model's working note reads as a person's: its chat instructions cut.
  assert.match(html, /Still open: 1 feature patch over T \(0\.27 mm\)\./)
  assert.doesNotMatch(html, /say so in the chat/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a scan whose mesh was edited in Studio: the sheet says it measures against the scan as opened (PARITY.md X34)', () => {
  const edits = ['Smooth the mesh: bumps up to 6 mm, no point moved over 1 mm', 'Fill holes: up to 5 mm']
  const html = renderInspection({ ...result, meshEdited: { edits, at: 'then' } }, { outDir: os.tmpdir(), base: 'none-such' })
  assert.match(html, /<b>Measured against the scan as opened\.<\/b> Its mesh was edited in Studio to model from; the edited mesh is not used here\./)
  assert.ok(html.includes(`Mesh edited in Studio, for modelling only: ${edits.join('; ')}.`))
  assert.doesNotMatch(renderInspection(result, { outDir: os.tmpdir(), base: 'none-such' }), /as opened/)
})

test('no place over tolerance: no map, said so; the built-in route named', () => {
  const r = { ...result, status: 'done', agent: null, review: { ...result.review, places: [], target: null } }
  const html = renderInspection(r, { outDir: os.tmpdir(), base: 'none-such' })
  assert.match(html, /No place over ±0\.1 mm to point at/)
  assert.match(html, /the built-in route \(no AI model\)/)
  assert.doesNotMatch(html, /class="legend"/)
})

test('a scan checked against a CAD part: nothing was modelled, and the part it was held against is named', () => {
  const r = { ...result, status: 'done', agent: null, route: 'inspect', inspect: { reference: 'flange rev B.step', fit: { rms: 0.03 }, verdict: null } }
  const html = renderInspection(r, { outDir: os.tmpdir(), base: 'none-such' })
  assert.match(html, /Nothing was modelled: the scan was held against flange rev B\.step, the CAD part that came with it\. Lengths in millimetres; places in the CAD part’s own coordinates\./)
  assert.doesNotMatch(html, /Modelled by|built-in route/)
})

test('a scan checked against a CAD part: every sentence speaks of the CAD part, in millimetres and in inches', () => {
  // Its sizes as the run judges them: one at a standard, one past ±T, one at no standard.
  const standards = [[6.6, 6.58], [3.4, 3.7], [7.23, 7.2]].map(([built, measured]) => ({ side: 'bore', feature: 'Hole', count: 1, built, measured, ...judge({ built, measured, side: 'bore' }, 0.1, { inspect: true }) }))
  const r = { ...result, status: 'not_done', agent: null, route: 'inspect', standards, inspect: { reference: 'flange rev B.step', fit: { rms: 0.03 }, verdict: null } }
  const words = (x, more) => renderInspection(x, { outDir: os.tmpdir(), base: 'none-such', ...more }).replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '\n')
  for (const sizes of ['mm', 'in']) {
    const text = words(r, { sizes })
    assert.match(text, /Deviation: the scan against the CAD part/)
    // "the part" alone would be a part of the app's own making, which there is none of.
    assert.doesNotMatch(text, /\b[Tt]he part\b/, sizes)
    assert.match(text, sizes === 'mm' ? /the CAD part is at the standard, Ø3\.4; the scan is 0\.3 mm off it: past ±0\.1 mm — check it/ : /the CAD part is at the standard, Ø0\.134 in; the scan is 0\.012 in off it: past ±0\.0039 in — check it/)
    assert.doesNotMatch(text, /snapped|\bbuilt\b/i, sizes)
  }
  // A part the app made is still spoken of as the part.
  assert.match(words(result), /Deviation: the part against the scan/)
  assert.doesNotMatch(words(result), /CAD part/)
})

test('a part carried on past its break has its share this side of it beside the whole one, in millimetres and in inches (STUDIO.md W44)', () => {
  const place = { n: 1, kind: 'excess', mm3: 1517, maxDepth: 22.77, at: [-33.5, -1.3, 2.1], pastBreak: true }
  const link = { ...result, status: 'not_done', agent: null, route: 'profile', broken: { mode: 'whole' }, review: { ...result.review, withinT: 92.1, places: [place], thisSide: { withinT: 99.8, leftOutPct: 11.6 } } }
  const text = (r, sizes) => renderInspection(r, { outDir: os.tmpdir(), base: 'none-such', sizes }).replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '\n').replace(/\n+/g, '\n')
  assert.match(text(link, 'mm'), /This side of the break\n99\.8 %\nwithin ±0\.1 mm, the 11\.6 % of the scan at the break left out\n/)
  assert.match(text(link, 'in'), /This side of the break\n99\.8 %\nwithin ±0\.0039 in, the 11\.6 % of the scan at the break left out\n/)
  for (const sizes of ['mm', 'in']) {
    // The whole scan's own share stays, and the place is no fault.
    assert.match(text(link, sizes), /92\.1 %/)
    assert.match(text(link, sizes), /The scan ends here; the part was carried on/)
    // Any other part has no such tile.
    assert.doesNotMatch(text(result, sizes), /This side of the break|at the break left out/)
  }
})

test('a face that stands off the scan is said by the side the scan lies on, and the page says the same (STUDIO.md W45)', () => {
  const off = (n, mean) => ({ n, kind: 'off', mean, maxDepth: 0.3, mm3: 1, area: 4, at: [0, 0, 0], face: null })
  const review = { ...result.review, places: [off(1, 0.2), off(2, -0.2)] }
  const html = renderInspection({ ...result, review }, { outDir: os.tmpdir(), base: 'none-such' })
  assert.match(html, /pin missing">1<\/span>.*Material missing/)
  assert.match(html, /pin excess">2<\/span>.*Material extra/)
  assert.deepEqual(placesOf(review).map((p) => p.kind), ['missing', 'excess'])
})

test('the PDF agrees with itself: the T it was judged at, the STL volume, places with no map (AUDIT-2026-11-30 V6)', () => {
  // Judged at the model's looser T: the verdict's target is at that T, the share beside it.
  const judged = {
    ...result,
    status: 'done',
    review: { ...result.review, withinT: 84.6, target: { target: 90, tolerance: 0.1, got: 84.6 } },
    judgedAt: { T: 0.15, withinT: 92.3, modelT: 0.25, cut: true, target: { target: 90, tolerance: 0.15, got: 92.3, met: true } },
    stl: { manifold: true, bodyVolume: 0, volume: 987.44 },
  }
  const html = renderInspection(judged, { outDir: os.tmpdir(), base: 'none-such' })
  assert.match(html, /Met/)
  assert.match(html, /target 90 % within ±0\.15 mm/)
  assert.doesNotMatch(html, /target 90 % within ±0\.1 mm/)
  assert.match(html, /Judged at ±0\.15 mm/)
  assert.match(html, /92\.3 %/)
  assert.match(html, /it chose ±0\.25 mm/)
  // The run's own share stays, under its own T.
  assert.match(html, /Within ±0\.1 mm/)
  // bodyVolume 0 (threads loosened, a piece): the STL's own volume, not 0.
  assert.match(html, /987\.4 mm³/)
  assert.doesNotMatch(html, />0 mm³/)
  // No map pictured, but places over T: never "no place over".
  assert.doesNotMatch(html, /No place over/)
  assert.match(html, /The deviation map was not pictured; the places over ±0\.1 mm are listed below\./)
  assert.match(html, /<span class="pin missing">1<\/span>/)
  // Not judged at a looser T: no such tile.
  const plain = renderInspection({ ...result, judgedAt: null }, { outDir: os.tmpdir(), base: 'none-such' })
  assert.doesNotMatch(plain, /Judged at/)
  assert.match(plain, /1234\.5 mm³/)
})

test('written as a PDF when the page host prints it, kept as HTML when it cannot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-insp-'))
  const ok = await writeInspection({ result, outDir: dir, base: 'p', printPdf: async (file) => (fs.existsSync(file) ? Buffer.from('%PDF-1.7 test') : null) })
  assert.deepEqual(ok, { file: 'p_inspection.pdf', pdf: true })
  assert.ok(fs.existsSync(path.join(dir, 'p_inspection.pdf')))
  assert.ok(!fs.existsSync(path.join(dir, 'p_inspection.html')))
  const logs = []
  const kept = await writeInspection({ result, outDir: dir, base: 'q', printPdf: async () => { throw new Error('cannot print') }, log: (m) => logs.push(m) })
  assert.deepEqual(kept, { file: 'q_inspection.html', pdf: false })
  assert.ok(fs.existsSync(path.join(dir, 'q_inspection.html')))
  assert.match(logs[0], /cannot print/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a check against a CAD part leaves out which feature made a face, where the part is one body', () => {
  const inspect = { reference: 'flange rev B.step', fit: { rms: 0.03 }, verdict: null }
  const place = (n, madeBy) => ({ n, kind: 'missing', mm3: 2, maxDepth: 0.3, at: [1, 2, 3], face: { index: n, madeBy } })
  const html = (r, ...by) => renderInspection({ ...result, status: 'not_done', agent: null, ...r, review: { ...result.review, places: by.map((b, i) => place(i + 1, b)) } }, { outDir: '.', base: 'x' })
  assert.doesNotMatch(html({ route: 'inspect', inspect }, 'CAD part', 'CAD part'), /Face made by/)
  assert.match(html({ route: 'inspect', inspect }, 'Lid', 'Base'), /Face made by[\s\S]*Lid[\s\S]*Base/)
  assert.match(html({}, 'Hole', 'Hole'), /Face made by[\s\S]*Hole/)
})

test('on paper: no target is no verdict of "Not met", nothing is shown that was not measured, and a long name does not push the page wide (STUDIO.md W87)', () => {
  const html = (r) => renderInspection(r, { outDir: os.tmpdir(), base: 'none-such' })
  const built = { ...result, status: 'not_done', agent: null, route: 'profile', review: { ...result.review, target: null } }
  assert.match(html(built), />No target set</)
  assert.doesNotMatch(html(built), /Not met/)
  // An AI model that did not meet its target, or set none, is still said to have not.
  assert.match(html({ ...built, agent: { model: 'm' } }), />Not met</)
  // A check that did not come to the volumes has no tile of dashes.
  assert.doesNotMatch(html({ ...built, review: { ...built.review, missing: null, excess: null } }), /Material missing \/ extra/)
  const css = html(built).match(/<style>([\s\S]*?)<\/style>/)[1]
  assert.doesNotMatch(css.match(/\.head \.meta \{[^}]*\}/)[0], /nowrap/)
  assert.match(css, /h1, [^{]*\{ overflow-wrap: anywhere; \}/)
})
