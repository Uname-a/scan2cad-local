// SPDX-License-Identifier: AGPL-3.0-only
// "On a CAD part or scan" in Studio (PARITY.md X9): the box that takes a STEP,
// or another scan, as a reference (reference.js) and lays the scan on it: by
// best fit, by three or more pairs of places, one after the other on the scan
// and then the same on the reference, or by three of its faces as datums. The
// fit is the service's (server studioref.js); the scan moves by the engine
// itself (align_datum), one step of undo, OK keeping what is seen. Or the
// reference moves to the scan, where a part is modelled on that already.

import { num } from '../format.js'
import { t } from '../i18n.js'
import { len, tu, unitWord } from '../lengths.js'
import { change, hold, light, placeOf, referenceAt, referenceNow, refresh, rimOf, sendReference, takeAway } from './reference.js'
import { after, back } from './rigid.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, pick, viewer } from './view.js'

const quietly = (tool, args = {}) => call(tool, args, { quiet: true })
const COLOURS = ['#c2185b', '#1565c0', '#2e7d32', '#ef6c00', '#6a1b9a', '#00838f']
/** Pairs a fit takes at the least, and in one go here. */
const LEAST = 3
const MOST = 12
/** How far right of the view's middle what is clicked on stands, px: this box lies over the left. */
const BESIDE = 120

/** Where the reference stands, and whether the scan lies on it there. */
const stands = () => ({ pose: referenceNow()?.pose ?? null, laid: Boolean(referenceNow()?.laid) })

