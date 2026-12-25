// SPDX-License-Identifier: AGPL-3.0-only
// "Fit as it was meant" (PARITY.md X11): faces of the scan picked, each fitted
// free, and beside what the scan says what was likely meant: the round and the
// standard numbers near its own, and what the faces nearly keep together (one
// direction, one size, one axis, a bolt circle, one plane, the zero point), each
// with how far off it is in the scan's own scatter. What the scan cannot tell
// from exact is ticked. The fits are drawn over the scan, coloured by how far it
// lies off them, before OK makes the elements. The maths is asmeantmaths.js's.

import { t, tn, mark } from '../i18n.js'
import { num } from '../format.js'
import { len, lenAsIs, tu, unitWord } from '../lengths.js'
import { focused } from '../windows.js'
import { barsEl, drawBars } from './bars.js'
import { freed, costOf, framed, madeExact, relationsOf, toldOf } from './asmeantmaths.js'
import { showHandle } from './handle.js'
import { coloursOf, tellOf } from './livefield.js'
import { lineAt, madeOf } from './regionpick.js'
import { nameOf, pickRegions, pickedRegions, placesOf, regionOf } from './regions.js'
import { session } from './session.js'
import { make } from './shell-ui.js'
import { across, dot } from './surfit.js'
import { endPick, viewer } from './view.js'

