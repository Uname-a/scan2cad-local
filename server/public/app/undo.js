// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Ctrl + Z in the main window (STUDIO.md W36): back to the part as it stood
// before its last change, asked first. The same as "Back to this version" in
// its versions, with the version found for you.

import { $, api, detail, shownJob, state } from './core.js'
import { t } from '../i18n.js'
import { ask, fail, notify } from '../ui.js'
import { backTo, howWords } from '../versions.js'
import { treeEdits } from './tree.js'
import { versionBefore } from './versionbefore.js'

/** What was done, short enough for a question. */
const brief = (s) => (s.length > 160 ? `${s.slice(0, 159).trimEnd()}…` : s)

let asking = false
export async function undoLast() {
  const job = shownJob()
  // A cleanup has its own undo.
  if (!job || asking || !$('#d-clean').hidden) return
  if (state.studio?.job === job.id) return notify(t('This part is open in Studio: undo it there.'))
  if (state.engineEdit?.job === job.id) return notify(t('This part is open in Banana Scan: undo it there.'))
  if (['running', 'queued'].includes(job.status)) return notify(t('This part is being built: wait until it has finished.'))
  // Changes typed and not made yet would go with it unsaid.
  if (treeEdits().length) return notify(t('Your changes under Features are not made yet. “Discard changes” there takes them back.'))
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
