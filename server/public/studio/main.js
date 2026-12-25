// SPDX-License-Identifier: AGPL-3.0-only
// Studio's window (STUDIO.md W18, W26): starts the page, opens the session, and
// what the head's buttons and the keys do. While there is no session to work in
// — opening, refused, kept, over — a page over the window says so, with what to
// do about it.

import { loadLanguage, pickLanguage, t, tn, translatePage } from '../i18n.js'
import { initHelp, showGuide } from '../guidebox.js'
import { decorate } from '../icons.js'
import { watchLengths } from '../lengthfield.js'
import { lenAsIs, saySizes, setSizes, tu } from '../lengths.js'
import { styleOf } from '../navstyles.js'
import '../toolbarkeys.js'
import { ask, notify } from '../ui.js'
import { showWhereIs } from '../whereis.js'
import { everyDoc, find, findAll, openOver } from '../windows.js'
import { api, jobId } from './api.js'
import { initArrange, listsAtRight } from './arrange.js'
import { askOpened, initAsk } from './ask.js'
import { commandOf } from './commands.js'
import { initContext, lastTool, openFor } from './context.js'
import { deleteFeature, featureOf, initHistory } from './history.js'
import { initKeyPlace } from './keyplace.js'
import { initLooks } from './looks.js'
import { initReference } from './reference.js'
import { commandOfKey, setToolKeys, toolKeys, toolKeysFree } from './keys.js'
import { initObjects, removeElement } from './objects.js'
import { initPalette, openPalette } from './palette.js'
import { initPickBar, takeKey } from './pickbar.js'
import { initPins } from './pins.js'
import { initDock } from './dock.js'
import { initRibbon } from './ribbon.js'
import { buildNow, waits } from './waiting.js'
import { beat, canStep, discard, emit, keep, on, open, redo, reset, session, stepWord, undo } from './session.js'
import { step } from './shell-act.js'
import { $, dragEdge, make, popMenu } from './shell-ui.js'
import { sketching } from './sketch-edit.js'
import { initRegions } from './regionbar.js'
import { keepNow } from './regions.js'
import { letGo } from './regiontools.js'
import { initShapePanel } from './shapepanel.js'
import { initStatus } from './status.js'
import { closeTool, initToolbox, openNow, putBack } from './toolbox.js'
import { initTwo } from './twoviews.js'
import { initViewMenu } from './viewmenu.js'
import { endPick, initView, picked, picking, setLook, setPicked, viewer } from './view.js'

const desktop = Boolean(window.scan2cad?.desktop)
/** The window's word that it is still there. The server lets a session go after three minutes without. */
const BEAT_MS = 30 * 1000
const FINISHED = ['done', 'target_reached', 'not_done', 'changed']
/** A scan with no part yet, modelled here from the start (server byhand.js): "Update the part" makes its first. */
const byHand = () => session.state?.byHand ?? job?.status === 'byhand'

// ---- the page over the window

const COVERED = () => findAll('.st-head, .st-ribbon, .st-work, .st-foot, .sp-panels')
/** Say it over the window: text a sentence, or several; acts [{ label, run, primary? }]; wait: something is under way; see: the window behind shows through. */
function cover(title, text = '', acts = [], { wait = false, see = false } = {}) {
  $('#st-cover-title').textContent = title
  $('#st-cover-text').replaceChildren(...[text].flat().filter(Boolean).map((x) => (typeof x === 'string' ? make('p', { text: x }) : x)))
  $('#st-cover-bar').hidden = !wait
  const buttons = acts.map((a) => make('button', { class: a.primary ? 'primary' : null, text: a.label, click: a.run }))
  $('#st-cover-acts').replaceChildren(...buttons)
  $('#st-cover').classList.toggle('over', see)
  $('#st-cover').hidden = false
  for (const el of COVERED()) el.inert = true
  ;(buttons.find((b) => b.classList.contains('primary')) ?? buttons[0])?.focus()
}
function uncover() {
  $('#st-cover').hidden = true
  for (const el of COVERED()) el.inert = false
}

const mainAddress = `/${jobId ? `#job=${jobId}` : ''}`
/** The way out: the desktop app's window closes; a browser's tab goes back to the main window. */
const leave = () => (desktop ? window.close() : location.assign(mainAddress))
const wayOut = (more = {}) => ({ label: desktop ? t('Close Studio') : t('Back to the main window'), run: leave, ...more })

