// SPDX-License-Identifier: AGPL-3.0-only
// The whole scan for Studio's window (PARITY.md X3, X12): its triangles as the
// engine holds them, none left out, so that they are cut, selected and coloured
// in the window itself and a drag is followed at once. The engine writes them
// out once a session, in the pose the scan has then; one moved since (an
// alignment, its undo) is the same file and another pose, which the state says
// (state.scan.pose), and only a scan changed itself is written out again.

import fs from 'node:fs'
import path from 'node:path'

export const SCAN_FILE = 'scan-whole.stl'

/** The scan's pose off the engine's session: { r: nine numbers a row after a row, t: three }, from its file's axes to the part's; null as in the file. */
export function poseOf(scan) {
  const a = scan?.appliedAlignment
  return a?.rotation?.length === 9 && a.translation?.length === 3 ? { r: a.rotation, t: a.translation } : null
}

/** The same off a run's own frame (hints.js frameOf): the pose the job's scan-points.ply was written in. */
export function poseIn(frame) {
  const { rotation: r, translation: t } = frame ?? {}
  return r?.length === 9 && t?.length === 3 && r.concat(t).some((v, i) => v !== (i % 4 === 0 && i < 9 ? 1 : 0)) ? { r, t } : null
}

/**
 * What the scan is, whatever its pose: its counts, and how far three of its vertices lie from each other. Asked of the
 * engine each time, for a scan changed and changed back by Undo has the same name and numbers of its own.
 */
async function likeness(scan, call, edit) {
  const n = scan.vertices ?? 0
  const at = []
  for (const vertex of [0, Math.floor(n / 3), Math.floor((2 * n) / 3)]) at.push((await call('scan_nearest', { at: { vertex } })).json.point)
  const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])).toFixed(2)
  return JSON.stringify([scan.fileName, n, scan.triangles, far(at[0], at[1]), far(at[1], at[2]), far(at[0], at[2]), edit])
}

/**
 * The scan as it is now, written out where it is not the one of had: { n (goes up with each), file, points (its
 * vertices in the engine's own order, a PLY), triangles, pose (as
 * written), like }, or null where the engine holds no triangles. dir: the session's folder; edit: the number of its mesh's
 * last edit (studio.js), as a smoothing elsewhere leaves those three where they were.
 */
export async function wholeScan({ dir, had = null, call, edit = 0 }) {
  const scan = (await call('session_state')).json?.scan
  if (!(scan?.triangles > 0)) return null
  const like = await likeness(scan, call, edit)
  if (had?.like === like && fs.existsSync(had.file)) return had
  fs.mkdirSync(dir, { recursive: true })
  const n = (had?.n ?? 0) + 1
  const file = path.join(dir, `${n}-${SCAN_FILE}`)
  const points = path.join(dir, `${n}-scan-whole.ply`)
  await call('export_stl', { path: file })
  await call('export_cloud', { format: 'ply', path: points })
  if (had) for (const f of [had.file, had.points]) fs.rmSync(f, { force: true })
  return { n, file, points, triangles: scan.triangles, pose: poseOf(scan), edit, like }
}
