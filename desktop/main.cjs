// SPDX-License-Identifier: AGPL-3.0-only
// Scan2CAD Local, the desktop app: the scanlocal service in the main process,
// the Banana Scan engine page in a hidden window of its own, and the UI in
// the main window. Everything listens on 127.0.0.1 only.
//
// Where things live:
//   the app's own files      resources/server, resources/engine (installed, read-only)
//   keys, token, settings    <userData>/config   (per user)
//   jobs and the inbox       <Documents>/Scan2CAD   (where people look for files)
//
// --setup (run by the Windows installer once the files are in place): the
// AI model's setup alone (server/public/setup.html), no engine, no inbox;
// it quits when that window closes, and at once when the setup was done
// before (an update). On a normal start the same window opens once while
// no AI model is set up — the first start on Linux, or after a silent install.

const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, net, powerSaveBlocker, safeStorage, screen, session, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const { EngineWindow } = require('./engine-window.cjs')
const { CardWindow } = require('./card-window.cjs')
const { commandFor, madePart, readOnFinish, runFor, writeOnFinish } = require('./finishcmd.cjs')
const { linkAction, fromService, isJobId, studioUrl, isPanelsUrl, showScript, isPrintFile, isStepFile, isOutFile } = require('./origin.cjs')
const { activeJobs, closeAction, closeChoice, quitWhenIdle, PowerHold, CrashGuard, crashed, devToolsAllowed, launchToken, noticeOf, taskbarProgress, sameProgress } = require('./runstate.cjs')
const { trayQueueAction, queueReady, queueStartedAtTime, windowCloseAction, queueSummary, sameSummary, trayWanted, loginItemSupported, loginItem, loginItemOn, TRAY_START_ARG, shouldTellTray } = require('./tray.cjs')
const { placeWindow, besideOthers, keepPlace } = require('./windowplace.cjs')
const { appFolders } = require('./folders.cjs')
const { textMenu } = require('./textmenu.cjs')
const { RotatingLog, logLimit, LOG_KEEP } = require('./logfile.cjs')
const updates = require('./updates.cjs')

// A second, separate copy (a test beside an installed app): its own profile, so
// its own single-instance lock and settings. Ports: SCANLOCAL_PORT, _ENGINE_PORT, _CDP_PORT.
if (process.env.SCANLOCAL_USER_DATA) app.setPath('userData', process.env.SCANLOCAL_USER_DATA)

const packaged = app.isPackaged
const resources = packaged ? process.resourcesPath : path.resolve(__dirname, '..')
const serverDir = path.join(resources, 'server')
// The engine's folder and the like: from the sources, the ones the environment names; installed, always the app's own.
const folders = appFolders({ packaged, env: process.env, resources, documents: app.getPath('documents') })
const docs = folders.data
const icon = path.join(__dirname, 'build', 'icon.png')
// Windows' own (build/make-app-ico.cjs), for the windows and the tray: the size it needs is in it at each display
// scale, where it would shrink the PNG's 512 px roughly. Given by its path, so that Windows picks.
const appIco = path.join(__dirname, 'build', 'app.ico')
const winIcon = process.platform === 'win32' && fs.existsSync(appIco) ? appIco : icon
const setupMode = process.argv.includes('--setup')
// --hidden (started by the scan2cad command line): no window until one is asked for.
let hiddenMode = process.argv.includes('--hidden')
// --tray (the login item, "Start with Windows"): no window, the icon in the tray, the inbox watched (AUDIT F11).
const trayStart = process.argv.includes(TRAY_START_ARG)
// Reload and the developer tools: from the sources, or with --devtools / SCANLOCAL_DEVTOOLS=1; never a client's by default (AUDIT S13).
const spellcheck = process.platform === 'darwin' // the Mac's own; elsewhere Electron fetches its dictionaries from Google
const devTools = devToolsAllowed({ packaged, env: process.env, argv: process.argv })
// The control file: where the command line finds this app (its address and this launch's token).
const controlFile = path.join(app.getPath('userData'), 'control.json')
// Windows shows an app's notifications under its app id, the installer's (electron-builder appId).
if (process.platform === 'win32') app.setAppUserModelId('local.scan2cad.app')

process.env.SCANLOCAL_ENGINE_DIR = folders.engine
process.env.SCANLOCAL_ROOT = folders.root
process.env.SCANLOCAL_DATA_DIR = folders.data
process.env.SCANLOCAL_JOBS_DIR = process.env.SCANLOCAL_JOBS_DIR || path.join(docs, 'jobs')
process.env.SCANLOCAL_INBOX_DIR = process.env.SCANLOCAL_INBOX_DIR || path.join(docs, 'Inbox')
process.env.SCANLOCAL_CONFIG_DIR = process.env.SCANLOCAL_CONFIG_DIR || path.join(app.getPath('userData'), 'config')
// The bundled model runner (llama.cpp's llama-server) ships in resources/llama.
if (folders.llama) process.env.SCANLOCAL_LLAMA_DIR = folders.llama
// Models are gigabytes: on this machine, never in a roaming or synced profile.
process.env.SCANLOCAL_MODELS_DIR =
  process.env.SCANLOCAL_MODELS_DIR ||
  (process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Scan2CAD Local', 'models')
    : process.platform === 'linux'
      ? path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'Scan2CAD Local', 'models')
      : path.join(app.getPath('userData'), 'models'))
// Engines installed by an engine update (server/src/enginepack.js): beside the models, never in the install folder,
// which an app update replaces.
process.env.SCANLOCAL_ENGINES_DIR = process.env.SCANLOCAL_ENGINES_DIR || path.join(path.dirname(process.env.SCANLOCAL_MODELS_DIR), 'engines')

// WebGL for the engine page where there is no graphics card Chromium will use: SwiftShader, on the processor. A driver
// Chromium refuses is left refused (GPU.md GP24, 14 December 2026): it can draw wrongly, and the page falls back to
// SwiftShader by itself, as it does with no card.
app.commandLine.appendSwitch('enable-unsafe-swiftshader')
// Settings › Engine › Engine graphics: Software (GPU.md GP5), or SCANLOCAL_ENGINE_GRAPHICS=software: the app draws on
// the processor, its own windows with the engine's, since one process draws for every window. Read as the app starts,
// before the service is up: a change is taken at the next start.
if (engineGraphicsSoftware()) app.disableHardwareAcceleration()

function engineGraphicsSoftware() {
  if (String(process.env.SCANLOCAL_ENGINE_GRAPHICS ?? '').toLowerCase() === 'software') return true
  try {
    return JSON.parse(fs.readFileSync(path.join(process.env.SCANLOCAL_CONFIG_DIR, 'settings.json'), 'utf8'))?.engine?.graphics === 'software'
  } catch {
    return false
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

let svc = null
let mainWin = null
let engineWin = null
// server/src/openfiles.js, loaded with the service.
let openFiles = null
// The person closed the window while scans ran and chose to keep them running: the app quits once the queue is idle (AUDIT A15).
let background = false
// The person, the command line or the system said quit: no more asking.
let quitConfirmed = false
// The icon in the tray (AUDIT F11): null where there is none, before the service is up, and in --setup.
let tray = null
// Windows signing out or shutting down: never held up by the question, whichever window is told first.
app.on('browser-window-created', (_e, win) => {
  win.on('query-session-end', () => {
    quitConfirmed = true
  })
})
const logFile = () => path.join(process.env.SCANLOCAL_CONFIG_DIR, 'scan2cad.log')
// Kept to 5 MB, with three old files beside it (AUDIT R5); SCANLOCAL_LOG_MAX_BYTES for a test.
const logger = new RotatingLog(logFile(), { maxBytes: logLimit(process.env), keep: LOG_KEEP })
function log(m) {
  const line = `[${new Date().toISOString()}] ${m}\n`
  // No log is no reason to stop: a line that cannot be written is dropped.
  logger.write(line)
  if (!packaged) process.stdout.write(line)
}

// The shell's own few settings, in its profile: whether the tray's first notice was shown (AUDIT F11), and the windows'
// places (STUDIO.md W55).
const prefsFile = path.join(app.getPath('userData'), 'desktop.json')
function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsFile, 'utf8')) ?? {}
  } catch {
    return {}
  }
}
function writePrefs(change) {
  try {
    fs.writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), ...change }, null, 2))
  } catch (err) {
    log(`Could not save ${prefsFile}: ${err.message}`)
  }
}

