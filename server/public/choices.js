// SPDX-License-Identifier: AGPL-3.0-only
// Choices before and around a run, kept apart from app.js:
// - what a part costs with the AI model, about, and the month's spend against its limit (F3, server cost.js);
// - presets in New scan, More details (F4, server presets.js);
// - "Build again with another model…" and two runs side by side (F5, server jobs.js runAgain, compare.js);
// - the files' naming pattern and the STL in inches in Settings (F14, server exportnames.js);
// - what the built-in route is for, on a part beyond it (O10).
// app.js calls initChoices once with what it shares, then the hooks below.

import { dateText, dateTimeText, num, usd } from './format.js'
import { t, tn } from './i18n.js'
import { len, tu, unitWord, volumeNum } from './lengths.js'
import { ask, notify, fail } from './ui.js'
import { nextCalibration, resetCalibration } from './calibration.js'
import { againFirst, paidModels, paidWords } from './whichmodel.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
/** Under this share within ±T the built-in route says a part is beyond it (server profile.js ROUTE_REACH). */
const ROUTE_REACH = 20
const DONE = ['done', 'target_reached', 'not_done', 'changed']

let app = null // { api, state(), detail(), select(id), refresh() }

/** What app.js shares: its api(), the state and the job on screen as they are now, select() and refresh(). */
export function initChoices(shared) {
  app = shared
  $('#next-preset').onchange = pickPreset
  $('#next-preset-save').onclick = () => savePreset().catch(fail)
  $('#next-preset-del').onclick = () => deletePreset().catch(fail)
  $('#next-details').addEventListener('toggle', () => $('#next-details').open && refreshCost(true))
  $('#d-again').onclick = () => openAgain().catch(fail)
  $('#d-compare').onclick = () => openCompare().catch(fail)
  $('#again-provider').onchange = () => (againModel(), againCost(), againReady())
  $('#again-model').oninput = () => againCost()
  $('#cmp-other').onchange = () => showCompare().catch(fail)
  $('#cmp-live').onclick = () => compareLive().catch(fail)
  $('#p-names').oninput = namesExample
  // Where the cost of the model in the form comes from, and its price where none says it (PLAN COST-1, COST-4).
  $('#s-provider').addEventListener('change', () => costSource())
  $('#s-model').addEventListener('change', () => costSource())
}

// ------------------------------------------------------------ the cost line (F3)

let costAt = 0
let costBusy = null

/** The cost line in New scan: asked again at most every 5 s unless forced (a settings change, the details opened). */
export function refreshCost(force = false) {
  if (!app?.state() || (!force && Date.now() - costAt < 5000)) return costBusy
  costAt = Date.now()
  costBusy = app
    .api(`/api/cost${app.photos?.() ? `?photos=${app.photos()}` : ''}`)
    .then(showCost)
    .catch(() => ($('#cost-line').hidden = true))
    .finally(() => (costBusy = null))
  return costBusy
}

function costWords(c) {
  const p = c.part
  const model = c.model || t('the model')
  let words
  if (p.basis === 'past') words = tn(p.runs, 'About {cost} a part with {model}, from {n} past part', 'About {cost} a part with {model}, from {n} past parts', { cost: usd(p.usd), model })
  else if (p.basis === 'price' && p.runs) words = t('About {cost} a part with {model}: its price times what past parts used', { cost: usd(p.usd), model })
  else if (p.basis === 'price') words = t('About {cost} a part with {model}: its price times a typical part (none run here yet)', { cost: usd(p.usd), model })
  else if (p.basis === 'unknown') {
    // Nothing says what a call costs: the spend limits cannot stop a run (PLAN COST-1). Said before it starts.
    return c.tokenLimit
      ? t('What a part costs with {model} is not known, so the spend limits cannot stop a run; the token limit ({n} million) does.', { model, n: c.tokenLimit })
      : t('What a part costs with {model} is not known, so the spend limits cannot stop a run: give its price, or a token limit, in Settings → AI model.', { model })
  }
  else return ''
  return p.capped ? `${words} ${t('(the spend limit per run stops it at {limit})', { limit: usd(p.limit) })}` : words
}

