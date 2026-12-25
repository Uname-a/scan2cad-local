// SPDX-License-Identifier: AGPL-3.0-only
// Sketches begun in Studio: "Sketch from the scan's cut" (STUDIO.md W28,
// PARITY.md X12) — what the tool's box holds for it, a plane dragged along its
// normal by an arrow in the view, or turned about an axis, the scan's cut there
// drawn as it moves, lines and arcs fitted to it when it rests — and the start
// of an empty sketch.
//
// While it moves the cut is made in the window, off the scan's own triangles
// (scan.js); until they are read, and for a scan that has none, the engine is
// asked (scanCut). The fit is the engine's (reverse_section_stack with its
// pieces: what reverse_section_fit gives, with no section to keep); only "Make
// the sketch" changes the part. The sketch is then fitted by the engine on the
// same cut at the same tolerance, so its pieces know their points of the scan.

import { t, tn } from '../i18n.js'
import { len, lenAsIs, lenText, tu, unitWord } from '../lengths.js'
import { materialSide, scanCut } from '../sketchmath.js'
import { DETAIL, askFit, frameAt, levelsOf, makeCalls, piecePlaces, reachAlong } from './cutmaths.js'
import { pickResolver } from './formmodel.js'
import { showHandle } from './handle.js'
import { lying, nameOf, now as regions, regionOf } from './regions.js'
import { cutAt, hasTriangles, scanNow, scanWhole } from './scan.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, pick, viewer } from './view.js'

const quietly = (tool, args) => call(tool, args, { quiet: true })
async function read(tool, args) {
  const r = await quietly(tool, args)
  if (!r.ok) throw new Error(plainly(r.error))
  return r
}
/** On a face of the part itself, and on a plane fitted to the scan, the scan is read this far inside it, mm: the cut there would run along the face's scatter. */
const INSIDE = 0.25
/** A band's depth either side of the plane at first, mm. */
const BAND = 1.5
/** The plane at rest for so long, its lines and arcs are fitted, ms. */
const REST_MS = 250
const r3 = (v) => Math.round(v * 1000) / 1000 + 0
const middle = (b) => b.min.map((v, i) => (v + b.max[i]) / 2)

const boundsNow = () => session.state?.scan?.bounds ?? viewer()?.bounds() ?? { min: [-50, -50, -50], max: [50, 50, 50] }

/** An empty sketch's first pieces, for the engine keeps none without: two construction lines crossing by the part's middle, or by the place given. */
export async function crossOn(plane, by = middle(boundsNow())) {
  const r = await read('reverse_plane_describe', { plane, point: by })
  const [u, v] = (r.json?.point?.at ?? [0, 0]).map(r3)
  return {
    entities: [
      { kind: 'line', a: [u - 10, v], b: [u + 10, v], construction: true },
      { kind: 'line', a: [u, v - 10], b: [u, v + 10], construction: true },
    ],
  }
}

/**
 * The box's form, drawn into el. host: { say(text, { bad }), sync() (what can be done now changed), picked() (a pick
 * ended), ok() }. Returns what toolbox.js OWN says a form of a box's own has.
 */
