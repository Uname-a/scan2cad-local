// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The UI: drop scans, follow jobs live (server-sent events), get the files.

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const desktop = Boolean(window.scan2cad?.desktop)

let state = null
let selected = null
let detail = null

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
  if (!res.ok) throw new Error(body?.error || body || res.statusText)
  return body
}

// ------------------------------------------------------------------ state + header

async function refresh() {
  state = await api('/api/state')
  renderHeader()
  renderSetup()
  renderJobs()
  $('#inbox-line').textContent = state.settings.inbox.enabled ? `Inbox: ${state.inbox.folder}` : ''
}

function modelLabel(s) {
  if (!s.pipeline.useLlm) return { text: 'Built-in route (no AI model)', cls: '' }
  const p = state.providers[s.llm.provider]
  const k = s.keys[s.llm.provider]
  if (p?.needsKey && !k?.hasKey) return { text: `${p.label}: no key`, cls: 'warn' }
  if (!s.llm.model && !p?.defaultModel) return { text: `${p?.label}: no model`, cls: 'warn' }
  return { text: `${p?.label} · ${s.llm.model || p.defaultModel}${state.llmLocal ? ' (local)' : ''}`, cls: 'ok' }
}

function renderHeader() {
  const e = state.engine
  const pe = $('#pill-engine')
  pe.textContent = e.connected ? `Engine ready · Banana Scan ${e.version ?? ''}` : e.running ? 'Engine starting…' : 'Engine off'
  pe.className = `pill ${e.connected ? 'ok' : e.running ? 'warn' : ''}`
  const m = modelLabel(state.settings)
  const pm = $('#pill-model')
  pm.textContent = m.text
  pm.className = `pill ${m.cls}`
}

function modelChosen(s) {
  if (!s.pipeline.useLlm) return true
  const p = state.providers[s.llm.provider]
  return (!p?.needsKey || s.keys[s.llm.provider]?.hasKey) && Boolean(s.llm.model || p?.defaultModel)
}

function renderSetup() {
  const s = state.settings
  const modelOk = modelChosen(s) || localStorage.getItem('skipModel') === '1'
  const consentOk = s.engine.consent
  $('#setup').hidden = modelOk && consentOk
  $('#setup-model').classList.toggle('done', modelOk)
  $('#setup-consent').classList.toggle('done', consentOk)
}

// ------------------------------------------------------------------ jobs

const STATUS = { draft: 'draft', queued: 'queued', running: 'running', done: 'met', not_done: 'not done', failed: 'failed', cancelled: 'cancelled' }

function renderJobs() {
  const ul = $('#jobs')
  ul.innerHTML = ''
  for (const j of state.jobs) {
    const li = document.createElement('li')
    li.className = j.id === selected ? 'sel' : ''
    const sub =
      j.status === 'running'
        ? `${j.stage ?? ''}${j.usage ? ` · ${j.usage.turns} turns` : ''}`
        : j.result
          ? `${j.result.withinT ?? '?'} % within ±${j.result.T} mm`
          : j.error
            ? j.error
            : new Date(j.created).toLocaleString()
    li.innerHTML = `<span class="jn" title="${esc(j.name)}">${esc(j.name)}</span><span class="badge ${j.status}">${STATUS[j.status] ?? j.status}</span>
      <span class="js dim">${esc(sub)}</span><span></span>
      ${j.status === 'running' || j.status === 'queued' ? `<span class="jbar"><i style="width:${j.progress || 2}%"></i></span>` : ''}`
    li.onclick = () => select(j.id)
    ul.appendChild(li)
  }
}

async function select(id) {
  selected = id
  renderJobs()
  detail = await api(`/api/jobs/${id}`)
  renderDetail()
}

function fmtSize(n) {
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`
}

function stat(label, value) {
  return `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
}

