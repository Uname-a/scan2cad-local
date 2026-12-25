// SPDX-License-Identifier: AGPL-3.0-only
// The boxes of the Mesh tab (PARITY.md X34, X35): each edit of the scan's mesh
// with its sizes, all of them sent each time (src/studiomesh.js), what of the
// scan it is of by the selection made with the tab's own tools, and what came
// of it in numbers. The scan as opened is kept: the tab's strip and the
// accuracy dock say which of the two the part is measured against
// (againstRow), and switch.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { areaNum, len, tu, unitWord } from '../lengths.js'
import { ask, fail, notify } from '../ui.js'
import { line, quietly } from './closeform.js'
import { frameAt, reachAlong } from './cutmaths.js'
import { choose, chosenLine, now, redrawn, verticesOf } from './regions.js'
import { held, setHeld } from './regiontools.js'
import { cutAt, scanNow, scanWhole } from './scan.js'
import { meshEdit, measureAgainst, on, session } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, pick, picking, viewer } from './view.js'

/** Every one of the selection's vertices: an edit takes no share of them. */
const ALL = 1e9
/** Triangles drawn of what an edit would change, at most: an outline each. */
const MOST_DRAWN = 4000
/** A stroke of the brush that took longer than this, s, says why. */
const SLOW_S = 4
/** An even remesh to more triangles than this is one to be warned of: over a minute. */
const MANY = 200000
/** What is not said is left to the engine: a size of nought. */
const given = (v) => (v > 0 ? v : null)

// ---- the sizes a box begins with

const two = (v) => Number(v.toPrecision(2))
/** The scan's size across and its triangles' mean edge, mm. */
function measures() {
  const b = session.state.scan.bounds
  const P = scanNow().geometry.getAttribute('position').array
  const step = 9 * Math.max(1, Math.floor(P.length / 9 / 3000))
  let [sum, n] = [0, 0]
  for (let i = 0; i + 9 <= P.length; i += step) {
    for (const [a, c] of [[0, 3], [3, 6], [6, 0]]) sum += Math.hypot(P[i + a] - P[i + c], P[i + a + 1] - P[i + c + 1], P[i + a + 2] - P[i + c + 2])
    n += 3
  }
  return { size: Math.hypot(...b.max.map((v, i) => v - b.min[i])), edge: sum / n, count: P.length / 9, T: session.T ?? 0.1 }
}

// ---- each edit

const PLANES = [['XY', () => t('Level: XY')], ['XZ', () => t('Upright: XZ')], ['YZ', () => t('Upright: YZ')]]
const WORLD = { XY: 'z', XZ: 'y', YZ: 'x' }
const flats = () => (session.state?.elements ?? []).filter((e) => e.kind === 'plane' && e.fit)
const planeRows = (k, { middle }) => [
  k.choice('plane', t('Plane'), [...PLANES.map(([v, w]) => [v, w()]), ...flats().map((e) => [`e${e.id}`, e.name])]),
  k.mm('offset', t('Distance'), middle, { any: true, title: t('Along the plane’s own direction, from the zero point or the fitted plane') }),
]
const planeOf = (v) => ({ plane: v.plane.startsWith('e') ? Number(v.plane.slice(1)) : v.plane, offset: v.offset })
const partedSaid = (r) => [tn(r.pieces.length, 'Parted into {n} piece', 'Parted into {n} pieces'), r.pieces.slice(0, 4).map((p) => `${areaNum(p.area, 1)} ${unitWord('mm²')}${p.kept ? '' : ` (${t('taken off')})`}`).join(', ') + (r.pieces.length > 4 ? `, ${tn(r.pieces.length - 4, 'and {n} smaller', 'and {n} smaller')}` : '')].join(': ') + '.'

/**
 * By the edit's name (src/studiomesh.js MESH_EDITS): rows(k, m) its fields, k the box's kit, m the scan's measures; of:
 * 'must' or 'may', it is of the selection; sides: of two; args(v): the fields as the server takes them; can(v): whether
 * they are enough; said(json, v): what came of it. looks: it can be looked at first; heavy(v, m):
 * what is said of it beforehand where it would take long.
 */
