// SPDX-License-Identifier: AGPL-3.0-only
// A part's own fields (STUDIO.md W53): kept with the job, changed where its description can be, printed in the head of
// the report and of the inspection PDF, found by the list's search, and not told to the AI model.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-fields-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'svc')
process.env.SCANLOCAL_PORT = '0'
// Only now: what these load reads the folders above as it is loaded (config.js), and an import at the top comes first.
const { changedFields, fieldLines, fieldsOf, printedFields } = await import('../src/partfields.js')
const { renderReport } = await import('../src/report.js')
const { renderInspection } = await import('../src/inspection.js')
const { foundBy, foundIn, foundWords } = await import('../public/partsearch.js')
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})
/** Never the app's own folder: these tests write parts and delete files. */
assert.ok(path.resolve(svc.jobs.dir).startsWith(path.resolve(tmp)), `the test's service is on ${svc.jobs.dir}`)
const post = async (at, body) => {
  const r = await fetch(`${svc.url.replace(/\/$/, '')}${at}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

test('kept: only those filled in, on one line but for the note, none too long', () => {
  assert.deepEqual(fieldsOf({ partNumber: ' A-1\n ', revision: '', customer: null, note: 'one\ntwo', other: 'x' }), { partNumber: 'A-1', note: 'one\ntwo' })
  assert.equal(fieldsOf({ partNumber: 1234 }).partNumber, '1234')
  assert.equal(fieldsOf({ revision: 'x'.repeat(99) }).revision.length, 40)
  assert.deepEqual(fieldsOf(null), {})
  assert.deepEqual(fieldsOf({ project: ' Pumps ', serial: 17, inspector: 'M. B.' }), { project: 'Pumps', serial: '17', inspector: 'M. B.' })
})

test('printed: the material and process apart from the description’s other words, each once', () => {
  const job = { description: 'Material: Steel. Process: cast. A pump hub', fields: { material: 'Steel', process: 'cast', partNumber: 'PH-7' } }
  assert.deepEqual(printedFields(job), { partNumber: 'PH-7', material: 'Steel', process: 'cast', description: 'A pump hub' })
  assert.deepEqual(fieldLines(printedFields(job), (s) => s).map((x) => x.label), ['Part number', 'Material', 'Process', 'Description'])
  assert.deepEqual(fieldLines({ inspector: 'B', serial: '3', project: 'P' }, (s) => s).map((x) => x.label), ['Project', 'Serial number', 'Inspector'])
  // A part made before there were fields: its description whole.
  assert.deepEqual(printedFields({ description: 'Material: Steel. A hub' }), { description: 'Material: Steel. A hub' })
  assert.deepEqual(printedFields({ description: '' }), {})
})

test('changed: one taken out, one put in; a material written over in the description is not kept beside it', () => {
  const was = { partNumber: 'PH-7', material: 'Steel' }
  assert.deepEqual(changedFields(was, { partNumber: '', revision: 'C' }), { material: 'Steel', revision: 'C' })
  assert.deepEqual(changedFields(was, {}, 'Material: Steel. A longer hub'), was)
  assert.deepEqual(changedFields(was, {}, 'Material: Brass. A hub'), { partNumber: 'PH-7' })
})

const RESULT = { name: 'hub.stl', status: 'done', route: 'profile', scanFile: 'hub.stl', finished: '2026-12-23T10:00:00Z', tolerance: { T: 0.1 }, review: { withinT: 98 }, warnings: [], prep: [], fields: { partNumber: 'PH|7', revision: 'B', customer: 'Smith <& Sons>', material: 'Steel', process: 'cast', description: 'A pump hub', note: 'first\nsecond' } }

test('in the head of the report, before the scan’s own lines', () => {
  const md = renderReport(RESULT)
  assert.match(md, /\| Part number \| PH\/7 \|\n\| Revision \| B \|\n\| Customer \| Smith <& Sons> \|\n\| Material \| Steel \|\n\| Process \| cast \|\n\| Description \| A pump hub \|\n\| Note \| first second \|\n\| Scan \|/)
  assert.doesNotMatch(renderReport({ ...RESULT, fields: {} }), /Part number|Customer/)
  assert.doesNotMatch(renderReport({ ...RESULT, fields: undefined }), /Part number|Customer/)
})

test('in the head of the inspection PDF, before the verdict', () => {
  const html = renderInspection(RESULT, { outDir: tmp, base: 'none' })
  assert.match(html, /<dt>Part number<\/dt><dd>PH\|7<\/dd>/)
  assert.match(html, /<dt>Customer<\/dt><dd>Smith &lt;&amp; Sons&gt;<\/dd>/)
  assert.match(html, /<div class="wide"><dt>Note<\/dt><dd>first\nsecond<\/dd>/)
  assert.ok(html.indexOf('<dl class="fields">') < html.indexOf('<div class="tiles">'))
  assert.doesNotMatch(renderInspection({ ...RESULT, fields: {} }, { outDir: tmp, base: 'none' }), /<dl/)
})

test('found by the search: the name, the description and each field, case aside', () => {
  const job = { name: 'hub.stl', description: 'A pump hub', fields: { partNumber: 'PH-7', customer: 'Smith & Sons', note: 'for the spare' } }
  for (const q of ['', '  ', 'HUB', 'pump', 'ph-7', 'smith', ' spare ']) assert.ok(foundBy(job, q), q)
  assert.ok(!foundBy(job, 'bracket'))
  assert.ok(foundBy({ ...job, group: 'Bracket set' }, 'bracket'), 'the group it is in')
  assert.ok(foundBy({ name: 'old.stl' }, 'old') && !foundBy({ name: 'old.stl' }, 'ph'))
  // Where, for a row whose name does not say it.
  assert.equal(foundIn(job, 'hub'), null, 'its name has it')
  assert.equal(foundIn(job, ''), null)
  assert.equal(foundIn(job, 'bracket'), null, 'not found at all')
  assert.deepEqual(foundIn({ ...job, group: 'Bracket set' }, 'bracket'), { key: 'group', text: 'Bracket set' })
  assert.equal(foundWords({ ...job, group: 'Bracket set' }, 'BRACKET'), 'Group: Bracket set')
  const long = foundIn({ name: 'x', description: 'A long line about the housing of a pump,\nwith a flange that was worn through on one side and mended by hand before' }, 'flange')
  assert.equal(long.key, 'description')
  assert.match(long.text, /^….*flange that was worn.*…$/)
  assert.ok(long.text.length < 80)
})

test('the service: made with a scan, changed before its first run, copied when built again', async () => {
  const made = await post('/api/jobs', { name: 'hub.stl', description: 'A hub', material: 'Steel', partNumber: 'PH-7', customer: 'Smith' })
  assert.deepEqual(made.body.fields, { partNumber: 'PH-7', customer: 'Smith', material: 'Steel' })
  assert.equal(made.body.description, 'Material: Steel. A hub', 'what the AI model reads has none of the four in it')
  const id = made.body.id
  const changed = await post(`/api/jobs/${id}/details`, { revision: 'C', customer: '' })
  assert.deepEqual(changed.body.fields, { partNumber: 'PH-7', revision: 'C', material: 'Steel' })
  fs.writeFileSync(svc.jobs.inputPath(id, 'hub.stl'), 'solid')
  Object.assign(svc.jobs.get(id), { status: 'done', frame: {} })
  assert.equal((await post(`/api/jobs/${id}/details`, { revision: 'D' })).status, 409, 'as the description: set before the first run')
  svc.jobs.start = (x) => svc.jobs.get(x)
  assert.deepEqual(svc.jobs.runAgain(id, { provider: 'none' }).fields, { partNumber: 'PH-7', revision: 'C', material: 'Steel' })
  delete svc.jobs.start
})
