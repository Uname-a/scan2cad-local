// SPDX-License-Identifier: AGPL-3.0-only
// The local service: the UI's static files and a small JSON API, on
// 127.0.0.1 only. The desktop app runs it in its main process; `npm start`
// runs it on its own (a headless Linux box, say, with Chrome for the page).
// Requests must carry a loopback Host (no DNS rebinding) and, when they
// change anything, a loopback Origin. With a token (the desktop app and
// `npm start` make one each launch) every /api request must carry it too —
// as the cookie the page gets, or the x-scan2cad-token header — so another
// program or another user on this computer cannot drive the service.

import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// The app's version, from server/package.json: what /api/state reports.
const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  } catch {
    return null
  }
})()
/** The public keys that sign engine packages when the desktop app gives none: its update-keys.json, in a checkout. */
function bundledUpdateKeys() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'update-keys.json'), 'utf8')).keys ?? {}
  } catch {
    return {}
  }
}
import os from 'node:os'
import { pipeline as streamPipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { HOST, PORT, JOBS_DIR, PUBLIC_DIR, DATA_DIR, ENGINE_DIR, ENGINES_DIR, INBOX_DIR, CONFIG_DIR, ROOT } from './config.js'
import { Settings, LOGO_MAX_BYTES, reportBrand } from './settings.js'
import { readTranscript } from './transcript.js'
import { Engine } from './engine.js'
import { EngineUpdates } from './engineupdate.js'
import { JobStore } from './jobs.js'
import { ADDED, addable } from './addscan.js'
import { checkRoom } from './disk.js'
import { LiveTry } from './live.js'
import { Studio, STUDIO_CONFLICTS, STUDIO_INPUT } from './studio.js'
import { settledIn } from './steplimit.js'
import { noteChosen } from './chosen.js'
import { readGroups, writeGroups } from './studiogroups.js'
import { readVariants, stemFor, variantFile, variantFiles, writeVariants } from './variants.js'
import { refusalsCsv, refusalsReport } from './studiorefusals.js'
import { MOST_BYTES as MOST_REGION_BYTES } from './studioregions.js'
import { StudioAsk } from './studioask.js'
import { REFERENCE_EXT } from './studioref.js'
import { keepViews, readViews } from './studioviews.js'
import { Inbox, scansWaiting } from './inbox.js'
import { WatchedFolder, overlaps as watchedOverlaps } from './watched.js'
import { PlanRuns, planJob } from './planruns.js'
import { Plans } from './plans.js'
import { planRoutes } from './planroutes.js'
import { photoRoutes } from './photoroutes.js'
import { PhotoPage, usePhotoPage } from './photopage.js'
import { makeScannerBridge } from './capture/bridge.js'
import { changedSince, fingerprint, readRecord } from './record.js'
import { PROVIDERS } from './providers.js'
import { listModels, runsHere, testLlm } from './llm.js'
import { sectionSvg, sectionDxf } from './sections.js'
import { languageOf, sizesOf } from './locale.js'
import { renderReport } from './report.js'
import { ACCEPTED_EXT, MARKER_EXT, ext } from './meshprep.js'
import { readPointCloud } from './pointcloud.js'
import { packReadings, readDeviationPly } from './deviation.js'
import { withFrom } from './makers.js'
import { planEdits } from './model.js'
import { dropOldUnsent, keepUnsent, unsentOf } from './unsent.js'
import { sendCopy } from './sendcopy.js'
import { ENGINE_EDIT_FILE, improveInstruction, projectFiles, safeName } from './pipeline.js'
import { detectHardware } from './hardware.js'
import { RUNTIMES, PROVIDER_RUNTIME, IDLE_UNLOAD_MIN, localOverview, prepareLocalModel, runnerCheck } from './localModels.js'
import { checkZipSize, streamZip, zipFiles } from './zip.js'
import { exportSettings, importSettings, MAX_BYTES as SETTINGS_FILE_MAX } from './settingsio.js'
import { OWN_FIELDS } from './partfields.js'
import { aboutThis } from './aboutthis.js'
import { partsCsv, partsOf, stepsOf } from './partsout.js'
import { cleanupsCsv } from './cloud/cleancsv.js'
import { PARTS_LABELS, askable, keptParts } from './partsplit.js'
import { assemblyOf } from './stepassembly.js'
import { versionFacts, versionFile, versionSide } from './versions.js'
import { costSource, estimatePart, monthSpend, photosCost, priceOf } from './cost.js'
import { MAX_PHOTOS, photosFor } from './photos.js'
import { aboutHowLong, routeFor, runsOf, scanSize, sizeIn } from './howlong.js'
import { jobDetails } from './presets.js'
import { compareRuns, runFacts } from './compare.js'
import { storageReport } from './storage.js'
import { deleteForGood, trashEntries } from './forgood.js'
import { EngineCopies } from './enginecopies.js'
import { part3mfEntries, partStl } from './calpart.js'
import { checkReadings, newCalibrationId } from './calibration.js'
import { calibrateApart } from './cloudwork.js'
import { itemsOnApart, lookApart, lookMarkViewApart, markViewApart, partsApart, splitApart, stepFacesApart } from './scanwork.js'
import { LOOK_SHAPE, keptLook, lookScans, lookTools, lookUnits, lookView } from './look.js'
import { toRunMatrix } from './scanframe.js'
import { scanIsMesh } from './scanmesh.js'
import { partFaces } from './stepfaces.js'
import { Measuring } from './measurerun.js'
import { measureRoutes } from './measureroutes.js'
import { stepRoutes } from './steproutes.js'
import { MM_PER, UNITS, chooseUnits } from './units.js'
import { SAMPLE, writeSample } from './sample.js'
import { agentFarewell, agentSession, agentSessions, mcpSetup } from './external.js'
import { makeBundle } from './mcpb.js'
import { OwnAgents, clientOf, requestFor } from './ownagents.js'
import { agentRoutes } from './agentroutes.js'
import { addinZip, fusionPart, fusionParts } from './fusionaddin.js'
import { whatsNew } from './whatsnew.js'
import { MOST_PARTS, Slicing, sliceId } from './slicing.js'
import { KINDS as PRINTER_KINDS, printDir, printName, sendToPrinter, testPrinter } from './printers.js'
import { CleanJobs, packPoints } from './cloud/cleanjobs.js'
import { CardHost, useCardHost } from './cloud/cardhost.js'
import { BrowserHost, graphicsChoice } from './browser.js'
import { presetNamed as cleanPresetNamed } from './cloud/cleanpresets.js'

const RUNTIME_PROVIDER = Object.fromEntries(Object.entries(PROVIDER_RUNTIME).map(([p, r]) => [r, p]))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.step': 'application/step',
  '.stl': 'model/stl',
  '.3mf': 'model/3mf',
  '.ico': 'image/x-icon',
}
const MAX_UPLOAD = 4 * 1024 ** 3

/** A part of the address, %-decoded; a bad escape is the request's fault (400), not the service's (AUDIT A17). */
function decodePart(s) {
  try {
    return decodeURIComponent(s)
  } catch {
    throw Object.assign(new Error('The address has a bad %-escape.'), { status: 400 })
  }
}

/**
 * An upload to target: written under a temporary name in the job's folder and renamed into input/ only once
 * it is whole, so a broken or refused upload leaves nothing in input/ (AUDIT A17). Its bytes are counted as they
 * arrive: an upload sent in chunks has no Content-Length, and one past limit is refused with 413 there.
 */
async function receiveUpload(req, res, target, tmp, limit) {
  let size = 0
  let tooLarge = false
  const counter = new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length
      if (size > limit) {
        tooLarge = true
        return done(Object.assign(new Error('File too large'), { status: 413 }))
      }
      done(null, chunk)
    },
  })
  try {
    // The request is not handed to the pipeline: on an error the pipeline would destroy it, and the 413 with it.
    req.pipe(counter)
    // The sender gone before the end: no 'end' comes, so the write is stopped here.
    req.once('close', () => req.complete || counter.destroy(Object.assign(new Error('The upload broke off.'), { status: 400 })))
    req.once('error', (err) => counter.destroy(err))
    await streamPipeline(counter, fs.createWriteStream(tmp))
    if (req.aborted || !req.complete) throw Object.assign(new Error('The upload broke off.'), { status: 400 })
    fs.renameSync(tmp, target)
    return size
  } catch (err) {
    req.unpipe(counter)
    fs.rmSync(tmp, { force: true })
    if (tooLarge && !res.headersSent) {
      // Said while what the sender still has on the way is read and dropped: closing under a sender still writing would
      // reset the connection before it reads the 413. Dropped for two seconds at most, then the connection is closed.
      send(res, 413, { error: 'File too large' })
      req.resume()
      setTimeout(() => req.destroy(), 2000).unref()
      return null
    }
    throw err
  }
}

export function defaultInbox() {
  return INBOX_DIR
}

/**
 * The app's pages may load only what the service itself serves: a second line of defence behind the pages' own
 * escaping. Inline scripts (the import map) are let through by their hash alone (pageCsp); styles may be inline.
 */
const CSP_BASE = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
const cspCache = new Map() // file -> { mtimeMs, csp }

/** The policy for one of the app's HTML pages: the base, with each inline <script> allowed by its SHA-256. */
export function pageCsp(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`)
  return `${CSP_BASE}; script-src 'self'${hashes.length ? ` ${hashes.join(' ')}` : ''}`
}

function cspFor(file) {
  const mtimeMs = fs.statSync(file).mtimeMs
  const hit = cspCache.get(file)
  if (hit?.mtimeMs === mtimeMs) return hit.csp
  const csp = pageCsp(fs.readFileSync(file, 'utf8'))
  cspCache.set(file, { mtimeMs, csp })
  return csp
}

/**
 * A job's files are served on the app's own origin: an HTML report or an SVG from there could otherwise run script
 * with the app's rights. Each is sandboxed (an origin of its own, no script) — but for pictures and PDFs, which the
 * browser shows itself (its PDF viewer does not work sandboxed) and which run nothing.
 */
const SHOWN_AS_IS = new Set(['.png', '.jpg', '.jpeg', '.pdf'])
export function outFileHeaders(file) {
  if (SHOWN_AS_IS.has(path.extname(file).toLowerCase())) return { 'X-Content-Type-Options': 'nosniff' }
  return { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'" }
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string'
  res.writeHead(status, { 'Content-Type': isBuf ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers })
  res.end(isBuf ? body : JSON.stringify(body))
}

/**
 * A download's Content-Disposition: the name as it is (RFC 6266 filename*, UTF-8), and a plain-letters copy for
 * anything that reads only the old form. A name with a letter outside Latin-1 in the old form alone is refused by
 * Node outright (PLAN BUG-1).
 */
export function attachment(name) {
  const text = String(name ?? 'download').toWellFormed()
  const plain = text.replace(/[^\x20-\x7e]|["\\]/g, '_')
  const encoded = encodeURIComponent(text).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`
}

/** A file made here, to save. */
function sendFile(res, name, type, body) {
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Content-Disposition': attachment(name), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(body)
}

/**
 * Files on disk as one zip, sent as it is made, off the service's own thread (zip.js streamZip): entries:
 * [{ name, file }]. One that could not be a zip is refused before a byte is sent; a file that fails midway breaks the
 * download off, so half a zip is never taken for a whole one.
 */
async function sendZip(res, name, entries, headers = {}) {
  let listed
  try {
    listed = entries.map((e) => {
      const st = fs.statSync(e.file)
      return { ...e, size: st.size, mtime: st.mtime }
    })
    checkZipSize(listed)
  } catch (err) {
    return send(res, 500, { error: err.message })
  }
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': attachment(name), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers })
  try {
    await streamZip(listed, res)
    res.end()
  } catch {
    res.destroy()
  }
}

/**
 * A request's JSON body. One that is not sent as application/json is refused (415): a page elsewhere can post
 * text/plain to the service without asking first, but not JSON (PLAN SEC-1). An empty body is {}.
 */
async function readJson(req, limit = 1e6) {
  const body = await readBytes(req, limit)
  if (!body.length) return {}
  if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) throw Object.assign(new Error('Send the body as application/json.'), { status: 415 })
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    throw Object.assign(new Error('The body is not valid JSON.'), { status: 400 })
  }
}

/** A selection's body at most: hundreds of lassos one on another, each with its corners (STUDIO.md W80). */
const SELECTION_BYTES = 16e6

/**
 * A body's bytes as they came, limit bytes at most (413 past it). Past the limit it is refused at once, and
 * what the sender still has on the way is read and dropped for two seconds at most before the connection is
 * closed: closing under a sender still writing resets the connection before it reads the 413, as the upload
 * route says too (an intermittent "fetch failed" in the logo test on Linux).
 */
export function readBytes(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    let over = false
    const chunks = []
    req.on('data', (c) => {
      if (over) return
      size += c.length
      if (size <= limit) return chunks.push(c)
      over = true
      chunks.length = 0
      setTimeout(() => req.destroy(), 2000).unref()
      reject(Object.assign(new Error('Body too large'), { status: 413 }))
    })
    req.on('end', () => over || resolve(Buffer.concat(chunks)))
    req.on('error', (err) => over || reject(err))
  })
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i

/**
 * Why a request from another page is refused, or null (PLAN SEC-1). Another port on this computer is another
 * origin, but the same site: the browser sends it the token cookie (SameSite has no port). So a request that
 * changes anything must come from the service's own origin, port and all, when it says where it comes from
 * (Origin); and an /api request the browser marks as from another origin (Sec-Fetch-Site) is refused whatever
 * its method. A request with neither header (the command line, a test, curl) carries the token itself.
 * The path is the one the router takes (AUDIT-2026-11-30 S4): "/api\state" is routed as /api/state, though its raw
 * target does not start "/api/".
 */
export function crossOriginRefusal(req) {
  if (!plainTarget(req.url)) return 'Bad address.'
  const own = `http://${String(req.headers.host ?? '').toLowerCase()}`
  const origin = req.headers.origin
  if (req.method !== 'GET' && req.method !== 'HEAD' && origin && origin.toLowerCase() !== own) return 'Cross-origin request refused.'
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none' && new URL(req.url, 'http://h').pathname.startsWith('/api/')) return 'Cross-origin request refused.'
  return null
}

/**
 * Whether a request's target is a plain path: a slash, then neither another nor a backslash (AUDIT-2026-11-30 S4).
 * The address parser reads "//x/api/state" and "/\x/api/state" as a host and a path, and an absolute target
 * ("http://h/api/state") as its own address: each would be routed as /api/state. The browser sends none of them.
 */
export function plainTarget(target) {
  return /^\/(?![/\\])/.test(String(target ?? ''))
}

/** The file in a part's job folder that says which results folder its files are copied to (resultsFolder). */
const RESULTS_RECORD = 'results-folder.txt'

/**
 * The folder in `to` a part the inbox made is copied to: <to>/<name>, or "<name> (2)" and on when that one is there
 * already (AUDIT-2026-11-30 J5: two scans of one name shared a folder, and the later part's STEP replaced the
 * earlier's). The folder chosen is written to `record` and taken again for the part's later copies, after a change.
 */
export function resultsFolder(to, name, record) {
  const root = path.resolve(to)
  try {
    const kept = fs.readFileSync(record, 'utf8').trim()
    // In the results folder set now (path.relative: without regard to case on Windows); one set since starts anew.
    if (kept && path.isAbsolute(kept) && path.relative(root, path.dirname(kept)) === '') return kept
  } catch {
    /* none chosen yet */
  }
  let dest = path.join(root, name)
  for (let i = 2; fs.existsSync(dest); i++) dest = path.join(root, `${name} (${i})`)
  fs.writeFileSync(record, dest)
  return dest
}

/** A token for one launch of the service. */
export function newApiToken() {
  return crypto.randomBytes(24).toString('base64url')
}

function sameToken(given, token) {
  const a = Buffer.from(String(given ?? ''))
  const b = Buffer.from(token)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/**
 * The server closed: answers under way have graceMs to finish, then what is left is cut. close() alone waits for every
 * connection, and may wait for ever: a page whose news stream was ended asks for it again on a connection still open.
 */
export async function closeServer(server, { graceMs = 500 } = {}) {
  const cut = setTimeout(() => server.closeAllConnections(), graceMs)
  // A connection whose answer ends after close() is kept open for a next request: let go as it falls idle.
  const idle = setInterval(() => server.closeIdleConnections(), 25)
  await new Promise((r) => server.close(r))
  clearTimeout(cut)
  clearInterval(idle)
}

/**
 * How long the service's close waits, ms, for what is under way to be kept, and then for the engine, the model runner
 * and the pages to go: together well inside the 4 s the desktop app waits before it exits (desktop/main.cjs before-quit).
 */
const CLOSE_KEEP_MS = 2600
const CLOSE_STOP_MS = 700

/** A step of the closing this long, ms, is named in the log. */
const CLOSE_SLOW_MS = 500

/**
 * Every step ({ name: fn }) begun at once and waited for up to ms: one that fails, or never ends, holds up none of the
 * others. The slow ones are named in the log, and those not over by then.
 */
async function allWithin(ms, steps, log) {
  const from = Date.now()
  const left = new Set(Object.keys(steps))
  const slow = []
  const run = async ([name, step]) => {
    try {
      await step()
    } finally {
      left.delete(name)
      if (Date.now() - from >= CLOSE_SLOW_MS) slow.push(`${name} took ${Date.now() - from} ms`)
    }
  }
  await settledIn(Promise.allSettled(Object.entries(steps).map(run)), ms)
  const said = [...slow, ...[...left].map((name) => `${name} was not over after ${Date.now() - from} ms`)]
  if (said.length) log(`Closing: ${said.join(', ')}`)
}

function cookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim())
      } catch {
        return null
      }
    }
  }
  return null
}

/** The graphics card's page (cloud/cardhost.js), or the one that reads photos (photopage.js), for the service run alone: a headless browser of its own, never shown, in a profile of its own beside the engine's. */
function cardBrowser(settings, profile = 'card-profile') {
  const hidden = { get: () => ({ engine: { ...settings.get().engine, showWindow: false } }) }
  let host = null
  return {
    open: (url) => (host ??= new BrowserHost({ settings: hidden, profile: path.join(CONFIG_DIR, profile) })).open(url),
    close: () => host?.stop(),
  }
}

