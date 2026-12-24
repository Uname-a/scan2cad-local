// SPDX-License-Identifier: AGPL-3.0-only
// Ctrl + Z and Ctrl + Y in the main window. The tool open takes back its own
// last step, or puts it back (STUDIO.md W50). With none open: back to the part
// as it stood before its last change, asked first (W36) — the same as "Back to
// this version" in its versions, with the version found for you — and forward
// again to the one gone back from.

import { $, api, detail, shownJob, state } from './core.js'
import { t } from '../i18n.js'
import { openTool } from '../tools/bar.js'
import { ask, fail, notify } from '../ui.js'
import { reachOf } from '../undostack.js'
import { aheadOf, backTo, howWords } from '../versions.js'
import { treeEdits } from './tree.js'
import { canStep, stepTool } from './undotools.js'
import { versionAfter, versionBefore } from './versionbefore.js'

/** What was done, short enough for a question. */
const brief = (s) => (s.length > 160 ? `${s.slice(0, 159).trimEnd()}…` : s)

let asking = false
/** The part shown, where one of its versions can be gone to now; what stands in the way is said. */
function freePart() {
  const job = shownJob()
  // A cleanup has its own undo.
  if (!job || asking || !$('#d-clean').hidden) return null
  const why =
    state.studio?.job === job.id
      ? t('This part is open in Studio: undo it there.')
      : state.engineEdit?.job === job.id
        ? t('This part is open in Banana Scan: undo it there.')
        : ['running', 'queued'].includes(job.status)
          ? t('This part is being built: wait until it has finished.')
          : // Changes typed and not made yet would go with it unsaid.
            treeEdits().length
            ? t('Your changes under Features are not made yet. “Discard changes” there takes them back.')
            : null
  if (why) notify(why)
  return why ? null : job
}

/** A key, 'undo' or 'redo': the open tool's own step, else a version of the part. */
export async function undoKey(way) {
  const features = document.querySelector('[data-dtab="features"]').getAttribute('aria-selected') === 'true'
  const to = reachOf({ tool: openTool, features }, (name) => canStep(name, way))
  if (to === 'none') return notify(way === 'undo' ? t('Nothing more to take back in this tool. Close it, and Ctrl + Z goes back a version of the part.') : t('Nothing to put back in this tool.'))
  if (to === 'part') return way === 'undo' ? undoLast() : forwardAgain()
  await stepTool(to, way).catch(fail)
}

/** Forward to the version the part was gone back from. Not asked: the part as it is now is one of its versions, unchanged. */
export async function forwardAgain() {
  const job = freePart()
  if (!job) return
  asking = true
  try {
    const to = versionAfter(await api(`/api/jobs/${job.id}/versions`), aheadOf(job.id))
    if (shownJob()?.id !== job.id) return
    if (!to) return notify(t('There is no later version of this part to go forward to.'))
    await backTo(job.id, to.n)
  } catch (err) {
    fail(err)
  } finally {
    asking = false
  }
}

export async function undoLast() {
  const job = freePart()
  if (!job) return
  asking = true
  try {
    const list = await api(`/api/jobs/${job.id}/versions`)
    if (shownJob()?.id !== job.id) return
    const to = versionBefore(list, detail.result?.edits)
    if (!to) return notify(t('There is no earlier version of this part to go back to.'))
    const question =
      list.now.how.kind === 'built'
        ? t('Go back to the part as it was before it was built again? The part as it is now is kept as a version.')
        : t('Go back to the version before “{what}”? The part as it is now is kept as a version.', { what: brief(howWords(list.now.how)) })
    if (await ask(question, { ok: t('Go back') })) await backTo(job.id, to.n)
  } catch (err) {
    fail(err)
  } finally {
    asking = false
  }
}
