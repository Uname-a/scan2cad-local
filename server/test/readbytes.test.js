// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A body past its limit is refused with 413, and a sender still writing reads the 413 rather than a reset
// connection: the rest is drained before the connection closes (readBytes, server/src/service.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readBytes } from '../src/service.js'

test('a body past the limit is answered 413 while the sender is still writing', async () => {
  const server = http.createServer(async (req, res) => {
    try {
      const body = await readBytes(req, 1000)
      res.writeHead(200).end(String(body.length))
    } catch (err) {
      res.writeHead(err.status ?? 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: err.message }))
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  try {
    // Small: read whole.
    const small = await fetch(`http://127.0.0.1:${port}/`, { method: 'PUT', body: Buffer.alloc(500) })
    assert.equal(small.status, 200)
    assert.equal(await small.text(), '500')
    // Large, sent in chunks over time: the 413 arrives, not "fetch failed".
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'PUT', path: '/' }, (res) => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', reject)
      let sent = 0
      const chunk = Buffer.alloc(64 * 1024)
      const more = () => {
        if (sent >= 20) return req.end()
        sent++
        req.write(chunk, () => setImmediate(more))
      }
      more()
    })
    assert.equal(status, 413)
  } finally {
    server.closeAllConnections?.()
    await new Promise((r) => server.close(r))
  }
})
