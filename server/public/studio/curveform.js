// SPDX-License-Identifier: AGPL-3.0-only
// The box that reads a curve off the scan (PARITY.md X15; curvemaths.js has the
// ways and what a click does to each). Places are clicked and dragged on the
// scan, the engine makes the curve of them, and it is drawn there with its
// length and how far off the scan it runs. The curve stands in the engine
// meanwhile, as a feature that makes no body: OK keeps it as one step, Cancel
// goes back to before it. One there is opens here again (host.preset.editing).

import { t } from '../i18n.js'
import { lenText, unitWord } from '../lengths.js'
import { line, quietly } from './closeform.js'
import { SOURCES, begun, betweenAt, clicked, lastSpot, limitOf, mayGoOn, nearestOn, pressWas, put, readingOf, sourceOf, spotsOf, stateOf, wants, whyNot } from './curvemaths.js'
import { runOf } from './curveline.js'
import { pickResolver } from './formmodel.js'
import { hitAt, ready as scanRead } from './regions.js'
import { pointed } from './rigid.js'
import { hasTriangles, moved, scanNow, scanWhole } from './scan.js'
import { featureFull, joinSteps, on, session } from './session.js'
import { $, make } from './shell-ui.js'
import { crossOn } from './sketch-cut.js'
import { plainly } from './tool-run.js'
import { endPick, isShown, pick, picked, picking, setShown, viewer } from './view.js'

/** So near on the page to a place, or to the curve, is on it, px. */
const NEAR = 10
/** What was dragged at rest for so long, the curve is made of it, ms. */
const REST_MS = 250
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

let form = null
let sheet = null
/** Once a window: the curve and its places over the view, drawn as the camera has it. */
function overView() {
  if (sheet) return
  sheet = make('canvas', { class: 'rg-sheet cv-sheet', 'aria-hidden': 'true' })
  $('#st-canvas').append(sheet)
  viewer().whenDrawn(() => form?.())
}

/** The way out of the scan's triangle a hit is on, in the part's axes. */
function outOf(hit) {
  const P = scanNow()?.geometry.getAttribute('position').array
  if (!P) return null
  const [a, b, c] = [0, 1, 2].map((k) => [...P.subarray(9 * hit.triangle + 3 * k, 9 * hit.triangle + 3 * k + 3)])
  const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])]
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const l = Math.hypot(...n)
  return l > 0 ? pointed(moved(), n.map((x) => x / l)) : null
}

