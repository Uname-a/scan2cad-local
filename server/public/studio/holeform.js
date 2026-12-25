// SPDX-License-Identifier: AGPL-3.0-only
// The box for a hole by its screw (PARITY.md X19): its form, its screw and its
// fit fill in the sizes, each still to be typed over; it goes where the part is
// clicked, or where the scan's holes are, read with their counterbore or
// countersink (holemaths.js). Each hole is made of the engine's own features,
// folded in the History under the screw it takes; one step of undo for all.

import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { len, tu, unitWord } from '../lengths.js'
import { focusBy } from '../windows.js'
import { line, quietly } from './closeform.js'
import { groupThese } from './history.js'
import { FITS, FORMS, featuresOf, holesOf, kindsOf, onAxis, screwsFor, sinkVolume, sizesFor, wrongIn } from './holemaths.js'
import { cutOnce, lying, now as regions, pickRegions, placesOf, regionOf } from './regions.js'
import { hasTriangles } from './scan.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { dot, unit } from './surfit.js'
import { plainly } from './tool-run.js'
import { endPick, pick, picked, viewer } from './view.js'
import { allRims, besides, endsOf, looksOut, opensAt } from './wizardmaths.js'

const FORM_WORDS = { plain: mark('Plain'), bored: mark('Counterbored'), sunk: mark('Countersunk'), tapped: mark('Tapped') }
const FIT_WORDS = { fine: mark('Close'), medium: mark('Medium'), coarse: mark('Loose') }
/** How far from where a hole should begin its face may lie, mm. */
const OFF_MM = 2

/** A hole in words, as the History names it. */
export function holeName({ form, screw, d }) {
  if (screw) return { plain: () => t('{screw} clearance hole', { screw }), bored: () => t('{screw} counterbored', { screw }), sunk: () => t('{screw} countersunk', { screw }), tapped: () => t('{screw} tapped', { screw }) }[form]()
  return { bored: () => tu('Ø{d} counterbored', { d: len(d) }), sunk: () => tu('Ø{d} countersunk', { d: len(d) }) }[form]?.() ?? tu('Ø{d} hole', { d: len(d) })
}
/** Its sizes in short. */
const sizeWords = (s) => [`Ø${len(s.d)}`, s.form === 'bored' ? `Ø${len(s.D)} × ${len(s.deep)}` : s.form === 'sunk' ? `Ø${len(s.D)} × ${num(s.angle)}°` : '', s.depth === null ? t('through') : tu('{n} deep', { n: len(s.depth) })].filter(Boolean).join(', ')

/** Where the body begins under a place, along the hole's way: the flat face there; else why not. */
async function seat({ at, dir }) {
  const from = at.map((x, k) => x - OFF_MM * dir[k])
  const r = await quietly('reverse_body_probe', { rays: [{ from, dir }] })
  if (!r.ok) throw new Error(plainly(r.error))
  const hit = r.json.rays?.[0]?.hits?.find((h) => h.way === 'enter')
  if (!hit || hit.t > 2 * OFF_MM) return { why: t('The part has no face there, or a hole already') }
  if (hit.face?.kind !== 'plane') return { why: t('The face there is not flat') }
  return { at: hit.at, dir, face: hit.face.index, body: hit.body.id }
}