// ---- open

let job = null
async function start({ from = null } = {}) {
  if (!jobId) return cover(t('No part to open'), t('Studio opens a finished part: choose one in the main window, then Studio.'), [wayOut({ primary: true })])
  cover(t('Opening the part…'), '', [], { wait: true })
  try {
    job = (await api(`/api/jobs/${jobId}`)).job
    session.name = job.name
    $('#st-name').textContent = $('#st-name').title = job.name
    document.title = `${job.name} · Studio`
    const now = await api('studio')
    if (!now.open && !now.canOpen) return cover(t('This part cannot be opened now'), now.why, [{ label: t('Try again'), run: () => start({ from }), primary: true }, wayOut()])
    if (!now.open && !(await engineOn(from))) return
    if (!now.open && now.autosave && !from) {
      return cover(t('Changes from last time are still here'), byHand() ? t('What was modelled in Studio is kept. Go on from there, or begin again from the scan.') : t('Studio was closed with changes not kept. Go on from there, or begin again from the part as it is.'), [
        { label: t('Pick up where it stopped'), run: () => start({ from: 'autosave' }), primary: true },
        { label: byHand() ? t('Start from the scan') : t('Start from the part'), run: () => start({ from: 'part' }) },
      ])
    }
    cover(now.open ? t('Taking up the session…') : byHand() ? t('Opening the scan…') : t('Opening the part…'), now.open || byHand() ? '' : t('The engine loads it and measures it against the scan.'), [], { wait: true })
    const left = await open({ from: from === 'autosave' && !now.open ? from : null })
    if (session.ended) return
    uncover()
    syncHead()
    askOpened()
    if (left) notify(t('Studio was left while “{name}” was being edited. The sketch is as far as it had got, and the features after it are back.', { name: left }), { ms: 15000 })
  } catch (err) {
    refused(err, from)
  }
}

function refused(err, from) {
  const title = err.status === 404 ? t('There is no such part') : err.code === 'offline' ? t('No answer from the app') : t('The part was not opened')
  cover(title, err.status === 404 ? t('It may have been deleted. Choose another in the main window.') : err.message, [...(err.status === 404 ? [] : [{ label: t('Try again'), run: () => start({ from }), primary: true }]), wayOut()])
}

/** The engine running; or what to do to start it shown, and false. */
async function engineOn(from) {
  const s = await api('/api/state')
  if (s.engine.connected) return true
  if (s.settings.engine.consent) {
    await startEngine()
    return true
  }
  cover(t('The engine is not started yet'), [t('Banana Scan runs on this computer and does the modelling.'), t('When an AI model is set up, what it reads goes to that model’s provider: measurements, reports, pictures of the part, file and part names, and the description and hints you give. That’s unless the model runs on this computer.')], [
    {
      label: t('I understand — start the engine'),
      primary: true,
      run: async () => {
        try {
          await startEngine({ consent: true })
        } catch (err) {
          return refused(err, from)
        }
        start({ from })
      },
    },
    wayOut(),
  ])
  return false
}
async function startEngine(body = {}) {
  cover(t('Starting the engine…'), t('The first start takes a few seconds.'), [], { wait: true })
  await api('/api/engine/start', { body })
}

// ---- keep, discard, back

const names = (list) => list.map((f) => f.name).join(', ')
async function update() {
  const none = Boolean(session.shape && !session.shape.solid)
  // Nothing to make a part of: the service says what to do, there is nothing to ask.
  if (byHand() && none && !openNow() && !waits().length) return step(keep)
  const failed = session.state.features.filter((f) => f.status === 'failed')
  const rolled = session.state.features.filter((f) => f.rolledBack)
  const why = []
  if (session.shape && !session.shape.solid) why.push(t('The part has no solid body.'))
  if (failed.length) why.push(tn(failed.length, '{n} feature does not build, and will be missing from the part: {names}.', '{n} features do not build, and will be missing from the part: {names}.', { names: names(failed) }))
  if (rolled.length) why.push(tn(rolled.length, '{n} feature is rolled back, and will be missing from the part: {names}.', '{n} features are rolled back, and will be missing from the part: {names}.', { names: names(rolled) }))
  if (why.length && !(await ask(`${why.join(' ')} ${t('Update the part all the same?')}`, { ok: t('Update the part'), safe: true }))) return
  const tool = openNow()
  // One that ran and only shows what came of it leaves nothing out.
  if (tool && !tool.done && !(await ask(t('“{name}” is still open. Update the part without it?', { name: tool.title }), { ok: t('Update the part') }))) return
  await closeTool()
  endPick(null)
  await keepNow()
  // What the open tool only showed is gone with it: there may be nothing left to keep.
  if (!(await buildNow())) return
  if (session.state?.changed) await step(keep)
}