const FORMS = {
  fill: {
    rows: (k, { size }) => [
      k.mm('size', t('Holes up to'), two(size / 8), { title: t('A hole wider across than this is left open') }),
      k.choice('patch', t('Patch'), [['tangent', t('As the surface round it lies')], ['curved', t('Curved on from its edge')], ['flat', t('Tight across')]]),
      k.place('at', t('Only the hole I click'), t('Click the scan beside the hole')),
    ],
    args: ({ size, patch, at }) => ({ size, patch, ...(at ? { at } : {}) }),
    said: ({ report: r }) => [tn(r.filled, '{n} hole filled', '{n} holes filled'), tn(r.triangles, 'with {n} triangle', 'with {n} triangles'), r.left ? tn(r.left, '{n} wider one left open', '{n} wider ones left open') : ''].filter(Boolean).join(', ') + '.',
    async first(v) {
      const r = await quietly('mesh_fill_holes_preview', { size: v.size })
      if (!r.ok) return ''
      const { rims, fill, list = [] } = r.json
      if (!rims) return t('The scan has no open edge.')
      return [tn(rims, '{n} open edge', '{n} open edges'), tn(fill, '{n} of them a hole so small', '{n} of them holes so small'), tu('the widest {mm} mm across', { mm: len(Math.max(...list.map((h) => h.across)), 1) })].join(', ') + '.'
    },
  },
  repair: {
    rows: (k, { edge }) => [k.mm('size', t('Small holes up to'), two(edge * 4), { title: t('Holes no wider than this are closed too; for larger ones there is Fill holes') })],
    said: ({ report: r }) => {
      const all = (c) => Object.entries(c).reduce((s, [k, n]) => s + (k === 'smallPieces' ? 0 : n), 0)
      return [tn(all(r.before), '{n} fault found', '{n} faults found'), all(r.after) ? tn(all(r.after), '{n} left', '{n} left') : t('none left')].join(', ') + '.'
    },
  },
  islands: { rows: (k, { size }) => [k.mm('size', t('Pieces up to'), two(size / 20), { title: t('A loose piece smaller than this is taken away, measured corner to corner of the box round it: for a ball that is 1.7 times its width') })], said: ({ report: r, edit }) => tn(r?.islands ?? edit?.islands ?? 0, '{n} loose piece taken away.', '{n} loose pieces taken away.') },
  flip: { of: 'may', whole: () => t('Nothing is selected: the whole mesh is turned over.'), rows: () => [], said: ({ report: r }) => tn(r.triangles, '{n} triangle turned over.', '{n} triangles turned over.') },
  delete: { of: 'must', rows: () => [], said: ({ report: r }) => tn(r.triangles, '{n} triangle deleted. The place is open now: Fill holes closes it.', '{n} triangles deleted. The place is open now: Fill holes closes it.') },
  smooth: { of: 'may', whole: () => t('Nothing is selected: the whole mesh is smoothed.'), rows: (k, m) => smoothRows(k, m), said: (j) => movedSaid(j) },
  reduce: {
    rows: (k, { T, count }) => [k.mm('tolerance', t('Within'), two(T / 4), { title: t('How far the lighter mesh may stray from the one now') }), k.count('maxTriangles', t('Triangles at most'), Math.max(4, Math.round(count / 2)))],
    said: ({ reduced: r }) => [t('{from} triangles, now {to}', { from: num(r.fromTriangles, 0), to: num(r.triangles, 0) }), tu('{mm} mm off at most', { mm: len(r.max, 3) }), r.held === false ? t('more than was asked: allow more triangles') : ''].filter(Boolean).join(', ') + '.',
  },
  cut: {
    rows: (k, m) => [...planeRows(k, m), k.choice('keep', t('Keep'), [['plus', t('What lies above it')], ['minus', t('What lies below it')]]), k.tick('cap', t('Close it flat there'), true)],
    args: (v) => ({ ...planeOf(v), keep: v.keep, cap: v.cap }),
    plane: true,
    said: ({ report: r }) => [tn(r.removed, '{n} triangle cut off', '{n} triangles cut off'), r.open ? t('the cut stays open where the scan is') : r.capped ? t('closed flat') : ''].filter(Boolean).join(', ') + '.',
  },
  defeature: {
    of: 'must',
    looks: true,
    rows: (k) => [k.mm('margin', t('Wider by'), 0, { none: true, title: t('Takes so much round the selection with it: for an edge the scanner rounded') })],
    args: ({ margin }) => ({ margin: given(margin) }),
    said: ({ report: r }) => [tn(r.removed, '{n} triangle taken off', '{n} triangles taken off'), tu('it stood {mm} mm off the surface laid there', { mm: len(r.stood, 2) })].join(', ') + '.',
  },
  remesh: {
    looks: true,
    // Laid by its size over the same surface: 300,000 took a minute and a half, and it grows with their number.
    heavy({ size }, { edge, count }) {
      const n = size ? count * (edge / size) ** 2 : 0
      return n > MANY ? t('About {n} triangles: that takes minutes. Give a larger size, or Reduce the scan first.', { n: num(two(n), 0) }) : ''
    },
    rows: (k, { edge }) => [k.mm('size', t('Triangles of'), two(edge)), k.tick('keep', t('Keep its edges'), true), k.number('edgesDeg', t('Edges over'), 30, { unit: '°', min: '1', max: '180', title: t('Where the surface turns by more than this it is an edge') })],
    args: ({ size, keep, edgesDeg }) => ({ size, edgesDeg: keep ? edgesDeg : 'none' }),
    can: (v) => !v.keep || v.edgesDeg > 0,
    said: ({ report: r }) => [t('{from} triangles, now {to}', { from: num(r.trianglesBefore, 0), to: num(r.triangles, 0) }), tu('edges {mean} mm in the mean, {least} to {most}', { mean: len(r.meanEdge, 2), least: len(r.shortest, 2), most: len(r.longest, 2) }), tu('{mm} mm off the old surface at most', { mm: len(r.maxOff, 3) })].join(', ') + '.',
  },
  sharpen: {
    looks: true,
    sides: true,
    rows: (k) => [k.mm('reach', t('Reach'), 0, { none: true, title: t('How far from the edge points are moved. 0: as far as the rounding goes') })],
    args: ({ reach }) => ({ reach: given(reach) }),
    said: ({ report: r }) => [tu('An edge {mm} mm long at {deg}°', { mm: len(r.length, 1), deg: num(r.turnDeg, 2) }), tu('the scan’s stood {mm} mm off it', { mm: len(r.stood, 2) }), tu('no point moved over {mm} mm', { mm: len(r.maxMove, 2) })].join(', ') + '.',
  },
  rim: {
    looks: true,
    rows: (k, { edge }) => [
      k.place('rim', t('The open edge'), t('Click the scan at the open edge')),
      k.choice('to', t('Make it'), [['circle', t('A circle')], ['smooth', t('Smooth')], ['line', t('Straight, between two places')], ['extend', t('Go on further')]]),
      k.mm('diameter', t('Diameter'), 0, { none: true, title: t('0: the circle that fits it'), when: (v) => v.to === 'circle' }),
      k.mm('size', t('Wiggles up to'), two(edge * 12), { when: (v) => v.to === 'smooth' }),
      k.mm('distance', t('Further by'), two(edge * 5), { when: (v) => v.to === 'extend' }),
      k.place('from', t('From'), t('Click the scan at the open edge, where the stretch begins'), { when: (v) => v.to === 'line' }),
      k.place('until', t('To'), t('Click the scan at the open edge, where the stretch ends'), { when: (v) => v.to === 'line' }),
    ],
    args: ({ rim, to, diameter, size, distance, from, until }) => ({ rim, to, ...{ circle: { diameter: given(diameter) }, smooth: { size }, extend: { distance }, line: { between: [from, until] } }[to] }),
    can: (v) => Boolean(v.rim) && (v.to !== 'line' || Boolean(v.from && v.until)),
    said: ({ report: r }) => [
      r.to === 'circle' ? tu('A circle of Ø {mm} mm', { mm: len(r.circle.diameter, 2) }) : { smooth: t('Smoothed'), line: t('Straight now'), extend: tu('Gone on by {mm} mm', { mm: len(r.max, 2) }) }[r.to],
      r.to === 'extend' ? '' : tu('the old edge stood {rms} mm off it in the mean, {max} mm at most', { rms: len(r.rms, 2), max: len(r.max, 2) }),
      tu('{from} mm long before, now {to} mm', { from: len(r.lengthBefore, 1), to: len(r.length, 1) }),
    ].filter(Boolean).join(', ') + '.',
  },
  split: {
    looks: true,
    rows: (k, m) => [
      k.choice('by', t('Along'), [['plane', t('A plane')], ['curve', t('A line I click on the scan')]]),
      ...planeRows(k, m).map((r) => k.when(r, (v) => v.by === 'plane')),
      k.places('curve', t('The line'), t('Click along the line on the scan, Enter when done'), { when: (v) => v.by === 'curve' }),
      k.tick('closed', t('Back to where it began'), true, { when: (v) => v.by === 'curve' }),
      k.place('keep', t('Keep only one piece'), t('Click the piece to keep')),
    ],
    args: (v) => ({ ...(v.by === 'plane' ? planeOf(v) : { curve: v.curve, closed: v.closed }), ...(v.keep ? { keep: v.keep } : {}) }),
    can: (v) => v.by === 'plane' || v.curve?.length >= 2,
    plane: true,
    said: ({ report: r }) => partedSaid(r),
  },
}
function smoothRows(k, { edge, T }) {
  return [k.mm('size', t('Bumps up to'), two(edge * 6), { title: t('What is smaller across than this goes; the shape larger than it stays') }), k.mm('limit', t('Moved at most'), two(T * 5), { title: t('No point of the scan moves further') }), k.tick('keepEdges', t('Keep sharp edges'), true, { title: t('Leave it ticked near an edge: without it the faces beside are smoothed as one with this one, and pulled out of shape, more with each time') })]
}
/** So much of a place painted or selected left as on a sharp edge is worth a word. */
const HELD_SHARE = 0.05
const movedSaid = ({ report: r }) => [tu('Smoothed: moved {max} mm at most, {rms} mm in the mean.', { max: len(r.maxMove, 3), rms: len(r.rmsMove, 3) }), r.region && r.held > HELD_SHARE * (r.held + r.moved) ? tn(r.held, '{n} point was left where it was, as on a sharp edge. If there is no edge, make “Bumps up to” about as wide as the dent.', '{n} points were left where they were, as on a sharp edge. If there is no edge, make “Bumps up to” about as wide as the dent.') : ''].filter(Boolean).join(' ')

