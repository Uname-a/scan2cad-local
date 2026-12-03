// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner add-ons in the service (addons.js, CAPTURE.md Y11 and Y13): for
// each brand switched on, its program's projects watched (watch.js), their
// scans listed for the window with each project's picture, and a scan taken
// into a part (cleaned, modelled or inspected) by copying it into a new job.
// The program's projects are only ever read. The same code serves every brand;
// a brand brings only its reader (brands/<id>/).
//
// Each add-on is off until switched on in Settings › Add-ons (addons.<id>):
// while off nothing of its brand is watched, the window shows nothing of it,
// and its routes refuse.
//
// A scan taken carries what it was made with (capture.js keptCapture): its
// point distance, its marker stickers' size, the scan's mode and the program's
// settings for the report, and its scanner's own calibration and that
// calibration's last cleanup preset.
//
// "Scan with …" (Y12) starts the brand's own program, as a person would, and
// the app waits beside it for the scan the person is making. When a scan of
// the kind wanted lands (any, to clean; a mesh, to model), the window comes
// forward with it, or, set to 'always' (scanners.<id>.go), it is taken
// straight in with the details given when the button was pressed. The
// program is only started: never sent a key, never driven.
//
// Pressed whole (Simple, Y41: { whole: true }), the wait takes the next scan
// fused there whatever its kind, straight in whatever the setting says, and
// a scan for a part is cleaned before it is modelled (job.cleanFirst): the
// app cleans, meshes and models it by the choices already made. To check
// against a part, the window asks for its STEP at the press and takes the
// scan with it when it lands.
//
//   GET  /api/scanners                            { addons: [each brand's status], scans: [the enabled brands' scans] }
//   GET  /api/scanners/<brand>/preview/<project>  the project's picture
//   POST /api/scanners/<brand>/take               { project, rel, start, ...the details a dropped scan has } → the job
//   POST /api/scanners/<brand>/scan               { details: what a take would be given, whole } → its program started, waited for
//   POST /api/scanners/<brand>/scan/stop          the waiting stopped
//
// A scan that lands is told to the window as { type: 'scan-landed', scan, wanted?, job?, error? }; the waiting started
// or stopped as { type: 'scanner-waiting', addon }.

import fs from 'node:fs'
import path from 'node:path'
import { checkRoom } from '../disk.js'
import { BRANDS } from './addons.js'
import { findProgram, isRunning, openProgram } from './program.js'
import { ProjectWatch } from './watch.js'

const offWords = (brand) => `The ${brand.name} add-on is off: switch it on in Settings › Add-ons.`

/**
 * settings: the app's (addons, scanners, calibration, cleaning); jobs: the job store; makeJob(body, extra): a draft job
 * from the details a dropped scan has, as POST /api/jobs makes one, with extra (source, capture) given to the store
 * as they are (throws { status, message } when refused); broadcast(msg); log(line). brands, folders and program: for
 * tests (other add-ons; { id: folder } in place of each program's own; { find, running, open } in place of program.js).
 */
