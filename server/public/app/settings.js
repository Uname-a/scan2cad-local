// SPDX-License-Identifier: AGPL-3.0-only
// Settings: the window itself, its tabs, the AI models, and saving.

import { $, api, desktop, detail, esc, level, setState, state } from './core.js'
import { fillSettings as fillChoices, settingsPatch } from '../choices.js'
import { FRONTIER, frontierFirst, frontierOf } from '../frontier.js'
import { num, usd } from '../format.js'
import { LANGUAGES, mark, pickLanguage, t, tn } from '../i18n.js'
import { len } from '../lengths.js'
import { MOUSE_STYLES, styleName } from '../navstyles.js'
import { loadPrinters } from '../printers.js'
import { ask, fail, notify } from '../ui.js'
import { fillBrand } from './brand.js'
import { refresh } from './header.js'
import { loadLocal, localData, renderLocal } from './localmodels.js'
import { score } from './match.js'
import { cleanupRules, fillCleanup, loadStorage } from './storage.js'
import { trackChanges } from './tree.js'
import { fillUpdates, loadUpdates } from './updates.js'
import { loadScans } from './scanners.js'
import { agentList } from '../ownagents.js'
import { applyMouseStyle, mouseStyle, showMouseStyle } from './view.js'
import { fillStudioKeys, studioKeysSet, tellStudio } from './studiokeys.js'

// Settings › AI model, the AI apps the person already has (ownagents.js): connected at once, not on Save.
const ownAgents = agentList($('#s-agents'), { api })

// Every field applies on Save, which closes the dialog; Cancel, ✕ and Esc ask
// before dropping changes. Load list keeps only the key it needs, Restart
// engine only the engine's fields; the tests say they save.