function renderDetail() {
  if (!detail) return
  const { job, result, files, log } = detail
  $('#empty').hidden = true
  $('#detail').hidden = false
  $('#d-name').textContent = job.name
  $('#d-sub').textContent = `${STATUS[job.status] ?? job.status}${job.stage && job.status === 'running' ? ` · ${job.stage}` : ''}${job.error ? ` — ${job.error}` : ''}`
  $('#d-bar').style.width = `${job.status === 'running' || job.status === 'queued' ? job.progress || 2 : job.status === 'draft' ? 0 : 100}%`
  $('#d-cancel').hidden = !['running', 'queued'].includes(job.status)
  $('#d-retry').hidden = ['running', 'queued'].includes(job.status)
  $('#d-delete').hidden = job.status === 'running'

  const st = []
  if (result?.review) st.push(stat(`within ±${result.tolerance?.T} mm`, `${result.review.withinT ?? '?'} %`))
  if (result?.review?.rms !== undefined) st.push(stat('rms deviation', `${result.review.rms} mm`))
  if (result) st.push(stat('route', result.route))
  if (result?.stl) st.push(stat('STL', result.stl.manifold ? 'watertight' : 'open edges'))
  if (result?.agent?.finish?.inferred?.length) st.push(stat('inferred regions', String(result.agent.finish.inferred.length)))
  const u = job.usage || result?.agent?.usage
  if (u) st.push(stat('model turns', `${u.turns}${u.costKnown && u.cost ? ` · $${u.cost.toFixed(2)}` : ''}`))
  $('#d-stats').innerHTML = st.join('')

  const rank = (f) => (/\.step$/i.test(f.name) ? 0 : /\.stl$/i.test(f.name) ? 1 : /REPORT/.test(f.name) ? 2 : 3)
  const fl = [...files].filter((f) => !/\.png$/i.test(f.name)).sort((a, b) => rank(a) - rank(b))
  $('#d-files').innerHTML = fl
    .map((f) => `<a class="${rank(f) === 0 ? 'main' : ''}" href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?download" data-file="${esc(f.name)}">${esc(f.name)} <span class="dim">${fmtSize(f.size)}</span></a>`)
    .join('')
  if (desktop) {
    $('#d-files').insertAdjacentHTML('beforeend', '<a href="#" id="d-folder">Open folder</a>')
    $('#d-folder').onclick = (e) => {
      e.preventDefault()
      window.scan2cad.openJobFolder(job.id)
    }
  }
  $('#d-images').innerHTML = files
    .filter((f) => /\.png$/i.test(f.name))
    .map((f) => `<a href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}" target="_blank"><img loading="lazy" src="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?t=${Date.now()}" alt="${esc(f.name)}"></a>`)
    .join('')

  const rep = files.find((f) => /_REPORT\.md$/.test(f.name))
  $('#d-report-wrap').hidden = !rep
  if (rep) fetch(`/api/jobs/${job.id}/out/${encodeURIComponent(rep.name)}`).then((r) => r.text()).then((md) => ($('#d-report').innerHTML = mdToHtml(md)))

  const ol = $('#d-log')
  ol.innerHTML = ''
  for (const l of log) addLogLine(l, false)
  ol.scrollTop = ol.scrollHeight
}

function addLogLine(l, scroll = true) {
  const ol = $('#d-log')
  const li = document.createElement('li')
  li.className = l.kind || ''
  li.innerHTML = `<time>${new Date(l.t).toLocaleTimeString()}</time>${esc(l.msg)}`
  const atBottom = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 40
  ol.appendChild(li)
  if (scroll && atBottom) ol.scrollTop = ol.scrollHeight
}

