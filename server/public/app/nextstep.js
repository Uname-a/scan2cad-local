// SPDX-License-Identifier: AGPL-3.0-only
// What to do next, in one line with one button (STUDIO.md W44), under the
// sentence of a part that is no good match: Simple has the likeliest help, the
// rest folded; Engineer has them all. nextstep.js chooses.

import { $, detail, esc, level, state } from './core.js'
import { num } from '../format.js'
import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { BUTTONS, nextSteps } from '../nextstep.js'
import { standSquare } from '../tools/axes.js'
import { openToolNamed } from '../tools/bar.js'
import { openSpray } from './detail.js'
import { showWhere } from './places.js'
import { paidWords } from '../whichmodel.js'

// The banners of the units and of the built-in route do two of them; while the line offers those, the banners are away.
const DO = {
  units: () => $('#d-units-in').click(),
  axes: () => {
    const lent = document.querySelector('[data-borrow="axes"]')
    if (level() === 'simple' && !lent.hidden) lent.click()
    else openToolNamed('axes')
    // Shown stood square at once: the person looks, and builds.
    standSquare(detail?.result?.align?.askew)
    $('#d-viewer-wrap').scrollIntoView({ block: 'nearest' })
  },
  again: () => $('#d-route-ai').click(),
  improve: () => $('#d-route-improve').click(),
  where: () => showWhere(),
  spray: () => openSpray(),
}

let steps = []
/** Whether the line offers a help now: its own banner is then not shown too. */
export const offers = (id) => steps.some((s) => s.id === id)

/** The line drawn for the part on screen, of this grade ('close', 'look'; none for any other). */
export function renderNext(grade) {
  const ai = Boolean(state?.settings?.pipeline?.useLlm && state.settings.llm?.model)
  steps = nextSteps({ grade, result: detail?.result, ai })
  const el = $('#d-next')
  el.hidden = !steps.length
  // The two that start a run at one press say what it costs money with; the others open something first.
  const paid = (id) => (id === 'units' ? paidWords(detail.job, state) : id === 'improve' ? paidWords(detail.job, state, { change: true }) : '')
  const row = (s) => `<div class="next-row"><span>${esc(saySizes([t(s.why, Object.fromEntries(Object.entries(s.vars).map(([k, v]) => [k, typeof v === 'number' ? num(v, 1) : v]))), paid(s.id)].filter(Boolean).join(' ')))}</span> <button type="button" data-next="${s.id}">${esc(t(BUTTONS[s.id]))}</button></div>`
  const [first, ...rest] = steps.map(row)
  const html = !first ? '' : level() === 'engineer' ? first + rest.join('') : `${first}${rest.length ? `<details><summary>${esc(t('Other things to try'))}</summary>${rest.join('')}</details>` : ''}`
  // Drawn again on every live update: left as it is where nothing changed, so what is unfolded stays so.
  if (el.dataset.drawn === html) return
  el.dataset.drawn = html
  el.innerHTML = html
}
$('#d-next').addEventListener('click', (e) => {
  const id = e.target.closest('[data-next]')?.dataset.next
  if (id) DO[id]()
})