export const dlg = $('#settings')
let snapshot = null
function fillProviders(sel, value, { skip = [] } = {}) {
  sel.innerHTML = Object.entries(state.providers)
    .filter(([id]) => !skip.includes(id))
    .map(([id, p]) => `<option value="${id}">${esc(p.label)}</option>`)
    .join('')
  sel.value = skip.includes(value) ? Object.keys(state.providers).find((id) => !skip.includes(id)) : value
}
/** Where a provider's key is kept, in words: the system's secure store, plain text, the environment, or locked. */
function keyState(k, p) {
  const where = {
    system: state.settings.vault ? t('encrypted by {vault}', { vault: state.settings.vault }) : t('encrypted by the system'),
    plain: t('written as plain text in settings.json: this system has no secure store'),
    env: t('from the environment'),
  }
  if (k?.storage === 'locked') {
    return k.hasKey
      ? t('a saved key this computer’s secure store cannot open (saved by another user or computer); using …{last4} from the environment meanwhile: paste it again', { last4: k.last4 })
      : t('a saved key this computer’s secure store cannot open (saved by another user or computer): paste it again')
  }
  if (k?.hasKey) {
    const saved = t('saved key …{last4}, {where}', { last4: k.last4, where: where[k.storage] ?? t('saved') })
    // The key goes wherever the address says: said when it is not the provider's own (AUDIT S9).
    return k.addressNotOwn ? `${saved}. ${t('It is sent to {address}, not {provider}’s own address: check that is where you mean it to go.', { address: k.baseUrl, provider: p.label })}` : saved
  }
  return p.keyUrl ? t('get one from your provider') : ''
}
function showProviderFields() {
  const id = $('#s-provider').value
  const p = state.providers[id]
  const k = state.settings.keys[id]
  // On this computer: the local panel instead of keys and model lists.
  $('#s-local').hidden = !p.local
  $('#s-cloud').hidden = Boolean(p.local)
  // Effort reaches Claude (output_config.effort) and OpenAI itself (reasoning_effort, llm.js), no other provider.
  $('#s-effort-wrap').hidden = p.kind !== 'anthropic' && id !== 'openai'
  if (p.local) {
    if (localData) renderLocal()
    else loadLocal()
  }
  $('#s-key-wrap').hidden = !p.needsKey && id !== 'custom'
  $('#s-key').value = ''
  $('#s-key-state').textContent = keyState(k, p)
  $('#s-base').value = k?.baseUrl || p.baseUrl
  $('#s-base-wrap').hidden = !['custom', 'ollama', 'lmstudio'].includes(id) && !$('#s-base').value.includes('localhost')
  $('#s-model').placeholder = p.defaultModel ? t('default: {model}', { model: p.defaultModel }) : t('pick from the list or type a model id')
  // Another provider's list no longer applies.
  if (pickers.s) {
    pickers.s.box.hidden = true
    pickers.s.note.textContent = ''
  }
}
export function openSettings(tab = 'model') {
  const s = state.settings
  fillProviders($('#s-provider'), s.llm.provider)
  fillProviders($('#r-provider'), s.reviewer.provider, { skip: ['local'] })
  fillProviders($('#f-provider'), s.fallback.provider, { skip: ['local'] })
  $('#s-usellm').checked = s.pipeline.useLlm
  $('#s-model').value = state.providers[s.llm.provider]?.local ? '' : s.llm.model
  $('#s-steps').value = s.llm.maxSteps
  $('#s-spend').value = s.llm.maxCostUsd ?? 5
  $('#s-effort').value = s.llm.effort
  $('#s-vision').checked = s.llm.vision
  $('#s-seed').checked = s.pipeline.seedFromRoute === true
  $('#s-hide-names').checked = s.privacy?.hideNames === true
  $('#s-datadir').textContent = state.configDir
  $('#r-enabled').checked = s.reviewer.enabled
  $('#r-model').value = s.reviewer.model
  $('#f-enabled').checked = s.fallback.enabled
  $('#f-model').value = s.fallback.model
  $('#f-cloud').checked = s.fallback.cloudOk === true
  $('#p-tol').value = s.pipeline.defaultTolerance ?? ''
  $('#p-maxtri').value = s.pipeline.maxTriangles
  $('#p-holes').value = s.pipeline.fillHolesUnderMm
  $('#p-islands').checked = s.pipeline.removeIslands
  $('#p-markers').checked = s.pipeline.removeMarkers !== false
  $('#p-look').checked = s.pipeline.lookFirst !== false
  $('#p-cleanfirst').checked = s.cleaning?.beforeRuns === true
  $('#p-stl').checked = s.pipeline.exportStl
  $('#p-3mf').checked = s.pipeline.export3mf !== false
  $('#p-frame').checked = s.pipeline.keepScanFrame === true
  // The person's own AI agent over the app's MCP server: how to add it, worked out by the service for this install.
  $('#s-agent-cmd').textContent = state.mcp?.claudeCode ?? ''
  $('#s-agent-codex').textContent = state.mcp?.codex ?? ''
  $('#s-agent-json').textContent = state.mcp?.desktop ?? ''
  $('#s-agent-default').checked = s.pipeline.ownAgent === true
  $('#p-clear').value = s.pipeline.printClearanceMm ?? 0.15
  fillChoices(s)
  $('#e-show').checked = s.engine.showWindow
  $('#e-browser').value = s.engine.browserPath
  $('#e-graphics').value = s.engine.graphics ?? 'auto'
  $('#e-graphics-restart').hidden = !desktop
  // What the page draws with now (GPU.md GP4), in the log's words: they stay English, as the log does.
  const g = state.engine?.graphics
  $('#e-graphics-now').textContent = g?.line ? g.line + (g.lost ? ` (${t('graphics lost')}: ${g.lost})` : '') : ''
  $('#e-browser-wrap').hidden = desktop
  $('#i-enabled').checked = s.inbox.enabled
  $('#i-folder').value = s.inbox.folder
  $('#i-folder').placeholder = state.inbox.folder
  $('#i-browse').hidden = !window.scan2cad?.pickFolder
  $('#i-results').value = s.inbox.results ?? ''
  $('#i-results-browse').hidden = !window.scan2cad?.pickFolder
  $('#i-close').value = s.ui?.onClose ?? 'ask'
  fillWatched(s)
  fillAddons(s)
  $('#i-close-wrap').hidden = !desktop
  $('#s-mouse').innerHTML = Object.entries(MOUSE_STYLES).map(([id, m]) => `<option value="${id}">${esc(m.label)}</option>`).join('')
  $('#s-mouse').value = mouseStyle()
  showMouseStyle()
  fillStudioKeys(s.ui?.toolKeys)
  $('#s-test-out').textContent = ''
  $('#r-test-out').textContent = ''
  $('#e-msg').textContent = ''
  $('#s-saved').textContent = ''
  showProviderFields()
  syncUseLlm()
  fillLanguages()
  fillBrand()
  fillCleanup()
  fillUpdates()
  clearFind()
  setTab(tab)
  snapshot = collectSettings()
  if (!dlg.open) dlg.showModal()
}
/** "Use an AI model" off: the provider, key, model and the like stay as set, quiet, until it is on again (PLAN UX-9). */
function syncUseLlm() {
  const on = $('#s-usellm').checked
  for (const el of [$('#s-provider').closest('label'), $('#s-local'), $('#s-cloud'), $('#s-vision').closest('label'), $('#s-seed').closest('label'), $('#s-steps').closest('.two'), $('#f-wrap'), $('#s-test').closest('.row')]) if (el) el.inert = !on
}
$('#s-usellm').addEventListener('change', syncUseLlm)

// Settings → Inbox → Browse… (desktop, PLAN UX-6): the system's folder picker.
// Settings → Inbox → the results folder's Browse… (desktop).
$('#i-results-browse').onclick = async () => {
  const f = await window.scan2cad?.pickFolder?.($('#i-results').value.trim() || $('#i-folder').value.trim() || state.inbox.folder)
  if (!f) return
  $('#i-results').value = f
  $('#i-results').dispatchEvent(new Event('input', { bubbles: true }))
}

/** The cleanup presets built in, as Simple and the drop offer them (upload.js): [id, label]. */
const WATCHED_BUILT_IN = [
  ['draft', mark('Draft')],
  ['standard', mark('Standard cleanup')],
  ['fine', mark('Fine detail')],
  ['measuring', mark('Measuring: no point moved')],
]
/**
 * The watched folder (settings watched, CLEANUP.md K77): switched on, its folder, the cleanup preset its scans are
 * cleaned with (none named: Settings' own for cleaning unattended, else Standard), and where each cleanup is copied.
 */
