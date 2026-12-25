// SPDX-License-Identifier: AGPL-3.0-only
// The scanner add-ons' scans above the parts (CAPTURE.md Y11, the bridge):
// the scans each scanner program switched on in Settings › Add-ons has made,
// newest first, each with its project's picture, its point count and point
// distance, and "Clean it", "Model it", "Inspect it". A scan that lands while
// the app is open comes to the top marked new, and is said. The same list for
// every brand; the service only reads the programs' projects (server
// capture/bridge.js, capture/addons.js).
//
// "Scan with …" (Y12) starts the brand's program and the app waits beside it;
// when the scan waited for lands, the window comes forward with it, or the
// job the service took it straight into is opened.
//
// Where the program kept a project's frames, a cloud can be fused again here
// at a point distance of your own (Y19), down to 0.05 mm: each point then
// keeps how sure it is (Y20). The fusion's progress is shown above the list.
// Its frames can be checked first (Y71): those that land on nothing the
// others saw, or lie off them, are listed under the row as steps, each ticked;
// fused again, the steps ticked mend the scan, and a step unticked is undone.
// On top of them, frames can be left out or put back by hand (Y119,
// frameview.js): picked along the scanner's path or by their numbers. The
// choice is the service's, kept for the project, and said under the row.
//
// In Simple the same button takes the scan all the way (Y41): the next scan
// fused there, cloud or mesh, is cleaned, meshed and modelled by the choices
// already made under "What is it for?". The one question asked is the STEP,
// to check against a part: picked at the press, sent with the scan when it
// lands.
//
// The wait can be made one for every next scan (Y83, "Keep taking scans"): each
// is taken in as it lands, one after another, and the window stays where it is,
// since the person is scanning. In Engineer, scans ticked can be taken so too,
// each a part of its own.

import { $, api, esc, level, state } from './core.js'
import { nextDetails } from '../choices.js'
import { t, tn } from '../i18n.js'
import { inches, len, saySizes, tu, unitWord } from '../lengths.js'
import { fail, notify } from '../ui.js'
import { paidModels } from '../whichmodel.js'
import { select } from './detail.js'
import { fineFor, fineWrong, placeWords, placesOf } from './finer.js'
import { planNow } from './plans.js'
import { refresh } from './header.js'
import { renderLive } from './scannerlive.js'
import { keepFrame, renderFrames } from './markerframes.js'
import { askSeen, cadLine, keepSeen, seenBox, seenLine, setCad, showSeen } from './scanseen.js'
import { handNow, purposeNow } from './upload.js'

const FEW = 3
const MANY = 12
let scans = []
let addons = []
let all = false
/** The scans as last drawn, in their rows' order. */
let lastShown = []
/** Scans ticked as the pieces of one part (Y14): key → the scan, all of one add-on. */
const picked = new Map()
const keyOf = (s) => `${s.addon}/${s.project.id}/${s.rel}`
/** Each project's frames checked (Y71): `${addon}/${project}` → { result, off: the step ids unticked }. */
const checked = new Map()
/** Each project's marker layout check (Y66), by projectKey: what the bridge said. */
const laidOut = new Map()
const projectKey = (s) => `${s.addon}/${s.project.id}`
/** The STEP picked at a whole press to check against a part (Y41): { addon, file }, until its scan lands. */
let heldStep = null

const number = (n) => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n)

/** The list as the service has it now, drawn. */
export async function loadScans() {
  try {
    const r = await api('/api/scanners')
    scans = r.scans ?? []
    addons = r.addons ?? []
  } catch {
    scans = []
    addons = []
  }
  renderScans()
}

/** Its points (a cloud) or triangles (a mesh), and the point distance unless the name says it already, "(0.30mm)". */
function line(s) {
  const count = s.kind === 'mesh' ? (s.faces ? tn(s.faces, '{n} triangle', '{n} triangles', { n: number(s.faces) }) : '') : s.count ? tn(s.count, '{n} point', '{n} points', { n: number(s.count) }) : ''
  const named = /\(\s*\d+(?:\.\d+)?\s*mm\s*\)/i.test(s.name)
  return [count, s.spacing && !named ? `${inches() ? len(s.spacing) : number(s.spacing)} ${unitWord()}` : ''].filter(Boolean).join(' · ')
}

/** The paid AI model a scan modelled from here would use, by the details New scan has: beside "Scan with …" and "Model it". */
function sayPaid() {
  const model = paidModels({ purpose: 'cad', llm: handNow() ? { provider: 'hand' } : $('#next-agent').checked ? { provider: 'external' } : null }, state).join(' + ')
  $('#scanners-paid').hidden = !model
  $('#scanners-paid').textContent = model ? t('A scan modelled from here uses {model}, which costs money.', { model }) : ''
}

