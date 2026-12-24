// SPDX-License-Identifier: AGPL-3.0-only
// Measuring plans in the window (#mp-dlg; server plans.js, CAPTURE.md Y49;
// Engineer): what is measured on a checked scan saved as a plan, chosen in New
// scan, run on every scan of a folder, what happens with a part that does not
// pass, and the results so far.

import { $, api, desktop, detail, esc, level, state } from './core.js'
import { itemValue } from './measuredwords.js'
import { drawCharts } from './plancharts.js'
import { drawStudy } from './planstudy.js'
import { select } from './detail.js'
import { num } from '../format.js'
import { language, t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { ask, fail, notify } from '../ui.js'

const dlg = $('#mp-dlg')
/** The plans, as last read, and the one shown, with its history. */
let plans = []
let shown = null
/** Rows of the results drawn; all are in the CSV. */
const ROWS = 100

/** The plan New scan measures by, its id, or ''. */
export const planNow = () => (level() === 'engineer' && !$('#next-plan-row').hidden ? $('#next-plan').value : '')

/** The plans read again: New scan's list, and the window's where it is open. */
export async function readPlans() {
  plans = await api('/api/plans')
  const was = $('#next-plan').value
  $('#next-plan').innerHTML = `<option value="">${esc(t('None'))}</option>${plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}`
  $('#next-plan').value = plans.some((p) => p.id === was) ? was : ''
  showPurposeFor()
  if (dlg.open) await show($('#mp-which').value)
}
/** A plan says what the scan is for, and holds its CAD part: neither is asked. */
function showPurposeFor() {
  $('#next-plan-row').hidden = !plans.length || $('#purpose-row').hidden
  const by = plans.find((p) => p.id === planNow())
  $('#next-purpose').disabled = Boolean(by)
  if (by) $('#purpose-note').hidden = true
  $('#next-plan-note').hidden = !by
  $('#next-plan-note').textContent = by ? t('Checked against {file}, which the plan has: only the scan is needed. {what}.', { file: by.part.file, what: whatOf(by) }) : ''
}

document.addEventListener('purpose-shown', showPurposeFor)
/** The next scans measured by none: chosen for those just dropped alone. */
export function clearPlan() {
  $('#next-plan').value = ''
  showPurposeFor()
}

/** What a plan measures, in words. */
const whatOf = (p) =>
  [
    p.items.points ? tn(p.items.points, '{n} point', '{n} points') : '',
    p.items.faces ? tn(p.items.faces, '{n} face', '{n} faces') : '',
    p.items.sizes ? tn(p.items.sizes, '{n} size', '{n} sizes') : '',
    tu('the whole part ±{T} mm', { T: len(p.tolerance) }),
    p.alignment?.how === 'datums' ? t('set by its datums A, B and C') : '',
  ]
    .filter(Boolean)
    .join(', ')

/** The window, at one plan, or the first. */
export async function openPlans(id = '') {
  if (!dlg.open) dlg.showModal()
  plans = await api('/api/plans')
  await show(id)
}

async function show(id) {
  const p = plans.find((x) => x.id === id) ?? plans[0] ?? null
  $('#mp-none').hidden = Boolean(p)
  $('#mp-body').hidden = !p
  $('#mp-which').innerHTML = plans.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')
  $('#mp-which-row').hidden = !p
  shown = p && (await api(`/api/plans/${p.id}`))
  if (!shown) return
  $('#mp-which').value = shown.id
  draw()
}

const when = (at) => new Date(at).toLocaleString(language(), { dateStyle: 'short', timeStyle: 'short' })
const result = (l) => (l.error ? { text: t('not measured'), cls: 'bad' } : l.pass === true ? { text: t('pass'), cls: 'ok' } : l.pass === false ? { text: t('fail'), cls: 'bad' } : { text: t('cannot be told'), cls: 'warn' })
/** What a run's line says beside its result: why it was not measured, or what did not pass. */
function whyOf(l) {
  if (l.error) return l.error
  const off = (l.items ?? []).filter((x) => x.verdict !== 'in')
  const word = { out: t('outside'), untold: t('cannot be told'), none: t('no scan there') }
  const all = off.map((x) => `${x.name}: ${word[x.verdict] ?? '—'}`)
  if (l.wholePass === false) all.unshift(t('the part as a whole'))
  return `${all.slice(0, 6).join(', ')}${all.length > 6 ? ', …' : ''}`
}

function draw() {
  const p = shown
  $('#mp-about').textContent = `${t('CAD part {file}, version {n} of the plan: {what}.', { file: p.part.file, n: p.rev, what: whatOf(p) })}`
  $('#mp-held').hidden = !p.held
  if (p.held) $('#mp-held-text').textContent = p.held.why === 'error' ? t('Stopped: {name} could not be measured.', { name: p.held.name }) : p.held.why === 'fail' ? t('Stopped: {name} failed.', { name: p.held.name }) : t('Stopped: {name} cannot be told.', { name: p.held.name })
  $('#mp-fail').value = p.onFail
  $('#mp-aside-row').hidden = p.onFail !== 'aside'
  if (document.activeElement !== $('#mp-aside')) $('#mp-aside').value = p.asideTo
  $('#mp-aside').placeholder = p.aside
  for (const key of ['project', 'inspector']) if (document.activeElement !== $(`#mp-${key}`)) $(`#mp-${key}`).value = p.fields?.[key] ?? ''
  // From a scanner's program (Y16), where an add-on for one is on.
  $('#mp-scan-row').hidden = !p.scanName && !state.scanners?.some((a) => a.enabled)
  if (document.activeElement !== $('#mp-scan-name')) $('#mp-scan-name').value = p.scanName
  const run = p.run
  $('#mp-run-set').hidden = Boolean(run?.on)
  $('#mp-run-on').hidden = !run?.on
  if (run?.on) {
    const until = [run.count ? t('until {n} are measured', { n: run.count }) : '', run.until ? t('until {when}', { when: when(run.until) }) : ''].filter(Boolean).join(', ')
    $('#mp-run-text').textContent = `${t('Run on the scans in {folder}{until}: {n} measured, {m} waiting.', { folder: run.folder, until: until ? ` ${until}` : '', n: run.done, m: run.waiting })}`
  } else if (run && !$('#mp-folder').value) $('#mp-folder').value = run.folder
  const ended = run && !run.on && run.ended
  $('#mp-ended').hidden = !ended
  if (ended) $('#mp-ended').textContent = `${{ person: t('The last run was stopped.'), count: t('The last run ended: as many measured as asked.'), time: t('The last run ended: its time was over.') }[ended.why] ?? ''} ${tn(run.done, '{n} part measured.', '{n} parts measured.')}`
  $('#mp-inbox').textContent = t('A scan saved in the inbox folder, in {folder}, is measured by it too.', { folder: `Plans/${p.name}` })
  const { pass, fail: bad, untold, error } = p.tally
  $('#mp-tally').textContent = p.runs ? [t('{n} pass', { n: pass }), t('{n} fail', { n: bad }), untold ? t('{n} cannot be told', { n: untold }) : '', error ? t('{n} not measured', { n: error }) : ''].filter(Boolean).join(' · ') : t('Nothing has been measured by it yet.')
  $('#mp-csv').hidden = !p.runs
  $('#mp-csv').href = `/api/plans/${p.id}/history.csv`
  $('#mp-lot').hidden = !p.runs
  $('#mp-lot').href = `/api/plans/${p.id}/lot.csv`
  drawCharts($('#mp-charts'), p.charts, { open: openPart })
  drawStudy($('#mp-study'), p.study, { send: beginStudy, csv: `/api/plans/${p.id}/study.csv` })
  $('#mp-list').innerHTML = p.history
    .slice(0, ROWS)
    .map((l, i) => {
      const r = result(l)
      const why = whyOf(l)
      const has = (l.items ?? []).length
      return `<tr><td class="nowrap">${esc(when(l.at))}</td><td><button type="button" class="link" data-mp-job="${esc(l.job)}"${state.jobs.some((j) => j.id === l.job) ? '' : ' disabled'}>${esc(l.scan)}</button>${l.serial ? `<br><span class="dim">${esc(t('No. {number}', { number: l.serial }))}</span>` : ''}</td><td class="n-${r.cls} nowrap">${esc(r.text)}</td><td class="num">${l.withinT == null ? '' : `${num(l.withinT, 1)} %`}</td><td>${esc(why)}${has ? ` <button type="button" class="link" data-mp-more="${i}" aria-expanded="false">${esc(t('values'))}</button>` : ''}</td></tr>`
    })
    .join('')
  $('#mp-table').hidden = !p.runs
}

/** A repeatability study begun or ended (planstudy.js); another puts the last one's figures away. */
async function beginStudy(on) {
  if (on && shown.study && !(await ask(t('Begin another study? The figures of the last one are no longer shown; its scans stay in the results.'), { ok: t('Begin another study') }))) return
  await send('/study', { on })
}

/** A part shown, where it is still there. */
function openPart(id) {
  if (!state.jobs.some((j) => j.id === id)) return notify(t('This part is no longer in the list.'))
  dlg.close()
  select(id).catch(fail)
}

/** A run's values, under its line. */
function more(button) {
  const row = button.closest('tr')
  const open = button.getAttribute('aria-expanded') === 'true'
  button.setAttribute('aria-expanded', String(!open))
  if (open) return row.nextElementSibling?.remove()
  const l = shown.history[Number(button.dataset.mpMore)]
  const line = (x) => {
    const { value, limits } = itemValue(x.kind, { ...x, kind: x.of, deviationMm: x.value, withinPct: x.value })
    return `${x.name}: ${value} (${limits})`
  }
  row.insertAdjacentHTML('afterend', `<tr class="mp-values"><td></td><td colspan="4">${l.items.map((x) => `<span class="${{ in: '', out: 'n-bad' }[x.verdict] ?? 'n-warn'}">${esc(line(x))}</span>`).join('<br>')}</td></tr>`)
}

/** A change sent, and the plan as it is after it. */
async function send(path, body, method = 'POST') {
  try {
    await api(`/api/plans/${shown.id}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
    await readPlans()
    return true
  } catch (err) {
    fail(err)
    draw()
    return false
  }
}

const number = (sel) => ($(sel).value.trim() === '' ? null : Number($(sel).value))
$('#mp-which').onchange = () => show($('#mp-which').value).catch(fail)
$('#mp-go-on').onclick = () => send('/release')
$('#mp-fail').onchange = () => send('', { onFail: $('#mp-fail').value })
$('#mp-scan-name').onchange = () => send('', { scanName: $('#mp-scan-name').value })
$('#mp-aside').onchange = () => send('', { asideTo: $('#mp-aside').value.trim() })
for (const key of ['project', 'inspector']) $(`#mp-${key}`).onchange = () => send('', { fields: { [key]: $(`#mp-${key}`).value } })
$('#mp-run').onclick = () => send('/run', { folder: $('#mp-folder').value.trim(), count: number('#mp-count'), hours: number('#mp-hours'), fromNow: $('#mp-now').checked })
$('#mp-stop').onclick = () => send('/run', { stop: true })
for (const [button, input] of [
  ['#mp-folder-browse', '#mp-folder'],
  ['#mp-aside-browse', '#mp-aside'],
]) {
  $(button).hidden = !(desktop && window.scan2cad?.pickFolder)
  $(button).onclick = async () => {
    const f = await window.scan2cad.pickFolder($(input).value.trim() || undefined)
    if (!f) return
    $(input).value = f
    $(input).dispatchEvent(new Event('change'))
  }
}
$('#mp-list').onclick = (e) => {
  const job = e.target.closest('[data-mp-job]')
  if (job) openPart(job.dataset.mpJob)
  const values = e.target.closest('[data-mp-more]')
  if (values) more(values)
}
$('#mp-rename').onclick = async () => {
  const name = await ask(t('The plan’s name:'), { ok: t('Save'), input: shown.name })
  if (name?.trim()) await send('', { name })
}
$('#mp-delete').onclick = async () => {
  if (await ask(t('Delete the measuring plan “{name}” and its results? The parts it measured stay.', { name: shown.name }), { ok: t('Delete'), danger: true })) await send('', null, 'DELETE')
}

/** Another drawing of the part: what the plan measures looked for on it, and what is not there asked about first. */
$('#mp-part').onclick = () => $('#mp-part-file').click()
$('#mp-part-file').onchange = async () => {
  const [file] = $('#mp-part-file').files
  $('#mp-part-file').value = ''
  if (!file) return
  const put = (leave) => api(`/api/plans/${shown.id}/part?name=${encodeURIComponent(file.name)}${leave ? '&leave' : ''}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
  try {
    let r = await put(false)
    if (r.asked) {
      const names = `${r.lost.slice(0, 8).join(', ')}${r.lost.length > 8 ? ', …' : ''}`
      if (!(await ask(t('Not on {file} as the plan has it: {names}. Take the new CAD part and leave these out?', { file: file.name, names }), { ok: t('Leave them out'), safe: true }))) return
      r = await put(true)
    }
    notify(r.same ? t('This is the CAD part the plan has already.') : t('The plan measures on {file} now, as version {n}.', { file: r.part.file, n: r.rev }))
    await readPlans()
  } catch (err) {
    fail(err)
  }
}

$('#mp-x').onclick = () => dlg.close()
// The files are sorted again: with a plan, no CAD part is missing.
$('#next-plan').onchange = () => document.dispatchEvent(new Event('purpose-shown'))
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-plans]')) openPlans(planNow()).catch(fail)
})

/** What is measured on the part shown, saved as a plan. */
$('#n-plan-save').onclick = async () => {
  const job = detail?.job
  if (!job) return
  const name = await ask(t('What is measured on this part, with its CAD part and tolerances, is saved as a plan and can be run on every next scan of the part. Its name:'), { ok: t('Save the plan'), input: (detail.result?.inspect?.reference ?? job.name).replace(/\.[^.]+$/, '') })
  if (!name?.trim()) return
  try {
    const p = await api('/api/plans', { method: 'POST', body: JSON.stringify({ job: job.id, name }) })
    await readPlans()
    openPlans(p.id).catch(fail)
  } catch (err) {
    fail(err)
  }
}
/** The list of a part measured by a plan, changed on it, taken by the plan. */
$('#n-plan-take').onclick = async () => {
  const job = detail?.job
  if (!job?.plan) return
  try {
    const p = await api(`/api/plans/${job.plan.id}`, { method: 'POST', body: JSON.stringify({ fromJob: job.id }) })
    notify(t('The plan “{name}” measures this from now on, as version {n}.', { name: p.name, n: p.rev }))
    if (detail?.job?.id === job.id) showPlanOf({ plan: { name: p.name, rev: p.rev } })
  } catch (err) {
    fail(err)
  }
}
/** The lines of the tool about plans: what the part shown was measured by. */
export function showPlanOf(job) {
  $('#n-plan-by').hidden = !job?.plan
  if (job?.plan) $('#n-plan-by').textContent = job.plan.own ? t('Measured by the plan “{name}”, version {n}, then changed here.', { name: job.plan.name, n: job.plan.rev }) : t('Measured by the plan “{name}”, version {n}.', { name: job.plan.name, n: job.plan.rev })
  $('#n-plan-take').hidden = !job?.plan?.own
}

/** The service says a plan changed, or a run of one ended (app/events.js). held: it stopped at that part. */
let reading = null
export function onPlans({ held = null, drifts = [], name = '' } = {}) {
  const showIt = { label: t('Show the plan'), run: () => openPlans(plans.find((p) => p.name === name)?.id).catch(fail) }
  // Before a part fails: said once, when the drift first shows.
  if (drifts.length) notify(t('In the measuring plan “{name}”, {what} drifts towards a limit; no part has failed for it yet.', { name, what: drifts.join(', ') }), { bad: true, action: showIt })
  if (held) notify(t('The measuring plan “{name}” stopped at {scan}, which did not pass.', { name, scan: held }), { bad: true, action: showIt })
  if (!dlg.open && !$('#new-dlg').open) return
  clearTimeout(reading)
  reading = setTimeout(() => readPlans().catch(fail), 300)
}
