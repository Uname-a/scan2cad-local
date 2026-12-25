// SPDX-License-Identifier: AGPL-3.0-only
// Three boxes for surfaces worked by hand (PARITY.md X24): surfaces cut by each
// other and sewn into a solid, each with the piece of it that stays by a rule or
// clicked among those the cut makes (closing.js, pieces.js); an opening of a
// surface filled with a patch; and a body or a surface cut by another, the pieces
// to keep clicked. What is tried stands on the part and is seen there; OK keeps
// it, one step of undo, Cancel takes it back.

import { t } from '../i18n.js'
import { tu, unitWord } from '../lengths.js'
import { carryFor, carryOn, closeUp, isCut, closedSaid, cutKeeping, cutSaid, fillUp, piecesOf } from './closing.js'
import { choosing } from './pieces.js'
import { openEdges } from './rims.js'
import { call, joinSteps, session } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, pick, picked } from './view.js'

export const quietly = (tool, args) => call(tool, args, { quiet: true })
const io = {
  call: quietly,
  rims: async (body) => openEdges((await quietly('reverse_body_describe', body === null ? {} : { body })).json),
  bodies: () => session.state.bodies,
}
export const line = (...rest) => make('div', { class: 'cut-line' }, ...rest)
const isPicked = (b) => picked()?.type === 'body' && picked().id === b.id

/** What a box tries on the part: run(fn) lays fn's work on it as it stood before the box, undo() takes it back. */
export function trying(host, said) {
  const now = { steps: 0, mark: null, laid: false, busy: false, gone: false }
  async function back() {
    if (now.mark && session.state.steps > now.steps) {
      const r = await quietly('history_restore', { checkpoint: now.mark })
      if (!r.ok) throw new Error(plainly(r.error))
    }
    now.laid = false
  }
  async function run(fn) {
    if (now.busy) return
    now.busy = true
    host.say('')
    said.textContent = t('Working it out…')
    host.sync()
    try {
      await back()
      now.steps = session.state.steps
      now.mark = (await quietly('history_checkpoint')).json?.checkpoint ?? null
      if (!now.mark) throw new Error(t('The engine does not answer.'))
      const r = await fn()
      now.laid = r.stands
      if (!r.stands) await back()
      joinSteps(now.steps, session.state.steps)
      said.textContent = r.text
    } catch (err) {
      said.textContent = ''
      if (!now.gone) host.say(err.message, { bad: true })
      await back().catch(() => {})
    }
    now.busy = false
    if (now.gone) return
    host.sync()
    await host.shape()
  }
  return {
    now,
    run,
    form: {
      ready: () => now.laid && !now.busy,
      make: async () => ({ ok: true, json: null, from: now.steps }),
      async undo() {
        const had = now.laid
        await back()
        if (had) await host.shape()
        return true
      },
      dispose() {
        now.gone = true
        endPick(null)
      },
    },
  }
}

/** Which of some pieces stay, and which go, a place on each (closing.js closeUp). */
const chosenOf = ({ list, on }) => ({ at: list.flatMap((p, i) => (on.has(i) ? [p.at] : [])), off: list.flatMap((p, i) => (on.has(i) ? [] : [p.at])) })