/** The screens there are, the main one first, each without its taskbar. */
const screenAreas = () => {
  const main = screen.getPrimaryDisplay()
  return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)].map((d) => d.workArea)
}
// What still waits to be written of the open windows' places, one a window.
const placeKeepers = new Set()
/** A window put to the place it was given, and that kept by its name from the answer's begin() on. */
function keepAs(name, win, at) {
  // Again, now that it stands on its screen: one scaled otherwise than the main screen gives it another size at first.
  if ('x' in at) win.setBounds(at)
  const keeper = keepPlace(win, {
    screenOf: (r) => screen.getDisplayMatching(r).workArea,
    save: (state) => writePrefs({ windows: { ...readPrefs().windows, [name]: state } }),
  })
  placeKeepers.add(keeper)
  win.on('closed', () => placeKeepers.delete(keeper))
  return keeper
}
/**
 * A window opened as one of its name ('main', 'studio') was left: its size, place and screen, and whether it was
 * maximised (windowplace.cjs); shown once its page is ready, and its place kept from then on.
 */
function openAsLeft(name, usual, options, others = []) {
  const screens = screenAreas()
  const left = placeWindow(readPrefs().windows?.[name], screens, usual)
  const { maximized, ...at } = placeWindow(besideOthers(left, others), screens, usual)
  const win = new BrowserWindow({ ...options, ...at, show: false })
  const keeper = keepAs(name, win, at)
  win.once('ready-to-show', () => {
    if (maximized) win.maximize()
    win.show()
    keeper.begin()
  })
  return win
}

/** Links in a window of ours: the service's pages stay in the app, the web opens in the browser. */
function guardLinks(win, origin) {
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    const act = linkAction(u, origin)
    if (isPanelsUrl(u, origin)) return { action: 'allow', overrideBrowserWindowOptions: panelsOptions() }
    if (act === 'allow') return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: winIcon } }
    if (act === 'external') shell.openExternal(u)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, u) => {
    const act = linkAction(u, origin)
    if (act !== 'allow') {
      e.preventDefault()
      if (act === 'external') shell.openExternal(u)
    }
  })
  // One that it opened is held to the same.
  win.webContents.on('did-create-window', (child, { url: u }) => {
    guardLinks(child, origin)
    if (isPanelsUrl(u, origin)) takePanels(child)
  })
  // The service never redirects off itself: one that would is stopped, and not opened elsewhere either.
  win.webContents.on('will-redirect', (e, u) => {
    if (linkAction(u, origin) !== 'allow') e.preventDefault()
  })
}

/**
 * The system's secure store for API keys, through Electron's safeStorage:
 * DPAPI on Windows, the Keychain on macOS, the desktop's keyring on Linux.
 * None when it cannot keep a key safe (Linux with no keyring falls back to a
 * fixed password, no better than plain text): keys are then written as they
 * are, and Settings says so.
 */
function systemVault() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null
    let kind = process.platform === 'win32' ? 'Windows (DPAPI)' : process.platform === 'darwin' ? 'macOS Keychain' : 'system keyring'
    if (process.platform === 'linux') {
      const backend = safeStorage.getSelectedStorageBackend?.()
      if (!backend || backend === 'basic_text' || backend === 'unknown') return null
      kind = `Linux keyring (${backend})`
    }
    return {
      kind,
      encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
      decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, 'base64')),
    }
  } catch (err) {
    log(`Secure store unavailable: ${err.message}`)
    return null
  }
}

/** The AI model's setup in a window of its own; onClosed when it is closed. */
function createSetupWindow(url, { parent = null, onClosed = () => {} } = {}) {
  const win = new BrowserWindow({
    width: 860,
    height: 820,
    minWidth: 560,
    minHeight: 520,
    title: t('Set up the AI model · Scan2CAD Local'),
    icon: winIcon,
    parent: parent ?? undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck, devTools },
  })
  win.once('ready-to-show', () => win.show())
  guardLinks(win, new URL(url).origin)
  win.on('closed', onClosed)
  win.loadURL(url)
  return win
}

/** Studio's windows (STUDIO.md W17), one a part, by job id. */
const studioWins = new Map()
/** A finished part opened in a window of its own to be worked on by hand (the service's studio.html); one already open is brought to the front. */
function createStudioWindow(id) {
  const open = studioWins.get(id)
  if (open && !open.isDestroyed()) {
    if (open.isMinimized()) open.restore()
    open.show()
    open.focus()
    return open
  }
  const others = [...studioWins.values()].filter((w) => !w.isDestroyed()).map((w) => w.getBounds())
  const win = openAsLeft(
    'studio',
    { width: 1400, height: 900 },
    {
      minWidth: 1000,
      minHeight: 640,
      title: 'Scan2CAD Local Studio',
      icon: winIcon,
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck, devTools },
    },
    others,
  )
  studioWins.set(id, win)
  if (process.platform !== 'darwin') win.setMenu(Menu.buildFromTemplate(menuTemplate(true)))
  guardLinks(win, new URL(svc.url).origin)
  win.on('closed', () => {
    if (studioWins.get(id) === win) studioWins.delete(id)
  })
  win.loadURL(studioUrl(svc.url, id))
  return win
}

/** The windows Studio's panels stand in (PARITY.md X43), opened by a Studio window's own page and closed with it. */
const panelWins = new Set()
/** Where such a window was left, on the screens there are now. */
function panelsPlace() {
  const usual = { width: 420, height: 860 }
  const others = [...panelWins].filter((w) => !w.isDestroyed()).map((w) => w.getBounds())
  return placeWindow(besideOthers(placeWindow(readPrefs().windows?.panels, screenAreas(), usual), others), screenAreas(), usual)
}
function panelsOptions() {
  const { maximized: _, ...at } = panelsPlace()
  return { ...at, minWidth: 260, minHeight: 320, title: 'Scan2CAD Local Studio', icon: winIcon, autoHideMenuBar: true }
}
function takePanels(win) {
  const { maximized, ...at } = panelsPlace()
  panelWins.add(win)
  win.on('closed', () => panelWins.delete(win))
  if (process.platform !== 'darwin') win.setMenu(Menu.buildFromTemplate(menuTemplate(true)))
  const keeper = keepAs('panels', win, at)
  if (maximized) win.maximize()
  keeper.begin()
}

/** Whether the AI model was set up already: the setup finished or skipped, or a model chosen. */
function setUp(settings) {
  const s = settings.get()
  return Boolean(s.setup?.done || s.llm?.model || s.pipeline?.useLlm === false)
}

function createMainWindow(url) {
  mainWin = openAsLeft(
    'main',
    { width: 1360, height: 900 },
    {
      minWidth: 760,
      minHeight: 560,
      title: 'Scan2CAD Local',
      icon: winIcon,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck, devTools },
    },
  )
  background = false
  mainWin.once('ready-to-show', () => updateTaskbar(true))
  mainWin.on('focus', () => mainWin.flashFrame(false))
  // Pictures and reports from the service open in a window of their own; the web opens outside.
  guardLinks(mainWin, new URL(url).origin)
  // Closing the window hides it to the tray while scans run or the inbox is on (AUDIT F11);
  // with no tray, closing while scans run asks first (AUDIT A15).
  mainWin.on('close', (e) => {
    const act = windowCloseAction({ hasTray: Boolean(tray), active: activeCount(), inboxOn: inboxOn(), confirmed: quitConfirmed || closing, onClose: svc?.settings.get().ui?.onClose })
    if (act === 'hide') {
      e.preventDefault()
      mainWin.hide()
      tellTrayOnce()
    } else if (act === 'ask') {
      e.preventDefault()
      askToQuit()
    } else if (act === 'ask-tray') {
      e.preventDefault()
      askTrayOrQuit()
    }
  })
  // A reload or a close while a scan uploads (the page's beforeunload): asked here, as Electron shows no box of its own.
  mainWin.webContents.on('will-prevent-unload', (e) => {
    // Answered at once (Electron needs the answer before it goes on); a rare question, a short wait.
    const leave = dialog.showMessageBoxSync(mainWin, {
      type: 'warning',
      title: 'Scan2CAD Local',
      message: t('A scan is still uploading.'),
      detail: t('Leave now and its upload breaks off; the scan is not kept.'),
      buttons: [t('Leave'), t('Stay')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    if (leave === 0) e.preventDefault()
  })
  mainWin.on('closed', () => {
    mainWin = null
    // Studio's windows go with it: a part left open there is saved by the service, to be picked up.
    for (const win of [...studioWins.values()]) if (!win.isDestroyed()) win.destroy()
    if (!background) app.quit()
  })
  watchPage(mainWin)
  mainWin.loadURL(url)
}

/**
 * The main window's page loaded again (after the setup). Not while the window
 * is being destroyed: its child, the setup, closes first, when the window has
 * no page left but does not say it is destroyed yet.
 */
function reloadMainPage() {
  const wc = mainWin && !mainWin.isDestroyed() ? mainWin.webContents : null
  if (wc && !wc.isDestroyed()) wc.reload()
}

/** The scans running or queued now (the service's job list). */
const activeCount = () => (svc ? activeJobs(svc.jobs.list()).length : 0)
/** Whether the inbox folder is watched: then the app has work to do with no window. */
// The inbox, or the watched folder (CLEANUP.md K77): either keeps the app watching with the window closed.
const inboxOn = () => Boolean(svc && !setupMode && (svc.settings.get().inbox?.enabled || svc.settings.get().watched?.enabled))

/** The main window brought up: shown again from the tray, or opened anew; at `hash`, a job's, where one is given. */
function showMainWindow(hash = '') {
  if (!svc || setupMode) return
  if (!mainWin) {
    hiddenMode = false
    createMainWindow(`${svc.url}${hash}`)
    return
  }
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.show()
  mainWin.focus()
  if (hash) mainWin.webContents.executeJavaScript(showScript(hash)).catch(() => {})
}

/**
 * The window hid to the tray for the first time: say once, in a notification,
 * that the app keeps running there (and where to quit it).
 */
function tellTrayOnce() {
  if (!shouldTellTray(readPrefs())) return
  writePrefs({ trayNoticeShown: true })
  log('The window hid to the tray; told once')
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: t('Scan2CAD Local is still running'),
    body: t('Scans and the inbox carry on with the window closed. Click the icon in the tray to open it again, or right-click it to quit.'),
    icon,
  })
  n.on('click', () => showMainWindow())
  n.show()
}