/** The holes the scan has among some regions, or all of them: holemaths.js holesOf. */
async function readHoles(ids = null) {
  const list = regions.list.regions.filter((r) => ['round', 'cone'].includes(r.kind) && (!ids || ids.includes(r.id)))
  const { bounds } = session.state.scan
  const out = []
  for (const region of list) {
    const r = lying(region)
    const { P, N } = await placesOf([r.id], 600)
    if (r.out ?? looksOut(P, N, { at: r.at, dir: r.axis })) continue
    const axis = unit(r.axis)
    const at = r.at.map((x, k) => x - dot(r.at, axis) * axis[k])
    const on = onAxis(P, at, axis)
    // The flat faces that touch it end it, not one of like height elsewhere.
    const beside = new Set(region.near.map((n) => n.id))
    const caps = regions.list.regions.filter((c) => c.kind === 'flat' && beside.has(c.id)).map(lying)
    const ends = endsOf(P, axis, caps, { reach: 1 })
    const [low, high] = opensAt(ends, axis, bounds, allRims([region]))
    // A cone's radius at its ends, by its angle: the edge itself is worn round in a scan.
    const slope = r.kind === 'cone' ? on.opens * Math.tan((r.halfAngle * Math.PI) / 180) : 0
    const wide = r.kind === 'cone' ? on.r : r.r
    out.push({ ...r, axis, r: wide, rLo: wide + slope * (ends.lo - on.h), rHi: wide + slope * (ends.hi - on.h), lo: ends.lo, hi: ends.hi, openLo: low > 0, openHi: high > 0, capLo: ends.loOn, capHi: ends.hiOn })
  }
  return holesOf(out)
}