function showCost(c) {
  const line = $('#cost-line')
  const m = c.month
  const free = c.part.basis === 'none' || c.part.basis === 'local'
  if (m.reached && !free) {
    line.className = 'cost-line small bad'
    line.textContent = t('This month’s AI model spend ({spent}) has reached its monthly limit ({limit}): no new run with a paid model starts until next month. Raise the limit in Settings → AI model.', { spent: usd(m.spent), limit: usd(m.limit) })
    line.hidden = false
    return
  }
  const month = m.spent > 0 || m.limit ? (m.limit ? t('This month: {spent} of {limit}', { spent: `${m.known ? '' : '≥'}${usd(m.spent)}`, limit: usd(m.limit) }) : t('This month: {spent}', { spent: `${m.known ? '' : '≥'}${usd(m.spent)}` })) : ''
  // Photos stay with the conversation, so every turn pays for them again (server cost.js photosCost).
  const photos = !free && c.part.photosUsd > 0 && app.photos?.() ? tn(app.photos(), 'about {cost} more for the photo', 'about {cost} more for the {n} photos', { cost: usd(c.part.photosUsd) }) : ''
  const text = [free ? '' : costWords(c), photos, month].filter(Boolean).join(' · ')
  const unlimited = c.part.basis === 'unknown' && !c.tokenLimit
  line.className = `cost-line small${unlimited || (m.limit && m.left !== null && m.left < (c.part.usd ?? 0)) ? ' warn' : ''}`
  line.textContent = text
  line.hidden = !text
  const now = $('#s-month-now')
  if (now) now.textContent = month
}

// ------------------------------------------------------------ presets (F4)

const presets = () => app?.state()?.settings?.presets ?? []

/** The preset list, the one picked kept when it is still there. */
export function renderPresets() {
  const sel = $('#next-preset')
  const was = sel.value
  sel.innerHTML = `<option value="">${esc(t('None'))}</option>` + presets().map((p) => `<option>${esc(p.name)}</option>`).join('')
  sel.value = presets().some((p) => p.name === was) ? was : ''
  $('#next-preset-del').hidden = !sel.value
}

function pickPreset() {
  const p = presets().find((x) => x.name === $('#next-preset').value)
  $('#next-preset-del').hidden = !p
  if (!p) return
  $('#next-material').value = p.material
  $('#next-process').value = p.process
  $('#next-desc').value = p.description
  $('#next-tol').value = p.tolerance ?? ''
}

async function savePreset() {
  const name = await ask(t('Save these details as a preset: its name'), { input: $('#next-preset').value, ok: t('Save') })
  if (name === null || !name.trim()) return
  const tol = Number($('#next-tol').value)
  const preset = { name: name.trim().slice(0, 60), material: $('#next-material').value.trim(), process: $('#next-process').value.trim(), tolerance: tol > 0 ? tol : null, description: $('#next-desc').value.trim() }
  const others = presets().filter((p) => p.name.toLowerCase() !== preset.name.toLowerCase())
  if (others.length !== presets().length && !(await ask(t('Replace the preset “{name}”?', { name: preset.name }), { ok: t('Replace') }))) return
  await app.api('/api/settings', { method: 'POST', body: JSON.stringify({ presets: [...others, preset] }) })
  await app.refresh()
  renderPresets()
  $('#next-preset').value = preset.name
  $('#next-preset-del').hidden = false
  notify(t('Saved the preset “{name}”. Scans dropped in a subfolder of the inbox named “{name}” get it too.', { name: preset.name }))
}

async function deletePreset() {
  const name = $('#next-preset').value
  if (!name || !(await ask(t('Delete the preset “{name}”? Parts made with it keep their details.', { name }), { ok: t('Delete'), danger: true }))) return
  await app.api('/api/settings', { method: 'POST', body: JSON.stringify({ presets: presets().filter((p) => p.name !== name) }) })
  await app.refresh()
  renderPresets()
}

const OWN = [['#next-project', 'project'], ['#next-number', 'partNumber'], ['#next-revision', 'revision'], ['#next-serial', 'serial'], ['#next-customer', 'customer'], ['#next-inspector', 'inspector'], ['#next-note', 'note'], ['#next-temp', 'temperature']]
/** What the next scan's job is made with, beside the fields app.js sends: the preset, material, process and the part's own fields. */
export function nextDetails() {
  const out = { material: $('#next-material').value.trim(), process: $('#next-process').value.trim() }
  // The part's own fields, for its papers and the search (server partfields.js).
  for (const [id, key] of OWN) if ($(id).value.trim()) out[key] = $(id).value.trim()
  if ($('#next-preset').value) out.preset = $('#next-preset').value
  if (nextCalibration()) out.calibration = nextCalibration()
  return out
}

