// SPDX-License-Identifier: AGPL-3.0-only
// Settings › 3D view: a key for any of Studio's tools (PARITY.md X42;
// toolkeys.js has the rules). Set with the rest of the settings when
// they are saved; a Studio window open then has them at once.

import { t } from '../i18n.js'
import { STUDIO_TOOLS } from '../studiotools.js'
import { keysOf, pressOf, sentToolKeys, WINDOW_KEYS, withToolKey } from '../toolkeys.js'
import { $, esc } from './core.js'

let saved = {}
let set = {}
const labelOf = (id) => t(STUDIO_TOOLS.find((c) => c[0] === id)?.[1] ?? id)

/** The settings as kept, shown afresh. */
export function fillStudioKeys(kept) {
  saved = kept ?? {}
  set = { ...saved }
  $('#s-tool-find').value = ''
  $('#s-tool-said').textContent = ''
  if ($('#s-tool-keys').open) draw()
}
/** What is sent with the settings. */
export const studioKeysSet = () => sentToolKeys(set, saved)
/** Told to a Studio window that is open. */
export function tellStudio(kept) {
  const line = new BroadcastChannel('scan2cad-keys')
  line.postMessage(kept ?? {})
  line.close()
}
/** The tools that have a key, by their names: [key, tool], for Help › Keyboard. */
export function studioKeyRows(kept) {
  return [...keysOf(kept)].map(([id, key]) => [key, labelOf(id)])
}

function draw() {
  const tools = STUDIO_TOOLS.map(([id, label, tab]) => ({ id, label: t(label), where: t(tab) }))
  const keys = keysOf(set)
  const typed = $('#s-tool-find').value.trim().toLowerCase()
  // Those with a key first, unless one is looked for.
  const list = tools.filter((c) => (typed ? `${c.label} ${c.where}`.toLowerCase().includes(typed) : true)).sort((a, b) => (typed ? 0 : Number(keys.has(b.id)) - Number(keys.has(a.id))))
  $('#s-tool-list').innerHTML = list.map((c) => `<tr><td>${esc(c.label)} <span class="dim">${esc(c.where)}</span></td><th><button type="button" class="small" data-tool="${esc(c.id)}" aria-label="${esc(t('Key for {tool}', { tool: c.label }))}"><kbd>${esc(keys.get(c.id) ?? '–')}</kbd></button></th></tr>`).join('')
}
function drawAt(id) {
  draw()
  $(`#s-tool-list [data-tool="${id}"]`)?.focus()
}
const say = (text) => ($('#s-tool-said').textContent = text)
/** The tool whose key is being given, or null. */
let asking = null
function give(id, key) {
  const r = withToolKey(set, id, key)
  set = r.kept
  asking = null
  drawAt(id)
  say(!key ? t('“{tool}” has no key now.', { tool: labelOf(id) }) : r.from ? t('{key} opens “{tool}” now, and no longer “{other}”.', { key, tool: labelOf(id), other: labelOf(r.from) }) : t('{key} opens “{tool}”.', { key, tool: labelOf(id) }))
}

$('#s-tool-keys').addEventListener('toggle', () => $('#s-tool-keys').open && draw())
$('#s-tool-find').addEventListener('input', draw)
$('#s-tool-usual').onclick = () => {
  set = {}
  draw()
  say(t('The app’s own keys, once saved.'))
}
$('#s-tool-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]')
  if (!b) return
  asking = b.dataset.tool
  b.firstElementChild.textContent = '…'
  say(t('Press a letter for “{tool}”, alone or with Shift; Delete for none, Esc to leave it.', { tool: labelOf(asking) }))
})
$('#s-tool-list').addEventListener('focusout', (e) => {
  if (!asking || e.target.dataset?.tool !== asking) return
  // Not drawn again: the click that took the keyboard is on another row of it.
  e.target.firstElementChild.textContent = keysOf(set).get(asking) ?? '–'
  asking = null
  say('')
})
$('#s-tool-list').addEventListener('keydown', (e) => {
  if (!asking || ['Shift', 'Tab'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  const id = asking
  if (e.key === 'Escape') return void ((asking = null), drawAt(id), say(''))
  if (e.key === 'Delete' || e.key === 'Backspace') return give(id, '')
  const key = pressOf(e)
  if (!key) return say(t('That is not a key a tool can have: a letter, alone or with Shift.'))
  if (WINDOW_KEYS.has(key)) return say(t('{key} is Studio’s own: S finds a tool, F shows the whole part.', { key }))
  give(id, key)
})
