// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A scanner's camera read live (CAPTURE.md Y108): the camera reader
// (native/camera-reader, s2c-camera) run with what the brand's add-on says
// (brands/<id>/camera.js), and what each frame's first bytes say turned into
// the stream's state: frames, the rate, frames dropped (by the scanner's own
// clock), the kinds of line seen, the buttons pressed. A small preview is kept,
// and a few seconds can be recorded whole.
//
// The frames themselves (up to 342 MB a second) never come into the service:
// only their first bytes, a preview a few times a second, and a recording
// written by the reader straight to disk.
//
// The laser is on while the stream runs, so the stream stops by itself when
// nobody has looked at it for KEEP_MS (the window asks for the preview several
// times a second while it shows it), and when the service goes (the reader's
// input closes).

import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const exe = process.platform === 'win32' ? 's2c-camera.exe' : 's2c-camera'

/** Where the reader is: S2C_CAMERA_READER, beside the packaged app, or the build in the source tree; null if none. */
export function readerPath() {
  const tries = [
    process.env.S2C_CAMERA_READER,
    process.resourcesPath && path.join(process.resourcesPath, 'camera-reader', exe),
    path.join(here, '..', '..', '..', 'native', 'camera-reader', 'build', exe),
  ].filter(Boolean)
  return tries.find((f) => fs.existsSync(f)) ?? null
}

/** A stream not looked at for this long is stopped, and the laser with it. */
export const KEEP_MS = 10000
/** A first frame later than this means the scanner was put back to its start-up state by the type opened. */
export const RESET_MS = 5000
/** Buttons in the stream's first 300 ms are not told: those frames can be from before it. */
export const SETTLE_US = 300000
/** The longest recording, in seconds: about 1.4 GB in the laser modes. */
export const MAX_RECORD_S = 4

/** The reader's arguments for a mode of the brand's camera ({ usb, modes } of brands/<id>/camera.js). */
export function readerArgs(camera, mode) {
  const m = camera.modes[mode]
  return [
    'run',
    '--vid', camera.usb.vid,
    '--pid', camera.usb.pid,
    '--iface', String(camera.usb.iface),
    '--format', m.format,
    '--size', `${m.size[0]}x${m.size[1]}`,
    '--head', '32',
    '--preview-at', String(m.preview.at),
    '--preview-size', `${m.preview.size[0]}x${m.preview.size[1]}`,
    '--preview-step', String(m.preview.step),
    '--preview-ms', '200',
  ]
}

/**
 * The stream's counts, frame by frame: tally(head, us) with what the brand made of a frame's first bytes (headOf) and
 * the computer's time of it (µs). The scanner's own time between frames is the step its clock takes most often (it
 * differs by how the scanner was left: 34 ms in its start-up state, 9.3 ms in parallel lines as Revo Scan sets them,
 * 3 December), and
 * periodMs, the mode's usual one, only until a step has been seen. Frames dropped are the steps over half again that
 * time, each counted as the frames that would have filled it.
 */
export function makeTally(periodMs) {
  const t = { frames: 0, lines: {}, firstUs: null, lastUs: null, clock: null, recent: [], steps: new Map() }
  // The commonest step, then the mean of the steps near it: a clock in whole ms steps 9, 9, 10 for 9.33 ms.
  const period = () => {
    let best = null
    for (const [step, n] of t.steps) if (!best || n > best[1] || (n === best[1] && step < best[0])) best = [step, n]
    if (!best) return periodMs
    let sum = 0
    let count = 0
    for (const [step, n] of t.steps) {
      if (step >= best[0] - 1 && step <= 1.5 * best[0] + 1) {
        sum += step * n
        count += n
      }
    }
    return sum / count
  }
  return {
    period,
    add(h, us) {
      t.frames++
      t.firstUs ??= us
      t.lastUs = us
      t.recent.push(us)
      while (t.recent.length && t.recent[0] < us - 1000000) t.recent.shift()
      if (h?.lines) t.lines[h.lines] = (t.lines[h.lines] ?? 0) + 1
      if (h && t.clock !== null) {
        const step = (h.clock - t.clock) >>> 0
        if (step > 0 && step < 60000) t.steps.set(step, (t.steps.get(step) ?? 0) + 1)
      }
      if (h) t.clock = h.clock
    },
    state() {
      const p = period()
      let dropped = 0
      // Clocks in whole ms: a step one off the usual is the same spacing.
      for (const [step, n] of t.steps) if (step > 1.5 * p + 1) dropped += n * Math.max(0, Math.round(step / p) - 1)
      return {
        frames: t.frames,
        dropped,
        // Over the last second, by the computer's clock.
        rate: t.recent.length > 1 ? Math.round(((t.recent.length - 1) * 1e7) / (t.recent.at(-1) - t.recent[0])) / 10 : 0,
        // As the scanner sends them, by its own clock.
        scannerRate: t.steps.size ? Math.round(10000 / p) / 10 : null,
        seconds: t.firstUs !== null ? Math.round((t.lastUs - t.firstUs) / 1e5) / 10 : 0,
        lines: { ...t.lines },
      }
    },
  }
}

