// SPDX-License-Identifier: AGPL-3.0-only
// The right-click menu of Studio's view (STUDIO.md W49): what the thing picked
// offers (context.js), the point there to copy, and the views. A right click
// on a thing picks it first, as a click does.

import { t } from '../i18n.js'
import { popMenu } from '../popmenu.js'
import { fail, notify } from '../ui.js'
import { copyItem, itemsOf, menuOn, sideItem, viewEntries } from '../viewmenu.js'
import { lastTool, offered } from './context.js'
import { session } from './session.js'
import { $ } from './shell-ui.js'
import { openNow } from './toolbox.js'
import { pickAt, viewer } from './view.js'

/** "The last tool again" (W63): { label, icon, title, run }, or null while no tool has been used. */
const again = () => {
  const last = lastTool()
  return last ? { label: t('The last tool again'), icon: last.icon, title: last.label, run: last.run } : null
}

function open(e) {
  const point = viewer().partAt(e)?.at ?? viewer().scanAt(e)?.point ?? null
  // While a tool is open what is picked is the tool's business.
  if (!openNow()) pickAt(e)
  const thing = offered()
  const last = openNow() ? null : again()
  const what = (name) => {
    if (name === 'picked') return [{ say: thing.name }, ...thing.buttons.map((b) => ({ ...b, off: session.busy ? t('Not now') : '' }))]
    if (name === 'again') return last
    if (name === 'copy') return copyItem(point, notify, fail)
    if (name === 'fit') return { label: t('Fit'), icon: 'fit', title: t('The whole part in the view'), run: () => viewer().fit() }
    return sideItem(name, viewer().view)
  }
  // Pressed in the right one of two views: by the pointer all the same.
  const { clientX: x, clientY: y } = e.real ?? e
  popMenu({ x, y }, itemsOf(viewEntries({ view: 'studio', place: Boolean(point), can: { picked: Boolean(thing), again: Boolean(last) } }), what), { label: t('The view'), over: $('#st-canvas') })
}

/** Not under the sketch editor, which lies over the view, nor under a page over the window. */
export const initViewMenu = () => menuOn($('#st-canvas'), open, { area: $('#st-view'), when: () => Boolean(viewer() && session.state) && !session.ended && $('#sk-dlg').hidden && $('#st-cover').hidden })
