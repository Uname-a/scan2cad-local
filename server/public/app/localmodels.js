// SPDX-License-Identifier: AGPL-3.0-only
// Local models (Settings › AI model): what fits this computer, downloads, use.

import { $, api, esc, state } from './core.js'
import { num } from '../format.js'
import { language, t } from '../i18n.js'
import { ask, fail } from '../ui.js'
import { openSetup, refresh, renderHeader } from './header.js'

export let localData = null
export let localLoading = false
const RUNTIME_OF = { local: 'builtin', ollama: 'ollama', lmstudio: 'lmstudio' }
const GiB = 1024 ** 3
const gb = (b) => `${num(b / GiB, b >= 10 * GiB ? 0 : 1)} GB`
/**
 * A download's progress in words. The service says it in English, with the runtime's own words in it (Ollama's
 * "pulling manifest"): in another language, its share done in that language instead (AUDIT-2026-11-30 U13).
 */
const downloadWords = (d) => (language() === 'en' || !Number.isFinite(d.percent) ? d.status || '' : t('Downloading… {pct} %', { pct: num(d.percent) }))

export async function loadLocal(refreshIt = false) {
  localLoading = true
  try {
    localData = await api(`/api/local${refreshIt ? '?refresh' : ''}`)
  } catch (err) {
    localData = { error: err.message, installed: [], suggestions: [], runtimes: {}, downloads: {} }
  } finally {
    localLoading = false
  }
  renderLocal()
  if (state) renderHeader()
}

/** Where a model would run and how fast, as estimated for this computer: the time a part takes for everyone, the rest for the engineer. */
function fitTag(plan) {
  if (!plan) return ''
  if (plan.fit === 'no') return `<span class="pill bad">${esc(plan.device === 'cpu' ? t('too large for the RAM a model may use') : t('too large for this computer'))}</span>`
  const where = plan.fit === 'gpu' ? 'GPU' : plan.fit === 'experts' ? t('GPU + experts in RAM') : plan.fit === 'partial' ? 'GPU + RAM' : t('CPU only')
  const slow = plan.minutesPerPart > (localData?.budgetMinutes ?? 30)
  const speed = plan.tokensPerSecond
    ? `<span class="pill ${slow ? 'warn' : ''}" title="${esc(t('~{tps} tokens/s · ~{min} min a part', { tps: num(plan.tokensPerSecond), min: num(plan.minutesPerPart) }))}">${esc(t('about {min} min a part', { min: num(plan.minutesPerPart) }))}</span>`
    : ''
  return `${speed}<span class="pill eng ${plan.fit === 'gpu' ? 'ok' : slow ? 'warn' : ''}">${esc(where)} · ${esc(t('{k}k context', { k: Math.round(plan.contextTokens / 1024) }))}</span>`
}

function hwLine(hw) {
  if (!hw) return ''
  const g = hw.usable?.gpu
  const m = hw.memory
  const from = hw.bandwidth?.ramFrom === 'measured' ? `, ${t('measured')}` : hw.bandwidth?.ramFrom === 'assumed' ? `, ${t('assumed')}` : ''
  const ram = `${gb(hw.ramBytes)}${m?.type ? ` ${m.type}${m.mtps ? `-${m.mtps}` : ''}` : ''} RAM${hw.bandwidth ? ` (~${num(Math.round(hw.bandwidth.ramGBs))} GB/s${from})` : ''}`
  const where =
    hw.usable?.where === 'cpu'
      ? t('no suitable GPU: models run on the CPU, {gb} for a model', { gb: gb(hw.cpuUsable ?? 0) })
      : hw.usable?.where === 'unified'
        ? t('{gb} for models', { gb: gb(hw.usable.bytes) })
        : t('{gpu} for a model on the GPU, {cpu} on the CPU', { gpu: gb(hw.usable.bytes), cpu: gb(hw.cpuUsable ?? 0) })
  return `${g ? `${esc(g.name)} · ${gb(g.vramBytes)}${g.unified ? ` ${esc(t('unified memory'))}` : ''}` : esc(hw.cpu)} · ${esc(ram)} · ${esc(where)}`
}

function whyLine() {
  const r = localData?.recommendation
  if (!r) return ''
  const mode = localData.device === 'auto' ? t('Auto picks') : localData.device === 'cpu' ? t('On the CPU alone, the pick is') : t('On the GPU, the pick is')
  return `${mode} ${r.text}`
}
async function setDevice(device) {
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ llm: { device } }) })
  await refresh()
  await loadLocal()
}
document.addEventListener('change', (e) => {
  if (e.target.matches('select[data-device-select]')) setDevice(e.target.value).catch(fail)
})