/** Kept: the server measures and exports the part; followed until it is done. */
async function follow(did) {
  const first = byHand()
  const wait = (text) => cover(first ? t('Finishing the part…') : t('Updating the part…'), text, [], { wait: true, see: true })
  const working = first ? t('It is checked, measured against the scan and exported.') : t('It is measured against the scan and exported, and kept as a new version.')
  wait(working)
  const was = job?.finished
  let missed = 0
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500))
    try {
      job = (await api(`/api/jobs/${jobId}`)).job
      missed = 0
    } catch (err) {
      if (++missed < 5) continue
      return cover(t('No answer from the app'), err.message, [wayOut({ primary: true })])
    }
    if (job.status === 'running') wait(working)
    else if (job.status === 'queued') wait(t('It waits for its turn, then it is measured and exported.'))
    else break
  }
  const again = { label: t('Go on editing'), run: () => start() }
  if (!FINISHED.includes(job.status) || job.error || job.finished === was) {
    return cover(first ? t('The part was not made') : t('The part was not updated'), [first ? t('What you modelled is kept: go on from it.') : '', saySizes((job.error ?? '').replace(/^The (part|change) was not made: /, '')), t('The main window’s Activity says what happened.')], [again, wayOut({ primary: true })])
  }
  const list = did.length ? [make('ul', {}, ...did.slice(0, 8).map((x) => make('li', { text: saySizes(x) }))), did.length > 8 ? t('and {n} more', { n: did.length - 8 }) : ''] : []
  const fit = job.result?.withinT
  cover(first ? t('The part is made') : t('Kept as a new version'), [Number.isFinite(fit) ? tu('{n} % of the scan lies within ±{T} mm of it.', { n: fit, T: lenAsIs(job.result.T) }) : '', ...list, first ? t('Its report and files are in the main window.') : t('The version before is kept too: the main window can go back to it.')], [again, wayOut({ primary: true })])
}

async function throwAway() {
  if (session.state?.changed && !(await ask(byHand() ? t('Discard everything modelled here? The scan goes on waiting to be modelled.') : t('Discard everything changed here? The part stays as it was before Studio.'), { ok: t('Discard'), danger: true, safe: true }))) return
  await step(discard)
}
async function goBack() {
  if (await ask(t('Go back to the part as it was opened? Every change made here is undone.'), { ok: t('Go back'), danger: true })) await step(reset)
}

/** The session over: by this window's own hand, or from elsewhere. */
function over({ why, how }) {
  // Its preview went with the session: a refusal here says nothing new.
  closeTool()?.catch(() => {})
  if (how === 'kept') return follow(session.state?.did ?? [])
  if (how === 'discarded') {
    if (desktop) window.close()
    return cover(t('Studio is closed'), byHand() ? t('Nothing was kept. The scan goes on waiting to be modelled.') : t('Nothing was kept of the changes: the part is as it was.'), [wayOut({ primary: true }), { label: t('Open it again'), run: () => start() }])
  }
  cover(t('This part is not open in Studio any more'), [why?.startsWith(t('This part is not open in Studio any more')) ? '' : why, t('It was closed elsewhere, or the engine stopped. Changes that were saved are offered when it is opened again.')], [{ label: t('Open it again'), run: () => start(), primary: true }, wayOut()], { see: true })
}

// ---- the head

function syncHead() {
  const s = session.state
  const held = session.busy || !s || Boolean(session.ended)
  $('#st-undo').disabled = held || !canStep('undo')
  $('#st-redo').disabled = held || !canStep('redo')
  $('#st-undo').title = `${t('Undo')}${stepWord('undo') ? `: ${stepWord('undo')}` : ''} (Ctrl+Z)`
  $('#st-redo').title = `${t('Redo')}${stepWord('redo') ? `: ${stepWord('redo')}` : ''} (Ctrl+Y)`
  $('#st-keep').disabled = held || !(s.changed || waits().length)
  // Opened from the changes saved last time, the part is "changed" with nothing to go back on.
  $('#st-reset').disabled = held || !s.changed || !s.canUndo
  $('#st-discard').disabled = !s || Boolean(session.ended) || ['open', 'keep'].includes(session.doing)
  $('#st-unkept').hidden = !s?.changed || Boolean(session.ended)
  document.title = `${s?.changed && !session.ended ? '• ' : ''}${session.name ? `${session.name} · ` : ''}Studio`
}

