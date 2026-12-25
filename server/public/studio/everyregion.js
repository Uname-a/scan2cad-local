// SPDX-License-Identifier: AGPL-3.0-only
// The wizards over every region of the scan at one press (PARITY.md X16). A
// first shape is tried several ways and the one that fits best kept; then what
// the part does not go over yet is taken, the largest first, each try built by
// the wizards themselves (wizards.js) and kept only where the engine finds the
// part to fit the scan better by it; last the rounds and bevels along the
// part's edges, where regions stand for them (edgemaths.js), one size a feature. It stops when nothing helps any more, or
// when Stop is pressed, with what holds; the regions the part does not go over
// are listed. One press of Undo takes back the lot.

import { mark, t, tn } from '../i18n.js'
import { num } from '../format.js'
import { edgeFeature, edgeTries } from './edgemaths.js'
import { firstTries, isMade, leftTo, madeOf, nextTries, offPart, shareIn, worthIt } from './everymaths.js'
import { cutOnce, kindOf, lying, nameOf, now as regions, placesOf, regionOf } from './regions.js'
import { call, joinSteps, refreshShape, session, stop } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { setPicked, viewer } from './view.js'
import { WIZARDS } from './wizards.js'

/** Tries at most, and steps: the engine's history holds 64, and one press of Undo has to reach back over them. */
const MOST_TRIES = 60
const MOST_STEPS = 48
/** A first shape that fits so much of the scan is not weighed against others. */
const ENOUGH = 0.95
/** Edges rounded or bevelled over so much of the scan make a plain box worth a try, and the box is worth its rounds from this fit on. */
const EDGED = 0.02
const BOXY = 0.3
/** Sizes tried along edges at most: the largest first, and one the kernel refuses takes seconds. */
const MOST_SIZES = 8
/** Places looked at on a region. */
const PLACES = 150
/** Regions named in the list of what is left. */
const NAMED = 12
const WORDS = { extrude: mark('Extrude'), revolve: mark('Revolve'), pipe: mark('Pipe'), loft: mark('Loft'), primitive: mark('Simple solid'), fillet: mark('Round'), chamfer: mark('Chamfer') }
const quietly = (tool, args) => call(tool, args, { quiet: true })
const percent = (v) => `${num(100 * v, 1)} %`

