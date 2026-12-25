// SPDX-License-Identifier: AGPL-3.0-only
// "On a CAD part or scan" in Studio (PARITY.md X9): the box that takes a STEP,
// or another scan, as a reference (reference.js) and lays the scan on it: by
// best fit, by three or more pairs of places, one after the other on the scan
// and then the same on the reference, or by three of its faces as datums. The
// engine holds the reference and moves the scan (server studiolay.js). Or the
// reference moves to the scan, where a part is modelled on that already. All
// the box did is one step of undo; Cancel takes all of it back. And the scan or
// the part compared with it, by the engine and in its colours: no step at all.

import { num } from '../format.js'
import { t } from '../i18n.js'
import { len, tu, unitWord } from '../lengths.js'
import { oddPair, unitSlip } from './alignmaths.js'
import { drawAnswer } from './answer.js'
import { change, hold, light, placeOf, referenceAt, referenceNow, rimOf, sendReference, takeAway } from './reference.js'
import { call, on, session, stop } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, pick, viewer } from './view.js'

const quietly = (tool, args = {}) => call(tool, args, { quiet: true })
const TIMES = { in: 25, cm: 10, m: 1000 }
const COLOURS = ['#c2185b', '#1565c0', '#2e7d32', '#ef6c00', '#6a1b9a', '#00838f']
/** Pairs a fit takes at the least, and in one go here. */
const LEAST = 3
const MOST = 12
/** How far right of the view's middle what is clicked on stands, px: this box lies over the left. */
const BESIDE = 120

/** A mesh's file says no unit. */
const UNITS = { mm: () => t('millimetres'), cm: () => t('centimetres'), m: () => t('metres'), in: () => t('inches') }