// A small Markdown renderer for the report: headings, tables, lists, bold.
function mdToHtml(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>')
  const out = []
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^#{1,3} /.test(l)) {
      const n = l.match(/^#+/)[0].length + 1
      out.push(`<h${n}>${inline(l.replace(/^#+ /, ''))}</h${n}>`)
    } else if (l.startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++])
      i--
      const cells = (r) => r.split('|').slice(1, -1).map((c) => c.trim())
      const body = rows.filter((r) => !/^\|[-\s|]+\|$/.test(r))
      out.push(`<table>${body.map((r, k) => `<tr>${cells(r).map((c) => (k === 0 && rows[1] && /^\|[-\s|]+\|$/.test(rows[1]) ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('')}</tr>`).join('')}</table>`)
    } else if (/^- /.test(l)) {
      const items = []
      while (i < lines.length && /^- /.test(lines[i])) items.push(lines[i++].slice(2))
      i--
      out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`)
    } else if (l.trim()) out.push(`<p>${inline(l)}</p>`)
  }
  return out.join('')
}

// ------------------------------------------------------------------ dropping files

async function submitFiles(fileList) {
  const files = [...fileList]
  if (!files.length) return
  if (!state.settings.engine.consent) {
    alert('Start the engine first (Set up → step 2).')
    return
  }
  const scans = files.filter((f) => /\.(stl|ply|obj|3mf|step|stp|asc|xyz|pts|pcd)$/i.test(f.name))
  if (!scans.length) {
    alert('No scan among these files. Drop an STL, PLY, OBJ or 3MF.')
    return
  }
  // One job per scan; sidecars (MTL, textures) go with the scan that shares their base name, else the first.
  const base = (n) => n.replace(/\.[^.]+$/, '').toLowerCase()
  const desc = $('#next-desc').value.trim()
  const tol = $('#next-tol').value
  for (const scan of scans) {
    const group = [scan, ...files.filter((f) => !scans.includes(f) && (base(f.name) === base(scan.name) || scans.length === 1))]
    const job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ name: scan.name, description: desc, tolerance: tol || null }) })
    selected = job.id
    await refresh()
    for (const f of group) {
      const res = await fetch(`/api/jobs/${job.id}/files/${encodeURIComponent(f.name)}`, { method: 'PUT', body: f, headers: { 'Content-Type': 'application/octet-stream' } })
      if (!res.ok) throw new Error((await res.json()).error)
    }
    await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
  }
  $('#next-desc').value = ''
  $('#next-tol').value = ''
  $('#next-details').open = false
  await refresh()
  if (selected) select(selected)
}

const drop = $('#drop')
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('over')
})
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  submitFiles(e.dataTransfer.files).catch((err) => alert(err.message))
})
// Dropping anywhere on the window works too.
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  if (e.target.closest?.('#drop')) return
  e.preventDefault()
  submitFiles(e.dataTransfer.files).catch((err) => alert(err.message))
})
$('#file').addEventListener('change', (e) => submitFiles(e.target.files).catch((err) => alert(err.message)))

// ------------------------------------------------------------------ job buttons

$('#d-cancel').onclick = () => api(`/api/jobs/${selected}/cancel`, { method: 'POST' }).then(refresh)
$('#d-retry').onclick = () => api(`/api/jobs/${selected}/start`, { method: 'POST' }).then(() => select(selected)).catch((e) => alert(e.message))
$('#d-delete').onclick = async () => {
  if (!confirm('Delete this job and its files?')) return
  await api(`/api/jobs/${selected}`, { method: 'DELETE' })
  selected = null
  detail = null
  $('#detail').hidden = true
  $('#empty').hidden = false
  refresh()
}

// ------------------------------------------------------------------ setup

$('#setup-open-settings').onclick = () => openSettings('model')
$('#setup-skip-model').onclick = async () => {
  localStorage.setItem('skipModel', '1')
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { useLlm: false } }) })
  refresh()
}
$('#setup-consent-btn').onclick = async () => {
  $('#setup-consent-msg').textContent = 'Starting… (the first start takes a few seconds)'
  try {
    await api('/api/engine/start', { method: 'POST', body: JSON.stringify({ consent: true }) })
    $('#setup-consent-msg').textContent = ''
  } catch (err) {
    $('#setup-consent-msg').textContent = err.message
  }
  refresh()
}

// ------------------------------------------------------------------ settings

const dlg = $('#settings')
function fillProviders(sel, value) {
  sel.innerHTML = Object.entries(state.providers)
    .map(([id, p]) => `<option value="${id}">${esc(p.label)}</option>`)
    .join('')
  sel.value = value
}
function showProviderFields() {
  const id = $('#s-provider').value
  const p = state.providers[id]
  const k = state.settings.keys[id]
  $('#s-key-wrap').hidden = !p.needsKey && id !== 'custom'
  $('#s-key').value = ''
  $('#s-key-state').textContent = k?.hasKey ? `saved key …${k.last4}${k.fromEnv ? ' (from environment)' : ''}` : p.keyUrl ? 'get one from your provider' : ''
  $('#s-base').value = k?.baseUrl || p.baseUrl
  $('#s-base-wrap').hidden = !['custom', 'ollama', 'lmstudio'].includes(id) && !$('#s-base').value.includes('localhost')
  $('#s-model').placeholder = p.defaultModel ? `default: ${p.defaultModel}` : 'pick from the list or type a model id'
  // Another provider's list no longer applies.
  if (pickers.s) {
    pickers.s.box.hidden = true
    pickers.s.note.textContent = ''
  }
}
function openSettings(tab = 'model') {
  const s = state.settings
  fillProviders($('#s-provider'), s.llm.provider)
  fillProviders($('#r-provider'), s.reviewer.provider)
  $('#s-usellm').checked = s.pipeline.useLlm
  $('#s-model').value = s.llm.model
  $('#s-steps').value = s.llm.maxSteps
  $('#s-effort').value = s.llm.effort
  $('#s-vision').checked = s.llm.vision
  $('#s-datadir').textContent = state.configDir
  $('#r-enabled').checked = s.reviewer.enabled
  $('#r-model').value = s.reviewer.model
  $('#p-tol').value = s.pipeline.defaultTolerance ?? ''
  $('#p-maxtri').value = s.pipeline.maxTriangles
  $('#p-holes').value = s.pipeline.fillHolesUnderMm
  $('#p-islands').checked = s.pipeline.removeIslands
  $('#p-stl').checked = s.pipeline.exportStl
  $('#e-show').checked = s.engine.showWindow
  $('#e-browser').value = s.engine.browserPath
  $('#e-browser-wrap').hidden = desktop
  $('#i-enabled').checked = s.inbox.enabled
  $('#i-folder').value = s.inbox.folder
  $('#i-folder').placeholder = state.inbox.folder
  $('#s-test-out').textContent = ''
  $('#s-saved').textContent = ''
  showProviderFields()
  setTab(tab)
  dlg.showModal()
}
function setTab(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab))
  document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== tab))
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)))
$('#s-provider').onchange = showProviderFields
$('#btn-settings').onclick = () => openSettings()

function collectSettings() {
  const prov = $('#s-provider').value
  const patch = {
    llm: { provider: prov, model: $('#s-model').value.trim(), maxSteps: Number($('#s-steps').value), effort: $('#s-effort').value, vision: $('#s-vision').checked },
    reviewer: { enabled: $('#r-enabled').checked, provider: $('#r-provider').value, model: $('#r-model').value.trim() },
    pipeline: {
      useLlm: $('#s-usellm').checked,
      defaultTolerance: Number($('#p-tol').value) > 0 ? Number($('#p-tol').value) : null,
      maxTriangles: Number($('#p-maxtri').value) || 400000,
      fillHolesUnderMm: Number($('#p-holes').value) || 0,
      removeIslands: $('#p-islands').checked,
      exportStl: $('#p-stl').checked,
    },
    engine: { showWindow: $('#e-show').checked, browserPath: $('#e-browser').value.trim() },
    inbox: { enabled: $('#i-enabled').checked, folder: $('#i-folder').value.trim() },
    keys: { [prov]: { apiKey: $('#s-key').value, baseUrl: $('#s-base').value.trim() } },
  }
  if (patch.pipeline.useLlm) localStorage.removeItem('skipModel')
  return patch
}
async function saveSettings() {
  await api('/api/settings', { method: 'POST', body: JSON.stringify(collectSettings()) })
  await refresh()
  $('#s-key').value = ''
  showProviderFields()
  $('#s-saved').textContent = 'Saved'
}
$('#s-save').onclick = () => saveSettings().catch((e) => ($('#s-saved').textContent = e.message))

// The model pickers: a search box over a scrollable list in the page. Picking a
// model fills the model box; the box still takes any id typed by hand.
const pickers = {}
function makePicker(prefix) {
  const p = { models: [], input: $(`#${prefix}-model`), box: $(`#${prefix}-picker`), filter: $(`#${prefix}-models-filter`), list: $(`#${prefix}-models`), note: $(`#${prefix}-models-note`) }
  p.render = () => {
    const q = p.filter.value.trim().toLowerCase()
    const shown = q ? p.models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q)) : p.models
    p.list.innerHTML = shown
      .map((m) => {
        const extra = [m.vision ? 'images' : '', m.context ? `${Math.round(m.context / 1000)}k` : '', m.price && Number.isFinite(m.price.input) ? `$${m.price.input.toFixed(2)}/$${m.price.output.toFixed(2)} per M` : ''].filter(Boolean).join(' · ')
        return `<option value="${esc(m.id)}"${m.id === p.input.value.trim() ? ' selected' : ''}>${esc(m.name && m.name !== m.id ? `${m.name} — ${m.id}` : m.id)}${extra ? ` (${esc(extra)})` : ''}</option>`
      })
      .join('')
    p.note.textContent = q ? `${shown.length} of ${p.models.length} models that can use tools` : `${p.models.length} models that can use tools`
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
    p.note.textContent = 'Loading…'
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
$('#s-load-models').onclick = async () => {
  await saveSettings()
  pickers.s.load($('#s-provider').value)
}
$('#r-load-models').onclick = async () => {
  await saveSettings()
  pickers.r.load($('#r-provider').value)
}
$('#s-test').onclick = async () => {
  await saveSettings()
  $('#s-test-out').textContent = 'Testing…'
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'llm' }) })
    $('#s-test-out').textContent = r.ok ? `OK: ${r.model} can call tools` : `The model answered but did not call the tool: ${r.text}`
  } catch (err) {
    $('#s-test-out').textContent = err.message
  }
}
$('#r-provider').onchange = () => {
  pickers.r.box.hidden = true
  pickers.r.note.textContent = ''
}
$('#r-test').onclick = async () => {
  await saveSettings()
  $('#r-test-out').textContent = 'Testing…'
  try {
    const r = await api('/api/test-llm', { method: 'POST', body: JSON.stringify({ which: 'reviewer' }) })
    $('#r-test-out').textContent = r.ok ? `OK: ${r.model}` : `Answered without the tool: ${r.text}`
  } catch (err) {
    $('#r-test-out').textContent = err.message
  }
}
$('#e-restart').onclick = async () => {
  await saveSettings()
  $('#e-msg').textContent = 'Restarting…'
  await api('/api/engine/stop', { method: 'POST' })
  try {
    await api('/api/engine/start', { method: 'POST', body: '{}' })
    $('#e-msg').textContent = 'Running'
  } catch (err) {
    $('#e-msg').textContent = err.message
  }
  refresh()
}