export function cutForm(el, host) {
  /**
   * at: mm along the plane's normal; on a coordinate plane the coordinate. frame: the plane's, at none; through an axis,
   * at angle 0. side: which way of its normal the material is, 1 or -1; null on a plane that lies on no surface. what:
   * 'cut', 'band' or 'levels'. drawn: the cut as it is drawn, chains or loose pieces.
   */
  const now = { plane: { kind: 'world', axis: 'z' }, axis: null, angleDeg: 0, frame: null, at: null, what: 'cut', levels: [], drawn: [], cuts: 0, fitted: null, gone: false, face: null, region: null, side: null, stale: true }
  const elements = (session.state?.elements ?? []).filter((x) => x.kind === 'plane' && x.fit)
  const axes = (session.state?.elements ?? []).filter((x) => ['line', 'cylinder', 'cone', 'circle'].includes(x.kind) && x.fit)
  const row = (label, id, ...rest) => make('div', { class: 'cut-line' }, make('label', { for: id, text: label }), ...rest)
  const mm = () => make('span', { class: 'dim', text: unitWord() })
  const named = (list) => list.map((x) => make('option', { value: `e${x.id}`, text: x.name }))

  const where = make(
    'select',
    { id: 'cut-where' },
    ...['x', 'y', 'z'].map((a) => make('option', { value: a, text: t('Square to {axis}', { axis: a.toUpperCase() }) })),
    ...named(elements),
    make('option', { value: 'face', text: t('A flat face of the part'), hidden: true }),
    make('option', { value: 'region', text: t('A flat region of the scan'), hidden: true }),
    make('option', { value: 'axis', text: t('Through an axis') }),
  )
  where.value = 'z'
  const face = make('button', { class: 'small', text: t('Pick a face'), title: t('Click a flat face of the part in the view, or a flat region of the scan') })
  const at = make('input', { type: 'number', id: 'cut-at', 'data-mm': '', step: '0.1', title: t('Drag the arrow in the view, or type the distance along the plane’s normal') })
  const atRow = row(t('Distance'), 'cut-at', at, mm())
  const axis = make('select', { id: 'cut-axis' }, ...['x', 'y', 'z'].map((a) => make('option', { value: a, text: a.toUpperCase() })), ...named(axes))
  axis.value = 'z'
  const angle = make('input', { type: 'number', id: 'cut-angle', step: '1', min: '0', max: '360', value: '0', title: t('Drag the dot in the view, or type the angle') })
  const half = make('input', { type: 'checkbox', id: 'cut-half' })
  half.checked = true
  const axisRows = make('div', { class: 'cut-rows', hidden: true }, row(t('Axis'), 'cut-axis', axis), row(t('Angle'), 'cut-angle', angle, make('span', { class: 'dim', text: '°' })), make('label', { class: 'cut-tick' }, half, make('span', { text: t('Only the half on that side of the axis') })))
  // On a fitted plane itself: which side the scan is read on, and the other.
  const other = make('button', { class: 'small', text: t('Other side') })
  const inside = make('div', { class: 'cut-line', hidden: true }, make('span', { class: 'dim', text: tu('The scan is cut {n} mm off the plane, on the side the arrow points to: the plane itself lies in its surface.', { n: lenAsIs(INSIDE) }) }), other)

  const what = make('select', { id: 'cut-what' }, make('option', { value: 'cut', text: t('The cut at the plane') }), make('option', { value: 'band', text: t('The outline of a band') }), make('option', { value: 'levels', text: t('Several levels on one sheet') }))
  const band = make('input', { type: 'number', id: 'cut-band', 'data-mm': '', step: '0.1', min: '0.05', value: String(BAND) })
  const bandRow = make('div', { class: 'cut-rows', hidden: true }, row(t('Either side'), 'cut-band', band, mm()), make('p', { class: 'dim small cut-said', text: t('The scan seen square through so much of it either side of the plane: for a thin sheet, bent or stamped, whose edge and holes one cut misses.') }))
  const keep = make('button', { class: 'small', text: t('Add this level') })
  const chips = make('div', { class: 'cut-chips' })
  const levelRow = make('div', { class: 'cut-rows', hidden: true }, chips, keep)

  const detail = make('input', { type: 'range', id: 'cut-detail', min: '0', max: '1', step: '0.05', value: String(DETAIL), title: t('Few, long pieces on the left; every small feature a piece of its own on the right') })
  const T = make('input', { type: 'number', id: 'cut-T', 'data-mm': '', step: '0.01', min: '0', value: String(session.T ?? 0.1) })
  const accept = make('input', { type: 'checkbox', id: 'cut-accept' })
  const fit = make('button', { class: 'small', text: t('Show the lines and arcs'), hidden: true })
  const said = make('p', { class: 'cut-said', role: 'status' })
  el.append(
    make(
      'div',
      { class: 'cut-form' },
      make('h3', { text: t('Where to cut') }),
      row(t('Plane'), 'cut-where', where, face),
      atRow,
      axisRows,
      inside,
      make('h3', { text: t('What to make from it') }),
      row(t('Take'), 'cut-what', what),
      bandRow,
      levelRow,
      row(t('Detail'), 'cut-detail', detail),
      row(t('Tolerance'), 'cut-T', T, mm()),
      make('label', { class: 'cut-tick' }, accept, make('span', { text: t('Take the relations that hold within the scan’s noise') })),
      fit,
      said,
    ),
  )

  const onFace = () => now.plane.kind === 'bodyFace'
  const turns = () => where.value === 'axis'
  /** Where the scan is read for a sketch at that distance. */
  const readAt = (v) => (now.side && v === 0 ? now.side * INSIDE : v)
  const levels = () => (now.what === 'levels' ? levelsOf(now.levels, now.at) : [now.at])
  /** The levels as they are read now: also the one the plane stands at, not yet kept. */
  const looked = () => (now.what === 'levels' ? levelsOf([...now.levels, now.at], now.at) : [now.at]).map(readAt)
  const planeNow = () => (turns() ? { ...now.plane, angleDeg: now.angleDeg } : now.plane)
  const element = (plane) => elements.find((e) => plane.kind === 'plane' && e.id === plane.id)
  const frame = (v = 0) => frameAt(now.frame, turns() ? { turn: now.angleDeg } : { at: v })
  const bandNow = () => (Number(band.value) > 0 ? Number(band.value) : null)
  const tolerance = () => (Number(T.value) > 0 ? Number(T.value) : null)
  /** What the fit goes by: another, and what was fitted is no more. */
  const asks = () => JSON.stringify([planeNow(), now.what, looked(), now.what === 'band' && bandNow(), Number(detail.value), tolerance()])
  /** The side the material is on: a face of the part looks out of it; a fitted plane may look either way, so the scan is asked. */
  async function sideOf(plane, f, least, most) {
    // Both look out of the material: a face of the part, and a region of the scan.
    if (plane.kind === 'bodyFace' || plane.kind === 'oriented') return -1
    const x = element(plane)
    if (x?.source?.type !== 'fitted') return null
    const near = await quietly('scan_nearest', { at: { point: x.fit.center } })
    return materialSide(f.normal, near.json?.normal ?? null, least, most)
  }

  // ---- what is drawn in the view

  function show() {
    if (!now.frame) return
    const f = frame(readAt(now.at ?? 0))
    const put = (g) => ([u, v]) => g.origin.map((o, i) => o + u * g.basisU[i] + v * g.basisV[i])
    const b = boundsNow()
    // The plane itself, as far as the part goes; through an axis, the half that is taken.
    const [us, vs] = [f.basisU, f.basisV].map((d) => reachAlong(b, f.origin, d))
    const m = Math.max(us.most - us.least, vs.most - vs.least) * 0.06
    const [u0, u1, v0, v1] = [turns() && half.checked ? 0 : us.least - m, us.most + m, vs.least - m, vs.most + m]
    // Which way the scan is read, on a plane fitted to it: an arrow onto its middle.
    const arrow = inside.hidden ? [] : [[[0, 0, -1.2], [0, 0, 0]], [[0.15, 0.15, -0.35], [0, 0, 0], [-0.15, -0.15, -0.35]]].map((line) => ({ points: line.map(([u, v, w]) => (element(now.plane)?.fit.center ?? now.plane.point).map((o, i) => o + 2 * m * (u * f.basisU[i] + v * f.basisV[i] + now.side * w * f.normal[i]))), colour: '--ink' }))
    viewer()?.setDrawn([
      { points: [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [u0, v0]].map(put(f)), colour: '--hint-sym' },
      ...now.drawn,
      ...(now.fitted?.pieces ?? []).flatMap(({ level, ...p }) => piecePlaces(p, turns() && half.checked).map((run) => ({ points: run.map(put(frame(level))), colour: '--accent' }))),
      ...arrow,
    ])
  }

  /** The handle that drags the plane, or turns it. */
  function handle() {
    if (now.gone || !now.frame || now.at === null) return showHandle(null)
    const b = boundsNow()
    const c = middle(b)
    const f = now.frame
    const off = c.map((v, i) => v - f.origin[i])
    const k = (d) => off.reduce((s, v, i) => s + v * d[i], 0)
    // On the plane, by the part's middle; turned, on a circle round the axis outside the part.
    const cut = turns()
      ? (() => {
          const centre = f.origin.map((o, i) => o + f.basisV[i] * k(f.basisV))
          const r = 0.55 * Math.hypot(...b.max.map((v, i) => v - b.min[i]))
          return { turn: { centre, axis: f.basisV, start: centre.map((o, i) => o + f.basisU[i] * r) }, most: 360 }
        })()
      : { at: f.origin.map((o, i) => o + f.basisU[i] * k(f.basisU) + f.basisV[i] * k(f.basisV)), dir: f.normal, most: Number(at.max) }
    showHandle({
      kind: 'cut',
      value: { at: now.at, angleDeg: now.angleDeg },
      cut,
      running: () => false,
      set: (path, v) => (path === 'at' ? setAt(v) : setAngle(v)),
      preview: () => {},
      takeBack: () => {},
      ok: () => host.ok(),
    })
  }

  // ---- the cut, read as it moves: one at a time, and where it moved on meanwhile once more

  let rest = null
  let reading = false
  let again = false
  let turn = 0
  function moved() {
    now.fitted = null
    now.stale = true
    said.textContent = ''
    clearTimeout(rest)
    cut()
  }
  /** What is drawn of the cut at each level: made here from the scan's triangles, or by the engine. */
  async function cutsAt(offsets) {
    if (scanNow()) return Promise.all(offsets.map(async (v) => ({ ends: await cutAt(frame(v)), colour: '--measure' })))
    const out = []
    for (const v of offsets) {
      const f = frame(v)
      for (const c of await scanCut(read, planeNow(), turns() ? 0 : v)) out.push({ points: (c.closed ? [...c.points, c.points[0]] : c.points).map(([a, b]) => f.origin.map((o, i) => o + a * f.basisU[i] + b * f.basisV[i])), colour: '--measure' })
    }
    return out
  }
  async function cut() {
    if (now.gone || !now.frame) return
    if (reading) {
      again = true
      return
    }
    reading = true
    const mine = turn
    const of = asks()
    // A band by the cuts at its two ends.
    const b = now.what === 'band' ? bandNow() : null
    try {
      const drawn = await cutsAt(b ? [now.at - b, now.at + b] : looked())
      if (now.gone) return
      if (mine === turn) {
        now.drawn = drawn
        show()
      }
      if (mine === turn && of === asks()) {
        now.cuts = drawn.filter((d) => (d.ends ?? d.points).length).length
        now.stale = false
        said.textContent = now.cuts ? '' : t('The scan is not cut here: move the plane.')
        host.sync()
        clearTimeout(rest)
        if (now.cuts && !b) rest = setTimeout(fitNow, REST_MS)
      } else again = true
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
    } finally {
      reading = false
      if (again) {
        again = false
        cut()
      }
    }
  }

  // ---- the lines and arcs, by the engine

  let fitting = false
  async function fitNow() {
    clearTimeout(rest)
    if (now.gone || now.stale || !now.cuts) return
    if (!tolerance()) return host.say(t('The tolerance is more than 0.'), { bad: true })
    if (now.what === 'band' && !bandNow()) return host.say(t('The band is more than 0 deep.'), { bad: true })
    if (fitting) return void (rest = setTimeout(fitNow, REST_MS))
    host.say('')
    const of = asks()
    fitting = true
    said.textContent = t('Fitting…')
    try {
      const pieces = now.what === 'band' ? await bandPieces() : await levelPieces()
      if (now.gone || of !== asks()) return
      // A whole circle comes as an arc all the way round.
      const kindOf = (p) => (p.kind === 'arc' && Math.abs(p.sweep) > 2 * Math.PI - 0.001 ? 'circle' : p.kind)
      const n = (kind) => pieces.filter((p) => kindOf(p) === kind).length
      const counts = [n('line') && tn(n('line'), '{n} line', '{n} lines'), n('arc') && tn(n('arc'), '{n} arc', '{n} arcs'), n('circle') && tn(n('circle'), '{n} circle', '{n} circles')].filter(Boolean)
      if (!counts.length) return void (said.textContent = t('Nothing here to fit lines and arcs to.'))
      const off = Math.max(...pieces.map((p) => p.residual?.max).filter(Number.isFinite))
      now.fitted = { pieces }
      said.textContent = [`${counts.join(', ')}.`, Number.isFinite(off) ? tu('The scan strays {n} mm from them at most.', { n: len(off, off < 0.01 ? 3 : 2) }) : ''].filter(Boolean).join(' ')
      show()
    } catch (err) {
      if (now.gone || of !== asks()) return
      said.textContent = ''
      host.say(err.message, { bad: true })
    } finally {
      fitting = false
    }
  }
  async function levelPieces() {
    const offsets = turns() ? [0] : looked()
    const { json } = await read('reverse_section_stack', askFit({ plane: planeNow(), offsets, detail: Number(detail.value), tolerance: tolerance() }))
    return (json?.levels ?? []).flatMap((l) => l.chains.flatMap((c) => (c.pieces ?? []).map((p) => ({ ...p, level: l.offset }))))
  }
  /** Seen through a band, the engine fits only into a sketch: made, read and taken back. */
  async function bandPieces() {
    const before = (await read('history_checkpoint', {})).json?.checkpoint
    const [{ tool, args }] = calls()
    const r = await quietly(tool, args)
    const id = r.json?.feature?.id
    const full = id === undefined ? null : (await read('reverse_feature_list', { feature: id, detail: 'full' })).json
    if (before && r.state) await quietly('history_restore', { checkpoint: before })
    if (!r.ok) throw new Error(plainly(r.error))
    const f = full?.id === id ? full : full?.features?.find((x) => x.id === id)
    return (f?.sketch?.entities ?? []).filter((e) => !e.construction && ['line', 'arc', 'circle'].includes(e.kind)).map((e) => ({ ...e, level: now.at }))
  }

  const calls = () => makeCalls({ plane: planeNow(), offsets: turns() ? [0] : levels(), inside: readAt(levels()[0]) - levels()[0], band: now.what === 'band' ? bandNow() : null, half: turns() && half.checked, detail: Number(detail.value), tolerance: tolerance(), accept: accept.checked })

  // ---- the box

  function setAt(v, from) {
    now.at = Math.max(Number(at.min), Math.min(Number(at.max), r3(v)))
    if (from !== at) at.value = String(now.at)
    settled()
  }
  function setAngle(v, from) {
    now.angleDeg = r3(((v % 360) + 360) % 360)
    if (from !== angle) angle.value = String(now.angleDeg)
    settled()
  }
  /** After any of it changed. */
  function settled() {
    inside.hidden = now.at !== 0 || !now.side || onFace() || turns()
    keep.disabled = now.levels.includes(now.at)
    handle()
    moved()
  }

  /** Another plane: its frame asked for, and the cut in the middle of the part, or on the plane where that is one of the part's own. */
  async function setPlane(plane) {
    const mine = ++turn
    host.say('')
    try {
      const { json } = await read('reverse_plane_describe', { plane: plane.kind === 'radial' ? { ...plane, angleDeg: 0 } : plane })
      if (now.gone || mine !== turn) return
      const f = json.frame ?? json
      const { least, most } = reachAlong(boundsNow(), f.origin, f.normal)
      const side = plane.kind === 'radial' ? null : await sideOf(plane, f, least, most)
      if (now.gone || mine !== turn) return
      Object.assign(now, { plane, side, frame: { origin: f.origin, normal: f.normal, basisU: f.basisU, basisV: f.basisV }, drawn: [], levels: [] })
      drawChips()
      if (plane.kind === 'radial') {
        now.at = 0
        return setAngle(now.angleDeg)
      }
      at.min = String(r3(least))
      at.max = String(r3(most))
      setAt(plane.kind === 'world' ? (least + most) / 2 : 0)
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
    }
  }
  const axisRef = () => (axis.value[0] === 'e' ? { kind: 'element', id: Number(axis.value.slice(1)) } : { kind: 'world', axis: axis.value })

  function drawChips() {
    chips.replaceChildren(
      ...levelsOf(now.levels, now.at ?? 0)
        .filter(() => now.levels.length)
        .map((v) => make('button', { class: 'small', title: t('Take this level out'), text: `${lenText(v)} ×`, click: () => ((now.levels = now.levels.filter((x) => x !== v)), drawChips(), settled()) })),
    )
    if (!now.levels.length) chips.append(make('span', { class: 'dim small', text: t('Drag the plane to each level and add it.') }))
  }

  let last = 'z'
  where.onchange = () => {
    const v = where.value
    last = v
    axisRows.hidden = v !== 'axis'
    atRow.hidden = v === 'axis'
    for (const o of what.options) o.disabled = v === 'axis' && o.value === 'levels'
    if (v === 'axis' && now.what === 'levels') (what.value = 'cut'), what.onchange()
    if (v === 'face' || v === 'region') setPlane(now[v])
    else if (v === 'axis') setPlane({ kind: 'radial', axis: axisRef() })
    else setPlane(v[0] === 'e' ? { kind: 'plane', id: Number(v.slice(1)) } : { kind: 'world', axis: v })
  }
  axis.onchange = () => setPlane({ kind: 'radial', axis: axisRef() })
  angle.oninput = () => angle.value.trim() !== '' && Number.isFinite(Number(angle.value)) && setAngle(Number(angle.value), angle)
  angle.onchange = () => (angle.value = String(now.angleDeg))
  half.onchange = show
  face.onclick = async () => {
    host.say('')
    const p = await pick('face', { hint: regions.list?.regions.length ? t('Click a flat face of the part, or a flat region of the scan') : t('Click a flat face of the part'), regions: true })
    host.picked()
    if (!p || now.gone) return
    if (p.region !== undefined) return onRegion(p.region)
    if (p.kind && p.kind !== 'plane') return host.say(t('That face is not flat: pick another.'), { bad: true })
    try {
      const got = await pickResolver(quietly)('face', p)
      if (now.gone) return
      if (!got) return host.say(t('The engine finds nothing there: pick it again, a little to the side.'), { bad: true })
      now.face = { kind: 'bodyFace', body: got.body, face: got.value }
      where.querySelector('[value="face"]').hidden = false
      where.value = 'face'
      where.onchange()
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
      where.value = last
    }
  }
  /** On a flat region: the plane through it, looking out of the scan. */
  function onRegion(id) {
    const r = regionOf(id)
    if (!r) return
    if (r.kind !== 'flat') return host.say(t('That region is not flat: pick another.'), { bad: true })
    const l = lying(r)
    now.region = { kind: 'oriented', point: l.at, normal: l.normal }
    const o = where.querySelector('[value="region"]')
    o.textContent = nameOf(r)
    o.hidden = false
    where.value = 'region'
    where.onchange()
  }
  other.onclick = () => {
    now.side = -now.side
    moved()
  }
  at.oninput = () => at.value.trim() !== '' && Number.isFinite(Number(at.value)) && setAt(Number(at.value), at)
  at.onchange = () => (at.value = String(now.at))
  what.onchange = () => {
    now.what = what.value
    bandRow.hidden = now.what !== 'band'
    levelRow.hidden = now.what !== 'levels'
    fit.hidden = now.what !== 'band'
    settled()
  }
  keep.onclick = () => {
    now.levels = levelsOf([...now.levels, now.at], now.at)
    drawChips()
    settled()
  }
  band.oninput = () => bandNow() && moved()
  // The cut is the same: only its pieces are fitted anew.
  detail.oninput = T.oninput = () => {
    now.fitted = null
    show()
    clearTimeout(rest)
    if (now.what !== 'band') rest = setTimeout(fitNow, REST_MS)
    host.sync()
  }
  fit.onclick = fitNow

  drawChips()
  if (host.preset?.region !== undefined) onRegion(host.preset.region)
  else if (host.preset?.plane?.kind === 'plane' && where.querySelector(`[value="e${host.preset.plane.id}"]`)) (where.value = `e${host.preset.plane.id}`), where.onchange()
  else setPlane(now.plane)
  // The scan's own triangles, for the cut to follow the hand: the engine cuts until they are here.
  if (hasTriangles()) scanWhole().then((got) => got && !now.gone && now.frame && moved(), (err) => console.warn(err.message))
  return {
    ready: () => !now.stale && now.cuts > 0 && Boolean(tolerance()) && (now.what !== 'band' || Boolean(bandNow())),
    enter: () => {},
    async make() {
      let first = null
      for (const { tool, args } of calls()) {
        const r = await quietly(tool, first ? { sketch: first.json.feature?.id ?? first.json.id, ...args } : args)
        if (!r.ok || r.json?.result?.status === 'failed') return r
        first ??= r
      }
      return first
    },
    focus: () => at.focus(),
    handle,
    dispose() {
      now.gone = true
      clearTimeout(rest)
      endPick(null)
      viewer()?.setDrawn([])
    },
  }
}
