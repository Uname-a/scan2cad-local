// SPDX-License-Identifier: AGPL-3.0-only
// The reason a change to a finished part was not made, shown where the person
// is (../refused.js says where). A reason said once is kept as seen in this
// browser, and not said again when the part is next shown.

import { saySizes } from '../lengths.js'
import { nowSeen, refusalOf, whereSaid } from '../refused.js'
import { $, FINISHED } from './core.js'

const KEY = 'refusalsSeen'
const seen = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {}
  } catch {
    return {}
  }
}

/** The reason beside the edits of the change, which are offered again (keptedits.js); no more at the part's head, where they are in sight. */
export function sayRefused(job) {
  const refusal = refusalOf(job, FINISHED)
  if (!refusal) return
  $('#t-error').textContent = saySizes(refusal.text)
  $('#t-error').hidden = false
  if (inSight($('#t-error'))) headGone()
}

const inSight = (el) => Boolean(el.offsetParent) && !document.querySelector('dialog[open]')

/** The line at the part's head gone: a change is sent anew, or its reason stands beside the edits. */
export const headGone = () => {
  $('#d-refused').hidden = true
}

// Features opened, the reason stands there beside the edits: once is enough.
$('#d-tabs').addEventListener('click', () => {
  if (!$('#d-refused').hidden && !$('#t-error').hidden && inSight($('#t-error'))) headGone()
})

/** The part as it is shown, or a change of it ended. box: the error line beside what the change was asked with, where this page sent it. */
export function sayRefusal(job, box = null) {
  headGone()
  const refusal = refusalOf(job, FINISHED)
  // A scan not placed says so itself, with the ways on (addbyhand.js).
  if (!refusal || (job.refusedScan && refusal.text.includes(job.refusedScan.words))) return
  const text = saySizes(refusal.text)
  const beside = box && $(box)
  if (beside) {
    beside.textContent = text
    beside.hidden = false
  }
  const where = whereSaid(job, refusal, { sent: Boolean(box), boxSeen: Boolean(beside && inSight(beside)), seen: seen() })
  if (!where) return
  if (where === 'box') beside.scrollIntoView({ block: 'nearest' })
  else {
    $('#d-refused').textContent = text
    $('#d-refused').hidden = false
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(nowSeen(seen(), job, refusal)))
  } catch {
    /* said again the next time */
  }
}