// ------------------------------------------------------------------ live updates

function connect() {
  const es = new EventSource('/api/events')
  es.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.type === 'job') {
      const i = state.jobs.findIndex((j) => j.id === msg.job.id)
      if (i >= 0) state.jobs[i] = msg.job
      else state.jobs.unshift(msg.job)
      renderJobs()
      if (msg.job.id === selected) {
        const wasRunning = detail?.job?.status === 'running'
        detail.job = msg.job
        if (wasRunning && msg.job.status !== 'running') select(selected)
        else renderDetailHead()
      }
    } else if (msg.type === 'log' && msg.id === selected) addLogLine(msg.line)
    else if (msg.type === 'removed') refresh()
    else if (msg.type === 'engine-log' && /connected|closed|exited/i.test(msg.line)) refresh()
  }
  es.onerror = () => {
    es.close()
    setTimeout(connect, 2000)
  }
}

function renderDetailHead() {
  const job = detail.job
  $('#d-sub').textContent = `${STATUS[job.status] ?? job.status}${job.stage && job.status === 'running' ? ` · ${job.stage}` : ''}${job.usage ? ` · ${job.usage.turns} turns` : ''}`
  $('#d-bar').style.width = `${job.progress || 2}%`
  $('#d-cancel').hidden = !['running', 'queued'].includes(job.status)
}

await refresh()
connect()
setInterval(() => api('/api/state').then((s) => ((state = s), renderHeader(), renderSetup())).catch(() => {}), 10000)
if (state.jobs[0]) select(state.jobs[0].id)