export function makeScannerBridge({ settings, jobs, makeJob, broadcast = () => {}, log = () => {}, brands = BRANDS, folders = {}, intervalMs, program = { find: findProgram, running: isRunning, open: openProgram } } = {}) {
  const byId = new Map(brands.map((brand) => [brand.id, brand]))
  const enabled = (id) => settings.get().addons?.[id] === true
  const own = (id) => settings.get().scanners?.[id] ?? {}
  const defaultOf = (brand) => (brand.id in folders ? folders[brand.id] : brand.defaultFolder())
  const folderOf = (brand) => own(brand.id).folder || defaultOf(brand)
  const watches = new Map(
    brands.map((brand) => [
      brand.id,
      new ProjectWatch({
        brand,
        folder: folderOf(brand),
        log,
        intervalMs,
        onScan: ({ project, scan }) => landed(brand, project, scan),
      }),
    ]),
  )
  /** Brands waited for after "Scan with …": id → { since, details, whole }. One scan each; pressed again to wait again. */
  const waits = new Map()
  /** Each brand's program found or not, looked for when its add-on is on and again on each press: id → { exe, dir } | null. */
  const found = new Map()
  const lookFor = async (brand) => {
    const p = brand.program ? await program.find(brand.program).catch(() => null) : null
    found.set(brand.id, p)
    return p
  }

  /**
   * The kind of scan a wait is for: any, to clean (or when nothing was said), or pressed whole (the app meshes it); a mesh
   * to model, the next step after fusing.
   */
  const wants = (w, scan) => w.whole || !w.details?.purpose || w.details.purpose === 'clean' || scan.kind === 'mesh'
  /** Whether a wait's scan is taken straight in: set so, or pressed whole; to check against a part, never (its STEP is the window's). */
  const goes = (brand, w) => Boolean(w?.details) && w.details.purpose !== 'inspect' && (w.whole || own(brand.id).go === 'always')

  /** A scan that landed: said to the window; the one waited for brought forward, or taken straight in when set so. */
  async function landed(brand, project, scan) {
    const said = { addon: brand.id, software: brand.software, project: { id: project.id, name: project.name }, kind: scan.kind, name: scan.name, rel: scan.rel }
    const w = waits.get(brand.id)
    if (!w || !enabled(brand.id) || !wants(w, scan)) return broadcast({ type: 'scan-landed', scan: said })
    waits.delete(brand.id)
    // Checking against a part waits for its STEP, picked in the window: never taken straight in.
    if (!goes(brand, w)) return broadcast({ type: 'scan-landed', scan: said, wanted: true, ...(w.whole ? { whole: true } : {}) })
    try {
      const job = await take(brand, { ...w.details, project: project.id, rel: scan.rel }, { cleanFirst: w.whole })
      broadcast({ type: 'scan-landed', scan: said, wanted: true, job: jobs.summary(job) })
    } catch (err) {
      log(`${brand.software}: the scan waited for could not be taken: ${err.message}`)
      broadcast({ type: 'scan-landed', scan: said, wanted: true, error: err.message })
    }
  }

  /** Settings as they are now: each brand's folder followed, its watching started or stopped. */
  const apply = () => {
    for (const brand of brands) {
      const watch = watches.get(brand.id)
      const folder = folderOf(brand)
      if (folder !== watch.folder) watch.setFolder(folder)
      if (enabled(brand.id) && own(brand.id).watch !== false && folder) watch.start()
      else watch.stop()
      if (!watch.running) waits.delete(brand.id)
      if (enabled(brand.id) && brand.program && !found.has(brand.id)) lookFor(brand)
    }
  }

  /** Each brand's add-on, on or off, where it watches and whether it can: for the app's state and Settings. */
  const status = () =>
    brands.map((brand) => {
      const watch = watches.get(brand.id)
      const w = waits.get(brand.id)
      return {
        id: brand.id,
        name: brand.name,
        software: brand.software,
        about: brand.about,
        enabled: enabled(brand.id),
        folder: watch.folder,
        defaultFolder: defaultOf(brand),
        found: watch.found,
        watching: watch.running,
        // Its program, for "Scan with …": null where the brand names none; found, once looked for.
        program: brand.program ? { name: brand.program.name, found: found.has(brand.id) ? Boolean(found.get(brand.id)) : null } : null,
        waiting: w ? { since: w.since, purpose: w.details?.purpose ?? null, go: goes(brand, w), whole: w.whole } : null,
      }
    })

  /** The scans of every brand switched on and watched, newest first, each with its add-on's id and program. */
  const scans = ({ limit = 30 } = {}) =>
    brands
      .filter((brand) => enabled(brand.id) && watches.get(brand.id).running)
      .flatMap((brand) => watches.get(brand.id).list({ limit }).map((s) => ({ ...s, addon: brand.id, software: brand.software })))
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit)
  const view = () => ({ addons: status(), scans: scans() })

  /**
   * The scanner's calibration for a scan (Y13): the one kept for its scanner; else the one asked for (or new scans'
   * own), kept for this scanner from then on when it belongs to none; another scanner's is left out. To clean, the
   * preset last used with that calibration. { calibration, cleanPreset, how }.
   */
  function forScanner(brand, key, body) {
    const s = settings.get()
    const list = s.calibration?.list ?? []
    const preset = (cal) => (body.purpose === 'clean' && cal ? ((s.cleaning?.lastFor ?? []).find((x) => x.scanner.toLowerCase() === cal.name.toLowerCase())?.preset ?? body.cleanPreset) : body.cleanPreset)
    if (!key) return { calibration: body.calibration, cleanPreset: body.cleanPreset, how: null }
    const kept = list.find((c) => c.scanner === key)
    if (kept) {
      log(`${brand.software}: the scan's scanner has its own calibration, "${kept.name}"`)
      return { calibration: kept.id, cleanPreset: preset(kept), how: 'kept' }
    }
    const said = typeof body.calibration === 'string' ? body.calibration : null
    const chosen = said === 'none' ? null : list.find((c) => c.id === (said ?? s.calibration?.use))
    if (!chosen) return { calibration: said, cleanPreset: body.cleanPreset, how: null }
    if (chosen.scanner) {
      log(`${brand.software}: the calibration "${chosen.name}" is another scanner's: this scan is not corrected by it`)
      return { calibration: 'none', cleanPreset: body.cleanPreset, how: 'another' }
    }
    settings.update({ calibration: { list: list.map((c) => (c.id === chosen.id ? { ...c, scanner: key } : c)) } })
    log(`${brand.software}: the calibration "${chosen.name}" kept for this scan's scanner from now on`)
    return { calibration: chosen.id, cleanPreset: preset(chosen), how: 'learnt' }
  }

  /**
   * "Scan with …": the brand's program started (unless it is running already) and its next scan waited for. details:
   * what a take would be given, kept for a scan taken straight in; whole: the scan taken all the way to a part (Y41).
   * { opened, waiting }.
   */
  async function startScan(brand, body) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    if (!brand.program) throw Object.assign(new Error(`${brand.software} cannot be started from this app.`), { status: 404 })
    if (!watches.get(brand.id).running) throw Object.assign(new Error(`Switch on "Show ${brand.software}'s new scans" in Settings › Add-ons first: the app learns of a scan there.`), { status: 409 })
    const p = await lookFor(brand)
    if (!p) throw Object.assign(new Error(`${brand.program.name} is not installed on this computer, or not where its installer put it.`), { status: 404 })
    const running = await program.running(brand.program.file).catch(() => false)
    if (!running) program.open(p)
    const details = body?.details && typeof body.details === 'object' && !Array.isArray(body.details) ? body.details : null
    const whole = body?.whole === true
    waits.set(brand.id, { since: Date.now(), details, whole })
    log(`${brand.software}: ${running ? 'already open' : 'started'}; waiting for its next scan${details?.purpose ? ` (${details.purpose}${whole ? ', all the way' : ''})` : ''}`)
    broadcast({ type: 'scanner-waiting', addon: brand.id })
    return { opened: !running, waiting: status().find((a) => a.id === brand.id).waiting }
  }
  const stopWaiting = (brand) => {
    waits.delete(brand.id)
    broadcast({ type: 'scanner-waiting', addon: brand.id })
  }

  /**
   * A brand's scan made into a job: its file and the brand's companions copied in; started unless start is false.
   * cleanFirst: cleaned before it is modelled whatever Settings say (a scan taken whole, Y41).
   */
  async function take(brand, body, { cleanFirst = false } = {}) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    const found = watches.get(brand.id).find(body.project, body.rel)
    if (!found) throw Object.assign(new Error(`That scan is no longer in ${brand.software}'s projects.`), { status: 404 })
    const { project, scan } = found
    const name = `${project.name} · ${scan.name}`
    const cal = forScanner(brand, project.scanner, body)
    const capture = {
      from: brand.id,
      software: brand.software,
      version: project.version || null,
      kind: scan.kind,
      spacing: scan.kind === 'cloud' ? scan.spacing : null,
      edge: scan.kind === 'mesh' ? scan.spacing : null,
      ...project.settings,
      markers: Boolean(project.markers),
      markerMm: brand.markerSize(project),
      calibration: cal.how,
    }
    const job = makeJob({ ...body, name, calibration: cal.calibration, cleanPreset: cal.cleanPreset }, { source: 'scanner', capture, cleanFirst: cleanFirst === true })
    const files = [[scan.file, path.basename(scan.file)], ...brand.companions(project, scan, job.purpose)]
    try {
      checkRoom(jobs.dirOf(job.id), files.reduce((s, [f]) => s + fs.statSync(f).size, 0), { what: 'a copy of the scan' })
      for (const [f, as] of files) await fs.promises.copyFile(f, jobs.inputPath(job.id, as))
    } catch (err) {
      try {
        jobs.remove(job.id)
      } catch {
        /* the draft's folder stays; nothing runs */
      }
      throw Object.assign(new Error(err.code === 'disk-full' ? err.message : `The scan could not be copied from ${brand.software}'s project: ${err.message}`), { status: err.code === 'disk-full' ? 507 : 500 })
    }
    log(`${brand.software}: ${name} taken into job ${job.id}${job.purpose ? ` (${job.purpose})` : ''}`)
    return body.start === false ? job : jobs.start(job.id)
  }

  /** The routes: true when answered. send(res, status, body) and readJson(req) as the service has them. */
  async function route(req, res, url, { send, readJson }) {
    const p = url.pathname
    if (p === '/api/scanners' && req.method === 'GET') {
      // Programs not yet looked for are looked for first, so the window knows whether to offer "Scan with …".
      await Promise.all(brands.filter((b) => enabled(b.id) && b.program && !found.has(b.id)).map(lookFor))
      send(res, 200, view())
      return true
    }
    const m = p.match(/^\/api\/scanners\/([^/]+)\/(.+)$/)
    if (!m) return false
    const brand = byId.get(m[1])
    if (!brand) {
      send(res, 404, { error: 'No such scanner add-on.' })
      return true
    }
    // The add-on off: nothing of its program's given out.
    if (!enabled(brand.id)) {
      send(res, 403, { error: offWords(brand) })
      return true
    }
    const pm = m[2].match(/^preview\/([\w.-]+)$/)
    if (pm && req.method === 'GET') {
      // Only a project the watcher has read, and only the picture its brand named.
      const picture = !pm[1].startsWith('.') ? watches.get(brand.id).projects.get(pm[1])?.project?.preview : null
      let st = null
      try {
        st = picture && fs.statSync(picture)
      } catch {
        /* none */
      }
      if (!st?.isFile() || st.size > 8 * 1024 * 1024) {
        send(res, 404, { error: 'This project has no picture.' })
        return true
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': st.size, 'Cache-Control': 'private, max-age=300' })
      fs.createReadStream(picture).pipe(res)
      return true
    }
    if (m[2] === 'take' && req.method === 'POST') {
      try {
        const job = await take(brand, await readJson(req))
        send(res, 200, jobs.summary(job))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'scan' && req.method === 'POST') {
      try {
        send(res, 200, await startScan(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'scan/stop' && req.method === 'POST') {
      stopWaiting(brand)
      send(res, 200, { waiting: null })
      return true
    }
    send(res, 404, { error: 'Unknown API' })
    return true
  }

  return { watches, apply, status, view, take: (id, body) => take(byId.get(id), body), scan: (id, body) => startScan(byId.get(id), body), landed, route, stop: () => watches.forEach((w) => w.stop()) }
}
