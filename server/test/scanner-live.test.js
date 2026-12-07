// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner's camera read live (CAPTURE.md Y108, Y109): the Revopoint
// add-on's camera (its modes, what a frame's first bytes say, the likely mode),
// the stream's counts, the camera reader's lines read as the stream's state,
// the stream stopped when nobody looks at it, a recording asked for and
// answered, and the bridge's live routes. The reader itself is a fake here:
// nothing opens the scanner.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { LINES, MODES, USB, headOf, likelyMode } from '../src/capture/brands/revopoint/camera.js'
import revopoint from '../src/capture/brands/revopoint/index.js'
import { checkBrand } from '../src/capture/addons.js'
import { KEEP_MS, MAX_RECORD_S, makeTally, openLive, readerArgs } from '../src/capture/live.js'
import { makeScannerBridge } from '../src/capture/bridge.js'

const made = []
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))
const tempDir = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), p))
  made.push(d)
  return d
}

/** A frame's first 32 bytes: the scanner's clock (ms), its line family, and a button (key code, held, time). */
function head({ clock = 0, family = 1, code = 0, held = false, at = 0 } = {}) {
  const b = Buffer.alloc(32)
  b[8] = code
  b[9] = held ? 1 : 0
  b.writeUInt32LE(at >>> 0, 12)
  b[18] = family
  b.writeUInt32LE(clock >>> 0, 20)
  return b
}

/** A camera reader that runs nothing: lines said by the test, what it was told kept. */
function fakeReader() {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stdin = new PassThrough()
  child.told = ''
  child.stdin.on('data', (d) => (child.told += d))
  child.killed = false
  child.kill = () => {
    child.killed = true
    child.emit('exit', null)
  }
  child.say = (...lines) => child.stdout.write(lines.map((l) => `${l}\n`).join(''))
  const spawned = []
  const spawnReader = (file, args) => {
    spawned.push({ file, args })
    return child
  }
  return { child, spawned, spawnReader }
}
const settle = () => new Promise((r) => setImmediate(r))

test('the Revopoint camera: its modes, what a frame\'s first bytes say, and the likely mode', () => {
  assert.deepEqual(USB, { vid: '2207', pid: '110c', iface: 0 })
  assert.deepEqual(Object.keys(MODES), ['laser', 'full-field'])
  assert.deepEqual([MODES.laser.format, MODES.laser.size], ['YUY2', [1600, 1200]])
  assert.deepEqual([MODES['full-field'].format, MODES['full-field'].size], ['Y16', [800, 1800]])
  // Full-field's preview is its first picture after the depth map (800 × 600 in 16 bits).
  assert.equal(MODES['full-field'].preview.at, 800 * 600 * 2)
  assert.deepEqual(LINES, { 0: 'cross', 1: 'cross', 2: 'single', 4: 'parallel' })

  const h = headOf(head({ clock: 123456, family: 4, code: 0x9e, held: true, at: 99 }), 'laser')
  assert.deepEqual([h.clock, h.family, h.lines], [123456, 4, 'parallel'])
  assert.deepEqual(h.button, { button: 'mode', code: 0x9e, held: true, at: 99 })
  assert.equal(headOf(head({ family: 2 }), 'laser').lines, 'single')
  assert.equal(headOf(head({ family: 9 }), 'laser').lines, null, 'a family not seen')
  assert.equal(headOf(head({ family: 4 }), 'full-field').lines, null, 'no lines in full-field')
  assert.equal(headOf(Buffer.alloc(20), 'laser'), null)
  assert.equal(headOf(null, 'laser'), null)

  assert.equal(likelyMode(null), 'laser')
  assert.equal(likelyMode({ settings: { mode: 'laser' } }), 'laser')
  assert.equal(likelyMode({ settings: { mode: 'full-field', halfDepth: true } }), 'full-field')
  assert.equal(likelyMode({ settings: { mode: 'full-field', halfDepth: false } }), 'laser', 'a full-field type not yet seen')

  // The add-on carries it, and the core checks what it carries.
  assert.equal(checkBrand(revopoint), revopoint)
  const broken = { ...revopoint, camera: { ...revopoint.camera, MODES: { laser: { ...MODES.laser, periodMs: 0 } } } }
  assert.throws(() => checkBrand(broken), /camera needs USB, MODES/)
  assert.throws(() => checkBrand({ ...revopoint, camera: { ...revopoint.camera, likelyMode: null } }), /likelyMode/)
})

