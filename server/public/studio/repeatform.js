// SPDX-License-Identifier: AGPL-3.0-only
// The box that repeats features (PARITY.md X20; repeatmaths.js has the places
// and the steps): how many, round an axis, in a row or a grid. The copies are
// drawn on the part as they will lie, each with a number; a click on its
// number, there or in the box, leaves it out. How well the scan shows each is
// read off the scan, and one it does not show is red. Nothing stands on the
// part until "Make the pattern", one step of undo.

import { t, tn } from '../i18n.js'
import { focused } from '../windows.js'
import { line, quietly } from './closeform.js'
import { alongList, askedFeatures, call, wholeFeatures } from './copyform.js'
import { familyOf } from './featurecopy.js'
import { groupThese } from './history.js'
import { between, bodyOf, copiesOf, fitOf, missing, motionOf, readingFor, repeatFeatures, samplesOf } from './repeatmaths.js'
import { hasTriangles, offTheScan } from './scan.js'
import { session } from './session.js'
import { $, make } from './shell-ui.js'
import { viewer } from './view.js'

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
const TURNS = new Set(['cylinder', 'cone', 'line', 'circle'])
/** So near a copy's number a click is on it, px. */
const NEAR = 16
const field = (id, value, more = {}) => make('input', { type: 'number', id, value: String(value), ...more })

/** The outline of some faces: the sides of their triangles that only one of a face's has; six numbers a piece. */
function outlineOf({ positions, index }, tris) {
  const at = (i) => [0, 1, 2].map((k) => positions[3 * (index ? index[i] : i) + k])
  const out = []
  for (const [from, n] of tris) {
    const seen = new Map()
    for (let q = from; q < from + n; q++) {
      const p = [0, 1, 2].map((j) => at(3 * q + j))
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const key = [p[a], p[b]].map((x) => x.map((v) => v.toFixed(4)).join()).sort().join('/')
        seen.set(key, seen.has(key) ? null : [...p[a], ...p[b]])
      }
    }
    for (const x of seen.values()) if (x) out.push(...x)
  }
  return out
}

