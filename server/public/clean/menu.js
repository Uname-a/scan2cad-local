// SPDX-License-Identifier: AGPL-3.0-only
// The cleanup view's right-click menu (STUDIO.md W49): with something
// selected, the strip's own buttons for it; the whole scan; and in Engineer the
// six views. Side by side, each view has its own.

import { t } from '../i18n.js'
import { popMenu } from '../popmenu.js'
import { standardViews } from '../viewcube.js'
import { itemsFrom, itemsOf, menuOn, sideItem, viewEntries } from '../viewmenu.js'

const $ = (s) => document.querySelector(s)
/** The strip's buttons for the selection, in the menu's order; Clear stands beside the count. */
const SELECTION = ['#cl-delete', '#cl-keep', '#cl-split-off', '#cl-onto', '#cl-invert', '#cl-grow', '#cl-shrink', '#cl-clear']

/** The menu on a pane (workspace.js makePane): el the view, fit() its own fit, whole() what "Whole scan" does there. */
export function paneMenu(el, { camera, controls, fit, whole }) {
  const views = standardViews({ camera, controls, fit })
  const what = (name) => {
    if (name === 'selection') return [{ say: $('#cl-picked-n').textContent }, ...itemsFrom(SELECTION.map($))]
    if (name === 'fit') return { label: t('Whole scan'), icon: 'fit', run: whole }
    return sideItem(name, views.view)
  }
  const open = (e) => {
    const groups = viewEntries({ view: 'clean', level: document.body.dataset.level, can: { selection: !$('#cl-picked').hidden } })
    popMenu({ x: e.clientX, y: e.clientY }, itemsOf(groups, what), { label: t('The view'), over: el })
  }
  menuOn(el, open, { area: el.closest('.clean-views'), when: () => !$('#cl-main').hidden })
}