test('the reader\'s arguments come from the mode', () => {
  const args = readerArgs({ usb: USB, modes: MODES }, 'full-field')
  const arg = (k) => args[args.indexOf(k) + 1]
  assert.equal(args[0], 'run')
  assert.deepEqual([arg('--vid'), arg('--pid'), arg('--iface'), arg('--format'), arg('--size')], ['2207', '110c', '0', 'Y16', '800x1800'])
  assert.deepEqual([arg('--preview-at'), arg('--preview-size'), arg('--preview-step')], ['960000', '800x600', '2'])
})

test('the counts: frames, the rate, frames dropped by the scanner\'s clock, and the kinds of line', () => {
  const t = makeTally(10)
  const at = (clock, us, lines = 'cross') => t.add({ clock, lines }, us)
  at(1000, 0)
  at(1010, 10000)
  at(1020, 20000, 'parallel')
  // 30 ms: two frames missing.
  at(1050, 50000, 'parallel')
  // 14 ms is within half again the period: none.
  at(1064, 64000, 'single')
  let s = t.state()
  assert.deepEqual([s.frames, s.dropped], [5, 2])
  assert.deepEqual(s.lines, { cross: 2, parallel: 2, single: 1 })
  assert.equal(s.rate, 62.5, '4 gaps over 64 ms')
  assert.equal(s.scannerRate, 88.2, 'the steps near the commonest, 10, 10 and 14: 11.3 ms')
  assert.equal(s.seconds, 0.1)
  // The clock wrapping round counts as a step, not a long gap.
  const w = makeTally(10)
  w.add({ clock: 0xfffffffa, lines: null }, 0)
  w.add({ clock: 4, lines: null }, 10000)
  assert.equal(w.state().dropped, 0)
  // A frame too short to read still counts.
  w.add(null, 20000)
  assert.equal(w.state().frames, 3)
  assert.equal(makeTally(10).state().rate, 0)
  assert.equal(makeTally(10).state().scannerRate, null)
  // The scanner left in its start-up state sends a frame each 33 or 34 ms (3 December): none missed, whatever the
  // mode's usual time says.
  const slow = makeTally(11.24)
  for (let i = 0; i < 30; i++) slow.add({ clock: 5000 + Math.round(i * 33.7), lines: 'cross' }, i * 33700)
  slow.add({ clock: 5000 + Math.round(31 * 33.7), lines: 'cross' }, 31 * 33700)
  assert.deepEqual([slow.state().dropped, slow.state().scannerRate, Math.round(slow.period() * 10) / 10], [1, 29.7, 33.7])
  // Parallel lines as Revo Scan sets them: a clock in whole ms stepping 9, 9, 10 (107 frames a second), with every
  // fourth frame lost on the way, a step of 18 or 19.
  const fast = makeTally(11.24)
  let clock = 0
  for (let i = 0; i < 300; i++) {
    clock += i % 4 === 3 ? (i % 3 === 2 ? 19 : 18) : i % 3 === 2 ? 10 : 9
    fast.add({ clock, lines: 'parallel' }, i * 11200)
  }
  const f = fast.state()
  assert.deepEqual([f.scannerRate, f.dropped], [107.1, 75])
})

