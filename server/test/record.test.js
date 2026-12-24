// SPDX-License-Identifier: AGPL-3.0-only
// The record behind a report (CAPTURE.md Y107).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { changedSince, filesOf, fingerprint, readRecord, recordName, recordOf, writeRecord } from '../src/record.js'
import { inspectVerdict, scannerCheck } from '../src/inspect.js'
import { renderReport } from '../src/report.js'
import { renderInspection } from '../src/inspection.js'
import { inspectionCsv, inspectionData } from '../src/inspectiondata.js'
import { keptCapture, trialOf } from '../src/capture/capture.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-record-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A finished check against a CAD part, as a run leaves it. */
function finished() {
  const calibration = { id: 'cal-a', name: 'MetroY bench', date: '2026-11-23', apply: 'uniform', factors: [0.9997], words: '×0.99970', uPct: 0.04, rmsMm: 0.018, calipers: false }
  const check = scannerCheck(calibration, 120)
  return {
    name: 'bracket',
    status: 'done',
    route: 'inspect',
    scanFile: 'bracket.ply',
    finished: '2026-12-03T10:00:00.000Z',
    tolerance: { T: 0.1, why: 'as asked' },
    review: { withinT: 99.6 },
    calibration,
    prep: [{ step: 'corrected the scan by the scanner calibration' }],
    warnings: [],
    cleaned: [{ file: 'bracket.ply', points: 1000, kept: 900, steps: ['base'] }],
    bands: { ideal: { pct: 99.6 }, tolerable: { pct: 100 }, T: { pct: 99.6 } },
    inspect: { reference: 'bracket.step', fit: { rms: 0.031, matched: 40000 }, check, verdict: inspectVerdict({ review: { withinT: 99.6, places: [] }, T: 0.1, check, shares: { low: 99.2, high: 99.9 } }) },
  }
}

test('the record of a run: what the report stands on, the same each time from the same run', async () => {
  const scan = path.join(tmp, 'bracket.ply')
  const step = path.join(tmp, 'bracket.step')
  fs.writeFileSync(scan, 'ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n1 2 3\n')
  fs.writeFileSync(step, 'ISO-10303-21;')
  const job = { name: 'bracket', source: 'scanner', capture: { from: 'revopoint', software: 'Revo Scan', version: '6.4', kind: 'cloud', spacing: 0.3, markerMm: 6, calibration: 'kept' }, cleanPreset: { name: 'Measuring' } }
  const files = await filesOf([scan, step])
  assert.equal(files[0].sha256, crypto.createHash('sha256').update(fs.readFileSync(scan)).digest('hex'))
  const make = () => recordOf({ job, result: finished(), files, report: { file: 'bracket_REPORT.md', sha256: 'x' }, versions: { app: '1.2.3', engine: { pin: 'e5354fb', page: null } }, who: 'Acme Ltd' })
  const r = make()
  assert.deepEqual(make(), r, 'the same run, the same record')
  assert.deepEqual([r.kind, r.route, r.who, r.trial, r.made], ['inspection', 'scanner add-on', 'Acme Ltd', null, '2026-12-03T10:00:00.000Z'])
  assert.deepEqual(r.scanner, { from: 'revopoint', software: 'Revo Scan', version: '6.4', kind: 'cloud', spacing: 0.3, markerMm: 6, calibration: 'kept', firmware: null })
  assert.deepEqual([r.calibration.name, r.calibration.date, r.calibration.rmsMm], ['MetroY bench', '2026-11-23', 0.018])
  assert.equal(r.check.errorMm, scannerCheck(finished().calibration, 120).errorMm)
  assert.deepEqual(r.cleanup, { before: finished().cleaned, preset: 'Measuring' })
  assert.deepEqual(r.alignment, { reference: 'bracket.step', fit: { rms: 0.031, matched: 40000 } })
  assert.deepEqual([r.figures.verdict.pass, r.figures.verdict.untold, r.figures.verdict.errorMm], [true, false, r.check.errorMm])
  assert.deepEqual([r.plan, r.trim, r.temperature], [null, null, null])
  // Written and read back as it was; a layout newer than this app's is refused, not guessed at.
  const file = path.join(tmp, recordName('bracket'))
  writeRecord(file, r)
  assert.deepEqual(readRecord(file), r)
  fs.writeFileSync(path.join(tmp, 'newer.json'), JSON.stringify({ ...r, record: 99 }))
  assert.equal(readRecord(path.join(tmp, 'newer.json')), null)
})

