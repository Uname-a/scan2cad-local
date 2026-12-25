// SPDX-License-Identifier: AGPL-3.0-only
// The box that repeats features (PARITY.md X20; repeatmaths.js has the places
// and the steps): how many, round an axis, in a row, a grid or along a curve. The copies are
// drawn on the part as they will lie, each with a number; a click on its
// number, there or in the box, leaves it out. How well the scan shows each is
// read off the scan, and one it does not show is red. Nothing stands on the
// part until "Make the pattern", one step of undo. A pattern of features made
// so opens here again to be changed (host.preset.editing: it whole).

import { t, tn } from '../i18n.js'
import { lenText } from '../lengths.js'
import { focused } from '../windows.js'
import { line, quietly } from './closeform.js'
import { placed, pointed, rigidOf } from './rigid.js'
import { standsAlong } from './curveline.js'
import { alongList, askedFeatures, call, wholeFeatures } from './copyform.js'
import { familyOf, nameFor } from './featurecopy.js'
import { beside, changedIn, copiesOf, fitOf, howOf, missing, motionOf, notRepeated, ownFaces, patternFor, placeAfter, readingFor, refusedSaid, samplesOf } from './repeatmaths.js'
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
  const was = host.preset?.editing ?? null
  const before = was && howOf(was)
  const asked = was ? was.features : askedFeatures(host.preset?.features)
  const reading = host.preset?.reading ?? null
  // What a pattern repeats stands above it.
  const rows = was ? session.state.features.slice(0, session.state.features.findIndex((f) => f.id === was.id)) : session.state.features
  const gone = new AbortController()
  /** A line a pattern can stand along: a curve's, or a sketch's one chain. */
  const leads = (f) => ['curve', 'sketch'].includes(f.kind) && !f.suppressed && !f.rolledBack
  /** Along a curve: the planes across it where the copies stand, and so far from one to the next. */
  let frames = null
  let spacing = 0
  let along = null
  let fulls = null
  let axes = null
  // The faces of the part as the engine tells them, where a pattern stands on it already: which are copies.
  let told = []
  let copies = []
  const leftOut = new Set(before?.out)
  let seen = null
  let fits = new Map()
  let turn = 0

  const round = session.state.elements.filter((e) => TURNS.has(e.kind))
  const choice = (id, chosen, more = []) => {
    const s = make('select', { id }, ...Object.keys(AXES).map((k) => make('option', { value: k, text: k.toUpperCase() })), ...round.map((e) => make('option', { value: String(e.id), text: e.name })), ...more)
    s.value = String(chosen)
    if (!s.value) s.value = 'z'
    return s
  }
  const mode = make('select', { id: 'rp-mode' }, make('option', { value: 'round', text: t('Round an axis') }), make('option', { value: 'row', text: t('In a row') }), make('option', { value: 'grid', text: t('In a grid') }), ...(rows.some(leads) ? [make('option', { value: 'curve', text: t('Along a curve') })] : []))
  // An axis of the coordinates the part had before it was aligned again.
  const old = (which) => (before?.[which]?.startsWith('was') ? [make('option', { value: before[which], text: t('{axis} as it was then', { axis: was[which].axis.toUpperCase() }) })] : [])
  const axis = choice('rp-axis', before?.axis ?? reading?.ref ?? 'z', old('axis'))
  const axis2 = choice('rp-axis2', before?.axis2 ?? 'y', old('axis2'))
  const count = field('rp-count', before?.count ?? (reading ? 2 : 6), { min: '2', max: '500', step: '1' })
  const span = field('rp-span', before?.span ?? 360, { min: '1', max: '360', step: '15' })
  const step = field('rp-step', before?.step || 10, { step: '1', 'data-mm': '' })
  const count2 = field('rp-count2', before?.count2 ?? 2, { min: '1', max: '200', step: '1' })
  const step2 = field('rp-step2', before?.step2 ?? 10, { step: '1', 'data-mm': '' })
  // A curve read off the scan, or a sketch's line; the last there is, as it was made for this.
  const path = make('select', { id: 'rp-path' }, ...rows.filter(leads).map((f) => make('option', { value: String(f.id), text: f.name })))
  path.value = String(before?.path ?? rows.findLast((f) => f.kind === 'curve' && leads(f))?.id ?? path.value)
  const even = make('input', { type: 'checkbox', id: 'rp-even' })
  even.checked = before?.mode === 'curve' && !before.step
  const turns = make('input', { type: 'checkbox', id: 'rp-turn' })
  turns.checked = before?.turn === true
  if (before) mode.value = before.mode
  const read = make('button', { class: 'small', id: 'rp-read', text: t('Count them on the scan'), title: t('Reads how often the scan repeats round this axis, at the height of what is picked'), click: () => countThem() })
  const label = (of, words) => make('label', { for: of.id, text: words })
  const deg = make('span', { class: 'dim', text: '°' })
  const roundOnly = [line(label(span, t('Over')), span, deg), line(read)]
  const rowOnly = [line(label(step, t('Spacing')), step)]
  const tick = (box, words, title) => make('label', { class: 'cut-tick', title }, box, make('span', { text: words }))
  const axisOnly = [line(label(axis, t('Axis')), axis)]
  const curveOnly = [line(label(path, t('Curve')), path), tick(even, t('Evenly to its end'), t('Round a closed one, evenly round')), tick(turns, t('Turn with the curve'), t('Each copy turns as the curve does, and leans with it too: on a rough scan a hole can come out a degree or two off square. Off, each is only moved.'))]
  const gridOnly = [line(label(axis2, t('And along')), axis2), line(label(count2, t('Rows')), count2), line(label(step2, t('Row spacing')), step2)]
  const numbers = make('div', { class: 'rp-copies', role: 'group', 'aria-label': t('The copies: press one to leave it out') })
  const holder = make('div')
  // Said where it is chosen, and only of a line read off the scan: a sketch's does not lean.
  const leans = make('p', { class: 'dim small', id: 'rp-leans', text: t('On a rough scan the copies can lean by a degree or two. Off, they all stand as the first does.') })
  if (asked.length) el.append(make('div', { class: 'cut-form cl-form' }, holder, line(label(mode, t('Repeat')), mode), ...axisOnly, ...curveOnly, leans, line(label(count, t('How many')), count), ...roundOnly, ...rowOnly, ...gridOnly, numbers, said))
  else host.say(t('Pick a feature in the History first: a hole, a pocket, a boss.'), { bad: true })

  const ids = () => along?.ids() ?? []
  const whole = () => ids().map((id) => fulls.get(id)).filter(Boolean)
  const wanted = () => new Set(copies.filter((c) => c.k && !leftOut.has(c.k)).map((c) => c.k))

  /** An axis as a place and a way, with the engine's own word for it. */
  async function axisOf(value) {
    if (value === 'was' || value === 'was2') {
      const ref = value === 'was' ? was.axis : was.axis2
      const m = rigidOf(ref.pose)
      return { origin: placed(m, [0, 0, 0]), dir: pointed(m, AXES[ref.axis]), ref }
    }
    if (AXES[value]) return { origin: [0, 0, 0], dir: AXES[value], ref: { kind: 'world', axis: value } }
    const id = Number(value)
    const f = (await quietly('reverse_plane_describe', { plane: { kind: 'radial', axis: { kind: 'element', id }, angleDeg: 0 } })).json
    if (!f?.basisV) throw new Error(t('The axis of that element is not known.'))
    return { origin: f.origin, dir: f.basisV, ref: { kind: 'element', id } }
  }
  const how = () => ({ mode: mode.value, ...(mode.value === 'curve' ? { path: Number(path.value), turn: turns.checked, frames: frames ?? [] } : {}), axis: axes[0], axis2: axes[1], count: Math.max(1, Math.min(500, Math.round(Number(count.value)) || 1)), span: Number(span.value), step: (mode.value !== 'curve' || !even.checked) && Number(step.value) || 0, count2: Math.max(1, Math.min(200, Math.round(Number(count2.value)) || 1)), step2: Number(step2.value) || 0 })

  /** The faces of what is repeated as the view has them: a place of theirs, their outline, and places on them to hold against the scan. */
  function look() {
    const mine = new Set(ids())
    const surface = viewer()?.surface()
    const tris = surface ? ownFaces(surface, (viewer().faces() ?? []).filter((f) => mine.has(f.by)).map((f) => f.tris), told) : []
    if (!tris.length) return (seen = null)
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
    said.textContent = !copies.length ? '' : [tn(wanted().size, 'One copy.', '{n} copies.'), apart(), bad.length ? tn(bad.length, 'The scan does not show number {names}: leave it out, or look there.', 'The scan does not show numbers {names}: leave them out, or look there.', { names: bad.map((c) => c.k + 1).join(', ') }) : fits.size ? t('The scan shows each of them.') : hasTriangles() ? '' : t('How well each fits is not known: this scan has no triangles.')].filter(Boolean).join(' ')
    host.sync()
  }
  /** So far apart they stand, where that is not what was typed. */
  const apart = () => (mode.value === 'curve' && even.checked && copies.length ? t('{far} from one to the next.', { far: lenText(spacing, 2) }) : '')
  function toggle(k) {
    if (!k) return
    if (!leftOut.delete(k)) leftOut.add(k)
    draw()
  }

  /** The copies laid out again, and each held against the scan. */
  async function lay() {
    const mine = ++turn
    for (const x of roundOnly) x.hidden = mode.value !== 'round'
    for (const x of rowOnly) x.hidden = mode.value === 'round' || (mode.value === 'curve' && even.checked)
    for (const x of axisOnly) x.hidden = mode.value === 'curve'
    for (const x of curveOnly) x.hidden = mode.value !== 'curve'
    leans.hidden = mode.value !== 'curve' || !turns.checked || rows.find((f) => f.id === Number(path.value))?.kind !== 'curve'
    for (const x of gridOnly) x.hidden = mode.value !== 'grid'
    if (!along) return
    try {
      const next = [await axisOf(axis.value), await axisOf(axis2.value)]
      if (mine !== turn) return
      axes = next
      const why = notRepeated(whole(), rows)
      if (why) throw new Error(why)
      if (mode.value === 'curve') {
        frames = null
        const h = how()
        // The engine measures from the middle of what the features change; here, of their faces.
        const at = look()?.middle
        if (!at) throw new Error(t('The faces of what is repeated are not on the part.'))
        if (!(h.step > 0) && !even.checked) throw new Error(t('The spacing has to be above 0, or tick “Evenly to its end”.'))
        const got = await standsAlong(rows.find((f) => f.id === h.path), at, h.count, h.step)
        if (mine !== turn) return
        frames = got.frames
        spacing = got.step
      }
      const h = how()
      if (h.mode !== 'curve' && (h.mode === 'round' ? !(h.span > 0 && h.span <= 360) : !(h.step > 0) || (h.mode === 'grid' && !(h.step2 > 0)))) throw new Error(h.mode === 'round' ? t('Over an angle above 0°, up to 360°.') : t('The spacing has to be above 0. The other way along the axis: pick the last one and count from there.'))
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

  for (const x of [mode, axis, axis2, count, span, step, count2, step2, path, even, turns]) x.onchange = () => lay()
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
      if (session.state.features.some((f) => f.kind === 'pattern')) told = ((await quietly('reverse_body_describe', { edges: false })).json?.bodies ?? []).flatMap((b) => b.faceList ?? [])
      if (gone.signal.aborted) return
      fulls = all
      along = alongList(asked, rows, familyOf(rows, all), () => lay(), was && new Set(was.features))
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
      const pattern = patternFor({ ids: ids(), rows, how: how(), wanted: wanted() })
      const all = session.state.features
      const main = all.find((f) => f.id === pattern.features[0])
      const taken = new Set(all.map((f) => f.name))
      const free = (name) => (taken.has(name) ? nameFor(name, taken) : name)
      const named = (n) => t('{name}, {n} in all', { name: main.name, n })
      const n = wanted().size + 1
      let r
      if (was) {
        const set = changedIn(was, pattern)
        if (!Object.keys(set).length) return { ok: true, json: null }
        // Named by how many there were: by how many there are.
        const had = before.count * (before.mode === 'grid' ? before.count2 : 1) - before.out.length
        if (had !== n && was.name === named(had)) set.name = free(named(n))
        r = await call('reverse_feature_update', { feature: was.id, set })
      } else {
        const after = placeAfter(all, pattern)
        r = await call('reverse_feature_add', { feature: { kind: 'pattern', name: free(named(n)), ...pattern }, ...(after === null ? {} : { after }) })
      }
      const why = r.ok ? r.json?.result?.status === 'failed' && r.json.result.message : r.error
      return why ? { ok: false, error: refusedSaid(why) } : { ...r, warn: beside(r.json) }
    },
    dispose() {
      gone.abort()
      viewer()?.setDrawn([])
      viewer()?.setMarks([])
    },
  }
}