function fillWatched(s) {
  const w = s.watched ?? {}
  const own = s.cleaning?.presets ?? []
  $('#w-enabled').checked = w.enabled === true
  $('#w-folder').value = w.folder ?? ''
  $('#w-results').value = w.results ?? ''
  $('#w-browse').hidden = $('#w-results-browse').hidden = !window.scan2cad?.pickFolder
  $('#w-preset').innerHTML = `${WATCHED_BUILT_IN.map(([id, label]) => `<option value="${id}">${esc(t(label))}</option>`).join('')}${own.map((p) => `<option value="${esc(p.name)}">${esc(p.scanner ? `${p.name} (${p.scanner})` : p.name)}</option>`).join('')}`
  const named = (name) => {
    const n = String(name ?? '').trim().toLowerCase()
    if (!n) return ''
    const b = WATCHED_BUILT_IN.find(([id, label]) => id === n || label.toLowerCase() === n)
    return b ? b[0] : (own.find((p) => p.name.toLowerCase() === n)?.name ?? '')
  }
  $('#w-preset').value = named(w.preset) || named(s.cleaning?.preset) || 'standard'
}
for (const [button, input] of [
  ['#w-browse', '#w-folder'],
  ['#w-results-browse', '#w-results'],
]) {
  $(button).onclick = async () => {
    const f = await window.scan2cad?.pickFolder?.($(input).value.trim() || $('#w-folder').value.trim() || undefined)
    if (!f) return
    $(input).value = f
    $(input).dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/**
 * The add-ons (settings addons, CAPTURE.md Y13), each off until switched on: one block per scanner brand the service
 * has (state.scanners, capture/addons.js), its program's own settings shown only once it is. Its projects watched
 * unless switched off, in the folder where its program keeps them unless set.
 */
function fillAddons(s) {
  $('#a-list').innerHTML = (state.scanners ?? [])
    .map((a) => {
      const own = s.scanners?.[a.id] ?? {}
      const software = a.software
      const missing = a.watching && !a.found ? t('Not found: {folder}', { folder: a.folder }) : ''
      return `<div class="addon" data-addon="${esc(a.id)}">
        <label class="row check"><input type="checkbox" data-a="on"${s.addons?.[a.id] === true ? ' checked' : ''}> <span>${esc(t(a.name))} <small class="dim">(${esc(t(a.about))})</small></span></label>
        <div class="addon-more"${s.addons?.[a.id] === true ? '' : ' hidden'}>
          <h3>${esc(t('{software}’s projects', { software }))}</h3>
          <label class="row check"><input type="checkbox" data-a="watch"${own.watch !== false ? ' checked' : ''}> <span>${esc(t('Show {software}’s new scans above the parts', { software }))}</span></label>
          <label>${esc(t('{software}’s projects folder', { software }))} <span class="inline"><input data-a="folder" value="${esc(own.folder ?? '')}" placeholder="${esc(a.defaultFolder || t('where {software} keeps them', { software }))}"><button type="button" data-a="browse" class="ghost nowrap"${window.scan2cad?.pickFolder ? '' : ' hidden'}>${esc(t('Browse…'))}</button></span> <small class="dim">${esc(t('Each cloud or mesh {software} fuses is listed, with Clean it, Model it and Inspect it: no export needed. The projects are only read, never changed.', { software }))}</small></label>
          ${
            a.program
              ? `<label>${esc(t('When the scan you are waiting for is ready'))} <select data-a="go"><option value="offer"${own.go !== 'always' ? ' selected' : ''}>${esc(t('Bring the app forward and show it'))}</option><option value="always"${own.go === 'always' ? ' selected' : ''}>${esc(t('Bring the app forward and take it straight in'))}</option></select> <small class="dim">${esc(t('After “Scan with {software}”, above the parts: to clean, the next scan fused; to model, the next mesh. Taken straight in, it goes as chosen under “What is it for?” when you pressed the button; to check against a part it is only shown, since the STEP is picked first.', { software }))}</small></label>`
              : ''
          }
          <p class="dim small">${esc(missing)}</p>
        </div>
      </div>`
    })
    .join('')
  $('#a-compute').value = s.capture?.compute ?? 'auto'
  showCompute()
}
/** What fusion runs on (settings capture.compute): offered while an add-on whose scans are fused here is on. */
function showCompute() {
  const on = addonBlocks().some((b) => b.querySelector('[data-a="on"]').checked && state.scanners?.find((a) => a.id === b.dataset.addon)?.fuses)
  $('#a-compute-wrap').hidden = !on
}
/** The graphics card found, or why there is none, under the choice: asked when Add-ons is opened, of the service, once the add-on is on there. */
async function loadCompute() {
  const now = $('#a-compute-now')
  now.textContent = ''
  if (!(state.scanners ?? []).some((a) => a.enabled && a.fuses)) return
  try {
    const r = await api('/api/scanners/compute')
    now.textContent = r.card ? t('The graphics card here: {card}.', { card: r.card }) : `${t(r.why)} ${t('Scans are fused on the processor.')}`
  } catch {
    /* the add-on switched off meanwhile: nothing to say */
  }
}
const addonBlocks = () => [...document.querySelectorAll('#a-list [data-addon]')]
$('#a-list').addEventListener('change', (e) => {
  if (e.target.dataset.a !== 'on') return
  e.target.closest('[data-addon]').querySelector('.addon-more').hidden = !e.target.checked
  showCompute()
})
$('#a-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a="browse"]')
  if (!b) return
  const block = b.closest('[data-addon]')
  const input = block.querySelector('[data-a="folder"]')
  const f = await window.scan2cad?.pickFolder?.(input.value.trim() || state.scanners?.find((a) => a.id === block.dataset.addon)?.defaultFolder)
  if (!f) return
  input.value = f
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
$('#i-browse').onclick = async () => {
  const f = await window.scan2cad?.pickFolder?.($('#i-folder').value.trim() || state.inbox.folder)
  if (!f) return
  $('#i-folder').value = f
  $('#i-folder').dispatchEvent(new Event('input', { bubbles: true }))
}

// Back to defaults (PLAN UX-9): every setting as the app came, but keys, the model chosen, the inbox, presets, the
// report's name and logo, the language and the level. Asked first; applied at once.
$('#s-defaults').onclick = async () => {
  if (!(await ask(t('Put the settings back as the app came? Your keys, the AI model chosen, the inbox, your presets, the report’s name and logo and the language stay as they are.'), { ok: t('Back to defaults'), danger: true }))) return
  try {
    await api('/api/settings/reset', { method: 'POST' })
    await refresh()
    openSettings(document.querySelector('.tabs button.on')?.dataset.tab ?? 'model')
    notify(t('The settings are back to their defaults.'))
  } catch (err) {
    fail(err)
  }
}

export function setTab(tab) {
  // Opened by something else than the list while the find field folds it away: the list whole again.
  if (document.querySelector(`.tabs [data-tab="${tab}"]`)?.classList.contains('miss')) clearFind()
  document.querySelectorAll('.tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab)
    b.setAttribute('aria-selected', String(b.dataset.tab === tab))
    // One tab in the Tab order, the one open; the arrows move between them (below).
    b.tabIndex = b.dataset.tab === tab ? 0 : -1
    if (b.dataset.tab === tab) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
  document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== tab))
  $('.s-panes').scrollTop = 0
  fillPick()
  // The AI apps are asked what they have only once their list is there to be read.
  if (tab === 'model') ownAgents.load()
  if (tab === 'storage') loadStorage()
  if (tab === 'printers') loadPrinters()
  if (tab === 'addons') loadCompute()
  if (tab === 'updates') loadUpdates()
}
document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    setTab(b.dataset.tab)
    markFound(b.dataset.tab)
  }
  // Each tab names its pane and the pane its tab, as a tab list does.
  const pane = document.querySelector(`[data-pane="${b.dataset.tab}"]`)
  b.id = `s-tab-${b.dataset.tab}`
  if (pane) {
    pane.id = `s-pane-${b.dataset.tab}`
    b.setAttribute('aria-controls', pane.id)
    pane.setAttribute('aria-labelledby', b.id)
  }
})
// Settings' tabs as the WAI-ARIA tabs pattern has them (AUDIT-2026-11-30 U14), standing one under another: up and down
// (left and right too) go to the tab before or after, round at the ends, Home and End to the first and last; the tab
// reached opens. Tabs not shown, Simple's or those the find field folds away, are passed by.
$('.tabs').addEventListener('keydown', (e) => {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  const shown = [...document.querySelectorAll('.tabs button')].filter((b) => b.getClientRects().length)
  if (!shown.length) return
  const on = ['ArrowRight', 'ArrowDown'].includes(e.key)
  const i = shown.indexOf(document.activeElement)
  const next = e.key === 'Home' ? shown[0] : e.key === 'End' ? shown.at(-1) : shown[(Math.max(i, 0) + (on ? 1 : shown.length - 1)) % shown.length]
  e.preventDefault()
  setTab(next.dataset.tab)
  next.focus()
})

