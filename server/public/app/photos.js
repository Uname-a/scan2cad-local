// SPDX-License-Identifier: AGPL-3.0-only
// The photos of a part (../photos.js, ROADMAP.md A10) where the main window
// takes them: in New scan, in the look at a scan before it runs, and with a
// change asked for. "Add a photo of it" beside what no scan saw leads to the last.

import { $, detail, state, viewer } from './core.js'
import { refreshCost } from '../choices.js'
import { t } from '../i18n.js'
import { pastePhotos, photoField, photoWords } from '../photos.js'
import { fail } from '../ui.js'
import { photosGoTo } from '../whichmodel.js'

/** Those for the next scan (upload.js sends them with it). by: what the window's answers say makes the part ({ provider }), else Settings. */
export const nextPhotos = photoField($('#next-photos'), {
  fail,
  words: () => photoWords(photosGoTo({ llm: $('#next-hand').checked ? { provider: 'hand' } : $('#next-agent').checked ? { provider: 'external' } : null }, state)),
  changed: () => {
    refreshCost(true)
    document.dispatchEvent(new Event('next-photos'))
  },
})

/** Those of the scan looked at before it runs, kept with it as they are given. */
export const lookPhotos = photoField($('#lk-photos'), { fail, words: () => photoWords(photosGoTo(detail?.job, state)) })

/** Those of a change being asked for. */
export const askPhotos = photoField($('#t-photos'), { fail, words: () => photoWords({ ...photosGoTo(null, state, { change: true }), change: true }) })

pastePhotos([
  { over: $('#new-dlg'), field: nextPhotos, on: () => $('#new-dlg').open && !$('#next-photos').hidden },
  { over: $('#lk-photos'), field: lookPhotos, on: () => !$('#d-look').hidden && !$('#lk-photos').hidden },
  { over: $('#t-photos').parentElement, field: askPhotos, on: () => false },
])

/** The view that shows a side of the part (server scanadvice.js SIDES). */
const VIEW = { '+x': 'right', '-x': 'left', '+y': 'back', '-y': 'front', '+z': 'top', '-z': 'bottom' }

/** Whether a photo can be given with a change to the part shown: an AI model that sees is set up for changes. */
export const takesPhoto = () => {
  const to = photosGoTo(null, state, { change: true })
  return to.by !== 'none' && to.sees && state?.studio?.job !== detail?.job?.id
}

/** "Add a photo of it": the part turned to the side no scan saw, and a photo of that side picked for a change that builds it. */
export function photoOfMissing() {
  const missing = (detail?.result?.scanAdvice ?? []).find((a) => a.kind === 'missing')
  const side = missing?.unseen?.find((s) => VIEW[s])
  if (side) viewer?.view(VIEW[side])
  document.querySelector('[data-dtab="ask"]')?.click()
  const box = $('#t-ask')
  if (!box.value.trim()) {
    box.value = t('Build what the photo shows where the scan saw nothing. Take its sizes from the scan, from symmetry or from standard sizes.')
    box.dispatchEvent(new Event('input'))
  }
  askPhotos.pick({ shows: 'side' })
}
