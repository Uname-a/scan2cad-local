// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's report (CLEANUP.md K22): every step and what it did, how far
// points moved, what is made up rather than scanned, the mesh; written as
// JSON and as a page printed to PDF, or kept as HTML where it cannot be.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { reportFiles, reportHtml, reportOf, writeReport } from '../src/cloud/cleanreport.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'
import { readState, writeState } from '../src/cloud/clean.js'
import { cleanupsCsv } from '../src/cloud/cleancsv.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cleanreport-'))
const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))

test('a cleanup’s report: its steps and what each did, the points moved, what is made up, written at its run', async () => {
  const dir = path.join(tmp, 'job')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'plate.ply'), rawCloud(plate, { spacing: 0.4, seed: 3, table: 'table', specks: 4, markers: [{ d: 6, n: 2 }] }))
  await runClean({ dir, name: 'plate' }, { log: () => {}, stage: () => {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'plate' }), dirOf: () => dir, log: () => {} })
  await clean.addStep('j', { op: 'base', params: {} })
  await clean.addStep('j', { op: 'markers', params: {} })
  await clean.addStep('j', { op: 'smooth', params: { strength: 0.5, limit: 0.03 } })
  const r = reportOf(readState(dir), { name: 'plate' })
  assert.deepEqual(r.steps.map((s) => s.op), ['base', 'markers', 'smooth'])
  assert.ok(r.steps[0].removed > 1000, JSON.stringify(r.steps[0]))
  assert.equal(r.steps[1].dots.taken, 2)
  assert.ok(r.inferred.dotPoints > 0 && r.inferred.dotPoints === r.steps[1].dots.filled)
  assert.ok(r.moved.max > 0 && r.moved.max <= 0.03, `${r.moved.max}`)
  assert.equal(r.result.of, readState(dir).scans[0].count)
  // The page: in English, and in another language.
  const html = reportHtml(r)
  assert.match(html, /Cleaned scan: plate/)
  assert.match(html, /Smoothing moved no point more than 0\.0[0-3]\d* mm/)
  assert.match(reportHtml(r, { lang: 'de' }), /<html lang="de">/)
  // Over the service's route: the page and its data, as the steps stand.
  assert.equal(clean.report('j').json.steps.length, 3)
  // A run writes it: here with no engine to print, so as HTML beside the JSON.
  const run = await runClean({ dir, name: 'plate' }, { log: () => {}, stage: () => {} })
  const f = reportFiles('plate')
  assert.ok(run.clean.files.includes(f.json) && run.clean.files.includes(f.html), run.clean.files.join())
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'out', f.json), 'utf8')).steps.length, 3)
})

