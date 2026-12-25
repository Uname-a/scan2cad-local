// SPDX-License-Identifier: AGPL-3.0-only
// The part shown: selected, its head, its verdict, and all that is filled in
// as it changes.

import { $, FINISHED, api, detail, esc, level, selected, setDetail, setSelected, shownJob, state } from './core.js'
import { renderJob as renderRunChoices } from '../choices.js'
import { cancelledWords, cutWords } from '../cutshort.js'
import { num, plainDirections, timeText, usd } from '../format.js'
import { language, mark, t, tn } from '../i18n.js'
import { len, lenAsIs, saySizes, tnu, tu, unitWord } from '../lengths.js'
import { closeTool } from '../tools/bar.js'
import { showHints } from '../tools/hints.js'
import { showCalipers } from '../tools/measure.js'
import { showPrepare } from '../tools/prepare.js'
import { ask, fail, menu, notify } from '../ui.js'
import { renderVersions } from '../versions.js'
import { showAssumptions } from './assumptions.js'
import { diagLinks, renderFiles } from './files.js'
import { refresh } from './header.js'
import { keepLastPart } from './lastpart.js'
import { mdToHtml, showLog } from './log.js'
import { forgetSize } from './headsize.js'
import { keepingRoom } from './holdhead.js'
import { looking, showLookPanel } from './look.js'
import { measuredVerdict } from './measuredwords.js'
import { addMarks, showMarks, syncMarks } from './marks.js'
import { showAgent } from './ownagent.js'
import { renderJobs, setSideOpen, sideOpen } from './parts.js'
import { renderSteps } from './run.js'
import { openNew } from './newscan.js'
import { forgetPointing } from './pointing.js'
import { openSettings } from './settings.js'
import { syncStudio } from './studio.js'
import { offers, rebuildPaid, renderNext } from './nextstep.js'
import { addedHtml, pickScan, takesScan } from './addscan.js'
import { showRefused } from './addbyhand.js'
import { againHtml } from './scanagain.js'
import { photoOfMissing, takesPhoto } from './photos.js'
import { syncPlaces } from './places.js'
import { skinsOf } from '../places.js'
import { pickTab, syncTabs, tabAvail } from './tabs.js'
import { showTree, showTried, tree, treeEdits } from './tree.js'
import { showUpload, uploads } from './upload.js'
import { fitViewer, showSections, showViewer, syncSize } from './view.js'
import { showWhole } from './whole.js'
import { editsKept } from './keptedits.js'
import { showClean } from '../clean/workspace.js'
import { write } from '../say.js'
import { paidModels, paidWords } from '../whichmodel.js'
import { showAsk } from './askpaid.js'
import { badgeOf, failureOf, grade, notCleaned, opensCount, placeOf, routeWord, stageWord, statusLine } from './words.js'

// A job picked: its name at once, the rest when its detail arrives; a later pick wins over an earlier answer.
let picking = 0
export async function select(id, { keepSide = false } = {}) {
  // Changes under Features not yet made are let go with the part: asked first, as Settings and the sketch editor ask
  // (AUDIT-2026-11-30 U5). Not once they are sent, while the part is rebuilt with them, nor where they are kept beside
  // the part, to be offered when it is shown again (keptedits.js).
  if (selected !== id && unmadeEdits() && !editsKept() && !(await ask(t('Open another part? Your changes under Features are not made yet, and are let go.'), { ok: t('Discard changes'), safe: true }))) return
  const ticket = ++picking
  const changed = selected !== id
  setSelected(id)
  if (sideOpen() && !keepSide) setSideOpen(false)
  renderJobs()
  if (changed) {
    const j = state?.jobs.find((x) => x.id === id)
    $('#empty').hidden = true
    $('#detail').hidden = false
    $('#detail').classList.add('loading')
    $('#d-name').textContent = j?.name ?? ''
    forgetSize()
    $('#d-verdict').className = 'verdict busy'
    $('#d-verdict').textContent = t('Loading…')
    $('#pane').scrollTop = 0
    closeTool()
    forgetPointing()
  }
  let d
  try {
    d = await api(`/api/jobs/${id}`)
  } catch (err) {
    if (ticket === picking) {
      $('#detail').classList.remove('loading')
      fail(err)
    }
    return
  }
  if (ticket !== picking) return
  setDetail(d)
  keepLastPart(id)
  $('#detail').classList.remove('loading')
  renderDetail()
  showBehind(id)
}

/**
 * What has changed behind a finished part's reports since they were made (the service's record, CAPTURE.md Y107): a
 * newer calibration, a file of the job changed, another version of the app. Nothing shown where nothing has.
 */
async function showBehind(id) {
  const box = $('#d-behind')
  box.hidden = true
  if (!FINISHED.includes(state?.jobs.find((x) => x.id === id)?.status)) return
  const r = await api(`/api/jobs/${id}/record`).catch(() => null)
  if (selected !== id || !r?.changed?.length) return
  const said = { file: t('a file of the part has changed'), calibration: t('the scanner has a newer calibration, or the one used is gone'), app: t('made with another version of the app') }
  box.textContent = t('Since this report was made: {what}.', { what: [...new Set(r.changed.map((c) => said[c.kind] ?? c.kind))].join('; ') })
  box.title = r.changed.map((c) => c.words).join(String.fromCharCode(10))
  box.hidden = false
}