/** What is waited for: to clean, the next scan fused (cloud or mesh); to model, the next mesh, the step after fusing. */
function waitWords(a) {
  const software = a.software
  const any = !a.waiting.purpose || a.waiting.purpose === 'clean'
  if (a.waiting.plan && !a.waiting.keep) return t('Waiting for {software}: the next scan fused there is measured by the plan “{plan}”.', { software, plan: a.waiting.plan })
  if (a.waiting.keep) return [keepWords(a, any), a.waiting.keep.taken ? t('{n} taken so far.', { n: number(a.waiting.keep.taken) }) : ''].filter(Boolean).join(' ')
  if (a.waiting.addTo) return t('Waiting for {software}: the next scan fused there is added to {part}.', { software, part: a.waiting.part })
  if (a.waiting.whole && a.waiting.purpose === 'inspect') {
    const step = heldStep?.addon === a.id ? heldStep.file.name : null
    return step ? t('Waiting for {software}: the next scan fused there is checked against {file}.', { software, file: step }) : t('Waiting for {software}: the next scan fused there comes up here.', { software })
  }
  if (a.waiting.whole && !any) return t('Waiting for {software}: the next scan fused there is cleaned and modelled here.', { software })
  if (a.waiting.go) return any ? t('Waiting for {software}: the next scan fused there is taken straight in to clean.', { software }) : t('Waiting for {software}: the next mesh made there is taken straight in to model.', { software })
  return any ? t('Waiting for {software}: the next scan fused there comes up here.', { software }) : t('Waiting for {software}: the next mesh made there comes up here.', { software })
}

/** What becomes of every next scan (Y83). */
function keepWords(a, any) {
  const software = a.software
  if (a.waiting.plan) return t('Waiting for {software}: each scan fused there is measured by the plan “{plan}”, one after another.', { software, plan: a.waiting.plan })
  if (a.waiting.purpose === 'inspect') {
    const step = heldStep?.addon === a.id ? heldStep.file.name : null
    return step ? t('Waiting for {software}: each scan fused there is checked against {file}, one after another.', { software, file: step }) : t('Waiting for {software}: the scans fused there come up here.', { software })
  }
  if (any) return t('Waiting for {software}: each scan fused there is taken in to clean, one after another.', { software })
  return a.waiting.whole ? t('Waiting for {software}: each scan fused there is cleaned and modelled here, one after another.', { software }) : t('Waiting for {software}: each mesh made there is taken in to model, one after another.', { software })
}
/** The button that makes the wait one for every next scan; '' where it is one, or cannot be. */
const keepButton = (a) => (a.waiting.keep === false ? ` <button type="button" class="link small" data-keep-taking="${esc(a.id)}" title="${esc(t('Every scan made there from now on is taken in until you stop, each waiting its turn in the queue: scan one part after another'))}">${esc(t('Keep taking scans'))}</button>` : '')
/** The scans being taken in one after another, those not in the queue yet (Y83). */
function lineOf(a) {
  const waits = a.held?.length ?? 0
  if (!a.line && !waits) return ''
  const n = a.line?.next.length ?? 0
  const words = [a.line?.now ? t('Taking in {name}.', { name: a.line.now }) : '', n ? tn(n, '{n} scan behind it.', '{n} scans behind it.', { n: number(n) }) : '', waits ? tn(waits, '{n} scan waits for its measuring plan to take the next part.', '{n} scans wait for their measuring plan to take the next part.', { n: number(waits) }) : ''].filter(Boolean).join(' ')
  return `<p class="dim small" role="status">${esc(words)}</p>`
}

/**
 * The scanner's temperature now (Y88), read once a minute while it is connected, against the one it was calibrated
 * at where that is known: marked when it is further from it than the limit, as its accuracy may then be off.
 */
function deviceLine(a) {
  const d = a.device
  if (d?.denied && !d.connected) {
    return (
      `<p class="dim small scan-temp bad">${esc(t('The scanner is plugged in, but this computer lets only an administrator open it, so its temperature cannot be read. To allow it, run this once in a terminal, then unplug the scanner and plug it in again:'))}</p>` +
      (d.allow ? `<p class="small scan-temp"><code class="scan-allow">${esc(d.allow)}</code></p>` : '')
    )
  }
  if (!d?.connected || d.temperature == null) return ''
  const deg = (v) => number(Math.round(v * 10) / 10)
  const off = d.drift != null && Math.abs(d.drift) > d.limit
  const words =
    d.calibrated == null
      ? t('Scanner at {c} °C', { c: deg(d.temperature) })
      : off
        ? t('Scanner at {c} °C, {d} °C from the {cal} °C it was calibrated at: let it settle before measuring', { c: deg(d.temperature), d: deg(Math.abs(d.drift)), cal: deg(d.calibrated) })
        : t('Scanner at {c} °C, calibrated at {cal} °C', { c: deg(d.temperature), cal: deg(d.calibrated) })
  return `<p class="dim small scan-temp${off ? ' bad' : ''}" title="${esc(t('Read from the scanner once a minute, as {software} does', { software: a.software }))}">${esc(words)}</p>`
}

/** Projects of a kind this app does not know yet (Y17), said rather than guessed at. */
function strangeLine(a) {
  if (!a.strange) return ''
  const v = a.strange.versions.filter(Boolean).join(', ')
  const words = v
    ? tn(a.strange.n, 'This version of {software} ({v}) writes a project this app does not know yet: {n} project passed over.', 'This version of {software} ({v}) writes projects this app does not know yet: {n} projects passed over.', { software: a.software, v, n: number(a.strange.n) })
    : tn(a.strange.n, '{n} project of {software} could not be read, and is passed over.', '{n} projects of {software} could not be read, and are passed over.', { software: a.software, n: number(a.strange.n) })
  return `<p class="dim small">${esc(words)}</p>`
}