test('the stream: the reader\'s lines read, buttons told, the preview kept, a recording made, the end told', async () => {
  const { child, spawned, spawnReader } = fakeReader()
  const buttons = []
  const ends = []
  let time = 0
  const live = openLive({ camera: revopoint.camera, mode: 'laser', reader: 'reader.exe', spawnReader, onButton: (b) => buttons.push(b), onEnd: (s) => ends.push(s), now: () => time, setTimer: () => null, clearTimer: () => {} })
  assert.equal(spawned[0].file, 'reader.exe')
  assert.equal(live.state().phase, 'opening')
  await assert.rejects(live.record(1, 'x.raw'), (e) => e.status === 409 && /not running yet/.test(e.message))

  child.say('open', 'first 412')
  await settle()
  let s = live.state()
  assert.deepEqual([s.phase, s.firstMs, s.reset], ['streaming', 412, false])

  const f = (us, h) => `f ${us} 3840000 ${h.toString('hex')}`
  child.say(
    f(0, head({ clock: 100, family: 1, code: 0x72, at: 5 })),
    // A start in the first 300 ms: a frame held from before the stream, not told.
    f(11240, head({ clock: 111, family: 1, code: 0x72, held: true, at: 6 })),
    // Plus pressed and held.
    f(322480, head({ clock: 122, family: 4, code: 0x73, held: true, at: 9 })),
    f(333720, head({ clock: 133, family: 4, code: 0x73, held: true, at: 9 })),
    // Let go: no press.
    f(344960, head({ clock: 144, family: 4, code: 0x73, at: 12 })),
    // A frame missing, then minus tapped between two frames.
    f(367440, head({ clock: 167, family: 2, code: 0x8b, at: 14 })),
    `p 4 2 ${Buffer.from([0, 1, 2, 3, 4, 5, 6, 255]).toString('base64')}`,
  )
  await settle()
  s = live.state()
  assert.deepEqual([s.frames, s.dropped], [6, 1])
  assert.deepEqual(s.lines, { cross: 2, parallel: 3, single: 1 })
  assert.deepEqual(buttons, ['plus', 'minus'], 'the start pressed before the stream is never told')
  // The reader let frames go unsaid while this side was not reading: counted apart.
  child.say('lost 3', 'lost 2')
  await settle()
  assert.equal(live.state().unsaid, 5)
  // The one gap the scanner's clock showed is among them, so it is not counted as the scanner's miss.
  assert.equal(live.state().dropped, 0)
  const pic = live.preview()
  assert.deepEqual([pic.width, pic.height, [...pic.data]], [4, 2, [0, 1, 2, 3, 4, 5, 6, 255]])

  // A recording: the frames worked out from the seconds, at most MAX_RECORD_S; answered by the reader's rec line.
  const rec = live.record(1, 'C:\\rec\\a.raw')
  assert.equal(live.state().recording, true)
  await assert.rejects(live.record(1, 'b.raw'), (e) => e.status === 409 && /already/.test(e.message))
  await settle()
  // By the scanner's own clock, 11 ms a frame here: a second is 91 frames.
  assert.match(child.told, /^record 91 C:\\rec\\a\.raw\n$/)
  child.say('rec 89 0 341760000')
  assert.deepEqual(await rec, { frames: 89, skipped: 0, bytes: 341760000 })
  const long = live.record(60, 'c.raw')
  await settle()
  assert.match(child.told, new RegExp(`record ${Math.round((MAX_RECORD_S * 1000) / 11)} c\\.raw\\n$`))
  // Nothing written: refused.
  child.say('rec 0 0 0')
  await assert.rejects(long, /could not be written/)

  // A recording still going when the stream ends: refused; the end told once.
  const cut = live.record(2, 'd.raw')
  child.say('end stalled')
  await assert.rejects(cut, /stopped before the recording was done/)
  child.emit('exit', 6)
  assert.equal(ends.length, 1)
  assert.deepEqual([ends[0].ended, ends[0].phase, ends[0].frames], ['stalled', 'ended', 6])
  assert.equal(live.state().recording, false)
})

