// SPDX-License-Identifier: AGPL-3.0-only
// The panels down the right of Studio, one at a time, the others a press away
// in its head: how far the scan lies from the part (dock.js), and the part's
// own shape (shapepanel.js).

import { t } from '../i18n.js'
import { dragPanel, standsButton } from './arrange.js'
import { make, picture } from './shell-ui.js'

const panels = []
/** A panel: { id, label (marked), title (marked), show(yes) }. The first ones come first in the head. */
export const dockPanel = (panel) => panels.push(panel)
/** The others closed, as this one opens. */
export const onlyDock = (id) => panels.filter((p) => p.id !== id).forEach((p) => p.show(false))
/** A panel's head: which it is, the others, and away with it. */
export function dockHead(id) {
  const mine = panels.find((p) => p.id === id)
  const head = make(
    'header',
    {},
    make('div', { class: 'seg', role: 'group', 'aria-label': t('Panels') }, ...panels.map((p) => make('button', { text: t(p.label), title: t(p.title), 'aria-pressed': String(p === mine), click: () => p.show(true) }))),
    standsButton('dock'),
    make('button', { class: 'ghost', 'aria-label': t('Close'), title: t('Close this panel'), click: () => mine.show(false) }, picture('close', 16)),
  )
  dragPanel(head, 'dock')
  return head
}