test('many cleanups in one table: a line each, their figures the report’s, in mm or inches (CLEANUP.md K93)', () => {
  const dirs = { a: path.join(tmp, 'job'), b: path.join(tmp, 'other'), c: path.join(tmp, 'none') }
  fs.mkdirSync(path.join(dirs.b, 'clean'), { recursive: true })
  const step = (id, op, params = {}) => ({ id, op, params, enabled: true, by: 'app' })
  writeState(dirs.b, {
    ...readState(dirs.b),
    scans: [{ k: 0, name: 'cap.ply', count: 1000 }, { k: 1, name: 'cap2.ply', count: 500 }],
    steps: [step('s1', 'strays'), step('s2', 'delete', { note: 'the clamp, by hand' }), { ...step('s3', 'overlap'), enabled: false }],
    current: { count: 1200, steps: [{ id: 's1', before: 1500, after: 1300, did: { removed: 200 } }, { id: 's2', before: 1300, after: 1200, error: 'no such place' }] },
    mesh: { stale: true, steps: [step('m1', 'fillHoles')], current: { triangles: 2400, closed: false, area: 6789.4, holes: { count: 3, list: ['gap', 'gap', 'bore'].map((kind, i) => ({ kind, number: i + 1, centre: [10 * i, 0, 0], across: 9, perimeter: 30 })) }, doctor: { faults: 2 }, madeUp: { area: 101.6, share: 0.0149 }, steps: [{ id: 'm1', did: { filled: 4 } }], files: [] } },
  })
  const jobs = { dirOf: (id) => dirs[id] }
  const cleanups = [['a', 'plate'], ['b', '=cap'], ['c', 'not read']].map(([id, name]) => ({ id, name, status: 'done', purpose: 'clean' }))
  const rows = cleanupsCsv(jobs, cleanups).split('\r\n')
  assert.equal(rows.length, 5)
  assert.match(rows[0], /^\ufeffName,Status,Scans,Points in,Points out,/)
  assert.match(rows[1], /^plate,done,1,\d+,\d+,"?Remove the base: −[\d,]+; Remove marker dots: 2 dots; Smooth the points: moved at most 0\.0\d+ mm/)
  assert.match(rows[2], /cap"?,done,2,1500,1200,/)
  assert.match(rows[2], /Remove stray points: −200; the clamp, by hand: not applied; Remove overlapping layers: off/)
  assert.match(rows[2], /,0,0,4,3,0,2400,open,2,6789,102,1\.5,[^,]*4 filled,yes,,b$/)
  assert.ok(!rows[2].startsWith('='), 'no formula')
  assert.match(rows[3], /^not read,done,,/)
  const inches = cleanupsCsv(jobs, cleanups, { sizes: 'in' })
  assert.match(inches, /Area \(in²\),Made up \(in²\)/)
  assert.match(inches, /,10\.524,0\.157,1\.5,/)
  assert.doesNotMatch(inches.split('\r\n')[0], /mm/)
})

test('the sizes: the box of the points kept, the mesh’s area, its volume only where closed (CLEANUP.md K73)', () => {
  const state = (current) => ({ scans: [{ k: 0, name: 'cap.ply', count: 10 }], steps: [], current: { steps: [], count: 10, bounds: { min: [0, 0, 0], max: [60.04, 40, 8.26], size: [60.04, 40, 8.26] } }, mesh: { steps: [], current } })
  const closed = reportOf(state({ triangles: 100, closed: true, area: 6789.4, volume: 18234.6, box: { min: [0, 0, 0], max: [60, 40, 8], size: [60, 40, 8] }, files: [] }))
  assert.deepEqual(closed.result.size, [60.04, 40, 8.26])
  assert.equal(closed.mesh.volume, 18234.6)
  const html = reportHtml(closed)
  assert.match(html, /They span 60\.0 × 40\.0 × 8\.3 mm\./)
  assert.match(html, /Area 6,789 mm², volume 18,235 mm³, 60\.0 × 40\.0 × 8\.0 mm across\./)
  // Open: no volume said, though one was kept.
  const open = reportOf(state({ triangles: 100, closed: false, area: 5000, volume: 99, box: { min: [0, 0, 0], max: [60, 40, 8], size: [60, 40, 8] }, files: [] }))
  assert.equal(open.mesh.volume, null)
  assert.match(reportHtml(open), /Area 5,000 mm², 60\.0 × 40\.0 × 8\.0 mm across; open, so no volume\./)
})

test('a mesh made again of even triangles: said in the report, with how far it lies (CLEANUP.md K72)', () => {
  const state = (current) => ({ scans: [{ k: 0, name: 'cap.ply', count: 10 }], steps: [], current: { steps: [] }, mesh: { steps: [], current } })
  const r = reportOf(state({ triangles: 94876, even: { from: 64674, to: 94876, size: 0.6, adaptive: true, deviation: { max: 0.087, p999: 0.074, rms: 0.01 }, ms: 4600 }, files: [] }))
  assert.equal(r.mesh.even.size, 0.6)
  assert.match(reportHtml(r), /made again of even triangles about 0\.6 mm, smaller where it turns: 64,674 → 94,876 triangles, at most 0\.087 mm off/)
  assert.doesNotMatch(reportHtml(reportOf(state({ triangles: 10, files: [] }))), /even triangles/)
})

test('the area drawn across where nothing was scanned: the mesh’s own figure, else read from either wording', () => {
  const state = (current) => ({ scans: [{ k: 0, name: 'cap.ply', count: 10 }], steps: [], current: { steps: [] }, mesh: { steps: [], current } })
  // Kept as a number by the mesh (CLEANUP.md K41).
  assert.equal(reportOf(state({ how: 'closed by its normals, 1234 mm² (21.9 %) drawn across where it was not scanned', drawnAcross: 1234 })).inferred.drawnAcross, 1234)
  // A mesh made before the number was kept: its words, the closed mesh's (with its share) and the open one's.
  assert.equal(reportOf(state({ how: 'closed by its normals, 2607 mm² (12.5 %) drawn across where it was not scanned, 168 fault(s) mended' })).inferred.drawnAcross, 2607)
  assert.equal(reportOf(state({ how: 'closed by its normals, open where it was not scanned (529 mm² open, 88 mm² drawn across)' })).inferred.drawnAcross, 88)
  // The wrap's bridges are not measured: none said.
  assert.equal(reportOf(state({ how: 'one closed skin, gaps under 6.2 mm bridged', drawnAcross: null })).inferred.drawnAcross, 0)
})

test('a reduction past ±0.1 mm, as asked: done, and said in the report (CLEANUP.md K44)', () => {
  const state = (current, steps) => ({ scans: [{ k: 0, name: 'cap.ply', count: 10 }], steps: [], current: { steps: [] }, mesh: { steps, current } })
  const simplify = { id: 's1', op: 'simplify', params: { ratio: 0.9 }, enabled: true, by: 'person' }
  const past = reportOf(state({ how: 'x', steps: [{ id: 's1', did: { deviation: { max: 0.142 } } }], shaped: { size: 2, from: 10, to: 4, deviation: { max: 0.18 } }, files: [], holes: { list: [] } }, [simplify]))
  assert.deepEqual(past.pastSpec, [{ what: 'simplify', max: 0.142 }, { what: 'size', max: 0.18 }])
  const html = reportHtml(past)
  assert.match(html, /reduced past ±0\.1 mm, as asked<\/b>: at most 0\.18 mm off/)
  assert.match(html, /at most 0\.142 mm off · reduced past ±0\.1 mm, as asked/)
  // Within the spec: the cost said, nothing past.
  const within = reportOf(state({ how: 'x', steps: [{ id: 's1', did: { deviation: { max: 0.04 } } }], files: [], holes: { list: [] } }, [simplify]))
  assert.deepEqual(within.pastSpec, [])
  assert.doesNotMatch(reportHtml(within), /past ±0\.1/)
  assert.match(reportHtml(within), /at most 0\.04 mm off/)
})

test('printed to PDF where it can be; kept as HTML where printing fails', async () => {
  const out = path.join(tmp, 'out')
  fs.mkdirSync(out, { recursive: true })
  const state = { scans: [{ name: 's.ply', count: 10, units: 'mm', pose: null }], steps: [], current: { count: 10, steps: [] }, mesh: { steps: [], current: null } }
  let printed = null
  let files = await writeReport(out, state, { name: 's', printPdf: async (f) => ((printed = f), Buffer.from('%PDF-1.4')) })
  assert.deepEqual(files, ['s_clean_report.json', 's_clean_report.pdf'])
  assert.ok(printed.endsWith('s_clean_report.html') && !fs.existsSync(printed), 'the page printed, then put away')
  const lines = []
  files = await writeReport(out, state, { name: 's', printPdf: async () => Promise.reject(new Error('no browser')), log: (l) => lines.push(l) })
  assert.deepEqual(files, ['s_clean_report.json', 's_clean_report.html'])
  assert.ok(!fs.existsSync(path.join(out, 's_clean_report.pdf')), 'no PDF of an older list left')
  assert.match(lines[0], /not printed to PDF \(no browser\)/)
})

test('the share made up rather than scanned, and which files carry it (CLEANUP.md K48)', () => {
  const state = (current) => ({ scans: [{ k: 0, name: 'cap.ply', count: 10 }], steps: [], current: { steps: [] }, mesh: { steps: [], current: { files: ['cap.stl'], ...current } } })
  const r = reportOf(state({ how: 'closed by its normals', drawnAcross: 100, madeUp: { area: 120, share: 0.214, reach: 0.6 } }))
  assert.equal(r.mesh.madeUp.share, 0.214)
  assert.equal(reportOf(state({ how: 'closed by its normals' })).mesh.madeUp, null)
  assert.match(reportHtml(r), /21\.4 % of its surface made up rather than scanned: amber in the PLY, OBJ, GLB and 3MF/)
})