const KINDS = ['flat', 'round', 'cone', 'ball']
/** Places read on each face. */
const PLACES = 1500
const r5 = (v) => Math.round(v * 1e5) / 1e5 + 0
const r9 = (v) => Math.round(v * 1e9) / 1e9 + 0
const NAMES = { flat: mark('Plane'), bore: mark('Bore'), boss: mark('Boss'), cone: mark('Cone axis'), ball: mark('Ball middle') }
const free = (name) => {
  const names = new Set(session.state.elements.map((e) => e.name))
  for (let n = 1; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`
}

/** The box's form (toolbox.js OWN). host.preset: { regions: [their numbers] }. */
export function asMeantForm(el, host) {
  /** faces: asmeantmaths.js freed's; names: each one's; relations, on: the keys ticked; set: numbers chosen; got: madeExact's. */
  const now = { faces: [], names: new Map(), relations: [], on: new Set(), set: new Map(), got: null, turn: 0, gone: false }
  const chosen = make('span', { class: 'wz-names', text: t('Flat, round, coned or ball faces') })
  const again = make('button', { class: 'small', id: 'am-pick', text: t('Pick'), click: () => choose() })
  const said = make('p', { class: 'cut-said', role: 'status' })
  const rules = make('div', { class: 'am-rules' })
  const numbers = make('div', { class: 'am-numbers' })
  const bars = barsEl()
  const each = make('table', { class: 'am-each' })
  const more = make('details', {}, make('summary', { text: t('Each face') }), each)
  const parts = make('div', { class: 'am-parts', hidden: true }, make('h3', { text: t('What they keep') }), rules, make('h3', { text: t('Numbers') }), numbers, make('h3', { text: t('Against the scan') }), bars, said, more)
  el.append(make('div', { class: 'cut-form wz-form' }, make('div', { class: 'cut-line' }, chosen, again), parts))

  const T = () => session.T ?? 0.1
  const byId = (id) => now.faces.find((f) => f.id === id)
  const scatters = (off) => (off < 0.1 ? t('the scan shows no difference') : t('{n} of its scatter', { n: num(off, 1) }))
  const count = (ids) => {
    const kinds = new Set(ids.map((id) => byId(id).kind))
    if (kinds.size > 1) return tn(ids.length, '{n} face', '{n} faces')
    if (kinds.has('flat')) return tn(ids.length, '{n} flat face', '{n} flat faces')
    if (kinds.has('round')) return tn(ids.length, '{n} round face', '{n} round faces')
    return tn(ids.length, '{n} face', '{n} faces')
  }
  const who = (ids) => (ids.length > 2 ? count(ids) : ids.map((id) => now.names.get(id)).join(', '))
  const deg = (v) => `${num(v, 2)}°`

  /** A relation in words, and what speaks for it. */
  function words(r) {
    const all = who(r.members)
    const mm = () => tu('{n} mm off', { n: len(r.mm, 3) })
    if (r.kind === 'way') return [r.axis !== null ? t('Along {axis}: {faces}', { axis: 'XYZ'[r.axis], faces: all }) : r.square ? t('Square to the others: {faces}', { faces: all }) : t('In one direction: {faces}', { faces: all }), t('{n} off', { n: deg(r.deg) })]
    if (r.kind === 'size') return [t('One size: {faces}', { faces: all }), tu('they differ by {n} mm', { n: len(r.spread, 3) })]
    if (r.kind === 'axis') return [t('On one axis: {faces}', { faces: all }), mm()]
    if (r.kind === 'circle') return [r.about === null ? t('On one circle: {faces}', { faces: all }) : t('On one circle about {name}: {faces}', { name: now.names.get(r.about), faces: all }), mm()]
    if (r.kind === 'even') return [t('Evenly spaced, {n} to the turn', { n: r.n }), t('{n} off', { n: deg(r.deg) })]
    if (r.kind === 'level') return [t('In one plane: {faces}', { faces: all }), mm()]
    return [t('Through the zero point: {faces}', { faces: all }), mm()]
  }
  const NUMBER = {
    size: (n) => t('Diameter: {faces}', { faces: who(n.members) }),
    circle: () => t('Diameter of the circle'),
    angle: (n) => t('Half angle: {faces}', { faces: who(n.members) }),
    height: (n) => n.from === null ? t('{faces} from the zero point', { faces: who(n.members) }) : t('{faces} from {base}', { faces: who(n.members), base: now.names.get(n.from) }),
  }

  function lay() {
    now.got = madeExact(now.faces, now.relations, now.on, now.set)
    drawRules()
    drawNumbers()
    tell()
    show()
    host.sync()
  }

  /** Whether what a relation rests on is held too. */
  const stands = (r) => !r.needs || (now.on.has(r.needs) && stands(now.relations.find((x) => x.key === r.needs)))
  function drawRules() {
    if (rules.childElementCount) {
      for (const r of now.relations) {
        const box = rules.querySelector(`[data-key="${CSS.escape(r.key)}"]`)
        box.disabled = !stands(r)
      }
      return
    }
    if (!now.relations.length) return rules.append(make('p', { class: 'dim small', text: now.faces.length > 1 ? t('Nothing was found that they keep together.') : t('Pick several faces to have what they keep together looked for.') }))
    for (const r of now.relations) {
      const [what, proof] = words(r)
      const box = make('input', { type: 'checkbox', 'data-key': r.key })
      box.checked = now.on.has(r.key)
      box.disabled = !stands(r)
      box.onchange = () => {
        now.on[box.checked ? 'add' : 'delete'](r.key)
        lay()
      }
      rules.append(make('label', { class: 'cut-tick am-rule' }, box, make('span', {}, what, make('span', { class: `small ${r.off > 1 ? 'am-far' : 'dim'}`, text: `${proof}, ${scatters(r.off)}` }))))
    }
  }

  function drawNumbers() {
    const was = focused()?.dataset?.number
    const at = focused()?.dataset?.offer
    numbers.replaceChildren(
      ...now.got.numbers.map((n) => {
        const angle = n.kind === 'angle'
        const show = (v) => (angle ? deg(v) : lenAsIs(Number(v.toFixed(3)), 3))
        const take = (v) => {
          now.set.set(n.key, v)
          lay()
        }
        const input = make('input', { type: 'number', step: angle ? '0.5' : '0.1', min: '0', 'data-number': n.key, 'aria-label': NUMBER[n.kind](n), ...(angle ? {} : { 'data-mm': '' }), value: String(+(n.v ?? n.free).toFixed(4)) })
        input.onchange = () => (Number(input.value) > 0 ? take(Number(input.value)) : lay())
        const chip = (v, text, title, key) => make('button', { class: 'small', 'aria-pressed': String(n.v === v), title, 'data-number': n.key, 'data-offer': key, click: () => take(v) }, text)
        const chips = make(
          'div',
          { class: 'cut-chips' },
          chip(null, t('{n} as scanned', { n: show(n.free) }), t('Its own size, not held to a number'), 'free'),
          ...n.offers.map((o, i) => chip(o.v, o.standard ? `${show(o.v)} · ${o.standard}` : show(o.v), scatters(o.off), String(i))),
        )
        const off = n.v === null ? null : n.offers.find((o) => o.v === n.v)?.off
        return make('div', { class: 'am-number' }, make('div', { class: 'cut-line' }, make('span', { class: 'am-of', text: NUMBER[n.kind](n) }), input, make('span', { class: 'dim', text: angle ? '°' : unitWord() })), chips, off === undefined || off === null ? null : make('span', { class: `small ${off > 1 ? 'am-far' : 'dim'}`, text: scatters(off) }))
      }),
    )
    if (was) numbers.querySelector(at ? `[data-number="${CSS.escape(was)}"][data-offer="${at}"]` : `input[data-number="${CSS.escape(was)}"]`)?.focus()
  }

  const R = () => Math.max(viewer()?.deviation()?.R ?? 0, 2 * T())
  let read = new Map()
  /** How the faces lie to the scan now: said before OK. */
  function tell() {
    read = new Map(now.faces.map((f) => [f.id, { ...toldOf(f, now.got.surfaces.get(f.id), T()), off: costOf(f, now.got.surfaces.get(f.id)) }]))
    const all = Float32Array.from(now.faces.flatMap((f) => [...read.get(f.id).misses]))
    drawBars(bars, tellOf(all, T(), R()).bars, T(), R())
    const far = now.faces.filter((f) => read.get(f.id).off > 1)
    const inside = tu('{share} % of what was read of them lies within ±{T} mm.', { share: num(tellOf(all, T(), R()).within, 1), T: len(T()) })
    said.classList.toggle('am-far', far.length > 0)
    said.textContent = `${far.length ? t('Held like this the scan says otherwise of {faces}.', { faces: who(far.map((f) => f.id)) }) : t('The scan cannot tell this from its own: every face lies as near it, within its scatter.')} ${inside}`
    each.replaceChildren(
      make('tr', {}, ...[t('Face'), t('Free'), t('Held'), t('Form')].map((text) => make('th', { scope: 'col', text }))),
      ...now.faces.map((f) => {
        const x = read.get(f.id)
        return make('tr', x.off > 1 ? { class: 'am-far' } : {}, make('th', { scope: 'row', text: now.names.get(f.id) }), make('td', { text: len(f.noise, 3) }), make('td', { text: len(x.rms, 3) }), make('td', { text: len(x.form, 3) }))
      }),
    )
    each.title = tu('Free: how far the scan typically lies off the face’s own fit, mm; held: off this one; form: from its lowest to its highest place, the last half per cent left out.')
  }

  /** The fits over the scan, and the scan where they are in the colours of its misses. */
  function show() {
    const v = viewer()
    if (!v || now.gone) return
    const drawn = []
    for (const f of now.faces) {
      const s = now.got.surfaces.get(f.id)
      const line = (points) => drawn.push({ points, colour: '--accent' })
      const d = s.normal ?? s.axis ?? [0, 0, 1]
      const [u, w] = across(d)
      const spread = (dir) => {
        let [lo, hi] = [Infinity, -Infinity]
        for (let i = 0; i < f.P.length; i += 3) {
          const h = (f.P[i] - s.at[0]) * dir[0] + (f.P[i + 1] - s.at[1]) * dir[1] + (f.P[i + 2] - s.at[2]) * dir[2]
          lo = Math.min(lo, h)
          hi = Math.max(hi, h)
        }
        return [lo, hi]
      }
      const at = (a, b, h) => s.at.map((c, i) => c + a * u[i] + b * w[i] + h * d[i])
      if (f.kind === 'flat') {
        const [[a0, a1], [b0, b1]] = [spread(u), spread(w)]
        line([at(a0, b0, 0), at(a1, b0, 0), at(a1, b1, 0), at(a0, b1, 0), at(a0, b0, 0)])
        continue
      }
      const ring = (r, h) => line(Array.from({ length: 49 }, (_, i) => at(r * Math.cos((i * Math.PI) / 24), r * Math.sin((i * Math.PI) / 24), h)))
      if (f.kind === 'ball') {
        ring(s.r, 0)
        continue
      }
      const [lo, hi] = spread(d)
      const lean = f.kind === 'cone' ? Math.tan((s.halfAngle * Math.PI) / 180) : 0
      ring(s.r + lean * lo, lo)
      ring(s.r + lean * hi, hi)
      line([at(0, 0, lo - 0.2 * (hi - lo)), at(0, 0, hi + 0.2 * (hi - lo))])
    }
    for (const r of now.relations) {
      const n = r.kind === 'circle' && now.got.numbers.find((x) => x.kind === 'circle' && x.members === r.members)
      if (!n) continue
      const s = now.got.surfaces.get(r.members[0])
      const all = r.members.map((id) => now.got.surfaces.get(id).at)
      const base = r.about === null ? all[0].map((_, i) => all.reduce((a, p) => a + p[i], 0) / all.length) : now.got.surfaces.get(r.about).at
      const h = dot(s.at.map((c, i) => c - base[i]), s.axis)
      const [u, w] = framed(s.axis)
      const q = (n.v ?? n.free) / 2
      drawn.push({ points: Array.from({ length: 97 }, (_, i) => base.map((c, k) => c + h * s.axis[k] + q * (Math.cos((i * Math.PI) / 48) * u[k] + Math.sin((i * Math.PI) / 48) * w[k]))), colour: '--hint-sym' })
    }
    v.setDrawn(drawn)
    const P = Float32Array.from(now.faces.flatMap((f) => [...f.P]))
    v.setMisses(P, coloursOf(Float32Array.from(now.faces.flatMap((f) => [...read.get(f.id).misses])), T(), R()))
  }

  async function choose() {
    host.say('')
    let got = null
    try {
      got = await pickRegions({ multiple: true, kinds: KINDS, hint: t('Click the faces, then press Enter') })
    } catch (err) {
      host.say(err.message, { bad: true })
    }
    host.picked()
    if (got?.length && !now.gone) await take(got)
  }

  async function take(list) {
    const mine = ++now.turn
    const faces = []
    const lost = []
    for (const r of list) {
      const { P, N } = await placesOf([r.id], PLACES)
      if (now.gone || mine !== now.turn) return
      const f = P.length >= 30 ? freed({ id: r.id, kind: r.kind, P, N }) : null
      if (f) faces.push(f)
      else lost.push(nameOf(r))
    }
    if (lost.length) host.say(t('Too little of these was scanned to fit: {names}.', { names: lost.join(', ') }), { bad: true })
    if (!faces.length) return
    Object.assign(now, { faces, names: new Map(list.map((r) => [r.id, nameOf(r)])), relations: relationsOf(faces), set: new Map(), got: null })
    now.on = new Set(now.relations.filter((r) => r.on).map((r) => r.key))
    rules.replaceChildren()
    chosen.textContent = faces.length > 3 ? tn(faces.length, '{n} face', '{n} faces') : faces.map((f) => now.names.get(f.id)).join(', ')
    again.textContent = t('Pick again')
    parts.hidden = false
    lay()
  }

  async function makeAll() {
    const from = session.state.steps
    const made = []
    for (const f of now.faces) {
      const s = now.got.surfaces.get(f.id)
      const name = free(t(NAMES[f.kind === 'round' ? (s.out ? 'boss' : 'bore') : f.kind]))
      const [x, y, z] = s.at.map(r5)
      const [nx, ny, nz] = (s.normal ?? s.axis ?? [0, 0, 1]).map(r9)
      if (f.kind === 'flat') made.push(await madeOf({ kind: 'plane', method: 'plane-coords', params: { nx, ny, nz, px: x, py: y, pz: z }, name }))
      else if (f.kind === 'round') made.push(await madeOf({ kind: 'circle', method: 'circle-coords', params: { d: r5(2 * s.r), nx, ny, nz, cx: x, cy: y, cz: z }, name }))
      else if (f.kind === 'cone') made.push(await lineAt({ at: s.at, dir: s.axis, length: Math.max(1, 2 * s.r), name }))
      else made.push(await madeOf({ kind: 'point', method: 'point-coords', params: { x, y, z }, name }))
    }
    return { ok: true, json: null, from, made }
  }

  const given = (host.preset?.regions?.map(regionOf) ?? pickedRegions()).filter((r) => r && KINDS.includes(r.kind))
  if (given.length) take(given).catch((err) => host.say(err.message, { bad: true }))
  else choose()
  return {
    ready: () => Boolean(now.got),
    enter: () => {},
    make: makeAll,
    focus: () => again.focus(),
    handle: () => showHandle(null),
    dispose() {
      now.gone = true
      endPick(null)
      viewer()?.setDrawn([])
      viewer()?.setMisses(null)
    },
  }
}
