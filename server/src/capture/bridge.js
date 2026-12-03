// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The bridge in the service (CAPTURE.md Y11): Revo Scan's projects watched
// (watch.js), their scans listed for the window with each project's picture,
// and a scan taken into a part (cleaned, modelled or inspected) by copying it
// into a new job. The project itself is only read.
//
// Part of the Revopoint scanner add-on (settings addons.revopoint), off until
// switched on in Settings › Add-ons: while off nothing is watched, the window
// is told so and shows nothing, and the routes below refuse.
//
// A scan taken carries what it was made with (Y13): its point distance, its
// marker stickers' size, the scan's mode and settings for the report, and its
// scanner's calibration and that calibration's last cleanup preset.
//
//   GET  /api/revo                     { enabled, folder, found, watching, known, scans: [...] }
//   GET  /api/revo/preview/<project>   the project's preview.png
//   POST /api/revo/take                { project, rel, start, ...the details a dropped scan has } → the job
//
// A scan that lands is told to the window as { type: 'revo', scan }.

import fs from 'node:fs'
import path from 'node:path'
import { checkRoom } from '../disk.js'
import { RevoWatch } from './watch.js'
import { defaultProjectsFolder, KNOWN_VERSIONS, markerSizeIn } from './revoproject.js'

const OFF = 'The Revopoint scanner add-on is off: switch it on in Settings › Add-ons.'
const baseOf = (f) => path.basename(f, path.extname(f))

/**
 * settings: the app's (addons.revopoint, revo.watch, revo.folder, calibration, cleaning); jobs: the job store;
 * makeJob(body, extra): a draft job from the details a dropped scan has, as POST /api/jobs makes one, with extra
 * (source, capture) given to the store as they are (throws { status, message } when refused); broadcast(msg); log(line).
 */