export function resetDetails() {
  for (const [id] of OWN) $(id).value = ''
  $('#next-material').value = ''
  $('#next-process').value = ''
  $('#next-preset').value = ''
  $('#next-preset-del').hidden = true
  resetCalibration()
}

// ------------------------------------------------------------ the job on screen (F5, O10)

const rootOf = (j) => j.againOf ?? j.id
/** Other finished runs of this part: built again from it, or from the same first one, or of the same name. */
function otherRuns(job) {
  return (app.state()?.jobs ?? []).filter((j) => j.id !== job.id && DONE.includes(j.status) && (rootOf(j) === rootOf(job) || j.name === job.name))
}

/** The ⋯ menu's two entries and the built-in route's note, for the job on screen. */
export function renderJob(job, result) {
  if (!app) return
  const finished = DONE.includes(job.status) || job.status === 'failed'
  // A scan waiting to be modelled by hand can be given to a model, or to the built-in route, instead.
  $('#d-again').hidden = !finished && job.status !== 'byhand'
  $('#d-compare').hidden = !DONE.includes(job.status) || !otherRuns(job).length
  const box = $('#d-route')
  const T = result?.tolerance?.T
  const within = result?.review?.withinT
  const builtIn = DONE.includes(job.status) && result?.route === 'profile' && Number.isFinite(within)
  const beyond = builtIn && within < ROUTE_REACH
  box.hidden = !builtIn
  if (!builtIn) return
  // A part the built-in route made: the AI model can start from it (server pipeline.js improveInstruction), or from the scan again.
  const improve = `<button type="button" id="d-route-improve">${esc(t('Improve with an AI model'))}</button>`
  const paid = paidWords(job, app.state(), { change: true })
  const cost = paid ? ` ${esc(paid)}` : ''
  box.classList.toggle('quiet', !beyond)
  box.innerHTML = beyond
    ? `<span>${esc(tu('Made by the built-in route, which suits extruded and turned parts: profiles, their rounds and holes. This part fits {pct} % of the scan within ±{T} mm: teeth, ribs and cast or moulded shapes need an AI model.', { pct: num(within), T: len(T) }))}${cost}</span> ${improve} <button type="button" id="d-route-ai">${esc(t('Build again with an AI model…'))}</button>`
    : `<span>${esc(tu('Made by the built-in route, with no AI model: {pct} % of the scan within ±{T} mm. An AI model can start from this part and add what it lacks.', { pct: num(within), T: len(T) }))}${cost}</span> ${improve}`
  $('#d-route-ai')?.addEventListener('click', () => openAgain({ ai: true }).catch(fail))
  $('#d-route-improve').onclick = async () => {
    try {
      await app.api(`/api/jobs/${job.id}/model`, { method: 'POST', body: JSON.stringify({ improve: true }) })
      await app.refresh()
      app.select(job.id)
    } catch (err) {
      fail(err)
    }
  }
}

// ------------------------------------------------------------ build again with another model (F5)

function againModel() {
  const s = app.state().settings
  const prov = $('#again-provider').value
  const p = app.state().providers[prov]
  $('#again-model-wrap').hidden = !prov || prov === 'none' || Boolean(p?.local && prov === 'local')
  // The part's own earlier model where Settings has another provider: theirs to choose here, and only here.
  const own = app.detail()?.job?.llm
  $('#again-model').value = prov === s.llm.provider ? s.llm.model : own?.provider === prov && own.model ? own.model : (p?.defaultModel ?? '')
}

/** Nothing is built before a provider is chosen. */
const againReady = () => ($('#again-go').disabled = !$('#again-provider').value)

