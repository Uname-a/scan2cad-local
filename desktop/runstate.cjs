// SPDX-License-Identifier: AGPL-3.0-only
// The desktop shell's decisions while scans run, apart from Electron so they
// can be tested (server/test/runstate.test.js): whether closing asks first
// (AUDIT A15), holding the computer awake (R1), reloading a crashed window (R9),
// and whether the developer tools are offered (S13).

const { waitsForPerson } = require('./tray.cjs')

/** The jobs that are working or will: running, or queued behind one. A job waiting for the person is not, nor one in the queue that waits for an OK to a paid AI model. */
const ACTIVE = new Set(['queued', 'running'])
const activeJobs = (list) => (list ?? []).filter((j) => ACTIVE.has(j?.status) && !j.asks)

/**
 * What closing the window, or quitting, does now: 'quit' at once, or 'ask'
 * first. Asked only while scans run and there is a window to ask in; never
 * once the person said quit, or when the command line or the system quits.
 */
function closeAction({ active, confirmed = false, hasWindow = true }) {
  if (confirmed || !hasWindow || !active) return 'quit'
  return 'ask'
}

/** The buttons of the question, in order, and what each does. */
const CLOSE_CHOICES = ['background', 'quit', 'cancel']
const closeChoice = (response) => CLOSE_CHOICES[response] ?? 'cancel'

/**
 * Whether the app, running on in the background after its window was closed,
 * should now quit: once nothing runs or waits in the queue, and no window was
 * opened again meanwhile.
 */
const quitWhenIdle = ({ background, hasWindow, active }) => Boolean(background && !hasWindow && !active)

/**
 * The computer kept awake while scans run (Electron's powerSaveBlocker,
 * 'prevent-app-suspension': the screen may still turn off). set(true) holds
 * it, set(false) lets go; each change is told once to onChange.
 */
class PowerHold {
  constructor(blocker, onChange = () => {}) {
    this.blocker = blocker
    this.onChange = onChange
    this.id = null
  }

  get held() {
    return this.id !== null && this.blocker.isStarted(this.id)
  }

  set(want) {
    if (want && !this.held) {
      this.id = this.blocker.start('prevent-app-suspension')
      this.onChange(true)
    } else if (!want && this.id !== null) {
      if (this.blocker.isStarted(this.id)) this.blocker.stop(this.id)
      this.id = null
      this.onChange(false)
    }
  }
}

/**
 * A window whose page crashed is reloaded, but not over and over: after
 * `limit` crashes within `windowMs`, note() says no and the page is left.
 */
class CrashGuard {
  constructor({ limit = 3, windowMs = 60_000 } = {}) {
    this.limit = limit
    this.windowMs = windowMs
    this.times = []
  }

  /** A crash at `now`: true to reload, false to stop trying. */
  note(now = Date.now()) {
    this.times = this.times.filter((t) => now - t < this.windowMs)
    this.times.push(now)
    return this.times.length <= this.limit
  }
}

/** A crash worth reloading for: anything but the page closing itself. */
const crashed = (details) => details?.reason !== 'clean-exit'

/**
 * The progress on the window's taskbar button (Electron's win.setProgressBar,
 * AUDIT U2), from the job list: the running scan's progress, yellow ('paused')
 * while it pauses; else a scan waiting for the person (the ones the tray counts: tray.cjs waitsForPerson), yellow at where
 * it stopped; else none (value -1). Queued scans alone show nothing: they may be
 * held, or set to run later.
 */
function taskbarProgress(list) {
  const jobs = (list ?? []).filter(Boolean)
  const frac = (j, floor) => Math.min(1, Math.max(floor, (Number(j.progress) || 0) / 100))
  const running = jobs.find((j) => j.status === 'running')
  if (running) return { value: frac(running, 0.02), mode: running.pausing ? 'paused' : 'normal' }
  const waiting = jobs.find(waitsForPerson)
  if (waiting) return { value: frac(waiting, 0.25), mode: 'paused' }
  return { value: -1, mode: 'none' }
}

/** Two taskbar states the same to the percent, so the button is not set again for nothing. */
const sameProgress = (a, b) => Boolean(a && b) && a.mode === b.mode && Math.round(a.value * 100) === Math.round(b.value * 100)

/**
 * Whether reload and the developer tools are offered (AUDIT S13): always when
 * run from the sources; in an installed app only with --devtools on its command
 * line or SCANLOCAL_DEVTOOLS=1, so a client never meets them.
 */
function devToolsAllowed({ packaged, env = {}, argv = [] }) {
  if (!packaged) return true
  return argv.includes('--devtools') || env.SCANLOCAL_DEVTOOLS === '1'
}

/**
 * This launch's API token: a new one, or the environment's SCANLOCAL_API_TOKEN where the developer tools are allowed
 * (the sources, or --devtools). An installed app does not take one from its environment: a short, fixed one would do
 * for every launch (PLAN SEC-6).
 */
function launchToken({ devTools, env = {}, make }) {
  return (devTools && env.SCANLOCAL_API_TOKEN) || make()
}

/**
 * What a run's or change's end is worth a notification as (server/src/jobs.js: one 'finished' event as it ends): the
 * part's status when one was made, 'waiting' for its axes, 'byhand' for the person to model it, 'failed' for a run that failed or a change not made — else
 * null (cancelled, paused, the app quitting). A job's record saved later — a rename, a hint, the clean-up, a part from
 * weeks ago after a restart — is no finish (AUDIT-2026-11-30 J6). 'asks' for a part that began to wait for the person's
 * OK to a paid AI model.
 */
function noticeOf(msg) {
  if (msg?.type === 'asks' && msg.job) return 'asks'
  if (msg?.type !== 'finished' || !msg.job) return null
  if (msg.outcome === 'made') return msg.job.status
  return ['waiting', 'byhand', 'failed'].includes(msg.outcome) ? msg.outcome : null
}

module.exports = { activeJobs, closeAction, closeChoice, CLOSE_CHOICES, quitWhenIdle, PowerHold, CrashGuard, crashed, devToolsAllowed, launchToken, noticeOf, taskbarProgress, sameProgress }