test('the same scan and record give the same report, to the figures printed', async () => {
  // The report is made from the run's result alone: made twice, the same bytes, so its fingerprint in the record holds.
  const a = path.join(tmp, 'a.md')
  const b = path.join(tmp, 'b.md')
  fs.writeFileSync(a, renderReport(finished()))
  fs.writeFileSync(b, renderReport(finished()))
  assert.equal(await fingerprint(a), await fingerprint(b))
  assert.match(fs.readFileSync(a, 'utf8'), /The scanner’s last check: its calibration “MetroY bench” of 2026-11-23/)
  // A figure changed behind it: another report, another fingerprint.
  const moved = finished()
  moved.review.withinT = 99.5
  fs.writeFileSync(b, renderReport(moved))
  assert.notEqual(await fingerprint(a), await fingerprint(b))
})

test('a scan fused here from the scanner’s frames is a trial, in the record and on every report; one its own program fused is not (REQ-42)', () => {
  const capture = keptCapture({ from: 'revopoint', software: 'Revo Scan', kind: 'cloud', spacing: 0.1, fused: true, temperature: { scanner: 29.33, calibrated: 27.1 } })
  const own = { ...capture, fused: false }
  assert.deepEqual([trialOf(capture), trialOf(own), trialOf(null)], ['own fusion', null, null])
  const of = (c) => {
    const result = { ...finished(), capture: c }
    const data = inspectionData(result)
    return {
      record: recordOf({ job: { capture: c }, result }),
      data,
      papers: [renderReport(result), renderInspection(result, { outDir: tmp, base: 'bracket' }), reportHtml(reportOf({ scans: [], steps: [] }, { capture: c }))],
      csv: inspectionCsv(data),
    }
  }
  const [mine, theirs] = [of(capture), of(own)]
  assert.deepEqual([mine.record.trial, mine.data.trial, theirs.record.trial, theirs.data.trial], ['own fusion', 'own fusion', null, null])
  assert.match(mine.csv, /\r\ntrial,own fusion\r\n/)
  assert.doesNotMatch(theirs.csv, /trial/)
  for (const text of mine.papers) assert.match(text, /Trial: the points of this scan were put together here from Revo Scan’s saved frames/)
  for (const text of theirs.papers) assert.doesNotMatch(text, /Trial:/)
  // Beside the verdict itself on paper.
  assert.match(mine.papers[1], /a trial, as said above/)
  // The scanner's temperature with it, where it was read (Y88).
  assert.deepEqual([theirs.record.temperature, recordOf({ job: { capture: keptCapture({ from: 'revopoint' }) } }).temperature], [{ scanner: 29.33, calibrated: 27.1 }, null])
})

test('opened later, what has changed behind the report is said', () => {
  const r = recordOf({ result: finished(), files: [{ name: 'bracket.ply', bytes: 10, sha256: 'aaa' }, { name: 'bracket.step', bytes: 5, sha256: 'bbb' }], versions: { app: '1.2.3' } })
  const cal = (x) => ({ id: 'cal-a', name: 'MetroY bench', created: '2026-11-23T08:00:00.000Z', scanner: '0123456789abcdef', ...x })
  // Nothing changed.
  assert.deepEqual(changedSince(r, { calibrations: [cal()], files: new Map([['bracket.ply', 'aaa'], ['bracket.step', 'bbb']]), app: '1.2.3' }), [])
  // The scan changed, the CAD part gone, a newer calibration of the same scanner, another app.
  const c = changedSince(r, { calibrations: [cal(), cal({ id: 'cal-b', name: 'After the move', created: '2026-12-01T08:00:00.000Z' })], files: new Map([['bracket.ply', 'ccc'], ['bracket.step', null]]), app: '1.3.0' })
  assert.deepEqual(c.map((x) => x.kind), ['file', 'file', 'calibration', 'app'])
  assert.match(c[2].words, /"After the move" of 2026-12-01/)
  // Another scanner's newer calibration is none of this report's business; the one used gone is.
  assert.deepEqual(changedSince(r, { calibrations: [cal(), cal({ id: 'cal-c', name: 'Other', scanner: 'fedcba9876543210', created: '2026-12-02T00:00:00.000Z' })] }), [])
  assert.match(changedSince(r, { calibrations: [] })[0].words, /no longer in Settings/)
})