/** "Scan with …" for each add-on on whose program is here, or the waiting for its scan; the scanner's temperature. */
function renderGo(on) {
  $('#scanners-go').innerHTML = on
        .map(
      (a) =>
        (a.waiting
          ? `<p class="scan-wait" role="status"><span>${esc(waitWords(a))}</span>${keepButton(a)} <button type="button" class="link small" data-stop="${esc(a.id)}">${esc(t('Stop waiting'))}</button></p>`
          : a.program?.found
            ? `<button type="button" class="small" data-go="${esc(a.id)}">${esc(t('Scan with {software}', { software: a.software }))}</button>`
            : '') + lineOf(a) + deviceLine(a) + (a.watching ? cadLine(a) : ''),
    )
    .join('') + on.map(strangeLine).join('')
  // The scanner's camera, live (Y108), where the add-on reads it.
  renderLive(on)
}

// The temperature kept current: the add-ons asked again each minute while one has its scanner connected, and only
// that part drawn again, so nothing typed in the list is touched.
setInterval(async () => {
  if (document.hidden || !addons.some((a) => a.enabled && a.device)) return
  try {
    addons = (await api('/api/scanners')).addons ?? addons
  } catch {
    return
  }
  const on = addons.filter((a) => a.enabled && a.watching)
  if (!$('#scanners').hidden) renderGo(on)
}, 60000)

let framesDrawn = false
export function renderScans() {
  const box = $('#scanners')
  const on = addons.filter((a) => a.enabled && a.watching)
  box.hidden = !scans.length && !on.length
  if (box.hidden) return
  renderGo(on)
  sayPaid()
  const programs = [...new Set((scans.length ? scans : on).map((s) => s.software))]
  $('#scanners-h').textContent = programs.length === 1 ? t('From {software}', { software: programs[0] }) : t('From your scanners')
  // "Fuse again" as it was ticked and typed, kept through the list drawn again.
  const fusing = new Map()
  const before = scans.slice(0, all ? MANY : FEW)
  for (const box of $('#scanners-list').querySelectorAll('input[data-fuse]')) {
    const was = lastShown[Number(box.dataset.fuse)]
    if (was) fusing.set(keyOf(was), { on: box.checked, mm: $('#scanners-list').querySelector(`input[data-fuse-mm="${box.dataset.fuse}"]`)?.value })
  }
  const shown = before
  lastShown = shown
  $('#scanners-list').innerHTML = shown
    .map((s, i) => {
      const odd = s.project.known ? '' : ` title="${esc(t('Saved by {software} {version}, a version this app has not seen yet: read where it can be', { software: s.software, version: s.project.version || '?' }))}"`
      const where = programs.length > 1 ? `<span class="dim small scan-from">${esc(s.software)}</span>` : ''
      return `<li class="scan-item${s.fresh ? ' fresh' : ''}"${odd}>
        ${s.project.preview ? `<img class="scan-pic" src="/api/scanners/${encodeURIComponent(s.addon)}/preview/${encodeURIComponent(s.project.id)}" alt="" loading="lazy">` : '<span class="scan-pic"></span>'}
        <span class="scan-t">
          <span class="scan-n"><b>${esc(s.project.name)}</b>${s.fresh ? ` <span class="scan-new">${esc(t('New'))}</span>` : ''}${s.project.known ? '' : ' <span class="scan-odd">?</span>'}</span>
          <span class="scan-s" title="${esc(s.name)}">${esc(s.name)}</span>
          <span class="dim small scan-c">${esc(line(s))}</span>${where}
        </span>
        <span class="scan-acts">
          <button type="button" class="small" data-scan="clean" data-i="${i}">${esc(t('Clean it'))}</button>
          <button type="button" class="small" data-scan="model" data-i="${i}">${esc(t('Model it'))}</button>
          <button type="button" class="small ghost" data-scan="inspect" data-i="${i}">${esc(t('Inspect it'))}</button>
          ${s.raw ? `<button type="button" class="link small eng" data-scan="raw" data-i="${i}" title="${esc(t('The points {software} showed while scanning, before it fused them: mostly fewer than the fused scan has, with doubled layers and marker dots still in, for this app to take away', { software: s.software }))}">${esc(t('Clean the points as scanned'))}</button>` : ''}
          ${s.fusable && s.kind === 'cloud' ? `<label class="scan-fuse" title="${esc(t("Made again here from the frames {software} saved, at the point distance given: each point keeps how many frames saw it and how far they disagreed", { software: s.software }))}"><input type="checkbox" data-fuse="${i}"${fusing.get(keyOf(s))?.on ? ' checked' : ''}> ${esc(t('Fuse again at'))} <input type="number" data-mm data-fuse-mm="${i}" min="0.05" max="10" step="0.01" value="${esc(String(fusing.get(keyOf(s))?.mm || (s.spacing ?? 0.1)))}" aria-label="${esc(t('Point distance, mm'))}"> ${unitWord()}</label>` : ''}
          ${s.fusable && s.kind === 'cloud' ? `<button type="button" class="link small" data-check="${i}" title="${esc(t('Each frame {software} saved checked against what the others saw, before the scan is fused again: frames placed wrongly or of nothing are proposed to be placed again or left out', { software: s.software }))}">${esc(t('Check its frames'))}</button>` : ''}
          ${s.fusable && s.kind === 'cloud' ? `<button type="button" class="link small" data-hand="${i}" title="${esc(t('The frames along the scanner’s path, picked in 3D or by their numbers, left out of the next fusion or put back, on top of what the check proposes'))}">${esc(t('Leave out frames by hand'))}</button>` : ''}
          ${s.fusable && s.kind === 'cloud' ? `<button type="button" class="link small eng" data-hand="${i}" data-finer="1" title="${esc(t('A place clicked on the scan, fused again finer than the rest: small features there keep their shape, and the scan stays light'))}">${esc(t('Finer in a place'))}</button>` : ''}
          ${s.fusable && s.kind === 'cloud' ? `<button type="button" class="link small" data-layout="${i}" title="${esc(t('The markers {software} saw checked with what its frames saw of them: groups laid out alike, dots in a row, dots too close, stretches with too few, and each marker by how well it was read', { software: s.software }))}">${esc(t('Check its markers'))}</button>` : ''}
          ${s.project.markers ? `<button type="button" class="link small eng" data-keep="${i}" title="${esc(t('A mat’s or a fixture’s markers kept by name: scans made on it later are placed on it by themselves'))}">${esc(t('Keep its markers…'))}</button>` : ''}
          <button type="button" class="link small" data-seen="${i}" title="${esc(t('The scan read for what it still lacks: a side not seen, a face that reads noisy, holes not seen to their ends'))}">${esc(t('What is still missing?'))}</button>
          <label class="scan-pick" title="${esc(t('Tick two or more scans of one part, scanned in pieces, to clean or model them as one'))}"><input type="checkbox" data-pick="${i}"${picked.has(keyOf(s)) ? ' checked' : ''}> ${esc(t('A piece'))}</label>
        </span>
        ${seenBox(s, i)}
        ${s.fusable && s.kind === 'cloud' ? mendBox(s, i) : ''}
        ${s.fusable && s.kind === 'cloud' ? layoutBox(s, i) : ''}
      </li>`
    })
    .join('')
  renderPieces()
  if (!framesDrawn) {
    framesDrawn = true
    renderFrames()
  }
  const more = $('#scanners-more')
  more.hidden = scans.length <= FEW
  more.textContent = all ? t('Show fewer') : t('Show all ({n})', { n: Math.min(scans.length, MANY) })
}

