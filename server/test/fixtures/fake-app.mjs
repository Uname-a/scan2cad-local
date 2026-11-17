// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A stand-in for Scan2CAD Local, started by the command line in cli.test.js
// (SCAN2CAD_APP_DIR): it writes the control file, answers the API with one
// job that stays running, notes in its folder that it was polled, and closes
// on POST /api/app/quit, noting that too.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const dir = process.env.SCANLOCAL_USER_DATA
const token = 'fake-app-token'
const send = (res, body) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
const server = http.createServer((req, res) => {
  if (req.headers['x-scan2cad-token'] !== token) {
    res.writeHead(401)
    return res.end()
  }
  const p = new URL(req.url, 'http://x').pathname
  if (p === '/api/state') return send(res, { settings: { engine: { consent: true } } })
  if (p === '/api/jobs' && req.method === 'POST') return send(res, { id: 'j1' })
  if (p.startsWith('/api/jobs/j1/files/')) {
    req.resume()
    return req.on('end', () => send(res, { ok: true }))
  }
  if (p === '/api/jobs/j1/start') return send(res, { ok: true })
  if (p === '/api/jobs/j1') {
    fs.writeFileSync(path.join(dir, 'polled'), '1')
    return send(res, { job: { id: 'j1', status: 'running' }, files: [] })
  }
  if (p === '/api/app/quit') {
    fs.writeFileSync(path.join(dir, 'quit'), process.argv.slice(2).join(' '))
    send(res, { ok: true })
    return setTimeout(() => process.exit(0), 50)
  }
  res.writeHead(404)
  res.end()
})
server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, token }))
})
// Never outlive the test by long.
setTimeout(() => process.exit(3), 60000).unref()
