// SPDX-License-Identifier: AGPL-3.0-only
// "Model it by hand" (STUDIO.md W60): a third way beside the AI model and the
// built-in route, the person in the model's place. The run is cut in two, so
// neither the engine nor the queue is held for the hours between:
//
//   1. The scan is prepared as for any run (repaired, squared, its tolerance
//      set) up to the checkpoint saved before modelling. The run stops there:
//      status BY_HAND, the checkpoint kept (pipeline.js runJob, waitByHand).
//   2. Studio opens on the checkpoint's project, with no part on it yet
//      (studio.js). Its session is saved as any other is.
//   3. "Update the part" queues the second half (jobs.js finishByHand): the
//      person's project in place of the checkpoint's, then the finish of any
//      run. One that fails, is cancelled or is cut short leaves the job at 2,
//      what was drawn still there.

import fs from 'node:fs'
import path from 'node:path'

/** The status of a scan prepared and waiting for the person to model it. */
export const BY_HAND = 'byhand'

/** Whether a job is modelled by the person, in Studio. */
export const byHand = (job) => job?.llm?.provider === 'hand'

/** The prepared scan's project, the checkpoint's (pipeline.js writeCheckpoint). */
export const handProject = (dir) => path.join(dir, 'checkpoint.bananascan')

/** Whether both halves of the checkpoint are there: without them the scan has to be prepared again. */
export const handReady = (dir) => fs.existsSync(handProject(dir)) && fs.existsSync(path.join(dir, 'checkpoint.json'))

/** The first half's end: the scan's points written for the 3D view and the result as far as it goes, its status BY_HAND. */
export async function waitByHand({ dir, result, bounds, tryCall }) {
  await tryCall('export_cloud', { format: 'ply', path: path.join(dir, 'scan-points.ply') }, { quiet: true })
  result.status = BY_HAND
  result.bounds = bounds
  return result
}

/** What a part modelled by hand was made with, for its report: the steps in Studio, one repeated said once. */
export const handSteps = (did) => (did ?? []).map(String).filter((l, i, all) => l && l !== all[i - 1])

/** A second half that did not come to its end: what it had written of the part goes, the prepared scan's own files stay. */
export function clearHalf(dir) {
  const out = path.join(dir, 'out')
  for (const f of fs.existsSync(out) ? fs.readdirSync(out) : []) {
    if (/_prep\.bananascan$/.test(f)) continue
    try {
      fs.rmSync(path.join(out, f), { recursive: true, force: true })
    } catch {
      /* open in another program: written over by the next finish */
    }
  }
}

/** The session's files, once the part is made of them. */
export function dropHandWork(dir, files) {
  for (const f of files ?? []) {
    try {
      fs.rmSync(path.join(dir, path.basename(f)), { force: true })
    } catch {
      /* named for the part's earlier state, so it is not offered again */
    }
  }
}
