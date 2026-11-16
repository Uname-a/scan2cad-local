// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The AI model's setup (setup.html): where the AI runs, the local runner and
// the GPU it can use, the device, the model — downloaded, checked and put in
// use. Run by the installer (?installer), on first start, and from Settings.

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const GiB = 1024 ** 3
const gb = (b) => `${(b / GiB).toFixed(b >= 10 * GiB ? 0 : 1)} GB`
const fromInstaller = new URLSearchParams(location.search).has('installer')

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || res.statusText)
  return body
}

let local = null
let runner = null
let picked = null // { kind: 'installed' | 'download', id }
let busy = false
let finished = false

const choice = () => document.querySelector('input[name="choice"]:checked').value

function hwLine(hw) {
  const g = hw.usable?.gpu
  const m = hw.memory
  const ram = `${gb(hw.ramBytes)}${m?.type ? ` ${m.type}${m.mtps ? `-${m.mtps}` : ''}` : ''} RAM`
  return `${g ? `${esc(g.name)} · ${gb(g.vramBytes)}${g.unified ? ' unified memory' : ''} · ` : ''}${esc(hw.cpu)} · ${ram}`
}

function tags(plan, extra = '') {
  if (!plan || plan.fit === 'no') return '<span class="pill bad">too large for this computer</span>'
  const where = plan.fit === 'gpu' ? 'GPU' : plan.fit === 'partial' ? 'GPU + RAM' : 'CPU only'
  const slow = plan.minutesPerPart > (local?.budgetMinutes ?? 30)
  return `<span class="pill ${plan.fit === 'gpu' ? 'ok' : slow ? 'warn' : ''}">${where}</span><span class="pill ${slow ? 'warn' : ''}">~${plan.tokensPerSecond} tokens/s · ~${plan.minutesPerPart} min a part</span>${extra}`
}

/** The models offered: the ones already here (no download), then the catalogue's that fit, the recommended first. */
function offered() {
  const here = (local.installed ?? []).filter((m) => m.runtime === 'builtin' && m.plan?.fit !== 'no')
  const rows = here.map((m) => ({ kind: 'installed', id: m.id, label: m.name, plan: m.plan, vision: m.vision, catalogue: m.catalogue, meta: `Already on this computer${m.source && m.source !== 'downloaded' ? ` (from ${m.source})` : ''}` }))
  for (const s of local.suggestions ?? []) {
    if (!s.hf || s.plan.fit === 'no' || here.some((m) => m.catalogue === s.id)) continue
    rows.push({ kind: 'download', id: s.id, label: s.label, plan: s.plan, vision: s.vision, catalogue: s.id, sizeBytes: s.sizeBytes, meta: `${gb(s.sizeBytes)} download, checked against its SHA-256 · ${s.note}` })
  }
  // The recommended first, then what is already here, then what does a part in time, then the slow.
  const rec = local.recommended
  const budget = local.budgetMinutes ?? 30
  const rank = (x) => (x.catalogue === rec ? 0 : x.kind === 'installed' ? 1 : x.plan.minutesPerPart <= budget ? 2 : 3)
  return rows.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map(({ x }) => x)
}

function renderRunner() {
  const box = $('#su-runner')
  box.hidden = false
  box.classList.remove('warn')
  if (!runner.present) {
    box.classList.add('warn')
    box.innerHTML = 'The local runner is missing from this installation. Install Scan2CAD Local again to run models on this computer, or choose a cloud provider.'
    return
  }
  if (runner.missing) {
    box.classList.add('warn')
    const vendor = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' }[runner.missing.vendor] ?? 'GPU'
    box.innerHTML = `<b>GPU parts missing.</b> <span>${esc(runner.missing.why)}</span>
      <span class="row">${runner.missing.driverUrl ? `<a class="btn" href="${esc(runner.missing.driverUrl)}" target="_blank" rel="noopener">Get the ${vendor} driver</a>` : ''}<button type="button" id="su-recheck" class="ghost">Check again</button></span>`
    $('#su-recheck').onclick = () => load(true)
    return
  }
  const gpu = runner.devices[0]
  box.innerHTML = `<span><span class="pill ok">ready</span> Local runner (llama.cpp ${esc(runner.build ?? '')})${gpu ? ` · GPU: ${esc(gpu.name)} through ${esc(gpu.backend)}` : ' · CPU'}</span>`
}