/** The person's keys for the tools (Settings, 3D view), told in the Keys box; main window's app/studiokeys.js sends a change. */
function takeKeys(given) {
  setToolKeys(given)
  $('#st-keys-tools').replaceChildren(...toolKeys().filter(([id]) => commandOf(id)).flatMap(([id, key]) => [make('dt', {}, make('kbd', { text: key })), make('dd', { text: t(commandOf(id).label) })]))
}

function initHead(style) {
  $('#st-undo').onclick = () => step(undo)
  $('#st-redo').onclick = () => step(redo)
  $('#st-keep').onclick = update
  $('#st-discard').onclick = throwAway
  $('#st-reset').onclick = goBack
  $('#st-keys-mouse').textContent = `${t('The mouse in the view')}: ${t(styleOf(style).help)}.`
  $('#st-more').onclick = () =>
    popMenu($('#st-more'), [
      { label: t('Guide'), icon: 'help', run: () => showGuide({ topic: 'studio' }) },
      { label: t('Keys'), icon: 'info', run: () => openOver($('#st-keys')) },
      { label: t('Where is it here?'), icon: 'search', run: () => showWhereIs({ go: openFor }) },
      ...(desktop ? [] : [{ label: t('Open the main window'), icon: 'window', run: () => window.open(mainAddress) }]),
    ])
  for (const what of ['state', 'busy', 'ended']) on(what, syncHead)
}

// ---- the desktop app's menu, in this window (desktop/main.cjs), and F1

/** The guide: at the sketch editor while a sketch is open, else at Studio. */
const guideHere = () => showGuide(sketching() ? { tool: 'sketch' } : { topic: 'studio' })
const DO = {
  // As Ctrl+K, which the sketch editor holds back.
  palette: () => sketching() || !$('#st-cover').hidden || openPalette(),
  guide: guideHere,
  keys: () => openOver($('#st-keys')),
  keep: () => $('#st-keep').inert || !$('#st-cover').hidden || $('#st-keep').click(),
}
window.scan2cadDo = (what) => (find('dialog[open]') ? null : void DO[what]?.())
// Before the sketch editor's keys, which keep every other one to themselves.
everyDoc((d) => d.defaultView.addEventListener('keydown', (e) => {
  if (e.key !== 'F1') return
  e.preventDefault()
  if (!find('dialog[open]')) guideHere()
}, true))

// ---- the keys

/** Whether the keyboard is writing somewhere, where letters and undo are the field's own. */
const writing = (el) => Boolean(el?.closest?.('textarea, select, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])'))

function removePicked() {
  const p = picked()
  if (session.busy || !p) return
  if (p.type === 'feature' || p.type === 'sketch') {
    const f = featureOf(p.id)
    if (f) deleteFeature(f)
  } else if (p.type === 'element') {
    const e = session.state.elements.find((x) => x.id === p.id)
    if (e) removeElement(e)
  }
}

/** The button last pressed with the mouse: it has the keyboard, though nobody went to it with the keys. */
let clicked = null
/** Whether Enter is a button's own: the keyboard was moved to it. */
const enterTaken = (el) => {
  const own = el?.closest?.('button, a, summary')
  return Boolean(own) && own !== clicked && !putBack(own)
}
/** A tool's own key, or Enter for the last tool again. True where the key was one of them. */
function toolKey(e, free) {
  const id = commandOfKey(e)
  const again = e.key === 'Enter' && !e.shiftKey && !openNow() && !enterTaken(e.target)
  if (!id && !again) return false
  if (!free) return Boolean(id)
  // The tool open already keeps what was typed in it; one whose box is only a remark by now opens afresh.
  const now = openNow()
  if (id) (now?.id === id && !now.bare) || openFor(id)
  else lastTool()?.run()
  return true
}

