// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Folders left behind or written over: the engine's empty work folder among a changed part's files (AUDIT-2026-11-30
// R5), and the command line's and MCP bridge's "<name> CAD" folder (AUDIT-2026-11-30 J10).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dropEmptyWork, dropWorkFile } from '../src/provenance.js'
import { freeFolder } from '../bin/scan2cad.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-work-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

test('R5: a cut answer read and taken away leaves no empty folder; a folder with something in it stays', () => {
  const dir = path.join(tmp, 'job1')
  const work = path.join(dir, 'out', 'banana-scan-work', 'answers')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(dir, 'out', 'part.step'), 'step')
  const file = path.join(work, 'probe.json')
  fs.writeFileSync(file, '{}')
  dropWorkFile(file, dir)
  assert.ok(!fs.existsSync(path.join(dir, 'out', 'banana-scan-work')), 'the empty folders gone')
  assert.ok(fs.existsSync(path.join(dir, 'out', 'part.step')), 'out/ and the part’s files stay')
  // Another answer still there: kept, and its folder.
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, 'a.json'), '{}')
  fs.writeFileSync(path.join(work, 'b.json'), '{}')
  dropWorkFile(path.join(work, 'a.json'), dir)
  assert.ok(fs.existsSync(path.join(work, 'b.json')))
  // Never a file outside the job's folder.
  const outside = path.join(tmp, 'outside.json')
  fs.writeFileSync(outside, '{}')
  dropWorkFile(outside, dir)
  assert.ok(fs.existsSync(outside))
})

test('R5: the engine’s work folder in out/ is taken away at the end when nothing is in it', () => {
  const out = path.join(tmp, 'job2', 'out')
  fs.mkdirSync(path.join(out, 'banana-scan-work', 'answers'), { recursive: true })
  dropEmptyWork(out)
  assert.ok(!fs.existsSync(path.join(out, 'banana-scan-work')))
  assert.ok(fs.existsSync(out))
  fs.mkdirSync(path.join(out, 'banana-scan-work'), { recursive: true })
  fs.writeFileSync(path.join(out, 'banana-scan-work', 'kept.json'), '{}')
  dropEmptyWork(out)
  assert.ok(fs.existsSync(path.join(out, 'banana-scan-work', 'kept.json')), 'a file in it: left')
  dropEmptyWork(path.join(tmp, 'none'))
})

test('J10: the part’s files go to a folder that holds nothing yet: "<name> CAD", else "<name> CAD (2)" and on', () => {
  const want = path.join(tmp, 'bracket CAD')
  assert.equal(freeFolder(want), want, 'not there: itself')
  fs.mkdirSync(want)
  assert.equal(freeFolder(want), want, 'there and empty: itself')
  fs.writeFileSync(path.join(want, 'bracket.step'), 'earlier')
  assert.equal(freeFolder(want), `${want} (2)`)
  fs.mkdirSync(`${want} (2)`)
  fs.writeFileSync(path.join(`${want} (2)`, 'bracket.step'), 'another')
  assert.equal(freeFolder(want), `${want} (3)`)
  // A file of that name is no folder for the part either.
  const asFile = path.join(tmp, 'plate CAD')
  fs.writeFileSync(asFile, 'x')
  assert.equal(freeFolder(asFile), `${asFile} (2)`)
  assert.equal(fs.readFileSync(path.join(want, 'bracket.step'), 'utf8'), 'earlier', 'nothing written over')
})