/** toolbox.js OWN. */
export function repeatForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const asked = askedFeatures(host.preset?.features)
  const reading = host.preset?.reading ?? null
  const rows = session.state.features
  const gone = new AbortController()
  let along = null
  let fulls = null
  let axes = null
  let copies = []
  const leftOut = new Set()
  let seen = null
  let fits = new Map()
  let turn = 0

  const round = session.state.elements.filter((e) => TURNS.has(e.kind))
  const choice = (id, chosen) => {
    const s = make('select', { id }, ...Object.keys(AXES).map((k) => make('option', { value: k, text: k.toUpperCase() })), ...round.map((e) => make('option', { value: String(e.id), text: e.name })))
    s.value = String(chosen)
    if (!s.value) s.value = 'z'
    return s
  }
  const mode = make('select', { id: 'rp-mode' }, make('option', { value: 'round', text: t('Round an axis') }), make('option', { value: 'row', text: t('In a row') }), make('option', { value: 'grid', text: t('In a grid') }))
  const axis = choice('rp-axis', reading?.ref ?? 'z')
  const axis2 = choice('rp-axis2', 'y')
  const count = field('rp-count', reading ? 2 : 6, { min: '2', max: '500', step: '1' })
  const span = field('rp-span', 360, { step: '15' })
  const step = field('rp-step', 10, { step: '1', 'data-mm': '' })
  const count2 = field('rp-count2', 2, { min: '1', max: '200', step: '1' })
  const step2 = field('rp-step2', 10, { step: '1', 'data-mm': '' })
  const read = make('button', { class: 'small', id: 'rp-read', text: t('Count them on the scan'), title: t('Reads how often the scan repeats round this axis, at the height of what is picked'), click: () => countThem() })
  const label = (of, words) => make('label', { for: of.id, text: words })
  const deg = make('span', { class: 'dim', text: '°' })
  const roundOnly = [line(label(span, t('Over')), span, deg), line(read)]
  const rowOnly = [line(label(step, t('Spacing')), step)]
  const gridOnly = [line(label(axis2, t('And along')), axis2), line(label(count2, t('Rows')), count2), line(label(step2, t('Row spacing')), step2)]
  const numbers = make('div', { class: 'rp-copies', role: 'group', 'aria-label': t('The copies: press one to leave it out') })
  const holder = make('div')
  if (asked.length) el.append(make('div', { class: 'cut-form cl-form' }, holder, line(label(mode, t('Repeat')), mode), line(label(axis, t('Axis')), axis), line(label(count, t('How many')), count), ...roundOnly, ...rowOnly, ...gridOnly, numbers, said))
  else host.say(t('Pick a feature in the History first: a hole, a pocket, a boss.'), { bad: true })

  const ids = () => along?.ids() ?? []
  const whole = () => ids().map((id) => fulls.get(id)).filter(Boolean)
  const wanted = () => new Set(copies.filter((c) => c.k && !leftOut.has(c.k)).map((c) => c.k))

  /** An axis as a place and a way, with the engine's own word for it. */
  async function axisOf(value) {
    if (AXES[value]) return { origin: [0, 0, 0], dir: AXES[value], ref: { kind: 'world', axis: value } }
    const id = Number(value)
    const f = (await quietly('reverse_plane_describe', { plane: { kind: 'radial', axis: { kind: 'element', id }, angleDeg: 0 } })).json
    if (!f?.basisV) throw new Error(t('The axis of that element is not known.'))
    return { origin: f.origin, dir: f.basisV, ref: { kind: 'element', id } }
  }
  const how = () => ({ mode: mode.value, axis: axes[0], axis2: axes[1], count: Math.max(1, Math.min(500, Math.round(Number(count.value)) || 1)), span: Number(span.value) || 360, step: Number(step.value) || 0, count2: Math.max(1, Math.min(200, Math.round(Number(count2.value)) || 1)), step2: Number(step2.value) || 0 })

  /** The faces of what is repeated as the view has them: a place of theirs, their outline, and places on them to hold against the scan. */
  function look() {
    const mine = new Set(ids())
    const tris = (viewer()?.faces() ?? []).filter((f) => mine.has(f.by)).map((f) => f.tris)
    const surface = viewer()?.surface()
    if (!tris.length || !surface) return (seen = null)
    const s = samplesOf(surface, tris)
    const n = s.P.length / 3
    seen = { ...s, ends: outlineOf(surface, tris), middle: [0, 1, 2].map((k) => s.P.reduce((sum, x, i) => (i % 3 === k ? sum + x : sum), 0) / n) }
    return seen
  }

  function draw() {
    if (gone.signal.aborted) return
    const own = fits.get(0)
    const state = (c) => (leftOut.has(c.k) ? 'out' : fits.has(c.k) && missing(fits.get(c.k), own) ? 'bad' : 'in')
    const colour = { in: '--accent', bad: '--bad', out: '--dim' }
    const at = copies.map((c) => ({ c, m: motionOf(c, axes[0]) }))
    viewer()?.setDrawn(!seen ? [] : at.filter(({ c }) => c.k).map(({ c, m }) => {
      const ends = new Float32Array(seen.ends.length)
      for (let i = 0; i < ends.length; i += 3) ends.set(m.at(seen.ends.slice(i, i + 3)), i)
      return { ends, colour: colour[state(c)] }
    }))
    viewer()?.setMarks(!seen || copies.length > 60 ? [] : at.filter(({ c }) => c.k).map(({ c, m }) => ({ at: m.at(seen.middle), text: String(c.k + 1), colour: colour[state(c)] })))
    const held = focused()?.dataset?.copy
    numbers.replaceChildren(...copies.slice(0, 200).map((c) => {
      const f = fits.get(c.k)
      const share = f ? t('{share} % of it is within the tolerance of the scan', { share: Math.round(100 * f.within) }) : ''
      return make('button', { class: `small rp-${state(c)}`, 'data-copy': c.k, 'aria-pressed': String(!leftOut.has(c.k)), disabled: c.k === 0, title: [c.k === 0 ? t('What is repeated') : leftOut.has(c.k) ? t('Left out') : state(c) === 'bad' ? t('The scan does not show it') : '', share].filter(Boolean).join(': '), text: String(c.k + 1), click: () => toggle(c.k) })
    }))
    if (held) numbers.querySelector(`[data-copy="${held}"]`)?.focus()
    const bad = copies.filter((c) => c.k && state(c) === 'bad')
    said.textContent = !copies.length ? '' : [tn(wanted().size, 'One copy.', '{n} copies.'), bad.length ? tn(bad.length, 'The scan does not show number {names}: leave it out, or look there.', 'The scan does not show numbers {names}: leave them out, or look there.', { names: bad.map((c) => c.k + 1).join(', ') }) : fits.size ? t('The scan shows each of them.') : hasTriangles() ? '' : t('How well each fits is not known: this scan has no triangles.')].filter(Boolean).join(' ')
    host.sync()
  }
  function toggle(k) {
    if (!k) return
    if (!leftOut.delete(k)) leftOut.add(k)
    draw()
  }

  /** The copies laid out again, and each held against the scan. */
  async function lay() {
    const mine = ++turn
    for (const x of roundOnly) x.hidden = mode.value !== 'round'
    for (const x of rowOnly) x.hidden = mode.value === 'round'
    for (const x of gridOnly) x.hidden = mode.value !== 'grid'
    if (!along) return
    try {
      const next = [await axisOf(axis.value), await axisOf(axis2.value)]
      if (mine !== turn) return
      axes = next
      const body = bodyOf(whole(), rows)
      const mixed = between(rows, ids())
      if (body.why) throw new Error(body.why)
      if (mixed.length) throw new Error(t('{names} stands between them in the History and would be repeated too: take it as well, or move it first.', { names: mixed.map((f) => f.name).join(', ') }))
      host.say('')
    } catch (err) {
      if (mine !== turn) return
      copies = []
      host.say(err.message, { bad: true })
      return draw()
    }
    copies = copiesOf(how())
    for (const k of leftOut) if (k >= copies.length) leftOut.delete(k)
    fits = new Map()
    look()
    draw()
    if (!seen || !hasTriangles() || copies.length > 120) return
    const all = { P: [], N: [] }
    for (const c of copies) {
      const m = motionOf(c, axes[0])
      for (let i = 0; i < seen.P.length; i += 3) all.P.push(...m.at(seen.P.slice(i, i + 3))), all.N.push(...m.way(seen.N.slice(i, i + 3)))
    }
    const d = await offTheScan(all.P, all.N).catch(() => null)
    if (!d || mine !== turn || gone.signal.aborted) return
    const n = seen.P.length / 3
    fits = new Map(copies.map((c, i) => [c.k, fitOf(d.subarray(i * n, (i + 1) * n), session.T ?? 0.1)]))
    draw()
  }

  /** The count off the scan, at the height of what is picked and as far from the axis. */
  async function countThem() {
    if (!axes || !look()) return
    said.textContent = t('Counting…')
    const [a] = axes
    const [h, r] = [[], []]
    for (let i = 0; i < seen.P.length; i += 3) {
      const v = [0, 1, 2].map((k) => seen.P[i + k] - a.origin[k])
      const along = v.reduce((s, x, k) => s + x * a.dir[k], 0)
      h.push(along)
      r.push(Math.hypot(...v.map((x, k) => x - along * a.dir[k])))
    }
    const got = await quietly('scan_pattern', { axis: a.ref.kind === 'world' ? a.ref.axis.toUpperCase() : a.ref.id, at: [(Math.min(...h) + Math.max(...h)) / 2], radius: { min: Math.max(0, Math.min(...r) - 1), max: Math.max(...r) + 1 } })
    if (gone.signal.aborted) return
    take(got.json?.heights)
  }
  function take(heights) {
    const best = readingFor(heights, axes[0], seen?.middle ?? [0, 0, 0])
    if (!best) return (said.textContent = t('The scan does not repeat there: say how many yourself.'))
    count.value = String(best.count)
    span.value = '360'
    leftOut.clear()
    return lay()
  }

  for (const x of [mode, axis, axis2, count, span, step, count2, step2]) x.onchange = () => lay()
  $('#st-canvas').addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !copies.length || !seen) return
    let best = null
    for (const c of copies) {
      if (!c.k) continue
      const p = viewer().onPage(motionOf(c, axes[0]).at(seen.middle))
      const off = Math.hypot(p[0] - e.clientX, p[1] - e.clientY)
      if (off < (best?.off ?? NEAR)) best = { k: c.k, off }
    }
    if (!best) return
    e.preventDefault()
    e.stopPropagation()
    toggle(best.k)
  }, { capture: true, signal: gone.signal })

  if (asked.length) {
    wholeFeatures().then(async (all) => {
      if (gone.signal.aborted) return
      fulls = all
      along = alongList(asked, rows, familyOf(rows, all), () => lay())
      holder.append(along.el)
      await lay()
      if (reading && seen) take(reading.heights)
    }).catch((err) => host.say(err.message, { bad: true }))
  }
  return {
    ready: () => wanted().size > 0,
    enter: () => lay(),
    focus: () => (asked.length ? count : el).focus(),
    async make() {
      const from = session.state.steps
      const list = whole()
      const main = list.find((f) => f.kind !== 'sketch') ?? list[0]
      const size = Math.max(...session.state.bodies.flatMap((b) => b.bounds?.size ?? [0]), 100)
      const r = await repeatFeatures({ ids: ids(), body: bodyOf(list, rows), how: how(), wanted: wanted(), name: main.name }, { call, rows: () => session.state.features, bodies: () => session.state.bodies, far: 10 * size })
      return { ok: true, json: null, from, group: { ids: [...ids(), ...r.ids], name: t('{name}, {n} in all', { name: main.name, n: wanted().size + 1 }) } }
    },
    dispose() {
      gone.abort()
      viewer()?.setDrawn([])
      viewer()?.setMarks([])
    },
  }
}

/** After it is made: its steps folded away in the History under one name. */
export const repeated = ({ group }) => groupThese(group.ids, group.name)