/**
 * startService({ apiToken, vault, onQuit }): apiToken guards /api (none: open,
 * as in the tests); vault keeps API keys encrypted at rest (see Settings);
 * onQuit, given by the desktop app, lets the command line close an app it
 * started hidden (POST /api/app/quit). pageName: a host name of this launch's own under .localhost the page is
 * opened on, the service run alone (main.js); its address is pageUrl. cardPage: { open(url), close() }, the desktop
 * app's window for the graphics card's page (card-window.cjs); without one, a browser of the service's own. photoPage: as
 * cardPage, for the page that makes reference photos smaller (photopage.js).
 */
export async function startService({ pageHost = null, pageName = null, cardPage = null, photoPage = null, port = PORT, log = (m) => console.log(m), openInbox = true, apiToken = null, vault = null, onQuit = null, maxUpload = MAX_UPLOAD, slicers = null, slicing: givenSlicing = null, engineKeys = null, enginesDir = ENGINES_DIR, ownAgents = {} } = {}) {
  if (pageName && !/^[a-z0-9-]+\.localhost$/i.test(pageName)) throw new Error(`Not a name under .localhost: ${pageName}`)
  const settings = new Settings(undefined, { vault })
  const syslog = (m) => log(`[${new Date().toLocaleTimeString()}] ${m}`)
  const engine = new Engine({ settings, log: syslog, pageHost })
  const jobs = new JobStore({ dir: JOBS_DIR, engine, settings, log: syslog })
  // A model switched, or a key given: the parts waiting are looked at again (jobs.js, STUDIO.md W77).
  settings.onSaved = () => jobs.settingsChanged()
  // Points, faces and sizes measured on a scan checked against its CAD part (CAPTURE.md Y48).
  const measuring = new Measuring({ jobs, settings: () => settings.get(), printPdf: (file) => engine.printPdf(file), log: syslog, headed: (job) => plans.numbered(job) })
  // The person's own AI apps, connected at their click (ownagents.js, ROADMAP D10); ownAgents: other places and programs, in the tests.
  const agents = new OwnAgents({ dir: CONFIG_DIR, setup: () => mcpSetup(), consent: () => settings.get().engine.consent === true, log: syslog, ...ownAgents })
  // Measuring plans (plans.js, CAPTURE.md Y49): what was measured on one part, run on every next scan of it.
  const plans = new Plans({ dir: path.join(DATA_DIR, 'plans'), log: syslog, itemsOn: itemsOnApart, readFaces: stepFacesApart })
  // "Clean the scan" jobs' lists of steps (cloud/cleanjobs.js, CLEANUP.md K1).
  const cleaning = new CleanJobs(jobs)
  // The graphics card for their neighbour searches (GPU.md GP15), unless Settings › Engine › Engine graphics is on Software.
  const card = new CardHost({ ...(cardPage ? { open: (url) => cardPage.open(url), close: () => cardPage.close() } : cardBrowser(settings)), wanted: () => graphicsChoice(settings.get()) !== 'software', log: syslog })
  useCardHost(card)
  const photoReader = new PhotoPage(photoPage ? { open: (url) => photoPage.open(url), close: () => photoPage.close() } : cardBrowser(settings, 'photo-profile'))
  usePhotoPage(photoReader)
  const inbox = new Inbox({ jobs, folder: settings.get().inbox.folder || defaultInbox(), log: syslog, presets: () => settings.get().presets, cleaning: () => settings.get().cleaning, stateFile: path.join(CONFIG_DIR, 'inbox-taken.json'), plans: { named: plans.byName, ready: (plan) => plans.ready(plan, jobs), job: (plan, { name, source, steps, ...details }) => planJob({ jobs, plans, plan, name, source, steps, details }) } })
  // An inbox folder that cannot be made (a drive gone, no rights) is said, and the app starts without it (AUDIT A18).
  const startInbox = () => {
    try {
      inbox.start()
      return null
    } catch (err) {
      syslog(`Inbox: ${inbox.folder} could not be opened (${err.message}); it is not watched`)
      return err.message
    }
  }
  if (openInbox && settings.get().inbox.enabled) startInbox()
  // The watched folder (watched.js, CLEANUP.md K77): each scan that lands in it cleaned and meshed, its files only read.
  const watched = new WatchedFolder({ jobs, settings: () => settings.get(), log: syslog, stateFile: path.join(CONFIG_DIR, 'watched-taken.json') })
  /** Why the watched folder cannot be watched as set: it is the inbox's (or in it, or holds it), which moves scans away. */
  const watchedClash = () => {
    const s = settings.get()
    return s.watched.enabled && s.inbox.enabled && watchedOverlaps(s.watched.folder, s.inbox.folder || defaultInbox()) ? `The watched folder ${s.watched.folder} is the inbox folder, or inside it, or holds it: the inbox moves its scans away. Choose another folder.` : null
  }
  // The plans run on every scan of a folder (planruns.js); each run's line in its plan's history.
  const planRuns = new PlanRuns({ plans, jobs, log: syslog, taken: () => [settings.get().inbox.enabled && { folder: settings.get().inbox.folder || defaultInbox(), what: 'the inbox takes scans from' }, settings.get().watched.enabled && { folder: settings.get().watched.folder, what: 'the watched folder is' }].filter(Boolean) })
  jobs.on((msg) => {
    const job = msg.type === 'finished' && ['made', 'failed'].includes(msg.outcome) ? jobs.get(msg.id) : null
    if (!job?.plan) return
    let result = null
    try {
      if (msg.outcome === 'made') result = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(job.id), 'result.json'), 'utf8'))
    } catch {
      /* said as not measured */
    }
    try {
      const { drifts = [] } = plans.finished(job, { dir: jobs.dirOf(job.id), result }) ?? {}
      const p = plans.get(job.plan.id)
      if (drifts.length) broadcast({ type: 'plans', id: p.id, name: p.name, drifts: drifts.map((d) => d.name) })
      if (p?.held?.job === job.id) broadcast({ type: 'plans', id: p.id, name: p.name, held: job.name })
    } catch (err) {
      syslog(`${job.name}: its line could not be written in its plan's history: ${err.message}`)
    }
  })
  plans.onChange((p) => broadcast({ type: 'plans', id: p?.id ?? null }))
  if (openInbox) planRuns.open()
  const applyWatched = () => {
    if (!openInbox) return null
    const clash = watchedClash()
    if (clash) {
      watched.stop()
      syslog(`Watched folder: not watched. ${clash}`)
      return clash
    }
    watched.apply()
    return null
  }
  applyWatched()

  /**
   * A draft job from the details a dropped scan has (POST /api/jobs) or a scan taken through a scanner add-on (capture/bridge.js:
   * extra, its source and what it was made with, never from a request). Throws { status: 400 } for a cleanup preset
   * that is not there.
   */
  const jobFromDetails = (b, extra = {}) => {
    // A preset, and material and process over it (presets.js, AUDIT F4): the description and tolerance they make.
    const d = b.preset || b.material || b.process ? jobDetails(settings.get().presets, b) : null
    if (d) Object.assign(b, { description: d.description, tolerance: b.tolerance || d.tolerance })
    // A cleanup cleaned unattended with a preset (CLEANUP.md K38): the preset as it is now, kept with the job.
    let cleanPreset = null
    if (b.purpose === 'clean' && typeof b.cleanPreset === 'string' && b.cleanPreset.trim()) {
      cleanPreset = cleanPresetNamed(settings.get().cleaning?.presets, b.cleanPreset)
      if (!cleanPreset) throw Object.assign(new Error(`No cleanup preset named "${b.cleanPreset.slice(0, 60)}".`), { status: 400 })
    }
    // By a measuring plan (plans.js): its CAD part goes in with it, and what it says is asked of the scan.
    const plan = b.plan ? (plans.get(String(b.plan)) ?? plans.byName(b.plan)) : null
    if (b.plan && !plan) throw Object.assign(new Error('No such measuring plan.'), { status: 400 })
    const make = (x) => (plan ? planJob({ jobs, plans, plan, details: x }) : jobs.create(x))
    return jobs.markPreset(make({ cleanPreset, name: b.name, description: b.description, tolerance: b.tolerance, sprayMm: b.sprayMm, units: b.units, checkAxes: b.checkAxes === true, broken: b.broken, scanFrame: typeof b.scanFrame === 'boolean' ? b.scanFrame : null, hideNames: typeof b.hideNames === 'boolean' ? b.hideNames : null, pieces: b.pieces === true, agent: b.agent === 'external' ? 'external' : null, route: ['builtin', 'hand'].includes(b.route) ? b.route : null, calibration: typeof b.calibration === 'string' ? b.calibration : null, purpose: typeof b.purpose === 'string' ? b.purpose : null, fields: { ...b, material: d?.material, process: d?.process }, ...(extra.source === 'scanner' ? { source: 'scanner', capture: extra.capture ?? null, cleanFirst: extra.cleanFirst === true } : {}) }), d?.preset)
  }

  /** The past runs an estimate of a run's time goes by (howlong.js). */
  const pastRuns = runsOf(jobs)

  // A scan looked at before it runs (look.js): its facts as kept, else read now in a worker — once, however many ask
  // while it is read. Kept with the job for its tools (jobs.setLook).
  const looking = new Map()
  const lookOf = async (j) => {
    const dir = jobs.dirOf(j.id)
    const inputDir = path.join(dir, 'input')
    let facts = keptLook(dir, inputDir, j)
    if (!facts) {
      if (!looking.has(j.id)) looking.set(j.id, lookApart({ dir, inputDir, job: { pieces: j.pieces === true, inspect: j.inspect ?? null } }).finally(() => looking.delete(j.id)))
      facts = await looking.get(j.id)
    }
    jobs.setLook(j.id, facts)
    return facts
  }

  // The parts a scan holds (partsplit.js, ROADMAP A9), told in a worker after its look, once however many ask.
  const telling = new Map()
  const splitting = new Set()
  const partsIn = async (j) => {
    if (!askable(j)) return null
    await lookOf(j)
    const dir = jobs.dirOf(j.id)
    const args = { dir, inputDir: path.join(dir, 'input'), job: { units: j.units ?? null, inspect: j.inspect ?? null } }
    const kept = keptParts(dir, args.inputDir, args.job)
    if (kept) return kept
    const key = `${j.id}/${j.units}`
    if (!telling.has(key)) telling.set(key, partsApart(args).finally(() => telling.delete(key)))
    return await telling.get(key)
  }

  // The slicers on this computer (slicing.js): the desktop app's own list, else the same search where it is at hand. slicing: for tests.
  let slicingMade = givenSlicing
  const slicing = async () => {
    if (!slicingMade) {
      const find = slicers ?? (await import('../../desktop/slicers.cjs').then((x) => x.default.findSlicers, () => () => []))
      slicingMade = new Slicing({ slicers: find() })
    }
    return slicingMade
  }
  /** Sliced parts this launch made, by job: { id, file, base, printer, ... } (POST /api/jobs/<id>/print). */
  const sliced = new Map()
  const slicingNow = new Set()

  /** Files' fingerprints by path, kept while their size and time stand (a record's files, read again on each look). */
  const prints = new Map()
  const fingerprintKept = async (file) => {
    const st = fs.statSync(file)
    const had = prints.get(file)
    if (had && had.size === st.size && had.mtime === st.mtimeMs) return had.sha256
    const sha256 = await fingerprint(file)
    if (prints.size > 500) prints.clear()
    prints.set(file, { size: st.size, mtime: st.mtimeMs, sha256 })
    return sha256
  }
  /** Calibrations read and not yet saved, by id: the last ten. */
  const measuredCalibrations = new Map()
  const clients = new Set()
  const broadcast = (msg) => {
    const data = `data: ${JSON.stringify(msg)}\n\n`
    for (const c of clients) c.write(data)
  }
  jobs.on(broadcast)
  // The scanner add-ons switched on (capture/addons.js, CAPTURE.md Y11): their programs' projects watched, read-only,
  // new scans offered in the window.
  const bridge = makeScannerBridge({ settings, jobs, makeJob: jobFromDetails, broadcast, log: syslog, plans: { get: (x) => plans.get(String(x)) ?? plans.byName(x), forScan: plans.forScan, ready: (plan) => plans.ready(plan, jobs) }, recordingsDir: path.join(DATA_DIR, 'recordings'), handFile: path.join(DATA_DIR, 'frames-by-hand.json'), framesFile: path.join(DATA_DIR, 'marker-frames.json'), about: () => aboutThis({ settings, secrets: [apiToken] }) })
  // A scan put off till its measuring plan takes the next: a plan let go on, changed or gone, or a part of one ended.
  plans.onChange(() => bridge.retryHeld())
  jobs.on((msg) => ['finished', 'removed'].includes(msg.type) && bridge.retryHeld())
  if (openInbox) bridge.apply()
  // A part the inbox made, copied to the results folder as it finishes (settings inbox.results): <results>/<scan name>/,
  // made again after a change. A copy that fails is logged, never the part. Only on the queue's one "finished" event
  // of a part made: a rename, a hint or the clean-up touching an old part copies nothing (AUDIT-2026-11-30 J6).
  // A cleanup the watched folder made, the same way to its own results folder (watched.results, CLEANUP.md K77).
  jobs.on((msg) => {
    const j = msg.type === 'finished' && msg.outcome === 'made' ? (msg.job ?? jobs.get(msg.id)) : null
    const to = j?.source === 'inbox' ? settings.get().inbox?.results : j?.source === 'watched' ? settings.get().watched?.results : null
    if (!j || !to) return
    try {
      const dest = resultsFolder(to, safeName(j.name.replace(/\.[^.]+$/, '')) || j.id, path.join(jobs.dirOf(j.id), RESULTS_RECORD))
      fs.mkdirSync(dest, { recursive: true })
      const out = path.join(jobs.dirOf(j.id), 'out')
      for (const f of fs.readdirSync(out)) if (fs.statSync(path.join(out, f)).isFile()) fs.copyFileSync(path.join(out, f), path.join(dest, f))
      syslog(`${j.name}: its files copied to ${dest}`)
    } catch (err) {
      syslog(`${j.name}: its files could not be copied to the results folder: ${err.message}`)
    }
  })
  // Edits kept for the part as it was before a change or a new build are of it no more (unsent.js).
  jobs.on((msg) => {
    if (msg.type === 'finished' && msg.outcome === 'made') dropOldUnsent(jobs.dirOf(msg.id), { log: syslog })
  })
  const engineLog = []
  const origLog = engine.log
  engine.log = (m) => {
    origLog(m)
    engineLog.push({ t: new Date().toISOString(), msg: m })
    if (engineLog.length > 300) engineLog.shift()
    broadcast({ type: 'engine-log', line: m })
  }

  // The engine's status, as /api/state says it (AUDIT O7). The window asks every
  // 10 s and on every engine event, and a job's long engine call (hole filling
  // on a large scan) holds a status call back behind it for seconds. So the
  // answer is the status last known, and the engine is asked again in the
  // background, at most every 2 s. Only with none known — at the first ask, or
  // just after the engine connected or closed — is the answer waited for, and
  // then for 1.5 s at most.
  const ENGINE_ASK_MS = 2000
  let engineAsked = 0
  let engineAsking = null
  let engineKnown = false
  /** A finished part open in Banana Scan's own window to be edited by hand (/api/jobs/:id/banana): { job, held, since }, or null. */
  let engineEdit = null
  /** The message of the last engine start that failed, until one succeeds (the page's chip, AUDIT-2026-11-30 U4). */
  let engineStartError = null
  // A part open in Banana Scan for hand editing holds the engine whatever the queue's pause says (AUDIT-2026-11-30 J9).
  // So does one open in Studio (studio.js).
  jobs.engineHeld = () => (engineEdit ? 'a part is open in Banana Scan' : studio.state() ? 'a part is open in Studio' : null)
  const openInStudio = () => `${jobs.get(studio.state().job)?.name ?? 'A part'} is open in Studio: update it or discard its changes there first.`
  const openInBanana = () => `${jobs.get(engineEdit.job)?.name ?? 'A part'} is open in Banana Scan: bring its changes back or discard them first.`
  /** A finished part whose numbers are tried live (live.js), a job that starts taking the engine from it. */
  const live = new LiveTry({
    engine,
    jobs,
    log: syslog,
    busy: () => (jobs.running ? 'A part is being built: the live view needs the engine when it has finished.' : engineEdit ? openInBanana() : studio.state() ? openInStudio() : null),
  })
  /** A finished part worked on by hand in a window of its own (studio.js, STUDIO.md W16): the engine is its as long as it is open. */
  const studio = new Studio({
    engine,
    jobs,
    log: syslog,
    busy: () => (jobs.running ? 'A part is being built: open this one in Studio when it has finished.' : engineEdit ? openInBanana() : engineUpdates.switching ? 'The engine is being updated: open the part in Studio when that is done.' : null),
    stopLive: () => live.stop(),
    tell: ({ job, open }) => broadcast({ type: 'studio', job, open }),
    papers: () => ({ lang: languageOf(settings.get()), sizes: sizesOf(settings.get()) }),
  })
  jobs.inStudio = (id) => studio.state()?.job === id
  // The engine's own recovery copies of a part gone for good, and of one the trash's week took (enginecopies.js).
  const engineCopies = new EngineCopies({
    engine,
    file: path.join(CONFIG_DIR, 'engine-copies-to-delete.json'),
    idle: () => !jobs.running && !engineEdit && !studio.state() && !live.state() && !engineUpdates.switching,
    log: syslog,
  })
  engine.onPage = () => engineCopies.opened()
  jobs.onPurged = () => void engineCopies.forgetNow()
  /** Changes asked for in words there (STUDIO.md W61). */
  const studioAsk = new StudioAsk({ studio, jobs, settings, log: syslog })
  jobs.on((msg) => {
    if (msg.type === 'removed') studio.forget(msg.id).catch(() => {})
  })
  jobs.yieldEngine = () => live.stop()
  // Engine updates (engineupdate.js): the engine chosen (an installed update, else the bundled one), and a switch to a
  // new one made once nothing uses the engine. The keys that sign packages: the desktop app's (update-keys.json).
  const engineUpdates = new EngineUpdates({
    engine,
    enginesDir,
    bundledDir: ENGINE_DIR,
    appVersion: APP_VERSION,
    keys: engineKeys ?? bundledUpdateKeys(),
    busy: () => (jobs.running ? 'building' : jobs.queueState().order.length > jobs.queueState().asks.length ? 'queue' : live.state() ? 'live' : studio.state() ? 'studio' : engineEdit ? 'edit' : null),
    wantRunning: () => Boolean(settings.get().engine.consent),
    log: syslog,
    onChange: (state) => broadcast({ type: 'engine-update', state }),
  })
  engineUpdates.start()
  // A job that starts while the engine is being switched waits for the switch to end (AUDIT-2026-11-30 J2).
  jobs.yieldEngine = async () => {
    await engineUpdates.switching?.catch(() => {})
    return live.stop()
  }
  jobs.on((msg) => {
    if (msg.type === 'queue' || msg.type === 'job') engineUpdates.idle().catch(() => {})
  })
  // A part open live or in Banana Scan's own window is closed without a queue event: looked at every few seconds while a switch waits.
  const engineSwitchTimer = setInterval(() => {
    if (engineUpdates.status === 'waiting') engineUpdates.idle().catch(() => {})
  }, 5000)
  engineSwitchTimer.unref?.()
  const askEngine = () => {
    engineAsked = Date.now()
    engineAsking ??= engine
      .status()
      .then((st) => {
        engineKnown = true
        return st
      })
      .finally(() => {
        engineAsking = null
      })
    return engineAsking
  }
  engine.log = ((log) => (m) => {
    // A connection made or lost: what was known no longer holds.
    if (/connected|closed|exited/i.test(m)) engineKnown = false
    log(m)
  })(engine.log)
  // graphics: what the page draws with and the contexts it lost (GPU.md GP4), for Settings › Engine and the diagnostics bundle.
  const graphicsNow = () => (engine.graphics ? { graphics: { line: engine.graphics.line, card: engine.graphics.card, lost: engine.graphicsLost ?? 0 } } : {})
  const shapeStatus = (st, busy = false) => ({ running: true, connected: Boolean(st?.connected), version: st?.page?.version ?? null, tools: engine.tools.size, ...graphicsNow(), ...(busy ? { busy: true } : {}) })
  const engineState = async () => {
    try {
      if (!engine.client) {
        engineKnown = false
        // Why the last start failed, for the page's chip after a reload (AUDIT-2026-11-30 U4).
        return { running: false, connected: false, ...(engineStartError ? { error: engineStartError } : {}) }
      }
      // Running, however it was started: an earlier failure is over.
      engineStartError = null
      if (engineKnown && engine.lastStatus) {
        if (Date.now() - engineAsked >= ENGINE_ASK_MS) askEngine().catch(() => {})
        // Busy: an ask in the background has waited longer than the answer would have.
        return shapeStatus(engine.lastStatus, Boolean(engineAsking) && Date.now() - engineAsked > 1500)
      }
      const late = Symbol('late')
      const st = await Promise.race([askEngine(), new Promise((r) => setTimeout(() => r(late), 1500).unref?.())])
      if (st === late) return shapeStatus(engine.lastStatus, true)
      return shapeStatus(st)
    } catch (err) {
      engineKnown = false
      return { running: Boolean(engine.client), connected: false, error: err.message }
    }
  }

  /** A job that waits for the person's own agent, or is being got ready for it, by its id; throws for any other. */
  const agentJob = (id) => {
    const j = jobs.get(String(id ?? ''))
    if (!j) throw Object.assign(new Error('No such job'), { status: 404 })
    if (!agentSession(j.id) && !(j.llm?.provider === 'external' && ['queued', 'running', 'waiting'].includes(j.status))) throw Object.assign(new Error('This part does not wait for an AI agent.'), { status: 409 })
    return j.id
  }

  const state = async () => {
    const s = settings.publicView()
    const llm = s.llm
    return {
      version: APP_VERSION,
      settings: s,
      providers: PROVIDERS,
      llmLocal: runsHere(settings, llm.provider, llm.model),
      engine: await engineState(),
      inbox: { folder: inbox.folder, running: Boolean(inbox.timer) },
      watched: { folder: watched.folder, running: watched.running },
      scanners: bridge.status(),
      queue: jobs.queueState(),
      dataDir: DATA_DIR,
      jobsDir: JOBS_DIR,
      configDir: CONFIG_DIR,
      engineDir: engine.dir,
      // How to add the app's MCP server to the person's own AI agent (external.js), for Settings.
      mcp: mcpSetup(),
      // A part open in Banana Scan's own window, being edited by hand.
      engineEdit,
      // A part open for its numbers to be tried live.
      live: live.state(),
      // A part open in Studio's window.
      studio: studio.state(),
      // The person's own AI agents at work (external.js): each job's calls so far and the last one's time, for the part's note.
      agents: agentSessions(),
      jobs: jobs.list(),
    }
  }

  // Local models: the overview (kept 30 s: LM Studio estimates cost a CLI run each), downloads in the background.
  const local = {
    cache: null,
    downloads: {},
    runnerCache: null,
    /** The built-in runner and the GPU it can use (localModels.js runnerCheck); the hardware learns whether the GPU is usable. */
    async runner(refresh = false) {
      const hw = await detectHardware({ refresh })
      if (refresh || !this.runnerCache) this.runnerCache = await runnerCheck(hw)
      const r = this.runnerCache
      if (r.present && r.gpu) hw.gpuReady = r.gpuReady
      return r
    },
    async overview(refresh = false) {
      const device = settings.get().llm.device ?? 'auto'
      if (!refresh && this.cache && this.cache.device === device && Date.now() - this.cache.at < 30000) return { ...this.cache.data, downloads: this.downloads }
      const hw = await detectHardware({ refresh })
      await this.runner(refresh)
      const data = await localOverview(hw, { device })
      this.cache = { at: Date.now(), device, data }
      return { ...data, downloads: this.downloads }
    },
    download(runtime, id) {
      const rt = RUNTIMES[runtime]
      if (!rt) throw new Error(`Unknown runtime ${runtime}.`)
      const key = `${runtime}:${id}`
      if (this.downloads[key] && !this.downloads[key].done && !this.downloads[key].error) return
      const abort = new AbortController()
      const d = (this.downloads[key] = { runtime, id, percent: 0, status: 'Starting…', done: false, error: null, abort })
      const publish = () => broadcast({ type: 'local-progress', key, runtime, id, percent: d.percent, status: d.status, done: d.done, error: d.error })
      let last = 0
      rt.pull(id, (p) => {
        if (p.percent != null) d.percent = p.percent
        if (p.status) d.status = p.status
        if (Date.now() - last > 400) {
          last = Date.now()
          publish()
        }
      }, abort.signal)
        .then(() => {
          d.done = true
          d.percent = 100
          this.cache = null
        })
        .catch((err) => {
          d.error = abort.signal.aborted ? 'Cancelled' : err.message
        })
        .finally(() => {
          delete d.abort
          publish()
          syslog(`Model download ${key}: ${d.error ?? 'done'}`)
        })
    },
    cancel(runtime, id) {
      this.downloads[`${runtime}:${id}`]?.abort?.abort()
    },
    async use(runtime, id) {
      const o = await this.overview()
      const m = o.installed.find((x) => x.runtime === runtime && x.id === id)
      if (!m) throw new Error('That model is not on this computer yet.')
      if (m.plan.fit === 'no') throw new Error(`${m.name} does not fit in this computer's memory.`)
      const provider = RUNTIME_PROVIDER[runtime]
      settings.update({ llm: { provider, model: id, contextTokens: m.plan.contextTokens, vision: Boolean(m.vision) }, pipeline: { useLlm: true } })
      return { ok: true, provider, model: id, contextTokens: m.plan.contextTokens, fit: m.plan.fit }
    },
  }
  // The built-in model runner: one left running by an app that was killed is stopped, and a model that sits
  // unused with no job running is unloaded after a few minutes, giving its GPU memory back.
  RUNTIMES.builtin.reapLeftover().then((pid) => pid && syslog(`Stopped a model runner left running before (process ${pid})`)).catch(() => {})
  RUNTIMES.builtin.watchIdle({
    busy: () => Boolean(jobs.running),
    onUnload: (name) => {
      syslog(`Unloaded ${name}: unused for ${IDLE_UNLOAD_MIN} minutes`)
      local.cache = null
    },
  })

  /** The file of a part to print — its 3MF, in millimetres and said so, else its STL — and a print of it, so a part changed since is told: { file, print }, or null. */
  const partFile = (job) => {
    if (['running', 'queued'].includes(job.status)) return null
    const dir = path.join(jobs.dirOf(job.id), 'out')
    let names
    try {
      names = fs.readdirSync(dir).filter((f) => /\.(3mf|stl)$/i.test(f) && !/_(whole|inches)\./i.test(f))
    } catch {
      return null
    }
    const name = names.find((f) => /\.3mf$/i.test(f)) ?? names[0]
    if (!name) return null
    const file = path.join(dir, name)
    const st = fs.statSync(file)
    return { file, print: `${name}|${st.size}|${st.mtimeMs}` }
  }

  // What the Fusion add-in's list knows of each part, so a tree is read again only when it changed.
  const fusionSeen = new Map()
  const routes = async (req, res, url) => {
    const p = url.pathname
    const m = req.method
    // --- API
    if (p === '/api/state' && m === 'GET') return send(res, 200, await state())
    if (p === '/api/events' && m === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
      res.write(': hello\n\n')
      clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 20000)
      req.on('close', () => {
        clearInterval(ping)
        clients.delete(res)
      })
      return
    }
    // Slicers on this computer, the printers set up in one, and the processes and filaments for one of those (slicing.js, ROADMAP D7).
    if (p === '/api/slicers' && m === 'GET') return send(res, 200, { slicers: (await slicing()).list() })
    let pm = p.match(/^\/api\/slicers\/(\w+)$/)
    if (pm && m === 'GET') {
      const sl = await slicing()
      const machine = url.searchParams.get('machine')
      return send(res, 200, machine ? await sl.profiles(pm[1], machine) : { machines: await sl.machines(pm[1]) })
    }
    // Printers on the person's network (printers.js): added or changed, tried, removed. A key is taken, never answered.
    if (p === '/api/printers' && m === 'POST') {
      const b = await readJson(req)
      try {
        const saved = settings.savePrinter(b)
        return send(res, 200, { id: saved.id, printers: settings.publicView().printers, vault: settings.publicView().vault })
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message })
      }
    }
    pm = p.match(/^\/api\/printers\/([a-z0-9]+)(\/test)?$/)
    if (pm && ((m === 'DELETE' && !pm[2]) || (m === 'POST' && pm[2]))) {
      const one = settings.printer(pm[1])
      if (!one) return send(res, 404, { error: 'There is no such printer.' })
      if (m === 'DELETE') {
        settings.removePrinter(one.id)
        return send(res, 200, { printers: settings.publicView().printers })
      }
      const r = await testPrinter(one, settings.keyFor(`printer-${one.id}`))
      // Tried by the person: the certificate it has now is the one it must have.
      if (r.cert) settings.keepPrinterCert(one.id, r.cert)
      return send(res, 200, { says: r.says, state: r.state ?? null })
    }
    if (p.startsWith('/api/scanners') && (await bridge.route(req, res, url, { send, readJson }))) return
    // The scans already in an inbox folder (PLAN COST-3): asked before the inbox is switched on or moved, as each would be a run.
    if (p === '/api/inbox/waiting' && m === 'GET') {
      // ?folder=: that one; ?default: the default inbox (the folder box left empty); neither: the one set.
      const folder = url.searchParams.get('folder') || (url.searchParams.has('default') ? defaultInbox() : settings.get().inbox.folder || defaultInbox())
      return send(res, 200, { folder, scans: scansWaiting(folder, settings.get().presets, settings.get().cleaning, plans.byName) })
    }
    // The scans in a folder not yet taken (watched.js, CLEANUP.md K77): asked before the watched folder is switched on or
    // moved, as each would be cleaned at once. ?folder=: that one; none: the one set.
    if (p === '/api/watched/waiting' && m === 'GET') {
      const folder = url.searchParams.get('folder') || settings.get().watched.folder
      return send(res, 200, { folder, scans: folder ? watched.waiting(folder) : 0 })
    }
    if (p === '/api/settings' && m === 'POST') {
      const before = settings.get().inbox.folder || defaultInbox()
      const body = await readJson(req)
      // "Only scans saved from now on": what the folder holds now is left where it is (inbox.js skipExisting). Not a setting.
      const fromNow = body.inboxFromNow === true
      delete body.inboxFromNow
      // The same for the watched folder: what it holds now marked as taken (watched.js skipExisting).
      const watchedFromNow = body.watchedFromNow === true
      delete body.watchedFromNow
      const view = settings.update(body)
      const s = settings.get()
      const folder = s.inbox.folder || defaultInbox()
      if (folder !== before) inbox.setFolder(folder)
      if (openInbox) bridge.apply()
      if (fromNow && s.inbox.enabled) inbox.skipExisting()
      const inboxError = s.inbox.enabled ? startInbox() : (inbox.stop(), null)
      if (inboxError) return send(res, 400, { error: `The inbox folder ${folder} could not be opened: ${inboxError}` })
      // Marked before it is watched: its first look then finds them taken.
      if (watchedFromNow && s.watched.enabled && s.watched.folder) {
        watched.setFolder(s.watched.folder)
        watched.skipExisting()
      }
      const clash = applyWatched()
      if (clash) {
        settings.update({ watched: { enabled: false } })
        return send(res, 400, { error: clash })
      }
      return send(res, 200, view)
    }
    // Settings back to the defaults, but for what the person set up (settings.js reset, PLAN UX-9).
    if (p === '/api/settings/reset' && m === 'POST') return send(res, 200, settings.reset())
    // Settings and presets moved to another computer, keys left out (settingsio.js, PLAN PRO-3).
    if (p === '/api/settings/export' && m === 'GET') return send(res, 200, exportSettings(settings, { version: APP_VERSION }))
    if (p === '/api/settings/import' && m === 'POST') {
      try {
        const r = importSettings(settings, await readJson(req, SETTINGS_FILE_MAX))
        if (settings.get().inbox.enabled) startInbox()
        else inbox.stop()
        if (openInbox) bridge.apply()
        // The watched folder stays as it was here (settingsio.js); the inbox read in may now be the same folder.
        applyWatched()
        return send(res, 200, r)
      } catch (err) {
        if (err.status) return send(res, err.status, { error: err.message })
        throw err
      }
    }
    // The reports' logo (AUDIT F13): PUT the picture's bytes, checked (settings.js logoKind) and kept in the config
    // folder; GET it back for Settings to show; DELETE it.
    if (p === '/api/settings/logo') {
      if (m === 'PUT') {
        try {
          return send(res, 200, settings.setLogo(await readBytes(req, LOGO_MAX_BYTES)))
        } catch (err) {
          if (err.status === 413) return send(res, 413, { error: `The logo is larger than ${LOGO_MAX_BYTES / 1024} KB. Save it smaller (a few hundred pixels wide is plenty).` })
          if (err.code === 'logo') return send(res, 400, { error: err.message })
          throw err
        }
      }
      if (m === 'DELETE') return send(res, 200, settings.clearLogo())
      if (m === 'GET') {
        const logo = settings.logo()
        if (!logo) return send(res, 404, 'Not found')
        res.writeHead(200, { 'Content-Type': logo.mime, 'Content-Length': logo.data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
        return res.end(logo.data)
      }
    }
    // Scanner calibration (calibration.js): the part to print; its scan PUT with the caliper readings, read and answered
    // with the scanner's error, kept a while for the person to save under a name; a calibration changed or removed.
    if (p === '/api/calibration/part.stl' && m === 'GET') return sendFile(res, 'scanner-calibration-part.stl', 'model/stl', partStl())
    if (p === '/api/calibration/part.3mf' && m === 'GET') return sendFile(res, 'scanner-calibration-part.3mf', 'model/3mf', zipFiles(part3mfEntries()))
    const calScan = p.match(/^\/api\/calibration\/scan\/([^/]+)$/)
    if (calScan && m === 'PUT') {
      const name = path.basename(decodePart(calScan[1]))
      if (!ACCEPTED_EXT.has(ext(name))) return send(res, 415, { error: `Not a scan file: ${name}` })
      let readings
      try {
        readings = checkReadings(Object.fromEntries(url.searchParams))
      } catch (err) {
        // Answered before the scan is taken: the rest of it read and dropped.
        req.resume()
        return send(res, 400, { error: err.message })
      }
      if (Number(req.headers['content-length'] || 0) > maxUpload) return send(res, 413, { error: 'File too large' })
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-calibration-'))
      try {
        // A name of its own: the one given may be no name for a file here.
        const file = path.join(dir, `scan.${ext(name)}`)
        if ((await receiveUpload(req, res, file, path.join(dir, 'scan.part'), maxUpload)) === null) return
        const units = UNITS.includes(url.searchParams.get('units')) ? url.searchParams.get('units') : null
        const r = await calibrateApart(file, MM_PER[chooseUnits(file, units).units] ?? 1, readings)
        const id = newCalibrationId()
        measuredCalibrations.set(id, { ...r, id, created: new Date().toISOString() })
        while (measuredCalibrations.size > 10) measuredCalibrations.delete(measuredCalibrations.keys().next().value)
        return send(res, 200, measuredCalibrations.get(id))
      } catch (err) {
        return send(res, err.code === 'calibration' ? 400 : 422, { error: err.code === 'calibration' ? err.message : `The scan could not be read: ${err.message}` })
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
    if (p === '/api/calibration' && m === 'POST') {
      const b = await readJson(req)
      const measured = measuredCalibrations.get(b.id)
      if (!measured) return send(res, 404, { error: 'That reading is no longer held: work out the calibration again.' })
      const { list } = settings.get().calibration
      const name = typeof b.name === 'string' ? b.name : ''
      settings.update({ calibration: { use: b.id, list: [...list, { ...measured, name, apply: b.apply === 'axes' ? 'axes' : 'uniform' }] } })
      const saved = settings.get().calibration.list.find((c) => c.id === b.id)
      if (!saved) return send(res, 400, { error: 'Give the scanner a name.' })
      measuredCalibrations.delete(b.id)
      return send(res, 200, saved)
    }
    const calOne = p.match(/^\/api\/calibration\/([\w-]+)$/)
    if (calOne && (m === 'POST' || m === 'DELETE')) {
      const { list } = settings.get().calibration
      if (!list.some((c) => c.id === calOne[1])) return send(res, 404, { error: 'No such calibration' })
      const b = m === 'POST' ? await readJson(req) : null
      settings.update({ calibration: { list: m === 'DELETE' ? list.filter((c) => c.id !== calOne[1]) : list.map((c) => (c.id === calOne[1] ? { ...c, ...('apply' in b ? { apply: b.apply === 'axes' ? 'axes' : 'uniform' } : {}), ...(b.scanner === null ? { scanner: null } : {}) } : c)) } })
      return send(res, 200, settings.get().calibration)
    }
    // What a part costs with a model, about, and this month's spend against its limit (cost.js, AUDIT F3).
    // ?provider=&model= for another model than Settings' (Run again with…); provider none: the built-in route. photos=: how
    // many reference photos go with it, and what they add (part.photosUsd).
    if (p === '/api/cost' && m === 'GET') {
      const s = settings.get()
      const provider = url.searchParams.get('provider') || s.llm.provider
      const model = url.searchParams.has('provider') ? (url.searchParams.get('model') ?? '') : s.llm.model
      const list = [...jobs.jobs.values()]
      const none = provider === 'none' || (!url.searchParams.has('provider') && !s.pipeline.useLlm)
      const part = none
        ? { usd: 0, basis: 'none', runs: 0, tokens: null, capped: false, limit: 0 }
        : estimatePart({ provider, model, local: runsHere(settings, provider, model), jobs: list, price: runsHere(settings, provider, model) ? null : await priceOf(settings, provider, model), maxCostUsd: s.llm.maxCostUsd })
      const photos = Math.min(MAX_PHOTOS, Math.max(0, Math.round(Number(url.searchParams.get('photos'))) || 0))
      if (photos && !none) part.photosUsd = runsHere(settings, provider, model) ? 0 : photosCost(photos, { jobs: list, price: await priceOf(settings, provider, model) })
      return send(res, 200, { provider: none ? 'none' : provider, model: none ? '' : model || PROVIDERS[provider]?.defaultModel || '', part, month: monthSpend(jobs.dir, { limit: s.llm.maxMonthUsd, jobs: list }), cost: none ? { source: 'local' } : costSource(settings, provider, model), tokenLimit: Number(s.llm.maxRunMTokens) || 0 })
    }
    // About how long a run takes, from past runs like it (howlong.js, STUDIO.md W46): ?job= for a job, or ?scan=<format>:<bytes>
    // for each scan not sent yet, with purpose= and agent=external as the job will have them. seconds null: not known.
    if (p === '/api/howlong' && m === 'GET') {
      const q = url.searchParams
      const j = q.has('job') ? jobs.get(q.get('job')) : null
      if (q.has('job') && !j) return send(res, 404, { error: 'No such job' })
      const like = routeFor(settings.get(), j ?? { purpose: q.get('purpose'), llm: q.get('agent') === 'external' ? { provider: 'external' } : null })
      const sizes = j ? [sizeIn(jobs.dirOf(j.id))] : q.getAll('scan').slice(0, 1000).map((s) => scanSize([{ name: `.${s.split(':')[0]}`.replace(/^\./, 'scan.'), bytes: Number(s.split(':')[1]) }]))
      const runs = like && sizes.length ? pastRuns(like) : []
      // One after the other, as the queue runs them. A run picked up from its checkpoint is not a whole one: not said.
      const said = j?.resume ? [null] : sizes.map((size) => aboutHowLong({ like, size, runs }))
      const known = said.length > 0 && said.every(Boolean)
      return send(res, 200, { seconds: known ? said.reduce((n, x) => n + x.seconds, 0) : null, runs: known ? said[0].runs : 0, scans: sizes.length })
    }
    if (p === '/api/models' && m === 'GET') {
      const provider = url.searchParams.get('provider') || settings.get().llm.provider
      try {
        return send(res, 200, { models: await listModels({ provider, apiKey: settings.keyFor(provider), baseUrl: settings.baseUrlFor(provider) }) })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    if (p === '/api/check-key' && m === 'POST') {
      // A key checked with the provider before it is kept: a mistyped one never replaces a working one.
      const body = await readJson(req)
      const provider = String(body.provider ?? '')
      if (!PROVIDERS[provider]) return send(res, 400, { error: `Unknown provider "${provider}".` })
      const given = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
      let models
      try {
        models = await listModels({ provider, apiKey: given || settings.keyFor(provider), baseUrl: settings.baseUrlFor(provider), check: true })
      } catch (err) {
        const refused = err.status === 401 || err.status === 403
        return send(res, 400, { error: refused ? `${PROVIDERS[provider].label} refused this key (${err.status}). Check it was copied whole.` : err.message })
      }
      const view = given ? settings.update({ keys: { [provider]: { apiKey: given } } }) : settings.publicView()
      return send(res, 200, { models, settings: view })
    }
    if (p === '/api/test-llm' && m === 'POST') {
      const body = await readJson(req)
      const which = body.which === 'reviewer' || body.which === 'fallback' ? body.which : 'llm'
      const c = settings.get()[which]
      try {
        if (which === 'llm' && PROVIDERS[c.provider]?.local) {
          // A local model is started at its planned context first, as a job would.
          const loaded = await prepareLocalModel(settings, await detectHardware(), syslog)
          // Loaded now: the model list shows it so (with Unload) without waiting out its cache.
          local.cache = null
          return send(res, 200, await testLlm({ provider: 'custom', baseUrl: loaded.baseUrl, apiKey: loaded.apiKey ?? undefined, model: loaded.model, maxOutputTokens: 2000 }))
        }
        return send(res, 200, await testLlm({ provider: c.provider, apiKey: settings.keyFor(c.provider), baseUrl: settings.baseUrlFor(c.provider), model: c.model, effort: 'low', maxOutputTokens: 2000 }))
      } catch (err) {
        return send(res, 400, { ok: false, error: err.message })
      }
    }
    // --- local models
    if (p === '/api/local/runner' && m === 'GET') {
      try {
        return send(res, 200, await local.runner(url.searchParams.has('refresh')))
      } catch (err) {
        return send(res, 500, { error: err.message })
      }
    }
    if (p === '/api/local' && m === 'GET') {
      try {
        return send(res, 200, await local.overview(url.searchParams.has('refresh')))
      } catch (err) {
        return send(res, 500, { error: err.message })
      }
    }
    if (p === '/api/local/download' && m === 'POST') {
      const b = await readJson(req)
      try {
        local.download(String(b.runtime), String(b.id))
        return send(res, 200, { ok: true })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    if (p === '/api/local/cancel' && m === 'POST') {
      const b = await readJson(req)
      local.cancel(String(b.runtime), String(b.id))
      return send(res, 200, { ok: true })
    }
    if (p === '/api/local/use' && m === 'POST') {
      const b = await readJson(req)
      try {
        return send(res, 200, await local.use(String(b.runtime), String(b.id)))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    if (p === '/api/local/remove' && m === 'POST') {
      const b = await readJson(req)
      try {
        await RUNTIMES.builtin.remove(String(b.id))
        local.cache = null
        return send(res, 200, { ok: true })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    if (p === '/api/local/unload' && m === 'POST') {
      // The built-in runner's model out of memory now; the next job loads it again.
      if (jobs.running) return send(res, 409, { error: 'A job is using the model: wait for it to finish.' })
      await RUNTIMES.builtin.stop()
      local.cache = null
      return send(res, 200, { ok: true })
    }
    if (p === '/api/engine/start' && m === 'POST') {
      const body = await readJson(req)
      if (body.consent === true) settings.update({ engine: { consent: true } })
      try {
        const status = await engine.ensurePage()
        engineStartError = null
        return send(res, 200, { ok: true, status })
      } catch (err) {
        engineStartError = err.message
        return send(res, 400, { ok: false, code: err.code, error: err.message })
      }
    }
    if (p === '/api/engine/stop' && m === 'POST') {
      // Not under a job: stopping the engine mid-call failed it and dropped its checkpoint (AUDIT-2026-11-30 J4).
      if (jobs.running) return send(res, 409, { ok: false, error: 'A part is being built: wait for it to finish, or cancel it, then stop the engine.' })
      // A part open live: its session over, whatever it waits for (STUDIO.md W68).
      await live.stop()
      // A part open in Studio: its session saved, to be picked up.
      await studio.leave()
      await engine.stop()
      return send(res, 200, { ok: true })
    }
    if (p === '/api/engine/log' && m === 'GET') return send(res, 200, { lines: engineLog })
    // Engine updates (engineupdate.js): what runs, and back to the built-in one. A package is installed by the desktop
    // shell alone (main.cjs install-engine), which picks the file and asks about an unsigned one in its own dialogs:
    // over HTTP a caller holding the token could install and run any engine (AUDIT-2026-11-30 S2).
    if (p === '/api/engine-update' && m === 'GET') return send(res, 200, engineUpdates.view())
    if (p === '/api/engine-update/use-bundled' && m === 'POST') return send(res, 200, await engineUpdates.useBundled())
    // The command line closing an app it started hidden, once its scans are done.
    if (p === '/api/app/quit' && m === 'POST') {
      if (!onQuit) return send(res, 404, { error: 'Only the desktop app closes from here.' })
      send(res, 200, { ok: true })
      setTimeout(onQuit, 200)
      return
    }
    if (p === '/api/jobs' && m === 'POST') {
      try {
        return send(res, 200, jobs.summary(jobFromDetails(await readJson(req))))
      } catch (err) {
        if (err.status) return send(res, err.status, { error: err.message })
        throw err
      }
    }
    // "Try it with a sample part" (sample.js): a job made from the synthetic plate, and started.
    if (p === '/api/sample' && m === 'POST') {
      if (!settings.get().engine.consent) return send(res, 409, { error: 'Start the engine first.' })
      // Made up, not scanned: no scanner's error in it.
      const job = jobs.create({ name: SAMPLE.name, description: SAMPLE.description, calibration: 'none' })
      try {
        await writeSample(jobs.inputPath(job.id, SAMPLE.file))
        return send(res, 200, jobs.summary(jobs.start(job.id, { asked: true })))
      } catch (err) {
        jobs.remove(job.id)
        return send(res, 500, { error: err.message })
      }
    }
    let mm = p.match(/^\/api\/jobs\/([\w-]+)$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      let result = null
      try {
        result = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(j.id), 'result.json'), 'utf8'))
      } catch {
        /* not finished */
      }
      const out = path.join(jobs.dirOf(j.id), 'out')
      const files = fs.existsSync(out) ? fs.readdirSync(out).map((f) => ({ name: f, size: fs.statSync(path.join(out, f)).size })) : []
      return send(res, 200, { job: jobs.summary(j), log: jobs.readLog(j.id), result, files })
    }
    if (mm && m === 'DELETE') {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      try {
        jobs.remove(mm[1], { forever: url.searchParams.has('forever') })
      } catch (err) {
        return send(res, err.code === 'busy' ? 409 : 500, { error: err.message })
      }
      return send(res, 200, { ok: true })
    }
    // The scan's faces (regions.js), for the 3D view's Regions tool: { faces, rounds, freeform }, or 404 before a run read them.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/regions$/)
    if (mm && m === 'GET') {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      try {
        return send(res, 200, JSON.parse(fs.readFileSync(path.join(jobs.dirOf(mm[1]), 'regions.json'), 'utf8')))
      } catch {
        return send(res, 404, { error: 'No faces read for this part yet: run it again.' })
      }
    }
    // Help › What's new (whatsnew.js): this version's section of the changelog.
    if (p === '/api/whatsnew' && m === 'GET') return send(res, 200, whatsNew(APP_VERSION) ?? { version: APP_VERSION, date: null, items: [] })
    // Scan2CAD Local as a Claude Desktop extension (mcpb.js): one file to open there, made for this install.
    if (p === '/api/mcp/bundle' && m === 'GET') {
      let body
      try {
        body = makeBundle({ ...mcpSetup(), version: APP_VERSION })
      } catch (err) {
        return send(res, 500, { error: err.message })
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Content-Disposition': attachment('Scan2CAD-Local.mcpb'), 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // The Fusion add-in (fusionaddin.js, ROADMAP D2): the parts it can build, one part's steps, and the add-in itself.
    if (p === '/api/fusion/parts' && m === 'GET') return send(res, 200, { version: APP_VERSION, parts: fusionParts(jobs, fusionSeen) })
    if (p === '/api/fusion/addin' && m === 'GET') {
      const body = addinZip()
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': body.length, 'Content-Disposition': attachment('Scan2CAD-for-Fusion.zip'), 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    mm = p.match(/^\/api\/fusion\/parts\/([\w-]+)$/)
    if (mm && m === 'GET') {
      const part = fusionPart(jobs, mm[1])
      return part ? send(res, 200, part) : send(res, 404, { error: 'This part is not there any more, is being changed, or has no feature tree to build.' })
    }
    // A new name for the part: { name }. A deleted job brought back from the trash (jobs.restore).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/(name|restore)$/)
    if (mm && m === 'POST') {
      try {
        if (mm[2] === 'restore') return send(res, 200, jobs.summary(jobs.restore(mm[1])))
        return send(res, 200, jobs.summary(jobs.rename(mm[1], (await readJson(req)).name)))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // Several parts at once (partsout.js): their results as a CSV, the cleanups' among them (cloud/cleancsv.js), or their
    // STEPs in one zip. { ids }.
    mm = p.match(/^\/api\/parts\/(csv|cleanups|steps)$/)
    if (mm && m === 'POST') {
      try {
        const parts = partsOf(jobs, (await readJson(req)).ids)
        if (mm[1] !== 'steps') {
          const cleanups = mm[1] === 'cleanups'
          const sizes = sizesOf(settings.get())
          const body = Buffer.from(cleanups ? cleanupsCsv(jobs, parts.filter((j) => j.purpose === 'clean'), { sizes }) : partsCsv(jobs, parts, { sizes }), 'utf8')
          res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': attachment(cleanups ? 'Scan2CAD-cleanups.csv' : 'Scan2CAD-parts.csv'), 'Cache-Control': 'no-store' })
          return res.end(body)
        }
        const { files, without } = stepsOf(jobs, parts)
        if (!files.length) return send(res, 404, { error: 'None of these parts has a STEP.' })
        return await sendZip(res, 'Scan2CAD-steps.zip', files, { 'X-Parts-Without': String(without.length) })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // Where several parts stand in the list (jobs.place): { ids, group, pinned }, only what is named changed.
    if (p === '/api/parts/place' && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, { jobs: jobs.place(partsOf(jobs, b.ids).map((j) => j.id), { group: b.group, pinned: b.pinned }) })
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // The part's report as Markdown, written now: its lengths in the unit and its words in the language set now, where the
    // file in out/ keeps those it was made in (STUDIO.md W92). 404 where the part has no result to write it from.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/report$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      let text
      try {
        const result = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(j.id), 'result.json'), 'utf8'))
        text = renderReport(result, { brand: reportBrand(), lang: languageOf(settings.get()), sizes: sizesOf(settings.get()) })
      } catch {
        return send(res, 404, { error: 'This part has no report.' })
      }
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' })
      return res.end(text)
    }
    // The part, its colours and its numbers in one HTML file anyone can open (sendcopy.js, ROADMAP.md D9), made now.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/copy$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      if (j.status === 'running') return send(res, 409, { error: 'The part is being worked on: ask again when it is done.', code: 'busy' })
      const body = await sendCopy({ dir: jobs.dirOf(j.id), lang: languageOf(settings.get()), sizes: sizesOf(settings.get()) })
      if (!body) return send(res, 404, { error: 'This part has no STEP file.' })
      return sendFile(res, `${safeName(j.name)}_copy.html`, 'text/html; charset=utf-8', Buffer.from(body, 'utf8'))
    }
    // The record behind the part's reports (record.js, CAPTURE.md Y107), and what has changed behind them since:
    // { record, changed: [{ kind, words }] }; { record: null } for a part with none.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/record$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const out = path.join(jobs.dirOf(j.id), 'out')
      const name = fs.existsSync(out) ? fs.readdirSync(out).find((f) => f.endsWith('_record.json')) : null
      const record = name ? readRecord(path.join(out, name)) : null
      if (!record) return send(res, 200, { record: null, changed: [] })
      const input = path.join(jobs.dirOf(j.id), 'input')
      const files = new Map()
      for (const f of record.files ?? []) {
        const file = path.join(input, path.basename(String(f.name)))
        files.set(f.name, fs.existsSync(file) ? await fingerprintKept(file) : null)
      }
      return send(res, 200, { record, file: name, changed: changedSince(record, { calibrations: settings.get().calibration?.list ?? [], files, app: APP_VERSION, plans: plans.get }) })
    }
    // Every file the part has, in one zip (zip.js), named after the part.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/zip$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const out = path.join(jobs.dirOf(j.id), 'out')
      const names = fs.existsSync(out) ? fs.readdirSync(out).filter((f) => fs.statSync(path.join(out, f)).isFile()) : []
      if (!names.length) return send(res, 404, { error: 'This part has no files yet.' })
      return await sendZip(res, `${safeName(j.name)}.zip`, names.map((f) => ({ name: f, file: path.join(out, f) })))
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/files\/([^/]+)$/)
    if (mm && m === 'PUT') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const name = decodePart(mm[2])
      // A list of named points (points.js, CAPTURE.md Y48) goes with a scan checked against its CAD part.
      if (!ACCEPTED_EXT.has(ext(name)) && !(MARKER_EXT.has(ext(name)) && j.purpose === 'clean') && !(ext(name) === 'csv' && j.purpose === 'inspect')) return send(res, 415, { error: `Not a scan file: ${name}` })
      if (Number(req.headers['content-length'] || 0) > maxUpload) return send(res, 413, { error: 'File too large' })
      const target = jobs.inputPath(j.id, name)
      const tmp = path.join(jobs.dirOf(j.id), `.upload-${crypto.randomBytes(6).toString('hex')}.part`)
      const size = await receiveUpload(req, res, target, tmp, maxUpload)
      if (size === null) return
      jobs.noteCopy(j.id)
      return send(res, 200, { ok: true, name: path.basename(target), size })
    }
    // A part's own cleanup, made of its raw capture before it was modelled (CLEANUP.md K80), opened as a cleanup.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/cleanup$/)
    if (mm && m === 'POST') {
      try {
        return send(res, 200, cleaning.openFor(mm[1]))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message })
      }
    }
    // The part's axes as seen on screen: { up, x } (axes.js), each an axis's name or a direction [x, y, z]; runs the job with them.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/axes$/)
    if (mm && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, jobs.summary(jobs.setAxes(mm[1], { up: Array.isArray(b.up) ? b.up.map(Number) : String(b.up), x: Array.isArray(b.x) ? b.x.map(Number) : String(b.x) })))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code })
      }
    }
    // Prepare the scan (prepare.js): { box, smooth, fillHolesMm, marks (marks.js; left out: as they are, null: none), preview }.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/prepare$/)
    if (mm && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, jobs.summary(jobs.setPrepare(mm[1], b, { preview: b.preview === true })))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code })
      }
    }
    // A scan looked at before it runs (look.js): GET what it is — its counts, its size in the units it is read in, what
    // can be marked on it — read from its file on first asking; /look/shape, what the page draws of it (float32 x y z,
    // three corners a triangle or a point each, in the file's units less the look's origin).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/look(?:\/(shape))?$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      if (!jobs.canLook(j)) return send(res, 409, { error: 'This part has run: its scan is shown as the run left it.' })
      let facts
      try {
        facts = await lookOf(j)
      } catch (err) {
        syslog(`A look at ${j.name}: ${err.message}`)
        return send(res, 500, { error: 'The scan could not be read to show it. It can still be built.' })
      }
      if (mm[2] === 'shape') {
        const f = path.join(jobs.dirOf(j.id), LOOK_SHAPE)
        if (!facts.shown || !fs.existsSync(f)) return send(res, 404, { error: 'Nothing of this scan is drawn before it runs.' })
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
        return fs.createReadStream(f).pipe(res)
      }
      const now = jobs.get(j.id) ?? j
      return send(res, 200, { ...lookView(facts, now, { cleanedFirst: jobs.cleanedFirst(now) }), job: jobs.summary(now) })
    }
    // Several parts in one scan (partsplit.js, ROADMAP A9): GET what it holds — { ask: whether to, parts, left } —;
    // /parts/shape, of which part each thing the look draws is (a byte each, 0 none); POST { parts: [numbers] }, each
    // named made a part of its own, where it lay, and started.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/parts(?:\/(shape))?$/)
    if (mm && (m === 'GET' || (m === 'POST' && !mm[2]))) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      if (!jobs.canLook(j)) return send(res, 409, { error: 'A scan is taken apart before its first run: this one has run.' })
      try {
        const facts = await partsIn(j)
        const file = path.join(jobs.dirOf(j.id), PARTS_LABELS)
        if (m === 'GET' && mm[2]) {
          if (!facts?.parts.length || !fs.existsSync(file)) return send(res, 404, { error: 'This scan holds no several parts.' })
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
          return fs.createReadStream(file).pipe(res)
        }
        if (m === 'GET') return send(res, 200, { ask: Boolean(facts?.parts.length) && !jobs.partsMade(j).length, parts: (facts?.parts ?? []).map(({ k, size, share }) => ({ k, size, share })), left: facts?.left ?? null })
        if (!facts) return send(res, 409, { error: 'What is set on this scan (a box to keep, what is marked) holds for it as one: take it off to model each part.' })
        const b = await readJson(req)
        const wanted = [...new Set(Array.isArray(b.parts) ? b.parts : [])].filter((k) => facts.parts.some((x) => x.k === k)).sort((x, y) => x - y)
        if (!wanted.length) return send(res, 400, { error: 'Name the parts to model, by their numbers.' })
        if (jobs.partsMade(j).length) return send(res, 409, { error: 'The parts of this scan are modelled already.' })
        if (splitting.has(j.id)) return send(res, 409, { error: 'The parts are being written out already.' })
        splitting.add(j.id)
        try {
          const dir = jobs.dirOf(j.id)
          const inputDir = path.join(dir, 'input')
          checkRoom(jobs.dir, 3 * fs.readdirSync(inputDir).reduce((n, f) => n + fs.statSync(path.join(inputDir, f)).size, 0), { what: 'a scan for each part' })
          const pieces = await splitApart({ dir, inputDir, job: { units: j.units ?? null, inspect: j.inspect ?? null }, wanted })
          const units = lookUnits(await lookOf(j), j.units).units
          return send(res, 200, { jobs: jobs.splitInto(j.id, pieces, { units }).map((c) => jobs.summary(c)) })
        } finally {
          splitting.delete(j.id)
        }
      } catch (err) {
        if (!err.status) syslog(`The parts of ${j.name}: ${err.message}`)
        return send(res, err.status ?? 500, { error: err.status || err.code === 'disk-full' ? err.message : 'The parts of this scan could not be told apart. It can still be built as one.' })
      }
    }
    // One STEP of the parts a scan was taken apart into, each where it lay (stepassembly.js): from the scan's own job or any part's.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/assembly$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      try {
        const a = assemblyOf(jobs, j)
        if (!a) return send(res, 404, { error: 'One STEP holds a scan’s parts once two of them are finished.' })
        res.writeHead(200, { 'Content-Type': 'application/step', 'Content-Disposition': attachment(`${safeName(a.name)}_assembly.step`), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
        return res.end(a.text, 'latin1')
      } catch (err) {
        return send(res, 500, { error: `One STEP of the parts could not be made: ${err.message}` })
      }
    }
    // What a part is to be, changed before its first run (jobs.setDetails): { description, tolerance, sprayMm, units,
    // checkAxes, scanFrame, purpose (cad, print or sheet), cleanPreset (a cleanup: a preset's name, '' for by hand) },
    // and the part's own fields (partfields.js: partNumber, revision, customer, note); only those named.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/details$/)
    if (mm && m === 'POST') {
      try {
        const b = await readJson(req)
        const patch = {}
        for (const k of ['description', 'tolerance', 'sprayMm', 'units', 'checkAxes', 'scanFrame', 'purpose', 'material', ...OWN_FIELDS]) if (Object.hasOwn(b ?? {}, k)) patch[k] = b[k]
        if (Object.hasOwn(b ?? {}, 'cleanPreset')) {
          const name = typeof b.cleanPreset === 'string' ? b.cleanPreset.trim() : ''
          patch.cleanPreset = name ? cleanPresetNamed(settings.get().cleaning?.presets, name) : null
          if (name && !patch.cleanPreset) return send(res, 400, { error: `No cleanup preset named "${name.slice(0, 60)}".` })
        }
        return send(res, 200, jobs.summary(jobs.setDetails(mm[1], patch)))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message })
      }
    }
    // A cleanup (cloud/cleanjobs.js, CLEANUP.md K1, K3; docs/api/http.md): its list of steps and what they leave.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/clean(?:\/(steps|undo|redo|lists|scans|points|select|analyse|tidy|mesh|meshsteps|remesh|model|align|poses|gaps|ai|pictures|preset|report|snap|madeup|texture|findings|split|moved|slice|bodies|stop)(?:\/([^/]+))?)?$/)
    if (mm) {
      const [, id, part, sub] = mm
      try {
        if (!part && m === 'GET') return send(res, 200, cleaning.view(id))
        // What the page no longer waits for is not worked out further.
        const gone = new AbortController()
        res.once('close', () => gone.abort())
        // What was asked of it and is not done yet, stopped (AUDIT-2026-11-30 C1).
        if (part === 'stop' && !sub && m === 'POST') return send(res, 200, cleaning.stop(id))
        if (part === 'points' && m === 'GET') {
          const q = url.searchParams
          const box = q.has('min') && q.has('max') ? { min: q.get('min').split(',').map(Number), max: q.get('max').split(',').map(Number) } : null
          const body = packPoints(await cleaning.points(id, { max: q.get('max_points') ?? undefined, box, before: q.has('before'), list: q.get('list'), signal: gone.signal }))
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
          return res.end(body)
        }
        if (part === 'select' && m === 'POST') {
          const b = await readJson(req, SELECTION_BYTES)
          if (b.prepare === true) return send(res, 200, { prepared: await cleaning.prepareSelect(id, b.by) })
          const r = await cleaning.select(id, b.selection, b.first, b.box ?? null, { signal: gone.signal })
          return send(res, 200, { count: r.count, total: r.total, size: r.size ?? null, first: Buffer.from(r.first.buffer, r.first.byteOffset, r.first.length).toString('base64') })
        }
        if (part === 'steps' && !sub && m === 'POST') {
          const b = await readJson(req, SELECTION_BYTES)
          return send(res, 200, await cleaning.addStep(id, { op: String(b.op ?? ''), params: b.params, by: b.by === 'ai' ? 'ai' : 'person', before: b.before ?? null }))
        }
        if (part === 'steps' && sub && m === 'PATCH') {
          const b = await readJson(req, SELECTION_BYTES)
          if (b.move) return send(res, 200, await cleaning.moveStep(id, sub, b.before ?? null))
          return send(res, 200, await cleaning.changeStep(id, sub, { enabled: b.enabled, params: b.params }))
        }
        if (part === 'steps' && sub && m === 'DELETE') return send(res, 200, await cleaning.removeStep(id, sub))
        if (part === 'analyse' && sub && m === 'POST') {
          const b = await readJson(req)
          const r = await cleaning.analyse(id, sub, { first: b.first, box: b.box ?? null, sizes: b.sizes, find: b.find, listed: b.listed === true, signal: gone.signal })
          if (r.first instanceof Uint16Array) return send(res, 200, { ...r, first: Buffer.from(r.first.buffer, r.first.byteOffset, r.first.byteLength).toString('base64') })
          return send(res, 200, r)
        }
        if (part === 'tidy' && m === 'POST') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.tidy(id, { preset: typeof b.preset === 'string' && b.preset ? b.preset : null }))
        }
        // What of the mesh is made up rather than scanned (CLEANUP.md K48): a byte a triangle of its STL.
        if (part === 'madeup' && m === 'GET') {
          const body = cleaning.madeUp(id)
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
          return res.end(body)
        }
        // The mesh's texture for the view (CLEANUP.md K63): its UVs, a corner at a time in its STL's order, and its picture.
        if (part === 'texture' && m === 'GET') {
          const body = cleaning.texture(id, sub)
          if (!body) return send(res, 404, { error: 'The mesh last made has no texture.' })
          res.writeHead(200, { 'Content-Type': sub === 'uv' ? 'application/octet-stream' : 'image/png', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
          return res.end(body)
        }
        // Where a pick should land (CLEANUP.md K26).
        if (part === 'snap' && m === 'POST') return send(res, 200, { snap: await cleaning.snap(id, (await readJson(req)).point) })
        // The report as it stands (CLEANUP.md K22): the page to print, or ?json for its data.
        if (part === 'report' && m === 'GET') {
          const r = cleaning.report(id)
          if (url.searchParams.has('json')) return send(res, 200, r.json)
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" })
          return res.end(r.html)
        }
        // The list as it stands kept as a cleanup preset of yours (CLEANUP.md K38).
        if (part === 'preset' && m === 'POST') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.savePreset(id, { name: b.name, scanner: b.scanner ?? '', fuseMm: b.fuseMm ?? null }))
        }
        // The mesh (CLEANUP.md phase 2): how it is made and written, its own steps, made again.
        if (part === 'mesh' && m === 'POST') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.meshSettings(id, { method: b.method, quality: b.quality, detail: b.detail, size: b.size, holes: b.holes, triangles: b.triangles, spikes: b.spikes, even: b.even, otherSide: b.otherSide, texture: b.texture, brightness: b.brightness, contrast: b.contrast, formats: b.formats, cloudFormats: b.cloudFormats, wanted: b.wanted, defaults: b.defaults === true, preset: typeof b.preset === 'string' && b.preset ? b.preset : null, fillHolesMm: Number(settings.get().pipeline?.fillHolesUnderMm) || 8 }))
        }
        if (part === 'remesh' && m === 'POST') return send(res, 200, await cleaning.remesh(id))
        // Aligning (CLEANUP.md phase 3): a proposal, then the poses kept; the gaps between the scans for the view.
        if (part === 'align' && m === 'POST') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.align(id, { how: b.how, which: b.which ?? null, move: b.move, onto: b.onto, pairs: b.pairs, from: b.from, to: b.to, fine: b.fine, sizes: b.sizes }))
        }
        if (part === 'poses' && m === 'POST') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.setPoses(id, b.poses))
        }
        // What the one click was unsure of (cloud/findings.js, CLEANUP.md K81): the list, the points it is about, an answer.
        if (part === 'findings' && !sub && m === 'GET') return send(res, 200, { findings: cleaning.findings(id) })
        if (part === 'findings' && sub === 'points' && m === 'GET') {
          const body = packPoints(cleaning.findings(id, { points: true }))
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
          return res.end(body)
        }
        if (part === 'findings' && sub && m === 'POST') return send(res, 200, await cleaning.answer(id, decodePart(sub), (await readJson(req)).answer ?? null))
        // And how far the cleanup moved them, or with sub 'mesh', the mesh off them (K84).
        if ((part === 'gaps' || part === 'moved') && m === 'GET') {
          const q = url.searchParams
          const box = q.has('min') && q.has('max') ? { min: q.get('min').split(',').map(Number), max: q.get('max').split(',').map(Number) } : null
          const r = await cleaning[part](id, { first: q.get('max_points') ?? undefined, box, mesh: sub === 'mesh' })
          return send(res, 200, { ...r, values: Buffer.from(r.values.buffer, r.values.byteOffset, r.values.byteLength).toString('base64') })
        }
        // The slab at the cutting plane, laid flat (K87).
        if (part === 'slice' && !sub && m === 'GET') {
          const three = (k) => (url.searchParams.get(k) ?? '').split(',').map(Number)
          const { flat, scan, ...r } = await cleaning.slice(id, { point: three('point'), normal: three('normal'), thick: url.searchParams.get('thick') })
          const text = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
          return send(res, 200, { ...r, flat: text(flat), scan: text(scan) })
        }
        // The AI model's help (CLEANUP.md phase 4): what it can do, its proposals, the assistant, pictures for an agent.
        if (part === 'ai' && !sub && m === 'GET') return send(res, 200, cleaning.aiStatus())
        if (part === 'ai' && sub && m === 'POST') {
          const b = await readJson(req)
          if (sub === 'pieces') return send(res, 200, await cleaning.aiPieces(id))
          if (sub === 'words') return send(res, 200, await cleaning.aiWords(id, b.text))
          if (sub === 'look') return send(res, 200, await cleaning.aiLook(id))
          if (sub === 'assist') return send(res, 200, await cleaning.aiAssist(id, String(b.ask ?? '')))
          if (sub === 'apply') return send(res, 200, await cleaning.aiApply(id, b.steps))
          return send(res, 404, { error: 'AI help: pieces, words, look, assist or apply.' })
        }
        if (part === 'pictures' && m === 'GET') {
          const q = url.searchParams
          const focus = q.has('min') && q.has('max') ? { min: q.get('min').split(',').map(Number), max: q.get('max').split(',').map(Number) } : null
          return send(res, 200, await cleaning.pictures(id, focus))
        }
        // Send to Scan to CAD: a new part from the cleaned mesh, started for its STEP.
        if (part === 'model' && m === 'POST') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.modelIt(id, { purpose: String(b.purpose ?? 'cad') }))
        }
        if (part === 'meshsteps' && !sub && m === 'POST') {
          const b = await readJson(req, SELECTION_BYTES)
          return send(res, 200, await cleaning.addStep(id, { op: String(b.op ?? ''), params: b.params, by: b.by === 'ai' ? 'ai' : 'person', before: b.before ?? null, list: 'mesh' }))
        }
        if (part === 'meshsteps' && sub && m === 'PATCH') {
          const b = await readJson(req, SELECTION_BYTES)
          if (b.move) return send(res, 200, await cleaning.moveStep(id, sub, b.before ?? null, 'mesh'))
          return send(res, 200, await cleaning.changeStep(id, sub, { enabled: b.enabled, params: b.params }, 'mesh'))
        }
        if (part === 'meshsteps' && sub && m === 'DELETE') return send(res, 200, await cleaning.removeStep(id, sub, 'mesh'))
        // A body to cut away or join (CLEANUP.md K90), kept with the cleanup under its file's name.
        if (part === 'bodies' && sub && m === 'PUT') {
          const target = cleaning.bodyPath(id, decodePart(sub))
          if ((await receiveUpload(req, res, target, `${target}.part`, Math.min(maxUpload, 64 * 1024 * 1024))) === null) return
          return send(res, 200, { name: path.basename(target) })
        }
        if (part === 'undo' && m === 'POST') return send(res, 200, await cleaning.undo(id))
        if (part === 'redo' && m === 'POST') return send(res, 200, await cleaning.redo(id))
        if (part === 'lists' && !sub && m === 'POST') return send(res, 200, await cleaning.saveList(id, (await readJson(req)).name))
        if (part === 'lists' && sub && m === 'POST') return send(res, 200, await cleaning.useList(id, decodePart(sub)))
        if (part === 'lists' && sub && m === 'DELETE') return send(res, 200, await cleaning.forgetList(id, decodePart(sub)))
        if (part === 'scans' && sub && /^\d+$/.test(sub) && m === 'PATCH') {
          const b = await readJson(req)
          return send(res, 200, await cleaning.changeScan(id, Number(sub), { visible: b.visible, locked: b.locked, name: b.name }))
        }
        // A scan added to the cleanup, its file sent before (CLEANUP.md K82), or one taken out had back; taken out.
        if (part === 'scans' && !sub && m === 'POST') {
          const { back } = await readJson(req)
          return send(res, 200, await (Number.isInteger(back) ? cleaning.putBackScan(id, back) : cleaning.addScans(id)))
        }
        // One scan of the cleaned ones, a PLY to save; a selection split off as a scan, or as a cleanup, of its own (K88).
        if (part === 'scans' && sub && /^\d+$/.test(sub) && m === 'GET') {
          const { name, file } = await cleaning.scanPly(id, Number(sub))
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Content-Disposition': attachment(name), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
          res.once('close', () => fs.rm(file, { force: true }, () => {}))
          return fs.createReadStream(file).pipe(res)
        }
        if (part === 'split' && !sub && m === 'POST') {
          const b = await readJson(req, SELECTION_BYTES)
          return send(res, 200, await (b.to === 'cleanup' ? cleaning.splitToCleanup(id, b) : cleaning.splitOff(id, b)))
        }
        if (part === 'scans' && sub && /^\d+$/.test(sub) && m === 'DELETE') return send(res, 200, await cleaning.takeOutScan(id, Number(sub)))
      } catch (err) {
        return send(res, err.status ?? (err.code === 'ENOENT' ? 409 : 400), { error: err.code === 'ENOENT' ? 'Its scans are not read yet: run it first.' : err.message })
      }
    }
    // The scan's points to brush over (marks.js), with what is marked so far: bytes (public/marks.js unpackPoints).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/mark-points$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      let view = null
      try {
        if (j.frame) view = await markViewApart(jobs.dirOf(j.id), j.frame)
        else if (jobs.canLook(j)) {
          // Before any run (look.js): the points of the file itself, where the brush's marks can be bound to it.
          const facts = await lookOf(j)
          const now = jobs.get(j.id) ?? j
          const frame = jobs.frameFor(now)
          const scan = lookScans(path.join(jobs.dirOf(j.id), 'input'), now).scans[0]
          if (frame && scan && lookTools(facts, { cleanedFirst: jobs.cleanedFirst(now), units: lookUnits(facts, now.units).units, purpose: now.purpose }).brush) view = await lookMarkViewApart(jobs.dirOf(j.id), scan, frame)
        }
      } catch (err) {
        syslog(`Points to mark: ${err.message}`)
        return send(res, 500, { error: 'The scan’s points could not be read.' })
      }
      if (!view) return send(res, 404, { error: 'The scan’s points are not kept for this part: run it again, then mark them.' })
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': view.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      return res.end(view)
    }
    // Hints on the scan (hints.js): POST one placed in the 3D view, DELETE one by its id.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/hints(?:\/([\w-]+))?$/)
    if (mm && ((m === 'POST' && !mm[2]) || (m === 'DELETE' && mm[2]))) {
      try {
        if (m === 'POST') jobs.addHint(mm[1], await readJson(req))
        else jobs.removeHint(mm[1], mm[2])
        return send(res, 200, jobs.summary(jobs.get(mm[1])))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // Caliper readings (caliper.js): POST one measured in the 3D view with what the calipers read, DELETE one by its id.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/calipers(?:\/([\w-]+))?$/)
    if (mm && ((m === 'POST' && !mm[2]) || (m === 'DELETE' && mm[2]))) {
      try {
        if (m === 'POST') jobs.addCaliper(mm[1], await readJson(req))
        else jobs.removeCaliper(mm[1], mm[2])
        return send(res, 200, jobs.summary(jobs.get(mm[1])))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    if (await agentRoutes({ req, res, p, m, send, readJson, agents, waiting: agentJob, broadcast })) return
    if (await photoRoutes({ req, res, p, m, url, send, readJson, jobs, headers: outFileHeaders })) return
    if (await planRoutes({ req, res, p, m, url, send, readJson, receiveUpload, plans, runs: planRuns, jobs, maxUpload })) return
    if (await measureRoutes({ req, res, p, m, send, readJson, measuring })) return
    if (await stepRoutes({ req, res, p, m, send, sendFile, readJson, jobs, studio, fileName: safeName, schema: () => settings.get().pipeline.stepSchema, conflicts: STUDIO_CONFLICTS })) return
    // The part built again with another model, as a new job beside it (jobs.runAgain): { provider, model }, provider 'none' for the built-in route.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/again$/)
    if (mm && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, jobs.summary(jobs.runAgain(mm[1], { provider: String(b.provider ?? ''), model: typeof b.model === 'string' ? b.model : '' })))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // A part's versions (versions.js): the list, back to one, two side by side, a version's picture or STEP, and what the
    // two live views draw of it (its facts, its STL, the readings on it).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/versions(?:\/(now|\d{1,6}|compare)(?:\/(back|picture|step|side|stl|reference))?)?$/)
    if (mm) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const dir = jobs.dirOf(j.id)
      const which = (x) => (x === 'now' ? 'now' : /^\d{1,6}$/.test(x ?? '') ? Number(x) : null)
      if (!mm[2] && m === 'GET') return send(res, 200, jobs.versions(j.id))
      if (mm[2] === 'compare' && !mm[3] && m === 'GET') {
        const [a, b] = ['a', 'b'].map((k) => which(url.searchParams.get(k))).map((n) => (n === null ? null : versionFacts(dir, j, n)))
        return a && b ? send(res, 200, compareRuns(a, b)) : send(res, 404, { error: 'This version is not kept any more.' })
      }
      const n = which(mm[2])
      if (n !== null && mm[3] === 'back' && m === 'POST') {
        // Put back now, it would be replaced by Studio's "Update the part", and what is open there is no longer the part.
        if (studio.state()?.job === j.id) return send(res, 409, { error: 'This part is open in Studio: update it or discard its changes there first, then go back to an earlier version.', code: 'busy' })
        try {
          if (n === 'now') throw new Error('The part is as it is now.')
          return send(res, 200, jobs.summary(jobs.toVersion(j.id, n)))
        } catch (err) {
          return send(res, 400, { error: err.message })
        }
      }
      if (n !== null && ['side', 'stl', 'reference'].includes(mm[3]) && m === 'GET') {
        const side = versionSide(dir, j, n)
        if (!side) return send(res, 404, { error: 'This version is not kept any more.' })
        if (mm[3] === 'side') return side.files.stl ? send(res, 200, side.facts) : send(res, 404, { error: 'This version has no STL file to show.' })
        const file = side.files[mm[3]]
        if (!file) return send(res, 404, { error: 'Not there.' })
        const packed = mm[3] === 'reference' ? packReadings(readDeviationPly(file), { max: 600000, flip: true }) : null
        const body = packed ? Buffer.from(packed.buffer) : fs.readFileSync(file)
        res.writeHead(200, { 'Content-Type': packed ? 'application/octet-stream' : 'model/stl', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
        return res.end(body)
      }
      if (n !== null && (mm[3] === 'picture' || mm[3] === 'step') && m === 'GET') {
        const file = versionFile(dir, n, mm[3])
        if (!file) return send(res, 404, { error: 'Not there.' })
        const body = fs.readFileSync(file)
        const { name, ext } = path.parse(file)
        res.writeHead(200, {
          'Content-Type': mm[3] === 'picture' ? 'image/png' : 'application/octet-stream',
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          ...(mm[3] === 'step' ? { 'Content-Disposition': attachment(n === 'now' ? `${name}${ext}` : `${name}_v${n}${ext}`) } : {}),
        })
        return res.end(body)
      }
      return send(res, 404, { error: 'Not there.' })
    }
    // Two runs side by side (compare.js): their score, deviation, cost and time.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/compare\/([\w-]+)$/)
    if (mm && m === 'GET') {
      const facts = []
      for (const id of [mm[1], mm[2]]) {
        const j = jobs.get(id)
        if (!j) return send(res, 404, { error: 'No such job' })
        let result = null
        try {
          result = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(id), 'result.json'), 'utf8'))
        } catch {
          /* not finished */
        }
        facts.push(runFacts(j, result))
      }
      return send(res, 200, compareRuns(facts[0], facts[1]))
    }
    // Run a job again with its file read in other units: { units: "in" }.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/units$/)
    if (mm && m === 'POST') {
      try {
        return send(res, 200, jobs.summary(jobs.rerunInUnits(mm[1], String((await readJson(req)).units))))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code })
      }
    }
    // A section of the part over the scan (sections.js), as a picture or a DXF for CAD.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/sections\/(XY|XZ|YZ)\/(\d+)\.(svg|dxf)$/)
    if (mm && m === 'GET') {
      let list
      try {
        list = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(mm[1]), 'sections.json'), 'utf8'))
      } catch {
        return send(res, 404, { error: 'This part has no sections.' })
      }
      const s = list.find((x) => x.plane === mm[2] && x.level === Number(mm[3]))
      if (!s) return send(res, 404, { error: 'No such section.' })
      const job = jobs.get(mm[1])
      const body = mm[4] === 'svg' ? sectionSvg(s, { width: 900, sizes: sizesOf(settings.get()) }) : sectionDxf(s)
      const name = `${safeName(job?.name ?? 'part')}_section-${s.plane}-${s.level}.dxf`
      res.writeHead(200, { 'Content-Type': mm[4] === 'svg' ? 'image/svg+xml' : 'application/dxf', ...outFileHeaders(`section.${mm[4]}`), ...(mm[4] === 'dxf' ? { 'Content-Disposition': attachment(name) } : {}) })
      return res.end(body)
    }
    // The queue (jobs.js): GET its state; POST { paused } to hold or release it, { runAt: "HH:MM" } to hold it until then.
    if (p === '/api/queue' && (m === 'GET' || m === 'POST')) {
      try {
        return send(res, 200, m === 'GET' ? jobs.queueState() : jobs.setQueue(await readJson(req)))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // A job waiting in the queue moved: { id, to: "up" | "down" | "top" | "bottom" | position (1 is next) }.
    if (p === '/api/queue/move' && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, jobs.move(String(b.id), b.to))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // The person's OK for parts that wait because a paid AI model would build them and nobody pressed for it (jobs.js
    // allow): { ids (all that wait, left out), models: the ones named to them, route: 'builtin' to pay none }.
    if (p === '/api/queue/allow' && m === 'POST') {
      try {
        const b = await readJson(req)
        const list = (x) => (Array.isArray(x) ? x.map(String) : null)
        // Not taken for "all of them": the OK is for the parts named.
        if (b.ids != null && !list(b.ids)) throw new Error('Say ids: a list of job ids, or leave it out for all that wait.')
        const gone = jobs.allow(list(b.ids), { route: b.route ?? 'model', models: list(b.models) ?? [] })
        return send(res, 200, { jobs: gone.map((j) => jobs.summary(j)), queue: jobs.queueState() })
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, ...(err.code ? { code: err.code } : {}) })
      }
    }
    // Old parts' working files to the trash (jobs.js cleanJobs): { days, transcripts, pictures, checkpoints, readings, inputs, dryRun },
    // each left out taken from the settings' clean-up rules.
    if (p === '/api/cleanup' && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, jobs.cleanup(b, { dryRun: b.dryRun === true }))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // The disk the parts use (storage.js), for Settings → Storage: each part by size, what the clean-up rules could take, the trash, the space left.
    // What the engine refused or could not build in Studio, over all the parts (studiorefusals.js, PARITY.md X2); ?format=csv as a file.
    if (p === '/api/refusals' && m === 'GET') {
      const parts = jobs.list().map((j) => ({ id: j.id, name: j.name, dir: jobs.dirOf(j.id) }))
      if (url.searchParams.get('format') !== 'csv') return send(res, 200, refusalsReport(parts))
      const body = Buffer.from(`\ufeff${refusalsCsv(parts)}`)
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': attachment('refusals.csv'), 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // The trash (forgood.js): what it holds, and the entries named deleted for good, with the engine's recovery copies.
    if (p === '/api/trash' && m === 'GET') return send(res, 200, { entries: trashEntries(jobs.dir, { nameOf: (id) => jobs.get(id)?.name ?? null }) })
    if (p === '/api/trash/delete' && m === 'POST') {
      try {
        const gone = deleteForGood(jobs.dir, (await readJson(req)).ids)
        syslog(`Deleted for good: ${gone.length} ${gone.length === 1 ? 'entry' : 'entries'} of the trash`)
        return send(res, 200, { gone, copies: await engineCopies.forgetNow() })
      } catch (err) {
        return send(res, err.status ?? 500, { error: err.message })
      }
    }
    if (p === '/api/storage' && m === 'GET') return send(res, 200, storageReport(jobs.dir, { jobs: [...jobs.jobs.values()] }))
    // Pause the run under way at its next safe point, its checkpoint kept (jobs.pause); /resume picks it up.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/pause$/)
    if (mm && m === 'POST') {
      try {
        return send(res, 200, jobs.summary(jobs.pause(mm[1])))
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // Pick up what the app's stopping cut short: a run from its checkpoint, a change in its words (jobs.resume).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/resume$/)
    if (mm && m === 'POST') {
      try {
        return send(res, 200, jobs.summary(jobs.resume(mm[1])))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code })
      }
    }
    // The person's own AI agent over the app's MCP server (external.js, bin/scan2cad-mcp.mjs): the jobs waiting for
    // one; a job's session (its brief once the scan is prepared); and one of the agent's calls — banana, banana_batch,
    // banana_tools or finish — run on the engine for the job, its files kept to the job's folder.
    if (p === '/api/agent' && m === 'GET') {
      // And the jobs started for an agent whose scan is still queued or being prepared: scan2cad_join waits for them.
      // (Past modelling — checked, reviewed, exported — a job no longer wants one.)
      const open = agentSessions().map((a) => ({ ...a, request: requestFor(a.job) }))
      const held = new Set(open.map((x) => x.job))
      const past = new Set(['model', 'edit', 'instruction', 'revert', 'review', 'export', 'verify', 'report'])
      const coming = jobs
        .list()
        .filter((j) => j.llm?.provider === 'external' && ['queued', 'running', 'waiting'].includes(j.status) && !held.has(j.id) && !past.has(j.stage))
        .map((j) => ({ job: j.id, name: j.name, status: j.status, stage: j.stage ?? null, created: j.created }))
      return send(res, 200, { sessions: open, coming, held: jobs.engineHeld?.() ?? null, openers: agents.openers() })
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/agent$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const ses = agentSession(j.id)
      // A change in Studio is taken up with its brief; one that is over says how it ended.
      ses?.take()
      return send(res, 200, ses ? { open: true, brief: ses.brief, pictures: ses.pictures ?? [], calls: ses.calls, since: new Date(ses.since).toISOString(), ...(ses.studio ? { studio: true, change: ses.change } : {}) } : { open: false, status: j.status, stage: j.stage ?? null, external: j.llm?.provider === 'external', over: agentFarewell(j.id), held: j.status === 'queued' ? (jobs.engineHeld?.() ?? null) : null })
    }
    if (mm && m === 'POST') {
      const ses = agentSession(mm[1])
      if (!ses) return send(res, 409, { error: jobs.get(mm[1]) ? agentFarewell(mm[1]) ?? 'This job is not waiting for an AI agent: it was not started for one, its scan is still being prepared, or it has finished.' : 'No such job' })
      const b = await readJson(req, 8e6)
      try {
        const who = clientOf(b.by)
        if (who?.id) agents.heard(who.id)
        return send(res, 200, await ses.call(String(b.name ?? ''), b.args && typeof b.args === 'object' ? b.args : {}, who?.name ?? null))
      } catch (err) {
        // A change in Studio that ended under the call: how, in words the agent can act on.
        const over = agentFarewell(mm[1])
        if (over) return send(res, 409, { error: over })
        return send(res, err.code === 'cancelled' ? 409 : 500, { error: err.code === 'cancelled' ? 'The run was cancelled or paused in the app.' : err.message })
      }
    }
    // The person's word on the page (ROADMAP D10): "leave", go on without the agent; "take", a part whose run had no
    // model to call given to their agent.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/agent\/(leave|take)$/)
    if (mm && m === 'POST') {
      try {
        if (mm[2] === 'take') return send(res, 200, jobs.summary(jobs.forAgent(mm[1])))
        if (!agentSession(mm[1])?.leave()) return send(res, 409, { error: agentSession(mm[1]) ? 'Your AI agent is at a step just now: try again in a moment.' : 'This part does not wait for an AI agent.' })
        return send(res, 200, { ok: true })
      } catch (err) {
        return send(res, err.status ?? 409, { error: err.message, code: err.code })
      }
    }
    // A scan added to a part already built (addscan.js, ROADMAP.md B8): its file sent, then added.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/scans\/([^/]+)$/)
    if (mm && m === 'PUT') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const name = path.basename(jobs.inputPath(j.id, decodePart(mm[2])))
      const can = addable(name)
      if (!can.ok) return send(res, 415, { error: can.why })
      if (!j.result) return send(res, 409, { error: 'Only a finished part takes another scan.' })
      const size = Number(req.headers['content-length'] || 0)
      if (size > maxUpload) return send(res, 413, { error: 'File too large' })
      checkRoom(jobs.dirOf(j.id), 3 * size, { what: 'another scan of this part' })
      const added = crypto.randomBytes(4).toString('hex')
      const dir = path.join(jobs.dirOf(j.id), ADDED, added)
      fs.mkdirSync(dir, { recursive: true })
      const got = await receiveUpload(req, res, path.join(dir, name), path.join(dir, '.upload.part'), maxUpload)
      if (got === null) return fs.rmSync(dir, { recursive: true, force: true })
      return send(res, 200, { ok: true, id: added, file: name, size: got })
    }
    // One that could not be placed (jobs.js refusedScan), to place it by hand: GET what it is (as /look does); /shape,
    // what the page draws of it; DELETE: it is left out, its file gone.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/scans\/([a-f0-9]{8})(?:\/(look|shape))?$/)
    if (mm && ((m === 'GET' && mm[3]) || (m === 'DELETE' && !mm[3]))) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const r = j.refusedScan
      if (r?.id !== mm[2]) return send(res, 404, { error: 'That scan is not waiting to be placed.' })
      if (m === 'DELETE') {
        try {
          return send(res, 200, jobs.summary(jobs.leaveScan(j.id, r.id)))
        } catch (err) {
          return send(res, err.status ?? 409, { error: err.message })
        }
      }
      const inputDir = path.join(jobs.dirOf(j.id), ADDED, r.id)
      const dir = path.join(inputDir, 'look')
      let facts = keptLook(dir, inputDir, { inspect: false })
      if (!facts) {
        fs.mkdirSync(dir, { recursive: true })
        if (!looking.has(r.id)) looking.set(r.id, lookApart({ dir, inputDir, job: { inspect: false } }).finally(() => looking.delete(r.id)))
        try {
          facts = await looking.get(r.id)
        } catch (err) {
          syslog(`The scan to place on ${j.name}: ${err.message}`)
          return send(res, 500, { error: 'The scan could not be read to show it.' })
        }
      }
      if (mm[3] === 'look') return send(res, 200, { id: r.id, file: r.file, kind: facts.kind, shown: facts.shown, origin: facts.origin, mmPer: MM_PER[lookUnits(facts, r.units).units] ?? 1 })
      const f = path.join(dir, LOOK_SHAPE)
      if (!facts.shown || !fs.existsSync(f)) return send(res, 404, { error: 'Nothing of this scan can be drawn.' })
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      return fs.createReadStream(f).pipe(res)
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/scans$/)
    if (mm && m === 'POST') {
      if (studio.state()?.job === mm[1]) return send(res, 409, { error: 'This part is open in Studio: update it or discard its changes there first.', code: 'busy' })
      try {
        return send(res, 200, jobs.summary(jobs.addScan(mm[1], await readJson(req))))
      } catch (err) {
        return send(res, err.status ?? 409, { error: err.message, code: err.code })
      }
    }
    // A part scanned in pieces: pairs of points that place each piece on the first (CLEANUP.md K31), for its next run.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/pieces$/)
    if (mm && m === 'POST') {
      try {
        const b = await readJson(req)
        return send(res, 200, jobs.summary(jobs.setPiecePairs(mm[1], b.pairs ?? null)))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message })
      }
    }
    // Its pieces opened in a cleanup to be placed by hand (CLEANUP.md K54); and from that cleanup, the places kept as the
    // part's pairs.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/pieces\/place$/)
    if (mm && m === 'POST') {
      try {
        return send(res, 200, jobs.summary(jobs.placePieces(mm[1])))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message })
      }
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/clean\/pieces$/)
    if (mm && m === 'POST') {
      try {
        return send(res, 200, jobs.piecesToPart(mm[1]))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message })
      }
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/(start|cancel)$/)
    if (mm && m === 'POST') {
      try {
        if (mm[2] === 'start') return send(res, 200, jobs.summary(jobs.start(mm[1], { asked: true })))
        jobs.cancel(mm[1])
        return send(res, 200, { ok: true })
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code })
      }
    }
    // What was sent to the AI model, in order and with sizes (AUDIT F9, transcript.js); the pictures come from /seen/.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/transcript$/)
    if (mm && m === 'GET') {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job.' })
      // ?download: the record itself, as the app wrote it, for the client to keep.
      if (url.searchParams.has('download')) {
        const f = path.join(jobs.dirOf(mm[1]), 'agent', 'transcript.jsonl')
        if (!fs.existsSync(f)) return send(res, 404, 'Not found')
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': attachment(`${mm[1]}-sent-to-the-model.jsonl`) })
        return fs.createReadStream(f).pipe(res)
      }
      return send(res, 200, readTranscript(jobs.dirOf(mm[1])))
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/out\/(.+)$/)
    if (mm && m === 'GET') {
      const dir = path.join(jobs.dirOf(mm[1]), 'out')
      const f = path.resolve(dir, decodePart(mm[2]))
      if (!f.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(f)) return send(res, 404, 'Not found')
      const download = url.searchParams.has('download')
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
        'Content-Length': fs.statSync(f).size,
        ...outFileHeaders(f),
        ...(download ? { 'Content-Disposition': attachment(path.basename(f)) } : {}),
      })
      return fs.createReadStream(f).pipe(res)
    }
    // The part's picture for the list (listpicture.js), made at the first look where there is none; ?t= is the page's, to
    // ask anew once it changed.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/picture$/)
    if (mm && m === 'GET') {
      const f = jobs.get(mm[1]) ? await cleaning.pictures.file(jobs.dirOf(mm[1])).catch(() => null) : null
      if (!f) return send(res, 404, { error: 'No picture of this part.' })
      const png = fs.readFileSync(f)
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': url.searchParams.has('t') ? 'private, max-age=86400' : 'no-store', ...outFileHeaders(f) })
      return res.end(png)
    }
    // A picture the model saw during its run (agent.js view-<time>-<n>.<ext>, photo-<n>.<ext>), shown in its line of the activity log (AUDIT U13).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/seen\/((?:view|photo)-[\w-]+\.(png|jpe?g|webp|gif))$/)
    if (mm && m === 'GET') {
      const f = path.join(jobs.dirOf(mm[1]), 'agent', mm[2])
      if (!jobs.get(mm[1]) || !fs.existsSync(f)) return send(res, 404, 'Not found')
      res.writeHead(200, { 'Content-Type': mm[3] === 'png' ? 'image/png' : mm[3].startsWith('j') ? 'image/jpeg' : `image/${mm[3]}`, 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'private, max-age=86400', ...outFileHeaders(f) })
      return fs.createReadStream(f).pipe(res)
    }
    // The part's feature tree (model.js), and changes to it: { edits } or
    // { revert: true }, checked against the tree before the job is queued.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/model$/)
    if (mm) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const dir = jobs.dirOf(j.id)
      const treeFile = path.join(dir, 'model.json')
      if (m === 'GET') {
        if (!fs.existsSync(treeFile)) return send(res, 404, { error: 'This part has no feature tree saved: run it again to get one.' })
        const { asBuilt } = projectFiles(dir, j.name)
        let edits = []
        try {
          edits = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')).edits ?? []
        } catch {
          /* no result */
        }
        return send(res, 200, { tree: withFrom(JSON.parse(fs.readFileSync(treeFile, 'utf8')), dir), edits, canRevert: fs.existsSync(asBuilt) && edits.length > 0 })
      }
      if (m === 'POST') {
        const b = await readJson(req)
        // Queued, it would wait for Studio, whose own "Update the part" would then be refused.
        if (studio.state()?.job === j.id) return send(res, 409, { error: 'This part is open in Studio: update it or discard its changes there first.', code: 'busy' })
        try {
          if (b.revert === true) return send(res, 200, jobs.summary(jobs.edit(j.id, { revert: true })))
          // One of the model's choices switched (finish.choices): its instruction, from the part's own result; back: built as it was first.
          let choice = null
          if (Number.isInteger(b.choice)) {
            let c = null
            try {
              c = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(j.id), 'result.json'), 'utf8')).agent?.finish?.choices?.[b.choice]
            } catch {
              /* no result */
            }
            if (!c?.instruction) throw new Error('No such choice for this part.')
            choice = { index: b.choice, back: b.back === true }
            b.instruction = choice.back ? `Change it back to how it was built first: ${c.built}.` : c.instruction
          }
          // A part the built-in route made, improved by the AI model from where it stands (pipeline.js improveInstruction).
          if (b.improve === true) {
            let r = null
            try {
              r = JSON.parse(fs.readFileSync(path.join(jobs.dirOf(j.id), 'result.json'), 'utf8'))
            } catch {
              /* no result */
            }
            if (r?.route !== 'profile') throw new Error('Only a part the built-in route made is improved this way: ask for a change instead.')
            b.instruction = improveInstruction(r)
            b.photos = (j.photos ?? []).filter((x) => !x.change).map((x) => x.id)
          }
          if (typeof b.instruction === 'string') {
            // A change in words, made by the AI model (pipeline.js runEdit).
            const instruction = b.instruction.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim()
            if (!instruction) throw new Error('Say what to change.')
            if (instruction.length > 2000) throw new Error('Keep the instruction under 2000 characters.')
            // The photos given with it, by their ids (photoroutes.js).
            const photos = photosFor(j.photos, Array.isArray(b.photos) ? b.photos.map(String) : []).map((x) => x.id)
            if (Array.isArray(b.photos) && b.photos.length > photos.length) throw new Error(b.photos.length > MAX_PHOTOS ? `Give ${MAX_PHOTOS} photos at most with a change.` : 'One of these photos is not kept with the part.')
            const cfg = settings.get()
            const local = Boolean(PROVIDERS[cfg.llm.provider]?.local)
            if (!cfg.pipeline.useLlm || !cfg.llm.model) throw new Error('No AI model is set up: choose one in Settings → AI model.')
            if (!local && PROVIDERS[cfg.llm.provider]?.needsKey !== false && !settings.keyFor(cfg.llm.provider)) throw new Error(`No API key for ${PROVIDERS[cfg.llm.provider]?.label ?? cfg.llm.provider}: add it in Settings → AI model.`)
            return send(res, 200, jobs.summary(jobs.edit(j.id, { instruction, ...(choice ? { choice } : {}), ...(photos.length ? { photos } : {}) }, { asked: true })))
          }
          if (!fs.existsSync(treeFile)) throw new Error('This part has no feature tree saved: run it again to get one.')
          planEdits(JSON.parse(fs.readFileSync(treeFile, 'utf8')), b.edits)
          // preview: tried first (ROADMAP C2), measured against the scan, nothing kept.
          return send(res, 200, jobs.summary(jobs.edit(j.id, b.preview === true ? { edits: b.edits, preview: true } : { edits: b.edits })))
        } catch (err) {
          return send(res, err.status ?? 400, { error: err.message, code: err.code })
        }
      }
    }
    // Edits under Features and in the sketch editor not yet sent, kept beside the part (unsent.js, STUDIO.md W54).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/unsent$/)
    if (mm && (m === 'GET' || m === 'PUT')) {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      const dir = jobs.dirOf(mm[1])
      if (m === 'GET') return send(res, 200, unsentOf(dir, { log: syslog }))
      const b = await readJson(req, 4e6)
      try {
        return send(res, 200, keepUnsent(dir, b, { log: syslog }))
      } catch (err) {
        return send(res, err.code === 'changed' ? 409 : 400, { error: err.message, code: err.code ?? null })
      }
    }
    // A finished part edited by hand in Banana Scan's own window: { action: open | take | discard }. Open holds the
    // queue (nothing else may use the engine meanwhile) and loads the part's project there; take saves the engine's
    // project at once, lets the queue go, and queues it to be measured and exported as a change (pipeline.js
    // runEdit fromEngine); discard lets the queue go, the part as it was.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/banana$/)
    if (mm && m === 'POST') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const b = await readJson(req)
      const release = () => {
        const was = engineEdit
        engineEdit = null
        if (was && !was.held) jobs.setQueue({ paused: false })
        jobs.engineFree()
      }
      try {
        if (b.action === 'open') {
          if (!['done', 'target_reached', 'not_done', 'changed'].includes(j.status)) throw new Error('Only a finished part can be opened in Banana Scan.')
          if (engineEdit && engineEdit.job !== j.id) throw new Error(`${jobs.get(engineEdit.job)?.name ?? 'Another part'} is open in Banana Scan: bring its changes back or discard them first.`)
          if (jobs.running) return send(res, 409, { error: 'A part is being built: open this one in Banana Scan when it has finished.' })
          if (studio.state()) return send(res, 409, { error: openInStudio() })
          const { project } = projectFiles(jobs.dirOf(j.id), j.name)
          if (!fs.existsSync(project)) throw new Error('This part has no Banana Scan project to open.')
          engineEdit = { job: j.id, held: jobs.queueState().paused === true, since: new Date().toISOString() }
          if (!engineEdit.held) jobs.setQueue({ paused: true })
          try {
            await live.stop()
            await engine.ensurePage()
            await engine.call('session_reset', { discard: true })
            await engine.call('project_load', { path: project, discard: true })
          } catch (err) {
            release()
            throw err
          }
          return send(res, 200, { ok: true, engineEdit })
        }
        if (engineEdit?.job !== j.id) throw new Error('This part is not open in Banana Scan.')
        if (b.action === 'take') {
          // Never the session of a job under way saved as this part (AUDIT-2026-11-30 J9).
          if (jobs.running) return send(res, 409, { error: 'A part is being built on the engine: its session is not this part. Open this part in Banana Scan again when it has finished.' })
          await engine.call('project_save', { path: path.join(jobs.dirOf(j.id), ENGINE_EDIT_FILE) })
          release()
          return send(res, 200, jobs.summary(jobs.edit(j.id, { fromEngine: true })))
        }
        if (b.action === 'discard') {
          release()
          return send(res, 200, { ok: true })
        }
        throw new Error('Say open, take or discard.')
      } catch (err) {
        return send(res, 400, { error: err.message })
      }
    }
    // A finished part sliced for a printer (ROADMAP D7): { slicer, machine, process, filament, plate, orient, copies, with } → what the slicer
    // made, kept in the part's folder; then sent: { slice, printer, start }; or saved: GET …/print/<slice>.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/print(?:\/(send|[0-9a-f]{8}))?$/)
    if (mm && (m === 'POST' || (m === 'GET' && mm[2] && mm[2] !== 'send'))) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const held = sliced.get(j.id)
      const gone = { error: 'That sliced job is no longer held: slice the part again.', code: 'again' }
      if (m === 'GET') {
        if (held?.id !== mm[2]) return send(res, 404, gone)
        if (url.searchParams.get('kind') === 'picture') {
          if (!held.files.picture) return send(res, 404, { error: 'This job was not drawn.' })
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' })
          return fs.createReadStream(held.files.picture).pipe(res)
        }
        const project = held.files.project && url.searchParams.get('kind') === 'project'
        const f = project ? held.files.project : held.files.gcode
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Content-Disposition': attachment(printName(held.base, project ? 'bambu' : 'gcode')), 'X-Content-Type-Options': 'nosniff' })
        return fs.createReadStream(f).pipe(res)
      }
      const b = await readJson(req)
      if (mm[2] === 'send') {
        const one = settings.printer(String(b.printer ?? ''))
        if (!one) return send(res, 404, { error: 'There is no such printer.' })
        if (!held || held.id !== b.slice || held.of.some((x) => partFile(jobs.get(x.id) ?? { id: x.id })?.print !== x.print)) return send(res, 409, gone)
        const file = PRINTER_KINDS[one.kind].takes === 'project' ? held.files.project : held.files.gcode
        if (!file) return send(res, 400, { error: `${one.name} takes a job sliced by Bambu Studio or OrcaSlicer.` })
        if (one.machine && held.machine !== one.machine) return send(res, 400, { error: `This was sliced for ${held.machine}, and ${one.name} is ${one.machine}: slice it again.`, code: 'again' })
        const ac = new AbortController()
        res.on('close', () => !res.writableEnded && ac.abort())
        const r = await sendToPrinter(one, settings.keyFor(`printer-${one.id}`), { file, base: held.base, start: b.start === true, signal: ac.signal })
        if (r.cert && !one.cert) settings.keepPrinterCert(one.id, r.cert)
        syslog(`${j.name}: sent to ${one.name} as ${r.name}${r.started ? ', and started' : ''}`)
        return send(res, 200, { name: r.name, started: r.started })
      }
      if (mm[2]) return send(res, 404, { error: 'Unknown API' })
      const part = partFile(j)
      if (!part) return send(res, 409, { error: 'The part has no 3MF or STL to print: switch one on in Settings › Pipeline and build it again.' })
      if (slicingNow.has(j.id)) return send(res, 409, { error: 'This part is being sliced now.' })
      // More on the same plate: of this part, and other finished ones, one of each.
      const copies = b.copies === undefined ? 1 : Number(b.copies)
      const ids = [...new Set((Array.isArray(b.with) ? b.with : []).map(String))].filter((id) => id !== j.id)
      if (!Number.isInteger(copies) || copies < 1 || copies + ids.length > MOST_PARTS) return send(res, 400, { error: `From 1 to ${MOST_PARTS} parts go on one plate.` })
      const more = ids.map((id) => ({ id, part: jobs.get(id) ? partFile(jobs.get(id)) : null }))
      const none = more.find((x) => !x.part)
      if (none) return send(res, 409, { error: `${jobs.get(none.id)?.name ?? 'One of the parts'} has no 3MF or STL to print.` })
      slicingNow.add(j.id)
      const ac = new AbortController()
      res.on('close', () => !res.writableEnded && ac.abort())
      try {
        const id = sliceId()
        sliced.delete(j.id)
        const made = await (await slicing()).slice({ slicer: String(b.slicer ?? ''), machine: String(b.machine ?? ''), process: String(b.process ?? ''), filament: String(b.filament ?? ''), plate: String(b.plate ?? ''), orient: b.orient === true, input: part.file, others: [...Array(copies - 1).fill(part.file), ...more.map((x) => x.part.file)], dir: printDir(jobs.dirOf(j.id)), signal: ac.signal })
        sliced.set(j.id, { id, ...made, of: [{ id: j.id, print: part.print }, ...more.map((x) => ({ id: x.id, print: x.part.print }))], base: `${path.basename(part.file).replace(/\.[^.]+$/, '')}${copies + more.length > 1 ? `_x${copies + more.length}` : ''}`, machine: String(b.machine) })
        syslog(`${j.name}: sliced for ${b.machine} (${b.process}, ${b.filament})`)
        return send(res, 200, { slice: id, minutes: made.minutes, grams: made.grams, layers: made.layers, height: made.height, bed: made.bed ?? null, warnings: made.warnings, project: Boolean(made.files.project), parts: copies + more.length, picture: Boolean(made.files.picture), supports: made.supports ?? null })
      } finally {
        slicingNow.delete(j.id)
      }
    }
    // A finished part's numbers tried live (live.js, ROADMAP C3): { action: start | try | stop, edits, seq, faces };
    // a sketch of it changed over the scan's cut (ROADMAP C4): { action: sketch, sketch, ops, seq, cut: { offset } }.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/live$/)
    if (mm && m === 'POST') {
      const b = await readJson(req)
      const id = mm[1]
      if (!jobs.get(id)) return send(res, 404, { error: 'No such job' })
      try {
        if (b.action === 'start') return send(res, 200, await live.start(id))
        if (b.action === 'try') return send(res, 200, await live.try(id, b.edits, b.seq, { faces: b.faces === true }))
        if (b.action === 'sketch') return send(res, 200, await live.sketch(id, b))
        if (b.action === 'stop') return send(res, 200, { ok: await live.stop(id) })
        throw new Error('Say start, try or stop.')
      } catch (err) {
        return send(res, ['ended', 'busy'].includes(err.code) ? 409 : 400, { error: err.message, code: err.code ?? null })
      }
    }
    // A live try's files: its shape, and its readings, x, y, z, d as float32 each as the kept part's are given (below).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/live\/(\d{1,9})\/(stl|scan|reference|faces)$/)
    if (mm && m === 'GET') {
      const f = jobs.get(mm[1]) ? live.file(mm[1], Number(mm[2]), mm[3]) : null
      if (!f) return send(res, 404, 'Not found')
      const body = fs.readFileSync(f)
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // A finished part worked on by hand in Studio's window (studio.js says what each answers, docs/api/http.md in full):
    // whether it is open, and { action: open | beat | undo | redo | reset | stop | sketch | keep | discard }; the engine's tools;
    // one of them run; the part built and read; and a shape's files, as a live try's are given.
    // A file for one of its tools to read (a STEP to import), put apart from the part's scans: a STEP among those is
    // the CAD part the next run would check the scan against instead of modelling.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/files\/([^/]+)$/)
    if (mm && m === 'PUT') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const name = decodePart(mm[2])
      if (!['step', 'stp'].includes(ext(name))) return send(res, 415, { error: `Not a STEP file: ${name}` })
      if (Number(req.headers['content-length'] || 0) > maxUpload) return send(res, 413, { error: 'File too large' })
      let target
      try {
        target = studio.uploadTo(j.id, path.basename(jobs.inputPath(j.id, name)))
      } catch (err) {
        return send(res, err.status ?? (STUDIO_CONFLICTS.has(err.code) ? 409 : 400), { error: err.message, code: err.code ?? null })
      }
      const size = await receiveUpload(req, res, target, path.join(jobs.dirOf(j.id), `.upload-${crypto.randomBytes(6).toString('hex')}.part`), maxUpload)
      if (size === null) return
      return send(res, 200, { ok: true, name: `${STUDIO_INPUT}/${path.basename(target)}`, size })
    }
    // A CAD part or another scan as a reference beside the part (studioref.js, PARITY.md X9): sent, and its triangles.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/reference\/([^/]+)$/)
    if (mm && (m === 'PUT' || (m === 'GET' && mm[2] === 'faces'))) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      if (m === 'GET') {
        const f = studio.referenceFile(j.id)
        if (!f) return send(res, 404, 'Not found')
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' })
        return void fs.createReadStream(f).on('error', () => res.destroy()).pipe(res)
      }
      const name = decodePart(mm[2])
      if (!REFERENCE_EXT.includes(ext(name))) return send(res, 415, { error: `A reference is a STEP file, or a scan with a surface: ${name}` })
      if (Number(req.headers['content-length'] || 0) > maxUpload) return send(res, 413, { error: 'File too large' })
      let target
      try {
        target = studio.uploadTo(j.id, `reference-${path.basename(jobs.inputPath(j.id, name))}`)
        if ((await receiveUpload(req, res, target, path.join(jobs.dirOf(j.id), `.upload-${crypto.randomBytes(6).toString('hex')}.part`), maxUpload)) === null) return
        return send(res, 200, { reference: await studio.setReference(j.id, target, path.basename(name)) })
      } catch (err) {
        return send(res, err.status ?? (STUDIO_CONFLICTS.has(err.code) ? 409 : 400), { error: err.message, code: err.code ?? null })
      } finally {
        if (target) fs.rmSync(target, { force: true })
      }
    }
    // The sizes a sketch was given that no scan said, from either window's editor (chosen.js): { sketch, chosen }.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/chosen$/)
    if (mm && m === 'POST') {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      try {
        noteChosen(jobs.dirOf(mm[1]), await readJson(req))
        return send(res, 200, { ok: true })
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code ?? null })
      }
    }
    // A change asked for in words there, and how it goes (studioask.js).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/ask$/)
    if (mm && (m === 'GET' || m === 'POST')) {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      try {
        if (m === 'POST') return send(res, 200, studioAsk.start(mm[1], await readJson(req)))
        return send(res, 200, studioAsk.view(mm[1], { seq: url.searchParams.has('seq') ? Number(url.searchParams.get('seq')) : null }))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code ?? null })
      }
    }
    // The groups of its History, kept beside the part (studiogroups.js).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/groups$/)
    if (mm && (m === 'GET' || m === 'POST')) {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      try {
        const dir = jobs.dirOf(mm[1])
        return send(res, 200, m === 'GET' ? { groups: readGroups(dir) } : writeGroups(dir, (await readJson(req)).groups))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code ?? null })
      }
    }
    // Its variants (variants.js): the table, and the files made of it, one by one or in one zip.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/variants(?:\/(zip|files\/([^/]+)))?$/)
    if (mm && (m === 'GET' || (m === 'POST' && !mm[2]))) {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      const dir = jobs.dirOf(j.id)
      try {
        if (m === 'POST') return send(res, 200, writeVariants(dir, (await readJson(req)).variants))
        if (!mm[2]) return send(res, 200, { variants: readVariants(dir), files: variantFiles(dir) })
        if (mm[2] === 'zip') {
          const only = url.searchParams.getAll('file')
          const files = variantFiles(dir).filter((f) => !only.length || only.includes(f.file)).map(({ file }) => ({ name: file, file: variantFile(dir, file) }))
          if (!files.length) return send(res, 404, { error: 'No variant has been made yet.' })
          return await sendZip(res, `${safeName(j.name)}_variants.zip`, files)
        }
        const f = variantFile(dir, decodePart(mm[3]))
        if (!f) return send(res, 404, { error: 'No such file' })
        return sendFile(res, path.basename(f), 'application/octet-stream', fs.readFileSync(f))
      } catch (err) {
        return send(res, err.status ?? 400, { error: err.message, code: err.code ?? null })
      }
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio(?:\/(tools|call|together|variant|before|shape|body|scan|mesh|regions|trust|readings|views|reference))?$/)
    if (mm && (m === 'GET' || m === 'POST')) {
      const [, id, part] = mm
      if (!jobs.get(id)) return send(res, 404, { error: 'No such job' })
      try {
        if (m === 'GET' && !part) return send(res, 200, studio.view(id))
        if (m === 'GET' && part === 'tools') return send(res, 200, studio.tools())
        if (m === 'GET' && part === 'views') return send(res, 200, { views: readViews(jobs.dirOf(id)) })
        if (m === 'GET' && part === 'reference') return send(res, 200, { reference: studio.reference(id) })
        if (m === 'GET' && part === 'regions') return send(res, 200, { regions: studio.regions(id) })
        if (m === 'GET') return send(res, 404, { error: 'Unknown API' })
        // A sketch's pieces make a long call: as much room as an agent's has.
        const b = await readJson(req, part === 'call' ? 8e6 : ['regions', 'mesh'].includes(part) ? MOST_REGION_BYTES : 1e6)
        // While the AI model works there, the person's own changes wait; Stop stops it as well.
        if (b.action === 'stop') studioAsk.stop(id)
        else if (b.action === 'beat') studioAsk.seen(id)
        else if (['undo', 'redo', 'reset', 'sketch', 'keep'].includes(b.action) || part === 'together' || part === 'variant' || part === 'before' || (part === 'mesh' && b.edit && b.preview !== true) || (part === 'call' && studio.changes(b.tool, b.args))) studioAsk.hold(id)
        if (part === 'call') return send(res, 200, await studio.call(id, b.tool, b.args ?? {}, { step: b.step === true }))
        if (part === 'mesh') return send(res, 200, await studio.mesh(id, b))
        if (part === 'together') return send(res, 200, await studio.together(id, b.calls))
        if (part === 'variant') return send(res, 200, await studio.variant(id, b, { stem: stemFor(jobs.get(id).name, String(b.name)), schema: settings.get().pipeline.stepSchema }))
        if (part === 'before') return send(res, 200, await studio.before(id, b))
        if (part === 'shape') return send(res, 200, await studio.shape(id))
        if (part === 'body') return send(res, 200, await studio.body(id, b))
        if (part === 'trust') return send(res, 200, { trust: await studio.trust(id, b) })
        if (part === 'readings') return send(res, 200, await studio.readings(id, b))
        if (part === 'reference') return send(res, 200, await studio.changeReference(id, b))
        if (part === 'scan') return send(res, 200, { scan: await studio.scanWhole(id) })
        // How the window looks: kept whether or not the part is open.
        if (part === 'views') return send(res, 200, (keepViews(jobs.dirOf(id), b.views), { ok: true }))
        if (part === 'regions') return send(res, 200, studio.keepRegions(id, b.regions ?? null))
        if (part) return send(res, 404, { error: 'Unknown API' })
        if (b.action === 'open') return send(res, 200, await studio.open(id, { from: b.from ?? null }))
        if (b.action === 'keep') return send(res, 200, jobs.summary(await studio.keep(id)))
        if (b.action === 'sketch') return send(res, 200, studio.sketch(id, b.sketch ?? null))
        if (['beat', 'undo', 'redo', 'reset', 'stop', 'save', 'discard'].includes(b.action)) return send(res, 200, await studio[b.action](id))
        throw new Error('Say open, beat, undo, redo, reset, stop, save, sketch, keep or discard.')
      } catch (err) {
        return send(res, err.status ?? (STUDIO_CONFLICTS.has(err.code) ? 409 : 400), { error: err.message, code: err.code ?? null, ...(err.state ? { state: err.state } : {}) })
      }
    }
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/shape\/(\d{1,9})\/(stl|scan|reference|faces)$/)
    if (mm && m === 'GET') {
      const f = jobs.get(mm[1]) ? studio.file(mm[1], Number(mm[2]), mm[3]) : null
      if (!f) return send(res, 404, 'Not found')
      const body = fs.readFileSync(f)
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // An open surface of the part, for its view (studiosheet.js).
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/sheet\/(\d{1,9})$/)
    if (mm && m === 'GET') {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      try {
        return sendFile(res, 'surface.stl', 'application/octet-stream', await studio.sheet(mm[1], Number(mm[2])))
      } catch (err) {
        return send(res, err.code === 'gone' ? 404 : (err.status ?? 400), { error: err.message, code: err.code ?? null })
      }
    }
    // The scan whole (studioscan.js): a long file, given piece by piece.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/studio\/scan\/(\d{1,9})(\/points)?$/)
    if (mm && m === 'GET') {
      const f = jobs.get(mm[1]) ? studio.scanFile(mm[1], Number(mm[2]), Boolean(mm[3])) : null
      if (!f) return send(res, 404, 'Not found')
      // Its vertices as the engine numbers them: float32 x, y, z.
      if (mm[3]) {
        const body = ((v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength))(readPointCloud(f).positions)
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
        return res.end(body)
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' })
      return void fs.createReadStream(f).on('error', () => res.destroy()).pipe(res)
    }
    // The scan's points as the model was built on them, thinned for the 3D view: float32 x, y, z.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/scan-points$/)
    if (mm && m === 'GET') {
      if (!jobs.get(mm[1])) return send(res, 404, 'Not found')
      const f = path.join(jobs.dirOf(mm[1]), 'scan-points.ply')
      if (!fs.existsSync(f)) return send(res, 404, 'Not found')
      const cloud = readPointCloud(f)
      const step = Math.max(1, Math.ceil(cloud.count / 250000))
      const n = Math.ceil(cloud.count / step)
      const out = new Float32Array(n * 3)
      for (let i = 0, j = 0; i < cloud.count; i += step, j++) out.set(cloud.positions.subarray(i * 3, i * 3 + 3), j * 3)
      const body = Buffer.from(out.buffer)
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // The prepared scan's triangles, for the sketch editor (scanmesh.js): float32 x, y, z, three corners a triangle, from
    // the engine the part is open in; 204 where the scan came as points, which the editor shows by scan-points.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/scan-mesh$/)
    if (mm && m === 'GET') {
      const j = jobs.get(mm[1])
      if (!j) return send(res, 404, { error: 'No such job' })
      if (!scanIsMesh(jobs.dirOf(j.id), j)) return void res.writeHead(204, { 'Cache-Control': 'no-store' }).end()
      try {
        const body = fs.readFileSync(await (live.state()?.job === j.id ? live : studio).scanMesh(j.id))
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
        return res.end(body)
      } catch (err) {
        return send(res, err.code === 'ended' ? 409 : 400, { error: err.message, code: err.code ?? null })
      }
    }
    // The faces of the part's STEP file, for the 3D view (stepfaces.js): in the run's axes, as the scan's points are.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/faces$/)
    if (mm && m === 'GET') {
      if (!jobs.get(mm[1])) return send(res, 404, { error: 'No such job' })
      const dir = jobs.dirOf(mm[1])
      let f = null
      try {
        const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
        const matrix = result.exportFrame === 'scan' && result.frame ? toRunMatrix(result.frame) : null
        f = await partFaces(dir, result, { read: stepFacesApart, matrix })
      } catch (err) {
        if (err.code !== 'ENOENT') return send(res, 422, { error: `The STEP file's faces could not be read: ${err.message}` })
      }
      if (!f) return send(res, 404, { error: 'This part has no STEP file.' })
      const body = fs.readFileSync(f)
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // The finished part against the scan, for the 3D view's colours: x, y, z
    // and d (mm, positive where the scan stands outside the part, NaN where
    // nothing counts) as float32 per reading — on the scan, or on the part.
    mm = p.match(/^\/api\/jobs\/([\w-]+)\/deviation\/(scan|reference)$/)
    if (mm && m === 'GET') {
      if (!jobs.get(mm[1])) return send(res, 404, 'Not found')
      const f = path.join(jobs.dirOf(mm[1]), `deviation-${mm[2]}.ply`)
      if (!fs.existsSync(f)) return send(res, 404, 'Not found')
      const packed = packReadings(readDeviationPly(f), { max: mm[2] === 'scan' ? 250000 : 600000, flip: mm[2] === 'reference' })
      const body = Buffer.from(packed.buffer)
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
      return res.end(body)
    }
    // A diagnostics bundle for support (diagnostics.js, AUDIT F8): a job's, or the app's alone. ?pictures=0 leaves the agent's pictures out; ?photos=1 puts the person's own photos in.
    mm = p.match(/^\/api(?:\/jobs\/([\w-]+))?\/diagnostics$/)
    if (mm && m === 'GET') {
      const j = mm[1] ? jobs.get(mm[1]) : null
      if (mm[1] && !j) return send(res, 404, { error: 'No such job' })
      const { buildDiagnostics } = await import('./diagnostics.js')
      const hardware = await detectHardware().catch((err) => ({ error: err.message }))
      const pictures = !['0', 'false', 'no'].includes(url.searchParams.get('pictures') ?? '')
      const engineNow = await engineState().catch(() => null)
      const b = await buildDiagnostics({ job: j && { id: j.id, dir: jobs.dirOf(j.id) }, settings, configDir: CONFIG_DIR, secrets: [apiToken], engineLog, engine: engineNow && { ...engineNow, inUse: engineUpdates.view().running }, hardware, pictures, photos: url.searchParams.get('photos') === '1' })
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': b.zip.length, 'Content-Disposition': attachment(b.name), 'Cache-Control': 'no-store' })
      return res.end(b.zip)
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Unknown API' })
    // --- static UI
    const rel = p === '/' ? 'index.html' : p.slice(1)
    const f = path.resolve(PUBLIC_DIR, rel)
    if (!f.startsWith(path.resolve(PUBLIC_DIR) + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'Not found')
    const isPage = path.extname(f).toLowerCase() === '.html'
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...(isPage ? { 'Content-Security-Policy': cspFor(f) } : {}) })
    fs.createReadStream(f).pipe(res)
  }

  // The service run alone answers on a name of this launch's own too, s2c-<random>.localhost (main.js, AUDIT-2026-11-30
  // S5): a browser keeps cookies by host name, not port, so the token's cookie set there is sent to no other program
  // serving a page on 127.0.0.1, as one set on 127.0.0.1 is. Only that name: the Host check still stops DNS rebinding.
  const ownName = pageName ? new RegExp(`^${pageName.replace(/\./g, '\\.')}(:\\d+)?$`, 'i') : null
  const server = http.createServer(async (req, res) => {
    try {
      if (!LOOPBACK_HOST.test(req.headers.host || '') && !(ownName && ownName.test(req.headers.host || ''))) return send(res, 421, 'This service answers on 127.0.0.1 only.')
      if (!plainTarget(req.url)) return send(res, 400, 'Bad address.')
      const refused = crossOriginRefusal(req)
      if (refused) return send(res, 403, refused)
      const url = new URL(req.url, `http://${req.headers.host}`)
      if (apiToken) {
        // Cookies are kept per host, not per port: the name carries the port, so two copies running side by side keep theirs apart.
        const name = `s2c_token_${server.address().port}`
        const given = url.searchParams.get('t')
        if (given !== null && !url.pathname.startsWith('/api/')) {
          // A page opened with ?t=: the token goes into a cookie, out of the address bar.
          const rest = url.search.slice(1).split('&').filter((q) => q && !q.startsWith('t='))
          const headers = { Location: url.pathname + (rest.length ? `?${rest.join('&')}` : '') }
          if (sameToken(given, apiToken)) headers['Set-Cookie'] = `${name}=${apiToken}; HttpOnly; SameSite=Strict; Path=/`
          return send(res, 303, '', headers)
        }
        if (url.pathname.startsWith('/api/') && !sameToken(req.headers['x-scan2cad-token'] ?? cookie(req, name), apiToken)) {
          // code 'token': the page tells a stale token (the service started again) from other refusals, and says so once (AUDIT R11).
          return send(res, 401, { error: 'This needs the token Scan2CAD Local was started with: open it from the app, or the address it printed.', code: 'token' })
        }
      }
      await routes(req, res, url)
    } catch (err) {
      if (!res.headersSent) send(res, err.status || (err instanceof URIError ? 400 : 500), { error: err.message || String(err) })
      else res.end()
    }
  })
  const listen = (p) =>
    new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(p, HOST, resolve)
    })
  try {
    await listen(port)
  } catch (err) {
    // Another program holds the usual port: take any free one.
    if (err.code !== 'EADDRINUSE') throw err
    await listen(0)
  }
  const addr = server.address()
  const url = `http://${HOST}:${addr.port}/`
  syslog(`scanlocal on ${url} (data in ${DATA_DIR}, ${os.platform()})`)

  return {
    url,
    pageUrl: pageName ? `http://${pageName}:${addr.port}/` : url,
    settings,
    engine,
    engineUpdates,
    jobs,
    inbox,
    /** stopMs: how long the engine, the runner and the pages are waited for, once told to stop (main.js: longer, for its browser). */
    async close({ stopMs = CLOSE_STOP_MS } = {}) {
      clearInterval(engineSwitchTimer)
      // The queue first: nothing new starts, and a job under way is cut short as the app's stopping cuts it, kept to
      // pick up, before the engine goes (AUDIT-2026-11-30 J4). Beside it what is open in Studio is saved (what is not
      // by then is there as it stood at the last shape), and the live view let go: one after another, a slow one used
      // up the time the others and the engine's own stop need.
      await allWithin(CLOSE_KEEP_MS, { 'the scan under way': () => jobs.shutDown(), Studio: () => studio.close(), 'the live view': () => live.stop() }, syslog)
      // The engine and the model runner are told first, and wait for none of the rest: held up there, the desktop
      // app's 4 s were over before either was stopped.
      await allWithin(stopMs, {
        'the engine': () => engine.stop(),
        'the model runner': () => RUNTIMES.builtin.stop(),
        "the model runner's watch": () => RUNTIMES.builtin.stopWatching(),
        'the graphics card page': () => card.stop(),
        'the page that reads photos': () => photoReader.stop(),
        'the inbox': () => inbox.stop(),
        'the watched folder': () => watched.stop(),
        'the measuring': () => measuring.stop(),
        'the measuring plans': () => planRuns.close(),
        'the scanner add-on': () => bridge.stop(),
        'the model downloads': () => Object.values(local.downloads).forEach((d) => d.abort?.abort()),
        'the web server': () => {
          for (const c of clients) c.end()
          return closeServer(server)
        },
      }, syslog)
    },
  }
}
