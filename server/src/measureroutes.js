// SPDX-License-Identifier: AGPL-3.0-only
// The routes of what is measured on a finished check (measurerun.js,
// CAPTURE.md Y48), asked by the window's Points and faces tool:
//
//   GET    /api/jobs/<id>/measure            the list, and what was read of it
//   POST   /api/jobs/<id>/measure/under      { at }: the CAD part under a click
//   POST   /api/jobs/<id>/measure/picked     { which, as }: what faces picked are
//   POST   /api/jobs/<id>/measure/<kind>     an item added, or changed by its id;
//                                            kind: points, faces or sizes; or
//                                            datums, { which: [[A], [B], [C]] }, what
//                                            the scan is set by
//   DELETE /api/jobs/<id>/measure/<item>     one taken off; datums: the best fit again
//
// Each change answers with the list as GET does, measured again.

const PATH = /^\/api\/jobs\/([\w-]+)\/measure(?:\/([\w-]+))?$/

/** True where the request was one of these, answered. */
export async function measureRoutes({ req, res, p, m, send, readJson, measuring }) {
  const mm = p.match(PATH)
  if (!mm) return false
  const [, id, what] = mm
  try {
    if (m === 'GET' && !what) send(res, 200, measuring.read(id))
    else if (m === 'DELETE' && what) send(res, 200, await measuring.remove(id, what))
    else if (m === 'POST' && what) {
      const b = await readJson(req)
      if (what === 'under') send(res, 200, await measuring.under(id, b.at))
      else if (what === 'picked') send(res, 200, await measuring.picked(id, b.which, ['size', 'datums'].includes(b.as) ? b.as : 'faces'))
      else send(res, 200, await measuring.add(id, what, b))
    } else return false
  } catch (err) {
    send(res, err.status ?? 400, { error: err.message })
  }
  return true
}