test('the scanner put back to its start-up mode, and the reader\'s refusals, told', async () => {
  let r = fakeReader()
  const logs = []
  let live = openLive({ camera: revopoint.camera, mode: 'full-field', reader: 'r', spawnReader: r.spawnReader, log: (l) => logs.push(l), setTimer: () => null, clearTimer: () => {} })
  r.child.say('open', 'first 12480')
  await settle()
  assert.equal(live.state().reset, true)
  assert.match(logs.at(-1), /went back to its start-up mode/)

  for (const [line, error] of [['busy', 'busy'], ['none', 'none'], ['notype', 'notype'], ['denied', 'denied'], ['error MFStartup 80004005', 'error']]) {
    r = fakeReader()
    const ends = []
    live = openLive({ camera: revopoint.camera, mode: 'laser', reader: 'r', spawnReader: r.spawnReader, onEnd: (s) => ends.push(s), setTimer: () => null, clearTimer: () => {} })
    r.child.say(line)
    await settle()
    assert.deepEqual([live.state().error, live.state().ended, ends.length], [error, line, 1], line)
  }
  // The reader not there at all, or a mode the camera has not.
  assert.throws(() => openLive({ camera: revopoint.camera, mode: 'laser', reader: null }), (e) => e.status === 500 && /build-camera-reader/.test(e.message))
  assert.throws(() => openLive({ camera: revopoint.camera, mode: 'infrared', reader: 'r' }), (e) => e.status === 400)
  // The reader failing to start.
  r = fakeReader()
  live = openLive({ camera: revopoint.camera, mode: 'laser', reader: 'r', spawnReader: r.spawnReader, setTimer: () => null, clearTimer: () => {} })
  r.child.emit('error', new Error('ENOENT'))
  assert.equal(live.state().ended, 'error ENOENT')
})

test('the laser is not left on for nobody: the stream stopped when not looked at for KEEP_MS', async () => {
  const { child, spawnReader } = fakeReader()
  let time = 0
  let tick = null
  const cleared = []
  const logs = []
  const live = openLive({ camera: revopoint.camera, mode: 'laser', reader: 'r', spawnReader, log: (l) => logs.push(l), now: () => time, setTimer: (fn) => ((tick = fn), 'guard'), clearTimer: (g) => cleared.push(g) })
  child.say('open', 'first 300')
  await settle()
  time = KEEP_MS - 1000
  live.touch()
  time = KEEP_MS + 5000
  tick()
  assert.equal(child.told, '', 'looked at 6 s ago: going on')
  time = 2 * KEEP_MS
  tick()
  await settle()
  assert.equal(child.told, 'quit\n')
  assert.match(logs.at(-1), /not looked at for 10 s/)
  // The reader obeys: the guard cleared with the end.
  child.say('end quit')
  await settle()
  assert.deepEqual([live.state().ended, cleared], ['quit', ['guard']])
  assert.equal(child.killed, false)
})