/** Surfaces cut by each other and sewn (toolbox.js OWN). */
export function closeForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  const surfaces = session.state.bodies.filter((b) => !b.solid)
  const some = surfaces.some(isPicked)
  const words = { scan: t('On the scan'), largest: t('The largest'), smallest: t('The smallest'), whole: t('Uncut'), knife: t('Only cuts the others') }
  const pieces = choosing({ hint: t('Click a piece to keep it or drop it; Esc when done'), picked: host.picked, changed: () => (said.textContent = t('Press “Cut and sew” to see what comes of it.')) })
  /** The pieces shown are of another cut now. */
  const stale = () => {
    pieces.hide()
    for (const x of list) (x.set = null), x.under.replaceChildren()
  }
  const list = surfaces.map((b) => {
    const x = { id: b.id, name: b.name, set: null, under: make('div') }
    x.tick = make('input', { type: 'checkbox', 'aria-label': t('Take {name}', { name: b.name }) })
    x.tick.checked = !some || isPicked(b) || surfaces.length < 3
    x.keep = make('select', { 'aria-label': t('What stays of {name}', { name: b.name }) }, ...Object.keys(words).map((k) => make('option', { value: k, text: words[k] })))
    x.tick.onchange = x.keep.onchange = stale
    x.row = line(make('label', { class: 'cut-tick' }, x.tick, make('span', { text: b.name })), x.keep)
    return x
  })
  const carry = make('input', { type: 'number', id: 'cl-carry', 'data-mm': '', min: '0', step: '1', value: String(carryFor(session.state.scan?.bounds)), title: t('Past their edges before they are cut, so that they cross') })
  carry.onchange = stale
  const gap = make('input', { type: 'number', id: 'cl-gap', 'data-mm': '', min: '0', max: '1', step: '0.05', value: '', title: tu('Edges so far apart are still sewn, 1 mm at most. Empty: up to 0.05 mm.') })
  const sew = make('input', { type: 'checkbox', id: 'cl-sew' })
  sew.checked = true
  const look = make('button', { class: 'small', id: 'cl-look', text: t('Show the pieces'), title: t('What each cut makes, before any of it is kept'), click: () => show() })
  const start = make('button', { class: 'small', id: 'cl-go', text: t('Cut and sew'), click: () => go() })
  if (surfaces.length > 1) el.append(make('div', { class: 'cut-form cl-form' }, ...list.flatMap((x) => [x.row, x.under]), line(make('label', { for: carry.id, text: t('Carry on by') }), carry, make('span', { class: 'dim', text: unitWord() })), make('label', { class: 'cut-tick' }, sew, make('span', { text: t('Sew them into one, a solid where it closes') })), line(make('label', { for: gap.id, text: t('Over gaps to') }), gap, make('span', { class: 'dim', text: unitWord() })), line(look, start), said))
  else host.say(t('This takes two surfaces or more: fit them to the scan with Fit a surface or Surface in a box first.'), { bad: true })

  // One with no edge open is closed already, a solid made of it as a rule: not one of these.
  if (surfaces.length > 1)
    io.rims(null).then(
      (open) => {
        for (const x of list) if (!tried.now.gone && !open.some((e) => e.body === x.id)) (x.tick.checked = false), (x.row.hidden = true)
      },
      () => {},
    )

  const taken = () => list.filter((x) => x.tick.checked)
  const enough = () => taken().length > 1 || (host.say(t('Take two surfaces or more.'), { bad: true }), false)
  const far = () => Math.max(0, Number(carry.value) || 0)
  /** Each cut looked at, with the surfaces carried on as they would be; nothing of it stands after. */
  async function show() {
    if (!enough() || tried.now.busy) return
    const all = taken()
    if (!all.some((x) => x.set)) {
      const whole = new Map()
      await tried.run(async () => {
        await carryOn(all.filter((x) => x.keep.value !== 'whole'), far(), io)
        const cut = all.filter((x) => isCut({ keep: x.keep.value }))
        for (const x of cut) {
          const r = await piecesOf({ body: x.id, tools: all.filter((o) => o !== x).map((o) => o.id), keep: x.keep.value }, quietly)
          if (r.why) whole.set(r.why, [...(whole.get(r.why) ?? []), x.name])
          else x.set = r
        }
        return { stands: false, text: [all.some((x) => x.set) ? t('Those in colour stay. Click a piece, or its size here, to keep it or drop it; a surface with none left only cuts the others.') : '', ...[...whole].map(([why, names]) => t('Left whole: {names}. {why}', { names: names.join(', '), why: cutSaid(why) }))].filter(Boolean).join(' ') }
      })
    } else if (tried.now.laid) await tried.form.undo().then(() => host.sync())
    if (tried.now.gone) return
    const sets = all.filter((x) => x.set)
    for (const x of sets) x.under.replaceChildren(pieces.row(x.set, t('The pieces of {name}', { name: x.name })))
    if (sets.length) pieces.show(sets.map((x) => x.set))
  }
  function go() {
    if (!enough()) return
    const all = taken()
    pieces.hide()
    endPick(null)
    return tried.run(async () => {
      const r = await closeUp(all.map((x) => ({ id: x.id, name: x.name, keep: x.keep.value, pieces: x.set && chosenOf(x.set) })), { carry: far(), sew: sew.checked, gap: Math.min(1, Number(gap.value)) || null }, io)
      return { stands: session.state.steps > tried.now.steps, text: closedSaid(r, sew.checked).text }
    })
  }
  return { ...tried.form, dispose: () => (pieces.hide(), tried.form.dispose()), enter: () => surfaces.length > 1 && go(), focus: () => (surfaces.length > 1 ? start : el).focus() }
}

