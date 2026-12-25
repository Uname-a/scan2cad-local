// SPDX-License-Identifier: AGPL-3.0-only
// Three boxes for surfaces worked by hand (PARITY.md X24): surfaces cut by each
// other and sewn into a solid, each with the piece of it that stays chosen or
// clicked (closing.js); an opening of a surface filled with a patch; and a body
// or a surface cut by another, the side to keep clicked. What is tried stands on the part and is seen there; OK keeps
// it, one step of undo, Cancel takes it back.

import { t } from '../i18n.js'
import { unitWord } from '../lengths.js'
import { KEEPS, carryFor, closeUp, closedSaid, cutKeeping, cutSaid, fillUp } from './closing.js'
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

/** The place clicked, on the scan or the part; null where nothing was. */
async function clicked(host, hint) {
  const p = await pick('point', { hint })
  host.picked()
  return p?.point ?? null
}

/** Surfaces cut by each other and sewn (toolbox.js OWN). */
export function closeForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  const surfaces = session.state.bodies.filter((b) => !b.solid)
  const some = surfaces.some(isPicked)
  const words = { scan: t('On the scan'), largest: t('The largest'), smallest: t('The smallest'), whole: t('Uncut') }
  const list = surfaces.map((b) => {
    const x = { id: b.id, name: b.name, at: null }
    x.tick = make('input', { type: 'checkbox', 'aria-label': t('Take {name}', { name: b.name }) })
    x.tick.checked = !some || isPicked(b) || surfaces.length < 3
    x.keep = make('select', { 'aria-label': t('What stays of {name}', { name: b.name }) }, ...[...KEEPS, 'whole'].map((k) => make('option', { value: k, text: words[k] })))
    x.keep.onchange = () => (x.at = null)
    x.point = make('button', {
      class: 'small', text: t('Click it'), title: t('Click the scan where the piece to keep lies'),
      click: async () => {
        const at = await clicked(host, t('Click the scan where the piece of {name} to keep lies', { name: b.name }))
        if (!at || tried.now.gone) return
        x.at = at
        await go()
      },
    })
    x.row = line(make('label', { class: 'cut-tick' }, x.tick, make('span', { text: b.name })), x.keep, x.point)
    return x
  })
  const carry = make('input', { type: 'number', id: 'cl-carry', 'data-mm': '', min: '0', step: '1', value: String(carryFor(session.state.scan?.bounds)), title: t('Past their edges before they are cut, so that they cross') })
  const sew = make('input', { type: 'checkbox', id: 'cl-sew' })
  sew.checked = true
  const start = make('button', { class: 'small', id: 'cl-go', text: t('Cut and sew'), click: () => go() })
  if (surfaces.length > 1) el.append(make('div', { class: 'cut-form cl-form' }, ...list.map((x) => x.row), line(make('label', { for: carry.id, text: t('Carry on by') }), carry, make('span', { class: 'dim', text: unitWord() })), make('label', { class: 'cut-tick' }, sew, make('span', { text: t('Sew them into one, a solid where it closes') })), line(start), said))
  else host.say(t('This takes two surfaces or more: fit them to the scan with Fit a surface or Surface in a box first.'), { bad: true })

  // One with no edge open is closed already, a solid made of it as a rule: not one of these.
  if (surfaces.length > 1)
    io.rims(null).then(
      (open) => {
        for (const x of list) if (!tried.now.gone && !open.some((e) => e.body === x.id)) (x.tick.checked = false), (x.row.hidden = true)
      },
      () => {},
    )

  function go() {
    const taken = list.filter((x) => x.tick.checked)
    if (taken.length < 2) return host.say(t('Take two surfaces or more.'), { bad: true })
    return tried.run(async () => {
      const r = await closeUp(taken.map((x) => ({ id: x.id, name: x.name, keep: x.keep.value, at: x.at })), { carry: Math.max(0, Number(carry.value) || 0), sew: sew.checked, T: session.T ?? 0.1 }, io)
      for (const x of taken) if (r.cuts[x.id]) x.keep.value = r.cuts[x.id]
      return { stands: session.state.steps > tried.now.steps, text: closedSaid(r, sew.checked).text }
    })
  }
  return { ...tried.form, enter: () => surfaces.length > 1 && go(), focus: () => (surfaces.length > 1 ? start : el).focus() }
}

/** An opening of a surface filled (toolbox.js OWN): its open edge clicked, a patch laid on the scan there. */
export function fillForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  let on = null
  const some = session.state.bodies.some((b) => !b.solid)
  const meets = make('select', { id: 'fl-meets', title: t('How the patch meets the faces round it') }, make('option', { value: 'contact', text: t('Edge to edge') }), make('option', { value: 'tangent', text: t('Smoothly, tangent') }))
  meets.onchange = () => on && lay()
  const start = make('button', { class: 'small', id: 'fl-go', text: t('Click its edge'), click: () => go() })
  if (some) el.append(make('div', { class: 'cut-form cl-form' }, line(start), line(make('label', { for: meets.id, text: t('Meets them') }), meets), said))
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
      const r = await fillUp({ ...on, meets: meets.value, T: session.T ?? 0.1 }, io)
      return r.refused ? { stands: false, text: r.refused } : { stands: true, text: closedSaid(r).text }
    })
  return { ...tried.form, enter: () => some && go(), focus: () => (some ? start : el).focus() }
}

/** A body or a surface cut by another, one side of it kept (toolbox.js OWN). */
export function sideForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  const { bodies } = session.state
  const choice = (id, list, chosen) => {
    const s = make('select', { id }, ...list.map((b) => make('option', { value: String(b.id), text: b.name })))
    if (chosen) s.value = String(chosen.id)
    return s
  }
  // A solid first, by a surface: what this is mostly for.
  const first = bodies.find(isPicked) ?? bodies.find((b) => b.solid) ?? bodies[0]
  const body = choice('cs-body', bodies, first)
  const by = choice('cs-by', bodies, bodies.findLast((b) => !b.solid && b !== first) ?? bodies.find((b) => b !== first))
  const start = make('button', { class: 'small', id: 'cs-go', text: t('Click what to keep'), click: () => go() })
  if (bodies.length > 1) el.append(make('div', { class: 'cut-form cl-form' }, line(make('label', { for: body.id, text: t('Cut') }), body), line(make('label', { for: by.id, text: t('With') }), by), line(start), said))
  else host.say(t('This takes a body or a surface, and another to cut it with.'), { bad: true })

  async function go() {
    if (body.value === by.value) return host.say(t('Take two that are not the same.'), { bad: true })
    const at = await clicked(host, t('Click the side to keep'))
    if (!at || tried.now.gone) return
    const id = Number(body.value)
    await tried.run(async () => {
      const r = await cutKeeping({ body: id, tools: [Number(by.value)], at }, io)
      return r.why ? { stands: false, text: cutSaid(r.why) } : { stands: true, text: t('The side clicked is kept.') }
    })
  }
  return { ...tried.form, enter: () => bodies.length > 1 && go(), focus: () => (bodies.length > 1 ? start : el).focus() }
}