/** The frames left out and put back by hand (Y119), in words; '' for none. */
function handLine(s) {
  const h = s.byHand
  if (!h?.out && !h?.kept) return ''
  const parts = []
  if (h.out) parts.push(tn(h.out, '{n} frame left out by hand.', '{n} frames left out by hand.', { n: number(h.out) }))
  if (h.kept) parts.push(tn(h.kept, '{n} frame the check leaves out put back by hand.', '{n} frames the check leaves out put back by hand.', { n: number(h.kept) }))
  return `<p class="small">${esc(parts.join(' '))} ${esc(t('The next fusion takes this.'))}</p>`
}

/** A project's check under its row (Y71): what it found, and each step proposed, ticked unless unticked; the frames picked by hand (Y119). */
function mendBox(s, i) {
  const c = checked.get(projectKey(s))
  const fine = placesOf(projectKey(s), s.spacing)
  const finer = fine.places.length ? `<ul class="scan-steps">${fine.places.map((p, k) => `<li><label><input type="checkbox" data-place="${k}" data-i="${i}"${p.off ? '' : ' checked'}> ${esc(placeWords(fine, p))}</label></li>`).join('')}</ul>` : ''
  if (!c) return s.byHand || finer ? `<div class="scan-mend">${handLine(s)}${finer}</div>` : ''
  const r = c.result
  const head = r.steps.length
    ? tu('{n} frames checked; the good ones agree to {mm} mm. Fused again, the steps ticked mend the scan:', { n: number(r.frames), mm: inches() ? len(r.spreadMm) : number(r.spreadMm) })
    : tu('{n} frames checked; they agree to {mm} mm, and every one lies on the others: nothing to mend.', { n: number(r.frames), mm: inches() ? len(r.spreadMm) : number(r.spreadMm) })
  // Placed by their markers too (Y22): how far the program's places are from those.
  const byMarkers = r.markers ? `<p class="small">${esc(tu('Placed by their markers too: {n} of {of} frames, a median of {mm} mm from where the scanner’s program put them.', { n: number(r.markers.placed), of: number(r.markers.of), mm: inches() ? len(r.markers.apartMm) : number(r.markers.apartMm) }))}</p>` : ''
  const steps = r.steps
    .map((x) => `<li><label><input type="checkbox" data-step="${esc(x.id)}" data-i="${i}"${c.off.has(x.id) ? '' : ' checked'}> ${esc(saySizes(x.say ? t(x.say.key, x.say.vars) : x.why))}</label></li>`)
    .join('')
  return `<div class="scan-mend"><p class="small">${esc(head)}</p>${byMarkers}${steps ? `<ul class="scan-steps">${steps}</ul>` : ''}${handLine(s)}${finer}</div>`
}