function key(e) {
  // The sketch editor keeps the keys of its own window; those of the panels' beside it are no other's either.
  if (sketching() && e.view !== window) return
  if (e.defaultPrevented || find('dialog[open]') || !$('#st-cover').hidden || !session.state) return
  if (e.key === 'Tab') clicked = null
  if (e.key === 'Escape') {
    if (picking()) endPick(null)
    else if (letGo()) void 0
    else if (openNow()) closeTool()
    else if (picked()) setPicked(null)
    else return
    return e.preventDefault()
  }
  const at = e.target
  if (writing(at)) return
  const ctrl = e.ctrlKey || e.metaKey
  const letter = e.key.toLowerCase()
  if (ctrl && !e.altKey && (letter === 'z' || letter === 'y')) {
    e.preventDefault()
    const back = letter === 'z' && !e.shiftKey
    if (!session.busy && canStep(back ? 'undo' : 'redo')) step(back ? undo : redo)
    return
  }
  if (takeKey(e)) return e.preventDefault()
  if (ctrl || e.altKey || e.repeat) return
  if (e.key === 'Enter' && picking() && !at.closest?.('button, a, summary')) endPick('done')
  else if (e.key === 'Delete') removePicked()
  else if (toolKey(e, toolKeysFree({ writing: false, picking: picking(), sketching: sketching(), busy: session.busy, ended: session.ended }))) return e.preventDefault()
  else if (letter === 'f' || e.key === 'F6') viewer()?.fit()
  else if (['1', '2', '3'].includes(e.key)) setLook(['faces', 'deviation', 'scan'][Number(e.key) - 1])
  else return
  e.preventDefault()
}

// ---- the start

function initEdges() {
  const work = $('#st-work')
  const side = $('#st-side')
  dragEdge($('#st-grip'), { key: 'side', across: true, usual: () => 290, against: listsAtRight, size: () => side.offsetWidth, range: () => [220, Math.max(220, Math.min(560, innerWidth - 620))], set: (px) => work.style.setProperty('--st-side', `${px}px`) })
  const share = dragEdge($('#st-split'), { key: 'top', across: false, usual: () => Math.round(side.clientHeight / 2), size: () => $('#st-pane-objects').offsetHeight, range: () => [90, Math.max(90, side.clientHeight - 120)], set: (px) => side.style.setProperty('--st-top', `${px}px`) })
  // Under another panel, or in the other window, the two have another height to share.
  new ResizeObserver(share).observe(side)
}

async function main() {
  let ui = {}
  try {
    ui = (await api('/api/state')).settings?.ui ?? {}
  } catch {
    /* this computer's language; start() says what is wrong */
  }
  await loadLanguage(pickLanguage(ui.language ?? 'auto', navigator.languages))
  translatePage()
  setSizes(ui.sizes)
  watchLengths()
  decorate()
  initHelp()
  initKeyPlace()
  takeKeys(ui.toolKeys)
  new BroadcastChannel('scan2cad-keys').onmessage = (e) => (takeKeys(e.data), emit('keys'))
  initHead(ui.mouseStyle)
  initStatus()
  initView($('#st-canvas'), { mouseStyle: ui.mouseStyle, flatView: ui.flatView })
  initTwo()
  initLooks()
  initReference()
  initObjects($('#st-objects'))
  initHistory($('#st-history'))
  initRegions($('#st-view'))
  initPickBar()
  initPins($('#st-view'))
  initDock()
  initShapePanel()
  initRibbon()
  initEdges()
  initArrange()
  on('ended', over)
  everyDoc((d) => {
    d.addEventListener('keydown', key)
    d.addEventListener('pointerdown', (e) => (clicked = e.target.closest?.('button, a, summary') ?? null), true)
  })
  // Another part in the same window: opened afresh. The session left behind is saved by the service.
  addEventListener('hashchange', () => location.reload())
  let ready = false
  on('opened', () => {
    if (ready) return
    ready = true
    initToolbox()
    initContext()
    initViewMenu()
    initPalette()
    initAsk()
  })
  // A beat that nothing answers is tried again at the next; the window says so when something is asked of it.
  const alive = () => beat().catch(() => {})
  setInterval(alive, BEAT_MS)
  // Back from a sleep, or from behind other windows, where timers run late: whether the session is still there.
  document.addEventListener('visibilitychange', () => document.hidden || alive())
  await start()
}
main()