/** A run's step (pipeline.js stage()) as the tray says it: the page's words for it. */
const stageWord = (s) =>
  ({
    engine: t('starting the engine'),
    ingest: t('reading the files'),
    merge: t('merging the scans'),
    open: t('opening the scan'),
    wrap: t('closing the point cloud'),
    inspect: t('checking the scan'),
    repair: t('repairing the scan'),
    align: t('aligning'),
    model: t('modelling'),
    review: t('second opinion'),
    export: t('exporting'),
    verify: t('measuring against the scan'),
    report: t('writing the report'),
    edit: t('making the change'),
    revert: t('going back'),
    instruction: t('making the change'),
  })[s] ?? s ?? ''

/** The tray's lines about the queue: what builds now, what waits behind it, what waits for the person. */
function queueLines(q) {
  const lines = []
  if (q.running) lines.push(q.running.stage ? t('Building {name}: {stage}', { name: q.running.name, stage: stageWord(q.running.stage) }) : t('Building {name}', { name: q.running.name }))
  if (q.queued) lines.push(q.runAt ? t('In the queue: {n}, from {time}', { n: q.queued, time: new Date(q.runAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) : q.paused ? t('In the queue: {n}, paused', { n: q.queued }) : t('In the queue: {n}', { n: q.queued }))
  if (q.waiting) lines.push(t('Waiting for you: {n}', { n: q.waiting }))
  if (!lines.length) lines.push(t('No scan running'))
  return lines
}

/** Whether "Start with Windows" is on: the login item read back from the system. */
const loginOptions = () =>
  loginItem({ execPath: process.execPath, packaged, appPath: app.getAppPath(), separateProfile: process.env.SCANLOCAL_USER_DATA || null })
function startsAtLogin() {
  try {
    const item = loginOptions()
    return loginItemOn(app.getLoginItemSettings({ path: item.path, args: item.args }), item)
  } catch {
    return false
  }
}
function setStartAtLogin(on) {
  try {
    app.setLoginItemSettings({ ...loginOptions(), openAtLogin: on })
    log(`Start with ${process.platform === 'darwin' ? 'login' : 'Windows'}: ${on ? 'on' : 'off'} (read back: ${startsAtLogin() ? 'on' : 'off'})`)
  } catch (err) {
    log(`Could not change the login item: ${err.message}`)
  }
  updateTray(true)
}

/** The tray's menu, built again when what it says of the queue changes (or `force`). */
let traySaid = null
function updateTray(force = false) {
  if (!tray || tray.isDestroyed()) return
  const q = queueSummary(svc?.jobs.list(), svc?.jobs.queueState())
  if (!force && sameSummary(q, traySaid)) return
  traySaid = q
  const lines = queueLines(q)
  tray.setToolTip(`Scan2CAD Local\n${lines.join('\n')}`.slice(0, 127))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('Open Scan2CAD Local'), click: () => showMainWindow() },
      { type: 'separator' },
      ...lines.map((label) => ({ label, enabled: false })),
      // Hold or release the queue from the tray, as the strip over the list does (server jobs.js setQueue).
      ...(trayQueueAction(q) === 'pause'
        ? [{ label: t('Pause the queue after this scan'), click: () => svc?.jobs.setQueue({ paused: true }) }]
        : trayQueueAction(q) === 'resume'
          ? [{ label: t('Resume the queue now'), click: () => svc?.jobs.setQueue({ paused: false }) }]
          : []),
      { type: 'separator' },
      { label: t('Open inbox folder'), click: () => shell.openPath(svc?.inbox.folder || process.env.SCANLOCAL_INBOX_DIR) },
      ...(loginItemSupported(process.platform)
        ? [
            {
              label: process.platform === 'darwin' ? t('Start at login, in the menu bar') : t('Start with Windows, in the tray'),
              type: 'checkbox',
              checked: startsAtLogin(),
              click: (item) => setStartAtLogin(item.checked),
            },
          ]
        : []),
      { type: 'separator' },
      // Through the same question as File → Quit while scans run (AUDIT A15).
      { label: t('Quit Scan2CAD Local'), click: () => app.quit() },
    ]),
  )
}

/**
 * The tray's picture. On Windows, the windows' own (build/app.ico). Elsewhere,
 * the PNG scaled to 16 and 32 px.
 */
function trayImage() {
  if (winIcon === appIco) return appIco
  const big = nativeImage.createFromPath(icon)
  const img = big.resize({ width: 16, height: 16, quality: 'best' })
  img.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: big.resize({ width: 32, height: 32, quality: 'best' }).toPNG() })
  return img
}

/** The icon in the tray, where this desktop has one (tray.cjs trayWanted). */
function createTray() {
  if (tray || setupMode || !trayWanted(process.platform, process.env)) return
  try {
    tray = new Tray(trayImage())
    // A click on the icon brings the window up; the menu is on a right-click (on Linux, on any click).
    tray.on('click', () => showMainWindow())
    tray.on('double-click', () => showMainWindow())
    updateTray(true)
    log('Tray icon shown')
  } catch (err) {
    tray = null
    log(`No tray icon: ${err.message}`)
  }
}

/**
 * The window closed with the inbox on and nothing running (PLAN UX-8): keep running in the tray, the inbox watched,
 * or quit. Asked until the person ticks "Remember", which Settings → Inbox can change again (settings ui.onClose).
 */
let askingTray = false
async function askTrayOrQuit() {
  if (askingTray || !mainWin) return
  askingTray = true
  try {
    const { response, checkboxChecked } = await dialog.showMessageBox(mainWin, {
      type: 'question',
      title: 'Scan2CAD Local',
      message: t('Keep Scan2CAD Local running in the tray?'),
      detail: t('The inbox folder is watched while the app runs: scans saved into it are built with the window closed. Quit, and the inbox waits until the app is started again.'),
      buttons: [t('Keep running in the tray'), t('Quit'), t('Cancel')],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      checkboxLabel: t('Remember this (Settings → Inbox)'),
      checkboxChecked: true,
    })
    const choice = response === 0 ? 'tray' : response === 1 ? 'quit' : null
    if (!choice) return
    if (checkboxChecked) svc?.settings.update({ ui: { onClose: choice } })
    log(`Closing with the inbox on: ${choice}${checkboxChecked ? ' (remembered)' : ''}`)
    if (choice === 'tray') {
      mainWin?.hide()
      tellTrayOnce()
    } else {
      quitConfirmed = true
      app.quit()
    }
  } finally {
    askingTray = false
  }
}