/**
 * Opens the brand's camera in a mode. camera: brands/<id>/camera.js ({ USB, MODES, headOf, buttonPresses }); onButton(name)
 * for each press; onEnd(state) when it stops for any reason. spawnReader and now are for tests. Returns { state(),
 * preview() → { width, height, data: Buffer } | null, record(seconds, file) → Promise<{ frames, skipped, bytes }>,
 * touch(), stop() }.
 */
export function openLive({ camera, mode, reader = readerPath(), onButton = () => {}, onEnd = () => {}, log = () => {}, spawnReader = (file, args) => spawn(file, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }), now = Date.now, setTimer = setInterval, clearTimer = clearInterval }) {
  const m = camera.MODES[mode]
  if (!m) throw Object.assign(new Error(`No such mode: ${mode}.`), { status: 400 })
  if (!reader) throw Object.assign(new Error('The camera reader (s2c-camera) is not here: build it with scripts/build-camera-reader.mjs.'), { status: 500 })
  const tally = makeTally(m.periodMs)
  const press = camera.buttonPresses()
  const s = { mode, phase: 'opening', firstMs: null, reset: false, ended: null, error: null, unsaid: 0, started: now() }
  let preview = null
  let record = null
  let seen = now()
  let guard = null
  let firstUs = null
  const child = spawnReader(reader, readerArgs({ usb: camera.USB, modes: camera.MODES }, mode))
  child.on('error', (e) => finish(`error ${e.message}`))
  child.stdin.on('error', () => {})

  function finish(why) {
    if (s.ended) return
    s.ended = why
    s.phase = 'ended'
    clearTimer(guard)
    record?.reject(new Error('The stream stopped before the recording was done.'))
    record = null
    onEnd(state())
  }

  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const [kind, ...rest] = line.split(' ')
    if (kind === 'f') {
      const h = camera.headOf(Buffer.from(rest[2] ?? '', 'hex'), mode)
      tally.add(h, Number(rest[0]))
      // The first frames can be ones the scanner held from before the stream (a start "pressed" 32 ms after the
      // first frame, 3 December): followed, so the press after is right, but not told.
      const us = Number(rest[0])
      firstUs ??= us
      const b = press(Buffer.from(rest[2] ?? '', 'hex'))
      if (b && us - firstUs >= SETTLE_US) onButton(b)
      return
    }
    if (kind === 'p') {
      preview = { width: Number(rest[0]), height: Number(rest[1]), data: Buffer.from(rest[2] ?? '', 'base64'), at: now() }
      return
    }
    // Frames the reader let go unsaid because this side had stopped reading (64 MB behind): counted apart, as the
    // scanner's clock will count them missed as well.
    if (kind === 'lost') s.unsaid += Number(rest[0]) || 0
    else if (kind === 'open') s.phase = 'waiting'
    else if (kind === 'first') {
      s.phase = 'streaming'
      s.firstMs = Number(rest[0])
      s.reset = s.firstMs > RESET_MS
      log(`Scanner: streaming (${mode}), first frame after ${s.firstMs} ms${s.reset ? ': the scanner went back to its start-up mode' : ''}.`)
    } else if (kind === 'rec') {
      const [frames, skipped, bytes] = rest.map(Number)
      const r = record
      record = null
      if (r && frames > 0) r.resolve({ frames, skipped, bytes })
      else r?.reject(new Error('The recording could not be written.'))
    } else if (kind === 'end') finish(rest.join(' ') || 'end')
    else if (['none', 'notype', 'busy', 'denied', 'error'].includes(kind)) {
      s.error = kind
      finish(line)
    }
  })
  child.on('exit', (code) => finish(`exit ${code}`))

  // The laser is not left on for nobody: stopped when the stream has not been looked at for KEEP_MS.
  guard = setTimer(() => {
    if (now() - seen > KEEP_MS) {
      log('Scanner: the live view was not looked at for 10 s, so the stream (and the laser) was stopped.')
      stop()
    }
  }, 1000)
  guard?.unref?.()

  function state() {
    // Frames this side let go unsaid leave gaps in the scanner's clock too: they are not the scanner's misses.
    const t = tally.state()
    return { ...s, ...t, dropped: Math.max(0, t.dropped - s.unsaid), recording: Boolean(record) }
  }
  function stop() {
    try {
      child.stdin.end('quit\n')
    } catch {
      /* gone already */
    }
    // The reader ends itself within 2 s of a quit; killed after that, which the system answers by closing the camera.
    setTimeout(() => {
      if (!s.ended) child.kill()
    }, 3000).unref?.()
  }
  return {
    state,
    preview: () => preview,
    touch: () => {
      seen = now()
    },
    record(seconds, file) {
      if (s.phase !== 'streaming') return Promise.reject(Object.assign(new Error('The stream is not running yet.'), { status: 409 }))
      if (record) return Promise.reject(Object.assign(new Error('A recording is already being made.'), { status: 409 }))
      const secs = Math.min(MAX_RECORD_S, Math.max(0.1, Number(seconds) || 1))
      // By the scanner's own time between frames, as it was left.
      const frames = Math.max(1, Math.round((secs * 1000) / tally.period()))
      return new Promise((resolve, reject) => {
        record = { resolve, reject }
        child.stdin.write(`record ${frames} ${file}\n`)
      })
    },
    stop,
  }
}
