// SPDX-License-Identifier: AGPL-3.0-only
// The AI model's setup (setup.html): where the AI runs, the local runner and
// the GPU it can use, the device, the model — downloaded, checked and put in
// use — or a cloud provider, its key (kept by the system's secure store) and
// model. Run by the installer (?installer), on first start, and from Settings.

import { num } from './format.js'
import { frontierFirst } from './frontier.js'
import { agentList, anyReady } from './ownagents.js'
import { t, loadLanguage, translatePage, pickLanguage } from './i18n.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const GiB = 1024 ** 3
const gb = (b) => `${num(b / GiB, b >= 10 * GiB ? 0 : 1)} GB`
const params = new URLSearchParams(location.search)
const fromInstaller = params.has('installer')
// Opened in the app's own window (?back): done or skipped, it goes back there rather than closing.
const backToApp = params.has('back')

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || res.statusText)
  return body
}

let local = null
let runner = null
let app = null // /api/state: the providers, and where keys are kept
let cloudModels = null // the checked provider's models, or null
let picked = null // { kind: 'installed' | 'download', id }
let busy = false
let finished = false

/** The AI apps the person already has, asked for once that choice is picked. */
const agents = agentList($('#su-agents'), { api, onRows: () => renderButtons() })
let askedAgents = false

