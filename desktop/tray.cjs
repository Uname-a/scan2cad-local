// SPDX-License-Identifier: AGPL-3.0-only
// The tray icon's decisions (AUDIT F11), apart from Electron so they can be
// tested (server/test/tray.test.js): what closing the window does, what the
// tray says of the queue, whether this desktop has a tray at all, and the
// "start with Windows" login item.

/**
 * What closing the window does now:
 *   'close' – it closes (and the app quits, as before the tray);
 *   'hide'  – it hides to the tray: scans run or wait in the queue, or the inbox is on and the person chose the tray;
 *   'ask'   – no tray, scans running: the question of AUDIT A15;
 *   'ask-tray' – the inbox alone keeps the app busy, and the person has not said what they want (PLAN UX-8):
 *             asked, keep running in the tray or quit, and the answer remembered (settings ui.onClose).
 * onClose: settings ui.onClose — 'ask', 'tray' or 'quit'. Never held up once the person, the command line or the
 * system said quit; never quit by it while a scan runs or waits.
 */
function windowCloseAction({ hasTray, active = 0, inboxOn = false, confirmed = false, onClose = 'ask' }) {
  if (confirmed) return 'close'
  if (hasTray && active > 0) return 'hide'
  if (hasTray && inboxOn) return onClose === 'tray' ? 'hide' : onClose === 'quit' ? 'close' : 'ask-tray'
  if (active > 0) return 'ask'
  return 'close'
}

/** Whether a part waits for the person: for its axes to be checked, to be modelled by hand, or for an OK to a paid AI model (server/src/jobs.js asks). The tray's count and the taskbar button's yellow (runstate.cjs). */
const waitsForPerson = (j) => j?.status === 'waiting' || j?.status === 'byhand' || Boolean(j?.asks)

/**
 * The queue as the tray says it: the scan building now (its name and stage),
 * how many wait behind it, how many wait for the person, and whether the queue
 * is held (hold: the service's queueState(), paused and runAt).
 */
function queueSummary(list, hold = null) {
  const jobs = (list ?? []).filter(Boolean)
  const running = jobs.find((j) => j.status === 'running') ?? null
  return {
    running: running ? { id: running.id, name: running.name ?? running.id, stage: running.stage ?? null } : null,
    queued: jobs.filter((j) => j.status === 'queued' && !j.asks).length,
    waiting: jobs.filter(waitsForPerson).length,
    paused: Boolean(hold?.paused),
    runAt: hold?.runAt ?? null,
  }
}

/**
 * The tray's queue item (PLAN, the queue strip): 'pause' while a scan builds or waits in a running queue, 'resume'
 * while it is held (for a time or not), or null with no queue to act on.
 */
function trayQueueAction(q) {
  if (q.paused || q.runAt) return 'resume'
  return q.running || q.queued ? 'pause' : null
}

/** How many parts in the queue will be built by themselves: not those that wait for the person's OK. */
const queueReady = (q) => (q?.order?.length ?? 0) - (q?.asks?.length ?? 0)

/**
 * Whether the queue just started by itself at its set time (before held until a time, now running with parts in
 * it): worth a notification, as the person set it and went away.
 */
const queueStartedAtTime = (before, now) => Boolean(before?.runAt && !now?.runAt && !now?.paused && (now?.running || queueReady(now) > 0))

/** Two summaries the same, so the menu is not built again for every bit of progress. */
const sameSummary = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Whether to put an icon in the tray. Windows and macOS have one. Linux has one
 * where the desktop shows StatusNotifier / AppIndicator icons: KDE, Xfce,
 * Cinnamon, MATE, LXQt, Budgie, Unity, Deepin; GNOME only with an extension, so
 * not by default. SCANLOCAL_TRAY=1 or 0 says so either way. Without a tray,
 * closing the window behaves as it did before.
 */
const LINUX_TRAY_DESKTOPS = ['kde', 'xfce', 'x-cinnamon', 'cinnamon', 'mate', 'lxqt', 'lxde', 'budgie', 'unity', 'deepin', 'pantheon', 'enlightenment']
function trayWanted(platform, env = {}) {
  if (env.SCANLOCAL_TRAY === '0') return false
  if (env.SCANLOCAL_TRAY === '1') return true
  if (platform === 'win32' || platform === 'darwin') return true
  if (platform !== 'linux') return false
  const desktops = String(env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION || '')
    .toLowerCase()
    .split(':')
    .map((d) => d.trim())
  return desktops.some((d) => LINUX_TRAY_DESKTOPS.includes(d))
}

/** Whether "start with Windows" is offered: Electron's login items are Windows' and macOS's only. */
const loginItemSupported = (platform) => platform === 'win32' || platform === 'darwin'

/** The switch a start at login carries: no window, the icon in the tray, the inbox watched. */
const TRAY_START_ARG = '--tray'

/**
 * The login item, for app.setLoginItemSettings and getLoginItemSettings:
 * this executable with --tray (from the sources, Electron with the app's
 * folder first). A second copy with a profile of its own (SCANLOCAL_USER_DATA:
 * a test beside an installed app) writes a login item of its own name, so it
 * never turns the installed app's on or off.
 */
function loginItem({ execPath, packaged, appPath, separateProfile = null }) {
  // Not quoted here: Electron quotes each argument that needs it (a quote of ours would be escaped and kept).
  const args = [...(packaged ? [] : [appPath]), TRAY_START_ARG]
  const item = { path: execPath, args }
  // The folder's last name, split at either slash, whatever this platform's own.
  if (separateProfile) item.name = `Scan2CAD Local (${String(separateProfile).split(/[\\/]+/).filter(Boolean).pop()})`
  return item
}

/**
 * Whether the login item is on, from app.getLoginItemSettings(): openAtLogin
 * is Electron's default name only (the app id), so a login item of another
 * name is looked for among launchItems (Windows).
 */
function loginItemOn(settings, item) {
  if (!item?.name) return Boolean(settings?.openAtLogin)
  return (settings?.launchItems ?? []).some((i) => i.name === item.name)
}

/**
 * Whether the app may say "it keeps running in the tray" now: once ever, the
 * first time the window hides to the tray. prefs is the shell's small file of
 * its own (desktop.json in the profile).
 */
const shouldTellTray = (prefs) => !prefs?.trayNoticeShown

module.exports = { waitsForPerson, trayQueueAction, queueReady, queueStartedAtTime, windowCloseAction, queueSummary, sameSummary, trayWanted, loginItemSupported, loginItem, loginItemOn, TRAY_START_ARG, shouldTellTray, LINUX_TRAY_DESKTOPS }