// ---- The list in a narrow window: one box to choose from, filled from the tabs shown (style.css shows one or the other).
const tabOffered = (b) => !b.hidden && !(level() === 'simple' && b.classList.contains('eng'))
function fillPick() {
  $('#s-pick').innerHTML = [...document.querySelectorAll('.tab-group')]
    .map((g) => {
      const tabs = [...g.querySelectorAll('[data-tab]')].filter((b) => tabOffered(b) && !b.classList.contains('miss'))
      return tabs.length ? `<optgroup label="${esc(g.querySelector('.tab-h').textContent)}">${tabs.map((b) => `<option value="${b.dataset.tab}"${b.classList.contains('on') ? ' selected' : ''}>${esc(b.textContent)}</option>`).join('')}</optgroup>` : ''
    })
    .join('')
  // None marked as chosen (the open pane is not among those found): no line of the box says it is.
  if (![...document.querySelectorAll('.tabs button.on')].some((b) => tabOffered(b) && !b.classList.contains('miss'))) $('#s-pick').selectedIndex = -1
}
$('#s-pick').onchange = () => {
  const tab = $('#s-pick').value
  setTab(tab)
  markFound(tab)
}

// ---- "Find a setting" (STUDIO.md W33): the list down to the panes with the words typed, Enter or a click to the setting itself.
/** What is searched in a pane: each setting by its label, its buttons and headings, the words under them; nothing this level or this computer does not show. */
function settingsIn(pane) {
  return [...pane.querySelectorAll('label, legend, summary, h3, button, a, p')].filter((el) => !(level() === 'simple' && el.closest('.eng')) && !el.closest('[hidden]:not([data-pane])') && !(el.tagName !== 'LABEL' && el.closest('label')))
}
/** The setting in a pane that answers best: { el, s }, el null where only the pane's own name does; null for none. */
function bestIn(tab, query) {
  let best = null
  const s = score(query, tab.textContent)
  if (s !== null) best = { el: null, s }
  for (const el of settingsIn(document.querySelector(`[data-pane="${tab.dataset.tab}"]`))) {
    // Its own words first; those under it in small print, and what a list offers, after them.
    const more = [...el.querySelectorAll('small, option')].map((x) => x.textContent).join(' ')
    const own = [...el.childNodes].map((n) => (n.nodeType === 3 || !n.matches?.('small, select') ? (n.textContent ?? '') : '')).join(' ').trim()
    const at = score(query, own, more)
    // A sentence of help says less than a setting's own name.
    const rank = at === null ? null : at + (el.tagName === 'P' ? 10 : 0.5)
    if (rank !== null && (!best || rank < best.s)) best = { el, s: rank }
  }
  return best
}
function filterTabs() {
  const query = $('#s-find').value.trim()
  let any = false
  for (const b of document.querySelectorAll('.tabs button')) {
    const miss = Boolean(query) && !(tabOffered(b) && bestIn(b, query))
    b.classList.toggle('miss', miss)
    if (!miss && tabOffered(b)) any = true
  }
  // The keyboard gets into the list by the pane open, or the first found where that is folded away.
  const found = [...document.querySelectorAll('.tabs button')].filter((b) => tabOffered(b) && !b.classList.contains('miss'))
  const entry = found.find((b) => b.classList.contains('on')) ?? found[0]
  for (const b of document.querySelectorAll('.tabs button')) b.tabIndex = b === entry ? 0 : -1
  $('#s-find-none').textContent = any ? '' : t('No setting matches these words.')
  fillPick()
}
function clearFind() {
  $('#s-find').value = ''
  filterTabs()
}
let marked = null
/** The setting found in a pane just opened: scrolled to and lit for a moment. focus: the keyboard to it as well. */
function markFound(tab, { focus = false } = {}) {
  const query = $('#s-find').value.trim()
  if (!query) return
  const el = bestIn(document.querySelector(`.tabs [data-tab="${tab}"]`), query)?.el
  marked?.classList.remove('found')
  marked = el ?? null
  if (el) {
    for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true
    el.scrollIntoView({ block: 'center' })
    el.classList.add('found')
    setTimeout(() => el.classList.remove('found'), 2500)
  }
  if (!focus) return
  const control = el && (el.matches('button, a[href], summary') ? el : (el.control ?? el.querySelector('input, select, textarea, button')))
  ;(control ?? document.querySelector(`.tabs [data-tab="${tab}"]`)).focus({ preventScroll: true })
}
$('#s-find').addEventListener('input', filterTabs)
$('#s-find').addEventListener('keydown', (e) => {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    // Left to the form, Enter would press its first button.
    e.preventDefault()
    const query = $('#s-find').value.trim()
    if (!query) return
    const found = [...document.querySelectorAll('.tabs button')].filter(tabOffered).map((b) => ({ tab: b.dataset.tab, best: bestIn(b, query) })).filter((x) => x.best)
    if (!found.length) return
    const { tab } = found.reduce((a, b) => (b.best.s < a.best.s ? b : a))
    setTab(tab)
    markFound(tab, { focus: true })
  } else if (e.key === 'Escape' && $('#s-find').value) {
    // Esc empties the field first, and closes Settings the next time.
    e.preventDefault()
    clearFind()
  } else if (e.key === 'ArrowDown') {
    const first = [...document.querySelectorAll('.tabs button')].find((b) => b.tabIndex === 0 && b.getClientRects().length)
    if (!first) return
    e.preventDefault()
    first.focus()
  }
})
// "Show advanced settings" pressed here: the engineer's panes join the list.
new MutationObserver(() => dlg.open && filterTabs()).observe(document.body, { attributes: true, attributeFilter: ['data-level'] })
$('#s-provider').onchange = showProviderFields
$('#btn-settings').onclick = () => openSettings()