/** Names of the edits with a box here: each `mesh-…` action of the ribbon's. */
export const MESH_FORMS = Object.keys(FORMS)

/** The fields of a box: each row { el, value? }, value() → { key: what it holds }. changed: called after each. */
function kit(changed, host) {
  const row = (el, value = null, when = null) => ({ el, value, when })
  const number = (key, label, v, { unit = '', min = '0', title = '', when = null, any = false, none = false, ...more } = {}) => {
    const input = make('input', { type: 'number', id: `ms-${key}`, value: String(v), step: 'any', title, ...(any ? {} : { min }), ...more })
    input.oninput = changed
    // Not a number, or nought where there has to be a size: null, and the box waits.
    const read = () => (input.value === '' || !(any ? Number.isFinite(Number(input.value)) : none ? Number(input.value) >= 0 : Number(input.value) > 0) ? null : Number(input.value))
    return row(line(make('label', { for: input.id, text: label, title }), input, unit ? make('span', { class: 'dim', text: unit }) : null), () => ({ [key]: read() }), when)
  }
  const asked = async (button, hint, multiple = false) => {
    if (picking()) endPick(null)
    held.tool = null
    const got = await pick('point', { hint, multiple })
    host.picked()
    button.focus({ preventScroll: true })
    return got
  }
  const kitNow = {
    number,
    mm: (key, label, v, more) => number(key, label, v, { unit: unitWord(), 'data-mm': '', ...more }),
    count: (key, label, v) => number(key, label, v, { min: '4' }),
    when: (r, when) => ({ ...r, when }),
    choice(key, label, list) {
      const s = make('select', { id: `ms-${key}` }, ...list.map(([value, text]) => make('option', { value, text })))
      s.onchange = changed
      return row(line(make('label', { for: s.id, text: label }), s), () => ({ [key]: s.value }))
    },
    tick(key, label, on, { when = null, title = '' } = {}) {
      const i = make('input', { type: 'checkbox', id: `ms-${key}` })
      i.checked = on
      i.onchange = changed
      return row(make('label', { class: 'cut-tick small', title }, i, make('span', { text: label })), () => ({ [key]: i.checked }), when)
    },
    place(key, label, hint, { when = null } = {}) {
      let at = null
      const says = make('span', { class: 'dim small' })
      const b = make('button', { class: 'small', id: `ms-${key}`, text: label, click: async () => {
        const got = await asked(b, hint)
        at = got?.point ?? null
        says.textContent = at ? at.map((v) => len(Math.abs(v) < 0.05 ? 0 : v, 1)).join(', ') : ''
        changed()
      } })
      return row(line(b, says), () => ({ [key]: at }), when)
    },
    places(key, label, hint, { when = null } = {}) {
      let list = null
      const says = make('span', { class: 'dim small' })
      const b = make('button', { class: 'small', id: `ms-${key}`, text: label, click: async () => {
        const got = await asked(b, hint, true)
        list = got?.length ? got.map((p) => p.point) : null
        says.textContent = list ? tn(list.length, '{n} place', '{n} places') : ''
        changed()
      } })
      return row(line(b, says), () => ({ [key]: list }), when)
    },
  }
  return kitNow
}

