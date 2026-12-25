// SPDX-License-Identifier: AGPL-3.0-only
// Help: the guide, the keys and What's new (ROADMAP C6, PLAN UX-7).

import { $, api, esc, state } from './core.js'
import { initHelp, openSheet, showGuide } from '../guidebox.js'
import { t } from '../i18n.js'
import { CLEAN_SHORTCUTS, SHORTCUTS } from '../keys.js'
import { MOUSE_STYLES } from '../navstyles.js'
import { fail, menu, notify } from '../ui.js'
import { showWhereIs } from '../whereis.js'
import { studioKeyRows } from './studiokeys.js'
import { mouseStyle } from './view.js'

// Help on the page: the app's diagnostics bundle (AUDIT U15; the desktop has it in its Help menu too), and the storage view.
menu($('#help-menu'))

// Help › Guide and What's new (ROADMAP C6, PLAN UX-7): the app explained in a few short topics (guidetopics.js;
// guidebox.js shows them, as it does in Studio's window), and after an update the changelog's section for this version (server
// whatsnew.js), offered once.

/** The guide; at: where in it (guidebox.js showGuide): { tool } or { topic, begins }. */
export function openGuide(at = {}) {
  showGuide({ ...at, about: t('Scan2CAD Local {version}. Its engine is {engine}, under the GNU AGPL v3; the third-party notices are in the app.', { version: state?.version ?? '?', engine: state?.engine?.version ? `Banana Scan ${state.engine.version}` : 'Banana Scan' }) })
}
initHelp(openGuide)

/** A changelog item as the page shows it: **bold** and `code` kept, the rest as text. */
function itemHtml(md) {
  return esc(md)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

async function openWhatsNew() {
  const w = await api('/api/whatsnew').catch(() => null)
  const html = w?.items?.length ? `<ul>${w.items.map((i) => `<li>${itemHtml(i)}</li>`).join('')}</ul>` : `<p>${esc(t('Nothing is listed for this version.'))}</p>`
  const about = w?.date ? t('Released {date}. The changes are listed as written, in English.', { date: w.date }) : t('The changes are listed as written, in English.')
  openSheet(t('What’s new in {version}', { version: w?.version ?? state?.version ?? '' }), (body) => (body.innerHTML = html), { about })
}
/** Help › Keyboard: the app's keys, and the 3D view's as the chosen program has them. */
export function openKeys() {
  const m = MOUSE_STYLES[mouseStyle()]
  const studio = state?.settings?.ui?.level === 'engineer' ? studioKeyRows(state.settings.ui.toolKeys) : []
  const table = (rows) => `<table class="keys"><tbody>${rows.map(([keys, what]) => `<tr><th><kbd>${esc(t(keys))}</kbd></th><td>${esc(t(what))}</td></tr>`).join('')}</tbody></table>`
  const html = `${table(SHORTCUTS)}<h3>${esc(t('In the 3D view, as in {program}', { program: m.label }))}</h3>${table(m.keys)}<h3>${esc(t('In Clean the scan, as in Revo Scan'))}</h3>${table(CLEAN_SHORTCUTS)}${studio.length ? `<h3>${esc(t('In Studio, its tools'))}</h3>${table(studio)}` : ''}`
  openSheet(t('Keyboard'), (body) => (body.innerHTML = html))
}
$('#h-guide').onclick = () => openGuide()
$('#h-keys').onclick = () => openKeys()
$('#h-where').onclick = () => showWhereIs()
$('#h-new').onclick = () => openWhatsNew().catch(fail)

/** After an update: What's new offered once, in a quiet note; the first start only remembers the version. */
export function offerWhatsNew() {
  const v = state?.version
  if (!v) return
  let seen
  try {
    seen = localStorage.getItem('scan2cad.seenVersion')
    localStorage.setItem('scan2cad.seenVersion', v)
  } catch {
    return
  }
  if (seen && seen !== v) notify(t('Updated to {version}. Help → What’s new says what changed.', { version: v }))
}
