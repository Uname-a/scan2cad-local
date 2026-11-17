// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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

const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, safeStorage, session, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const { EngineWindow } = require('./engine-window.cjs')
const { sameOrigin } = require('./origin.cjs')

// A second, separate copy (a test beside an installed app): its own profile, so
// its own single-instance lock and settings. Ports: SCANLOCAL_PORT, _ENGINE_PORT, _CDP_PORT.
if (process.env.SCANLOCAL_USER_DATA) app.setPath('userData', process.env.SCANLOCAL_USER_DATA)

const packaged = app.isPackaged
const resources = packaged ? process.resourcesPath : path.resolve(__dirname, '..')
const serverDir = path.join(resources, 'server')
const engineDir = path.join(resources, 'engine')
const docs = path.join(app.getPath('documents'), 'Scan2CAD')
const icon = path.join(__dirname, 'build', 'icon.png')
const setupMode = process.argv.includes('--setup')
// --hidden (started by the scan2cad command line): no window until one is asked for.
let hiddenMode = process.argv.includes('--hidden')
// The control file: where the command line finds this app (its address and this launch's token).
const controlFile = path.join(app.getPath('userData'), 'control.json')
// Windows shows an app's notifications under its app id, the installer's (electron-builder appId).
if (process.platform === 'win32') app.setAppUserModelId('local.scan2cad.app')

process.env.SCANLOCAL_ENGINE_DIR = engineDir
process.env.SCANLOCAL_ROOT = resources
process.env.SCANLOCAL_DATA_DIR = docs
process.env.SCANLOCAL_JOBS_DIR = process.env.SCANLOCAL_JOBS_DIR || path.join(docs, 'jobs')
process.env.SCANLOCAL_INBOX_DIR = process.env.SCANLOCAL_INBOX_DIR || path.join(docs, 'Inbox')
process.env.SCANLOCAL_CONFIG_DIR = process.env.SCANLOCAL_CONFIG_DIR || path.join(app.getPath('userData'), 'config')
// The bundled model runner (llama.cpp's llama-server) ships in resources/llama.
if (packaged) process.env.SCANLOCAL_LLAMA_DIR = process.env.SCANLOCAL_LLAMA_DIR || path.join(resources, 'llama')
// Models are gigabytes: on this machine, never in a roaming or synced profile.
process.env.SCANLOCAL_MODELS_DIR =
  process.env.SCANLOCAL_MODELS_DIR ||
  (process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Scan2CAD Local', 'models')
    : process.platform === 'linux'
      ? path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'Scan2CAD Local', 'models')
      : path.join(app.getPath('userData'), 'models'))

// WebGL for the engine page on machines whose GPU Chromium refuses.
app.commandLine.appendSwitch('enable-unsafe-swiftshader')
app.commandLine.appendSwitch('ignore-gpu-blocklist')

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

let svc = null
let mainWin = null
let engineWin = null
// server/src/openfiles.js, loaded with the service.
let openFiles = null
const logFile = () => path.join(process.env.SCANLOCAL_CONFIG_DIR, 'scan2cad.log')
function log(m) {
  const line = `[${new Date().toISOString()}] ${m}\n`
  try {
    fs.mkdirSync(path.dirname(logFile()), { recursive: true })
    fs.appendFileSync(logFile(), line)
  } catch {
    /* no log is no reason to stop */
  }
  if (!packaged) process.stdout.write(line)
}

/** Links in a window of ours: the service's pages stay in the app, the web opens in the browser. */
function guardLinks(win, origin) {
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (sameOrigin(u, origin)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon } }
    if (/^https?:/.test(u)) shell.openExternal(u)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, u) => {
    if (!sameOrigin(u, origin)) {
      e.preventDefault()
      if (/^https?:/.test(u)) shell.openExternal(u)
    }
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
    icon,
    parent: parent ?? undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  win.once('ready-to-show', () => win.show())
  guardLinks(win, new URL(url).origin)
  win.on('closed', onClosed)
  win.loadURL(url)
  return win
}

/** Whether the AI model was set up already: the setup finished or skipped, or a model chosen. */
function setUp(settings) {
  const s = settings.get()
  return Boolean(s.setup?.done || s.llm?.model || s.pipeline?.useLlm === false)
}

function createMainWindow(url) {
  mainWin = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 760,
    minHeight: 560,
    title: 'Scan2CAD Local',
    icon,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  mainWin.once('ready-to-show', () => mainWin.show())
  mainWin.on('focus', () => mainWin.flashFrame(false))
  // Pictures and reports from the service open in a window of their own; the web opens outside.
  guardLinks(mainWin, new URL(url).origin)
  mainWin.on('closed', () => {
    mainWin = null
    app.quit()
  })
  mainWin.loadURL(url)
}