/** A project's marker layout check under its row (Y66): how its markers were read, and what to change, each where it is. */
function layoutBox(s, i) {
  const r = laidOut.get(projectKey(s))
  if (!r) return ''
  const m = r.markers
  const head = t('{n} markers checked over {frames} frames: {good} read well, {fair} fairly, {poor} poorly, {unseen} too seldom in view to say.', { n: number(m.count), frames: number(r.frames), good: number(m.good), fair: number(m.fair), poor: number(m.poor), unseen: number(m.unseen) })
  const items = r.findings.map((f) => `<li>${esc(saySizes(t(f.say.key, f.say.vars)))}</li>`).join('')
  const show = r.dots?.length ? ` <button type="button" class="link small" data-layout-show="${i}">${esc(t('Show on the part'))}</button>` : ''
  return `<div class="scan-mend"><p class="small">${esc(head)}${show}</p>${items ? `<ul class="scan-steps">${items}</ul>` : `<p class="small">${esc(t('Nothing in the layout to change.'))}</p>`}</div>`
}

/** The scans ticked, kept to those still listed; the bar shown from two. */
function renderPieces() {
  const listed = new Set(scans.map(keyOf))
  for (const k of [...picked.keys()]) if (!listed.has(k)) picked.delete(k)
  const bar = $('#scanners-pieces')
  bar.hidden = picked.size < 2
  if (!bar.hidden) $('#scanners-pieces-n').textContent = level() === 'engineer' ? t('{n} scans ticked:', { n: picked.size }) : t('{n} scans as the pieces of one part', { n: picked.size })
}

/** The details the next scan dropped would have, for a scan taken from a scanner's program. */
function details(purpose) {
  return {
    ...nextDetails(),
    purpose,
    description: $('#next-desc').value.trim(),
    tolerance: $('#next-tol').value || null,
    agent: $('#next-agent').checked ? 'external' : null,
    route: handNow() ? 'hand' : null,
    ...(purpose === 'clean' && $('#next-clean').value ? { cleanPreset: $('#next-clean').value } : {}),
    // By the measuring plan chosen in New scan (Y49), which has the CAD part and says what is asked.
    ...(purpose === 'inspect' && planNow() ? { plan: planNow() } : {}),
  }
}

/** The row's "Fuse again at" (Y19): { spacing, mend: the steps ticked where its frames were checked } when ticked, else null. */
function fuseOf(i) {
  const box = $('#scanners-list').querySelector(`input[data-fuse="${i}"]`)
  if (!box?.checked) return null
  const s = scans.slice(0, all ? MANY : FEW)[Number(i)]
  const c = s && checked.get(projectKey(s))
  const mend = c ? c.result.steps.filter((x) => !c.off.has(x.id)).map((x) => x.id) : null
  const fine = s && fineFor(projectKey(s))
  return { spacing: Number($('#scanners-list').querySelector(`input[data-fuse-mm="${i}"]`)?.value), ...(mend?.length ? { mend } : {}), ...(fine ? { fine } : {}) }
}

/** The project's frames checked at the service and kept here: { result, off }. Asked again of a project unchanged, the same. */
async function checkOf(s) {
  const result = await api(`/api/scanners/${encodeURIComponent(s.addon)}/check`, { method: 'POST', body: JSON.stringify({ project: s.project.id }) })
  const had = checked.get(projectKey(s))
  const c = { result, off: had ? new Set([...had.off].filter((id) => result.steps.some((x) => x.id === id))) : new Set() }
  checked.set(projectKey(s), c)
  return c
}

/** "Fuse again" ticked on row i: mending is for fusing. */
function fuseOn(i) {
  const fuse = $('#scanners-list').querySelector(`input[data-fuse="${i}"]`)
  if (fuse) fuse.checked = true
}