/** An opening of a surface filled (toolbox.js OWN): its open edge clicked, a patch laid on the scan there, or from its edges alone. */
export function fillForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  let on = null
  const some = session.state.bodies.some((b) => !b.solid)
  const over = make('select', { id: 'fl-over', title: t('What gives the patch its shape') }, make('option', { value: 'scan', text: t('The scan there') }), make('option', { value: 'edges', text: t('Its edges alone') }))
  const meets = make('select', { id: 'fl-meets', title: t('How the patch meets the faces round it') }, make('option', { value: 'contact', text: t('Edge to edge') }), make('option', { value: 'tangent', text: t('Smoothly, tangent') }))
  over.onchange = meets.onchange = () => on && lay()
  const start = make('button', { class: 'small', id: 'fl-go', text: t('Click its edge'), click: () => go() })
  if (some) el.append(make('div', { class: 'cut-form cl-form' }, line(start), line(make('label', { for: over.id, text: t('Shaped by') }), over), line(make('label', { for: meets.id, text: t('Meets them') }), meets), said))
  else host.say(t('This takes a surface with an open edge.'), { bad: true })

  async function go() {
    const p = await pick('edge', { hint: t('Click a red edge of the opening') })
    host.picked()
    if (!p || tried.now.gone) return
    if (p.open === undefined) return host.say(t('That edge is not open: click one drawn in red.'), { bad: true })
    on = { body: p.open, at: p.near }
    await lay()
  }
  const lay = () =>
    tried.run(async () => {
      const r = await fillUp({ ...on, meets: meets.value, over: over.value }, io)
      return r.refused ? { stands: false, text: r.refused } : { stands: true, text: closedSaid(r).text }
    })
  return { ...tried.form, enter: () => some && go(), focus: () => (some ? start : el).focus() }
}

/** A body or a surface cut by another, the pieces of it shown and those to keep clicked (toolbox.js OWN). */
export function sideForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const { bodies } = session.state
  let set = null
  let gone = false
  let turn = 0
  const right = () => set && set.on.size > 0 && set.on.size < set.list.length
  const pieces = choosing({
    hint: t('Click a piece to keep it or drop it; Esc when done'),
    picked: host.picked,
    changed: () => {
      host.say(right() ? '' : set.on.size ? t('Drop a piece: nothing is cut away yet.') : t('Keep a piece.'), { bad: true })
      host.sync()
    },
  })
  const under = make('div')
  const choice = (id, list, chosen) => {
    const s = make('select', { id }, ...list.map((b) => make('option', { value: String(b.id), text: b.name })))
    if (chosen) s.value = String(chosen.id)
    s.onchange = () => show()
    return s
  }
  // A solid first, by a surface: what this is mostly for.
  const first = bodies.find(isPicked) ?? bodies.find((b) => b.solid) ?? bodies[0]
  const body = choice('cs-body', bodies, first)
  const by = choice('cs-by', bodies, bodies.findLast((b) => !b.solid && b !== first) ?? bodies.find((b) => b !== first))
  const look = make('button', { class: 'small', id: 'cs-look', text: t('Show the pieces'), click: () => show() })
  if (bodies.length > 1) el.append(make('div', { class: 'cut-form cl-form' }, line(make('label', { for: body.id, text: t('Cut') }), body), line(make('label', { for: by.id, text: t('With') }), by), under, line(look), said))
  else host.say(t('This takes a body or a surface, and another to cut it with.'), { bad: true })

  async function show() {
    const mine = ++turn
    pieces.hide()
    under.replaceChildren()
    set = null
    host.sync()
    host.say('')
    if (body.value === by.value) return host.say(t('Take two that are not the same.'), { bad: true })
    said.textContent = t('Working it out…')
    const r = await piecesOf({ body: Number(body.value), tools: [Number(by.value)] }, quietly)
    if (gone || mine !== turn) return
    said.textContent = r.why ? '' : t('Those in colour stay. Click a piece, or its size here, to keep it or drop it.')
    if (r.why) return host.say(cutSaid(r.why), { bad: true })
    set = r
    under.append(pieces.row(set, t('The pieces of {name}', { name: bodies.find((b) => b.id === Number(body.value)).name })))
    host.sync()
    pieces.show([set])
  }
  if (bodies.length > 1) show().catch((err) => gone || host.say(err.message, { bad: true }))
  return {
    ready: () => Boolean(right()),
    enter: () => bodies.length > 1 && show(),
    focus: () => (bodies.length > 1 ? body : el).focus(),
    async make() {
      const from = session.state.steps
      const r = await cutKeeping({ body: Number(body.value), tools: [Number(by.value)], keep: { at: chosenOf(set).at } }, io)
      return r.why ? { ok: false, error: cutSaid(r.why) } : { ok: true, json: null, from }
    },
    dispose() {
      gone = true
      pieces.hide()
      endPick(null)
    },
  }
}
