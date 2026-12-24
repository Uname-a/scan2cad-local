// SPDX-License-Identifier: AGPL-3.0-only
// The routes of what is measured on a finished check (measurerun.js,
// CAPTURE.md Y48), asked by the window's Points and faces tool:
//
//   GET    /api/jobs/<id>/measure            the list, and what was read of it
//   GET    /api/jobs/<id>/measure/features   every feature of the CAD part, read off the scan
//   GET    /api/jobs/<id>/measure/features.csv
//   POST   /api/jobs/<id>/measure/cut        { plane, offset }: the part cut there, the scan beside it
//   POST   /api/jobs/<id>/measure/under      { at }: the CAD part under a click
//   POST   /api/jobs/<id>/measure/picked     { which, as, cut }: what faces picked are
//   POST   /api/jobs/<id>/measure/header     { project, partNumber, inspector, … }: the head of its papers
//   POST   /api/jobs/<id>/measure/<kind>     an item added, or changed by its id;
//                                            kind: points, faces or sizes; or
//                                            datums, { which: [[A], [B], [C]] }, what
//                                            the scan is set by
//   DELETE /api/jobs/<id>/measure/<item>     one taken off; datums: the best fit again
//
// Each change answers with the list as GET does, measured again.

import path from 'node:path'
import { featuresCsv } from './measureset.js'

const PATH = /^\/api\/jobs\/([\w-]+)\/measure(?:\/(features\.csv|[\w-]+))?$/

/** True where the request was one of these, answered. */
export async function measureRoutes({ req, res, p, m, send, readJson, measuring }) {
  const mm = p.match(PATH)
  if (!mm) return false
  const [, id, what] = mm
  try {
    if (m === 'GET' && !what) send(res, 200, measuring.read(id))
    else if (m === 'GET' && what === 'features') send(res, 200, await measuring.features(id))
    else if (m === 'GET' && what === 'features.csv') {
      const { features, name } = await measuring.features(id)
      const body = Buffer.from(`\uFEFF${featuresCsv(features)}`)
      const file = `${path.parse(name ?? 'part').name}_features.csv`
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': `attachment; filename="features.csv"; filename*=UTF-8''${encodeURIComponent(file)}`, 'Cache-Control': 'no-store' })
      res.end(body)
    } else if (m === 'DELETE' && what) send(res, 200, await measuring.remove(id, what))
    else if (m === 'POST' && what) {
      const b = await readJson(req)
      if (what === 'cut') send(res, 200, await measuring.cut(id, b.plane, b.offset ?? null))
      else if (what === 'header') send(res, 200, await measuring.header(id, b))
      else if (what === 'under') send(res, 200, await measuring.under(id, b.at))
      else if (what === 'picked') send(res, 200, await measuring.picked(id, b.which, ['size', 'datums'].includes(b.as) ? b.as : 'faces', b.as === 'size' ? b.cut : null))
      else send(res, 200, await measuring.add(id, what, b))
    } else return false
  } catch (err) {
    send(res, err.status ?? 400, { error: err.message })
  }
  return true
}