/** toolbox.js OWN. */
export function holeForm(el, host) {
  /** Rows of holes of one size: { spec, places: [{ at, dir, why? }], on }; the one whose sizes are shown. */
  let kinds = []
  let shown = null
  let gone = false
  let busy = false
  const fresh = () => ({ spec: { ...sizesFor({ form: 'plain', screw: 'M6' }) }, places: [], on: true })
  const T = session.T ?? 0.1

  const said = make('p', { class: 'cut-said', role: 'status' })
  const rows = make('div', { class: 'hl-kinds', role: 'group', 'aria-label': t('The holes to make') })
  const select = (id, list, change) => {
    const s = make('select', { id }, ...list.map(([value, text]) => make('option', { value, text })))
    s.onchange = () => change(s.value)
    return s
  }
  const form = select('hl-form', FORMS.map((f) => [f, t(FORM_WORDS[f])]), (v) => {
    const { spec } = shown
    const screw = screwsFor(v).includes(spec.screw) ? spec.screw : spec.screw === null && v !== 'tapped' ? null : 'M6'
    if (screw) resize({ form: v, screw })
    else set({ form: v, ...(v === 'bored' ? { D: Math.round(20 * spec.d) / 10, deep: spec.d } : v === 'sunk' ? { D: Math.round(20 * spec.d) / 10, angle: 90 } : {}) })
  })
  const screw = select('hl-screw', [], (v) => (v ? resize({ screw: v }) : set({ screw: null })))
  const fit = select('hl-fit', FITS.map((f) => [f, t(FIT_WORDS[f])]), (v) => resize({ fit: v }))
  const thread = make('input', { type: 'checkbox', id: 'hl-thread' })
  thread.checked = true
  const through = make('input', { type: 'checkbox', id: 'hl-through' })
  through.onchange = () => set({ depth: through.checked ? null : Math.max(2 * shown.spec.d, (shown.spec.deep ?? 0) + shown.spec.d) })
  const FIELDS = { d: ['mm', t('Hole Ø')], D: ['mm', t('Head Ø')], deep: ['mm', t('Head depth')], angle: ['°', t('Angle')], depth: ['mm', t('Depth')] }
  const inputs = {}
  const lines = Object.fromEntries(
    Object.entries(FIELDS).map(([k, [unitOf, label]]) => {
      const i = (inputs[k] = make('input', { type: 'number', id: `hl-${k}`, min: '0', step: unitOf === 'mm' ? '0.1' : '1', ...(unitOf === 'mm' ? { 'data-mm': '' } : {}) }))
      i.onchange = () => i.value.trim() !== '' && set({ [k]: Number(i.value) })
      return [k, line(make('label', { for: i.id, text: label }), i, make('span', { class: 'dim', text: unitOf === 'mm' ? unitWord() : unitOf }))]
    }),
  )
  const fitLine = line(make('label', { for: 'hl-fit', text: t('Fit') }), fit)
  const threadLine = line(make('label', { class: 'check', for: 'hl-thread' }, thread, make('span', { text: t('Cut the thread itself') })))
  const throughLine = line(make('label', { class: 'check', for: 'hl-through' }, through, make('span', { text: t('Right through') })))
  const onPart = make('button', { class: 'small', id: 'hl-part', text: t('Click the part'), title: t('Click flat faces of the part where a hole goes; Enter when done'), click: () => clickPart() })
  const onScan = make('button', { class: 'small', id: 'hl-scan', text: t('Pick on the scan'), title: t('Click the walls of holes of the scan: their sizes are read'), click: () => scan(true) })
  const all = make('button', { class: 'small', id: 'hl-all', text: t('Find them on the scan'), title: t('Looks for every hole of the scan, with its counterbore or countersink'), click: () => scan(false) })
  onScan.disabled = all.disabled = !hasTriangles()
  el.append(make('div', { class: 'cut-form hl-form' }, line(onPart, onScan, all), rows, line(make('label', { for: 'hl-form', text: t('Form') }), form), line(make('label', { for: 'hl-screw', text: t('Screw') }), screw), fitLine, lines.d, lines.D, lines.deep, lines.angle, throughLine, lines.depth, threadLine, said))

  /** The sizes of the screw, the fit and the form; the hole's own depth stays. */
  const resize = (more) => {
    const { spec } = shown
    const next = { form: spec.form, screw: spec.screw, fit: spec.fit, ...more }
    if (!screwsFor(next.form).includes(next.screw)) next.screw = 'M6'
    shown.spec = sizesFor({ ...next, depth: spec.depth })
    draw()
  }
  const set = (more) => {
    shown.spec = { ...shown.spec, ...more }
    draw()
  }

  function draw() {
    if (gone) return
    const { spec } = shown
    form.value = spec.form
    const list = screwsFor(spec.form)
    screw.replaceChildren(...(spec.form === 'tapped' ? [] : [make('option', { value: '', text: t('None: sizes of my own') })]), ...list.map((m) => make('option', { value: m, text: m })))
    screw.value = spec.screw ?? ''
    fit.value = spec.fit
    fitLine.hidden = !spec.screw || spec.form === 'tapped'
    for (const [k, i] of Object.entries(inputs)) {
      lines[k].hidden = k === 'd' ? false : k === 'depth' ? spec.depth === null : spec[k] === undefined
      if (focusBy(i) !== i) i.value = spec[k] === undefined || spec[k] === null ? '' : String(spec[k])
    }
    through.checked = spec.depth === null
    threadLine.hidden = spec.form !== 'tapped'
    rows.replaceChildren(...kinds.filter((k) => k.places.length).map(kindRow))
    drawPlaces()
    const n = wanted().length
    const none = kinds.flatMap((k) => k.places).filter((p) => p.why)
    said.textContent = busy ? t('Working it out…') : none.length ? `${tn(none.length, '{n} place is left out:', '{n} places are left out:')} ${[...new Set(none.map((p) => p.why))].join('; ')}.` : n ? '' : t('Say where: click the part, or take the holes the scan has.')
    host.sync()
  }
  function kindRow(k) {
    const tick = make('input', { type: 'checkbox', 'aria-label': t('Make these') })
    tick.checked = k.on
    tick.onchange = () => ((k.on = tick.checked), draw())
    return make(
      'div',
      { class: 'hl-kind' },
      tick,
      make('button', { class: 'small', 'aria-pressed': String(k === shown), title: t('Show its sizes, to change them'), click: () => ((shown = k), draw()) }, make('strong', { text: `${num(k.places.length)} × ${holeName(k.spec)}` }), make('span', { class: 'dim', text: sizeWords(k.spec) })),
      make('button', { class: 'small ghost', 'aria-label': t('Take these away'), title: t('Take these away'), text: '×', click: () => drop(k) }),
    )
  }
  function drop(k) {
    kinds = kinds.filter((x) => x !== k)
    if (!kinds.length) kinds = [fresh()]
    if (shown === k) [shown] = kinds
    draw()
  }
  /** Each hole's circles where it will lie, numbered. */
  function drawPlaces() {
    const [circles, marks] = [[], []]
    let n = 0
    for (const k of kinds)
      for (const p of k.places) {
        const colour = p.why ? '--bad' : k.on ? '--accent' : '--dim'
        const u = besides(p.dir)
        const v = [p.dir[1] * u[2] - p.dir[2] * u[1], p.dir[2] * u[0] - p.dir[0] * u[2], p.dir[0] * u[1] - p.dir[1] * u[0]]
        for (const d of [k.spec.d, k.spec.D].filter(Boolean)) {
          const on = (a) => p.at.map((x, i) => x + (d / 2) * (Math.cos(a) * u[i] + Math.sin(a) * v[i]) - 0.02 * p.dir[i])
          circles.push({ ends: Float32Array.from(Array.from({ length: 48 }, (_, i) => [...on((i * Math.PI) / 24), ...on(((i + 1) * Math.PI) / 24)]).flat()), colour })
        }
        marks.push({ at: p.at, text: String(++n), colour })
      }
    viewer()?.setDrawn(circles)
    viewer()?.setMarks(marks.length > 60 ? [] : marks)
  }
  const wanted = () => kinds.filter((k) => k.on).flatMap((k) => k.places.filter((p) => !p.why).map((place) => ({ spec: k.spec, place })))

  async function working(fn) {
    if (busy) return
    busy = true
    host.say('')
    for (const b of [onPart, onScan, all]) b.disabled = true
    draw()
    try {
      await fn()
    } catch (err) {
      if (!gone) host.say(err.message, { bad: true })
    }
    busy = false
    if (gone) return
    onPart.disabled = false
    onScan.disabled = all.disabled = !hasTriangles()
    draw()
  }
  async function clickPart() {
    host.say('')
    const got = await pick('face', { multiple: true, hint: t('Click flat faces where a hole goes; Enter when done') })
    host.picked()
    if (!got || gone) return
    await working(async () => {
      const places = await Promise.all([got].flat().filter((p) => p.normal).map(async (p) => {
        const place = { at: p.at.map((x) => Math.round(x * 1000) / 1000), dir: unit(p.normal).map((x) => -x + 0) }
        return { ...place, why: (await seat(place)).why }
      }))
      shown.places.push(...places)
    })
  }
  async function scan(some) {
    host.say('')
    let ids = null
    if (some) {
      const got = await pickRegions({ multiple: true, kinds: ['round', 'cone'], hint: t('Click the walls of the holes; Enter when done') }).catch((err) => (host.say(err.message, { bad: true }), null))
      host.picked()
      if (!got || gone) return
      ids = withHeads(got.map((r) => r.id))
    }
    await take(ids)
  }
  const take = (ids) => working(async () => {
    await cutOnce()
    const holes = await readHoles(ids)
    if (!holes.length) throw new Error(ids ? t('That is no hole: a hole’s wall goes most of the way round.') : t('No hole was found on the scan.'))
    for (const h of holes) h.why = (await seat(h)).why
    if (gone) return
    const found = kindsOf(holes, T).map((k) => ({ ...k, on: k.places.some((p) => !p.why) }))
    kinds = [...kinds.filter((k) => k.places.length), ...found]
    ;[shown] = found
  })
  /** A wall clicked with the round and coned walls on the same axis: the counterbore is not clicked too. */
  const withHeads = (ids) => {
    const mine = ids.map(regionOf).filter(Boolean)
    const same = (a, b) => {
      if (Math.abs(dot(a.axis, b.axis)) < 0.998) return false
      const w = b.at.map((x, k) => x - a.at[k])
      const h = dot(w, a.axis)
      return Math.hypot(...w.map((x, k) => x - h * a.axis[k])) < Math.max(0.3, 0.05 * (a.r ?? 1))
    }
    return regions.list.regions.filter((r) => ['round', 'cone'].includes(r.kind) && mine.some((m) => same(m, r))).map((r) => r.id)
  }

  /** Names not in the History yet: M6 counterbored 1, 2, … */
  function namer() {
    const had = new Set(session.state.features.map((f) => f.name))
    const many = new Map()
    for (const { spec } of wanted()) many.set(holeName(spec), (many.get(holeName(spec)) ?? 0) + 1)
    return (spec) => {
      const name = holeName(spec)
      for (let i = 1; ; i++) {
        const own = i === 1 && many.get(name) === 1 ? name : `${name} ${i}`
        const taken = [own, t('{name}, head', { name: own }), t('{name}, bore', { name: own })].some((x) => had.has(x))
        if (!taken) return had.add(own), own
      }
    }
  }
  async function add(feature) {
    const r = await call('reverse_feature_add', { feature }, { quiet: true })
    if (!r.ok) throw new Error(plainly(r.error))
    if (r.json?.result?.status === 'failed') throw new Error(plainly(r.json.result.message ?? t('The engine could not build it.')))
    return r.json.feature.id
  }
  const volume = (body) => session.state.bodies.find((b) => b.id === body)?.volume ?? 0
  /** One hole; its features' numbers. */
  async function drill({ spec, place }, name) {
    // Read again: the faces are numbered anew after every hole.
    const on = await seat(place)
    if (on.why) throw new Error(`${name}: ${on.why}.`)
    const single = spec.form === 'plain' || (spec.form === 'tapped' && !thread.checked)
    const words = { bore: single ? name : t('{name}, bore', { name }), head: t('{name}, head', { name }), thread: t('{name}, thread', { name }) }
    const list = (turned) => featuresOf(spec, on, { body: on.body, words, thread: thread.checked, turned })
    const ids = []
    for (const [i, f] of list(false).entries()) {
      const was = volume(on.body)
      ids.push(await add(f))
      if (f.mode !== 'twoDistances') continue
      // Which of its two faces the engine counts first is seen by how much went.
      const right = sinkVolume(spec)
      if (Math.abs(was - volume(on.body) - right) <= 0.03 * right) continue
      const r = await call('reverse_feature_remove', { feature: ids.pop() }, { quiet: true })
      if (!r.ok) throw new Error(plainly(r.error))
      ids.push(await add(list(true)[i]))
    }
    return { ids, name }
  }

  kinds = [fresh()]
  ;[shown] = kinds
  draw()
  const given = host.preset?.regions
  const p = host.preset?.normal ? host.preset : picked()?.kind === 'plane' ? picked() : null
  if (given?.length) take(withHeads(given))
  else if (p?.normal && p.at) {
    const place = { at: p.at.map((x) => Math.round(x * 1000) / 1000), dir: unit(p.normal).map((x) => -x + 0) }
    shown.places.push(place)
    draw()
  }
  return {
    ready: () => !busy && wanted().length > 0,
    enter: () => clickPart(),
    focus: () => onPart.focus(),
    async make() {
      const from = session.state.steps
      const list = wanted()
      const bad = list.map(({ spec }) => [spec, wrongIn(spec)]).find(([, k]) => k)
      if (bad) throw new Error(`${holeName(bad[0])}: ${{ d: t('its Ø must be more than 0'), D: t('its head must be wider than the hole'), deep: t('its head needs a depth'), angle: t('its angle must be between 10° and 170°'), depth: t('it must go deeper than its head') }[bad[1]]}.`)
      const nameFor = namer()
      const made = []
      for (const x of list) made.push(await drill(x, nameFor(x.spec)))
      return { ok: true, json: null, from, made }
    },
    dispose() {
      gone = true
      endPick(null)
      viewer()?.setDrawn([])
      viewer()?.setMarks([])
    },
  }
}

/** After they are made: each of several steps folded in the History under its own name. */
export const holesMade = ({ made }) => made.filter((m) => m.ids.length > 1).forEach((m) => groupThese(m.ids, m.name))
