// SPDX-License-Identifier: AGPL-3.0-only
// The inspection report as data (inspectiondata.js, CAPTURE.md Y52): the JSON and the CSV beside the PDF, with the
// project, part and inspector at their head, what was typed safe in each, and no value more sure than on the paper.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cell, csvOf } from '../src/csv.js'
import { inspectionCsv, inspectionData } from '../src/inspectiondata.js'
import { renderInspection, writeInspection } from '../src/inspection.js'
import { renderReport } from '../src/report.js'
import { pointsCsv } from '../src/points.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-insp-data-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const EVIL = '=HYPERLINK("http://x")'
const TAG = '<img src=x onerror=alert(1)>'
const checked = (more = {}) => ({
  name: 'plate.stl',
  scanFile: 'plate.stl',
  finished: '2026-12-24T10:00:00Z',
  scan: { triangles: 5000, size: 80 },
  tolerance: { T: 0.1 },
  review: { withinT: 99.12345678, rms: 0.02, p95: 0.05, places: [{ n: 1, kind: 'missing', mm3: 2, maxDepth: 0.27, area: 18, at: [1, 2, 3] }] },
  fields: { project: EVIL, partNumber: 'PH-7', inspector: TAG, serial: '-12' },
  inspect: {
    reference: 'plate.step',
    fit: { rms: 0.01, matched: 900 },
    check: null,
    verdict: { pass: null, untold: true, withinT: 99.12345678, T: 0.1, passPct: 95, lowPct: 94, highPct: 99.5, words: 'cannot be told' },
    points: { points: [] },
    faces: { list: [] },
    sizes: {
      list: [
        { id: 's1', kind: 'distance', name: '+Width', nominal: 40, lower: 39.9, upper: 40.1, value: 40.095, u: 0.01, verdict: 'untold', seenPct: 80 },
        { id: 's2', kind: 'radius', name: 'Corner', nominal: 5, lower: 4.9, upper: 5.1, value: 5.01, u: 0.02, verdict: 'in', seenPct: 100, cut: { plane: 'XY', offset: 12.5 } },
        { id: 's3', kind: 'diameter', name: 'Bore', nominal: 10, lower: 9.9, upper: 10.1, value: null, u: null, verdict: 'none' },
      ],
    },
  },
  warnings: [],
  prep: [],
  ...more,
})
/** A CSV read back (RFC 4180). */
const rowsOf = (text) => [...text.matchAll(/((?:"(?:[^"]|"")*"|[^,\r\n]*)(?:,(?:"(?:[^"]|"")*"|[^,\r\n]*))*)\r\n/g)].map((m) => [...`,${m[1]}`.matchAll(/,(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, q, p]) => (q !== undefined ? q.replace(/""/g, '"') : p)))