/**
 * Scans are running and the person closed the window or chose Quit: keep them
 * running in the background (the window closes, the app finishes the queue,
 * tells each result, then quits), quit now (each can be run again at the
 * next start, from its checkpoint where it has one), or cancel.
 */
let asking = false
async function askToQuit() {
  if (asking || (!mainWin && !tray)) return
  asking = true
  try {
    if (mainWin?.isMinimized()) mainWin.restore()
    mainWin?.show()
    // Quit from the tray with no window open: asked in a box of its own.
    const ask = (opts) => (mainWin ? dialog.showMessageBox(mainWin, opts) : dialog.showMessageBox(opts))
    const { response } = await ask({
      type: 'question',
      title: 'Scan2CAD Local',
      message: t('A scan is still running.'),
      detail: t('Keep it running in the background: the window closes, the scans in the queue are finished, you are told as each one is, and then the app quits. Or quit now: the scans stop, and next time each can be run again, from its last checkpoint where it has one.'),
      buttons: [t('Keep running in the background'), t('Quit now'), t('Cancel')],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    })
    const choice = closeChoice(response)
    log(`Closing with ${activeCount()} scan(s) running or queued: ${choice}`)
    if (choice === 'quit') {
      quitConfirmed = true
      app.quit()
    } else if (choice === 'background') {
      background = true
      mainWin?.destroy()
      onQueue()
    }
  } finally {
    asking = false
  }
}

/**
 * The main window's page crashed or hangs (AUDIT R9): a crash reloads it, a
 * few times a minute at most; a hang asks whether to reload or wait. The
 * scans run in the app itself, not the page, and carry on either way.
 */
function watchPage(win) {
  const guard = new CrashGuard()
  const wc = win.webContents
  wc.on('render-process-gone', (_e, d) => {
    log(`Main window's page gone (${d.reason}, exit code ${d.exitCode})`)
    if (!crashed(d) || win.isDestroyed()) return
    if (guard.note()) {
      log('Main window reloaded after the crash')
      wc.reload()
    } else {
      // Closed, as if kept running in the background: the scans finish, and starting the app again opens a new window.
      log('Main window crashed again within the minute; closed, not reloaded')
      // Not showErrorBox: it would hold up the app's main process, and the scans with it, until answered.
      dialog
        .showMessageBox({
          type: 'error',
          title: 'Scan2CAD Local',
          message: t('The window keeps crashing'),
          detail: `${t('It is closed. Scans carry on, and the app quits when they are done; start the app again to open the window.')}\n\n${t('Log: {file}', { file: logFile() })}`,
        })
        .catch(() => {})
        // With nothing running, the app quits once the person has read it.
        .finally(onQueue)
      background = true
      win.destroy()
    }
  })
  let hang = null
  win.on('unresponsive', async () => {
    if (hang) return
    log('Main window not responding')
    hang = new AbortController()
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Scan2CAD Local',
        message: t('The window is not responding.'),
        detail: t('Reload it, or wait a little longer. Scans carry on either way.'),
        buttons: [t('Reload'), t('Wait')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        signal: hang.signal,
      })
      if (response === 0 && !win.isDestroyed() && !hang.signal.aborted) {
        log('Main window reloaded: it was not responding')
        wc.reload()
      }
    } catch {
      /* the window went */
    } finally {
      hang = null
    }
  })
  win.on('responsive', () => {
    log('Main window responding again')
    hang?.abort()
  })
}

/**
 * The queue changed: the computer is kept awake while scans run or wait in
 * the queue, and let sleep once it is idle (AUDIT R1); the app, running on
 * after its window was closed, quits once the queue is idle.
 */
const power = new PowerHold(powerSaveBlocker, (held) => log(held ? 'Keeping the computer awake while scans run' : 'The queue is idle: the computer may sleep again'))
let idleQuit = null
function onQueue() {
  const active = activeCount()
  power.set(active > 0)
  updateTray()
  updateTaskbar()
  updateQueueChanged(active)
  clearTimeout(idleQuit)
  if (quitWhenIdle({ background, hasWindow: Boolean(mainWin), active })) {
    // A few seconds for the last notification to show.
    idleQuit = setTimeout(() => {
      if (!quitWhenIdle({ background, hasWindow: Boolean(mainWin), active: activeCount() })) return
      log('The queue is done: quitting, as asked when the window was closed')
      quitConfirmed = true
      app.quit()
    }, 5000)
  }
}

/**
 * The running scan's progress on the window's taskbar button (AUDIT U2): set
 * when it changes by a percent or more, and on a new window.
 */
let taskbarSaid = null
function updateTaskbar(force = false) {
  if (!mainWin || mainWin.isDestroyed()) return
  const p = taskbarProgress(svc?.jobs.list())
  if (!force && sameProgress(p, taskbarSaid)) return
  taskbarSaid = p
  mainWin.setProgressBar(p.value, { mode: p.mode })
}

/** What a job's new status is worth telling, as a notification's words; null for the rest. */
// The app's language for the menu and the notifications (server/src/locale.js):
// English until the service is up, then the one chosen in Settings, else this
// computer's. A language changed in Settings shows here from the next start.
let tr = null
const t = (text, vars) => (tr ? tr.t(text, vars) : text.replace(/\{(\w+)\}/g, (m, k) => (vars?.[k] === undefined ? m : String(vars[k]))))
/** A notification's text in the unit chosen in Settings, as it stands now (server/public/lengths.js); names left as they are. */
let inUnit = (text) => text
/** A text with a count, in the singular or the plural the language has (server/public/i18n.js tn). */
const tn = (n, one, other, vars = {}) => (tr ? tr.tn(n, one, other, vars) : t(n === 1 ? one : other, { n, ...vars }))

const fig = (j) => ({ name: j.name, pct: j.result?.withinT ?? '?', T: j.result?.T ?? '?' })
const NOTICE = {
  done: (j) => t('{name}: met — {pct} % within ±{T} mm. The STEP is ready.', fig(j)),
  target_reached: (j) => t('{name}: target reached — {pct} % within ±{T} mm. The STEP is ready.', fig(j)),
  not_done: (j) => t('{name}: not done — {pct} % within ±{T} mm. The STEP is ready; the report lists what is open.', fig(j)),
  changed: (j) => t('{name}: changed as asked — {pct} % of the scan within ±{T} mm. The STEP is ready.', fig(j)),
  failed: (j) => (j.error ? t('{name} failed: {error}', { name: j.name, error: j.error }) : t('{name} failed: see its log', { name: j.name })),
  byhand: (j) => t('{name} is ready: model it in Studio.', { name: j.name }),
  waiting: (j) => (j.waitFor === 'cleaned' ? t('{name} is waiting: look at what its cleanup took, then go on.', { name: j.name }) : t('{name} is waiting: check its axes in the 3D view, then model.', { name: j.name })),
}

/**
 * Tell the person when a job finishes or stops to wait for them, while the
 * window is not in front: a system notification (a click brings the window
 * up) and the taskbar button flashing. Told once per run or change, as the
 * queue says it ended (runstate.cjs noticeOf): never for a part's record saved
 * for something else (AUDIT-2026-11-30 J6).
 */
function notifyJobs(jobs) {
  // Parts that wait for an OK to a paid AI model: told together, as an inbox may take many at once, and at the start for
  // those kept from before. Nothing builds them until the person looks, so said with no window too.
  const asked = new Set(jobs.queueState().asks)
  let soon = null
  const tellAsks = () => {
    clearTimeout(soon)
    soon = setTimeout(() => {
      const ids = [...asked].filter((id) => jobs.get(id)?.asks)
      asked.clear()
      if (!ids.length || (mainWin ? mainWin.isFocused() : hiddenMode)) return
      mainWin?.flashFrame(true)
      if (!Notification.isSupported()) return
      const j = jobs.get(ids[0])
      const say = ids.length === 1 ? t('{name} waits for your OK: it would use {model}, which costs money.', { name: j.name, model: j.asks.models.join(', ') }) : tn(ids.length, '{n} part waits for your OK: it would use an AI model that costs money.', '{n} parts wait for your OK: they would use an AI model that costs money.')
      const n = new Notification({ title: t('A paid AI model: your OK is needed'), body: say, icon })
      n.on('click', () => showMainWindow(`#job=${j.id}`))
      n.show()
      log(`Notified: ${say}`)
    }, 2000)
  }
  if (asked.size) tellAsks()
  jobs.on((msg) => {
    const kind = noticeOf(msg)
    if (kind === 'asks') {
      asked.add(msg.id)
      return tellAsks()
    }
    const say = kind && NOTICE[kind]
    if (!say) return
    const j = msg.job
    // With no window, told only when the person closed it and kept the scans running (not under the command line's --hidden).
    if (mainWin ? mainWin.isFocused() : !background) return
    mainWin?.flashFrame(true)
    if (Notification.isSupported()) {
      const n = new Notification({ title: kind === 'waiting' || kind === 'byhand' ? t('A scan is waiting for you') : kind === 'changed' ? t('A change is made') : t('A scan is finished'), body: inUnit(say(j), [j.name]), icon })
      n.on('click', () => showMainWindow(`#job=${j.id}`))
      n.show()
      log(`Notified: ${say(j)}`)
    }
  })
}