/** What a job's new status is worth telling, as a notification's words; null for the rest. */
// The app's language for the menu and the notifications (server/src/locale.js):
// English until the service is up, then the one chosen in Settings, else this
// computer's. A language changed in Settings shows here from the next start.
let tr = null
const t = (text, vars) => (tr ? tr.t(text, vars) : text.replace(/\{(\w+)\}/g, (m, k) => (vars?.[k] === undefined ? m : String(vars[k]))))

const fig = (j) => ({ name: j.name, pct: j.result?.withinT ?? '?', T: j.result?.T ?? '?' })
const NOTICE = {
  done: (j) => t('{name}: met — {pct} % within ±{T} mm. The STEP is ready.', fig(j)),
  target_reached: (j) => t('{name}: target reached — {pct} % within ±{T} mm. The STEP is ready.', fig(j)),
  not_done: (j) => t('{name}: not done — {pct} % within ±{T} mm. The STEP is ready; the report lists what is open.', fig(j)),
  changed: (j) => t('{name}: changed as asked — {pct} % of the scan within ±{T} mm. The STEP is ready.', fig(j)),
  failed: (j) => (j.error ? t('{name} failed: {error}', { name: j.name, error: j.error }) : t('{name} failed: see its log', { name: j.name })),
  waiting: (j) => t('{name} is waiting: check its axes in the 3D view, then model.', { name: j.name }),
}

/**
 * Tell the person when a job finishes or stops to wait for them, while the
 * window is not in front: a system notification (a click brings the window
 * up) and the taskbar button flashing. Each status is told once per job.
 */
function notifyJobs(jobs) {
  const told = new Map()
  jobs.on((msg) => {
    if (msg.type !== 'job') return
    const j = msg.job
    const say = NOTICE[j.status]
    const key = `${j.status}/${j.finished ?? ''}`
    if (!say) {
      told.delete(j.id)
      return
    }
    if (told.get(j.id) === key) return
    told.set(j.id, key)
    if (!mainWin || mainWin.isFocused()) return
    mainWin.flashFrame(true)
    if (Notification.isSupported()) {
      const n = new Notification({ title: j.status === 'waiting' ? t('A scan is waiting for you') : j.status === 'changed' ? t('A change is made') : t('A scan is finished'), body: say(j), icon })
      n.on('click', () => {
        if (mainWin.isMinimized()) mainWin.restore()
        mainWin.show()
        mainWin.focus()
      })
      n.show()
      log(`Notified: ${say(j)}`)
    }
  })
}