function render() {
  if (!local) return
  const isLocal = choice() === 'local'
  $('#su-local').hidden = !isLocal
  $('#su-hw').innerHTML = hwLine(local.hardware)
  renderRunner()
  const sel = $('#su-device')
  for (const o of sel.options) o.disabled = o.value !== 'auto' && !(local.devices ?? []).includes(o.value)
  sel.value = local.device ?? 'auto'
  const r = local.recommendation
  $('#su-why').textContent = r ? `${local.device === 'auto' ? 'Auto picks' : 'The pick is'} ${r.text}` : 'No model runs well enough on this computer: a cloud provider will do better.'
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
            <span class="tags">${tags(x.plan, `${x.vision ? '<span class="pill">reads pictures</span>' : ''}${x.catalogue === local.recommended ? '<span class="pill ok">recommended for this computer</span>' : ''}`)}</span>
            <span class="meta">${esc(x.meta)}</span>
          </li>`
        })
        .join('')
    : '<li class="dim small">No model fits this computer. Choose a cloud provider, or Not now.</li>'
  renderButtons()
}

function renderButtons() {
  const go = $('#su-go')
  $('#su-skip').hidden = busy || finished
  go.hidden = finished
  go.disabled = busy
  const c = choice()
  if (c === 'cloud') go.textContent = 'Finish — I’ll add the key in the app'
  else if (c === 'none') go.textContent = 'Finish'
  else if (!picked) go.textContent = 'Finish'
  else go.textContent = picked.kind === 'installed' ? 'Use it and finish' : `Download and finish (${gb(offered().find((x) => x.id === picked.id)?.sizeBytes ?? 0)})`
  for (const i of document.querySelectorAll('#su-choice input, #su-device, #su-models input')) i.disabled = busy || finished
}

async function load(refresh = false) {
  $('#su-error').hidden = true
  try {
    ;[local, runner] = await Promise.all([api(`/api/local${refresh ? '?refresh' : ''}`), api(`/api/local/runner${refresh ? '?refresh' : ''}`)])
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
  close.textContent = fromInstaller ? 'Finish the installation' : 'Close'
  close.onclick = () => {
    window.close()
    setTimeout(() => (location.href = '/'), 300) // in a browser tab that cannot be closed
  }
  $('.su-acts').append(close)
  renderButtons()
}

$('#su-go').onclick = async () => {
  const c = choice()
  $('#su-error').hidden = true
  try {
    if (c === 'cloud') {
      await markDone('cloud', { pipeline: { useLlm: true } })
      return finish('Done. Paste your provider’s key in Scan2CAD Local: Settings → AI model.')
    }
    if (c === 'none' || !picked) {
      await markDone('none', { pipeline: { useLlm: false } })
      return finish('Done. Parts are modelled by the built-in route; set up an AI model any time in Settings → AI model.')
    }
    busy = true
    renderButtons()
    let id = picked.id
    if (picked.kind === 'download') {
      $('#su-progress').hidden = false
      $('#su-status').textContent = 'Starting the download…'
      const key = `builtin:${picked.id}`
      const done = downloaded(key)
      await api('/api/local/download', { method: 'POST', body: JSON.stringify({ runtime: 'builtin', id: picked.id }) })
      await done
      $('#su-status').textContent = 'Checked. Putting it in use…'
      local = await api('/api/local?refresh')
      id = local.installed.find((m) => m.runtime === 'builtin' && m.catalogue === picked.id)?.id
      if (!id) throw new Error('The model downloaded, but could not be found afterwards. Choose it in Settings → AI model.')
    }
    const used = await api('/api/local/use', { method: 'POST', body: JSON.stringify({ runtime: 'builtin', id }) })
    await markDone('local')
    const m = (local.installed ?? []).find((x) => x.id === id)
    const where = { gpu: 'on the GPU', partial: 'on the GPU and in RAM', cpu: 'on the CPU' }[m?.plan?.fit ?? used.fit] ?? ''
    finish(`Ready: ${m?.name ?? id} ${where}. Change the model or where it runs any time in Settings → AI model.`)
  } catch (err) {
    busy = false
    renderButtons()
    showError(`${err.message} You can try again, or close this window: a download picks up where it stopped next time.`)
  }
}

$('#su-skip').onclick = async () => {
  try {
    await markDone('skipped')
  } catch {
    /* closing anyway */
  }
  window.close()
  setTimeout(() => (location.href = '/'), 300)
}

$('#su-choice').addEventListener('change', render)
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
$('#su-where').textContent = fromInstaller ? 'Part of the installation' : ''
load()
