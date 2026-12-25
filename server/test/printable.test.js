// SPDX-License-Identifier: AGPL-3.0-only
// The printable files: threads loosened for them alone and set back; the
// slicers found on this computer; what the report says.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { clearanceEdits, withPrintClearance } from '../src/printable.js'
import { renderReport } from '../src/report.js'

const require = createRequire(import.meta.url)
const { findSlicers } = require('../../desktop/slicers.cjs')

/** An engine stand-in with two threads, one drawn to print already. */
function engine({ refuse = false } = {}) {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push({ tool, args })
    if (tool === 'reverse_feature_list' && args.detail === 'brief') {
      return { json: { features: [{ id: 3, name: 'Thread M6', kind: 'thread', status: 'ok' }, { id: 4, name: 'Print thread', kind: 'thread', status: 'ok' }, { id: 5, name: 'Bore', kind: 'hole', status: 'ok' }] } }
    }
    if (tool === 'reverse_feature_list') return { json: { id: args.feature, kind: 'thread', offset: args.feature === 4 ? 0.3 : 0 } }
    if (tool === 'reverse_feature_update') return { json: { updated: args.features.map(() => ({ status: refuse ? 'failed' : 'ok' })) } }
    return { json: {} }
  }
  return { calls, tryCall }
}

test('the threads without a print offset of their own are loosened', () => {
  const t = [{ id: 3, offset: 0 }, { id: 4, offset: 0.3 }]
  assert.deepEqual(clearanceEdits(t, 0.15), [{ feature: 3, set: { offset: 0.15 } }])
  assert.deepEqual(clearanceEdits(t, 0), [])
})

test('the printable files are exported with the threads loosened, then they are set back', async () => {
  const { calls, tryCall } = engine()
  const order = []
  const r = await withPrintClearance({ tryCall, clearanceMm: 0.15 }, async () => order.push(calls.map((c) => c.tool).join(',')))
  assert.deepEqual(r, { threads: 1, clearanceMm: 0.15 })
  assert.match(order[0], /reverse_feature_update$/, 'exported after the update')
  assert.equal(calls.at(-1).tool, 'history_undo', 'set back after')
  assert.deepEqual(calls.find((c) => c.tool === 'reverse_feature_update').args.features, [{ feature: 3, set: { offset: 0.15 } }])
})

test('threads that will not build looser: set back first, the files exported as built', async () => {
  const { calls, tryCall } = engine({ refuse: true })
  let exported = 0
  const r = await withPrintClearance({ tryCall, clearanceMm: 0.15 }, async () => {
    exported++
    assert.equal(calls.at(-1).tool, 'history_undo', 'undone before the export')
  })
  assert.equal(exported, 1)
  assert.deepEqual(r, { threads: 0, refused: true })
})

test('no threads, or no clearance: the files exported as they are', async () => {
  let n = 0
  const tryCall = async () => ({ json: { features: [] } })
  assert.deepEqual(await withPrintClearance({ tryCall, clearanceMm: 0.15 }, async () => n++), { threads: 0 })
  assert.equal(n, 1)
})

test('slicers found where they install (Windows) and on the PATH (Linux)', () => {
  const have = new Set(['C:\\Program Files\\OrcaSlicer\\orca-slicer.exe', 'C:\\Program Files\\QIDIStudio\\qidi-studio.exe', 'C:\\Program Files\\UltiMaker Cura 5.9.0\\UltiMaker-Cura.exe'])
  const win = findSlicers({
    platform: 'win32',
    env: { ProgramFiles: 'C:\\Program Files' },
    isFile: (f) => have.has(f),
    listDir: () => ['UltiMaker Cura 5.7.1', 'UltiMaker Cura 5.9.0', 'Other'],
  })
  assert.deepEqual(win.map((s) => s.id), ['orca', 'qidi', 'cura'])
  assert.equal(win[2].exe, 'C:\\Program Files\\UltiMaker Cura 5.9.0\\UltiMaker-Cura.exe')
  // The newest by number, not as text: 5.10 after 5.9 (PLAN BUG-5).
  const cura = findSlicers({ platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, isFile: (f) => /Cura 5\./.test(f), listDir: () => ['UltiMaker Cura 5.10.0', 'UltiMaker Cura 5.9.0', 'UltiMaker Cura 5.10.1'] })
  assert.deepEqual(cura.map((s) => s.exe), ['C:\\Program Files\\UltiMaker Cura 5.10.1\\UltiMaker-Cura.exe'])
  const linux = findSlicers({ platform: 'linux', env: { PATH: '/usr/bin:/opt/bin', HOME: '/home/u' }, isFile: (f) => ['/opt/bin/prusa-slicer', '/var/lib/flatpak/exports/bin/com.bambulab.BambuStudio'].includes(f) })
  assert.deepEqual(linux.map((s) => s.name), ['Bambu Studio', 'PrusaSlicer'])
  assert.deepEqual(findSlicers({ platform: 'darwin', env: {}, isFile: () => true }), [])
})

test('the report names the files to print and the threads loosened', () => {
  const base = { name: 'p', status: 'done', route: 'agent', prep: [], warnings: [], tolerance: { T: 0.1 }, review: {}, stl: { file: 'p.stl', manifold: true, triangles: 10, volume: 5, bodyVolume: 0 }, threeMf: { file: 'p.3mf' } }
  assert.match(renderReport({ ...base, printable: { threads: 2, clearanceMm: 0.15 } }), /\| To print \| `p\.stl` and `p\.3mf`; 2 threads 0\.15 mm looser to print — the STEP keeps them nominal \|/)
  assert.match(renderReport({ ...base, printable: { threads: 0 } }), /\| To print \| `p\.stl` and `p\.3mf` \|/)
})