/** "Check its frames" (Y71): the project's frames checked, the steps shown under the row, and "Fuse again" ticked. */
async function checkFrames(b) {
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.check)]
  if (!s) return
  b.disabled = true
  try {
    const { result } = await checkOf(s)
    // "Fuse again" ticked where there is something to mend.
    if (result.steps.length) fuseOn(b.dataset.check)
    renderScans()
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

/**
 * "Leave out frames by hand" (Y119): the project's frames checked where they were not (the check gives the scanner's
 * path), then shown along it to be left out or put back. Each change is said under the row, and "Fuse again" ticked.
 */
async function pickByHand(b) {
  const i = b.dataset.hand
  const s = scans.slice(0, all ? MANY : FEW)[Number(i)]
  if (!s) return
  b.disabled = true
  try {
    const c = checked.get(projectKey(s)) ?? (await checkOf(s))
    renderScans()
    const { showFrames } = await import('./frameview.js')
    await showFrames(s, c.result, {
      off: c.off,
      onChange: (hand) => {
        c.result.hand = hand
        for (const x of scans) if (projectKey(x) === projectKey(s)) x.byHand = hand.left || hand.back ? { out: hand.left, kept: hand.back } : undefined
        if (hand.left) fuseOn(i)
        renderScans()
      },
      onFine: () => {
        if (fineFor(projectKey(s))) fuseOn(i)
        renderScans()
      },
      marking: b.dataset.finer === '1',
    })
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

/** "Check its markers" (Y66): the project's marker layout checked, and what was found shown under the row. */
async function checkLayout(b) {
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.layout)]
  if (!s) return
  b.disabled = true
  try {
    laidOut.set(projectKey(s), await api(`/api/scanners/${encodeURIComponent(s.addon)}/layout`, { method: 'POST', body: JSON.stringify({ project: s.project.id }) }))
    renderScans()
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

/** "What is still missing?" (Y42): the scan read for it, and the answer shown under the row. */
async function readSeen(b) {
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.seen)]
  if (!s) return
  b.disabled = true
  b.textContent = t('Reading the scan…')
  try {
    await askSeen(s)
  } catch (err) {
    fail(err)
  }
  renderScans()
}

/** A scan that landed, read for what it still lacks (the service's { type: 'scan-seen' }): under its row, and said. */
export function onScanSeen({ scan, seen }) {
  keepSeen(scan.addon, seen)
  renderScans()
  const line = seenLine(seen)
  if (line) notify(`${scan.project.name}: ${line}`)
}

/** The CAD part the add-on's next scans are laid on (Y78), given or taken away. */
async function giveCad(addon, file) {
  try {
    await setCad(addon, file)
  } catch (err) {
    fail(err)
  }
  await loadScans()
}

/** "Show on the part" (Y66): the project's layout check drawn on its scan in 3D (markerview.js). */
async function showOnPart(b) {
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.layoutShow)]
  const r = s && laidOut.get(projectKey(s))
  if (!r) return
  try {
    const { showLayout } = await import('./markerview.js')
    await showLayout(s, r)
  } catch (err) {
    fail(err)
  }
}

/** A scan taken: s.fuse, where given, has it fused again from its project's frames first. */
async function take(s, purpose, { start = true, quiet = false } = {}) {
  const job = await api(`/api/scanners/${encodeURIComponent(s.addon)}/take`, { method: 'POST', body: JSON.stringify({ ...details(purpose), ...(quiet ? { serial: '' } : {}), project: s.project.id, rel: s.rel, start, ...(s.fuse ? { fuse: s.fuse } : {}) }) })
  await refresh()
  if (!quiet) select(job.id)
  return job
}

/** Inspect: the STEP of the part picked, the scan taken without starting, the STEP sent, then started. */
let inspecting = null
/** The add-on whose whole press waits for its STEP to be picked (Y41). */
let stepFor = null
/** The add-on a CAD part is being picked for, its scans to be laid on it (Y78). */
let cadFor = null
$('#scanners-step').onchange = async () => {
  const file = $('#scanners-step').files?.[0]
  $('#scanners-step').value = ''
  const s = inspecting
  const addon = stepFor
  const cad = cadFor
  inspecting = null
  stepFor = null
  cadFor = null
  if (!file || (!s && !addon && !cad)) return
  if (!/\.(step|stp)$/i.test(file.name)) return notify(t('That is not a STEP file.'), { bad: true })
  if (cad) return giveCad(cad, file)
  if (addon) {
    heldStep = { addon, file }
    // The faces the scan does not see are told as it lands (Y78).
    giveCad(addon, file)
    const go = $('#scanners-go').querySelector(`button[data-go="${CSS.escape(addon)}"]`)
    return go && goScan(go, 'inspect', true)
  }
  await inspectWith(s, file)
}