let againTimer = null
function againCost() {
  clearTimeout(againTimer)
  const prov = $('#again-provider').value
  const out = $('#again-cost')
  if (!prov) {
    out.textContent = ''
    return
  }
  if (prov === 'none') {
    out.textContent = t('The built-in route costs nothing.')
    return
  }
  out.textContent = ''
  againTimer = setTimeout(async () => {
    try {
      const c = await app.api(`/api/cost?provider=${encodeURIComponent(prov)}&model=${encodeURIComponent($('#again-model').value.trim())}`)
      // Another picked while it was asked: that one's cost is on its way.
      if ($('#again-provider').value !== prov) return
      out.textContent = c.part.basis === 'local' ? t('On this computer: nothing to pay.') : c.month.reached ? t('This month’s AI model spend has reached its monthly limit: it would not start.') : costWords(c)
      // The model picked is named above it; the second opinion and the fallback of Settings go with it.
      const model = $('#again-model').value.trim() || app.state().providers[prov]?.defaultModel || ''
      const own = `${app.state().providers[prov]?.label} · ${model}`
      const others = paidModels({ status: 'draft', llm: { provider: prov, model } }, app.state()).filter((x) => x !== own).join(', ')
      if (others) out.textContent += ` ${t('For a second opinion or as a fallback this may use {others}, which costs money.', { others })}`
    } catch {
      out.textContent = ''
    }
  }, 300)
}

async function openAgain({ ai = false } = {}) {
  const job = app.detail()?.job
  if (!job) return
  const st = app.state()
  const s = st.settings
  // The providers a run could use: those with a key, and the models on this computer the settings already use.
  const usable = Object.entries(st.providers).filter(([id, p]) => (p.needsKey ? s.keys[id]?.hasKey : id !== 'local' || s.llm.provider === 'local'))
  const sel = $('#again-provider')
  sel.innerHTML = (ai ? '' : `<option value="none">${esc(t('Built-in route (no AI model)'))}</option>`) + usable.map(([id, p]) => `<option value="${id}">${esc(p.label)}</option>`).join('')
  if (!sel.options.length) {
    if (await ask(t('No AI model is set up yet. Set one up now?'), { ok: t('Set up') })) location.href = '/setup.html?back'
    return
  }
  // Settings' own model where one is switched on. With the AI model off, the built-in route; asked for an AI model
  // all the same, none is chosen for them: a provider that costs money is picked only by the person, here.
  const first = againFirst({ on: s.pipeline.useLlm, provider: s.llm.provider, usable: usable.map(([id]) => id), ai })
  if (!first) sel.insertAdjacentHTML('afterbegin', `<option value="">${esc(t('Choose one…'))}</option>`)
  sel.value = first
  againModel()
  againCost()
  againReady()
  const dlg = $('#again-dlg')
  dlg.returnValue = ''
  dlg.showModal()
  const go = await new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true }))
  if (!go) return
  const again = await app.api(`/api/jobs/${job.id}/again`, { method: 'POST', body: JSON.stringify({ provider: sel.value, model: $('#again-model').value.trim() }) })
  await app.refresh()
  app.select(again.id)
  notify(t('Building it again beside the first. When it is done, compare the two from the ⋯ menu.'))
}

// ------------------------------------------------------------ two runs side by side (F5)

function runLabel(j) {
  const when = dateTimeText(j.created, { dateStyle: 'short', timeStyle: 'short' })
  const p = j.llm ? app.state().providers[j.llm.provider] : null
  const how = j.llm?.provider === 'none' ? t('built-in route') : j.llm?.provider === 'hand' ? t('by hand, in Studio') : p ? `${p.label}${j.llm.model ? ` · ${j.llm.model}` : ''}` : t('the model set up then')
  return `${when} · ${how}`
}

async function openCompare() {
  const job = app.detail()?.job
  if (!job) return
  const others = otherRuns(job)
  $('#cmp-other').innerHTML = others.map((j) => `<option value="${j.id}">${esc(runLabel(j))}</option>`).join('')
  // The newest built again from this one first, else the newest.
  $('#cmp-other').value = (others.find((j) => j.againOf === job.id) ?? others[0]).id
  $('#cmp-table').innerHTML = ''
  $('#cmp-dlg').showModal()
  await showCompare()
}

async function showCompare() {
  const job = app.detail()?.job
  const other = $('#cmp-other').value
  if (!job || !other) return
  const c = await app.api(`/api/jobs/${job.id}/compare/${other}`)
  $('#cmp-table').innerHTML = compareTable(c, [t('This run'), t('The other')])
  $('#cmp-note').textContent = c.sameT ? t('The better of the two is marked at each row.') : t('The two were held to different tolerances: their scores are not compared.')
}

