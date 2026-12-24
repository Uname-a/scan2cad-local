// SPDX-License-Identifier: AGPL-3.0-only
// The window's head: the engine and the model, what needs attention, and the
// first set-up; and the state read again from the service.

import { $, api, setState, state } from './core.js'
import { renderCalibrations } from '../calibration.js'
import { refreshCost, renderPresets } from '../choices.js'
import { t } from '../i18n.js'
import { liveState } from '../live.js'
import { isCloudModel } from '../whichmodel.js'
import { fail, notify } from '../ui.js'
import { localData } from './localmodels.js'
import { renderJobs } from './parts.js'
import { openSettings } from './settings.js'
import { sayPaid, takeFiles } from './newscan.js'
import { heldFiles, setHeldFiles } from './upload.js'

export async function refresh() {
  setState(await api('/api/state'))
  liveState(state)
  renderHeader()
  renderSetup()
  renderJobs()
  $('#inbox-line').textContent = state.settings.inbox.enabled ? t('Inbox: {folder}', { folder: state.inbox.folder }) : ''
  $('#inbox-line').title = state.settings.inbox.enabled ? state.inbox.folder : ''
  // Settings found damaged at this start were moved aside and the defaults used: say where the old file is.
  const dmg = state.settings.damaged
  $('#settings-damaged').hidden = !dmg
  $('#settings-damaged').textContent = dmg ? t('Your settings file could not be read, so the defaults are in use and your API keys need entering again. The old file was kept as {file}.', { file: dmg.file }) : ''
  renderPresets()
  renderCalibrations()
  refreshCost()
  sayPaid()
}

function modelLabel(s) {
  if (!s.pipeline.useLlm) return s.pipeline.ownAgent ? { text: t('Your own AI app'), cls: 'ok' } : { text: t('Built-in route (no AI model)'), cls: '' }
  const p = state.providers[s.llm.provider]
  const k = s.keys[s.llm.provider]
  if (p?.needsKey && !k?.hasKey) return { text: t('{provider}: no key', { provider: p.label }), cls: 'warn' }
  if (!s.llm.model && !p?.defaultModel) return { text: t('{provider}: no model', { provider: p?.label }), cls: 'warn' }
  if (p?.local && isCloudModel(s.llm.provider, s.llm.model)) return { text: t('{model} on Ollama’s servers', { model: s.llm.model }), cls: 'ok' }
  if (p?.local) {
    const ctx = s.llm.contextTokens ? ` · ${Math.round(s.llm.contextTokens / 1024)}k` : ''
    return { text: t('{model} on this computer', { model: localName(s.llm.model) }) + ctx, cls: 'ok' }
  }
  return { text: `${p?.label} · ${s.llm.model || p.defaultModel}${state.llmLocal ? ` (${t('local')})` : ''}`, cls: 'ok' }
}

function localName(id) {
  const m = localData?.installed?.find((x) => x.id === id) ?? localData?.suggestions?.find((x) => x.id === id)
  return m?.name ?? m?.label ?? String(id).replace(/^found:/, '').split('/').pop().replace(/\.gguf$/i, '')
}

// A start of the engine asked from here that failed: its message, until the engine runs. The state says why only while
// the engine has a client to ask (service engineState's error); one that never started has none, and the failure was
// said in the setup card the next refresh hides (AUDIT-2026-11-30 U4).
let startFailed = null
/** Why the engine is off, when that is trouble: the service's word for it, else the start from here that failed. */
const engineTrouble = (e) => (e.connected || (e.running && !e.error) ? null : (e.error ?? startFailed))

