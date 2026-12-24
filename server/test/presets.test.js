// SPDX-License-Identifier: AGPL-3.0-only
// Presets for parts (AUDIT F4): held by the settings' checks, made into a
// job's details, and found by the inbox for scans saved unattended — in a
// subfolder named after a preset, or with a details file beside the scan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULTS, MAX_PRESETS, Settings, checkValues } from '../src/settings.js'
import { describe, jobDetails, readDetailsFile } from '../src/presets.js'
import { Inbox } from '../src/inbox.js'

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-presets-'))
const ALU = { name: 'Alu bracket', material: 'Aluminium 6061', process: 'machined', tolerance: 0.05, description: 'M5 clearance holes' }

test('presets are held: named, once each, their fields text of a length, the tolerance in range', () => {
  const d = checkValues({ ...structuredClone(DEFAULTS), presets: [ALU, { name: ' alu BRACKET ', material: 'other' }, { name: '' }, null, [1], { name: 'Cast', tolerance: 500, material: 7, description: 'a\nb\u0007' }] })
  assert.deepEqual(
    d.presets.map((p) => [p.name, p.material, p.tolerance, p.description]),
    [
      ['Alu bracket', 'Aluminium 6061', 0.05, 'M5 clearance holes'],
      ['Cast', '', null, 'a\nb'],
    ],
  )
  assert.deepEqual(checkValues({ ...structuredClone(DEFAULTS), presets: 'lots' }).presets, [])
  const many = Array.from({ length: MAX_PRESETS + 5 }, (_, i) => ({ name: `p${i}` }))
  assert.equal(checkValues({ ...structuredClone(DEFAULTS), presets: many }).presets.length, MAX_PRESETS)
})

test('presets are saved and read back; the naming pattern and the monthly limit are held too', () => {
  const file = path.join(scratch(), 'settings.json')
  const s = new Settings(file)
  s.update({ presets: [ALU], pipeline: { fileNames: '{date}_{name}', exportStlInches: true }, llm: { maxMonthUsd: 40 } })
  const again = new Settings(file).get()
  assert.equal(again.presets[0].name, 'Alu bracket')
  assert.equal(again.pipeline.fileNames, '{date}_{name}')
  assert.equal(again.pipeline.exportStlInches, true)
  assert.equal(again.llm.maxMonthUsd, 40)
  s.update({ pipeline: { fileNames: '../{name}' }, llm: { maxMonthUsd: -3 } })
  assert.equal(s.get().pipeline.fileNames, '{name}', 'a folder in the pattern: back to the default')
  assert.equal(s.get().llm.maxMonthUsd, 0)
  s.update({ presets: [] })
  assert.deepEqual(s.get().presets, [], 'the list replaced as a whole')
})

test("a job's details from a preset, a field given over it winning", () => {
  assert.equal(describe({ material: 'Steel', process: 'cast', description: 'A hub' }), 'Material: Steel. Process: cast. A hub')
  const d = jobDetails([ALU], { preset: 'alu bracket' })
  assert.deepEqual(d, { description: 'Material: Aluminium 6061. Process: machined. M5 clearance holes', tolerance: 0.05, preset: 'Alu bracket', unknown: null, material: 'Aluminium 6061', process: 'machined' })
  const over = jobDetails([ALU], { preset: 'Alu bracket', material: 'Aluminium 7075', tolerance: 0.1, description: '' })
  assert.equal(over.description, 'Material: Aluminium 7075. Process: machined. M5 clearance holes')
  assert.equal(over.tolerance, 0.1)
  const unknown = jobDetails([ALU], { preset: 'Nope', process: 'printed' })
  assert.equal(unknown.unknown, 'Nope')
  assert.equal(unknown.preset, null)
  assert.equal(unknown.description, 'Process: printed.')
})

test('a details file: read when it holds details, refused plainly when it does not', () => {
  const dir = scratch()
  const f = path.join(dir, 'part.json')
  fs.writeFileSync(f, '﻿{"preset": "Alu bracket", "tolerance": "0.02", "extra": 1}')
  assert.deepEqual(readDetailsFile(f), { preset: 'Alu bracket', tolerance: 0.02 })
  fs.writeFileSync(f, '[1, 2]')
  assert.match(readDetailsFile(f).error, /not an object/)
  fs.writeFileSync(f, '{nope')
  assert.match(readDetailsFile(f).error, /not JSON/)
})