/** The box's form (toolbox.js OWN). */
export function referenceForm(el, host) {
  /** mark: the engine's before the box moved the scan; was: the reference's place then; laid: the service's answer that stands, or null; pairs; faces: their numbers; turn: goes up with each way begun, so that the picks of the one before it end. */
  const now = { mark: null, was: stands(), laid: null, how: null, pairs: [], faces: [], turn: 0, gone: false, busy: null, moves: session.state?.features?.length ? 'reference' : 'scan' }
  const file = make('input', { type: 'file', accept: '.step,.stp,.stl,.ply,.obj,.3mf', hidden: true, 'aria-label': t('The reference’s file') })
  const choose = make('button', { class: 'small', click: () => file.click() })
  const away = make('button', { class: 'small', text: t('Take it away'), click: () => takeAway().then(() => !now.gone && start()).catch(told) })
  const name = make('p', { class: 'cut-said rf-name' })
  const HOW = { best: [t('Best fit'), t('The whole scan laid on the reference as close as it goes'), () => begin('best') && lay('best')], points: [t('Pairs of points'), t('Three or more places clicked on the scan, then the same ones on the reference'), () => byPoints()], datums: [t('Three faces'), t('Three faces of the reference as datums, A, B and C: the scan is set by what lies on them'), () => byFaces()] }
  const hows = Object.entries(HOW).map(([how, [text, title, click]]) => make('button', { class: 'small', 'data-how': how, text, title, click }))
  const enough = make('button', { class: 'small', hidden: true, click: () => endPick(null) })
  const close = make('input', { type: 'checkbox', id: 'rf-close', checked: true })
  close.onchange = () => now.pairs.length && lay('points')
  const closeRow = make('label', { class: 'cut-tick', for: 'rf-close', hidden: true }, close, make('span', { text: t('Then the whole scan, closely') }))
  const moves = make('select', { id: 'rf-moves' }, make('option', { value: 'scan', text: t('The scan') }), make('option', { value: 'reference', text: t('The reference') }))
  moves.value = now.moves
  moves.onchange = async () => {
    await undo().catch(told)
    now.moves = moves.value
    if (now.how === 'best' || now.pairs.length || now.faces.length === 3) lay(now.how)
    else dress()
  }
  const said = make('p', { class: 'cut-said', role: 'status' })
  const list = make('ul', { class: 'al-notes' })
  const rest = make('div', { class: 'cut-form' }, make('div', { class: 'cut-line' }, make('label', { for: 'rf-moves', text: t('What moves') }), moves), make('div', { class: 'cut-chips' }, ...hows, enough), closeRow, said, list)
  el.append(make('div', { class: 'cut-form al-form' }, name, make('div', { class: 'cut-chips' }, choose, away, file), rest))
  const told = (err) => !now.gone && host.say(err.message, { bad: true })

  file.onchange = async () => {
    const [f] = file.files
    file.value = ''
    if (!f) return
    busy(t('Reading {name}…', { name: f.name }))
    try {
      await undo()
      await sendReference(f)
      start()
    } catch (err) {
      told(err)
    }
    busy(null)
  }
  /** The box for the reference there is now. */
  function start() {
    Object.assign(now, { pairs: [], faces: [], how: null, laid: null, was: stands() })
    host.say('')
    dress()
  }
  function dress() {
    const n = referenceNow()
    name.textContent = n ? `${n.name} · ${n.size.map((v) => len(v, 2)).join(' × ')} ${unitWord()}` : t('A STEP file, or another scan with a surface. Nothing of it becomes part of what you build.')
    choose.textContent = n ? t('Another file') : t('Choose a file')
    away.hidden = !n
    rest.hidden = !n
    for (const b of hows) {
      const none = b.dataset.how === 'datums' && !n?.flat
      b.disabled = none || now.busy !== null
      b.title = none ? t('A mesh has no faces to pick: this takes a STEP file') : HOW[b.dataset.how][1]
      b.setAttribute('aria-pressed', String(now.how === b.dataset.how))
    }
    choose.disabled = away.disabled = moves.disabled = now.busy !== null
    closeRow.hidden = !now.pairs.length
    const g = now.laid
    said.textContent = now.busy ?? (g ? tu('{share} % of the scan lies within ±{tol} mm of it; typically {rms} mm off.', { share: num(g.within, 1), tol: len(session.T, 2), rms: len(g.rms, 3) }) : n ? t('Nothing is moved yet.') : '')
    const notes = !g || now.busy ? [] : [g.near < 60 ? t('Only {share} % of the scan lies near the reference at all: is it the same part, laid the right way?', { share: num(g.near, 0) }) : null, g.ambiguous ? t('It lies nearly as well another way round: look, or lay it by pairs of points.') : null, g.pairs ? tu('The pairs are left {list} mm apart.', { list: g.pairs.map((v) => len(v, 2)).join(', ') }) : null]
    list.replaceChildren(...notes.filter(Boolean).map((text) => make('li', { text })))
    host.sync()
  }
  function busy(words) {
    now.busy = words
    if (!now.gone) dress()
  }

  // ---- clicked on both

  /** Another way begun: the picks of the last end, and what they showed. Its number. */
  function begin(how) {
    const turn = ++now.turn
    endPick(null)
    host.picked()
    host.say('')
    Object.assign(now, { how, pairs: [], faces: [] })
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
    await undo().catch(told)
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
    await undo().catch(told)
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

  let laying = Promise.resolve()
  const lay = (how) => (laying = laying.then(() => one(how)).catch(told).finally(() => busy(null)))
  async function one(how) {
    if (now.gone) return
    host.say('')
    now.how = how
    busy(how === 'best' ? t('Looking for how the scan lies on it…') : t('Laying the scan on it…'))
    await undo()
    if (now.gone) return
    const { laid } = await change({ lay: { how, pairs: now.pairs, faces: now.faces, close: close.checked } })
    if (now.gone) return
    if (now.moves === 'reference') {
      now.was = stands()
      await change({ pose: after(back(laid.move), now.was.pose), laid: true })
    } else {
      now.mark ??= (await quietly('history_checkpoint')).json?.checkpoint ?? null
      const r = await quietly('align_datum', { ...laid.args, ...(session.state?.features?.length ? { carry: true } : {}) })
      if (!r.ok) throw new Error(plainly(r.error))
      // The scan came to it: it stays, and from now on goes with the scan.
      await change({ pose: now.was.pose, laid: true })
    }
    now.laid = { ...laid, moved: now.moves }
    viewer().fit()
  }
  /** The scan, and the reference, as they lay before the box. */
  async function undo() {
    if (!now.laid) return
    if (now.laid.moved === 'reference') await change(now.was)
    else {
      const r = await quietly('history_restore', { checkpoint: now.mark })
      if (!r.ok) throw new Error(plainly(r.error))
    }
    now.laid = null
  }

  refresh().then(() => !now.gone && start()).catch(told)
  dress()
  return {
    ready: () => Boolean(now.laid) && now.busy === null,
    enter: () => {},
    make: async () => now.laid,
    async undo() {
      await laying
      await undo()
      return true
    },
    focus: () => choose.focus(),
    dispose() {
      now.gone = true
      endPick(null)
      viewer()?.setMarks([])
      light([])
      only(null)
    },
  }
}