/** Where the program run when a part finishes is kept: beside the app's own settings, out of the service's reach. */
const onFinishFile = () => path.join(app.getPath('userData'), 'on-finish.json')

async function pickOnFinish(win) {
  const was = readOnFinish(onFinishFile())
  const r = await dialog.showOpenDialog(boxOver(win), {
    title: t('Run a program when a part finishes'),
    message: t('It is run with the part’s folder, its job id, how it came out and its name.'),
    defaultPath: was?.program,
    properties: ['openFile'],
  })
  if (r.canceled || !r.filePaths[0]) return
  writeOnFinish(onFinishFile(), r.filePaths[0])
  log(`When a part finishes, ${r.filePaths[0]} is run`)
  buildMenu()
}

/** Each part finished, the person's program run (finishcmd.cjs), not waited for; what it writes goes to the log. */
function runOnFinish(jobs) {
  const told = new Map()
  jobs.on((msg) => {
    // Only as the queue says a part was just made: a rename or a hint saved on an old part runs nothing (AUDIT-2026-11-30 J6).
    const run = runFor(madePart(msg), told, process.env.SCANLOCAL_JOBS_DIR)
    const kept = run && readOnFinish(onFinishFile())
    if (!kept) return
    const c = commandFor(kept.program, run.args)
    try {
      const child = require('node:child_process').spawn(c.file, c.args, { ...c.options, env: { ...process.env, ...run.env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      const said = (b) => log(`${path.basename(kept.program)}: ${String(b).trim().slice(0, 500)}`)
      child.stdout.on('data', said)
      child.stderr.on('data', said)
      child.on('error', (err) => log(`${kept.program} could not be run: ${err.message}`))
      child.on('exit', (code) => log(`${path.basename(kept.program)} ran for ${msg.job.name}: exit ${code}`))
    } catch (err) {
      log(`${kept.program} could not be run: ${err.message}`)
    }
  })
}

/** Whether a window is one of Studio's. */
const isStudio = (win) => Boolean(win) && [...studioWins.values(), ...panelWins].includes(win)
/** What a box asked for from the menu stands over: the window the menu is in, else the main one. */
const boxOver = (win) => (win && !win.isDestroyed() ? win : (mainWin ?? undefined))

/**
 * A menu item a page carries out (scan2cadDo: app/commands.js, studio/main.js), with the key that does the same there.
 * inStudio: done by the Studio window the menu is in; else the main window is brought up and does it.
 */
function pageItem(label, accelerator, what, inStudio = false) {
  return {
    label,
    enabled: !setupMode,
    ...(accelerator ? { accelerator, registerAccelerator: false } : {}),
    click: (_item, win) => {
      const studio = inStudio && isStudio(win)
      if (!studio) showMainWindow()
      // As from a click, so a file may be asked for.
      ;(studio ? win : mainWin)?.webContents.executeJavaScript(`window.scan2cadDo?.(${JSON.stringify(what)})`, true).catch(() => {})
    },
  }
}

/** The menus: the app's, and Studio's windows' own, where a window has one (macOS has the one at the top of the screen). */
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(false)))
  for (const win of [...studioWins.values(), ...panelWins]) if (!win.isDestroyed()) win.setMenu(Menu.buildFromTemplate(menuTemplate(true)))
}

/** What the menu holds. studio: in a Studio window, whose search, guide, keys and "Update the part" stand in the place of the main window's. */
function menuTemplate(studio) {
  const jobsDir = process.env.SCANLOCAL_JOBS_DIR
  return [
    {
      label: t('File'),
      submenu: [
        // The keys are the page's (public/keys.js): shown here, not taken here, so each is done once.
        // In Studio, no key is shown for what only the main window does.
        pageItem(t('Add a scan…'), studio ? null : 'CmdOrCtrl+O', 'open'),
        studio ? pageItem(t('Update the part'), null, 'keep', true) : pageItem(t('Save the part'), 'CmdOrCtrl+S', 'save'),
        pageItem(t('Settings…'), studio ? null : 'CmdOrCtrl+,', 'settings'),
        { type: 'separator' },
        { label: t('Open inbox folder'), click: () => shell.openPath(svc?.inbox.folder || process.env.SCANLOCAL_INBOX_DIR) },
        { label: t('Open jobs folder'), click: () => shell.openPath(jobsDir) },
        { type: 'separator' },
        // A program of the person's own run when a part finishes (finishcmd.cjs): picked here only, never from a page.
        { label: t('Run a program when a part finishes…'), click: (_item, win) => pickOnFinish(win) },
        { label: t('Stop running that program'), enabled: Boolean(readOnFinish(onFinishFile())), click: () => (writeOnFinish(onFinishFile(), null), log('No program is run when a part finishes'), buildMenu()) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: t('View'),
      submenu: [
        pageItem(studio ? t('Search tools') : t('Search commands…'), 'CmdOrCtrl+K', 'palette', true),
        { label: t('Show engine window'), click: () => engineWin?.show() },
        { type: 'separator' },
        ...(devTools ? [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }] : []),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
      ],
    },
    {
      label: t('Help'),
      submenu: [
        pageItem(t('Guide'), 'F1', 'guide', true),
        pageItem(studio ? t('Keys') : t('Keyboard'), null, 'keys', true),
        // Round the main window: not offered in Studio.
        ...(studio ? [] : [pageItem(t('Show me round'), null, 'tour')]),
        { type: 'separator' },
        { label: t('Open log file'), click: () => shell.openPath(logFile()) },
        { label: t('Save diagnostics…'), enabled: !setupMode, click: saveDiagnostics },
        { label: t('Open settings folder'), click: () => shell.openPath(process.env.SCANLOCAL_CONFIG_DIR) },
        { label: t('Check for updates…'), enabled: !setupMode, click: (_item, win) => checkForUpdates(win) },
        { label: t('Third-party notices'), click: () => shell.openPath(path.join(resources, 'NOTICE.md')) },
        { type: 'separator' },
        {
          label: t('About Scan2CAD Local'),
          click: (_item, win) =>
            dialog.showMessageBox(boxOver(win), {
              type: 'info',
              title: 'Scan2CAD Local',
              message: `Scan2CAD Local ${app.getVersion()}`,
              detail: `${t('Scan to STEP on this computer. Free software under the GNU AGPL v3, © 2026 Uname-a (LICENSE): its source comes with this app (resources/app-source.zip). Commercial licences are available (COMMERCIAL.md).')}\n\n${t(
                'It runs Banana Scan, a fork of ScanRuler by Stefan Hermann (CNC Kitchen), as a separate program. Banana Scan is free software under the GNU AGPL v3: its complete source comes with this app (resources/engine-source.zip) and is at github.com/Uname-a/banana-scan. Help → Third-party notices lists every component and its licence.',
              )}${engineInUse()}`,
            }),
        },
      ],
    },
  ]
}

/**
 * What the page may ask of the app, answered only for the service's own page
 * (AUDIT S5): a frame of any other origin — an engine page, a link that got
 * through — is refused, and nothing it asked is done.
 */
const fromApp = (event) => fromService(event.senderFrame?.url, svc?.url)
const handle = (channel, run) =>
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromApp(event)) {
      log(`Refused ${channel} from ${event.senderFrame?.url ?? 'an unknown frame'}`)
      return undefined
    }
    return run(event, ...args)
  })