/** toolbox.js OWN. host.preset: { by?, sketchId?, curve?, editing? }. */
export function curveForm(el, host) {
  const was = host.preset?.editing ?? null
  // What it is made on stands above it.
  const above = session.state.features.slice(0, was ? session.state.features.findIndex((f) => f.id === was.id) : undefined).filter((f) => !f.suppressed && !f.rolledBack)
  const [sketches, curves] = ['sketch', 'curve'].map((kind) => above.filter((f) => f.kind === kind))
  const held = (list) => (list.find((f) => f.id === picked()?.id) ?? list.at(-1))?.id ?? null
  const given = { sketchId: host.preset?.sketchId ?? held(sketches), curve: host.preset?.curve ?? held(curves) }
  const now = { s: was ? stateOf(was) : begun(host.preset?.by ?? 'points', null, given), id: was?.id ?? null, sent: null, told: null, run: [], built: Boolean(was), again: false, work: null, steps: session.state.steps, mark: null, was: new Set(session.state.features.filter((f) => f.status === 'failed').map((f) => f.id)), gone: false, seq: null, under: null, cursor: null, drag: null, rest: 0 }
  if (was) now.sent = { source: sourceOf(now.s), smooth: now.s.smooth }
  const next = make('p', { class: 'dim small cv-next' })
  const said = make('p', { class: 'cut-said', role: 'status' })
  const limit = make('p', { class: 'dim small cv-limit' })
  const holder = make('div', { class: 'cut-rows' })
  const by = make('select', { id: 'cv-by' }, ...Object.entries(SOURCES).filter(([k]) => k === now.s.by || (k === 'project' ? sketches.length : k === 'offset' ? curves.length : true)).map(([value, text]) => make('option', { value, text: t(text) })))
  by.value = now.s.by
  by.onchange = () => {
    setPlaces(begun(by.value, now.s, given))
    fields()
  }
  const smooth = make('input', { type: 'checkbox', id: 'cv-smooth' })
  smooth.checked = now.s.smooth
  smooth.onchange = () => change({ ...now.s, smooth: smooth.checked })
  const across = make('input', { type: 'checkbox', id: 'cv-across' })
  const tick = (box, text, title) => make('label', { class: 'cut-tick', title }, box, make('span', { text }))
  el.append(make('div', { class: 'cut-form cv-form' }, line(make('label', { for: by.id, text: t('Read from') }), by), holder, tick(smooth, t('One smooth curve'), t('No corner in it, and no straight or round stretch read into it: what any sketch can be swept along')), tick(across, t('With a sketch across its start'), t('An empty sketch square to the curve where it begins, its cross on the curve: draw there what is swept along it')), next, said, limit))

  // ---- the fields of each source

  const option = (value, text) => make('option', { value: String(value), text })
  const select = (id, label, options, value, set) => {
    const s = make('select', { id }, ...options)
    s.value = String(value)
    s.onchange = () => set(s.value)
    return line(make('label', { for: id, text: label }), s)
  }
  const check = (id, text, title, key) => {
    const box = make('input', { type: 'checkbox', id })
    box.checked = now.s[key]
    box.onchange = () => change({ ...now.s, [key]: box.checked })
    return tick(box, text, title)
  }
  const bodies = () => session.state.bodies.map((b) => option(b.id, t('On {name}', { name: b.name })))
  /** What a curve lies on: the scan, or a body as it stands. more: options between. */
  const lies = (more = []) => select('cv-on', t('It lies'), [option('scan', t('On the scan')), ...more, ...bodies()], now.s.on, (v) => (change({ ...now.s, on: /^\d/.test(v) ? Number(v) : v }), fields()))
  const PLANES = { x: 'YZ', y: 'ZX', z: 'XY' }
  function sideRow(i) {
    const x = now.s.sides[i]
    const elements = session.state.elements.filter((e) => e.kind === 'plane')
    const value = !x || x.at ? 'scan' : x.plane ? (x.plane.kind === 'world' ? `w${x.plane.axis}` : x.plane.kind === 'plane' ? `p${x.plane.id}` : 'was') : x.face !== undefined ? 'was' : `b${x.body}`
    const list = [option('scan', t('A face of the scan')), option('face', t('A face of the part…')), ...(value === 'was' ? [option('was', x.plane ? t('The plane it was given') : t('The face picked'))] : []), ...Object.entries(PLANES).map(([a, n]) => option(`w${a}`, t('The {plane} plane', { plane: n }))), ...elements.map((e) => option(`p${e.id}`, e.name)), ...session.state.bodies.filter((b) => !b.solid).map((b) => option(`b${b.id}`, b.name))]
    const give = (side) => change({ ...now.s, near: null, sides: now.s.sides.map((y, k) => (k === i ? side : y)) })
    return select(`cv-side${i}`, i ? t('And') : t('Between'), list, value, async (v) => {
      if (v === 'face') return give(await faceOf().catch(() => null))
      give(v === 'scan' ? null : v[0] === 'w' ? { plane: { kind: 'world', axis: v[1] } } : v[0] === 'p' ? { plane: { kind: 'plane', id: Number(v.slice(1)) } } : { body: Number(v.slice(1)) })
    })
  }
  /** A face of the part clicked, as the engine names it. */
  async function faceOf() {
    const p = await pick('face', { hint: t('Click a face of the part') })
    host.picked()
    const got = p && (await pickResolver(quietly, { fingerprint: true })('face', p))
    if (now.gone) return null
    fields()
    if (p && !got) host.say(t('The engine finds nothing there: pick it again, a little to the side.'), { bad: true })
    return got ? { body: got.body, face: got.value } : null
  }
  function fields() {
    const { s } = now
    const rows = {
      points: () => [lies([option('middle', t('In the middle of the tube')), option('free', t('Where they are put'))]), ...(s.on === 'free' ? [] : [check('cv-follow', s.on === 'middle' ? t('Follow the tube between them') : t('Follow the surface between them'), t('Off, it is the smooth curve through the places alone'), 'follow')]), check('cv-closed', t('Closed'), t('From the last place back to the first'), 'closed')],
      crease: () => {
        const deg = make('input', { type: 'number', id: 'cv-deg', min: '5', max: '90', step: '5', value: String(s.more.angleDeg ?? 25) })
        deg.onchange = () => change({ ...now.s, more: { ...now.s.more, angleDeg: Math.max(5, Math.min(90, Number(deg.value) || 25)) } })
        return [line(make('label', { for: deg.id, text: t('Sharper than') }), deg, make('span', { class: 'dim', text: '°' }))]
      },
      rim: () => [lies(), ...(s.on === 'scan' ? [check('cv-open', t('The open edge of the scan'), t('Where the scan ends, nearest to the click, in place of the rim of the face there'), 'open')] : [])],
      meet: () => [sideRow(0), sideRow(1)],
      project: () => [
        select('cv-sketch', t('Sketch'), [...(s.sketchId ? [] : [option('', t('Choose…'))]), ...sketches.map((f) => option(f.id, f.name))], s.sketchId ?? '', (v) => change({ ...now.s, sketchId: Number(v) || null })),
        lies(),
        select('cv-way', t('Which way'), [option('both', t('To the nearer side')), option('along', t('The way the sketch faces')), option('against', t('The other way'))], s.way, (v) => change({ ...now.s, way: v })),
      ],
      tube: () => [check('cv-both', t('Both ways from there'), t('Off, only the way the second click lies'), 'both')],
      offset: () => {
        const by = make('input', { type: 'number', id: 'cv-far', 'data-mm': '', step: '1', value: String(s.distance), title: t('Along the surface; below zero is the other side') })
        by.onchange = () => change({ ...now.s, distance: Number(by.value) || 0 })
        const other = make('button', { class: 'small', id: 'cv-other', text: t('Other side'), click: () => ((by.value = String(-(Number(by.value) || 0))), by.onchange()) })
        return [select('cv-of', t('Beside'), [...(s.curve ? [] : [option('', t('Choose…'))]), ...curves.map((f) => option(f.id, f.name))], s.curve ?? '', (v) => change({ ...now.s, curve: Number(v) || null })), line(make('label', { for: by.id, text: t('Distance') }), by, make('span', { class: 'dim', text: unitWord() }), other), lies()]
      },
    }
    holder.replaceChildren(...rows[s.by]())
    lay()
  }

  // ---- the engine, the last asked for alone

  const setPlaces = (s) => change(s)
  function change(s) {
    now.s = s
    host.say('')
    later()
    lay()
  }
  function later() {
    clearTimeout(now.rest)
    now.again = true
    now.work ??= work().finally(() => {
      now.work = null
      if (!now.gone) (lay(), host.sync())
    })
  }
  async function work() {
    while (now.again && !now.gone && !session.ended) {
      now.again = false
      for (let i = 0; session.busy && i < 300 && !now.gone; i++) await new Promise((done) => setTimeout(done, 100))
      if (now.gone || now.again) continue
      const source = sourceOf(now.s)
      const want = source && { source, smooth: now.s.smooth }
      if (!want) (now.built = false), (now.told = null), (now.run = [])
      else if (now.id === null || !same(want, now.sent) || !now.built) await one(want).catch((err) => now.gone || host.say(err.message, { bad: true }))
      now.seq = session.state.seq
    }
  }
  async function one(want) {
    host.sync()
    lay()
    now.mark ??= (await quietly('history_checkpoint')).json?.checkpoint ?? null
    const set = Object.fromEntries(Object.entries(want).filter(([k, v]) => !same(v, now.sent?.[k])))
    const r = now.id === null ? await quietly('reverse_feature_add', { feature: { kind: 'curve', source: want.source, ...(want.smooth ? { smooth: true } : {}) } }) : await quietly(...(Object.keys(set).length ? ['reverse_feature_update', { feature: now.id, set }] : ['reverse_feature_list', { feature: now.id, detail: 'full' }]))
    if (now.gone) return
    if (r.ok) (now.id ??= r.json?.feature?.id ?? null), (now.sent = want)
    const no = r.ok ? whyNot(r.json) : r.error
    const why = no === null ? '' : no || t('The engine could not build it.')
    now.built = !why
    if (why) {
      Object.assign(now, { told: null, run: [] })
      return host.say(plainly(why), { bad: true })
    }
    await read(r.json?.result)
    const others = (r.json?.failed ?? []).filter((f) => f.id !== now.id && !now.was.has(f.id))
    if (others.length) host.say(others.map((f) => t('“{name}” no longer builds: {why}', { name: f.name, why: plainly(f.message) })).join(' '), { bad: true })
  }
  /** The curve as the engine has it: what it says of it, and its line. */
  async function read(result) {
    const told = result?.curve ?? (await quietly('reverse_feature_list', { feature: now.id })).json
    const run = await runOf(now.id)
    if (now.gone) return
    const got = told?.curve ?? told?.result?.curve ?? told
    // One left out of the part has a source and no line.
    now.told = got?.length === undefined ? null : got
    now.note = plainly(result?.note ?? told?.note ?? told?.result?.note ?? '')
    now.run = run ?? []
  }

  // ---- what is said and drawn

  function lay() {
    if (now.gone) return
    const want = wants(now.s)
    next.textContent = want ?? mayGoOn(now.s) ?? ''
    said.textContent = now.work ? t('Working it out…') : now.built && !now.told && session.state.features.find((f) => f.id === now.id)?.suppressed ? t('It is suppressed: it is read off again once it is brought back.') : now.built && now.told ? [readingOf(now.told, now.s.on), now.note].filter(Boolean).join('. ').replace(/([^.!?])$/, '$1.') : ''
    limit.textContent = now.built ? limitOf(now.s) : ''
    const far = now.told?.offScan
    const mid = now.run[now.run.length >> 1]
    now.signs = !mid ? [] : [{ at: mid, text: lenText(now.told.length, 2), colour: '--accent' }, ...(far && far.max > (session.T ?? 0.1) ? [{ at: far.at, text: t('{far} off', { far: lenText(far.max, 2) }), colour: '--bad' }] : [])]
    draw()
  }
  const view = $('#st-canvas')
  const { canvas } = viewer()
  const spot = (e) => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const onSheet = (p) => {
    const r = canvas.getBoundingClientRect()
    return viewer().onPage(p).map((v, i) => v - (i ? r.top : r.left))
  }
  function draw() {
    if (!sheet) return
    if (sheet.width !== canvas.clientWidth || sheet.height !== canvas.clientHeight) Object.assign(sheet, { width: canvas.clientWidth, height: canvas.clientHeight })
    const g = sheet.getContext('2d')
    g.clearRect(0, 0, sheet.width, sheet.height)
    if (now.gone) return
    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    const stroke = (run, colour, wide, dash = []) => {
      if (run.length < 2) return
      g.beginPath()
      run.map(onSheet).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      Object.assign(g, { strokeStyle: colour, lineWidth: wide, lineJoin: 'round' })
      g.setLineDash(dash)
      g.stroke()
      g.setLineDash([])
    }
    const dot = (p, colour, r) => {
      const [x, y] = onSheet(p)
      g.beginPath()
      g.arc(x, y, r, 0, 2 * Math.PI)
      Object.assign(g, { fillStyle: colour, strokeStyle: '#fff', lineWidth: 1.5 })
      g.fill()
      g.stroke()
    }
    /** A few words on a plate, over (way -1) or under (1) a place, led to it by a line. */
    const sign = ([x, y], text, colour, way) => {
      g.font = `600 12px ${getComputedStyle(document.body).fontFamily}`
      const wide = g.measureText(text).width + 14
      const [cx, cy] = [Math.max(wide / 2 + 2, Math.min(sheet.width - wide / 2 - 2, x)), Math.max(12, Math.min(sheet.height - 12, y + way * 30))]
      Object.assign(g, { strokeStyle: colour, lineWidth: 1.5, fillStyle: css('--panel') })
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(cx, cy)
      g.stroke()
      g.beginPath()
      g.roundRect(cx - wide / 2, cy - 11, wide, 22, 6)
      g.fill()
      g.stroke()
      Object.assign(g, { fillStyle: css('--ink'), textAlign: 'center', textBaseline: 'middle' })
      g.fillText(text, cx, cy + 0.5)
    }
    const old = Boolean(now.work) || Boolean(now.drag?.moved)
    // White under it, to be seen on any colour of the scan.
    stroke(now.run, 'rgba(255, 255, 255, .8)', 5)
    stroke(now.run, css('--accent'), now.under?.line ? 3.5 : 2.5, old ? [6, 5] : [])
    const spots = spotsOf(now.s)
    if (['points', 'crease'].includes(now.s.by) && (now.drag?.moved || !now.run.length || now.work)) stroke([...spots.map((x) => x.at), ...(now.s.closed && spots.length > 2 ? [spots[0].at] : [])], css('--accent'), 1.5, [3, 4])
    for (const x of spots) dot(x.at, now.under?.key === x.key ? '#ff7a00' : css('--accent'), now.under?.key === x.key ? 7 : 5)
    // Its length by its middle, and how far off the scan where that is most: beside the line, never on it.
    if (!old) now.signs?.forEach((x, i) => sign(onSheet(x.at), x.text, css(x.colour), i ? 1 : -1))
    // From where to where a tube is to be followed.
    if (now.s.by === 'tube' && now.s.start && !now.s.dir && now.cursor) stroke([now.s.start, now.cursor], css('--accent'), 1.5, [3, 4])
  }

  // ---- the pointer: a plain left press is the box's, the rest turns and moves the view as ever

  const taking = () => !picking() && !['project', 'offset'].includes(now.s.by)
  const ours = (e) => e.target === canvas && e.isPrimary && !e.shiftKey && !e.altKey && taking()
  /** What the curve is laid on, under the pointer: { at, normal }. */
  function ground(e) {
    if (typeof now.s.on === 'number' && now.s.by !== 'meet' && now.s.by !== 'tube') {
      const hit = viewer().partAt(e)
      return hit && !hit.cap ? { at: hit.at, normal: hit.normal } : null
    }
    const hit = hitAt(e)
    return hit && { at: hit.at, normal: outOf(hit) }
  }
  /** A place of it, or the line itself, under the pointer: { key } or { line: true, i, at }. */
  function under(e) {
    const p = spot(e)
    let best = null
    for (const x of spotsOf(now.s)) {
      const q = onSheet(x.at)
      const off = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (off <= (best?.off ?? NEAR)) best = { key: x.key, off }
    }
    if (best || !['points', 'crease'].includes(now.s.by)) return best
    const on = nearestOn(p, now.run, onSheet)
    return on && on.off <= NEAR ? { line: true, i: on.i, at: on.at } : null
  }
  const down = (e) => {
    if (!ours(e) || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    now.drag = { at: under(e), start: spot(e), moved: false }
    // The keys are the view's from here on, not those of the field used last.
    if (el.contains(document.activeElement)) document.activeElement.blur()
    view.setPointerCapture(e.pointerId)
  }
  const move = (e) => {
    const d = now.drag
    if (d) {
      e.stopPropagation()
      if (!d.far && Math.hypot(...spot(e).map((v, i) => v - d.start[i])) < 4) return
      d.far = true
      const hit = d.at?.key !== undefined && ground(e)
      if (!hit) return
      d.moved = true
      now.s = put(now.s, d.at.key, hit.at)
      // Held still, the curve is seen as it would be.
      clearTimeout(now.rest)
      now.rest = setTimeout(later, REST_MS)
      return lay()
    }
    if (e.buttons || !taking()) return
    const was = now.under
    now.under = e.target === canvas ? under(e) : null
    const waits = now.s.by === 'tube' && now.s.start && !now.s.dir
    now.cursor = waits && e.target === canvas ? (hitAt(e)?.at ?? null) : null
    if (waits || !same(was, now.under)) draw()
  }
  const up = (e) => {
    const d = now.drag
    if (!d) return
    e.stopPropagation()
    now.drag = null
    const press = pressWas(d)
    if (press === 'drag') return change(now.s)
    if (press === 'turn') return undefined
    if (e.ctrlKey || e.metaKey) return d.at?.key === undefined ? undefined : takeOut(d.at.key)
    if (d.at?.key !== undefined && !(now.s.by === 'tube' && !now.s.dir)) return undefined
    const hit = ground(e)
    if (!hit) return host.say(typeof now.s.on === 'number' ? t('There is nothing of the body there.') : t('There is nothing of the scan there.'), { warn: true })
    return change(clicked(now.s, d.at?.line ? d.at.at : hit.at, { normal: hit.normal, between: d.at?.line ? betweenAt(now.s.points, now.run, d.at.i) : null }))
  }
  const takeOut = (key) => {
    now.under = null
    change(put(now.s, key, null))
    if (now.s.by === 'meet') fields()
  }
  const keys = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !taking() || e.target.closest?.('input, select, textarea, button, dialog[open]')) return
    if (e.key === 'Enter' && now.built && !now.work) host.ok()
    else if (e.key === 'Backspace' && lastSpot(now.s) !== undefined) takeOut(lastSpot(now.s))
    else if (e.key === 'Delete' && now.under?.key !== undefined) takeOut(now.under.key)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const heard = [['pointerdown', down], ['pointermove', move], ['pointerup', up]]
  /** An undo while the box is open can leave the curve as it was some changes ago: the box shows what stands. */
  async function asItStands() {
    now.seq = session.state.seq
    const full = await featureFull(now.id).catch(() => null)
    if (now.gone || now.work || !full?.source || (same(full.source, now.sent?.source) && Boolean(full.smooth) === now.sent.smooth)) return
    now.s = stateOf(full)
    now.sent = { source: sourceOf(now.s), smooth: now.s.smooth }
    now.built = whyNot(full) === null
    by.value = now.s.by
    smooth.checked = now.s.smooth
    fields()
    host.say(now.built ? '' : plainly(whyNot(full)), { bad: true })
    if (now.built) await read(null)
    lay()
    host.sync()
  }
  // Another's step: undone, the curve of this box is gone and is made anew with the next change.
  const state = on('state', () => {
    if (now.gone || now.work || now.id === null || now.seq === session.state.seq) return
    if (session.state.features.some((f) => f.id === now.id)) return void asItStands()
    Object.assign(now, { id: null, sent: null, built: false, told: null, run: [] })
    if (was) host.say(t('This feature is gone from the part.'), { bad: true })
    lay()
    host.sync()
  })

  async function begin() {
    fields()
    if (!hasTriangles()) return host.say(t('This scan is points alone: a curve is read off its triangles.'), { bad: true })
    said.textContent = t('Reading the scan…')
    await scanRead()
    await scanWhole()
    if (now.gone) return
    // It is clicked: there to be seen while the box is open.
    if (!isShown().scan) (now.lent = true), setShown({ scan: true })
    overView()
    form = draw
    for (const [what, fn] of heard) view.addEventListener(what, fn, { capture: true })
    window.addEventListener('keydown', keys, true)
    view.classList.add('rg-held')
    if (was) {
      now.seq = session.state.seq
      await read(null)
    } else if (sourceOf(now.s)) later()
    lay()
    host.sync()
  }
  begin().catch((err) => now.gone || host.say(err.message, { bad: true }))

  return {
    ready: () => now.built && !now.work && now.id !== null && Boolean(sourceOf(now.s)),
    enter: () => host.say(wants(now.s) ?? '', { warn: true }),
    async make() {
      let warn = ''
      if (across.checked && now.told?.start) {
        const { at, way } = now.told.start
        const on = { kind: 'oriented', point: at, normal: way }
        const name = session.state.features.find((f) => f.id === now.id)?.name
        const r = await quietly('reverse_feature_add', { feature: { kind: 'sketch', name: t('Across {name}', { name }), plane: on, sketch: await crossOn(on, at) } })
        if (!r.ok) warn = plainly(r.error)
      }
      joinSteps(now.steps, session.state.steps)
      setShown({ sketch: { [now.id]: true } })
      return { ok: true, json: null, from: now.steps, warn }
    },
    async undo() {
      now.again = false
      clearTimeout(now.rest)
      await now.work
      if (!now.mark || session.state.steps <= now.steps) return true
      const r = await quietly('history_restore', { checkpoint: now.mark })
      if (!r.ok) throw new Error(plainly(r.error))
      now.mark = null
      await host.shape()
      return true
    },
    focus: () => by.focus(),
    dispose() {
      now.gone = true
      clearTimeout(now.rest)
      state()
      for (const [what, fn] of heard) view.removeEventListener(what, fn, { capture: true })
      window.removeEventListener('keydown', keys, true)
      view.classList.remove('rg-held')
      endPick(null)
      if (now.lent) setShown({ scan: false })
      draw()
      form = null
    },
  }
}
