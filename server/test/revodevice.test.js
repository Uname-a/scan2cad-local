// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner itself (CAPTURE.md Y88, Y34): the Revopoint add-on's helper lines
// read as temperatures and the calibration's, the link asking once a minute
// only while Revo Scan is closed, the buttons read from a frame's header, and
// the core carrying the temperature: shown with the add-on, kept with a scan
// taken, and named on the report, marked past ±2 °C.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { RULE, allowCommand, calibrationOf, openLink, readingOf, rulePath } from '../src/capture/brands/revopoint/device.js'
import { BUTTONS, buttonOf, buttonPresses } from '../src/capture/brands/revopoint/buttons.js'
import { checkBrand } from '../src/capture/addons.js'
import { inside, keptCapture } from '../src/capture/capture.js'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { captureWords } from '../src/capture/words.js'

const made = []
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))
const tempDir = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), p))
  made.push(d)
  return d
}
const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))

test('the helper\'s lines: four temperatures in thousandths of a degree, and the calibration\'s file', () => {
  assert.deepEqual(readingOf('temp 54375 29117 29429 29429'), { chip: 54.38, scanner: 29.33, sensors: [54.38, 29.12, 29.43, 29.43] })
  assert.equal(readingOf('temp 1'), null, 'one value is not an answer')
  assert.equal(readingOf('temp 999999 29000'), null, 'not a temperature')
  assert.equal(readingOf('ready'), null)
  const cal = calibrationOf('calib {"date":"2026-11-18 17:31:24","scanner":29.270401000976562,"scannerTempRecord":[29.066335678100586,29.39466667175293]}')
  assert.deepEqual(cal, { scanner: 29.27, date: '2026-11-18 17:31:24' })
  assert.equal(calibrationOf('calib {"scanner":"hot"}'), null)
  assert.equal(calibrationOf('calib {not json'), null)
})

/** A helper as the link sees it: its lines given by the test, what it is sent kept. */
function fakeHelper() {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.sent = []
  child.stdin = { write: (s) => child.sent.push(s), end: (s) => child.sent.push(s), on: () => {} }
  child.kill = () => child.emit('exit', null)
  child.say = (line) => child.stdout.write(`${line}\n`)
  return child
}
const tick = () => new Promise((r) => setImmediate(r))

test('the link: asks once a minute while Revo Scan is closed, only listens while it is open, and keeps two hours', async () => {
  let open = false
  let t = 1_000_000
  const timers = []
  const child = fakeHelper()
  const link = openLink({ running: async () => open, helper: () => 'helper.exe', spawnHelper: () => child, now: () => t, setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: () => {} })
  assert.deepEqual(link.state(), { connected: false, denied: false, allow: null, reading: null, calibration: null })

  child.say('ready')
  await tick()
  assert.equal(link.state().connected, true)
  await timers.at(-1)()
  assert.deepEqual(child.sent, ['temp\n'], 'asked, Revo Scan closed')
  child.say('temp 50000 29585 29950 29585')
  await tick()
  assert.equal(link.state().reading.scanner, 29.71)
  assert.equal(link.state().reading.at, t)

  // Revo Scan open: its own once-a-minute answers are heard, nothing is sent.
  open = true
  await timers.at(-1)()
  assert.equal(child.sent.length, 1)
  t += 60_000
  child.say('temp 55000 29429 29794 29429')
  child.say('calib {"date":"2026-11-18 17:31:24","scanner":29.27}')
  await tick()
  assert.equal(link.state().reading.scanner, 29.55)
  assert.deepEqual(link.state().calibration, { scanner: 29.27, date: '2026-11-18 17:31:24' })

  // The reading nearest a scan's time, within ten minutes.
  assert.equal(link.at(t - 50_000).scanner, 29.71)
  assert.equal(link.at(t + 5 * 60_000).scanner, 29.55)
  assert.equal(link.at(t + 11 * 60_000), null)

  // The scanner unplugged: not connected, no reading shown, looked for again later.
  child.emit('exit', 3)
  assert.equal(link.state().connected, false)
  assert.equal(link.state().reading, null)
  link.stop()
  assert.ok(child.sent.includes('quit\n') === false, 'the helper had gone already')
})

test('the link: no helper built, said once in the log, and nothing started', () => {
  const said = []
  let spawned = 0
  const link = openLink({ helper: () => null, spawnHelper: () => (spawned++, fakeHelper()), log: (l) => said.push(l) })
  assert.equal(spawned, 0)
  assert.equal(said.length, 1)
  assert.match(said[0], /build-revopoint-hid/)
  link.stop()
})