const dirty = () => snapshot && JSON.stringify(collectSettings()) !== JSON.stringify(snapshot)
export async function closeSettings() {
  if (dirty() && !(await ask(t('Close without saving your changes?'), { ok: t('Discard changes') }))) return
  dlg.close()
}
$('#s-close').onclick = closeSettings
$('#s-cancel').onclick = closeSettings
// Esc from the key itself, as the sketch editor takes it: the browser's own Esc lets a dialog refuse it only once without
// a click between, and a second one closed Settings whatever "Close without saving…?" was answered (AUDIT-2026-11-30 U8).
dlg.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return
  e.preventDefault()
  closeSettings()
})
dlg.addEventListener('cancel', (e) => {
  e.preventDefault()
  closeSettings()
})

// The language, beside Settings' title: each in its own words; Automatic follows
// this computer. Saved with the rest, and the page shown again in it.
function fillLanguages() {
  const chosen = state.settings.ui?.language ?? 'auto'
  const own = LANGUAGES.find((l) => l.code === pickLanguage('auto', navigator.languages))
  $('#s-lang').innerHTML =
    `<option value="auto">${esc(t('Automatic ({language})', { language: own.name }))}</option>` +
    LANGUAGES.map((l) => `<option value="${l.code}" lang="${l.code}">${esc(l.name)}</option>`).join('')
  $('#s-lang').value = chosen
  $('#s-sizes').value = state.settings.ui?.sizes ?? 'mm'
}

