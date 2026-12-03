// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The bridge in the service (CAPTURE.md Y11): Revo Scan's projects watched
// (watch.js), their scans listed for the window with each project's picture,
// and a scan taken into a part (cleaned, modelled or inspected) by copying it
// into a new job. The project itself is only read.
//
//   GET  /api/revo                     { folder, found, watching, known, scans: [...] }
//   GET  /api/revo/preview/<project>   the project's preview.png
//   POST /api/revo/take                { project, rel, start, ...the details a dropped scan has } → the job
//
// A scan that lands is told to the window as { type: 'revo', scan }.

import fs from 'node:fs'
import path from 'node:path'
import { checkRoom } from '../disk.js'
import { RevoWatch } from './watch.js'
import { defaultProjectsFolder, KNOWN_VERSIONS } from './revoproject.js'

/**
 * settings: the app's (revo.watch, revo.folder); jobs: the job store; makeJob(body): a draft job from the details a
 * dropped scan has, as POST /api/jobs makes one (throws { status, message } when refused); broadcast(msg); log(line).
 */
export function makeBridge({ settings, jobs, makeJob, broadcast = () => {}, log = () => {}, defaultFolder = defaultProjectsFolder(), intervalMs } = {}) {
  const folderNow = () => settings.get().revo?.folder || defaultFolder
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
    if (settings.get().revo?.watch !== false && folder) watch.start()
    else watch.stop()
  }

  /** Where it watches and whether it can: for the app's state. */
  const status = () => ({ folder: watch.folder, defaultFolder, found: watch.found, watching: watch.running })
  const view = () => ({ ...status(), known: KNOWN_VERSIONS, scans: watch.running ? watch.list() : [] })

  /** A scan made into a job: its file (and, to clean, the marker list) copied in; started unless start is false. */
  async function take(body) {
    const found = watch.find(body.project, body.rel)
    if (!found) throw Object.assign(new Error('That scan is no longer in Revo Scan\'s projects.'), { status: 404 })
    const { project, scan } = found
    const name = `${project.name} · ${scan.name}`
    const job = makeJob({ ...body, name, source: 'revo' })
    const files = [scan.file, ...(job.purpose === 'clean' && project.markers ? [project.markers] : [])]
    try {
      checkRoom(jobs.dirOf(job.id), files.reduce((s, f) => s + fs.statSync(f).size, 0), { what: 'a copy of the scan' })
      for (const f of files) await fs.promises.copyFile(f, jobs.inputPath(job.id, path.basename(f)))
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