test('the link: the scanner there but not to be opened (Linux, no udev rule): said once, with the command, looked for less often', async () => {
  const said = []
  const timers = []
  const children = []
  const link = openLink({ helper: () => 'helper', spawnHelper: () => (children.push(fakeHelper()), children.at(-1)), log: (l) => said.push(l), setTimer: (fn, ms) => (timers.push({ fn, ms }), timers.length), clearTimer: () => {} })
  children[0].say('denied /dev/hidraw3')
  await tick()
  const s = link.state()
  assert.equal(s.denied, true)
  assert.equal(s.connected, false)
  // The rule from the source tree (no helper folder here), copied into udev's own folder, udev told, the scanner replugged.
  const rule = rulePath('helper')
  assert.ok(rule.endsWith(path.join('desktop', 'build', 'linux', RULE)))
  assert.equal(s.allow, allowCommand(rule))
  assert.match(s.allow, /^sudo cp '.+70-scan2cad-revopoint\.rules' \/etc\/udev\/rules\.d\/ && sudo udevadm control --reload && sudo udevadm trigger$/)
  assert.equal(said.length, 1)
  assert.match(said[0], /\/dev\/hidraw3/)
  assert.ok(said[0].includes(s.allow) && /plug it in again/.test(said[0]))
  assert.equal(children[0].sent.length, 0, 'nothing sent')

  children[0].emit('exit', 4)
  assert.equal(timers.at(-1).ms, 60000, 'looked for again once a minute, not every 15 s')
  timers.at(-1).fn()
  children[1].say('denied /dev/hidraw3')
  await tick()
  assert.equal(said.length, 1, 'said once')

  // The rule in place, the scanner replugged: opened.
  children[1].emit('exit', 4)
  timers.at(-1).fn()
  children[2].say('ready')
  await tick()
  assert.deepEqual([link.state().connected, link.state().denied, link.state().allow], [true, false, null])
  link.stop()

  // Unplugged while it could not be opened: no longer said to be there.
  const lone = fakeHelper()
  const other = openLink({ helper: () => 'helper', spawnHelper: () => lone, setTimer: () => 0, clearTimer: () => {} })
  lone.say('denied /dev/hidraw0')
  await tick()
  assert.equal(other.state().denied, true)
  lone.say('none')
  await tick()
  assert.equal(other.state().denied, false)
  other.stop()
  // A path with a quote in it stays one argument.
  assert.equal(allowCommand("/opt/it's/rule"), "sudo cp '/opt/it'\\''s/rule' /etc/udev/rules.d/ && sudo udevadm control --reload && sudo udevadm trigger")
})

/** A frame's first 16 bytes with the button header: code at 8, held at 9, the time at 12–15. */
const head = (code, held, at) => {
  const b = Buffer.alloc(16, 0x10)
  b[8] = code
  b[9] = held ? 1 : 0
  b[10] = b[11] = 0
  b.writeUInt32LE(at, 12)
  return b
}

test('the buttons from a frame\'s header: each press once, a tap shorter than a frame too, none from before the stream', () => {
  assert.deepEqual(buttonOf(head(0x9e, true, 0xaccd58d4)), { button: 'mode', code: 0x9e, held: true, at: 0xaccd58d4 })
  assert.equal(buttonOf(Buffer.alloc(8)), null)
  assert.deepEqual(Object.values(BUTTONS).sort(), ['minus', 'mode', 'plus', 'start'])

  const press = buttonPresses()
  const seen = [
    head(0x73, false, 100), // the last press before the stream: not reported
    head(0x72, true, 5000), // start pressed
    head(0x72, true, 5000), // still held
    head(0x72, false, 5207), // released
    head(0x73, false, 5207 + 0), // no change of time: nothing
    head(0x73, false, 9000), // + tapped between two frames: its release seen only
    head(0x8b, true, 12000), // − pressed
    head(0x8b, false, 12100),
    Buffer.alloc(16), // a frame of nothing pressed since start-up
  ].map(press)
  assert.deepEqual(seen.filter(Boolean), ['start', 'plus', 'minus'])
})

test('the temperature kept with a scan, and on the report: as it is, against its calibration, marked past ±2 °C', () => {
  const c = (temperature) => keptCapture({ from: 'revopoint', kind: 'cloud', temperature })
  assert.equal(c(null).temperature, null)
  assert.equal(c({ scanner: 'hot' }).temperature, null)
  assert.deepEqual(c({ scanner: 29.333, calibrated: 29.27, extra: 1 }).temperature, { scanner: 29.33, calibrated: 29.27 })
  assert.deepEqual(c({ scanner: 29.3, calibrated: 500 }).temperature, { scanner: 29.3, calibrated: null })

  assert.equal(captureWords(c({ scanner: 29.33 }), en), 'Revo Scan; the scanner at 29.3 °C')
  assert.equal(captureWords(c({ scanner: 29.33, calibrated: 29.27 }), en), 'Revo Scan; the scanner at 29.3 °C, calibrated at 29.3 °C')
  assert.equal(captureWords(c({ scanner: 32.4, calibrated: 29.27 }), en), 'Revo Scan; the scanner at 32.4 °C, 3.1 °C from the 29.3 °C it was calibrated at: more than 2 °C, so its accuracy may be off')
  assert.equal(captureWords(c({ scanner: 27.2, calibrated: 29.27 }), en), 'Revo Scan; the scanner at 27.2 °C, 2.1 °C from the 29.3 °C it was calibrated at: more than 2 °C, so its accuracy may be off')
})