/** The part shown has changes under Features (numbers, sketches drawn) not sent to be made. */
function unmadeEdits() {
  const job = shownJob()
  return Boolean(job && tree?.jobId === job.id && tree.data && !tree.busy && treeEdits().length)
}

/**
 * The figures in even rows: as many columns as fit at their least width, then as few as fill the rows those take —
 * eight figures where seven fit stand four and four, not seven and one. Set as --cols (style.css .stats).
 */
function evenStats() {
  const el = $('#d-figures')
  const n = el.children.length
  const w = el.clientWidth
  if (n && w) {
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0
    const fit = Math.max(1, Math.floor((w + gap) / (STAT_MIN_PX + gap)))
    el.style.setProperty('--cols', String(Math.ceil(n / Math.ceil(n / fit))))
  }
  el.classList.toggle('even', Boolean(n && w))
}
/** A figure's least width, px: style.css .stats' minmax. */
const STAT_MIN_PX = 108
new ResizeObserver(evenStats).observe($('#d-figures'))

export function stat(label, value) {
  return `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
}

/**
 * The part's figures (Engineer): [{ label, value, line, go }]. Those marked line stand on one line under its name, the
 * share within tolerance being in the sentence there already; go: a click on it shows what it counts. All of them
 * stand under Checks.
 */
function renderFigures(figures) {
  $('#d-stats').innerHTML = figures
    .filter((f) => f.line)
    .map((f) => (f.go ? `<button type="button" class="stat-item" data-go="${f.go}" title="${esc(t('Show them on the part'))}">${esc(f.label)} <b>${esc(f.value)}</b></button>` : `<span class="stat-item">${esc(f.label)} <b>${esc(f.value)}</b></span>`))
    .join('')
  $('#d-figures').innerHTML = figures.map((f) => stat(f.label, f.value)).join('')
  $('#d-figures-wrap').hidden = !figures.length
  evenStats()
}

// ---- The angles off (server angles.js), numbered in a list and at the same numbers on the part.
const RELATIONS = { parallel: mark('parallel'), square: mark('square'), coaxial: mark('coaxial') }
/** Each angle off: what it is of, how far off, and where: [{ text, plain (in words anyone can read), at: [points] }]. */
export function anglesOff(result) {
  const a = result?.angles
  if (!a) return []
  const of = (e) => (e.features?.length ? e.features.join(', ') : (e.id ?? ''))
  const place = (e) => (Array.isArray(e?.at) && e.at.every(Number.isFinite) ? [e.at] : [])
  return [
    ...(a.elements ?? []).filter((e) => e.verdict === 'off').map((e) => ({ text: t('{what}: {deg}° off the scan under it', { what: `${of(e)} (${e.id})`, deg: num(e.tiltDeg, 2) }), plain: t('This face leans {deg}° from the scan under it.', { deg: num(e.tiltDeg, 2) }), at: place(e) })),
    ...(a.pairList ?? [])
      .filter((p) => p.verdict === 'off')
      .map((p) => ({ text: t('{a} to {b}: {deg}° off {relation}', { a: p.a.id, b: p.b.id, deg: num(p.offDeg, 2), relation: RELATIONS[p.relation] ? t(RELATIONS[p.relation]) : p.relation }), plain: t('This face is {deg}° off {relation} with another.', { deg: num(p.offDeg, 2), relation: RELATIONS[p.relation] ? t(RELATIONS[p.relation]) : p.relation }), at: [...place(p.a), ...place(p.b)] })),
  ]
}
addMarks('off', { button: '#d-off-show', colour: '#cf222e', places: () => (FINISHED.includes(detail?.job?.status) ? anglesOff(detail.result) : []).flatMap((o, i) => o.at.map((at) => ({ at, text: String(i + 1) }))) })
function renderOff(job, result) {
  const list = FINISHED.includes(job.status) ? anglesOff(result) : []
  $('#d-off').hidden = !list.length
  $('#d-off-h').textContent = t('Angles off by more than ±{deg}°', { deg: num(result?.angles?.limitDeg ?? 0.5) })
  $('#d-off-list').innerHTML = list.map((o) => `<li>${esc(o.text)}</li>`).join('')
}
$('#d-stats').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]')?.dataset.go
  if (!go) return
  pickTab('summary')
  showMarks(go)
  $(go === 'off' ? '#d-off' : '#d-assume').scrollIntoView({ block: 'nearest' })
})

/** What keeps a finished part's verdict open, in short words: angles off, walls too thin to be any, hollows sealed in, an open STL. */
function openOf(result) {
  const open = []
  const off = Number(result?.angles?.off)
  if (off > 0) open.push(t('angles off by more than ±{deg}°: {n}', { n: num(off), deg: num(result.angles.limitDeg ?? 0.5) }))
  const skins = skinsOf(result?.fins).length
  if (skins > 0) open.push(t('walls too thin to be made: {n}', { n: skins }))
  const hollows = (result?.bodyCheck ?? []).reduce((n, b) => n + (Number(b.voids) || 0), 0)
  if (hollows > 0) open.push(t('hollows sealed inside the part: {n}', { n: hollows }))
  if (result?.stl && result.stl.manifold === false) open.push(t('the STL is not watertight'))
  return open
}

/** The sentence under the part's name: how it went, in words anyone can read. */
export function verdictOf(job, result) {
  const s = job.status
  if (FINISHED.includes(s) && job.result?.clean) {
    const c = job.result.clean
    if (notCleaned(c)) return { cls: '', text: t('Not cleaned yet: {points} points read.', { points: num(c.points) }) }
    return { cls: 'good', text: t('Cleaned: {points} points read, {kept} now.', { kept: num(c.kept), points: num(c.points) }) }
  }
  if (FINISHED.includes(s)) {
    const w = result?.review?.withinT
    const T = result?.tolerance?.T
    if (w === undefined || T === undefined) return { cls: 'good', text: t('Finished.') }
    if (w === null) return { cls: 'look', text: t('Not judged: the check against the scan did not answer. Build it again to have it measured.') }
    // What keeps the verdict open, said in the line itself (AUDIT-2026-11-30 V2, R1).
    const open = opensCount(s) ? openOf(result) : []
    const g = grade(s, w, open.length > 0)
    if (s === 'target_reached' && !open.length) open.push(t('the plan’s verdict (see the report)'))
    const vars = { pct: num(w), T: len(T) }
    const iv = result?.inspect?.verdict
    if (iv) {
      // Named points, chosen faces or sizes that decide it (Y48): said, not the whole part's share.
      const own = measuredVerdict(result)
      if (own) return own
      const ref = { ...vars, file: result.inspect.reference, mark: num(iv.passPct) }
      if (iv.untold && iv.tempMm) {
        const e = { ...ref, e: len(iv.errorMm) }
        return { cls: 'close', text: iv.scannerIn ? tu('Cannot be told: {pct} % of the scan within ±{T} mm of {file}, against the {mark} % it takes to pass, and the scanner’s own error with what the part’s temperature leaves open (±{e} mm together) could take it either way.', e) : tu('Cannot be told: {pct} % of the scan within ±{T} mm of {file}, against the {mark} % it takes to pass, and what the part’s temperature leaves open (±{e} mm) could take it either way.', e) }
      }
      if (iv.untold) return { cls: 'close', text: tu('Cannot be told: {pct} % of the scan within ±{T} mm of {file}, against the {mark} % it takes to pass, and the scanner’s own error (±{e} mm by its last check) could take it either way.', { ...ref, e: len(iv.errorMm) }) }
      return iv.pass ? { cls: 'good', text: tu('Pass: {pct} % of the scan within ±{T} mm of {file}.', ref) } : { cls: 'look', text: tu('Fail: {pct} % of the scan within ±{T} mm of {file}, under the {mark} % it takes to pass. The red and blue areas show where the part differs from it.', ref) }
    }
    if (g !== 'good' && open.length) {
      const and = { ...vars, open: open.join('; ') }
      // Simple opens with the word its list has on the part; Engineer's list has the exact status.
      if (level() === 'engineer') return { cls: g, text: tu('Not met yet: {pct} % of the scan within ±{T} mm. Still open: {open}.', and) }
      return { cls: g, text: g === 'close' ? tu('Close match: {pct} % of the scan within ±{T} mm. Still open: {open}.', and) : tu('Needs a look: {pct} % of the scan within ±{T} mm. Still open: {open}.', and) }
    }
    return {
      cls: g,
      text: g === 'good' ? tu('Good match: {pct} % of the scan within ±{T} mm.', vars) : g === 'close' ? tu('Close match: {pct} % of the scan within ±{T} mm. The coloured areas show where it differs.', vars) : tu('Needs a look: {pct} % of the scan within ±{T} mm. The red and blue areas show where it differs.', vars),
    }
  }
  if (s === 'running') return { cls: 'busy', text: t('Building: {stage}…', { stage: stageWord(job.stage ?? 'clean') }) }
  if (job.asks) return { cls: 'turn', text: t('Your turn: it waits for your OK, as it would use an AI model that costs money.') }
  if (s === 'queued') {
    const q = state.queue
    if (q?.runAt) return { cls: 'busy', text: t('In line: the queue starts at {time}.', { time: timeText(q.runAt, { hour: '2-digit', minute: '2-digit' }) }) }
    if (q?.paused) return { cls: 'busy', text: t('In line: the queue is paused.') }
    // None before it: it starts at once, and is said to be starting, as it will be.
    if (!(placeOf(job.id) > 0) && (!q?.running || q.running === job.id) && !state.jobs.some((j) => j.id !== job.id && j.status === 'running')) return { cls: 'busy', text: t('Building: {stage}…', { stage: stageWord('clean') }) }
    return { cls: 'busy', text: t('In line: it starts when the job before it finishes.') }
  }
  if (s === 'paused') return { cls: 'turn', text: t('Paused: its checkpoint is kept. Resume it when you are ready.') }
  if (s === 'waiting') return { cls: 'turn', text: job.waitFor === 'cleaned' ? t('Your turn: look at what the cleanup took.') : t('Your turn: check the axes, then build.') }
  if (s === 'byhand') return { cls: 'turn', text: t('Your turn: the scan is ready to be modelled in Studio.') }
  if (s === 'failed') return { cls: 'failed', text: failureOf(job).title }
  // Shown before it runs (look.js): the scan in the view, what it is to be, and one button to start it.
  if (s === 'draft' && job.splitInto) return { cls: '', text: t('This scan’s parts are modelled each by itself.') }
  if (s === 'draft' && looking(job)) return { cls: 'turn', text: t('Your turn: look the scan over, then start.') }
  if (s === 'cancelled') return { cls: '', text: t('Cancelled.') }
  if (s === 'interrupted') return { cls: 'turn', text: t('Stopped when the app closed.') }
  return { cls: '', text: t('Not started.') }
}
menu($('#v-more'))
menu($('#d-dots'))
/** A job whose files are still on their way in: nothing of it to build yet. */
const uploading = (job) => uploads.has(job.id)
$('#d-folder').onclick = () => shownJob() && window.scan2cad?.openJobFolder(shownJob().id)

/** The head of a job: name, sentence, buttons, bar, banners and steps; drawn again on every live update. */
export const renderDetailHead = () => keepingRoom(detail.job, drawHead)
function drawHead() {
  const job = detail.job
  const result = detail.result
  $('#d-name').textContent = job.name
  syncSize(job, result, detail.files)
  showUpload()
  showLookPanel(job)
  const v = verdictOf(job, result)
  $('#d-verdict').className = `verdict ${v.cls}`
  write($('#d-verdict'), v.text)
  // A scan that is a copy at another scale, made to print (CLEANUP.md K90): never taken for the part's true size.
  $('#d-copyscale').hidden = !job.copyScale
  write($('#d-copyscale'), job.copyScale ? t('This scan is a copy at {pct} % of the part’s size, made to print: what is built or measured from it is at that scale.', { pct: num(+(100 * job.copyScale).toFixed(2)) }) : '')
  // Its points put together here from the scanner's frames, and that not yet shown to be accurate (REQ-42).
  $('#d-trial').hidden = !job.trial
  write($('#d-trial'), job.trial ? t('Trial: this scan was put together here from the scanner’s saved frames. How accurate that is has not been shown on an object of known size yet, so take its sizes as a trial.') : '')
  renderNext(v.cls)
  showRefused(job)
  syncPlaces()
  // A scan checked against a CAD part: its line above opens with Pass or Fail, which the run's own "not done" would speak over.
  const judged = FINISHED.includes(job.status) && result?.inspect?.verdict
  $('#d-sub').textContent = `${judged ? '' : job.result?.clean ? badgeOf(job).text : job.asks ? t('needs your OK') : job.waitFor === 'cleaned' ? t('check the cleanup') : statusLine(job.status)}${job.stage && job.status === 'running' ? ` · ${stageWord(job.stage)}` : ''}${job.usage ? ` · ${tn(job.usage.turns, '{n} turn', '{n} turns')}` : ''}`
  const busy = ['running', 'queued'].includes(job.status)
  $('#d-progress').hidden = !busy || Boolean(job.asks)
  $('#d-bar').style.width = `${job.progress || 2}%`
  $('#d-cancel').hidden = !busy
  // Pause a run at its next safe point; asked and not yet paused, Resume calls it off. A queued job moves up or down.
  $('#d-pause').hidden = !(job.status === 'running' && job.canPause)
  $('#d-pause').textContent = job.pausing ? t('Resume') : t('Pause')
  const at = job.status === 'queued' ? (state.queue?.order ?? []).indexOf(job.id) : -1
  $('#d-up').hidden = at < 1
  $('#d-down').hidden = at < 0 || at >= state.queue.order.length - 1
  // A job that starts under an open detail: no Build again, and no Delete while it runs; waiting, the banner builds.
  $('#d-retry').hidden = busy || job.status === 'waiting' || job.status === 'byhand' || looking(job) || uploading(job)
  // A model that costs money is named before the press, here and beside every other button that starts a run.
  const paid = paidModels(job, state)
  $('#d-retry').textContent = paid.length ? t('Build again with {model}', { model: paid.join(' + ') }) : t('Build again')
  $('#d-retry').title = paidWords(job, state)
  showAsk(job)
  $('#d-wait-model').textContent = paidWords(job, state)
  renderRunChoices(job, detail?.result)
  if (offers('improve')) $('#d-route').hidden = true
  $('#d-delete').hidden = job.status === 'running'
  $('#d-add-scan').hidden = !takesScan(detail)
  $('#d-add-scan').title = [t('Another scan of this part, of what the first did not see: placed on the first, and the part measured against it'), rebuildPaid(job)].filter(Boolean).join('. ')
  renderVersions(job)
  // What was sent to the AI model (F9): for a part an AI model has worked on.
  $('#d-sent').hidden = !(job.usage || job.spent || /agent/.test(job.result?.route ?? ''))
  $('#d-dots').hidden = [...document.querySelectorAll('#d-dots .menu-list > button')].every((b) => b.hidden)
  diagLinks(job)
  $('#d-wait').hidden = job.status !== 'waiting' || job.waitFor === 'cleaned'
  showWhole(job, result)
  // A finished part can be edited by hand in Banana Scan's window (desktop); while it is open there, said, with the way back.
  $('#d-banana').hidden = !(window.scan2cad?.showEngine && FINISHED.includes(job.status) && !state.engineEdit && !state.studio)
  $('#d-banana-open').hidden = state.engineEdit?.job !== job.id
  syncStudio()
  // A part for the person's own AI agent (external.js), queued or not yet past modelling: whose agent is at it, or how to hand it over.
  showAgent()
  renderFailure(job)
  renderSteps()
  // While a run is under way, its activity is the thing to read, at either level.
  document.querySelector('[data-dtab="activity"]').classList.toggle('eng', FINISHED.includes(job.status))
  syncTabs()
  showHints(job)
  showPrepare(job)
  showCalipers(job)
  showTried(job)
}

function renderFailure(job) {
  const box = $('#d-fail')
  box.hidden = job.status !== 'failed'
  if (box.hidden) return
  const f = failureOf(job)
  box.innerHTML = `<b>${esc(f.title)}</b><span>${esc([f.next, paidWords(job, state)].filter(Boolean).join(' '))}</span>
    <span class="fail-acts"><button type="button" class="${f.file ? '' : 'primary'}" data-fail="again">${esc(t('Try again'))}</button>${f.engine ? `<button type="button" data-fail="engine">${esc(t('Restart engine'))}</button>` : ''}${f.settings ? `<button type="button" data-fail="settings">${esc(t('Settings'))}</button>` : ''}${f.agent && !['clean', 'inspect'].includes(job.purpose) ? `<button type="button" data-fail="agent">${esc(t('Use an AI app you already have'))}</button>` : ''}</span>
    <details><summary>${esc(t('Details'))}</summary><pre>${esc(job.error ?? '')}</pre></details>`
}
$('#d-fail').addEventListener('click', async (e) => {
  const what = e.target.closest('button[data-fail]')?.dataset.fail
  if (!what || !detail) return
  if (what === 'settings') return openSettings('model')
  // No key to call the model with: the part given to the person's own agent instead (ROADMAP D10).
  if (what === 'agent') {
    return api(`/api/jobs/${detail.job.id}/agent/take`, { method: 'POST', body: '{}' })
      .then(() => select(detail.job.id))
      .catch(fail)
  }
  // A run the provider refused the key of kept its checkpoint (AUDIT Q4): trying again picks up there.
  if (what === 'again' && (detail.job.interrupted?.keyRefused || detail.job.interrupted?.keyMissing)) {
    return api(`/api/jobs/${detail.job.id}/resume`, { method: 'POST' })
      .then(() => select(detail.job.id))
      .catch(fail)
  }
  if (what === 'engine') {
    const b = e.target.closest('button')
    b.disabled = true
    b.textContent = t('Restarting…')
    try {
      await api('/api/engine/stop', { method: 'POST' })
      await api('/api/engine/start', { method: 'POST', body: '{}' })
      notify(t('The engine is running again.'))
    } catch (err) {
      fail(err)
    }
    b.disabled = false
    b.textContent = t('Restart engine')
    return refresh()
  }
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch(fail)
})

/** A side of the part as the scan advice names it (scanadvice.js SIDES): "the −Z side". */
function sideName(side) {
  return /^[-+][xyz]$/.test(side) ? t('the {axis} side', { axis: `${side[0] === '-' ? '−' : '+'}${side[1].toUpperCase()}` }) : side
}

/** One piece of scanning advice (scanadvice.js) in words: what the scan shows, its likely cause, what helps. */
function adviceHtml(a) {
  if (a.kind === 'noisy') {
    const what = tnu(a.faces, '{n} face reads noisy: its points scatter {sigma} mm, against {rest} mm on the rest of the scan.', '{n} faces read noisy: their points scatter {sigma} mm, against {rest} mm on the rest of the scan.', { sigma: len(a.sigma), rest: len(a.rest) })
    const help = a.sprayed ? t('The part was sprayed: a second light coat, or scanning closer and slower, may help.') : t('Shiny, dark or clear surfaces scatter the scanner’s light. A light coat of scanning spray helps; give its thickness for the next scan and it is taken off.')
    return `<li>${esc(what)} ${esc(help)}${a.sprayed ? '' : ` <button type="button" class="link" id="d-advice-spray">${esc(t('Set the spray for the next scan'))}</button>`}</li>`
  }
  if (a.kind === 'missing') {
    const what = t('{pct} % of the part has no scan near it: the model filled it in.', { pct: num(a.pct) })
    const sides = a.unseen?.length ? t('Not scanned: {sides}. The side a part stands on is never seen: scan it again standing on another, and add that scan to this part. Leave marker dots on the part in both scans, or see some of the same faces in both.', { sides: a.unseen.map(sideName).join(', ') }) : ''
    const more = t('Deep holes and pockets need the scanner tilted into them; thin edges and inside corners, scanning closer.')
    const add = takesScan(detail) ? ` ${esc(rebuildPaid(detail.job))} <button type="button" class="link" id="d-advice-scan">${esc(t('Add a scan of it…'))}</button>${takesPhoto() ? ` <button type="button" class="link" id="d-advice-photo">${esc(t('Add a photo of it…'))}</button>` : ''}` : ''
    return `<li>${esc(what)}${sides ? ` ${esc(sides)}` : ''} ${esc(more)}${add}</li>`
  }
  return ''
}

/** The spray's thickness for the next scan, one click from the advice: its field shown (Simple too) and focused. */
export function openSpray() {
  openNew({ details: true })
  $('#next-spray-wrap').classList.remove('eng')
  $('#next-spray').focus()
}

/**
 * A scan check's warning (scancheck.js) as shown: in another language from its key, its numbers written that
 * language's way; in Simple, a direction the engine gives as a vector ("toward [-0.77, -0.23, -0.59]") said as the
 * axis it is nearest ("toward ≈ −X"), the numbers kept for Engineer (AUDIT-2026-11-30 U12, U13).
 */
function checkText(c) {
  const vars = c.say?.vars && Object.fromEntries(Object.entries(c.say.vars).map(([k, v]) => [k, num(v)]))
  const text = saySizes(language() !== 'en' && c.say?.key ? t(c.say.key, vars) : c.text)
  return level() === 'simple' ? plainDirections(text) : text
}

/**
 * A part scanned in pieces, placed by hand (CLEANUP.md K54): on the part, its pieces opened in a cleanup where a piece
 * was not placed by its shape (or places were kept already); on that cleanup, its places kept for the part.
 */
function renderPieces(job, result) {
  const box = $('#d-pieces')
  const busy = job.status === 'running' || job.status === 'queued'
  const left = (result?.pieces ?? []).filter((d) => !d.merged || d.ambiguous)
  const forPart = job.purpose !== 'clean' && job.pieces && (left.length || job.piecePairs || job.piecesClean)
  const forPieces = job.purpose === 'clean' && job.piecesFor
  box.hidden = busy || !(forPart || forPieces)
  if (box.hidden) return
  if (forPart) {
    const said = job.piecePairs ? [t('Places for its pieces are kept: the next build merges them so.'), paidWords(job, state)].filter(Boolean).join(' ') : t('Not every piece was placed by its shape. Place them yourself in a cleanup: by shape, by marker dots or by three points on each.')
    box.innerHTML = `<span>${esc(said)}</span> <button type="button" id="d-pieces-place"${job.piecePairs ? '' : ' class="primary"'}>${esc(t('Place the pieces'))}</button>${job.piecePairs ? ` <button type="button" id="d-pieces-build" class="primary">${esc(t('Build again'))}</button>` : ''}`
    $('#d-pieces-place').onclick = () => api(`/api/jobs/${job.id}/pieces/place`, { method: 'POST' }).then((c) => select(c.id)).catch(fail)
    if ($('#d-pieces-build')) $('#d-pieces-build').onclick = () => api(`/api/jobs/${job.id}/start`, { method: 'POST' }).then(() => select(job.id)).catch(fail)
    return
  }
  box.innerHTML = `<span>${esc(t('These are the pieces of {name}. Place them here, by shape, marker dots or three points, then keep their places for the part.', { name: job.piecesFor.name ?? '' }))}</span> <button type="button" id="d-pieces-use" class="primary">${esc(t('Use these places for the part'))}</button>`
  $('#d-pieces-use').onclick = () =>
    api(`/api/jobs/${job.id}/clean/pieces`, { method: 'POST' })
      .then((r) => {
        const still = r.pieces.filter((p) => !p.moved).map((p) => p.name)
        notify(still.length ? t('Kept for the part. Not moved from where its file put it: {names}.', { names: still.join(', ') }) : t('Kept for the part: its next build merges the pieces so.'))
        select(r.part.id)
      })
      .catch(fail)
}

/** The scan's checks and the scanning advice, for the part shown; drawn again when the level changes (level.js). */
export function renderChecks() {
  if (!detail) return
  const { job, result } = detail
  // Scan check warnings (scancheck.js): what in the scan itself may lead the model wrong, said before it models.
  const checks = result?.scanChecks ?? []
  // Scanning advice (scanadvice.js): faces that read noisy and the part's share with no scan near, with their likely causes.
  const advice = result?.scanAdvice ?? []
  const added = addedHtml(result)
  const again = againHtml()
  $('#d-checks').hidden = (!checks.length && !advice.length && !added && !again) || job.status === 'running' || job.status === 'queued'
  $('#d-checks').innerHTML = [added ? `<b>${esc(t('Added scan'))}</b><ul>${added}</ul>` : '', checks.length ? `<b>${esc(t('Scan check'))}</b><ul>${checks.map((c) => `<li>${esc(checkText(c))}</li>`).join('')}</ul>` : '', advice.length ? `<b>${esc(t('Scanning advice'))}</b><ul>${advice.map(adviceHtml).join('')}</ul>` : '', again].join('')
  if ($('#d-advice-spray')) $('#d-advice-spray').onclick = openSpray
  if ($('#d-advice-scan')) $('#d-advice-scan').onclick = pickScan
  if ($('#d-advice-photo')) $('#d-advice-photo').onclick = photoOfMissing
}

function renderDetail() {
  if (!detail) return
  const { job, result, files, log } = detail
  $('#empty').hidden = true
  $('#detail').hidden = false
  renderDetailHead()

  const figures = []
  const figure = (label, value, more = {}) => figures.push({ label, value, ...more })
  // Numbers as the page's language writes them, "37,5 %" in German (AUDIT-2026-11-30 U13).
  // Set by its datums, the verdict's share goes first, and the rest are said to be the best fit's.
  const set = result?.inspect?.datums?.set ? result.inspect.datums : null
  if (set) figure(tu('within ±{T} mm, by the datums', { T: len(result.tolerance?.T) }), `${num(set.withinT ?? '?')} %`)
  if (result?.review) figure(set ? tu('within ±{T} mm, by best fit', { T: len(result.tolerance?.T) }) : tu('within ±{T} mm', { T: len(result.tolerance?.T) }), `${num(result.review.withinT ?? '?')} %`)
  // The tolerable band beside T (AUDIT Q3), and the ideal band where T was widened past it.
  const bands = result?.bands
  if (bands?.ideal && Number(result.tolerance?.T) !== bands.ideal.mm) figure(set ? tu('within ±{T} mm, the ideal, by best fit', { T: len(bands.ideal.mm) }) : tu('within ±{T} mm, the ideal', { T: len(bands.ideal.mm) }), `${num(bands.ideal.pct ?? '?')} %`, { line: true })
  if (bands?.tolerable) figure(set ? tu('within ±{T} mm, tolerable, by best fit', { T: len(bands.tolerable.mm) }) : tu('within ±{T} mm, tolerable', { T: len(bands.tolerable.mm) }), `${num(bands.tolerable.pct ?? '?')} %`, { line: true })
  const ang = result?.angles
  if (ang) figure(t('angles within ±{deg}°', { deg: num(ang.limitDeg) }), ang.off ? tn(ang.off, '{n} off', '{n} off') : t('all'), { line: true, go: ang.off ? 'off' : '' })
  if (result?.review?.rms !== undefined) figure(set ? t('rms deviation, by best fit') : t('rms deviation'), `${len(result.review.rms)} ${unitWord()}`, { line: true })
  if (result?.route) figure(t('route'), routeWord(result.route))
  if (result?.stl) figure('STL', result.stl.manifold ? t('watertight') : t('open edges'), { line: true })
  if (result?.agent?.finish?.inferred?.length) figure(t('inferred regions'), String(result.agent.finish.inferred.length), { line: true, go: 'assumed' })
  const u = job.usage || result?.agent?.usage
  if (u) figure(job.spent?.runs > 1 ? t('model turns, last run') : t('model turns'), `${num(u.turns)}${job.llm?.provider === 'external' ? ` · ${t('on your plan')}` : u.costKnown && u.cost ? ` · ${usd(u.cost)}` : ''}`)
  // The part's whole spend, over every run and change.
  if (job.spent?.runs > 1) figure(t('model cost in all, {runs} runs and changes', { runs: job.spent.runs }), job.spent.costKnown ? usd(job.spent.cost) : t('at least ${cost}', { cost: num(job.spent.cost, 2) }))
  if (job.status === 'changed') figure(t('changed after the build'), tn(result?.edits?.length ?? 0, '{n} change', '{n} changes'))
  // The scanner's error taken out of the scan (server calibration.js); the calipers' own scale goes before it.
  if (result?.calibration && !result.calibration.calipers) figure(t('scanner calibration'), result.calibration.name)
  renderFigures(figures)
  renderOff(job, result)
  renderChecks()
  // Cut short when the app stopped: picked up from its checkpoint, or the change made again.
  const cut = job.interrupted
  $('#d-resume').hidden = !cut || job.status === 'running' || job.status === 'queued'
  if (cut && !$('#d-resume').hidden) {
    $('#d-resume').innerHTML = cut.keyRefused || cut.keyMissing
      ? `<span>${cut.keyMissing ? t('<b>No key is set</b> for the AI model. Set one in Settings → AI model: the run picks up where it stopped, its checkpoint kept.') : t('The AI provider <b>refused the key</b>. Set a new one in Settings → AI model: the run picks up where it stopped, its checkpoint kept.')}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.paused
      ? `<span>${t('This run is <b>paused</b>. Its checkpoint is kept: resume it to carry on from there.')}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Resume'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.cancelled
      ? `<span>${cancelledWords(cut)}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
      : cut.kind === 'edit'
        ? `<span>${
            cut.request?.instruction
              ? t('The app stopped before this change was made: <b>{instruction}</b>. The part is as it stood.', { instruction: esc(cut.request.instruction) })
              : cut.request?.addScan
                ? t('The app stopped before the scan <b>{file}</b> was added. The part is as it stood.', { file: esc(cut.request.addScan.file) })
                : t('The app stopped before this change was made. The part is as it stood.')
          }</span> <button type="button" id="d-resume-go" class="primary">${esc(cut.request?.addScan ? t('Add the scan again') : t('Make the change again'))}</button>`
        : `<span>${cutWords(cut, job.stage)}</span> <button type="button" id="d-resume-go" class="primary">${esc(t('Pick up where it stopped'))}</button> <button type="button" id="d-resume-again">${esc(t('Start again'))}</button>`
    const paid = cut.kind !== 'edit' ? paidWords(job, state) : cut.request?.instruction ? paidWords(job, state, { change: true }) : cut.request?.addScan ? rebuildPaid(job) : ''
    if (paid) $('#d-resume > span').append(` ${paid}`)
    const go = (p) => api(p, { method: 'POST' }).then(() => select(job.id)).catch(fail)
    $('#d-resume-go').onclick = () => go(`/api/jobs/${job.id}/resume`)
    if ($('#d-resume-again')) $('#d-resume-again').onclick = () => go(`/api/jobs/${job.id}/start`)
  }
  // A part so small it may be in inches, read as mm because the file did not say: offered, never done by itself.
  const hint = result?.unitsHint
  $('#d-units').hidden = !hint || offers('units') || job.status === 'running' || job.status === 'queued'
  if (hint) {
    $('#d-units').innerHTML = `<span>${tu('This part is <b>{size} mm</b>, read as millimetres because the file does not say. If the file is in inches it is {inches} mm.', { size: hint.sizeMm.map((v) => lenAsIs(v)).join(' × '), inches: hint.ifInches.map((v) => lenAsIs(v)).join(' × ') })} ${esc(paidWords(job, state))}</span> <button type="button" id="d-units-in">${esc(t('Build again in inches'))}</button>`
    $('#d-units-in').onclick = () => api(`/api/jobs/${job.id}/units`, { method: 'POST', body: JSON.stringify({ units: 'in' }) }).then(() => select(job.id)).catch(fail)
  }

  renderPieces(job, result)

  renderFiles(job, files)
  // A cleanup (CLEANUP.md K1) has its own workspace in place of the part's view; one looked at before a preset
  // cleans it (look.js) is shown in the view first.
  if (job.purpose === 'clean' && !looking(job)) {
    $('#d-viewer-wrap').hidden = true
    showClean(job)
  } else {
    showClean(null)
    showViewer(job, files, result)
  }
  showSections(job, result)
  showAssumptions(job, result)
  syncMarks()
  // A scan checked against the person's CAD part (server inspect.js): the part is theirs, not the app's to change.
  tabAvail.ask = FINISHED.includes(job.status) && !job.result?.inspect && job.purpose !== 'clean'
  showTree(job)
  // The model from every side first, then the model on the scan, then the deviation map.
  const picRank = (n) => (/_model\.png$/i.test(n) ? 0 : /_views\.png$/i.test(n) ? 1 : 2)
  // Not a cleaned mesh's texture (CLEANUP.md K63): no picture of the part, and up to 8192 a side, 256 MB to show.
  $('#d-images').innerHTML = files
    .filter((f) => /\.png$/i.test(f.name) && !/_clean_mesh_texture\.png$/i.test(f.name))
    .sort((a, b) => picRank(a.name) - picRank(b.name))
    .map((f) => `<a href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}" target="_blank"><img loading="lazy" src="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?t=${Date.now()}" alt="${esc(f.name)}"></a>`)
    .join('')
  const summaryHas = !$('#d-checks').hidden || !$('#d-assume').hidden || $('#d-images').children.length > 0
  $('#d-summary-empty').hidden = summaryHas
  tabAvail.summary = summaryHas || FINISHED.includes(job.status)

  const rep = files.find((f) => /_REPORT\.md$/.test(f.name))
  tabAvail.report = Boolean(rep)
  $('#d-report').innerHTML = ''
  // In the unit and the language set now; the file beside the part stays as it was written.
  const asWritten = () => fetch(`/api/jobs/${job.id}/out/${encodeURIComponent(rep.name)}`)
  if (rep) fetch(`/api/jobs/${job.id}/report`).then((r) => (r.ok ? r : asWritten())).then((r) => r.text()).then((md) => detail?.job?.id === job.id && ($('#d-report').innerHTML = mdToHtml(md)))
  syncTabs()
  // All that takes room from the 3D view is there now: fitted before it is first drawn, not a frame after.
  fitViewer()

  showLog(log)
}