export function collectSettings() {
  const prov = $('#s-provider').value
  const patch = {
    llm: { provider: prov, maxSteps: Number($('#s-steps').value), maxCostUsd: $('#s-spend').value === '' ? 5 : Number($('#s-spend').value), effort: $('#s-effort').value, vision: $('#s-vision').checked },
    reviewer: { enabled: $('#r-enabled').checked, provider: $('#r-provider').value, model: $('#r-model').value.trim() },
    fallback: { enabled: $('#f-enabled').checked, provider: $('#f-provider').value, model: $('#f-model').value.trim(), cloudOk: $('#f-cloud').checked },
    pipeline: {
      useLlm: $('#s-usellm').checked,
      defaultTolerance: Number($('#p-tol').value) > 0 ? Number($('#p-tol').value) : null,
      maxTriangles: Number($('#p-maxtri').value) || 400000,
      fillHolesUnderMm: Number($('#p-holes').value) || 0,
      removeIslands: $('#p-islands').checked,
      removeMarkers: $('#p-markers').checked,
      lookFirst: $('#p-look').checked,
      exportStl: $('#p-stl').checked,
      export3mf: $('#p-3mf').checked,
      keepScanFrame: $('#p-frame').checked,
      ownAgent: $('#s-agent-default').checked,
      seedFromRoute: $('#s-seed').checked,
      printClearanceMm: $('#p-clear').value === '' ? 0.15 : Number($('#p-clear').value),
    },
    engine: { showWindow: $('#e-show').checked, browserPath: $('#e-browser').value.trim(), graphics: $('#e-graphics').value || 'auto' },
    inbox: { enabled: $('#i-enabled').checked, folder: $('#i-folder').value.trim(), results: $('#i-results').value.trim() },
    watched: { enabled: $('#w-enabled').checked, folder: $('#w-folder').value.trim(), preset: $('#w-preset').value, results: $('#w-results').value.trim() },
    addons: Object.fromEntries(addonBlocks().map((b) => [b.dataset.addon, b.querySelector('[data-a="on"]').checked])),
    scanners: Object.fromEntries(addonBlocks().map((b) => [b.dataset.addon, { watch: b.querySelector('[data-a="watch"]').checked, folder: b.querySelector('[data-a="folder"]').value.trim(), ...(b.querySelector('[data-a="go"]') ? { go: b.querySelector('[data-a="go"]').value } : {}) }])),
    capture: { compute: $('#a-compute').value || 'auto' },
    ui: { mouseStyle: styleName($('#s-mouse').value), toolKeys: studioKeysSet(), language: $('#s-lang').value, sizes: $('#s-sizes').value, onClose: $('#i-close').value || 'ask' },
    privacy: { hideNames: $('#s-hide-names').checked },
    report: { company: $('#b-company').value.trim() },
    cleanup: cleanupRules(),
    cleaning: { beforeRuns: $('#p-cleanfirst').checked },
    updates: { check: $('#u-check').checked, feed: $('#u-feed').value.trim(), channel: $('#u-channel').value },
    keys: { [prov]: { apiKey: $('#s-key').value, baseUrl: $('#s-base').value.trim() } },
  }
  if (!state.providers[prov]?.local) patch.llm.model = $('#s-model').value.trim()
  else if (prov !== state.settings.llm.provider) patch.llm.model = ''
  return settingsPatch(patch)
}
// Settings › AI model: the command and the Claude Desktop entry for the person's own AI agent, copied.
for (const b of document.querySelectorAll('#s-agent [data-copy]')) {
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($(`#${b.dataset.copy}`).textContent)
      notify(t('Copied.'))
    } catch (err) {
      fail(err)
    }
  })
}
/**
 * A keyed provider's address changed with no key typed beside it: the service sends a key only to the address it
 * was saved for, so the saved one would be dropped (PLAN SEC-2). Asked first: change the address, or keep the old one.
 */
async function confirmKeyAddress(patch) {
  for (const [prov, v] of Object.entries(patch.keys ?? {})) {
    const k = state.settings.keys?.[prov]
    const p = state.providers[prov]
    if (!k || !p || !v || !('baseUrl' in v) || (typeof v.apiKey === 'string' && v.apiKey.trim())) continue
    if (!(k.hasKey && k.storage !== 'env') && k.storage !== 'locked') continue
    const norm = (u) => String(u || p.baseUrl || '').trim().replace(/\/+$/, '')
    if (norm(v.baseUrl) === norm(k.baseUrl)) continue
    let host = norm(v.baseUrl)
    try {
      host = new URL(host).host
    } catch {
      /* not an address: the service says so */
    }
    const change = await ask(t('{provider} will be reached at {address}. A key is sent only to the address it was saved for, so the saved key is removed: paste the key for the new address.', { provider: p.label, address: host }), {
      ok: t('Change the address'),
      cancel: t('Keep the old address'),
    })
    if (!change) {
      v.baseUrl = k.baseUrl
      $('#s-base').value = k.baseUrl
    }
  }
}
/** Said after a save that dropped a key for a changed address (the service's keyDropped); null when none was. */
const keyDroppedText = (view) => (view?.keyDropped ? t('The key for {provider} was removed with its old address: paste the key for the new one.', { provider: state.providers[view.keyDropped.provider]?.label ?? view.keyDropped.provider }) : null)

/**
 * The inbox switched on, or moved, to a folder that already holds scans (PLAN COST-3): each would be a run at once,
 * a paid one with a cloud model. Asked first, with what it would cost: build them all now, or only the scans saved
 * there from now on (the safe answer, and Esc's).
 */
