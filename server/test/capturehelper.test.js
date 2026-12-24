// SPDX-License-Identifier: AGPL-3.0-only
// The graphics card helper as it is built and shipped (CAPTURE.md Y55): its compiled kernels are those of the source
// beside them, an installer without it, with an old one or with NVIDIA's run-time in it is refused, and the choice of
// what fusion runs on falls back to the processor where the card cannot do it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { cardState, chooseCells, withFallback } from '../src/capture/compute.js'
import { makeScannerBridge } from '../src/capture/bridge.js'
import revopoint from '../src/capture/brands/revopoint/index.js'
import { Settings } from '../src/settings.js'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const { checkCaptureHelper } = createRequire(import.meta.url)('../../desktop/build/after-pack.cjs')
const { kernelSourceHash, ptxSourceHash } = await import('../../scripts/build-capture-helper.mjs')

const made = []
const temp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-helper-'))
  made.push(d)
  return d
}
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

test("the kernels kept compiled are the source's, for Turing cards and drivers since CUDA 11", () => {
  const ptx = fs.readFileSync(path.join(repo, 'native', 'capture-helper', 's2c-capture.ptx'), 'utf8').replace(/\r\n/g, '\n')
  assert.equal(ptxSourceHash(ptx), kernelSourceHash(), 'run node scripts/build-capture-helper.mjs --kernels')
  assert.match(ptx, /^\.version 7\.0$/m)
  assert.match(ptx, /^\.target sm_75$/m)
  const cpp = fs.readFileSync(path.join(repo, 'native', 'capture-helper', 's2c-capture.cpp'), 'utf8')
  const names = [.../NAMES\[KERNEL_COUNT\] = \{([^}]+)\}/.exec(cpp)[1].matchAll(/"(\w+)"/g)].map((m) => m[1])
  assert.equal(names.length, 7)
  for (const n of names) assert.match(ptx, new RegExp(`\\.entry ${n}\\(`), `${n} is among the kernels`)
  assert.doesNotMatch(cpp, /#include <cuda|cudart/, "nothing of NVIDIA's is built in")
})

test('an installer without the helper, with one older than its source, or with the CUDA run-time in it is refused', () => {
  const [resources, src] = [temp(), temp()]
  const dir = path.join(src, 'native', 'capture-helper')
  fs.mkdirSync(path.join(dir, 'build'), { recursive: true })
  const at = new Date('2026-12-24T12:00:00Z')
  for (const f of ['s2c-capture.cpp', 's2c-capture.h', 's2c-capture.ptx']) {
    fs.writeFileSync(path.join(dir, f), 'x')
    fs.utimesSync(path.join(dir, f), at, at)
  }
  for (const [platform, exe] of [['win32', 's2c-capture.exe'], ['linux', 's2c-capture']]) {
    assert.throws(() => checkCaptureHelper(resources, platform, src), /not in the build/)
    const shipped = path.join(resources, 'capture-helper', exe)
    const built = path.join(dir, 'build', exe)
    fs.mkdirSync(path.dirname(shipped), { recursive: true })
    fs.writeFileSync(shipped, 'a helper')
    fs.writeFileSync(built, 'a helper')
    fs.utimesSync(built, new Date(+at - 5000), new Date(+at - 5000))
    assert.throws(() => checkCaptureHelper(resources, platform, src), /older than its source/)
    fs.utimesSync(built, new Date(+at + 5000), new Date(+at + 5000))
    checkCaptureHelper(resources, platform, src)
    fs.writeFileSync(shipped, 'a helper with cudart64_13.dll in it')
    assert.throws(() => checkCaptureHelper(resources, platform, src), /CUDA run-time/)
  }
  checkCaptureHelper(resources, 'darwin', src) // no NVIDIA cards there: nothing to check
})