/** The box of an edit (toolbox.js OWN). */
export const meshForm = (what) => (el, host) => {
  const form = FORMS[what]
  const its = { rows: null, gone: false, busy: false, sides: { a: null, b: null }, drawn: [], turn: 0 }
  const said = make('p', { class: 'cut-said small', role: 'status' })
  const chosen = make('p', { class: 'cut-said small', id: 'ms-chosen', role: 'status' })
  const body = make('div', { class: 'cut-form ms-form' })
  el.append(body)
  const value = () => Object.assign({}, ...(its.rows ?? []).map((r) => r.value?.() ?? {}))
  const v = () => value()
  const shown = (r, held) => !r.when || r.when(held)
  /** Every size asked for is there. */
  const whole = () => {
    const held = v()
    return its.rows.filter((r) => shown(r, held)).every((r) => Object.values(r.value?.() ?? {}).every((x) => x !== null || r.el.querySelector('button')))
  }
  const ready = () => Boolean(its.rows) && !its.busy && whole() && (form.of !== 'must' || now.chosen.count > 0) && (!form.sides || Boolean(its.sides.a && its.sides.b)) && (form.can?.(v()) ?? true)

  function selection() {
    if (form.sides) return void (chosen.textContent = now.chosen.count ? chosenLine() : t('Select the face on one side of the edge, press its button, then the other.'))
    if (form.heavy) chosen.textContent = form.heavy(v(), its.measures)
    if (form.of) chosen.textContent = now.chosen.count ? chosenLine() : form.of === 'must' ? t('Select it on the scan first, with the tools of this tab.') : form.whole()
  }
  function changed() {
    if (its.gone || !its.rows) return
    const held = v()
    for (const r of its.rows) r.el.hidden = !shown(r, held)
    // Another plane: through the middle of the scan, or on the plane fitted.
    if (form.plane && its.plane !== held.plane) {
      if (its.plane) body.querySelector('#ms-offset').value = held.plane.startsWith('e') ? '0' : middleAlong(held.plane)
      its.plane = held.plane
    }
    selection()
    show()
    host.sync()
  }
  /** The plane and its cut through the scan, in the view. */
  async function show(more = null) {
    const mine = ++its.turn
    const held = v()
    const items = []
    if (form.plane && held.plane && held.by !== 'curve' && held.offset !== null) {
      const own = flats().find((e) => held.plane === `e${e.id}`)
      const f = own ? { origin: own.fit.center.map((c, i) => c + held.offset * own.fit.normal[i]), normal: own.fit.normal } : null
      const w = own ? null : axisFrame(held.plane, held.offset)
      const { origin, normal } = f ?? w
      const ends = await cutAt({ origin, normal })
      if (its.gone || mine !== its.turn) return
      if (w) items.push({ points: border(w), colour: '--hint-sym' })
      items.push({ ends, colour: '--measure' })
    }
    if (held.curve?.length && held.by === 'curve') items.push({ points: held.closed ? [...held.curve, held.curve[0]] : held.curve, colour: '--measure' })
    viewer()?.setDrawn([...items, ...(more ?? [])])
  }

  async function args() {
    const held = v()
    const all = form.args ? form.args(held) : held
    if (form.sides) return { ...all, ...its.sides }
    return form.of && now.chosen.count ? { ...all, vertices: await verticesOf(null, ALL) } : all
  }
  const run = async (more = {}) => meshEdit({ edit: what, given: await args(), of: scanNow().n, ...more })

  const look = form.looks
    ? make('button', { class: 'small', id: 'ms-look', text: t('Look first'), title: t('Shows in the view what it would change; nothing is changed yet'), click: async () => {
      if (!ready()) return
      its.busy = true
      host.sync()
      host.say(t('Working…'))
      try {
        const r = await run({ preview: true })
        if (its.gone) return
        host.say(r.ok ? form.said(r.json, v()) : plainly(r.error), r.ok ? {} : { bad: true })
        await show(r.ok ? outlines(r.json.changed?.positions) : null)
      } catch (err) {
        host.say(err.message, { bad: true })
      } finally {
        its.busy = false
        host.sync()
      }
    } })
    : null

  const side = (key, label) => {
    const says = make('span', { class: 'dim small', text: '–' })
    const b = make('button', { class: 'small', id: `ms-side-${key}`, text: label, title: t('Takes what is selected on the scan'), click: async () => {
      if (!now.chosen.count) return host.say(t('Nothing is selected there: select triangles of the scan first.'), { bad: true })
      host.say('')
      // A flood goes on into the rounding, which is of neither side.
      its.sides[key] = await verticesOf(null, ALL, true).catch(fail)
      says.textContent = chosenLine()
      // The other side is selected from nothing.
      await choose({ kind: 'none' }).catch(fail)
      changed()
    } })
    return line(b, says)
  }

  const off = on('regions', () => (its.gone ? undefined : (selection(), host.sync())))
  // The scan's own triangles are what is selected and what the sizes begin from.
  const begun = (async () => {
    said.textContent = t('Reading the scan…')
    body.append(said)
    const got = await scanWhole()
    if (its.gone) return
    if (!got) return void (said.textContent = t('This scan came as points: it has no mesh to edit.'))
    its.measures = measures()
    its.rows = form.rows(kit(changed, host), { ...its.measures, middle: middleAlong('XY') })
    body.replaceChildren(...(form.of || form.sides || form.heavy ? [chosen] : []), ...(form.sides ? [side('a', t('One side')), side('b', t('The other side'))] : []), ...its.rows.map((r) => r.el), ...(look ? [look] : []), said)
    said.textContent = ''
    changed()
    if (form.first) said.textContent = await form.first(v()).catch(() => '')
  })().catch((err) => host.say(err.message, { bad: true }))

  return {
    ready,
    enter: () => {},
    async make() {
      await begun
      const r = await run()
      return { ok: r.ok, error: r.error, json: r.json, said: r.ok ? form.said(r.json, v()) : '' }
    },
    focus: () => begun.then(() => its.gone || body.querySelector('input:not([type=checkbox]), select, button')?.focus({ preventScroll: true })),
    dispose() {
      its.gone = true
      off()
      if (picking()) endPick(null)
      viewer()?.setDrawn([])
    },
  }
}