// What the header says in Simple: nothing while all is well, one warning when not.
let chipAction = null
export function renderHeader() {
  const e = state.engine
  if (e.connected || (e.running && !e.error)) startFailed = null
  const pe = $('#pill-engine')
  pe.textContent = e.connected ? t('Engine ready · Banana Scan {version}', { version: e.version ?? '' }) : e.running ? t('Engine starting…') : t('Engine off')
  pe.className = `pill ${e.connected ? 'ok' : e.running ? 'warn' : ''}`
  const m = modelLabel(state.settings)
  const pm = $('#pill-model')
  pm.textContent = m.text
  pm.className = `pill ${m.cls}`
  const chip = $('#warn-chip')
  chipAction = null
  chip.title = ''
  // Off is no trouble (a job starts it); off with an error is, and the error is the chip's tooltip.
  const trouble = engineTrouble(e)
  if (state.settings.engine.consent && trouble) {
    chip.textContent = t('The engine is off: start it')
    chip.title = trouble
    chipAction = () => startEngine()
  } else if (m.cls === 'warn') {
    chip.textContent = t('The AI model needs setting up')
    chipAction = () => openSettings('model')
  }
  chip.hidden = !chipAction
  chip.classList.toggle('simple-only', true)
}
$('#warn-chip').onclick = () => chipAction?.()
// The engineer's pills open their settings: the engine's, the AI model's.
$('#pill-engine').onclick = () => openSettings('engine')
$('#pill-model').onclick = () => openSettings('model')

async function startEngine() {
  try {
    notify(t('Starting… (the first start takes a few seconds)'))
    await api('/api/engine/start', { method: 'POST', body: '{}' })
    startFailed = null
  } catch (err) {
    if (!err?.quiet) startFailed = err.message
    fail(err)
  }
  refresh()
}

function modelChosen(s) {
  if (!s.pipeline.useLlm || s.pipeline.ownAgent) return true
  const p = state.providers[s.llm.provider]
  return (!p?.needsKey || s.keys[s.llm.provider]?.hasKey) && Boolean(s.llm.model || p?.defaultModel)
}

// First run: the setup alone, until the engine is started.
export function renderSetup() {
  const s = state.settings
  let skipped = false
  try {
    skipped = localStorage.getItem('skipModel') === '1'
  } catch {
    /* asked again */
  }
  const modelOk = modelChosen(s) || skipped || s.setup?.done === true
  const consentOk = s.engine.consent
  const needed = !(modelOk && consentOk)
  $('#setup').hidden = !needed
  document.body.classList.toggle('first-run', needed)
  // The setup says it all: no warning over it.
  if (needed) $('#warn-chip').hidden = true
  $('#setup-model').classList.toggle('done', modelOk)
  $('#setup-consent').classList.toggle('done', consentOk)
  // Step 1 ticked: the choice that ticked it marked, "Not now" too, rather than three buttons alike (AUDIT-2026-11-30 U12).
  const picked = !modelOk ? null : s.pipeline.ownAgent ? 'agent' : !s.pipeline.useLlm ? 'skip-model' : state.providers[s.llm.provider]?.local ? 'local' : 'cloud'
  for (const id of ['local', 'cloud', 'agent', 'skip-model']) $(`#setup-${id}`).setAttribute('aria-pressed', String(picked === id))
}

// The setup wizard (setup.html) in this window, back here when it is done.
export const openSetup = (choice) => (location.href = `/setup.html?back${choice ? `&choice=${choice}` : ''}`)
$('#setup-local').onclick = () => openSetup('local')
$('#setup-cloud').onclick = () => openSetup('cloud')
$('#setup-agent').onclick = () => openSetup('agent')
$('#setup-skip-model').onclick = async () => {
  try {
    localStorage.setItem('skipModel', '1')
  } catch {
    /* the setting says it too */
  }
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { useLlm: false, ownAgent: false } }) })
  refresh()
}
$('#setup-consent-btn').onclick = async () => {
  $('#setup-consent-msg').textContent = t('Starting… (the first start takes a few seconds)')
  let failed = null
  try {
    await api('/api/engine/start', { method: 'POST', body: JSON.stringify({ consent: true }) })
    $('#setup-consent-msg').textContent = ''
    startFailed = null
  } catch (err) {
    failed = err
    if (!err?.quiet) startFailed = err.message
    $('#setup-consent-msg').textContent = err.message
  }
  await refresh()
  // The consent is kept even when the start fails, so the setup card, and the message in it, may be gone: said again
  // where it stays to be read, with the header's chip to start it again (AUDIT-2026-11-30 U4).
  if (failed && $('#setup').hidden) fail(failed)
  // A scan dropped before: in now.
  if (heldFiles && state.settings.engine.consent) {
    const files = heldFiles
    setHeldFiles(null)
    takeFiles(files).catch(fail)
  }
}