/** The two runs in two live views (app/twoviews.js), its code fetched when first asked for. */
async function compareLive() {
  const job = app.detail()?.job
  const other = $('#cmp-other').value
  if (!job || !other) return
  const { openTwo } = await import('./app/twoviews.js')
  await openTwo([
    { job: job.id, n: 'now', title: t('This run') },
    { job: other, n: 'now', title: t('The other') },
  ])
}

/** Two runs' figures side by side (server compare.js), the better marked at each row: the table's inside. heads: what each is called. */
export function compareTable(c, heads) {
  const [a, b] = c.runs
  const mm = (x, d = 3) => (x === null || x === undefined ? '—' : `${len(x, d)} ${unitWord()}`)
  const cell = (row, side) => {
    const v = row[side]
    if (v === null || v === undefined) return '—'
    switch (row.key) {
      case 'withinT':
        return `${num(v)} %`
      case 'rms':
      case 'p95':
        return mm(v)
      case 'missing':
      case 'excess':
        return `${volumeNum(v, 1)} ${unitWord('mm³')}`
      case 'cost': {
        const f = c.runs[side === 'a' ? 0 : 1].cost
        return f ? `${f.known ? '' : '≥'}${usd(f.usd)}` : usd(0)
      }
      case 'seconds':
        return `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}`
      default:
        return String(v)
    }
  }
  const NAMES = { withinT: t('Within ±T'), rms: t('Deviation, RMS'), p95: t('Deviation, 95 % of points'), missing: t('Volume missing'), excess: t('Volume extra'), cost: t('Cost'), seconds: t('Time'), warnings: t('Warnings') }
  const how = (f) => (f.builtIn ? t('Built-in route (no AI model)') : f.model || '—')
  const head = `<tr><th></th><th>${esc(heads[0])}</th><th>${esc(heads[1])}</th></tr>`
  const model = `<tr><th>${esc(t('Model'))}</th><td>${esc(how(a))}</td><td>${esc(how(b))}</td></tr>`
  const tol = `<tr><th>${esc(t('Tolerance'))}</th><td>${a.T === null ? '—' : `±${len(a.T)} ${unitWord()}`}</td><td>${b.T === null ? '—' : `±${len(b.T)} ${unitWord()}`}</td></tr>`
  const rows = c.rows.map((r) => `<tr><th>${esc(NAMES[r.key] ?? r.key)}</th><td${r.better === 'a' ? ' class="win"' : ''}>${esc(cell(r, 'a'))}</td><td${r.better === 'b' ? ' class="win"' : ''}>${esc(cell(r, 'b'))}</td></tr>`).join('')
  return head + model + tol + rows
}

// ------------------------------------------------------------ settings (F3, F14)

/** The monthly limit, the naming pattern and the STL in inches into Settings as it opens. */
export function fillSettings(s) {
  $('#s-month').value = s.llm.maxMonthUsd ?? 0
  $('#s-tokens').value = s.llm.maxRunMTokens ?? 0
  costSource()
  $('#p-names').value = s.pipeline.fileNames ?? '{name}'
  $('#p-inches').checked = s.pipeline.exportStlInches === true
  $('#p-step').value = s.pipeline.stepSchema ?? 'AP214'
  $('#p-k').value = s.pipeline.kFactor ?? ''
  namesExample()
  refreshCost(true)
}

/** The same into the patch Settings saves. */
export function settingsPatch(patch) {
  const month = Number($('#s-month').value)
  patch.llm.maxMonthUsd = month > 0 ? month : 0
  const tokens = Number($('#s-tokens').value)
  patch.llm.maxRunMTokens = tokens > 0 ? tokens : 0
  patch.prices = pricesWith(patch.llm.provider, $('#s-model').value.trim())
  patch.pipeline.fileNames = $('#p-names').value.trim() || '{name}'
  patch.pipeline.exportStlInches = $('#p-inches').checked
  patch.pipeline.stepSchema = $('#p-step').value
  const k = Number($('#p-k').value)
  patch.pipeline.kFactor = k >= 0.1 && k <= 0.5 ? k : null
  costAt = 0 // asked again on the next refresh: the limits may have changed
  return patch
}

