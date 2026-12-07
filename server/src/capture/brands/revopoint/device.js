// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The Revopoint scanner itself, over its control channel (CAPTURE.md Y88;
// docs/capture-usb.md): its temperature, read once a minute, and the
// temperature it was calibrated at. The channel is reached through the helper
// native/revopoint-hid (s2c-revopoint), which can only listen and send Revo
// Scan's own temperature query, and lets out nothing else the scanner says.
//
// While Revo Scan is open it asks once a minute itself, and this only listens
// to the answers; otherwise this asks, once a minute. Nothing here starts the
// cameras, so the laser stays off. The calibration's temperature is heard when
// Revo Scan reads it from the scanner on connecting.

import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const exe = process.platform === 'win32' ? 's2c-revopoint.exe' : 's2c-revopoint'

/** Where the helper is: S2C_REVOPOINT_HELPER, beside the packaged app, or the build in the source tree; null if none. */
export function helperPath() {
  const tries = [
    process.env.S2C_REVOPOINT_HELPER,
    process.resourcesPath && path.join(process.resourcesPath, 'revopoint-hid', exe),
    path.join(here, '..', '..', '..', '..', '..', 'native', 'revopoint-hid', 'build', exe),
  ].filter(Boolean)
  return tries.find((f) => fs.existsSync(f)) ?? null
}

/** The udev rule that lets the person at a Linux computer open the scanner: beside the helper, or in the source tree. */
export const RULE = '70-scan2cad-revopoint.rules'
export function rulePath(helper = helperPath()) {
  const tries = [helper && path.join(path.dirname(helper), RULE), path.join(here, '..', '..', '..', '..', '..', 'desktop', 'build', 'linux', RULE)].filter(Boolean)
  return tries.find((f) => fs.existsSync(f)) ?? null
}

/** What to run once so that this user may open the scanner (Linux), then the scanner unplugged and plugged in again. */
export function allowCommand(rule = rulePath()) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`
  return `sudo cp ${q(rule ?? RULE)} /etc/udev/rules.d/ && sudo udevadm control --reload && sudo udevadm trigger`
}

/** How often the temperature is asked for, as Revo Scan does; a reading is kept two hours. */
export const EVERY_MS = 60000
const KEEP_MS = 2 * 3600 * 1000
const RETRY_MS = 15000
// Looked for again less often while the scanner is there but may not be opened: that waits on someone's command.
const DENIED_RETRY_MS = 60000
const round = (v) => Math.round(v * 100) / 100

/**
 * A "temp" line of the helper's, as a reading: { chip, scanner, sensors } in °C, or null. The scanner answers with four
 * values in thousandths of a degree. The first runs about 20 °C above the rest and rises while the cameras stream: its
 * processor, most likely. The other three sit together by the 29 °C Revo Scan shows, which is one of them: their mean
 * is taken as the scanner's (which one Revo Scan shows is not yet known).
 */
export function readingOf(line) {
  const m = /^temp((?: \d{1,6}){2,8})$/.exec(String(line).trim())
  if (!m) return null
  const sensors = m[1].trim().split(' ').map((v) => Number(v) / 1000)
  if (sensors.some((c) => !(c > -40 && c < 150))) return null
  const rest = sensors.slice(1)
  return { chip: round(sensors[0]), scanner: round(rest.reduce((s, c) => s + c, 0) / rest.length), sensors: sensors.map(round) }
}

/** A "calib" line: the calibration's temperature file as { scanner (°C), date (as the file has it) }, or null. */
export function calibrationOf(line) {
  const m = /^calib (\{.*\})$/.exec(String(line).trim())
  if (!m) return null
  try {
    const j = JSON.parse(m[1])
    const c = j.scanner
    if (typeof c !== 'number' || !(c > -40 && c < 150)) return null
    return { scanner: round(c), date: typeof j.date === 'string' && /^[\d :-]{10,19}$/.test(j.date) ? j.date : null }
  } catch {
    return null
  }
}

/**
 * The link to the scanner: started when the add-on is on (bridge.js), stopped when it is off. running(): whether Revo
 * Scan is open (then only its answers are listened to). spawnHelper, now and timers are for tests. state() gives
 * { connected, denied, allow, reading: { at, chip, scanner, sensors } | null, calibration: { scanner, date } | null },
 * denied being true while the scanner is there but this user may not open it (Linux with no udev rule), and allow the
 * command that lets them; at(time) the reading nearest that time within ten minutes, or null.
 */
export function openLink({ running = async () => false, log = () => {}, helper = helperPath, spawnHelper = (file) => spawn(file, ['run'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }), now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let child = null
  let connected = false
  let stopped = false
  let timer = null
  let missing = false
  let denied = false
  let allow = null
  let calibration = null
  const readings = []

  const later = (fn, ms) => {
    clearTimer(timer)
    timer = stopped ? null : setTimer(fn, ms)
    // The reading never keeps the service running by itself.
    timer?.unref?.()
  }

  async function ask() {
    if (stopped || !child || !connected) return
    // Revo Scan asks once a minute itself: then its answers are only listened to.
    if (!(await running().catch(() => false)) && child && connected) child.stdin.write('temp\n')
    later(ask, EVERY_MS)
  }

  function start() {
    if (stopped || child) return
    const file = helper()
    if (!file) {
      if (!missing) log('Revopoint scanner: its temperature cannot be read, as the helper (s2c-revopoint) is not here: build it with scripts/build-revopoint-hid.mjs.')
      missing = true
      return
    }
    child = spawnHelper(file)
    child.on('error', () => {})
    child.stdin.on('error', () => {})
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      if (line === 'ready') {
        if (!connected) log('Revopoint scanner: connected; its temperature is read once a minute.')
        connected = true
        denied = false
        later(ask, 1000)
        return
      }
      const r = readingOf(line)
      if (r) {
        const t = now()
        readings.push({ at: t, ...r })
        while (readings.length && readings[0].at < t - KEEP_MS) readings.shift()
        return
      }
      const c = calibrationOf(line)
      if (c) {
        calibration = c
        return
      }
      if (line === 'none') denied = false
      else if (/^denied \/dev\/hidraw\d{1,3}$/.test(line)) {
        allow = allowCommand(rulePath(file))
        if (!denied) log(`Revopoint scanner: it is plugged in, but this computer lets only an administrator open it (${line.slice(7)}), so its temperature cannot be read. Allow it once with: ${allow} — then unplug the scanner and plug it in again.`)
        denied = true
      }
    })
    child.on('exit', () => {
      if (connected) log('Revopoint scanner: disconnected.')
      child = null
      connected = false
      // No scanner, or it went: looked for again a little later.
      later(start, denied ? DENIED_RETRY_MS : RETRY_MS)
    })
  }

  start()
  return {
    state: () => ({ connected, denied, allow: denied ? allow : null, reading: connected && readings.length ? readings.at(-1) : null, calibration }),
    at(time) {
      let best = null
      for (const r of readings) if (Math.abs(r.at - time) <= 600000 && (!best || Math.abs(r.at - time) < Math.abs(best.at - time))) best = r
      return best
    },
    stop() {
      stopped = true
      clearTimer(timer)
      if (child) {
        try {
          child.stdin.end('quit\n')
        } catch {
          /* gone already */
        }
        child.kill()
      }
      child = null
      connected = false
    },
  }
}
