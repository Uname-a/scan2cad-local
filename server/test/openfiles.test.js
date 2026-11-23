// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scansIn, filesOf, openScans } from '../src/openfiles.js'
import { parseArgs, expandInputs, controlFile } from '../bin/scan2cad.mjs'

const folder = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-open-'))
  for (const f of ['part.obj', 'part.mtl', 'skin.png', 'part.png', 'other.stl', 'notes.txt.bak', 'cloud.xyz']) fs.writeFileSync(path.join(d, f), f === 'part.mtl' ? 'newmtl a\nmap_Kd skin.png\n' : 'x')
  return d
}

test('the scans among a launch\'s arguments: existing scan files, not switches or other files', () => {
  const d = folder()
  const argv = ['--hidden', path.join(d, 'part.obj'), path.join(d, 'part.mtl'), path.join(d, 'missing.stl'), path.join(d, 'cloud.xyz'), '.']
  assert.deepEqual(scansIn(argv), [path.join(d, 'part.obj'), path.join(d, 'cloud.xyz')])
  // Named relative to the folder a second copy was started in (PLAN BUG-5).
  assert.deepEqual(scansIn(['other.stl', 'missing.stl'], d), [path.join(d, 'other.stl')])
  assert.deepEqual(scansIn(['other.stl']), [])
  fs.rmSync(d, { recursive: true, force: true })
})

test('a scan with its sidecars: the same base name, and the images its MTL names', () => {
  const d = folder()
  assert.deepEqual(filesOf(path.join(d, 'part.obj')).map((f) => path.basename(f)).sort(), ['part.mtl', 'part.obj', 'part.png', 'skin.png'])
  assert.deepEqual(filesOf(path.join(d, 'other.stl')).map((f) => path.basename(f)), ['other.stl'])
  fs.rmSync(d, { recursive: true, force: true })
})

test('opened scans become started jobs, their files copied in', () => {
  const d = folder()
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-jobs-'))
  const made = []
  const started = []
  const jobs = {
    create: (o) => (made.push(o), { id: `j${made.length}` }),
    inputPath: (id, name) => (fs.mkdirSync(path.join(into, id), { recursive: true }), path.join(into, id, name)),
    start: (id) => started.push(id),
  }
  const ids = openScans(jobs, [path.join(d, 'part.obj'), path.join(d, 'other.stl')])
  assert.deepEqual(ids, ['j1', 'j2'])
  assert.deepEqual(started, ['j1', 'j2'])
  assert.deepEqual(made.map((m) => [m.name, m.source]), [['part.obj', 'opened'], ['other.stl', 'opened']])
  assert.ok(fs.existsSync(path.join(into, 'j1', 'skin.png')))
  fs.rmSync(d, { recursive: true, force: true })
  fs.rmSync(into, { recursive: true, force: true })
})

test('the command line: its options, the scans it is given, where it finds the app', () => {
  const o = parseArgs(['a.stl', '--out', 'cad', '--tolerance', '0.05', '--units', 'in', '--broken', 'piece', '--no-wait', '-q'])
  assert.deepEqual(o.inputs, ['a.stl'])
  assert.equal(o.out, 'cad')
  assert.equal(o.tolerance, 0.05)
  assert.equal(o.units, 'in')
  assert.deepEqual(o.broken, { mode: 'piece' })
  assert.equal(o.wait, false)
  assert.equal(o.quiet, true)
  assert.throws(() => parseArgs(['--tolerance', '-1']), /above 0/)
  assert.throws(() => parseArgs(['--broken', 'half']), /whole or piece/)
  assert.throws(() => parseArgs(['--what']), /Unknown option/)
  const d = folder()
  assert.deepEqual(expandInputs([d]).map((f) => path.basename(f)).sort(), ['cloud.xyz', 'other.stl', 'part.obj'])
  assert.deepEqual(expandInputs([path.join(d, '*.obj')]).map((f) => path.basename(f)), ['part.obj'])
  assert.throws(() => expandInputs([path.join(d, 'part.mtl')]), /Not a scan/)
  assert.throws(() => expandInputs([path.join(d, '*.step')]), /Nothing matches/)
  fs.rmSync(d, { recursive: true, force: true })
  assert.equal(controlFile({ APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'win32'), path.join('C:\\Users\\a\\AppData\\Roaming', 'Scan2CAD Local', 'control.json'))
  assert.equal(controlFile({ SCANLOCAL_USER_DATA: '/tmp/ud' }, 'linux'), path.join('/tmp/ud', 'control.json'))
})