/** The scan's middle along a coordinate plane's direction, mm. */
function middleAlong(name) {
  const { min, max } = session.state.scan.bounds
  const k = 'xyz'.indexOf(WORLD[name])
  return Number(((min[k] + max[k]) / 2).toFixed(2))
}
/** A coordinate plane at a distance, its two ways on it. */
function axisFrame(name, offset) {
  const k = 'xyz'.indexOf(WORLD[name])
  const e = (i) => [0, 1, 2].map((j) => Number(j === i))
  return frameAt({ origin: [0, 0, 0], basisU: e((k + 1) % 3), basisV: e((k + 2) % 3), normal: e(k) }, { at: offset })
}
function border(f) {
  const b = session.state.scan.bounds
  const [us, vs] = [f.basisU, f.basisV].map((d) => reachAlong(b, f.origin, d))
  const m = 0.06 * Math.max(us.most - us.least, vs.most - vs.least)
  const at = (u, w) => f.origin.map((o, i) => o + u * f.basisU[i] + w * f.basisV[i])
  const [u0, u1, v0, v1] = [us.least - m, us.most + m, vs.least - m, vs.most + m]
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), at(u0, v0)]
}
/** The triangles an edit would lay, as lines: { ends }, six numbers an edge. */
function outlines(P) {
  if (!P?.length || P.length > 9 * MOST_DRAWN) return []
  const ends = new Float32Array(2 * P.length)
  for (let i = 0; i < P.length; i += 9) for (let e = 0; e < 3; e++) for (let k = 0; k < 3; k++) {
    ends[2 * i + 6 * e + k] = P[i + 3 * e + k]
    ends[2 * i + 6 * e + 3 + k] = P[i + 3 * ((e + 1) % 3) + k]
  }
  return [{ ends, colour: '--accent' }]
}

