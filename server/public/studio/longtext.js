// SPDX-License-Identifier: AGPL-3.0-only
// A long sentence of the engine's on the page: its first part, with the whole
// of it behind "Read more" (plaintext.js folded says where it is cut). One
// button that stays where it is, so that the keyboard does too.

import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { folded } from './plaintext.js'
import { make } from './shell-ui.js'

/** The nodes that show a text: the text alone where it is short. */
export function longText(text) {
  const { head, rest } = folded(text)
  const words = make('span', { text: saySizes(head) })
  if (!rest) return [words]
  const more = make('button', { class: 'link', 'aria-expanded': 'false', text: t('Read more') })
  more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true'
    more.setAttribute('aria-expanded', String(open))
    words.textContent = saySizes(open ? rest : head)
    more.textContent = open ? t('Show less') : t('Read more')
  })
  return [words, ' ', more]
}
