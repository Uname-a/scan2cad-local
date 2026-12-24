// SPDX-License-Identifier: AGPL-3.0-only
// The main window's right-click menus (STUDIO.md W49): on the part in the 3D
// view, each entry starting the tool there is at the place clicked; and on a
// part in the list, its ⋯ menu.

import { t } from '../i18n.js'
import { popMenu } from '../popmenu.js'
import { closeTool, openTool, openToolNamed, toolShown } from '../tools/bar.js'
import { hintAt, setPlacing } from '../tools/hints.js'
import { measureFrom } from '../tools/measure.js'
import { fail, notify } from '../ui.js'
import { copyItem, isMenuKey, itemsFrom, itemsOf, menuOn, sideItem, viewEntries } from '../viewmenu.js'
import { $, detail, level, selected, shownJob, viewer } from './core.js'
import { select } from './detail.js'
import { chosen } from './parts.js'
import { setAskPointing, writePoint } from './pointing.js'
import { pickTab, tabAvail } from './tabs.js'

// ---- on the part

/** Why nothing can be asked now, or ''. */
const askOff = () => (!$('#t-ask').disabled ? '' : $('#t-ask-setup').hidden ? t('Not now') : t('Asking for a change needs an AI model.'))

/** A tool opened at the place: what waited for a click in the view is let go first. */
function withTool(tool, then) {
  setAskPointing(false)
  setPlacing(false)
  if (openTool !== tool) openToolNamed(tool)
  then()
}

/** An entry of the view's menu, by its name (viewmenu.js viewEntries), for the place clicked. */
function entry(name, point) {
  if (name === 'measure') return { label: t('Measure from here'), icon: 'measure', run: () => withTool('measure', () => measureFrom(point)) }
  if (name === 'hint') return { label: t('A hint here'), icon: 'hints', run: () => withTool('hints', () => hintAt(point)) }
  if (name === 'ask') {
    const run = () => {
      // The faces' clicks, or a measurement under way, are not what the view is for now.
      if (openTool) closeTool()
      setAskPointing(false)
      pickTab('ask')
      writePoint(point)
    }
    return { label: t('Ask about this place'), off: askOff(), run }
  }
  if (name === 'copy') return copyItem(point, notify, fail)
  if (name === 'fit') return { label: t('Fit'), icon: 'fit', title: t('The whole part in the view'), run: () => viewer.fit() }
  return sideItem(name, viewer.view)
}

function openOnPart(e) {
  const job = detail?.job?.id
  const met = viewer.placeAt(e)
  const point = met?.point ?? null
  // On the cutaway's cut face (W43): a place inside the part, to measure from or copy, but none for a hint or a question.
  const solid = met?.on !== 'cut'
  const groups = viewEntries({ view: 'part', level: level(), place: Boolean(point), can: { hint: solid && toolShown('hints'), ask: solid && tabAvail.ask } })
  // Another part shown while the menu stood open: the place was on the one before.
  const mine = (item) => item && { ...item, run: () => detail?.job?.id === job && item.run() }
  popMenu({ x: e.clientX, y: e.clientY }, itemsOf(groups, (name) => mine(entry(name, point))), { label: t('The view'), over: $('#d-viewer') })
}
menuOn($('#d-viewer'), openOnPart, { area: $('#d-viewer-wrap'), when: () => Boolean(viewer && detail) && !$('#d-viewer-wrap').hidden })

// ---- on a part in the list

const rowOf = (id) => [...$('#jobs').children].find((li) => li.dataset.id === id)?.querySelector('.job')

/** The ⋯ menu's entries act on the part shown: the one clicked is shown first. at: a place, or null for by its row. */
async function openOnRow(id, at) {
  // Several being picked: the buttons over the list are for those.
  if (chosen) return
  if (selected !== id || !shownJob()) await select(id, { keepSide: true })
  if (shownJob()?.id !== id || $('#d-dots').hidden) return
  popMenu(at ?? rowOf(id) ?? $('#jobs'), itemsFrom($('#d-dots').querySelectorAll('.menu-list > :is(button, a, hr)')), { label: shownJob().name, over: $('#jobs'), back: () => rowOf(id) })
}
const idAt = (e) => e.target.closest('li')?.dataset.id
$('#jobs').addEventListener('contextmenu', (e) => {
  if (!idAt(e)) return
  e.preventDefault()
  // The one the menu key asks for when it is let go comes with no right button: the key has opened the menu.
  // A finger held there asks for it too, with no button.
  if (e.button === 2 || e.ctrlKey || e.pointerType === 'touch') openOnRow(idAt(e), { x: e.clientX, y: e.clientY })
})
$('#jobs').addEventListener('keydown', (e) => {
  if (!isMenuKey(e) || !idAt(e)) return
  e.preventDefault()
  openOnRow(idAt(e), null)
})