/** The smooth brush's box (toolbox.js OWN): what is painted is smoothed as the button is let go, a step each stroke; Cancel takes them all back. */
export function brushForm(el, host) {
  const its = { rows: null, gone: false, busy: false, strokes: 0, mark: null }
  const said = make('p', { class: 'cut-said small', role: 'status' })
  const body = make('div', { class: 'cut-form ms-form' })
  el.append(body)
  const v = () => Object.assign({}, ...(its.rows ?? []).map((r) => r.value()))
  /** One stroke at a time: one begun meanwhile is said to wait, not lost without a word. */
  function may() {
    if (!its.busy && !session.busy) return true
    host.say(t('Wait: the stroke before this one is still being smoothed.'), { warn: true })
    return false
  }
  async function stroke() {
    if (its.gone || its.busy || !now.chosen.count) return
    const { size, limit, keepEdges } = v()
    if (size === null || limit === null) return host.say(t('Say how large the bumps are and how far a point may move first.'), { bad: true })
    its.busy = true
    host.sync()
    host.say(t('Smoothing what was painted…'))
    const from = performance.now()
    try {
      its.mark ??= (await quietly('history_checkpoint', {})).json?.checkpoint ?? null
      const r = await meshEdit({ edit: 'smooth', given: { size, limit, keepEdges, vertices: await verticesOf(null, ALL) }, of: scanNow().n }, { quiet: true })
      if (r.ok) its.strokes++
      // Painted on before the mesh as smoothed is in the view, a stroke would come to nothing.
      if (r.ok) await redrawn()
      const s = (performance.now() - from) / 1000
      if (!its.gone) host.say(r.ok ? [movedSaid(r.json), s > SLOW_S ? t('It took {s} s, as the scan is large: paint all of a place in one stroke, or make the scan lighter with Reduce first.', { s: num(s, 0) }) : ''].filter(Boolean).join(' ') : plainly(r.error), r.ok ? {} : { bad: true })
    } catch (err) {
      if (!its.gone) host.say(err.message, { bad: true })
    } finally {
      its.busy = false
      if (!its.gone) host.sync()
    }
  }
  const begun = (async () => {
    said.textContent = t('Reading the scan…')
    body.append(said)
    const got = await scanWhole()
    if (its.gone) return
    if (!got) return void (said.textContent = t('This scan came as points: it has no mesh to edit.'))
    const k = kit(() => {
      const px = Number(body.querySelector('#ms-brush')?.value)
      if (px > 0) setHeld({ size: Math.min(120, Math.max(4, px)) })
      host.sync()
    }, host)
    its.rows = [k.number('brush', t('Brush'), held.size, { unit: 'px', min: '4', max: '120', title: t('The brush’s radius on the screen') }), ...smoothRows(k, measures())]
    body.replaceChildren(...its.rows.map((r) => r.el), said)
    // One out of its range is the nearest there is, and the box says which.
    body.querySelector('#ms-brush').onchange = (ev) => (ev.target.value = String(held.size))
    said.textContent = t('Hold the button and paint over the rough place; it is smoothed as you let go.')
    setHeld({ tool: 'brush', done: stroke, may })
    host.sync()
  })().catch((err) => host.say(err.message, { bad: true }))
  return {
    ready: () => its.strokes > 0 && !its.busy,
    enter: () => {},
    make: async () => ({ ok: true, json: null, said: tn(its.strokes, 'Smoothed in {n} stroke.', 'Smoothed in {n} strokes.') }),
    async undo() {
      if (!its.strokes || !its.mark) return true
      const r = await quietly('history_restore', { checkpoint: its.mark })
      if (!r.ok) host.say(plainly(r.error), { bad: true })
      return r.ok
    },
    focus: () => begun.then(() => its.gone || body.querySelector('input')?.focus({ preventScroll: true })),
    dispose() {
      its.gone = true
      setHeld({ tool: null, done: null, may: null })
    },
  }
}