// ------------------------------------------------------------ what a model costs, where nothing says it (PLAN COST-1, COST-4)

/** The provider's model as the form has it: the one typed, else its default. */
const formModel = (provider) => $('#s-model').value.trim() || app?.state()?.providers?.[provider]?.defaultModel || ''

/**
 * The prices kept, with the form's price for this provider and model put in (both boxes filled) or taken out (both
 * empty). With the boxes hidden the list is kept as it is, in its order: Settings reads it as it opens, before the
 * boxes are shown for a model priced by hand, and a price dropped then, or put back at the end, made "Close without
 * saving?" ask with nothing changed (AUDIT-2026-11-30 U9).
 */
function pricesWith(provider, model) {
  const id = model || app?.state()?.providers?.[provider]?.defaultModel || ''
  const all = app?.state()?.settings?.prices ?? []
  const mine = (p) => p.provider === provider && p.model === id
  if ($('#s-price-wrap').hidden) return all
  const a = $('#s-price-in').value
  const b = $('#s-price-out').value
  if (a === '' || b === '') return all.filter((p) => !mine(p))
  if (all.some(mine)) return all.map((p) => (mine(p) ? { ...p, input: Number(a), output: Number(b) } : p))
  return [...all, { provider, model: id, input: Number(a), output: Number(b) }]
}

/**
 * Settings → AI model: where the cost of the model in the form comes from, said under the limits, and the price boxes
 * where nothing says it: a provider that does not, a Claude model not in the app's list, or a price given before.
 */
let sourceAsk = 0
async function costSource() {
  const s = app?.state()
  if (!s) return
  const provider = $('#s-provider').value
  const info = s.providers[provider]
  const model = formModel(provider)
  const given = (s.settings.prices ?? []).find((p) => p.provider === provider && p.model === model)
  $('#s-price-in').value = given?.input ?? ''
  $('#s-price-out').value = given?.output ?? ''
  const ticket = ++sourceAsk
  let c = null
  try {
    c = (await app.api(`/api/cost?provider=${encodeURIComponent(provider)}&model=${encodeURIComponent(model)}`)).cost
  } catch {
    /* said nothing */
  }
  if (ticket !== sourceAsk) return
  const src = c?.source ?? 'none'
  const label = info?.label ?? provider
  const words = {
    local: '',
    provider: t('{provider} says what each call costs: the spend limits apply.', { provider: label }),
    table: t('Priced from Anthropic’s list prices of {date}: the spend limits apply. A price changed since is not known here.', { date: dateText(`${c?.asOf}T12:00:00`, { day: 'numeric', month: 'long', year: 'numeric' }) }),
    yours: t('Priced from the price you gave: the spend limits apply.'),
    none: c?.unlisted
      ? t('{model} is not in this app’s list of Claude prices: the spend limits cannot stop a run. Give its price here, or set a token limit.', { model: model || label })
      : t('{provider} does not say what a call costs: the spend limits cannot stop a run. Give the model’s price here, or set a token limit.', { provider: label }),
  }[src]
  $('#s-cost-src').textContent = words ?? ''
  $('#s-cost-src').hidden = !words
  $('#s-cost-src').classList.toggle('warn', src === 'none')
  $('#s-price-wrap').hidden = Boolean(info?.local) || !(src === 'none' || src === 'yours')
}

/** What the pattern makes of a part named "bracket" added today (as server exportnames.js outputBase does). */
function namesExample() {
  const pat = $('#p-names').value.trim() || '{name}'
  const d = new Date()
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const v = { name: 'bracket', date: day, id: `${day.replace(/-/g, '')}-101500-3fa9c1`, preset: presets()[0]?.name ?? 'Aluminium' }
  const clean = (s) => String(s).replace(/[^\p{L}\p{N}\-_.()]+/gu, '_')
  const base =
    clean(pat.replace(/\{(\w+)\}/g, (m, k) => (k in v ? clean(v[k]) : k)))
      .replace(/[_\-.]{2,}/g, (r) => r[0])
      .replace(/^[_\-.]+|[_\-.]+$/g, '')
      .slice(0, 100) || 'bracket'
  $('#p-names-eg').textContent = /[\\/]/.test(pat) ? t('No folders in the pattern: the part’s name is used.') : t('For example {file}', { file: `${base}.step` })
}