function buildMenu() {
  const jobsDir = process.env.SCANLOCAL_JOBS_DIR
  const template = [
    {
      label: t('File'),
      submenu: [
        { label: t('Open inbox folder'), click: () => shell.openPath(svc?.inbox.folder || process.env.SCANLOCAL_INBOX_DIR) },
        { label: t('Open jobs folder'), click: () => shell.openPath(jobsDir) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: t('View'),
      submenu: [
        { label: t('Show engine window'), click: () => engineWin?.show() },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
      ],
    },
    {
      label: t('Help'),
      submenu: [
        { label: t('Open log file'), click: () => shell.openPath(logFile()) },
        { label: t('Open settings folder'), click: () => shell.openPath(process.env.SCANLOCAL_CONFIG_DIR) },
        { label: t('Third-party notices'), click: () => shell.openPath(path.join(resources, 'NOTICE.md')) },
        { type: 'separator' },
        {
          label: t('About Scan2CAD Local'),
          click: () =>
            dialog.showMessageBox(mainWin, {
              type: 'info',
              title: 'Scan2CAD Local',
              message: `Scan2CAD Local ${app.getVersion()}`,
              detail: `${t('Scan to STEP on this computer. Proprietary software, © 2026 Uname-a. All rights reserved (LICENSE).')}\n\n${t(
                'It runs Banana Scan, a fork of ScanRuler by Stefan Hermann (CNC Kitchen), as a separate program. Banana Scan is free software under the GNU AGPL v3: its complete source comes with this app (resources/engine-source.zip) and is at github.com/Uname-a/banana-scan. Help → Third-party notices lists every component and its licence.',
              )}`,
            }),
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/**
 * What the page may ask of the app, answered only for the service's own page
 * (AUDIT S5): a frame of any other origin — an engine page, a link that got
 * through — is refused, and nothing it asked is done.
 */
const fromApp = (event) => {
  try {
    return Boolean(svc) && new URL(event.senderFrame?.url ?? '').origin === new URL(svc.url).origin
  } catch {
    return false
  }
}
const handle = (channel, run) =>
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromApp(event)) {
      log(`Refused ${channel} from ${event.senderFrame?.url ?? 'an unknown frame'}`)
      return undefined
    }
    return run(event, ...args)
  })

handle('open-job-folder', (_e, id) => {
  if (!/^[\w-]+$/.test(id)) return
  return shell.openPath(path.join(process.env.SCANLOCAL_JOBS_DIR, id, 'out'))
})
// The slicers on this computer (slicers.cjs), looked for once a launch; a part's 3MF or STL opened in one.
let slicerList = null
const slicers = () => (slicerList ??= require('./slicers.cjs').findSlicers())
handle('slicers', () => slicers().map(({ id, name }) => ({ id, name })))
handle('open-in-slicer', (_e, id, file, slicerId) => {
  if (!/^[\w-]+$/.test(id) || !/^[^\\/:*?"<>|]+\.(3mf|stl)$/i.test(file)) return false
  const s = slicers().find((x) => x.id === slicerId)
  const f = path.join(process.env.SCANLOCAL_JOBS_DIR, id, 'out', file)
  if (!s || !fs.existsSync(f)) return false
  require('node:child_process').spawn(s.exe, [f], { detached: true, stdio: 'ignore' }).unref()
  log(`Opened ${file} in ${s.name}`)
  return true
})
handle('open-inbox', () => shell.openPath(svc?.inbox.folder || process.env.SCANLOCAL_INBOX_DIR))
handle('show-engine', () => engineWin?.show())

// No window of the app asks for a camera, a microphone, the location or the
// like: every such request is refused (AUDIT S5), all but the few a page uses
// in passing — a copy to the clipboard, full screen, the 3D view's pointer lock.
const PERMITTED = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock'])
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => {
    if (!PERMITTED.has(permission)) log(`Refused a page the permission "${permission}"`)
    done(PERMITTED.has(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => PERMITTED.has(permission))
})
// Nor does any embed another page as a <webview>.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

/**
 * Scans handed to the app (double-clicked, "Open with", on its command
 * line): each a job, started; the window shows the last of them.
 */
function openScanArgs(argv) {
  if (!svc || !openFiles) return []
  const scans = openFiles.scansIn(argv.slice(1))
  if (!scans.length) return []
  const ids = openFiles.openScans(svc.jobs, scans, { log })
  if (mainWin) mainWin.webContents.executeJavaScript(`location.hash = 'job=${ids[ids.length - 1]}'`).catch(() => {})
  return ids
}

app.on('second-instance', (_event, argv) => {
  const opened = openScanArgs(argv)
  // A second start without the command line's switch: the person wants the window.
  if (!argv.includes('--hidden') && !mainWin && svc && !setupMode) {
    hiddenMode = false
    createMainWindow(opened.length ? `${svc.url}#job=${opened[opened.length - 1]}` : svc.url)
  }
  if (mainWin) {
    if (mainWin.isMinimized()) mainWin.restore()
    mainWin.focus()
  }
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
    const apiToken = process.env.SCANLOCAL_API_TOKEN || newApiToken()
    const vault = systemVault()
    svc = await startService({ pageHost: engineWin, log, openInbox: !setupMode, apiToken, vault, onQuit: () => app.quit() })
    engineWin.settings = svc.settings
    // The menu and notifications in the app's language.
    const { translatorFor, languageOf } = await import(pathToFileURL(path.join(serverDir, 'src', 'locale.js')).href)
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
    if (!hiddenMode) createMainWindow(opened.length ? `${svc.url}#job=${opened[opened.length - 1]}` : svc.url)
    notifyJobs(svc.jobs)
    if (mainWin && !setUp(svc.settings)) {
      // Not set up yet (Linux, a silent install): the setup over the app, which reloads after it.
      mainWin.once('ready-to-show', () => createSetupWindow(new URL('setup.html', svc.url).href, { parent: mainWin, onClosed: () => mainWin?.webContents.reload() }))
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
  try {
    if (JSON.parse(fs.readFileSync(controlFile, 'utf8')).pid === process.pid) fs.rmSync(controlFile, { force: true })
  } catch {
    /* none written */
  }
  if (closing || !svc) return
  e.preventDefault()
  closing = true
  Promise.race([svc.close(), new Promise((r) => setTimeout(r, 4000))]).finally(() => {
    engineWin?.stop()
    app.exit(0)
  })
})
app.on('window-all-closed', () => app.quit())