test('the bridge\'s live routes: started in the likely mode, refused while the program runs, the preview, a recording, stopped', async () => {
  const recordingsDir = tempDir('s2c-live-rec-')
  const projectsDir = tempDir('s2c-live-projects-')
  let data = { addons: { revopoint: true }, scanners: { revopoint: { watch: false, folder: projectsDir } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: () => {} }
  const said = []
  let running = false
  const opened = []
  const fakes = []
  const live = (opts) => {
    let st = { mode: opts.mode, phase: 'streaming', ended: null, frames: 10, dropped: 0, lines: { cross: 10 }, reset: false }
    const f = {
      opts,
      touched: 0,
      state: () => st,
      preview: () => ({ width: 2, height: 1, data: Buffer.from([7, 9]) }),
      touch: () => f.touched++,
      record: async (seconds, file) => {
        fs.writeFileSync(file, Buffer.alloc(16))
        return { frames: 4, skipped: 0, bytes: 16, seconds }
      },
      stop: () => {
        st = { ...st, phase: 'ended', ended: 'quit' }
        opts.onEnd(st)
      },
    }
    opened.push(opts.mode)
    fakes.push(f)
    return f
  }
  const program = { find: async () => null, running: async () => running, open: () => {} }
  const bridge = makeScannerBridge({ settings, jobs: {}, makeJob: () => ({}), broadcast: (m) => said.push(m), brands: [revopoint], folders: { revopoint: projectsDir }, intervalMs: 60_000, program, devices: false, recordingsDir, live })
  after(() => bridge.stop())
  bridge.apply()

  const call = async (method, p, body) => {
    const out = {}
    const res = {
      writeHead: (status, headers) => Object.assign(out, { status, headers }),
      end: (data) => (out.data = data),
    }
    const send = (_res, status, b) => Object.assign(out, { status, body: b })
    const handled = await bridge.route({ method }, res, new URL(`http://x${p}`), { send, readJson: async () => body ?? {} })
    assert.equal(handled, true, p)
    return out
  }

  // Nothing streamed yet.
  assert.equal((await call('GET', '/api/scanners/revopoint/live')).body, null)
  assert.deepEqual(bridge.status()[0].camera.modes.map((m) => m.id), ['laser', 'full-field'])
  assert.equal((await call('GET', '/api/scanners/revopoint/live/preview')).status, 204)
  assert.equal((await call('POST', '/api/scanners/revopoint/live/record', { seconds: 1 })).status, 409)

  // Revo Scan open: it has the camera, so refused.
  running = true
  let r = await call('POST', '/api/scanners/revopoint/live', {})
  assert.equal(r.status, 409)
  assert.match(r.body.error, /close it first/)
  running = false

  // No project to say otherwise: laser, the scanner's own start-up mode; told to the window.
  r = await call('POST', '/api/scanners/revopoint/live', {})
  assert.deepEqual([r.status, r.body.mode], [200, 'laser'])
  assert.deepEqual(said.at(-1), { type: 'scanner-live', addon: 'revopoint', live: { ...fakes[0].state(), name: 'Laser lines' } })
  // Asked again: the same stream; asked in another mode while it runs: refused.
  r = await call('POST', '/api/scanners/revopoint/live', { mode: 'laser' })
  assert.deepEqual([r.status, opened.length], [200, 1])
  assert.equal((await call('POST', '/api/scanners/revopoint/live', { mode: 'full-field' })).status, 409)
  assert.equal((await call('POST', '/api/scanners/revopoint/live', { mode: 'sideways' })).status, 409)

  // A button pressed on the scanner: told to the window.
  fakes[0].opts.onButton('mode')
  assert.deepEqual(said.at(-1), { type: 'scanner-button', addon: 'revopoint', button: 'mode' })

  // Reading the state or the preview keeps the stream going.
  r = await call('GET', '/api/scanners/revopoint/live/preview')
  assert.deepEqual([r.status, r.headers['X-Width'], r.headers['X-Height'], [...r.data]], [200, 2, 1, [7, 9]])
  await call('GET', '/api/scanners/revopoint/live')
  assert.equal(fakes[0].touched, 2)

  // A recording: written into the recordings folder, with its type beside it.
  r = await call('POST', '/api/scanners/revopoint/live/record', { seconds: 1 })
  assert.equal(r.status, 200)
  assert.equal(path.dirname(r.body.file), recordingsDir)
  assert.match(path.basename(r.body.file), /^revopoint-laser-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.raw$/)
  const side = JSON.parse(fs.readFileSync(`${r.body.file}.json`, 'utf8'))
  assert.deepEqual([side.mode, side.format, side.width, side.height, side.frames, side.frameBytes], ['laser', 'YUY2', 1600, 1200, 4, 4])

  // Stopped: the last state kept and told.
  r = await call('POST', '/api/scanners/revopoint/live/stop')
  assert.equal(r.body.ended, 'quit')
  assert.equal(said.at(-1).live.ended, 'quit')
  assert.equal((await call('POST', '/api/scanners/revopoint/live/record', { seconds: 1 })).status, 409)

  // Asked for full-field by name; then the add-on switched off stops it.
  r = await call('POST', '/api/scanners/revopoint/live', { mode: 'full-field' })
  assert.deepEqual([r.body.mode, opened], ['full-field', ['laser', 'full-field']])
  data = { ...data, addons: { revopoint: false } }
  bridge.apply()
  assert.equal(fakes[1].state().ended, 'quit')
  assert.equal((await call('GET', '/api/scanners/revopoint/live')).status, 403)
})