test('a CSV’s cells: what a spreadsheet would run stays text, a number stays one', () => {
  for (const [v, want] of [[EVIL, `"'=HYPERLINK(""http://x"")"`], ['+1', "'+1"], ['-1', "'-1"], ['@x', "'@x"], ['\t=1', "'\t=1"], ['\r=1', `"'\r=1"`], ['＝1', "'＝1"], [-1.5, '-1.5'], [0.1 + 0.2, '0.3'], ['a,b', '"a,b"'], ['two\nlines', '"two\nlines"'], ['', ''], [undefined, '']]) assert.equal(cell(v), want)
  assert.equal(csvOf([['a', '=b'], []]), "a,'=b\r\n\r\n")
  // The other CSVs' names too.
  assert.match(pointsCsv([{ name: '=1+1', nominal: [-1, 2, 3], verdict: 'in', tolMm: 0.1 }]), /\r\n'=1\+1,-1,2,3,/)
})

test('the data: the head, the verdict, each characteristic with its own ±, and what cannot be told said so', () => {
  const d = inspectionData(checked(), { company: 'Shop', app: '1.0.0' })
  assert.deepEqual([d.project, d.part.number, d.part.serial, d.inspector, d.company, d.part.cad], [EVIL, 'PH-7', '-12', TAG, 'Shop', 'plate.step'], 'as typed: JSON has its own escapes')
  assert.deepEqual([d.verdict.result, d.verdict.withinPct, d.verdict.lowPct, d.setBy.how], ['cannot be told', 99.12345678, 94, 'best fit'])
  assert.deepEqual(d.characteristics.map((c) => [c.name, c.value, c.plusMinus, c.result]), [['+Width', 40.095, 0.01, 'cannot be told'], ['Corner', 5.01, 0.02, 'pass'], ['Bore', null, null, 'not measured']])
  assert.deepEqual([d.characteristics[1].cut.plane, d.characteristics[1].cut.offset, d.places[0].deepestMm], ['XY', 12.5, 0.27])
  // Nothing typed: the three are there and empty.
  const bare = inspectionData(checked({ fields: undefined }))
  assert.deepEqual([bare.project, bare.inspector], [null, null])
  // Set by datums, or a part built with nothing to check against.
  const byDatums = checked()
  byDatums.inspect.datums = { set: true, movedMm: 0.1, turnedDeg: 0.02, list: [{ letter: 'A', kind: 'plane', side: 'top', n: 400, seenPct: 90 }] }
  assert.deepEqual([inspectionData(byDatums).setBy.how, inspectionData(byDatums).setBy.datums[0].letter], ['datums', 'A'])
  const built = inspectionData({ name: 'hub.stl', status: 'not_done', scanFile: 'hub.stl', tolerance: { T: 0.1 }, review: { withinT: 90 } })
  assert.deepEqual([built.verdict.result, built.setBy, built.characteristics], ['not_done', null, []])
})

test('the CSV: the head a line a field, then the characteristics, then the places', () => {
  const rows = rowsOf(inspectionCsv(inspectionData(checked())))
  const head = Object.fromEntries(rows.slice(0, rows.findIndex((r) => r[0] === '')))
  assert.deepEqual([head.project, head.part, head.part_number, head.serial, head.inspector, head.result], [`'${EVIL}`, 'plate.stl', 'PH-7', "'-12", TAG, 'cannot be told'])
  const at = rows.findIndex((r) => r[0] === 'no')
  assert.deepEqual(rows[at + 1], ['1', "'+Width", 'distance', 'mm', '40', '39.9', '40.1', '', '40.095', '0.01', '0.095', '80', 'cannot be told', ''])
  assert.deepEqual([rows[at + 2].at(-1), rows[at + 3][8], rows[at + 3][12]], ['XY at z = 12.5', '', 'not measured'])
  assert.deepEqual(rows.at(-1), ['1', 'missing', '0.27', '2', '18', '1', '2', '3'])
  const empty = rowsOf(inspectionCsv(inspectionData(checked({ fields: {} }))))
  assert.deepEqual([empty[0], empty[2]], [['project', ''], ['inspector', '']], 'the head’s three always there')
})

test('written beside the report, and what was typed runs in none of them', async () => {
  const result = checked()
  result.inspect.sizes.list[0].lower = 73.8 + 0.1 + 0.0001
  await writeInspection({ result, outDir: dir, base: 'plate', brand: { company: 'A & B' } })
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'plate_inspection.json'), 'utf8'))
  assert.deepEqual([json.format, json.layout, json.inspector, json.company], ['scan2cad-inspection', 1, TAG, 'A & B'])
  assert.deepEqual([json.characteristics[0].lower, json.bestFit.rmsMm], [73.9001, 0.02])
  assert.ok(fs.readFileSync(path.join(dir, 'plate_inspection.csv'), 'utf8').startsWith('\ufeffproject,"\'=HYPERLINK'))
  const html = renderInspection(result, { outDir: dir, base: 'plate' })
  assert.ok(!html.includes('<img src=x') && html.includes('&lt;img src=x'))
  const md = renderReport(result)
  assert.match(md, /\| Inspector \| \\<img src=x/)
  assert.doesNotMatch(md, /[^\\]<img/)
})
