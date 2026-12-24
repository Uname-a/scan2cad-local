// SPDX-License-Identifier: AGPL-3.0-only
// What the scan check found, each finding with the step that mends it as a
// button, its numbers filled in (CLEANUP.md K89). "Tidy it up" does them all in
// one press; here one is done and another left.

import { $, esc } from '../app/core.js'
import { t, tn } from '../i18n.js'
import { lenAsIs, tu } from '../lengths.js'

let work = null
let mends = []

/** The numbers a step comes with, in a few words; nothing where the operation finds its own. */
function numbers({ op, params: p }) {
  if (op === 'markers' && p.sizes?.length) return tu('{list} mm across', { list: p.sizes.map((d) => lenAsIs(d)).join(', ') })
  if (op === 'strays') return { light: t('light'), medium: t('medium'), strong: t('strong') }[p.strength] ?? ''
  if (op === 'smooth') return tu('{mm} mm at most', { mm: lenAsIs(p.limit) })
  if (op === 'isolate') return p.remove?.length ? tn(p.remove.length, '{n} piece, and what is loose', '{n} pieces, and what is loose') : t('up to {n} % of its size', { n: p.rate })
  if (op === 'base' && p.tolerance) return tu('{mm} mm about it', { mm: lenAsIs(Number(p.tolerance.toPrecision(2))) })
  return ''
}

/** What the check says of the scan as a whole, without what each line says. word(w): a word of the service's in the page's language. */
export const restOf = (c) => ({ ...c, words: c.words.filter((w) => !c.mends?.some((m) => m.words.includes(w))) })

export function showMends(c, word) {
  mends = (c.mends ?? []).map((m) => ({ ...m, added: null }))
  $('#cl-found').innerHTML = mends
    .map((m, i) => {
      const name = work.words(m.steps[0])
      const more = m.steps.length > 1 ? tn(m.steps.length, '{n} step', '{n} steps') : numbers(m.steps[0])
      return `<li class="clean-mend"><span>${esc(m.words.map(word).join(' · '))}</span> <button type="button" class="small" data-mend="${i}">${esc(name)}${more ? ` <span class="dim">${esc(more)}</span>` : ''}</button></li>`
    })
    .join('')
}

/** A button of the list pressed: its steps added, and said to be. False where it was not one of these. */
export async function mendPressed(b) {
  const m = mends[Number(b?.dataset.mend)]
  if (!m) return false
  const says = b.innerHTML
  b.disabled = true
  m.added = await work.add(m.steps)
  m.says = says
  if (m.added) b.textContent = t('Added to the steps')
  else b.disabled = false
  return true
}

/** The steps as they are now: one undone or taken out can be added again. */
export function mendsFit(steps) {
  mends.forEach((m, i) => {
    if (!m.added || steps.some((s) => m.added.includes(s.id))) return
    m.added = null
    const b = $(`#cl-found [data-mend="${i}"]`)
    if (!b) return
    b.innerHTML = m.says
    b.disabled = false
  })
}

/** lent: { words(step) → an operation's name, add(steps) → the ids they have in the list now, or null }. */
export const initMends = (lent) => {
  work = lent
}