/** A scan checked against the STEP picked: taken without starting, the STEP sent, then started. */
async function inspectWith(s, file, { quiet = false } = {}) {
  let job = null
  try {
    job = await take(s, 'inspect', { start: false, quiet })
    const r = await fetch(`/api/jobs/${job.id}/files/${encodeURIComponent(file.name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || r.statusText)
    await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
    await refresh()
  } catch (err) {
    if (job) await api(`/api/jobs/${job.id}?forever`, { method: 'DELETE' }).catch(() => {})
    await refresh()
    fail(err)
  }
}

$('#scanners-list').onchange = (e) => {
  const place = e.target.closest('input[data-place]')
  if (place) {
    const s = scans.slice(0, all ? MANY : FEW)[Number(place.dataset.i)]
    const p = s && placesOf(projectKey(s), s.spacing).places[Number(place.dataset.place)]
    if (p) p.off = !place.checked
    return
  }
  const step = e.target.closest('input[data-step]')
  if (step) {
    const s = scans.slice(0, all ? MANY : FEW)[Number(step.dataset.i)]
    const c = s && checked.get(projectKey(s))
    if (c && step.checked) c.off.delete(step.dataset.step)
    else if (c) c.off.add(step.dataset.step)
    return
  }
  const box = e.target.closest('input[data-pick]')
  const s = box && scans.slice(0, all ? MANY : FEW)[Number(box.dataset.pick)]
  if (!s) return
  // The pieces of one part come from one program.
  if (box.checked && [...picked.values()].some((x) => x.addon !== s.addon)) {
    box.checked = false
    return notify(t('The pieces of one part come from one program: untick the others first.'), { bad: true })
  }
  if (box.checked) picked.set(keyOf(s), s)
  else picked.delete(keyOf(s))
  renderPieces()
}

$('#scanners-pieces').onclick = async (e) => {
  const b = e.target.closest('button[data-pieces]')
  if (!b) return
  if (b.dataset.pieces === 'none') {
    picked.clear()
    return renderScans()
  }
  const list = [...picked.values()]
  if (list.length < 2) return
  const each = b.dataset.pieces === 'each'
  if (!each && list.length > 8) return notify(t('Eight pieces at most.'), { bad: true })
  if (!state.settings?.engine?.consent) return notify(t('Start the engine first, then take the scan from {software}.', { software: list[0].software }), { bad: true })
  const cad = purposeNow() === 'clean' ? $('#next-purpose').value : purposeNow()
  const purpose = each && planNow() ? 'inspect' : b.dataset.pieces === 'clean' || (each && purposeNow() === 'clean') ? 'clean' : cad === 'inspect' ? 'cad' : cad
  b.disabled = true
  try {
    if (each) {
      const r = await api(`/api/scanners/${encodeURIComponent(list[0].addon)}/take`, { method: 'POST', body: JSON.stringify({ ...details(purpose), each: list.map((s) => ({ project: s.project.id, rel: s.rel })) }) })
      picked.clear()
      notify(tn(r.inLine, '{n} scan taken in.', '{n} scans taken in one after another.', { n: number(r.inLine) }))
      return await loadScans()
    }
    const job = await api(`/api/scanners/${encodeURIComponent(list[0].addon)}/take`, { method: 'POST', body: JSON.stringify({ ...details(purpose), pieces: list.map((s) => ({ project: s.project.id, rel: s.rel })), start: true }) })
    picked.clear()
    renderScans()
    await refresh()
    select(job.id)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

$('#scanners-list').onclick = async (e) => {
  const check = e.target.closest('button[data-check]')
  if (check) return checkFrames(check)
  const byHand = e.target.closest('button[data-hand]')
  if (byHand) return pickByHand(byHand)
  const lacks = e.target.closest('button[data-seen]')
  if (lacks) return readSeen(lacks)
  const keep = e.target.closest('button[data-keep]')
  if (keep) return keepFrame(scans.slice(0, all ? MANY : FEW)[Number(keep.dataset.keep)]).catch(fail)
  const drawn = e.target.closest('button[data-seen-show]')
  if (drawn) return showSeen(scans.slice(0, all ? MANY : FEW)[Number(drawn.dataset.seenShow)]).catch(fail)
  const shown = e.target.closest('button[data-layout-show]')
  if (shown) return showOnPart(shown)
  const laid = e.target.closest('button[data-layout]')
  if (laid) return checkLayout(laid)
  const b = e.target.closest('button[data-scan]')
  if (!b) return
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.i)]
  if (!s) return
  if (!state.settings?.engine?.consent) return notify(t('Start the engine first, then take the scan from {software}.', { software: s.software }), { bad: true })
  const raw = b.dataset.scan === 'raw'
  const fuse = raw ? null : fuseOf(b.dataset.i)
  if (fuse && !(fuse.spacing >= 0.05 && fuse.spacing <= 10)) return notify(tu('A point distance from 0.05 to 10 mm, to fuse the scan again.'), { bad: true })
  const wrong = fuse && fineWrong(fuse.fine, fuse.spacing)
  if (wrong) return notify(wrong, { bad: true })
  // By a measuring plan its CAD part is there already.
  if (b.dataset.scan === 'inspect' && !planNow()) {
    inspecting = { ...s, fuse }
    stepFor = cadFor = null
    return $('#scanners-step').click()
  }
  // Modelling: the CAD purpose chosen under "What is it for?" (checking against a part is "Inspect it").
  const cad = purposeNow() === 'clean' ? $('#next-purpose').value : purposeNow()
  b.disabled = true
  try {
    await take({ ...s, fuse, ...(raw ? { rel: s.raw } : {}) }, raw || b.dataset.scan === 'clean' ? 'clean' : b.dataset.scan === 'inspect' ? 'inspect' : cad === 'inspect' ? 'cad' : cad)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

// The first scan, led (Y98): drawn in 3D, so read only when it is asked for.
$('#fs-open').onclick = () => import('./firstscan.js').then((m) => m.openFirstScan(scans)).catch(fail)

$('#scanners-more').onclick = () => {
  all = !all
  renderScans()
}

/** What the scan waited for is for: to clean, or the CAD purpose chosen under "What is it for?"; by a measuring plan, to check. */
const purposeForScan = () => (planNow() ? 'inspect' : purposeNow() === 'clean' ? 'clean' : $('#next-purpose').value)

$('#scanners-go').onclick = async (e) => {
  const go = e.target.closest('button[data-go]')
  const stop = e.target.closest('button[data-stop]')
  const cad = e.target.closest('button[data-cad]')
  if (cad) {
    cadFor = cad.dataset.cad
    inspecting = stepFor = null
    return $('#scanners-step').click()
  }
  const off = e.target.closest('button[data-cad-off]')
  if (off) return giveCad(off.dataset.cadOff, null)
  const keep = e.target.closest('button[data-keep-taking]')
  if (keep) {
    await api(`/api/scanners/${encodeURIComponent(keep.dataset.keepTaking)}/scan/keep`, { method: 'POST' }).catch(fail)
    return loadScans()
  }
  if (stop) {
    if (heldStep?.addon === stop.dataset.stop) heldStep = null
    await api(`/api/scanners/${encodeURIComponent(stop.dataset.stop)}/scan/stop`, { method: 'POST' }).catch(fail)
    return loadScans()
  }
  if (!go) return
  const a = addons.find((x) => x.id === go.dataset.go)
  if (!state.settings?.engine?.consent) return notify(t('Start the engine first, then take the scan from {software}.', { software: a?.software ?? '' }), { bad: true })
  const purpose = purposeForScan()
  // In Simple, all the way to a part; checking against one, its STEP first: the one question.
  const whole = level() === 'simple'
  if (whole && purpose === 'inspect') {
    stepFor = go.dataset.go
    inspecting = cadFor = null
    return $('#scanners-step').click()
  }
  await goScan(go, purpose, whole)
}

/** The add-on whose program can scan the part on screen again now (Y91), or null: on, watched and its program here. */
export const scansAgain = () => addons.find((a) => a.enabled && a.watching && a.program?.found && !a.waiting) ?? null
/** Its next scan waited for, to be added to a part. */
export async function scanAgainWith(addon, job) {
  const r = await api(`/api/scanners/${encodeURIComponent(addon.id)}/scan`, { method: 'POST', body: JSON.stringify({ addTo: job }) })
  notify(r.opened ? t('Scan the places in {software}, with some of the part round them: the next scan fused there is added to this part.', { software: addon.software }) : t('{software} is already open: scan the places there, with some of the part round them. The next scan fused there is added to this part.', { software: addon.software }))
  await loadScans()
}

/** The press itself: the program started and its scan waited for. */
async function goScan(go, purpose, whole) {
  const a = addons.find((x) => x.id === go.dataset.go)
  go.disabled = true
  try {
    const r = await api(`/api/scanners/${encodeURIComponent(go.dataset.go)}/scan`, { method: 'POST', body: JSON.stringify({ details: details(purpose), whole }) })
    if (!r.opened) notify(t('{software} is already open: scan there, and the scan comes here.', { software: a?.software ?? '' }))
  } catch (err) {
    if (purpose === 'inspect') heldStep = null
    fail(err)
  } finally {
    go.disabled = false
    loadScans()
  }
}

/**
 * A scan a scanner's program has just made (the service's { type: 'scan-landed' }): said, and the list read again.
 * The one waited for after "Scan with …": the window brought forward, and the job it was taken into opened. One of
 * several taken one after another (quiet, Y83): only said, as the person is at the next one.
 */
export async function onScanLanded({ scan, wanted, whole, job, error, quiet, putOff }) {
  const name = `${scan.project.name} · ${scan.name}`
  if (putOff) {
    notify(t('{name} from {software} waits for the measuring plan “{plan}” to take the next part.', { name, software: scan.software, plan: putOff }))
    return loadScans()
  }
  if (wanted && !quiet) window.scan2cad?.comeForward?.()
  // Taken whole to check against a part: with the STEP picked at the press (Y41).
  const step = wanted && whole && !job && heldStep?.addon === scan.addon ? heldStep.file : null
  if (wanted && whole && !quiet) heldStep = null
  if (step) {
    notify(t('Taken from {software}: {name}', { software: scan.software, name }))
    await inspectWith(scan, step, { quiet })
  } else if (job) {
    notify(t('Taken from {software}: {name}', { software: scan.software, name }))
    await refresh()
    if (!quiet) select(job.id)
  } else if (error) fail(new Error(t('The scan from {software} could not be taken: {error}', { software: scan.software, error })))
  else notify(t('A new scan from {software}: {name}', { software: scan.software, name }))
  loadScans()
}

/** A fusion's or a check's progress (the service's { type: 'scan-fusing' }), shown above the list until it ends. */
export function onFusing({ project, done, total, end, checking }) {
  const p = $('#scanners-fusing')
  p.hidden = Boolean(end)
  if (end) return
  if (checking) p.textContent = total ? t('Checking {name}’s frames: {done} of {total}', { name: project, done: number(done), total: number(total) }) : t('Checking {name}’s frames: copying them first', { name: project })
  else p.textContent = total ? t('Fusing {name} again from its frames: {done} of {total}', { name: project, done: number(done), total: number(total) }) : t('Fusing {name} again from its frames: copying them first', { name: project })
}

// Read at the start, and again now and then for scans taken away or an add-on switched in Settings.
loadScans()
setInterval(loadScans, 30000)