async function confirmInboxScans(patch) {
  const was = state.settings.inbox
  const now = patch.inbox
  if (!now?.enabled || (was.enabled && (now.folder || '') === (was.folder || ''))) return
  let n
  let c = null
  try {
    n = (await api(`/api/inbox/waiting?${now.folder ? `folder=${encodeURIComponent(now.folder)}` : 'default'}`)).scans
    if (n) c = await api('/api/cost')
  } catch {
    return
  }
  if (!n) return
  const model = c?.model || t('the model')
  const paid = c && !['none', 'local'].includes(c.part.basis)
  const cost = !paid ? t('Built now, they run one after another.') : c.part.usd != null ? t('Built now, they would cost about {cost} with {model}.', { cost: usd(c.part.usd * n), model }) : t('Built now, each would be a paid run with {model}, its cost not known.', { model })
  const all = await ask(`${tn(n, 'The inbox folder already holds {n} scan.', 'The inbox folder already holds {n} scans.')} ${cost} ${t('Build them now, or only the scans saved there from now on?')}`, {
    ok: tn(n, 'Build it now', 'Build all {n} now'),
    cancel: t('Only new scans'),
    safe: true,
  })
  if (!all) patch.inboxFromNow = true
}

/**
 * The watched folder switched on, or moved, to a folder that already holds scans not cleaned yet (CLEANUP.md K77):
 * each would be cleaned at once. Asked first: clean them all now, or only the scans saved there from now on (Esc's).
 */
async function confirmWatchedScans(patch) {
  const was = state.settings.watched ?? {}
  const now = patch.watched
  if (!now?.enabled || !now.folder || (was.enabled && now.folder === (was.folder || ''))) return
  let n
  try {
    n = (await api(`/api/watched/waiting?folder=${encodeURIComponent(now.folder)}`)).scans
  } catch {
    return
  }
  if (!n) return
  const all = await ask(`${tn(n, 'The watched folder already holds {n} scan.', 'The watched folder already holds {n} scans.')} ${t('Clean them now, or only the scans saved there from now on?')}`, {
    ok: tn(n, 'Clean it now', 'Clean all {n} now'),
    cancel: t('Only new scans'),
    safe: true,
  })
  if (!all) patch.watchedFromNow = true
}

/**
 * A number in Settings the service would not keep as typed: below its box's least, above its most, or not a number.
 * The service puts such a number back to its default or its limit without a word, and Settings said "Saved" over it
 * (AUDIT-2026-11-30 U9). Its tab opened and the box focused; the words for it, or null when every number will do.
 * A box in a part switched off (inert) or hidden is not sent as typed, so not asked about.
 */
function refusedNumber() {
  for (const el of dlg.querySelectorAll('input[type="number"]')) {
    if (el.closest('[inert]') || el.closest('[hidden]:not([data-pane])')) continue
    const v = el.validity
    // A step off the box's own (spend 0.3 in steps of 0.5) is kept as typed: only the range and the number itself count.
    if (!(v.rangeUnderflow || v.rangeOverflow || v.badInput)) continue
    const pane = el.closest('[data-pane]')
    if (pane) setTab(pane.dataset.pane)
    el.focus()
    const label = el.labels?.[0]
    const field = label ? [...label.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ').trim().replace(/[\s,:]+$/, '') : el.id
    const vars = { field, min: el.matches('[data-mm]') ? len(el.min) : num(el.min), max: el.matches('[data-mm]') ? len(el.max) : num(el.max) }
    return el.max !== '' ? t('Not saved: {field} takes a number from {min} to {max}.', vars) : t('Not saved: {field} takes a number of {min} or more.', vars)
  }
  return null
}

async function saveSettings() {
  const refused = refusedNumber()
  if (refused) throw new Error(refused)
  const patch = collectSettings()
  // Another language or unit is on every line of the page: shown afresh in it.
  const relang = patch.ui.language !== (state.settings.ui?.language ?? 'auto') || patch.ui.sizes !== (state.settings.ui?.sizes ?? 'mm')
  // The own-agent default changed: the next scan's box follows it now, not on the next start.
  if (patch.pipeline.ownAgent !== (state.settings.pipeline?.ownAgent === true)) $('#next-agent').checked = patch.pipeline.ownAgent
  await confirmKeyAddress(patch)
  await confirmInboxScans(patch)
  await confirmWatchedScans(patch)
  const view = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) })
  if (patch.pipeline.useLlm) {
    try {
      localStorage.removeItem('skipModel')
    } catch {
      /* nothing kept */
    }
  }
  if (relang) return location.reload()
  await refresh()
  applyMouseStyle()
  fillStudioKeys(state.settings.ui?.toolKeys)
  tellStudio(state.settings.ui?.toolKeys)
  $('#s-key').value = ''
  showProviderFields()
  snapshot = collectSettings()
  loadUpdates().catch(() => {})
  loadScans()
  if (detail) trackChanges()
  return view
}
$('#s-save').onclick = async () => {
  try {
    const view = await saveSettings()
    dlg.close()
    notify(keyDroppedText(view) ?? t('Saved'))
  } catch (e) {
    $('#s-saved').textContent = e.message
  }
}
/** Save part of the settings: what one button needs, the rest left as typed. */
export async function savePart(pick) {
  const now = collectSettings()
  const part = pick(now)
  await confirmKeyAddress(part)
  const view = await api('/api/settings', { method: 'POST', body: JSON.stringify(part) })
  const dropped = keyDroppedText(view)
  if (dropped) notify(dropped)
  for (const k of Object.keys(part)) snapshot[k] = now[k]
  if (part.keys) {
    $('#s-key').value = ''
    snapshot.keys = collectSettings().keys
    setState(await api('/api/state'))
    $('#s-key-state').textContent = keyState(state.settings.keys[$('#s-provider').value], state.providers[$('#s-provider').value])
  }
}

