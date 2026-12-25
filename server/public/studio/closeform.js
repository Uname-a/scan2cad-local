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
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { through, tries } from './tries.js'
import { endPick, pick, picked, pickedAll } from './view.js'

export const quietly = (tool, args) => call(tool, args, { quiet: true })
const io = through(quietly)
export const line = (...rest) => make('div', { class: 'cut-line' }, ...rest)
/** Whether a body is one of those a box was opened with, or of those picked. */
const pickedFor = (host) => {
  const ids = host.preset?.bodies ?? (picked()?.type === 'body' ? pickedAll().map((b) => b.id) : [])
  return Object.assign((b) => ids.includes(b.id), { several: ids.length > 1 })
}

/** What a box tries on the part (tries.js), by the engine's calls. stop: Cancel ends the call under way too. */
export const trying = (host, said, stop = null) => tries(host, said, { call: quietly, leave: () => endPick(null), stop })

/** Which of some pieces stay, and which go, a place on each (closing.js closeUp). */
const chosenOf = ({ list, on }) => ({ at: list.flatMap((p, i) => (on.has(i) ? [p.at] : [])), off: list.flatMap((p, i) => (on.has(i) ? [] : [p.at])) })

/** Surfaces cut by each other and sewn (toolbox.js OWN). */
export function closeForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  const surfaces = session.state.bodies.filter((b) => !b.solid)
  // One picked says little of which are to be sewn; several say it.
  const isPicked = pickedFor(host)
  const some = isPicked.several && surfaces.filter(isPicked).length > 1
  const words = { scan: t('On the scan'), largest: t('The largest'), smallest: t('The smallest'), whole: t('Uncut'), knife: t('Only cuts the others') }
  const pieces = choosing({ hint: t('Click a piece to keep it or drop it; Esc when done'), picked: host.picked, changed: () => (said.textContent = t('Press “Cut and sew” to see what comes of it.')) })
  /** The pieces shown, or being worked out, are of another cut now. */
  let turn = 0
  const stale = () => {
    turn++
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
      const mine = turn
      await tried.run(async (go, io) => {
        await carryOn(all.filter((x) => x.keep.value !== 'whole'), far(), io)
        const cut = all.filter((x) => isCut({ keep: x.keep.value }))
        for (const x of cut) {
          if (mine !== turn) return { stands: false, text: t('Something was changed meanwhile: press “Show the pieces” again.') }
          const r = await piecesOf({ body: x.id, tools: all.filter((o) => o !== x).map((o) => o.id), keep: x.keep.value }, go)
          if (r.why) whole.set(r.why, [...(whole.get(r.why) ?? []), x.name])
          else if (mine === turn) x.set = r
        }
        if (mine !== turn) return { stands: false, text: t('Something was changed meanwhile: press “Show the pieces” again.') }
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
    return tried.run(async (_, io) => {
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
    tried.run(async (_, io) => {
      const r = await fillUp({ ...on, meets: meets.value, over: over.value }, io)
      return r.refused ? { stands: false, text: r.refused } : { stands: true, text: closedSaid(r).text }
    }, { last: true })
  return { ...tried.form, enter: () => some && go(), focus: () => (some ? start : el).focus() }
}

/** A body or a surface cut by another, the pieces of it shown and those to keep clicked (toolbox.js OWN). */
export function sideForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const { bodies } = session.state
  const isPicked = pickedFor(host)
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
  // A surface is also cut along a curve that lies on it.
  const curves = session.state.features.filter((f) => f.kind === 'curve' && f.status !== 'failed' && !f.suppressed && !f.rolledBack)
  const by = choice('cs-by', [...bodies, ...curves], bodies.find((b) => b !== first && isPicked(b)) ?? bodies.findLast((b) => !b.solid && b !== first) ?? (first?.solid ? null : curves.at(-1)) ?? bodies.find((b) => b !== first))
  const may = () => bodies.length > 1 || (bodies.some((b) => !b.solid) && curves.length > 0)
  const look = make('button', { class: 'small', id: 'cs-look', text: t('Show the pieces'), click: () => show() })
  if (may()) el.append(make('div', { class: 'cut-form cl-form' }, line(make('label', { for: body.id, text: t('Cut') }), body), line(make('label', { for: by.id, text: t('With') }), by), under, line(look), said))
  else host.say(t('This takes a body or a surface, and another to cut it with, or for a surface a curve on it.'), { bad: true })

  async function show() {
    const mine = ++turn
    pieces.hide()
    under.replaceChildren()
    set = null
    host.sync()
    host.say('')
    if (body.value === by.value) return host.say(t('Take two that are not the same.'), { bad: true })
    if (curves.some((f) => String(f.id) === by.value) && bodies.find((b) => String(b.id) === body.value)?.solid) return host.say(t('A curve cuts a surface alone: a solid is cut with a surface or another body.'), { bad: true })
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
  if (may()) show().catch((err) => gone || host.say(err.message, { bad: true }))
  return {
    ready: () => Boolean(right()),
    enter: () => may() && show(),
    focus: () => (may() ? body : el).focus(),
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