export function everyForm(el, host) {
  const now = { mark: null, from: 0, kept: 0, tries: 0, busy: false, gone: false, halt: false, ran: null, used: new Set() }
  const T = session.T ?? 0.1
  const halt = make('button', { class: 'small', id: 'wz-stop', text: t('Stop'), title: t('Stop here: what was made so far is kept'), click: () => ((now.halt = true), (halt.disabled = true), stop().catch(() => {})) })
  const said = make('p', { class: 'cut-said', role: 'status' })
  const steps = make('ol', { class: 'wz-steps' })
  const left = make('div', { class: 'wz-left' })
  // Every try and what came of it, for who wants to know why a region was left.
  const log = make('ol', { class: 'wz-steps' })
  const all = make('details', { hidden: true }, make('summary', { text: t('What was tried') }), log)
  el.append(make('div', { class: 'cut-form wz-form' }, make('div', { class: 'cut-line' }, make('span', { class: 'wz-names', text: t('Every region of the scan') }), halt), steps, said, left, all))

  const checkpoint = async () => (await quietly('history_checkpoint')).json?.checkpoint ?? null
  async function backTo(mark, depth) {
    if (session.state.steps <= depth) return
    const r = await quietly('history_restore', { checkpoint: mark })
    if (!r.ok) throw new Error(plainly(r.error))
  }
  const over = () => now.halt || now.gone || Boolean(session.ended)
  const fits = async () => (session.state.bodies.length ? shareIn((await quietly('reverse_body_compare', { range: T, tolerance: T, detail: 'score' })).json) : 0)
  const wordOf = (x) => t('{wizard}: {regions}', { wizard: t(WORDS[x.which]), regions: x.ids.length > 4 ? tn(x.ids.length, '{n} region', '{n} regions') : x.ids.map((id) => nameOf(regionOf(id))).join(', ') })

  /** One try built by its wizard: how much of the scan then fits, or null where it does not build. */
  async function tried(x) {
    now.tries++
    said.textContent = t('Trying {what}', { what: wordOf(x) })
    const note = (came) => log.append(make('li', { text: `${wordOf(x)}: ${came}` }))
    try {
      const list = x.ids.map(regionOf)
      const r = x.which === 'pipe' ? lying(list[0]) : null
      if (x.mids) await alongEdges(x)
      else await WIZARDS[x.which].build(list, { tolerance: T }, r ? { start: r.at, dir: r.axis } : null)
      const failed = session.state.features.find((f) => f.status === 'failed')
      if (failed) throw new Error(plainly(failed.message ?? t('The engine could not build it.')))
      const share = await fits()
      note(percent(share))
      return share
    } catch (err) {
      note(err.message)
      return null
    }
  }
  async function alongEdges(x) {
    const r = await quietly('reverse_feature_add', { feature: edgeFeature(x) })
    if (!r.ok) throw new Error(plainly(r.error))
  }
  /** A try taken: the view brought up to it, and a line for it. */
  async function keep(x, share) {
    now.kept++
    for (const id of x.ids) now.used.add(id)
    steps.append(make('li', { text: t('{what}: {share} of the scan fits', { what: wordOf(x), share: percent(share) }) }))
    await host.shape()
  }

  /** The regions the part does not go over yet, as they lie. */
  async function missing(places) {
    const surface = viewer()?.surface()
    if (!surface || !session.state.bodies.length) return regions.list.regions.map(lying)
    const off = offPart(surface, 4 * T)
    return regions.list.regions.filter((r) => !isMade(madeOf(places.get(r.id), off, T))).map(lying)
  }

  /**
   * A box from the largest flat face, with the rounds and bevels along its edges: the way it is drawn by hand, where an
   * outline with the rounds in it lets no round run past them. How much of the scan then fits, kept as it stands, or null.
   */
  async function boxed(every, places) {
    const top = every.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)[0]
    if (!top) return null
    const x = { which: 'primitive', ids: [top.id], area: top.area }
    const share = await tried(x)
    if (share === null || share < BOXY || over()) return null
    now.share = share
    await keep(x, share)
    await edges(places)
    return now.kept > 1 ? now.share : null
  }

  async function first(every, places, whole) {
    let best = null
    const mark = await checkpoint()
    const depth = session.state.steps
    const edged = every.filter((r) => ['round', 'chamfer'].includes(leftTo(r, true))).reduce((s, r) => s + r.area, 0) > EDGED * whole
    for (const x of firstTries(every, regions.list.runs)) {
      // Loft goes over anything a little: only where nothing else does.
      if (over() || (x.which === 'loft' && best?.share > 0.5)) break
      const share = await tried(x)
      if (share >= ENOUGH && !edged && !over()) {
        now.share = share
        return keep(x, share)
      }
      await backTo(mark, depth)
      if (share !== null && share > (best?.share ?? 0.05)) best = { x, share }
    }
    if (edged && !over()) {
      const share = await boxed(every, places)
      if (share !== null && share >= (best?.share ?? 0)) return
      await backTo(mark, depth)
      Object.assign(now, { kept: 0, used: new Set() })
      steps.replaceChildren()
    }
    if (!best || now.gone) return
    // Stopped among them, the best so far stands.
    now.share = (await tried(best.x)) ?? 0
    if (!session.state.bodies.length) return void (await backTo(mark, depth))
    await keep(best.x, now.share)
  }

  async function rest(places, whole) {
    let failed = new Set()
    let since = 0
    let again = false
    while (!over()) {
      const open = await missing(places)
      const list = nextTries(open, regions.list.runs).filter((x) => !failed.has(x.key))
      let took = false
      for (const x of list) {
        if (over()) break
        if (now.tries >= MOST_TRIES || session.state.steps - now.from > MOST_STEPS) return t('It stopped at {n} tries: what is left takes a hand.', { n: now.tries })
        const mark = await checkpoint()
        const depth = session.state.steps
        const share = await tried(x)
        if (share !== null && !now.halt && worthIt(now.share, share, x.area / whole)) {
          now.share = share
          since++
          took = true
          await keep(x, share)
          break
        }
        await backTo(mark, depth)
        failed.add(x.key)
      }
      if (took) continue
      // What did not build before may, on what was made since: once more.
      if (again || !since || !failed.size || over()) break
      again = true
      failed = new Set()
    }
    return ''
  }

  /** Rounds and bevels along the part's sharp edges, where a region of the scan is one: read once, one size at a time. */
  async function edges(places) {
    const left = (await missing(places)).map((r) => ({ id: r.id, area: r.area, why: leftTo(r, true), P: places.get(r.id) })).filter((r) => r.why === 'round' || r.why === 'chamfer')
    if (!left.length || over()) return
    said.textContent = t('Reading the rounded edges off the scan…')
    const read = []
    for (const body of session.state.bodies)
      for (const [which, shape, why] of [['fillet', 'round', 'round'], ['chamfer', 'chamfer', 'chamfer']]) {
        if (over() || !left.some((r) => r.why === why)) continue
        const { json } = await quietly('reverse_body_fillet_read', { body: body.id, edges: [{ sharp: true }], shape })
        read.push({ body: body.id, which, edges: json?.edges ?? [] })
      }
    const done = new Set()
    for (const x of edgeTries(read, left).slice(0, MOST_SIZES)) {
      // A region has one size: what is read along its other edges is another's.
      if (x.ids.every((id) => done.has(id))) continue
      if (over() || session.state.steps - now.from > MOST_STEPS) return
      const mark = await checkpoint()
      const depth = session.state.steps
      const share = await tried(x)
      // A round is a sliver of the scan: that the part fits better by it by more than chance is enough.
      if (share !== null && !now.halt && worthIt(now.share, share, 0)) {
        now.share = share
        for (const id of x.ids) done.add(id)
        await keep(x, share)
      } else await backTo(mark, depth)
    }
  }

  async function run() {
    now.busy = true
    host.sync()
    let word = ''
    try {
      said.textContent = t('Cutting the scan into regions…')
      await cutOnce()
      now.mark = await checkpoint()
      now.from = session.state.steps
      const every = regions.list.regions.map(lying)
      const whole = every.reduce((s, r) => s + r.area, 0)
      const places = new Map()
      for (const r of every) if (!over()) places.set(r.id, (await placesOf([r.id], PLACES)).P)
      now.share = await fits()
      if (!session.state.bodies.length) await first(every, places, whole)
      if (session.state.bodies.length && !over()) word = await rest(places, whole)
      if (session.state.bodies.length && !over()) await edges(places)
      if (now.gone) return
      // At once, not first with Keep: Undo may be pressed before that is done.
      joinSteps(now.from, session.state.steps)
      const open = await missing(places)
      if (now.kept || (session.state.bodies.length && !now.halt)) told(open, whole)
      if (!now.kept) said.textContent = now.halt ? t('Stopped: nothing was made.') : !open.length ? t('Nothing was made: there is nothing left to make.') : t('Nothing could be made of these regions: no try fitted the scan better. Take them one at a time with the wizards.')
      if (now.kept) said.textContent = [now.halt ? t('Stopped.') : '', word, tn(now.kept, '{n} feature kept of {tries} tried, {share} of the scan within the tolerance.', '{n} features kept of {tries} tried, {share} of the scan within the tolerance.', { tries: now.tries, share: percent(now.share) })].filter(Boolean).join(' ')
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
    } finally {
      now.busy = false
      halt.hidden = true
      all.hidden = !now.tries
      if (!now.gone) host.sync()
    }
  }

  /** The regions the part does not go over, those left to other tools said apart. */
  function told(open, whole) {
    if (!open.length) return left.replaceChildren(make('p', { text: t('The part goes over every region.') }))
    const share = (list) => percent(list.reduce((s, r) => s + r.area, 0) / whole)
    const of = (why) => open.filter((r) => leftTo(r, true) === why).sort((a, b) => b.area - a.area)
    const names = (list) => [...list.slice(0, NAMED).map((r) => make('button', { class: 'small', text: `${nameOf(r)} (${kindOf(r)})`, click: () => setPicked({ type: 'region', id: r.id, ids: [r.id], name: nameOf(r), kind: r.kind }) })), list.length > NAMED ? make('span', { class: 'dim', text: t('and {n} more', { n: list.length - NAMED }) }) : null]
    const line = (list, text) => (list.length ? make('div', { class: 'cut-line wrap' }, make('span', { text }), ...names(list)) : null)
    left.replaceChildren(
      ...[
        make('p', { text: tn(open.length, 'The part does not go over {n} region, {share} of the scan:', 'The part does not go over {n} regions, {share} of the scan:', { share: share(open) }) }),
        line(of('round'), t('Rounded edges, for Round:')),
        line(of('chamfer'), t('Chamfers, for Chamfer:')),
        line(of('free'), t('Free surfaces:')),
        line(of(null).filter((r) => !now.used.has(r.id)), t('Nothing the wizards made of these fitted better:')),
        line(of(null).filter((r) => now.used.has(r.id)), t('Something was made of these, and does not reach them:')),
      ].filter(Boolean),
    )
  }

  now.ran = run()
  return {
    ready: () => !now.busy && now.kept > 0,
    enter: () => {},
    make: async () => ({ ok: true, json: null, from: now.from }),
    async undo() {
      now.gone = true
      if (now.busy) await stop().catch(() => {})
      await now.ran
      if (!now.mark || session.ended || session.state.steps <= now.from) return true
      await backTo(now.mark, now.from)
      await refreshShape()
      return true
    },
    focus: () => halt.focus(),
    handle: () => {},
    dispose() {
      now.gone = true
    },
  }
}