// The model pickers: a search box over a scrollable list in the page. Picking a
// model fills the model box; the box still takes any id typed by hand.
const pickers = {}
function makePicker(prefix) {
  const p = { models: [], input: $(`#${prefix}-model`), box: $(`#${prefix}-picker`), filter: $(`#${prefix}-models-filter`), list: $(`#${prefix}-models`), note: $(`#${prefix}-models-note`) }
  const option = (m) => {
    const extra = [m.vision ? t('images') : '', m.context ? `${num(Math.round(m.context / 1000))}k` : '', m.price && Number.isFinite(m.price.input) ? t('${input}/${output} per M', { input: num(m.price.input, 2), output: num(m.price.output, 2) }) : ''].filter(Boolean).join(' · ')
    return `<option value="${esc(m.id)}"${m.id === p.input.value.trim() ? ' selected' : ''}>${esc(m.name && m.name !== m.id ? `${m.name} — ${m.id}` : m.id)}${extra ? ` (${esc(extra)})` : ''}</option>`
  }
  p.render = () => {
    const q = p.filter.value.trim().toLowerCase()
    const shown = q ? p.models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q)) : p.models
    const { suggested, rest } = frontierFirst(shown)
    p.list.innerHTML = suggested.length
      ? `<optgroup label="${esc(t('Suggested: frontier models'))}">${suggested.map(option).join('')}</optgroup><optgroup label="${esc(t('All models'))}">${rest.map(option).join('')}</optgroup>`
      : rest.map(option).join('')
    const found = [...new Set(p.models.filter(frontierOf).map((m) => frontierOf(m).label))]
    const hint = found.length
      ? ` · ${t('suggested: {models}', { models: found.join(', ') })}`
      : ` · ${t('no frontier model in this list ({models} do this best)', { models: FRONTIER.map((f) => f.label).join(', ') })}`
    p.note.textContent = (q ? tn(p.models.length, '{shown} of {n} model that can use tools', '{shown} of {n} models that can use tools', { shown: shown.length }) : tn(p.models.length, '{n} model that can use tools', '{n} models that can use tools')) + hint
  }
  p.filter.oninput = p.render
  // Arrow down from the search box goes into the list.
  p.filter.onkeydown = (e) => {
    if (e.key === 'ArrowDown' && p.list.options.length) {
      e.preventDefault()
      p.list.focus()
      if (p.list.selectedIndex < 0) p.list.selectedIndex = 0
      p.input.value = p.list.value
    }
  }
  p.list.onchange = () => (p.input.value = p.list.value)
  p.list.ondblclick = () => {
    p.input.value = p.list.value
    p.box.hidden = true
  }
  p.load = async (provider) => {
    p.note.textContent = t('Loading…')
    try {
      const { models } = await api(`/api/models?provider=${provider}`)
      p.models = models.filter((m) => m.tools !== false)
      p.filter.value = ''
      p.box.hidden = !p.models.length
      p.render()
      if (p.models.length) p.filter.focus()
    } catch (err) {
      p.box.hidden = true
      p.note.textContent = err.message
    }
  }
  pickers[prefix] = p
  return p
}
makePicker('s')
makePicker('r')
// Listing a provider's models needs its key: that, and nothing else, is saved first.
$('#s-load-models').onclick = async () => {
  try {
    await savePart((s) => ({ keys: s.keys }))
  } catch (err) {
    pickers.s.note.textContent = err.message
    return
  }
  pickers.s.load($('#s-provider').value)
}
$('#r-load-models').onclick = () => pickers.r.load($('#r-provider').value)
$('#s-test').onclick = async () => {
  try {
    await saveSettings()
  } catch (err) {
    $('#s-test-out').textContent = err.message
    return
  }
  $('#s-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'llm' }) })
    $('#s-test-out').textContent = r.ok ? t('OK: {model} can call tools', { model: r.model }) : t('The model answered but did not call the tool: {text}', { text: r.text })
  } catch (err) {
    $('#s-test-out').textContent = err.message
  }
}
$('#r-provider').onchange = () => {
  pickers.r.box.hidden = true
  pickers.r.note.textContent = ''
}
$('#r-test').onclick = async () => {
  try {
    await saveSettings()
  } catch (err) {
    $('#r-test-out').textContent = err.message
    return
  }
  $('#r-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'reviewer' }) })
    $('#r-test-out').textContent = r.ok ? t('OK: {model}', { model: r.model }) : t('Answered without the tool: {text}', { text: r.text })
  } catch (err) {
    $('#r-test-out').textContent = err.message
  }
}
$('#f-test').onclick = async () => {
  try {
    await saveSettings()
  } catch (err) {
    $('#f-test-out').textContent = err.message
    return
  }
  $('#f-test-out').textContent = t('Testing…')
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'fallback' }) })
    $('#f-test-out').textContent = r.ok ? t('OK: {model}', { model: r.model }) : t('Answered without the tool: {text}', { text: r.text })
  } catch (err) {
    $('#f-test-out').textContent = err.message
  }
}
$('#e-restart').onclick = async () => {
  $('#e-msg').textContent = t('Restarting…')
  try {
    await savePart((s) => ({ engine: s.engine }))
    await api('/api/engine/stop', { method: 'POST' })
    await api('/api/engine/start', { method: 'POST', body: '{}' })
    $('#e-msg').textContent = t('Running')
  } catch (err) {
    $('#e-msg').textContent = err.message
  }
  refresh()
}