/** The box's form (toolbox.js OWN). */
export function referenceForm(el, host) {
  /** from: the steps there were before the box; first: the engine's mark then, base: its mark before the scan was laid; laid: how it lies (studiolay.js), or null; pairs; faces: their numbers; turn: goes up with each way begun, so that the picks of the one before it end; own: the steps are this box's own just now; seq: the part's, as this box last saw it. */
  const now = { own: false, seq: session.state?.seq, from: session.state?.steps ?? 0, first: null, base: null, laid: null, compared: null, how: null, pairs: [], faces: [], turn: 0, gone: false, busy: null, moves: session.state?.features?.length ? 'reference' : 'scan' }
  const file = make('input', { type: 'file', accept: '.step,.stp,.stl,.ply,.obj,.3mf', hidden: true, 'aria-label': t('The reference’s file') })
  const choose = make('button', { class: 'small', click: () => file.click() })
  const away = make('button', { class: 'small', text: t('Take it away'), click: () => step(t('Taking it away…'), () => takeAway()) })
  const name = make('p', { class: 'cut-said rf-name' })
  const units = make('select', { id: 'rf-units' }, ...Object.entries(UNITS).map(([value, word]) => make('option', { value, text: word() })))
  units.onchange = () => {
    // Read now: the box shows the one it has until the other is in.
    const unit = units.value
    step(t('Reading it again…'), () => change({ units: unit }))
  }
  const unitRow = make('div', { class: 'cut-line' }, make('label', { for: 'rf-units', text: t('Its unit') }), units)
  const slip = make('p', { class: 'cut-said rf-slip' })
  const HOW = { best: [t('Best fit'), t('The whole scan laid on the reference as close as it goes'), () => begin('best') && lay('best')], points: [t('Pairs of points'), t('Three or more places clicked on the scan, then the same ones on the reference'), () => byPoints()], datums: [t('Three faces'), t('Three faces of the reference as datums, A, B and C: the scan is set by what lies on them'), () => byFaces()] }
  const hows = Object.entries(HOW).map(([how, [text, title, click]]) => make('button', { class: 'small', 'data-how': how, text, title, click }))
  const enough = make('button', { class: 'small', hidden: true, click: () => endPick(null) })
  const close = make('input', { type: 'checkbox', id: 'rf-close', checked: true })
  close.onchange = () => now.pairs.length && lay('points')
  const closeRow = make('label', { class: 'cut-tick', for: 'rf-close', hidden: true }, close, make('span', { text: t('Then the whole scan, closely') }))
  const moves = make('select', { id: 'rf-moves' }, make('option', { value: 'scan', text: t('The scan') }), make('option', { value: 'reference', text: t('The reference') }))
  moves.value = now.moves
  moves.onchange = () => {
    now.moves = moves.value
    busy(t('Going back…'))
    doing = doing.then(relay).catch(told).finally(() => busy(null))
    if (now.how === 'best' || now.pairs.length || now.faces.length === 3) lay(now.how)
  }
  const said = make('p', { class: 'cut-said', role: 'status' })
  const list = make('ul', { class: 'al-notes' })
  const of = make('select', { id: 'rf-of' }, make('option', { value: 'scan', text: t('The scan') }), make('option', { value: 'part', text: t('The part') }))
  const compare = make('button', { class: 'small', text: t('Compare'), click: () => comparing() })
  const answer = make('div')
  const rest = make('div', { class: 'cut-form' }, make('div', { class: 'cut-line' }, make('label', { for: 'rf-moves', text: t('What moves') }), moves), make('div', { class: 'cut-chips' }, ...hows, enough), closeRow, said, list, make('div', { class: 'cut-line rf-compare' }, make('label', { for: 'rf-of', text: t('Compare with it') }), of, compare), answer)
  el.append(make('div', { class: 'cut-form al-form' }, name, make('div', { class: 'cut-chips' }, choose, away, file), unitRow, slip, rest))
  const told = (err) => !now.gone && host.say(err.message, { bad: true })

  file.onchange = () => {
    const [f] = file.files
    file.value = ''
    if (f) step(t('Reading {name}…', { name: f.name }), () => sendReference(f))
  }
  /** What the box has under way, one after the other: Cancel waits for it, stopped. */
  let doing = Promise.resolve()
  /** Another reference, or none: what was laid on the last goes, and it is asked for in its place. */
  function step(words, fn) {
    if (now.busy) return
    host.say('')
    begin(null)
    busy(words)
    doing = doing.then(async () => {
      try {
        await marked()
        await relay()
        if (!now.gone) await fn()
      } catch (err) {
        told(err)
      }
      now.base = null
      busy(null)
    })
  }
  /** The engine's mark, taken before the first thing the box does. */
  async function marked() {
    const mark = async () => {
      const r = await quietly('history_checkpoint')
      if (!r.ok) throw new Error(plainly(r.error))
      return r.json.checkpoint
    }
    now.first ??= await mark()
    now.base ??= await mark()
  }
  function dress() {
    const n = referenceNow()
    name.textContent = n ? `${n.name} · ${n.size.map((v) => len(v, 2)).join(' × ')} ${unitWord()}` : t('A STEP file, or another scan with a surface. Nothing of it becomes part of what you build.')
    choose.textContent = n ? t('Another file') : t('Choose a file')
    away.hidden = !n
    rest.hidden = !n
    unitRow.hidden = !n?.units
    if (n?.units) units.value = n.units
    const b = session.state?.scan?.bounds
    const off = n && b && !now.laid ? unitSlip(b.max.map((v, i) => v - b.min[i]), n.size) : null
    slip.textContent = !off ? '' : off.small === 'b' ? t('The scan is about {n} times as large as this file: is the file in {unit}?', { n: num(TIMES[off.unit]), unit: UNITS[off.unit]() }) : t('This file is about {n} times as large as the scan: was the scan read in the wrong unit?', { n: num(TIMES[off.unit]) })
    for (const b of hows) {
      const none = b.dataset.how === 'datums' && !n?.flat
      b.disabled = none || now.busy !== null
      b.title = none ? t('A mesh has no faces to pick: this takes a STEP file') : HOW[b.dataset.how][1]
      b.setAttribute('aria-pressed', String(now.how === b.dataset.how))
    }
    for (const x of [choose, away, moves, units, of, compare]) x.disabled = now.busy !== null
    for (const o of of.options) o.disabled = o.value === 'part' && !session.state?.bodies?.some((x) => x.solid)
    closeRow.hidden = !now.pairs.length
    const g = now.laid
    said.textContent = now.busy ?? (g ? tu('{share} % of the scan lies within ±{tol} mm of it; typically {rms} mm off.', { share: num(g.within, 1), tol: len(session.T, 2), rms: len(g.rms, 3) }) : n?.laid ? t('The scan lies on it as it was laid.') : n ? t('Nothing is moved yet.') : '')
    const odd = g?.pairs ? oddPair(g.pairs) : null
    const notes = !g || now.busy ? [] : [g.near < 60 ? t('Only {share} % of the scan lies near the reference at all: is it the same part, laid the right way?', { share: num(g.near, 0) }) : g.within < g.near / 2 ? tu('Less than half of what is near it lies within ±{tol} mm: look whether it lies the right way round, or lay it by pairs of points.', { tol: len(session.T, 2) }) : null, g.mirrored ? t('Its mirror image would lie closer ({a} % against {b} %): is the reference the part of the other hand?', { a: num(g.mirrored, 0), b: num(g.within, 0) }) : null, g.either ? t('Its mirror image would lie about as close: the scan alone does not tell whether the reference is the part of this hand or of the other.') : null, g.ambiguous || g.unsure ? t('It lies nearly as well another way round: look, or lay it by pairs of points.') : null, g.pairs ? tu('The pairs are left {list} mm apart.', { list: g.pairs.map((v) => len(v, 2)).join(', ') }) : null, odd !== null ? t('Pair {n} is far further apart than the others: its two places are not the same one.', { n: odd + 1 }) : null]
    list.replaceChildren(...notes.filter(Boolean).map((text) => make('li', { text })))
    drawCompared()
    host.sync()
  }
  function busy(words) {
    now.busy = words
    if (!now.gone) dress()
  }

  // ---- compared

  /** The scan, or the part, read against it as they stand. */
  function comparing() {
    if (now.busy) return
    host.say('')
    now.compared = null
    busy(t('Reading it against the reference…'))
    doing = doing.then(async () => {
      try {
        now.compared = (await change({ compare: of.value })).compared
      } catch (err) {
        told(err)
      }
      busy(null)
      answer.scrollIntoView?.({ block: 'nearest' })
    })
  }
  function drawCompared() {
    const c = now.compared
    answer.replaceChildren()
    if (!c || now.busy) return
    const title = c.of === 'scan' ? t('The scan against the reference') : t('The part against the reference')
    if (!c.near) return drawAnswer(answer, { ok: true, json: null, text: '', images: [] }, { title, lead: [{ head: t('None of it lies near enough to the reference to be read.') }], alone: true })
    const { low, high } = c.range
    const share = { share: num(c.within, 1), tol: len(c.tolerance, 2) }
    const head = c.of === 'scan' ? tu('{share} % of its points lie within ±{tol} mm of the reference', share) : tu('{share} % of its surface lies within ±{tol} mm of the reference', share)
    const text = [tu('Typically {rms} mm off with its furthest places counted, from {min} to {max} mm.', { rms: len(c.rms, 3), min: len(c.min, 2), max: len(c.max, 2) }), c.near < 99 ? t('{share} % is too far from it to be read.', { share: num(100 - c.near, 1) }) : null, tu('Red stands {high} mm out of the reference or more, blue {low} mm inside it.', { high: len(high, 2), low: len(Math.abs(low), 2) })].filter(Boolean).join(' ')
    drawAnswer(answer, { ok: true, json: null, text: '', images: c.image ? [c.image] : [] }, { title, lead: [{ head, rest: text }], alone: true })
  }

  // ---- clicked on both

  /** Another way begun: the picks of the last end, and what they showed. Its number. */
  function begin(how) {
    const turn = ++now.turn
    endPick(null)
    host.picked()
    host.say('')
    Object.assign(now, { how, pairs: [], faces: [], compared: null })
    enough.hidden = true
    light([])
    viewer().setMarks([])
    only(null)
    dress()
    return turn
  }
  const over = (turn) => now.gone || turn !== now.turn

  const point = (p) => ({ points: [p] })
  const marks = (P) => viewer().setMarks(P.map((at, i) => ({ at, text: String(i + 1), colour: COLOURS[i % COLOURS.length] })))
  /** Turned to it, clear of this box; the reference from where the scan is seen, which it may be nothing like. */
  function aim(what) {
    const { camera, controls } = viewer()
    const from = camera.position.clone().sub(controls.target).normalize().toArray()
    const b = session.state?.scan?.bounds
    const scan = b && { at: b.min.map((v, i) => (v + b.max[i]) / 2), reach: Math.hypot(...b.max.map((v, i) => v - b.min[i])) / 2 }
    const box = what === 'reference' ? placeOf() : scan
    if (box) viewer().lookAt({ at: box.at, dir: from }, 1.1 * box.reach, BESIDE)
  }
  /** To be clicked on by itself: the scan, or the reference; null: all as it was. */
  let lone = null
  function only(what) {
    if (what === lone) return
    lone = what
    hold(what ? what === 'reference' : null)
    if (what) aim(what)
    else viewer().fit()
  }
  const onScan = (e) => {
    const p = viewer().scanAt(e)?.point
    return p && { type: 'point', value: { point: p }, hot: point(p) }
  }
  const onReference = (e) => {
    const h = referenceAt(e)
    return h && { type: 'point', value: { point: h.point }, hot: point(h.point) }
  }
  /** Places clicked one by one, numbered; n of them, or as many as are wanted up to MOST. */
  async function places(turn, own, hint, n = null) {
    const got = []
    while (got.length < (n ?? MOST)) {
      enough.hidden = n !== null || got.length < LEAST
      enough.textContent = t('Go on with these {n}', { n: got.length })
      const p = await pick('point', { own, alone: lone, hint: hint(got.length + 1) })
      if (over(turn)) return null
      host.picked()
      if (!p) break
      got.push(p.point)
      marks(got)
    }
    enough.hidden = true
    return got.length < (n ?? LEAST) ? null : got
  }
  async function byPoints() {
    const turn = begin('points')
    await relay().catch(told)
    if (over(turn)) return
    dress()
    only('scan')
    const scan = await places(turn, onScan, (n) => (n <= LEAST ? t('On the scan: place {n} of three, or more, far apart', { n }) : t('On the scan: place {n}, or go on', { n })))
    if (over(turn)) return
    viewer().setMarks([])
    let own = null
    if (scan) {
      only('reference')
      own = await places(turn, onReference, (n) => t('The same on the reference: place {n} of {of}', { n, of: scan.length }), scan.length)
    }
    if (over(turn)) return
    viewer().setMarks([])
    only(null)
    if (!own) {
      now.how = null
      return dress()
    }
    now.pairs = scan.map((p, i) => ({ scan: p, reference: own[i] }))
    return lay('points')
  }
  async function byFaces() {
    const turn = begin('datums')
    await relay().catch(told)
    if (over(turn)) return
    dress()
    only('reference')
    const own = (e) => {
      const h = referenceAt(e)
      return h && ['plane', 'cylinder'].includes(h.kind) ? { type: 'face', value: { face: h.face }, hot: { edges: [rimOf(h.face)] } } : null
    }
    const HINT = [t('Datum A: the flat face the part is set on'), t('Datum B: a flat side of it, or a round hole or pin'), t('Datum C: another side, or another hole')]
    while (now.faces.length < 3) {
      const p = await pick('point', { own, hint: HINT[now.faces.length] })
      if (over(turn)) return
      host.picked()
      if (!p) break
      if (!now.faces.includes(p.face)) now.faces.push(p.face)
      light(now.faces)
    }
    light([])
    only(null)
    if (now.faces.length === 3) return lay('datums')
    Object.assign(now, { how: null, faces: [] })
    dress()
  }

  // ---- laid

  const lay = (how) => (doing = doing.then(() => one(how)).catch(told).finally(() => busy(null)))
  async function one(how) {
    if (now.gone) return
    host.say('')
    now.how = how
    busy(how === 'best' ? t('Looking for how the scan lies on it…') : t('Laying the scan on it…'))
    await marked()
    await relay()
    if (now.gone) return
    const { laid } = await change({ lay: { how, pairs: now.pairs, faces: now.faces, close: close.checked, moves: now.moves } })
    Object.assign(now, { laid, compared: null })
    if (!now.gone) viewer().fit()
  }
  async function backTo(mark) {
    now.own = true
    try {
      const r = await quietly('history_restore', { checkpoint: mark })
      if (!r.ok) throw new Error(plainly(r.error))
      if (session.state?.features?.length) await host.shape()
    } finally {
      now.own = false
    }
  }
  /** The scan, and the reference, as they lay before the box laid one on the other. */
  async function relay() {
    if (!now.laid) return
    await backTo(now.base)
    now.laid = null
  }

  // Undone, taken away or moved by another than this box: what it says of it is over.
  const others = on('state', () => {
    const { seq = now.seq, steps } = session.state ?? {}
    if (seq === now.seq) return
    now.seq = seq
    if (now.busy || now.own || now.gone) return
    // Undone past the box's own beginning, there is nothing of it to go back to.
    if (steps < now.from) Object.assign(now, { from: steps, first: null })
    now.base = now.laid = now.compared = null
    if (now.how && !session.state.reference) begin(null)
    else dress()
  })
  const redressed = on('reference', () => !now.gone && !now.busy && dress())

  dress()
  if (host.preset?.compare && referenceNow()) comparing()
  return {
    ready: () => now.busy === null && (Boolean(referenceNow()) || session.state?.steps > now.from),
    enter: () => {},
    // As it is seen: the steps made stand.
    make: async () => ({ from: now.from }),
    async undo() {
      // Nothing more of it is begun or said; what is under way is stopped, which leaves the part as it was before it.
      now.gone = true
      try {
        if (now.busy) await stop()
        await doing
        if (now.first && session.state?.steps > now.from) await backTo(now.first)
        return true
      } catch (err) {
        now.gone = false
        dress()
        throw err
      }
    },
    focus: () => choose.focus(),
    dispose() {
      now.gone = true
      others()
      redressed()
      endPick(null)
      viewer()?.setMarks([])
      light([])
      only(null)
    },
  }
}