handle('open-job-folder', (_e, id) => {
  if (!isJobId(id)) return
  return shell.openPath(path.join(process.env.SCANLOCAL_JOBS_DIR, id, 'out'))
})
// A finished part in Studio's own window (STUDIO.md W17).
handle('open-studio', (_e, id) => {
  if (!isJobId(id) || !svc) return false
  createStudioWindow(id)
  return true
})
// The slicers on this computer (slicers.cjs), looked for once a launch; a part's 3MF or STL opened in one.
let slicerList = null
const slicers = () => (slicerList ??= require('./slicers.cjs').findSlicers())
handle('slicers', () => slicers().map(({ id, name }) => ({ id, name })))
handle('open-in-slicer', (_e, id, file, slicerId) => {
  if (!isJobId(id) || !isPrintFile(file)) return false
  const s = slicers().find((x) => x.id === slicerId)
  const f = path.join(process.env.SCANLOCAL_JOBS_DIR, id, 'out', file)
  if (!s || !fs.existsSync(f)) return false
  require('node:child_process').spawn(s.exe, [f], { detached: true, stdio: 'ignore' }).unref()
  log(`Opened ${file} in ${s.name}`)
  return true
})
// The CAD programs on this computer (cadapps.cjs), looked for once a launch; a part's STEP opened in one (AUDIT U14).
let cadList = null
const cadApps = () => (cadList ??= require('./cadapps.cjs').findCadApps())
handle('cad-apps', () => cadApps().map(({ id, name }) => ({ id, name })))
handle('open-in-cad', (_e, id, file, appId) => {
  if (!isJobId(id) || !isStepFile(file)) return false
  const c = cadApps().find((x) => x.id === appId)
  const f = path.join(process.env.SCANLOCAL_JOBS_DIR, id, 'out', file)
  if (!c || !fs.existsSync(f)) return false
  if (c.how === 'fusion') shell.openExternal(require('./cadapps.cjs').fusionLink(f)).catch((err) => log(`Fusion did not open ${file}: ${err.message}`))
  else require('node:child_process').spawn(c.exe, [f], { detached: true, stdio: 'ignore' }).unref()
  log(`Opened ${file} in ${c.name}`)
  return true
})
// Settings › AI model and the first-run window, Claude Desktop's "Connect" (ROADMAP D6, D10): the app as a Claude Desktop extension (server mcpb.js),
// made for this install, written to the temp folder and opened, which shows Claude Desktop's install dialog.
// Answers { ok, file } or { error } — no program to open it (Claude Desktop not installed), say.
handle('add-to-claude', async () => {
  try {
    const { makeBundle } = await import(pathToFileURL(path.join(serverDir, 'src', 'mcpb.js')).href)
    const { mcpSetup } = await import(pathToFileURL(path.join(serverDir, 'src', 'external.js')).href)
    const file = path.join(app.getPath('temp'), 'Scan2CAD-Local.mcpb')
    fs.writeFileSync(file, makeBundle({ ...mcpSetup(), version: app.getVersion() }))
    const err = await shell.openPath(file)
    if (err) return { error: err, file }
    log('Opened the Claude Desktop extension')
    return { ok: true, file }
  } catch (err) {
    return { error: err.message }
  }
})
// A part's file dragged out of the window, into a CAD program, a folder or an e-mail (AUDIT U14): the system's own drag,
// carrying the file itself. Sent, not invoked, so the drag starts while the mouse is still down.
ipcMain.on('start-drag', (event, id, file) => {
  if (!fromApp(event)) return log(`Refused start-drag from ${event.senderFrame?.url ?? 'an unknown frame'}`)
  if (!isJobId(id) || !isOutFile(file)) return
  const f = path.join(process.env.SCANLOCAL_JOBS_DIR, id, 'out', file)
  if (!fs.existsSync(f)) return
  event.sender.startDrag({ file: f, icon: nativeImage.createFromPath(icon).resize({ width: 32, height: 32 }) })
})
/** Help → Save diagnostics…: the app's diagnostics bundle (AUDIT F8, U15), saved where the person picks, as a download is. */
function saveDiagnostics() {
  if (!svc) return
  session.defaultSession.downloadURL(new URL('api/diagnostics', svc.url).href)
}
handle('open-inbox', () => shell.openPath(svc?.inbox.folder || process.env.SCANLOCAL_INBOX_DIR))
// Settings → Inbox → Browse… (PLAN UX-6): the system's folder picker, starting at the folder set; the path chosen, or null.
// Settings → Updates → "Install an engine update…": the package file picked here, installed here, and the yes to an
// unsigned one asked here in a native dialog. Nothing of it goes over the service's HTTP API, so neither a caller
// holding the token nor a script in the page can install an engine of its choosing (AUDIT-2026-11-30 S2). Answers
// the service's state of engine updates, or null when nothing was picked or installed.
handle('install-engine', async (event) => {
  if (!svc?.engineUpdates) return null
  const win = BrowserWindow.fromWebContents(event.sender)
  const opts = { title: t('Install an engine update'), properties: ['openFile'], filters: [{ name: 'Banana Scan', extensions: ['s2c-engine'] }] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const file = r.canceled ? null : (r.filePaths[0] ?? null)
  if (!file) return null
  const got = await svc.engineUpdates.install(file)
  if (!got.ok && got.code === 'unsigned') {
    const box = {
      type: 'warning',
      title: 'Scan2CAD Local',
      message: t('This engine package is not signed by the app’s maker.'),
      detail: t('The engine runs on this computer with your rights: install it only if you trust where it came from.'),
      buttons: [t('Install it'), t('Cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }
    const { response } = win ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box)
    if (response !== 0) return svc.engineUpdates.view()
    log(`Engine update ${path.basename(file)}: not signed by the maker, installed as the person said yes`)
    await svc.engineUpdates.install(file, { allowUnsigned: true })
  }
  return svc.engineUpdates.view()
})
// The complete source of the engine running (AGPL): its zip shown in its folder.
handle('show-engine-source', () => {
  const zip = svc?.engineUpdates?.source()
  if (zip) shell.showItemInFolder(zip)
  return Boolean(zip)
})

handle('pick-folder', async (event, start) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const opts = { properties: ['openDirectory', 'createDirectory'], ...(typeof start === 'string' && path.isAbsolute(start) ? { defaultPath: start } : {}) }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return r.canceled ? null : (r.filePaths[0] ?? null)
})

// Several parts' STEPs saved into a folder the person picks (ROADMAP C7; server partsout.js), over nothing that is
// there. Answers { folder, saved, without }, null where no folder was picked, or { error }.
handle('save-steps', async (event, ids) => {
  if (!svc || !Array.isArray(ids) || !ids.every(isJobId)) return null
  const win = BrowserWindow.fromWebContents(event.sender)
  const r = await dialog.showOpenDialog(win, { title: t('Save STEPs'), properties: ['openDirectory', 'createDirectory'] })
  const folder = r.canceled ? null : r.filePaths[0]
  if (!folder) return null
  try {
    const { copySteps, partsOf } = await import(pathToFileURL(path.join(serverDir, 'src', 'partsout.js')).href)
    const { saved, without } = copySteps(svc.jobs, partsOf(svc.jobs, ids), folder)
    log(`Saved ${saved.length} STEPs to ${folder}`)
    return { folder, saved, without }
  } catch (err) {
    return { error: err.message }
  }
})

/**
 * Updates in the app (AUDIT F1, L8; desktop/updates.cjs): the signed feed checked at start and once a day while
 * Settings → Updates says so, the newer installer downloaded in the background and checked, and installed when the
 * app quits or restarts with no scan running or queued. Nothing at all is checked until the publisher's public key is
 * built in (update-keys.json).
 */
let updater = null
// "Restart now" asked while scans ran: the app restarts into the update once the queue is idle.
let restartWhenIdle = false
// Set as the app quits for the update: the installer then starts the app again.
let relaunchAfterUpdate = false
/** desktop/update-keys.json as written (a test's own with SCANLOCAL_UPDATE_KEYS_FILE, from the sources only); null when unreadable. */
function updateKeysJson() {
  const file = !packaged && process.env.SCANLOCAL_UPDATE_KEYS_FILE ? process.env.SCANLOCAL_UPDATE_KEYS_FILE : path.join(__dirname, 'update-keys.json')
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
function updateConfig() {
  // From the sources only, SCANLOCAL_UPDATE_KEYS_FILE names other keys (a test feed's); an installed app uses its own.
  const file = !packaged && process.env.SCANLOCAL_UPDATE_KEYS_FILE ? process.env.SCANLOCAL_UPDATE_KEYS_FILE : path.join(__dirname, 'update-keys.json')
  try {
    return updates.readUpdateConfig(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch (err) {
    log(`Updates: could not read ${file}: ${err.message}`)
    return updates.readUpdateConfig(null)
  }
}
/** The About box's line on an engine update in use: which, and where its own source is. */
function engineInUse() {
  const run = svc?.engineUpdates?.view().running
  const zip = svc?.engineUpdates?.source()
  if (run?.which !== 'installed' || !zip) return ''
  return `

${t('The engine in use is an update, Banana Scan {commit}. Its complete source: {file}', { commit: String(run.commit).slice(0, 7), file: zip })}`
}
const updateSettings = () => svc?.settings.get().updates ?? { check: true, feed: '', channel: 'stable' }
const updateFeed = () => updates.feedUrl(updateSettings().feed, updater?.config.feed)
/** What the page shows: the updater's state, whether checking is on, and the queue it waits for. */
function updateView() {
  if (!updater) return null
  const v = updater.view()
  if (!updateSettings().check && ['idle', 'current', 'error'].includes(v.status)) v.status = 'off'
  return { ...v, active: activeCount(), restartWhenIdle, feed: updateFeed(), builtInFeed: updater.config.feed }
}
/** Whether an update is ready to install, on the channel Settings names now (a beta is let go once it names stable). */
function updateReady() {
  updater?.keepChannel(updateSettings().channel)
  return Boolean(updater?.ready)
}
function tellUpdates() {
  const v = updateView()
  if (v && mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('updates-state', v)
}
function startUpdates() {
  const config = updateConfig()
  for (const p of config.problems) log(`Updates: update-keys.json ${p}`)
  // From the sources nothing installs; SCANLOCAL_UPDATE_KIND pretends to be an installed copy, to try the download.
  const kind = packaged ? updates.installKind({ platform: process.platform, packaged, env: process.env }) : process.env.SCANLOCAL_UPDATE_KIND || null
  updater = new updates.Updater({
    current: app.getVersion(),
    config,
    kind,
    dir: path.join(app.getPath('userData'), 'updates'),
    // A plain User-Agent: Electron's own would tell the feed this app's name and version (docs/updates.md).
    fetch: (url, opts) => net.fetch(url, { ...opts, headers: { 'User-Agent': 'Scan2CAD-Local-Updater' } }),
    log,
    onChange: tellUpdates,
  })
  const where = updateSettings().check ? `checked at ${updateFeed() || '(no address set)'}` : 'checking is off'
  log(config.setUp ? `Updates: ${where}; this copy ${kind ? `installs ${kind}` : 'is told only'}` : 'Updates: not set up (no public key built in); nothing is checked')
  // A little after start, so the window and the engine come first; then every hour, checking once a day.
  setTimeout(checkIfDue, 15_000)
  setInterval(checkIfDue, 60 * 60_000)
}
function checkIfDue() {
  const { check, channel } = updateSettings()
  updater.keepChannel(channel)
  const changed = updater.channel !== null && updater.channel !== channel
  if (updates.checkDue({ enabled: updater.config.setUp && check !== false, lastCheck: updater.lastCheck, changed })) updater.check(updateFeed(), channel)
}
/** The queue changed: "Restart now", asked while scans ran, happens once nothing runs or waits. */
let updateToldActive = null
function updateQueueChanged(active) {
  if (!updater) return
  // The page is told when the number waited for changes, not at every step of a run.
  if (active !== updateToldActive) {
    updateToldActive = active
    tellUpdates()
  }
  if (restartWhenIdle && updates.installAction({ ready: updateReady(), active }) === 'install') restartForUpdate()
}
function restartForUpdate() {
  restartWhenIdle = false
  relaunchAfterUpdate = true
  quitConfirmed = true
  log(`Restarting into update ${updater.state.version}`)
  app.quit()
}
/**
 * As the app quits: the ready update installed, if nothing ran or waited in the queue (idle, read before the service
 * closed). The file is checked against the signed SHA-512 once more first; a changed one is deleted, not run.
 */
async function installOnQuit(idle) {
  if (!updateReady()) return
  if (!idle) return log(`Update ${updater.state.version} not installed: scans were in the queue; it waits for the next quit`)
  const f = await updater.readyFile()
  if (!f) return
  const plan = updates.installPlan({ kind: updater.kind, file: f.path, target: process.env.APPIMAGE, relaunch: relaunchAfterUpdate })
  if (!plan) return
  if (!packaged) return log(`Update ${updater.state.version}: run from the sources, so not installed (would have: ${JSON.stringify(plan)})`)
  try {
    if (plan.run) {
      require('node:child_process').spawn(plan.run, plan.args, { detached: true, stdio: 'ignore' }).unref()
      log(`Update ${updater.state.version}: installer started (${f.name} ${plan.args.join(' ')})`)
    } else if (plan.replace) {
      // Beside the AppImage, then renamed over it: the running one keeps its open file, the next start is the new one.
      const next = `${plan.replace}.update`
      fs.copyFileSync(plan.from, next)
      fs.chmodSync(next, 0o755)
      fs.renameSync(next, plan.replace)
      log(`Update ${updater.state.version}: ${plan.replace} replaced`)
      if (plan.relaunch) app.relaunch({ execPath: plan.replace, args: process.argv.slice(1) })
    }
  } catch (err) {
    log(`Update ${updater.state.version} could not be installed: ${err.message}`)
  }
}
/**
 * Help → Check for updates… (PLAN PRO-4; updates.cjs manualCheck): the check made at start, made now, and what it found
 * said in a message box. Chosen again while one is under way, nothing more is done.
 */
let checkingByHand = false
async function checkForUpdates(win) {
  if (!updater || checkingByHand) return
  checkingByHand = true
  try {
    const chosen = await updates.manualCheck({
      updater,
      feed: updateFeed(),
      channel: updateSettings().channel,
      active: activeCount,
      t,
      show: async (m, signal) => {
        const act = m.action === 'restart' ? (activeCount() ? t('Restart when the scans are done') : t('Restart now and update')) : m.action === 'link' ? t('Download it') : null
        const opts = { type: m.type, title: 'Scan2CAD Local', message: m.message, detail: m.detail, buttons: act ? [act, t('Not now')] : [t('OK')], defaultId: 0, cancelId: act ? 1 : 0, noLink: true, ...(signal ? { signal } : {}) }
        const { response } = boxOver(win) ? await dialog.showMessageBox(boxOver(win), opts) : await dialog.showMessageBox(opts)
        return act && response === 0 ? m.action : null
      },
    })
    if (chosen === 'restart') restartToUpdate()
    if (chosen === 'link' && /^https:\/\//.test(updater.state.link ?? '')) shell.openExternal(updater.state.link)
  } catch (err) {
    log(`Check for updates: ${err.message}`)
  } finally {
    checkingByHand = false
  }
}
// The page asks when it opens the Updates tab and after Settings are saved: another channel is checked at once.
handle('updates', () => {
  if (updater?.lastCheck) checkIfDue()
  return updateView()
})
handle('updates-check', () => (updater ? updater.check(updateFeed(), updateSettings().channel).then(updateView) : null))
/** "Restart now": at once with nothing running; else once the queue is idle (never mid-run). */
function restartToUpdate() {
  if (!updateReady()) return updateView()
  if (updates.installAction({ ready: true, active: activeCount() }) === 'install') restartForUpdate()
  else {
    restartWhenIdle = true
    log(`Update ${updater.state.version}: restarts once the ${activeCount()} scan(s) in the queue are done`)
    tellUpdates()
  }
  return updateView()
}
handle('updates-restart', () => restartToUpdate())
handle('updates-cancel-restart', () => {
  restartWhenIdle = false
  tellUpdates()
  return updateView()
})
handle('show-engine', () => engineWin?.show())
// The scan waited for after "Scan with …" has landed (CAPTURE.md Y12): the window brought up over the scanner's
// program. Windows lets a program in the back only flash its button, so the window is put on top for a moment.
handle('come-forward', () => {
  if (!mainWin || setupMode) return false
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.show()
  mainWin.setAlwaysOnTop(true)
  mainWin.focus()
  mainWin.setAlwaysOnTop(false)
  mainWin.flashFrame(!mainWin.isFocused())
  return true
})
handle('hide-engine', () => engineWin?.hide())

// No window of the app asks for a camera, a microphone, the location or the
// like: every such request is refused (AUDIT S5), all but the few a page uses
// in passing — a copy to the clipboard, full screen, the 3D view's pointer lock.
const PERMITTED = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock'])
app.whenReady().then(() => {
  session.defaultSession.setSpellCheckerEnabled(spellcheck)
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => {
    if (!PERMITTED.has(permission)) log(`Refused a page the permission "${permission}"`)
    done(PERMITTED.has(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => PERMITTED.has(permission))
})
// Nor does any embed another page as a <webview>.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
  // Cut, copy and paste at a right click on text: Electron brings no menu of its own (STUDIO.md W71).
  contents.on('context-menu', (_e, params) => {
    const items = textMenu(params, t)
    const window = BrowserWindow.fromWebContents(contents)
    if (items.length && window) Menu.buildFromTemplate(items).popup({ window, x: Math.round(params.x), y: Math.round(params.y) })
  })
})

/**
 * Scans handed to the app (double-clicked, "Open with", on its command
 * line): each a job, started; the window shows the last of them. cwd: the
 * folder they were named in, when that is another copy's.
 */
function openScanArgs(argv, cwd) {
  if (!svc || !openFiles) return []
  const scans = openFiles.scansIn(argv.slice(1), cwd)
  if (!scans.length) return []
  const ids = openFiles.openScans(svc.jobs, scans, { log })
  if (mainWin) mainWin.webContents.executeJavaScript(`location.hash = 'job=${ids[ids.length - 1]}'`).catch(() => {})
  return ids
}

app.on('second-instance', (_event, argv, workingDirectory) => {
  const opened = openScanArgs(argv, workingDirectory)
  // A second start without the command line's or the login item's switch: the person wants the window (hidden in the tray, or none yet).
  if (!argv.includes('--hidden') && !argv.includes(TRAY_START_ARG)) showMainWindow(opened.length && !mainWin ? `#job=${opened[opened.length - 1]}` : '')
  else if (mainWin?.isVisible()) mainWin.focus()
})

app.whenReady().then(async () => {
  // This computer's language, for "auto" (server/src/locale.js).
  process.env.SCANLOCAL_LOCALE = process.env.SCANLOCAL_LOCALE || app.getLocale()
  buildMenu()
  try {
    const { startService, newApiToken } = await import(pathToFileURL(path.join(serverDir, 'src', 'service.js')).href)
    openFiles = await import(pathToFileURL(path.join(serverDir, 'src', 'openfiles.js')).href)
    // The engine window needs the settings object, which the service creates: hand it a
    // host whose settings are filled in once the service is up.
    const holder = { get: () => ({ engine: { showWindow: false, consent: false } }) }
    engineWin = new EngineWindow({ settings: holder, log, icon })
    // A token for this launch: the windows carry it as a cookie, so nothing else on this computer can use the service.
    const apiToken = launchToken({ devTools, env: process.env, make: newApiToken })
    const vault = systemVault()
    svc = await startService({
      pageHost: engineWin,
      // The cleanups' searches on the graphics card (GPU.md GP15), in a window never shown.
      cardPage: new CardWindow(),
      // Reference photos made smaller for the AI model (ROADMAP.md A10, server photopage.js), in another.
      photoPage: new CardWindow({ title: 'Scan2CAD Local — photos', partition: 'scan2cad-photos' }),
      log,
      openInbox: !setupMode,
      apiToken,
      vault,
      slicers,
      // The keys that sign engine packages are the update keys (server/src/enginepack.js).
      engineKeys: updateKeysJson()?.keys ?? {},
      onQuit: () => {
        quitConfirmed = true
        app.quit()
      },
    })
    engineWin.settings = svc.settings
    // The menu and notifications in the app's language.
    const { translatorFor, languageOf, sizesOf } = await import(pathToFileURL(path.join(serverDir, 'src', 'locale.js')).href)
    const { sizesIn } = await import(pathToFileURL(path.join(serverDir, 'public', 'lengths.js')).href)
    inUnit = (text, keep) => sizesIn(sizesOf(svc.settings.get())).say(text, { keep })
    tr = translatorFor(languageOf(svc.settings.get()))
    buildMenu()
    await session.defaultSession.cookies.set({
      url: svc.url,
      name: `s2c_token_${new URL(svc.url).port}`,
      value: apiToken,
      httpOnly: true,
      sameSite: 'strict',
    })
    log(`Service at ${svc.url}${setupMode ? ' (setup)' : ''}; keys kept ${vault ? `by ${vault.kind}` : 'in plain text (no secure store)'}`)
    if (setupMode) {
      // From the installer: the setup alone, once.
      if (setUp(svc.settings)) {
        log('Setup: already done; nothing to ask')
        return app.quit()
      }
      createSetupWindow(new URL('setup.html?installer', svc.url).href, { onClosed: () => app.quit() })
      return
    }
    // Where the command line finds this launch: readable by this user only, gone when the app closes.
    fs.writeFileSync(controlFile, JSON.stringify({ url: svc.url, token: apiToken, pid: process.pid, hidden: hiddenMode }), { mode: 0o600 })
    const opened = openScanArgs(process.argv)
    createTray()
    // Started at login (--tray): the icon alone, unless this desktop has no tray to bring the window back from.
    if (trayStart) log(`Started at login${tray ? ', in the tray' : ''}`)
    if (!hiddenMode && !(trayStart && tray)) createMainWindow(opened.length ? `${svc.url}#job=${opened[opened.length - 1]}` : svc.url)
    notifyJobs(svc.jobs)
    runOnFinish(svc.jobs)
    startUpdates()
    let queueWas = svc.jobs.queueState()
    svc.jobs.on((msg) => {
      if (msg.type === 'job' || msg.type === 'removed') onQueue()
      if (msg.type !== 'queue') return
      // The queue set for a time started by itself: said, as the person set it and went away.
      if (queueStartedAtTime(queueWas, msg.queue) && Notification.isSupported()) {
        const n = queueReady(msg.queue) + (msg.queue.running ? 1 : 0)
        const note = new Notification({ title: t('The queue has started'), body: tn(n, 'It started at the time you set: {n} scan to build.', 'It started at the time you set: {n} scans to build.'), icon })
        note.on('click', () => showMainWindow())
        note.show()
        log(`The queue started at its set time: ${n} scan(s)`)
      }
      queueWas = msg.queue
      updateTray()
    })
    onQueue()
    if (mainWin && !setUp(svc.settings)) {
      // Not set up yet (Linux, a silent install): the setup over the app, which reloads after it.
      mainWin.once('ready-to-show', () => createSetupWindow(new URL('setup.html', svc.url).href, { parent: mainWin, onClosed: reloadMainPage }))
    }
    // Start the engine at once when the person already consented, so the first drop is quick.
    if (svc.settings.get().engine.consent) svc.engine.ensurePage().catch((e) => log(`Engine start: ${e.message}`))
  } catch (err) {
    log(`Startup failed: ${err.stack || err}`)
    dialog.showErrorBox(t('Scan2CAD Local could not start'), `${err.message}\n\n${t('Log: {file}', { file: logFile() })}`)
    app.quit()
  }
})

let closing = false
app.on('before-quit', (e) => {
  // Quit from the menu while scans run: asked as closing the window is (AUDIT A15); the app stays as it was if not.
  // With no window open, the tray's Quit asks in a box of its own (AUDIT F11).
  if (!closing && svc && closeAction({ active: activeCount(), confirmed: quitConfirmed, hasWindow: Boolean(mainWin || tray) }) === 'ask') {
    e.preventDefault()
    askToQuit()
    return
  }
  // app.exit below closes the windows without a word.
  for (const k of placeKeepers) k.flush()
  try {
    if (JSON.parse(fs.readFileSync(controlFile, 'utf8')).pid === process.pid) fs.rmSync(controlFile, { force: true })
  } catch {
    /* none written */
  }
  if (!svc) return
  e.preventDefault()
  // Asked again while the first quit is under way (its windows closing ask too): that one goes on, not cut short.
  if (closing) return
  closing = true
  // Read before the service closes: an update installs only if nothing ran or waited (AUDIT F1).
  const idle = activeCount() === 0
  const from = Date.now()
  let closed = null
  Promise.race([svc.close(), new Promise((r) => setTimeout(r, 4000))])
    .then(() => {
      closed = Date.now() - from
      return installOnQuit(idle)
    })
    .catch((err) => log(`Quitting: ${err.message}`))
    .finally(() => {
      engineWin?.stop()
      // Gone from the tray at once, not left there until the pointer passes over it.
      tray?.destroy()
      // Which part a slow quit was slow in: what comes after this line is Electron's own closing.
      log(`Quitting: the service closed in ${closed ?? '?'} ms, the app's own part over after ${Date.now() - from} ms`)
      app.exit(0)
    })
})
app.on('window-all-closed', () => {
  if (!background) app.quit()
})