/** A stand-in job store that keeps what each job was made with. */
function fakeJobs(root) {
  const made = []
  return {
    made,
    create(fields) {
      const id = `j${made.length}`
      fs.mkdirSync(path.join(root, id, 'input'), { recursive: true })
      const job = { id, ...fields }
      made.push(job)
      return job
    },
    markPreset(job, name) {
      job.preset = name
      return job
    },
    inputPath: (id, n) => path.join(root, id, 'input', n),
    start: () => {},
    remove: () => {},
  }
}

test("the inbox: a subfolder named after a preset gives its scans that preset; a details file beside a scan, its own", async () => {
  const tmp = scratch()
  const folder = path.join(tmp, 'inbox')
  const jobs = fakeJobs(path.join(tmp, 'jobs'))
  const logs = []
  const presets = [ALU, { name: 'Cast iron', material: 'Grey iron', process: 'cast', tolerance: 0.3, description: '' }]
  const inbox = new Inbox({ jobs, folder, log: (m) => logs.push(m), presets: () => presets })
  fs.mkdirSync(path.join(folder, 'alu bracket'), { recursive: true })
  fs.mkdirSync(path.join(folder, 'not a preset'), { recursive: true })
  fs.writeFileSync(path.join(folder, 'alu bracket', 'left.stl'), 'solid a')
  fs.writeFileSync(path.join(folder, 'not a preset', 'skipped.stl'), 'solid s')
  fs.writeFileSync(path.join(folder, 'hub.stl'), 'solid h')
  fs.writeFileSync(path.join(folder, 'hub.json'), JSON.stringify({ preset: 'Cast iron', description: 'Pump hub', tolerance: 0.2, partNumber: 'PH-7', customer: 'Pumps Ltd' }))
  fs.writeFileSync(path.join(folder, 'plain.stl'), 'solid p')
  fs.writeFileSync(path.join(folder, 'bad.stl'), 'solid b')
  fs.writeFileSync(path.join(folder, 'bad.json'), '{oops')
  const t0 = Date.now()
  await inbox.scan(t0)
  const made = await inbox.scan(t0 + 5000)
  assert.equal(made.length, 4)
  const byName = Object.fromEntries(jobs.made.map((j) => [j.name, j]))
  assert.equal(byName['left.stl'].preset, 'Alu bracket')
  assert.equal(byName['left.stl'].description, 'Material: Aluminium 6061. Process: machined. M5 clearance holes')
  assert.equal(byName['left.stl'].tolerance, 0.05)
  assert.equal(byName['hub.stl'].preset, 'Cast iron')
  assert.equal(byName['hub.stl'].description, 'Material: Grey iron. Process: cast. Pump hub')
  assert.deepEqual(byName['hub.stl'].fields, { partNumber: 'PH-7', customer: 'Pumps Ltd', material: 'Grey iron', process: 'cast' }, 'the part’s own fields (STUDIO.md W53)')
  assert.equal(byName['hub.stl'].tolerance, 0.2, "the file's tolerance over the preset's")
  assert.equal(byName['plain.stl'].description, '')
  assert.equal(byName['plain.stl'].preset, undefined)
  assert.equal(byName['bad.stl'].description, '', 'a details file that is not JSON: the scan goes in without it')
  assert.ok(logs.some((l) => /bad\.json was not read as details/.test(l)))
  assert.ok(!byName['skipped.stl'], 'a subfolder not named after a preset is not watched')
  // Each set aside with its details file, in its own folder's processed/.
  assert.ok(fs.existsSync(path.join(folder, 'alu bracket', 'processed', 'left.stl')))
  assert.ok(fs.existsSync(path.join(folder, 'processed', 'hub.json')))
  assert.ok(fs.existsSync(path.join(folder, 'not a preset', 'skipped.stl')))
})
