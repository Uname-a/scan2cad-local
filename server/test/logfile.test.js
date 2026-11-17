// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The app's log kept to a size (desktop/logfile.cjs, AUDIT R5): at the limit
// scan2cad.log becomes .1, the older ones move up, and only `keep` are kept.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { RotatingLog, rotate, logLimit, LOG_MAX_BYTES, LOG_KEEP } = require('../../desktop/logfile.cjs')

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-log-'))
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null)

test('5 MB and three old files by default; SCANLOCAL_LOG_MAX_BYTES for a test', () => {
  assert.equal(LOG_MAX_BYTES, 5 * 1024 * 1024)
  assert.equal(LOG_KEEP, 3)
  assert.equal(logLimit({}), LOG_MAX_BYTES)
  assert.equal(logLimit({ SCANLOCAL_LOG_MAX_BYTES: '2000' }), 2000)
  for (const bad of ['0', '-5', 'lots', '']) assert.equal(logLimit({ SCANLOCAL_LOG_MAX_BYTES: bad }), LOG_MAX_BYTES, bad)
})

test('the log rotates before a line would take it past the limit, keeping three old files', (t) => {
  const dir = scratch()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'config', 'scan2cad.log')
  const log = new RotatingLog(file, { maxBytes: 20, keep: 3 })
  // Ten bytes a line: two lines a file.
  for (let i = 0; i < 9; i++) assert.ok(log.write(`line ${i}...\n`))
  assert.equal(read(file), 'line 8...\n')
  assert.equal(read(`${file}.1`), 'line 6...\nline 7...\n')
  assert.equal(read(`${file}.2`), 'line 4...\nline 5...\n')
  assert.equal(read(`${file}.3`), 'line 2...\nline 3...\n')
  assert.equal(read(`${file}.4`), null, 'the oldest is dropped')
  for (const f of [file, `${file}.1`, `${file}.2`, `${file}.3`]) assert.ok(fs.statSync(f).size <= 20)
})

test('a log already near the limit from an earlier start rotates at the first line', (t) => {
  const dir = scratch()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'scan2cad.log')
  fs.writeFileSync(file, 'x'.repeat(95))
  const log = new RotatingLog(file, { maxBytes: 100, keep: 3 })
  log.write('a new start\n')
  assert.equal(read(file), 'a new start\n')
  assert.equal(read(`${file}.1`), 'x'.repeat(95))
})

test('a single line longer than the limit is still written, in a file of its own', (t) => {
  const dir = scratch()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'scan2cad.log')
  const log = new RotatingLog(file, { maxBytes: 10, keep: 2 })
  log.write('short\n')
  log.write('a line far longer than ten bytes\n')
  log.write('next\n')
  assert.equal(read(file), 'next\n')
  assert.equal(read(`${file}.1`), 'a line far longer than ten bytes\n')
  assert.equal(read(`${file}.2`), 'short\n')
})

test('the size is counted in bytes, not characters', (t) => {
  const dir = scratch()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'scan2cad.log')
  const log = new RotatingLog(file, { maxBytes: 12, keep: 1 })
  log.write('ünïcödé\n') // 12 bytes, 8 characters
  log.write('b\n')
  assert.equal(read(file), 'b\n')
  assert.equal(read(`${file}.1`), 'ünïcödé\n')
})

test('a log deleted or moved while the app runs is started again; a log that cannot be written is no reason to stop', (t) => {
  const dir = scratch()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'scan2cad.log')
  const log = new RotatingLog(file, { maxBytes: 100, keep: 3 })
  log.write('one\n')
  fs.rmSync(file)
  log.write('two\n')
  assert.equal(read(file), 'two\n')
  // A folder where the log should be: the line is dropped, nothing thrown, and the folder is never rotated away.
  const blocked = new RotatingLog(path.join(dir, 'blocked'), { maxBytes: 100 })
  fs.mkdirSync(path.join(dir, 'blocked'))
  assert.equal(blocked.write('lost\n'), false)
  assert.ok(fs.statSync(path.join(dir, 'blocked')).isDirectory())
  assert.equal(fs.existsSync(path.join(dir, 'blocked.1')), false)
})

test('rotate on its own: shifts the files up and drops the one past keep', (t) => {
  const dir = scratch()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'a.log')
  fs.writeFileSync(file, '0')
  fs.writeFileSync(`${file}.1`, '1')
  fs.writeFileSync(`${file}.2`, '2')
  rotate(file, 2)
  assert.equal(read(file), null)
  assert.equal(read(`${file}.1`), '0')
  assert.equal(read(`${file}.2`), '1')
  assert.equal(read(`${file}.3`), null)
  rotate(path.join(dir, 'none.log'), 3) // nothing there: nothing to do
})