test('the core: a brand\'s device opened with its add-on and stopped without it, shown with it, and its reading kept with a scan', async () => {
  const folder = tempDir('s2c-device-')
  const dir = path.join(folder, 'part-1')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'cloud.ply'), 'ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n')
  fs.writeFileSync(path.join(dir, 'acme.json'), JSON.stringify({ name: 'Clip', scans: [{ kind: 'cloud', name: 'Fused', file: 'cloud.ply', spacing: 0.1 }] }))
  const mtime = fs.statSync(path.join(dir, 'cloud.ply')).mtimeMs

  const opened = []
  let stopped = 0
  const device = {
    open: (opts) => {
      opened.push(opts)
      return {
        state: () => ({ connected: true, reading: { at: mtime, scanner: 32.5, chip: 50 }, calibration: { scanner: 29.27, date: '2026-11-18 17:31:24' } }),
        at: (time) => (Math.abs(time - mtime) < 600000 ? { at: mtime, scanner: 32.5 } : null),
        stop: () => stopped++,
      }
    },
  }
  assert.throws(() => checkBrand({ ...brand(), device: {} }), /device needs open/)
  const acme = checkBrand({ ...brand(), device })

  let data = { addons: { acme: false }, scanners: { acme: { watch: true, folder: '', go: 'offer' } }, calibration: { list: [] }, cleaning: {} }
  const settings = { get: () => data, update: (p) => (data = { ...data, ...p }) }
  const jobsDir = tempDir('s2c-device-jobs-')
  const jobs = {
    dirOf: (id) => path.join(jobsDir, id),
    inputPath: (id, as) => (fs.mkdirSync(path.join(jobsDir, id, 'input'), { recursive: true }), path.join(jobsDir, id, 'input', as)),
    remove: () => {},
    start: (id) => ({ id, status: 'queued' }),
    summary: (j) => j,
  }
  const kept = []
  const makeJob = (body, extra) => (kept.push(keptCapture(extra.capture)), { id: `job-${kept.length}`, name: body.name })
  const bridge = makeScannerBridge({ settings, jobs, makeJob, brands: [acme], folders: { acme: folder }, intervalMs: 60_000, program: { find: async () => null, running: async () => true, open: () => {} } })
  after(() => bridge.stop())

  bridge.apply()
  assert.equal(opened.length, 0, 'the add-on off: the scanner left alone')
  assert.equal(bridge.status()[0].device, null)

  data = { ...data, addons: { acme: true } }
  bridge.apply()
  bridge.apply()
  assert.equal(opened.length, 1, 'opened once')
  assert.equal(await opened[0].running(), false, 'a brand without a program: never open')
  assert.deepEqual(bridge.status()[0].device, { connected: true, denied: false, allow: null, temperature: 32.5, chip: 50, at: mtime, calibrated: 29.27, calibratedOn: '2026-11-18 17:31:24', drift: 3.2, limit: 2 })

  bridge.watches.get('acme').look()
  await bridge.take('acme', { project: 'part-1', rel: 'cloud.ply', start: false })
  assert.deepEqual(kept[0].temperature, { scanner: 32.5, calibrated: 29.27 })

  data = { ...data, addons: { acme: false } }
  bridge.apply()
  assert.equal(stopped, 1)
  assert.equal(bridge.status()[0].device, null)

  function brand() {
    return {
      id: 'acme',
      name: 'Acme scanner',
      software: 'Acme Studio',
      about: 'Acme Studio scans',
      knownVersions: [],
      defaultFolder: () => null,
      projectStamp: (d) => (fs.existsSync(path.join(d, 'acme.json')) ? 'acme.json' : null),
      readProject(d) {
        const j = JSON.parse(fs.readFileSync(path.join(d, 'acme.json'), 'utf8'))
        const scans = j.scans.map((s) => {
          const file = inside(d, s.file)
          return { kind: s.kind, name: s.name, rel: s.file, file, count: 1, faces: null, spacing: s.spacing, bytes: fs.statSync(file).size, mtime: fs.statSync(file).mtimeMs }
        })
        return { id: path.basename(d), dir: d, name: j.name, version: '', known: true, preview: null, markers: null, scanner: null, settings: { mode: 'laser', modeCode: null, halfDepth: false, own: {}, globalMarkers: false }, scans }
      },
      markerSize: () => null,
      companions: () => [],
      modeWords: () => null,
      ownWords: () => [],
    }
  }
})