const choice = () => document.querySelector('input[name="choice"]:checked').value
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`

function hwLine(hw) {
  const g = hw.usable?.gpu
  const m = hw.memory
  const ram = `${gb(hw.ramBytes)}${m?.type ? ` ${m.type}${m.mtps ? `-${m.mtps}` : ''}` : ''} RAM`
  return `${g ? `${esc(g.name)} · ${gb(g.vramBytes)}${g.unified ? ` ${esc(t('unified memory'))}` : ''} · ` : ''}${esc(hw.cpu)} · ${ram}`
}

/** A model's fit: the time a part takes for everyone; where it runs and its speed for the engineer. */
function tags(plan, extra = '') {
  if (!plan || plan.fit === 'no') return pill('bad', t('too large for this computer'))
  const where = plan.fit === 'gpu' ? 'GPU' : plan.fit === 'experts' ? t('GPU + experts in RAM') : plan.fit === 'partial' ? 'GPU + RAM' : t('CPU only')
  const slow = plan.minutesPerPart > (local?.budgetMinutes ?? 30)
  const speed = `<span class="pill ${slow ? 'warn' : 'ok'}" title="${esc(t('~{tps} tokens/s · ~{min} min a part', { tps: plan.tokensPerSecond, min: plan.minutesPerPart }))}">${esc(t('about {min} min a part', { min: plan.minutesPerPart }))}</span>`
  return `${speed}<span class="pill eng">${esc(where)}</span>${extra}`
}

/**
 * The models offered: the ones already here (no download), then the
 * catalogue's that fit. First, one usable now: the largest already here that
 * does a part in time; then the recommended download, then the rest.
 */
function offered() {
  const here = (local.installed ?? []).filter((m) => m.runtime === 'builtin' && m.plan?.fit !== 'no')
  const rows = here.map((m) => ({
    kind: 'installed',
    id: m.id,
    label: m.name,
    plan: m.plan,
    vision: m.vision,
    catalogue: m.catalogue,
    meta: m.source && m.source !== 'downloaded' ? t('Already on this computer (from {source})', { source: m.source }) : t('Already on this computer'),
  }))
  for (const s of local.suggestions ?? []) {
    if (!s.hf || s.plan.fit === 'no' || here.some((m) => m.catalogue === s.id)) continue
    rows.push({ kind: 'download', id: s.id, label: s.label, plan: s.plan, vision: s.vision, catalogue: s.id, sizeBytes: s.sizeBytes, meta: `${t('{size} download, checked against its SHA-256', { size: gb(s.sizeBytes) })} · ${s.note}` })
  }
  const rec = local.recommended
  const budget = local.budgetMinutes ?? 30
  const inTime = (x) => x.plan.minutesPerPart <= budget
  const sizeOf = (x) => (local.installed ?? []).find((m) => m.id === x.id)?.sizeBytes ?? 0
  const rank = (x) => (x.kind === 'installed' && inTime(x) ? 0 : x.catalogue === rec ? 1 : x.kind === 'installed' ? 2 : inTime(x) ? 3 : 4)
  return rows
    .map((x, i) => ({ x, i }))
    .sort((a, b) => rank(a.x) - rank(b.x) || (rank(a.x) === 0 ? sizeOf(b.x) - sizeOf(a.x) : 0) || a.i - b.i)
    .map(({ x }) => x)
}

function renderRunner() {
  const box = $('#su-runner')
  box.hidden = false
  box.classList.remove('warn', 'eng')
  if (!runner.present) {
    box.classList.add('warn')
    box.textContent = t('The local runner is missing from this installation. Install Scan2CAD Local again to run models on this computer, or choose a cloud provider.')
    return
  }
  if (runner.missing) {
    box.classList.add('warn')
    const vendor = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' }[runner.missing.vendor] ?? 'GPU'
    box.innerHTML = `<b>${esc(t('GPU parts missing.'))}</b> <span>${esc(runner.missing.why)}</span>
      <span class="row">${runner.missing.driverUrl ? `<a class="btn" href="${esc(runner.missing.driverUrl)}" target="_blank" rel="noopener">${esc(t('Get the {vendor} driver', { vendor }))}</a>` : ''}<button type="button" id="su-recheck" class="ghost">${esc(t('Check again'))}</button></span>`
    $('#su-recheck').onclick = () => load(true)
    return
  }
  // Ready: a detail for the engineer; the warnings above are for everyone.
  box.classList.add('eng')
  const gpu = runner.devices[0]
  const what = t('Local runner (llama.cpp {build})', { build: runner.build ?? '' })
  box.innerHTML = `<span>${pill('ok', t('ready'))} ${esc(what)}${gpu ? ` · ${esc(t('GPU: {name} through {backend}', { name: gpu.name, backend: gpu.backend }))}` : ' · CPU'}</span>`
}

/** The cloud part: providers that take a key, the key's state, the models once the key is checked. */
function renderCloud() {
  if (!app) return
  const sel = $('#su-provider')
  if (!sel.options.length) {
    const ids = Object.keys(app.providers).filter((id) => app.providers[id].needsKey)
    sel.innerHTML = ids.map((id) => `<option value="${id}">${esc(app.providers[id].label)}</option>`).join('')
    const cur = app.settings.llm.provider
    sel.value = ids.includes(cur) ? cur : ids[0]
  }
  const id = sel.value
  const p = app.providers[id]
  const k = app.settings.keys[id]
  const a = $('#su-keyurl')
  a.hidden = !p.keyUrl
  if (p.keyUrl) a.href = p.keyUrl
  const where = { system: t('kept encrypted by {vault}', { vault: app.settings.vault }), plain: t('written as plain text'), env: t('from the environment') }
  $('#su-key-state').textContent =
    k?.storage === 'locked'
      ? t('A key saved here before cannot be opened by this computer’s secure store: paste it again.')
      : k?.hasKey
        ? t('Saved key …{last4}, {where}. Paste another to replace it.', { last4: k.last4, where: where[k.storage] ?? t('saved') })
        : t('No key yet.')
  $('#su-vault').textContent = app.settings.vault
    ? t('The key is kept encrypted by {vault}: only your account on this computer can read it, and it is sent only to {provider}.', { vault: app.settings.vault, provider: p.label })
    : t('This system has no secure store: the key is written as plain text in the settings file, readable by your account. It is sent only to the provider.')
  const m = $('#su-cmodel')
  if (cloudModels) {
    const { suggested, rest } = frontierFirst(cloudModels)
    const want = m.value || app.settings.llm.model || suggested[0]?.id || p.defaultModel || ''
    const option = (x) => `<option value="${esc(x.id)}">${esc(x.name && x.name !== x.id ? `${x.name} — ${x.id}` : x.id)}</option>`
    m.innerHTML = suggested.length
      ? `<optgroup label="${esc(t('Suggested: frontier models'))}">${suggested.map(option).join('')}</optgroup><optgroup label="${esc(t('All models'))}">${rest.map(option).join('')}</optgroup>`
      : rest.map(option).join('')
    if ([...m.options].some((o) => o.value === want)) m.value = want
    m.disabled = busy || finished
  } else {
    m.innerHTML = `<option value="">${esc(k?.hasKey ? t('check the key to list its models') : t('paste a key and check it to list its models'))}</option>`
    m.disabled = true
  }
}

/** A key pasted, or one saved before, whose models are not listed yet. */
const keyToCheck = () => !cloudModels && Boolean($('#su-key').value.trim() || app?.settings.keys[$('#su-provider').value]?.hasKey)

/** List the provider's models with the pasted key (or the saved one): a free call that proves the key works. Only a key that works is kept. */
async function checkKey() {
  const id = $('#su-provider').value
  const key = $('#su-key').value.trim()
  $('#su-error').hidden = true
  $('#su-check').disabled = true
  $('#su-key-state').textContent = t('Checking…')
  try {
    const r = await api('/api/check-key', { method: 'POST', body: JSON.stringify({ provider: id, apiKey: key }) })
    app.settings = r.settings
    $('#su-key').value = ''
    cloudModels = r.models.filter((m) => m.tools !== false)
    if (!cloudModels.length) throw new Error(t('the key works, but this provider lists no model that can use tools.'))
  } catch (err) {
    cloudModels = null
    showError(t('The key could not be checked: {error}', { error: err.message }))
  } finally {
    $('#su-check').disabled = false
    render()
  }
}

function render() {
  renderCloud()
  if (!local) return renderButtons()
  const isLocal = choice() === 'local'
  $('#su-local').hidden = !isLocal
  $('#su-hw').innerHTML = hwLine(local.hardware)
  renderRunner()
  const sel = $('#su-device')
  for (const o of sel.options) o.disabled = o.value !== 'auto' && !(local.devices ?? []).includes(o.value)
  sel.value = local.device ?? 'auto'
  const r = local.recommendation
  $('#su-why').textContent = r ? `${local.device === 'auto' ? t('Auto picks') : t('The pick is')} ${r.text}` : t('No model runs well enough on this computer: a cloud provider will do better.')
  const rows = offered()
  if (!picked || !rows.some((x) => x.kind === picked.kind && x.id === picked.id)) {
    const first = rows[0]
    picked = first ? { kind: first.kind, id: first.id } : null
  }
  $('#su-models').innerHTML = rows.length
    ? rows
        .map((x) => {
          const sel = picked && picked.kind === x.kind && picked.id === x.id
          return `<li class="model ${sel ? 'sel' : ''}" data-kind="${x.kind}" data-id="${esc(x.id)}">
            <span class="mn"><input type="radio" name="model" ${sel ? 'checked' : ''} aria-label="${esc(x.label)}"> ${esc(x.label)}</span>
            <span class="tags">${tags(x.plan, `${x.vision ? pill('', t('reads pictures')) : ''}${x.catalogue === local.recommended ? pill('ok', t('recommended for this computer')) : ''}`)}</span>
            <span class="meta">${esc(x.meta)}</span>
          </li>`
        })
        .join('')
    : `<li class="dim small">${esc(t('No model fits this computer. Choose a cloud provider, or Not now.'))}</li>`
  renderButtons()
}

function renderButtons() {
  const go = $('#su-go')
  $('#su-skip').hidden = busy || finished
  go.hidden = finished
  go.disabled = busy
  const c = choice()
  $('#su-cloud').hidden = c !== 'cloud'
  $('#su-agent').hidden = c !== 'agent'
  if (c === 'cloud') go.textContent = cloudModels && $('#su-cmodel').value ? t('Use it and finish') : keyToCheck() ? t('Check the key') : t('Finish — I’ll add the key later')
  else if (c === 'agent') go.textContent = anyReady(agents.rows()) ? t('Use it and finish') : t('Finish — I’ll connect it later')
  else if (c === 'none' || !picked) go.textContent = t('Finish')
  else go.textContent = picked.kind === 'installed' ? t('Use it and finish') : t('Download and finish ({size})', { size: gb(offered().find((x) => x.id === picked.id)?.sizeBytes ?? 0) })
  for (const i of document.querySelectorAll('#su-choice input, #su-device, #su-models input, #su-provider, #su-key, #su-check, #su-month')) i.disabled = busy || finished
}

async function load(refresh = false) {
  $('#su-error').hidden = true
  try {
    ;[local, runner, app] = await Promise.all([api(`/api/local${refresh ? '?refresh' : ''}`), api(`/api/local/runner${refresh ? '?refresh' : ''}`), app ? Promise.resolve(app) : api('/api/state')])
    // The runner's answer can change what the plans may use: plan again once it is known.
    if (runner.missing && (local.devices ?? []).includes('gpu')) local = await api('/api/local?refresh')
    render()
  } catch (err) {
    showError(err.message)
  }
}

function showError(text) {
  $('#su-error').textContent = text
  $('#su-error').hidden = false
}

/** Wait for a download to finish, following the service's progress events. */
function downloaded(key) {
  return new Promise((resolve, reject) => {
    const es = new EventSource('/api/events')
    es.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.type !== 'local-progress' || msg.key !== key) return
      $('#su-bar').style.width = `${msg.percent || 1}%`
      $('#su-status').textContent = msg.status || ''
      if (msg.error) {
        es.close()
        reject(new Error(msg.error))
      } else if (msg.done) {
        es.close()
        resolve()
      }
    }
  })
}

async function markDone(c, extra = {}) {
  // The person's own agent is every new scan's model, or no scan's; a setup skipped leaves it as it is.
  if (c !== 'skipped') extra = { ...extra, pipeline: { ...extra.pipeline, ownAgent: c === 'agent' } }
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ setup: { done: true, choice: c, at: new Date().toISOString() }, ...extra }) })
}

function finish(text) {
  finished = true
  busy = false
  $('#su-progress').hidden = true
  $('#su-done').hidden = false
  $('#su-done').textContent = text
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'primary'
  close.textContent = fromInstaller ? t('Finish the installation') : t('Close')
  close.onclick = leave
  $('.su-acts').append(close)
  renderButtons()
}

$('#su-go').onclick = async () => {
  const c = choice()
  $('#su-error').hidden = true
  try {
    if (c === 'cloud') {
      const id = $('#su-provider').value
      // A key not checked yet: check it and list its models, for the person to pick one.
      if (keyToCheck()) return checkKey()
      const model = cloudModels ? $('#su-cmodel').value : ''
      // A monthly limit, asked here with the provider (PLAN COST-3): the inbox and a batch can otherwise spend unasked.
      const maxMonthUsd = Math.max(0, Number($('#su-month').value) || 0)
      if (model) {
        await markDone('cloud', { llm: { provider: id, model, maxMonthUsd }, pipeline: { useLlm: true } })
        return finish(t('Ready: {model} through {provider}. Change it any time in Settings → AI model.', { model, provider: app.providers[id].label }))
      }
      await markDone('cloud', { llm: { provider: id, maxMonthUsd }, pipeline: { useLlm: true } })
      return finish(t('Done. Add your provider’s key and pick a model in Scan2CAD Local: Settings → AI model.'))
    }
    if (c === 'agent') {
      // A model set up before stays for the rest (changes in words, the inbox); with none, the built-in route does it.
      const { llm, keys, pipeline } = app.settings
      const usable = pipeline.useLlm && Boolean(llm.model) && (app.providers[llm.provider]?.needsKey === false || keys[llm.provider]?.hasKey)
      await markDone('agent', { pipeline: { useLlm: usable } })
      const names = agents.rows().filter((a) => a.entry === 'yes').map((a) => a.name)
      return finish(names.length ? t('Done. New scans are for your own AI app ({names}). Drop a scan, then hand it over from the part’s page.', { names: names.join(', ') }) : t('Done. Connect Claude Code, Claude Desktop or Codex in Settings → AI model, then drop a scan.'))
    }
    if (c === 'none' || !picked) {
      await markDone('none', { pipeline: { useLlm: false } })
      return finish(t('Done. Parts are modelled by the built-in route, which suits extruded and turned parts; for teeth, ribs and cast or moulded shapes, set up an AI model any time in Settings → AI model.'))
    }
    busy = true
    renderButtons()
    let id = picked.id
    if (picked.kind === 'download') {
      $('#su-progress').hidden = false
      $('#su-status').textContent = t('Starting the download…')
      const key = `builtin:${picked.id}`
      const done = downloaded(key)
      await api('/api/local/download', { method: 'POST', body: JSON.stringify({ runtime: 'builtin', id: picked.id }) })
      await done
      $('#su-status').textContent = t('Checked. Putting it in use…')
      local = await api('/api/local?refresh')
      id = local.installed.find((m) => m.runtime === 'builtin' && m.catalogue === picked.id)?.id
      if (!id) throw new Error(t('The model downloaded, but could not be found afterwards. Choose it in Settings → AI model.'))
    }
    const used = await api('/api/local/use', { method: 'POST', body: JSON.stringify({ runtime: 'builtin', id }) })
    await markDone('local')
    const m = (local.installed ?? []).find((x) => x.id === id)
    const name = m?.name ?? id
    const fit = m?.plan?.fit ?? used.fit
    finish(
      fit === 'gpu'
        ? t('Ready: {model} on the GPU. Change the model or where it runs any time in Settings → AI model.', { model: name })
        : fit === 'partial'
          ? t('Ready: {model} on the GPU and in RAM. Change the model or where it runs any time in Settings → AI model.', { model: name })
          : fit === 'cpu'
            ? t('Ready: {model} on the CPU. Change the model or where it runs any time in Settings → AI model.', { model: name })
            : t('Ready: {model}. Change the model or where it runs any time in Settings → AI model.', { model: name }),
    )
  } catch (err) {
    busy = false
    renderButtons()
    showError(`${err.message} ${t('You can try again, or close this window: a download picks up where it stopped next time.')}`)
  }
}

$('#su-skip').onclick = async () => {
  try {
    await markDone('skipped')
  } catch {
    /* closing anyway */
  }
  leave()
}

/** Done or skipped: back to the app in its own window, else this window closed. */
function leave() {
  if (backToApp) return (location.href = '/')
  window.close()
  setTimeout(() => (location.href = '/'), 300) // in a browser tab that cannot be closed
}

/** The choice's own part shown, its AI apps looked for the first time it is picked. */
function chosen() {
  render()
  if (choice() !== 'agent' || askedAgents) return
  askedAgents = true
  agents.load()
}
$('#su-choice').addEventListener('change', chosen)
$('#su-provider').addEventListener('change', () => {
  cloudModels = null
  $('#su-error').hidden = true
  render()
})
$('#su-key').addEventListener('input', renderButtons)
$('#su-key').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') checkKey()
})
$('#su-check').onclick = checkKey
$('#su-cmodel').addEventListener('change', renderButtons)
$('#su-device').addEventListener('change', async (e) => {
  try {
    await api('/api/settings', { method: 'POST', body: JSON.stringify({ llm: { device: e.target.value } }) })
    picked = null
    local = await api('/api/local')
    render()
  } catch (err) {
    showError(err.message)
  }
})
$('#su-models').addEventListener('click', (e) => {
  const li = e.target.closest('li.model')
  if (!li || busy || finished) return
  picked = { kind: li.dataset.kind, id: li.dataset.id }
  render()
})

// The page in the app's language (i18n.js): as chosen in Settings, else this computer's.
{
  let ui = {}
  try {
    ui = (await api('/api/state')).settings?.ui ?? {}
  } catch {
    /* this computer's */
  }
  await loadLanguage(pickLanguage(ui.language ?? 'auto', navigator.languages))
  translatePage()
  // The app's level of detail (style.css .eng): the engineer sees where a model runs and how fast.
  document.body.dataset.level = ui.level === 'engineer' ? 'engineer' : 'simple'
}
$('#su-where').textContent = fromInstaller ? t('Part of the installation') : ''
// Started from a choice on the app's first screen.
{
  const c = params.get('choice')
  const radio = c && document.querySelector(`input[name="choice"][value="${c}"]`)
  if (radio) radio.checked = true
}
load().then(chosen)