const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`

function downloadRow(runtime, s) {
  const d = localData.downloads?.[`${runtime}:${s.id}`]
  const busy = d && !d.done && !d.error
  return `<li class="model" data-key="${runtime}:${s.id}">
    <span class="mn">${esc(s.label)} <span class="dim small">${esc(s.params)}</span></span>
    <span class="acts">${busy ? `<button type="button" class="ghost" data-cancel="${s.id}">${esc(t('Cancel'))}</button>` : `<button type="button" class="${s.id === localData.recommended ? 'primary' : ''}" data-download="${s.id}" ${s.plan.fit === 'no' ? 'disabled' : ''}>${esc(t('Download'))}</button>`}</span>
    <span class="tags">${fitTag(s.plan)}${s.vision ? pill('', t('reads pictures')) : ''}${s.id === localData.recommended ? pill('ok', t('recommended for this computer')) : ''}</span>
    <span class="meta">${esc(t('{size} download', { size: gb(s.sizeBytes) }))} · ${esc(s.note)}${d?.error ? ` · <span style="color: var(--bad)">${esc(d.error)}</span>` : ''}</span>
    ${busy ? `<div class="progress"><div style="width: ${d.percent || 1}%"></div></div><span class="meta">${esc(downloadWords(d))}</span>` : ''}
  </li>`
}

export function renderLocal() {
  const box = $('#s-local')
  if (!box || box.hidden || !localData) return
  const runtime = RUNTIME_OF[$('#s-provider').value]
  const rt = localData.runtimes?.[runtime]
  $('#l-hw').innerHTML = localData.error ? esc(localData.error) : hwLine(localData.hardware)
  const sel = $('#l-device')
  if (sel && !localData.error) {
    const offered = localData.devices ?? ['gpu', 'cpu']
    for (const o of sel.options) o.disabled = o.value !== 'auto' && !offered.includes(o.value)
    sel.value = state.settings.llm.device ?? 'auto'
    $('#l-why').textContent = whyLine()
  }
  const current = state.settings.llm.provider === $('#s-provider').value ? state.settings.llm.model : null
  const mine = (localData.installed ?? []).filter((m) => m.runtime === runtime)
  if (rt && !rt.installed) {
    $('#l-installed').innerHTML = `<li class="dim small">${esc(t('{runtime} is not installed on this computer. “This computer (built in)” needs nothing extra.', { runtime: rt.label }))}</li>`
  } else {
    $('#l-installed').innerHTML = mine.length
      ? mine
          .map(
            (m) => `<li class="model ${m.id === current ? 'sel' : ''}">
        <span class="mn">${esc(m.name)}</span>
        <span class="acts">${m.id === current ? pill('ok', t('in use')) : `<button type="button" data-use="${esc(m.id)}" ${m.plan.fit === 'no' && !m.cloud ? 'disabled' : ''}>${esc(t('Use'))}</button>`}${runtime === 'builtin' && rt?.loaded?.id === m.id ? `<button type="button" class="ghost" data-unload="${esc(m.id)}" title="${esc(t('Loaded in memory. Unload it to give its memory back now; it unloads by itself after {min} minutes unused.', { min: localData.unloadAfterMin ?? 10 }))}">${esc(t('Unload'))}</button>` : ''}${m.source === 'downloaded' ? `<button type="button" class="ghost danger" data-remove="${esc(m.id)}">${esc(t('Remove'))}</button>` : ''}</span>
        <span class="tags">${m.cloud ? pill('warn', t('runs on Ollama’s servers: the part is sent there')) : fitTag(m.plan)}${m.vision ? pill('', t('reads pictures')) : ''}${m.tools === false ? pill('warn', t('not trained for tools')) : ''}</span>
        <span class="meta">${m.sizeBytes ? gb(m.sizeBytes) : ''}${m.params ? ` · ${esc(m.params)}` : ''}${m.source && m.source !== 'downloaded' ? ` · ${esc(t('from {source}', { source: m.source }))}` : ''}</span>
      </li>`,
          )
          .join('')
      : `<li class="dim small">${esc(t('No models yet. Download one below.'))}</li>`
  }
  const field = runtime === 'builtin' ? 'hf' : runtime
  $('#l-catalogue').innerHTML = rt?.installed === false
    ? ''
    : (localData.suggestions ?? []).filter((s) => s[field] && !s.installed).map((s) => downloadRow(runtime, s)).join('') || `<li class="dim small">${esc(t('Every suggested model is already here.'))}</li>`
}

async function useLocal(runtime, id) {
  await api('/api/local/use', { method: 'POST', body: JSON.stringify({ runtime, id }) })
  try {
    localStorage.removeItem('skipModel')
  } catch {
    /* nothing kept */
  }
  await refresh()
  if (!$('#settings').open) return
  $('#s-provider').value = Object.keys(RUNTIME_OF).find((p) => RUNTIME_OF[p] === runtime)
  renderLocal()
}

async function startDownload(runtime, id) {
  localData.downloads = { ...localData.downloads, [`${runtime}:${id}`]: { percent: 0, status: t('Starting…'), done: false, error: null } }
  renderLocal()
  await api('/api/local/download', { method: 'POST', body: JSON.stringify({ runtime, id }) })
}

export async function onLocalProgress(msg) {
  if (!localData) return
  localData.downloads = { ...localData.downloads, [msg.key]: msg }
  if (msg.done) return loadLocal(true)
  // Update the bar in place rather than redrawing the lists on every tick.
  for (const row of document.querySelectorAll(`[data-key="${msg.key}"] .progress div`)) row.style.width = `${msg.percent || 1}%`
  for (const words of document.querySelectorAll(`[data-key="${msg.key}"] .progress + .meta`)) words.textContent = downloadWords(msg)
  if (!document.querySelector(`[data-key="${msg.key}"] .progress`)) renderLocal()
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('#s-local button')
  if (!btn) return
  const runtime = RUNTIME_OF[$('#s-provider')?.value] ?? 'builtin'
  if (btn.dataset.use) useLocal(runtime, btn.dataset.use).catch(fail)
  else if (btn.dataset.download) startDownload(runtime, btn.dataset.download).catch(fail)
  else if (btn.dataset.cancel) api('/api/local/cancel', { method: 'POST', body: JSON.stringify({ runtime, id: btn.dataset.cancel }) }).catch(fail)
  else if (btn.dataset.unload) api('/api/local/unload', { method: 'POST', body: '{}' }).then(() => loadLocal(true)).catch(fail)
  else if (btn.dataset.remove) {
    if (await ask(t('Remove this model from this computer?'), { danger: true })) api('/api/local/remove', { method: 'POST', body: JSON.stringify({ id: btn.dataset.remove }) }).then(() => loadLocal(true)).catch(fail)
  }
})
$('#l-setup').onclick = () => openSetup()
$('#l-refresh').onclick = () => loadLocal(true)