// ---- which of the two the part is measured against

/** The scan as opened back in the mesh's place, once the person says so. */
export async function backToOpened() {
  if (!session.state?.mesh) return notify(t('The mesh is as it was opened.'))
  if (!(await ask(t('Take back every edit of the mesh? The part stays as it is, but what was done before can then not be undone step by step.'), { ok: t('Take them back') }))) return
  const r = await meshEdit({ edit: 'opened' })
  notify(r.ok ? t('The scan is as it was opened.') : plainly(r.error), { bad: !r.ok })
}

/** One line that says what the part is measured against, and the switch: none while the mesh is not edited. */
export function againstRow(id) {
  const { mesh } = session.state ?? {}
  if (!mesh) return null
  const b = (which, label, title) => {
    const el = make('button', { class: 'small', id: `${id}-${which}`, 'aria-pressed': String(mesh.against === which), text: label, title, click: () => mesh.against === which || measureAgainst(which).catch(fail) })
    el.disabled = session.busy
    return el
  }
  return make('div', { class: 'ms-against' },
    make('p', { class: 'small', title: mesh.edits.join('\n') }, tn(mesh.edits.length, 'The mesh has {n} edit. The part is measured against:', 'The mesh has {n} edits. The part is measured against:')),
    make('div', { class: 'ms-which', role: 'group', 'aria-label': t('Measured against') }, b('opened', t('Scan as opened'), t('What the scanner gave: the report and the inspection PDF always go by it')), b('edited', t('Edited mesh'), t('The scan with the edits made here, which the tools read'))),
  )
}