test('the installers take the helper alone out of its build folder, on Windows and Linux', () => {
  const yml = fs.readFileSync(path.join(repo, 'desktop', 'electron-builder.yml'), 'utf8').replace(/\r\n/g, '\n')
  const taken = [...yml.matchAll(/- from: \.\.\/native\/capture-helper\/build\n\s+to: capture-helper\n\s+filter: (\[.*\])/g)].map((m) => m[1])
  assert.deepEqual(taken, ['["s2c-capture.exe"]', '["s2c-capture"]'])
  for (const f of ['scripts/build-windows.ps1', 'scripts/build-linux.sh', 'scripts/build-linux-docker.ps1', '.github/workflows/installers.yml']) {
    assert.match(fs.readFileSync(path.join(repo, f), 'utf8'), /build-capture-helper\.mjs/, f)
  }
})

test('no helper, or one that does not start: why in words, and the processor', async () => {
  const none = await cardState(null)
  assert.deepEqual([none.helper, none.card], [false, null])
  assert.match(none.why, /is not here/)
  const bad = path.join(temp(), 's2c-capture.exe')
  fs.writeFileSync(bad, 'not a program')
  const s = await cardState(bad)
  assert.equal(s.card, null)
  assert.match(s.why, /did not start/)
  assert.equal((await chooseCells('auto', { helper: bad })).where, 'cpu')
  await assert.rejects(chooseCells('gpu', { helper: bad }), (e) => e.code === 'card-unavailable' && /Choose the processor/.test(e.message))
})

test('on Auto a card that fails, or has too little memory, hands over to the processor; asked for the card alone, it is said', async () => {
  const card = { where: 'gpu', makeCells: 'the card' }
  const err = (code) => Object.assign(new Error(code), { code })
  const runs = (code, ran = []) => ({ ran, run: async (cells) => { ran.push(cells); if (cells === 'the card') throw err(code); return 'done' } })
  for (const code of ['card-failed', 'fuse-too-fine']) {
    const { ran, run } = runs(code)
    const said = []
    assert.equal(await withFallback(card, 'auto', run, (e) => said.push(e.code)), 'done')
    assert.deepEqual([ran, said], [['the card', undefined], [code]])
  }
  await assert.rejects(withFallback(card, 'gpu', runs('card-failed').run), { code: 'card-failed' })
  // What is wrong with the scan is wrong on the processor too: not tried again.
  const wrong = runs('frames-unreadable')
  await assert.rejects(withFallback(card, 'auto', wrong.run), { code: 'frames-unreadable' })
  assert.equal(wrong.ran.length, 1)
  await assert.rejects(withFallback({ where: 'cpu', makeCells: 'the card' }, 'auto', runs('fuse-too-fine').run), { code: 'fuse-too-fine' })
})

test('the setting: auto unless one of the three words, and kept on its own computer', () => {
  const s = new Settings(path.join(temp(), 'settings.json'))
  assert.equal(s.get().capture.compute, 'auto')
  s.update({ capture: { compute: 'cpu' } })
  assert.equal(s.get().capture.compute, 'cpu')
  let kept = 'cpu'
  try {
    s.update({ capture: { compute: 'fastest' } })
    kept = s.get().capture.compute
  } catch {
    /* refused is as good */
  }
  assert.ok(['auto', 'cpu'].includes(kept))
})

test('Settings is told what fusion runs on, and the card is asked only once an add-on is on', async () => {
  let on = false
  let asked = 0
  const settings = { get: () => ({ addons: { revopoint: on }, scanners: { revopoint: { watch: false } }, capture: { compute: 'gpu' } }), update: () => {} }
  const card = async () => (asked++, { helper: true, card: null, why: 'There is no NVIDIA driver on this computer.' })
  const bridge = makeScannerBridge({ settings, jobs: {}, makeJob: () => {}, brands: [revopoint], folders: { revopoint: temp() }, devices: false, card })
  const got = []
  const ask = () => bridge.route({ method: 'GET', url: '/api/scanners/compute' }, {}, new URL('http://x/api/scanners/compute'), { send: (_res, status, body) => got.push([status, body]) })
  assert.equal(await ask(), true)
  assert.deepEqual([got[0][0], asked], [403, 0])
  on = true
  assert.equal(await ask(), true)
  assert.deepEqual(got[1], [200, { compute: 'gpu', card: null, why: 'There is no NVIDIA driver on this computer.' }])
  assert.equal(bridge.status()[0].fuses, true)
})