export function makeBridge({ settings, jobs, makeJob, broadcast = () => {}, log = () => {}, defaultFolder = defaultProjectsFolder(), intervalMs } = {}) {
  const folderNow = () => settings.get().revo?.folder || defaultFolder
  const enabled = () => settings.get().addons?.revopoint === true
  const watch = new RevoWatch({
    folder: folderNow(),
    log,
    intervalMs,
    onScan: ({ project, scan }) => broadcast({ type: 'revo', scan: { project: { id: project.id, name: project.name }, kind: scan.kind, name: scan.name, rel: scan.rel } }),
  })

  /** Settings as they are now: the folder followed, the watching started or stopped. */
  const apply = () => {
    const folder = folderNow()
    if (folder !== watch.folder) watch.setFolder(folder)
    if (enabled() && settings.get().revo?.watch !== false && folder) watch.start()
    else watch.stop()
  }

  /** Where it watches and whether it can: for the app's state. */
  const status = () => ({ enabled: enabled(), folder: watch.folder, defaultFolder, found: watch.found, watching: watch.running })
  const view = () => ({ ...status(), known: KNOWN_VERSIONS, scans: enabled() && watch.running ? watch.list() : [] })

  /**
   * The scanner's calibration for a scan (Y13): the one kept for its scanner; else the one asked for (or new scans'
   * own), kept for this scanner from then on when it belongs to none; another scanner's is left out. To clean, the
   * preset last used with that calibration. { calibration, cleanPreset, how }.
   */
  function forScanner(key, body) {
    const s = settings.get()
    const list = s.calibration?.list ?? []
    const preset = (cal) => (body.purpose === 'clean' && cal ? ((s.cleaning?.lastFor ?? []).find((x) => x.scanner.toLowerCase() === cal.name.toLowerCase())?.preset ?? body.cleanPreset) : body.cleanPreset)
    if (!key) return { calibration: body.calibration, cleanPreset: body.cleanPreset, how: null }
    const kept = list.find((c) => c.scanner === key)
    if (kept) {
      log(`Revo Scan: the scan's scanner has its own calibration, "${kept.name}"`)
      return { calibration: kept.id, cleanPreset: preset(kept), how: 'kept' }
    }
    const said = typeof body.calibration === 'string' ? body.calibration : null
    const chosen = said === 'none' ? null : list.find((c) => c.id === (said ?? s.calibration?.use))
    if (!chosen) return { calibration: said, cleanPreset: body.cleanPreset, how: null }
    if (chosen.scanner) {
      log(`Revo Scan: the calibration "${chosen.name}" is another scanner's: this scan is not corrected by it`)
      return { calibration: 'none', cleanPreset: body.cleanPreset, how: 'another' }
    }
    settings.update({ calibration: { list: list.map((c) => (c.id === chosen.id ? { ...c, scanner: key } : c)) } })
    log(`Revo Scan: the calibration "${chosen.name}" kept for this scan's scanner from now on`)
    return { calibration: chosen.id, cleanPreset: preset(chosen), how: 'learnt' }
  }

  /** A scan made into a job: its file (and, to clean, the marker list) copied in; started unless start is false. */
  async function take(body) {
    if (!enabled()) throw Object.assign(new Error(OFF), { status: 403 })
    const found = watch.find(body.project, body.rel)
    if (!found) throw Object.assign(new Error('That scan is no longer in Revo Scan\'s projects.'), { status: 404 })
    const { project, scan } = found
    const name = `${project.name} · ${scan.name}`
    const cal = forScanner(project.scanner, body)
    const capture = {
      from: 'revo',
      version: project.version || null,
      kind: scan.kind,
      spacing: scan.kind === 'cloud' ? scan.spacing : null,
      edge: scan.kind === 'mesh' ? scan.spacing : null,
      ...project.settings,
      markers: Boolean(project.markers),
      markerMm: project.markers ? markerSizeIn(project.markers) : null,
      calibration: cal.how,
    }
    const job = makeJob({ ...body, name, calibration: cal.calibration, cleanPreset: cal.cleanPreset }, { source: 'revo', capture })
    // The marker list goes in under the scan's own name, so the cleanup takes it as that scan's (cloud/markerfile.js).
    const files = [[scan.file, path.basename(scan.file)], ...(job.purpose === 'clean' && project.markers ? [[project.markers, `${baseOf(scan.file)}.mkf`]] : [])]
    try {
      checkRoom(jobs.dirOf(job.id), files.reduce((s, [f]) => s + fs.statSync(f).size, 0), { what: 'a copy of the scan' })
      for (const [f, as] of files) await fs.promises.copyFile(f, jobs.inputPath(job.id, as))
    } catch (err) {
      try {
        jobs.remove(job.id)
      } catch {
        /* the draft's folder stays; nothing runs */
      }
      throw Object.assign(new Error(err.code === 'disk-full' ? err.message : `The scan could not be copied from Revo Scan's project: ${err.message}`), { status: err.code === 'disk-full' ? 507 : 500 })
    }
    log(`Revo Scan: ${name} taken into job ${job.id}${job.purpose ? ` (${job.purpose})` : ''}`)
    return body.start === false ? job : jobs.start(job.id)
  }

  /** The bridge's routes: true when it answered. send(res, status, body) and readJson(req) as the service has them. */
  async function route(req, res, url, { send, readJson }) {
    const p = url.pathname
    if (p === '/api/revo' && req.method === 'GET') {
      send(res, 200, view())
      return true
    }
    // The add-on off: nothing of Revo Scan's given out.
    if (!enabled()) {
      send(res, 403, { error: OFF })
      return true
    }
    const pm = p.match(/^\/api\/revo\/preview\/([\w.-]+)$/)
    if (pm && req.method === 'GET') {
      const id = pm[1]
      const file = watch.folder && !id.startsWith('.') ? path.join(watch.folder, id, 'preview.png') : null
      let st = null
      try {
        st = file && fs.statSync(file)
      } catch {
        /* none */
      }
      if (!st?.isFile() || st.size > 8 * 1024 * 1024) {
        send(res, 404, { error: 'This project has no picture.' })
        return true
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': st.size, 'Cache-Control': 'private, max-age=300' })
      fs.createReadStream(file).pipe(res)
      return true
    }
    if (p === '/api/revo/take' && req.method === 'POST') {
      try {
        const job = await take(await readJson(req))
        send(res, 200, jobs.summary(job))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    return false
  }

  return { watch, apply, status, view, take, route, stop: () => watch.stop() }
}
