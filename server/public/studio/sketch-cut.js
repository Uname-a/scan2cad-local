// SPDX-License-Identifier: AGPL-3.0-only
// Sketches begun in Studio: "Sketch from the scan's cut" (STUDIO.md W28) — what
// the tool's box holds for it, a plane and a distance along its normal, the
// scan's cut there drawn in the view as it moves, lines and arcs fitted to it —
// and the start of an empty sketch.
//
// The cut and the fit are read (reverse_section_outline, reverse_section_stack
// with its pieces: what reverse_section_fit gives, with no section to keep);
// only "Make the sketch" changes the part. The sketch is then fitted by the
// engine on the same cut at the same tolerance, so its pieces know their points
// of the scan.

import { t, tn } from '../i18n.js'
import { inches, len, lenAsIs, lenText, tu, unitWord } from '../lengths.js'
import { materialSide, scanCut } from '../sketchmath.js'
import { pickResolver } from './formmodel.js'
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
/** Ends of the cut's lines nearer than this are joined before the fit, mm: a scan has holes. */
const CLOSE_GAPS = 0.5
/** On a face of the part itself, and on a plane fitted to the scan, the scan is read this far inside it, mm: the cut there would run along the face's scatter. */
const INSIDE = 0.25
const SETTLE_MS = 40
const r3 = (v) => Math.round(v * 1000) / 1000 + 0

const boundsNow = () => session.state?.scan?.bounds ?? viewer()?.bounds() ?? { min: [-50, -50, -50], max: [50, 50, 50] }

/** An empty sketch's first pieces, for the engine keeps none without: two construction lines crossing by the part's middle. */
export async function crossOn(plane) {
  const b = boundsNow()
  const r = await read('reverse_plane_describe', { plane, point: b.min.map((v, i) => (v + b.max[i]) / 2) })
  const [u, v] = (r.json?.point?.at ?? [0, 0]).map(r3)
  return {
    entities: [
      { kind: 'line', a: [u - 10, v], b: [u + 10, v], construction: true },
      { kind: 'line', a: [u, v - 10], b: [u, v + 10], construction: true },
    ],
  }
}

/** A fitted piece as points on the plane. */
function pointsOf(p) {
  const round = (c, r, from, sweep) => Array.from({ length: 49 }, (_, i) => [c[0] + r * Math.cos(from + (sweep * i) / 48), c[1] + r * Math.sin(from + (sweep * i) / 48)])
  const c = p.center ?? p.c
  if (p.kind === 'line') return [p.a, p.b]
  return c ? round(c, p.radius ?? p.r, p.start ?? 0, p.sweep ?? 2 * Math.PI) : []
}

/**
 * The box's form, drawn into el. host: { say(text, { bad }), sync() (what can be done now changed), picked() (a pick
 * ended) }. Returns { ready(): whether there is a fit to make a sketch of, enter(), make(): the tool's answer, dispose() }.
 */
export function cutForm(el, host) {
  /** at: mm along the plane's normal; on a coordinate plane the coordinate. frame: the plane's, at none. side: which way of its normal the material is, 1 or -1; null on a plane that lies on no surface. */
  const now = { plane: { kind: 'world', axis: 'z' }, frame: null, at: null, chains: [], fitted: null, gone: false, face: null, side: null }
  const elements = (session.state?.elements ?? []).filter((x) => x.kind === 'plane' && x.fit)
  const where = make(
    'select',
    { id: 'cut-where' },
    ...['x', 'y', 'z'].map((a) => make('option', { value: a, text: t('Square to {axis}', { axis: a.toUpperCase() }) })),
    ...elements.map((x) => make('option', { value: `e${x.id}`, text: x.name })),
    make('option', { value: 'face', text: t('A flat face of the part'), hidden: true }),
  )
  where.value = 'z'
  const face = make('button', { class: 'small', text: t('Pick a face'), title: t('Click a flat face of the part in the view') })
  const range = make('input', { type: 'range', step: 'any', 'aria-label': t('Distance along the plane’s normal') })
  const at = make('input', { type: 'number', id: 'cut-at', 'data-mm': '', step: '0.1' })
  const T = make('input', { type: 'number', id: 'cut-T', 'data-mm': '', step: '0.01', min: '0', value: String(session.T ?? 0.1) })
  const fit = make('button', { class: 'small', text: t('Fit lines and arcs') })
  const said = make('p', { class: 'cut-said', role: 'status' })
  // On a fitted plane itself: which side the scan is read on, and the other.
  const other = make('button', { class: 'small', text: t('Other side') })
  const inside = make('div', { class: 'cut-line', hidden: true }, make('span', { class: 'dim', text: tu('The scan is cut {n} mm off the plane, on the side the arrow points to: the plane itself lies in its surface.', { n: lenAsIs(INSIDE) }) }), other)
  el.append(
    make(
      'div',
      { class: 'cut-form' },
      make('h3', { text: t('Where to cut') }),
      make('div', { class: 'cut-line' }, make('label', { for: 'cut-where', text: t('Plane') }), where, face),
      make('div', { class: 'cut-line' }, make('label', { for: 'cut-at', text: t('Distance') }), at, make('span', { class: 'dim', text: unitWord() })),
      range,
      inside,
      make('h3', { text: t('What to make from it') }),
      make('div', { class: 'cut-line' }, make('label', { for: 'cut-T', text: t('Tolerance') }), T, make('span', { class: 'dim', text: unitWord() }), fit),
      said,
    ),
  )

  const onFace = () => now.plane.kind === 'bodyFace'
  /** Where the scan is read for a sketch at that distance. */
  const reads = () => (now.side && now.at === 0 ? now.side * INSIDE : now.at)
  const element = (plane) => elements.find((e) => plane.kind === 'plane' && e.id === plane.id)
  /** The side the material is on: a face of the part looks out of it; a fitted plane may look either way, so the scan is asked. */
  async function sideOf(plane, frame, least, most) {
    if (plane.kind === 'bodyFace') return -1
    const x = element(plane)
    if (x?.source?.type !== 'fitted') return null
    const near = await quietly('scan_nearest', { at: { point: x.fit.center } })
    return materialSide(frame.normal, near.json?.normal ?? null, least, most)
  }
  const world = (d) => ([u, v]) => now.frame.origin.map((o, i) => o + u * now.frame.basisU[i] + v * now.frame.basisV[i] + d * now.frame.normal[i])

  function show() {
    if (!now.frame) return
    const put = world(reads())
    // The plane itself, as far as the part goes.
    const b = boundsNow()
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [0, 1, 2].map((i) => (k & (1 << i) ? b.max[i] : b.min[i]) - now.frame.origin[i]))
    const { basisU, basisV, normal } = now.frame
    const [us, vs] = [basisU, basisV].map((d) => corners.map((c) => c.reduce((s, x, i) => s + x * d[i], 0)))
    const m = Math.max(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)) * 0.06
    // Which way the scan is read, on a plane fitted to it: an arrow onto its middle.
    const arrow = inside.hidden ? [] : [[[0, 0, -1.2], [0, 0, 0]], [[0.15, 0.15, -0.35], [0, 0, 0], [-0.15, -0.15, -0.35]]].map((line) => ({ points: line.map(([u, v, w]) => element(now.plane).fit.center.map((o, i) => o + 2 * m * (u * basisU[i] + v * basisV[i] + now.side * w * normal[i]))), colour: '--ink' }))
    const [u0, u1, v0, v1] = [Math.min(...us) - m, Math.max(...us) + m, Math.min(...vs) - m, Math.max(...vs) + m]
    viewer()?.setDrawn([
      { points: [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [u0, v0]].map(put), colour: '--hint-sym' },
      ...now.chains.map((c) => ({ points: (c.closed ? [...c.points, c.points[0]] : c.points).map(put), colour: '--measure' })),
      ...(now.fitted?.pieces ?? []).map((p) => ({ points: pointsOf(p).map(put), colour: '--accent' })),
      ...arrow,
    ])
  }

  function unfit(text = '') {
    now.fitted = null
    said.textContent = text
    fit.disabled = !now.chains.length
    host.sync()
  }

  // ---- the cut, read as it moves: one at a time, and where it moved on meanwhile once more
  let timer = null
  let reading = false
  let again = false
  let turn = 0
  function moved() {
    unfit()
    now.stale = true
    fit.disabled = true
    clearTimeout(timer)
    timer = setTimeout(cut, SETTLE_MS)
  }
  async function cut() {
    if (now.gone || !now.frame) return
    if (reading) {
      again = true
      return
    }
    reading = true
    const mine = turn
    const d = reads()
    try {
      const chains = await scanCut(read, now.plane, d)
      if (now.gone) return
      if (mine === turn && d === reads()) {
        now.chains = chains
        now.stale = false
        unfit(chains.length ? '' : t('The scan is not cut here: move the plane.'))
        show()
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

  function setAt(v, from) {
    now.at = Math.max(Number(range.min), Math.min(Number(range.max), r3(v)))
    if (from !== range) range.value = String(now.at)
    if (from !== at) at.value = String(now.at)
    if (inches()) range.setAttribute('aria-valuetext', lenText(now.at))
    inside.hidden = now.at !== 0 || !now.side || onFace()
    moved()
  }

  /** Another plane: its frame asked for, and the cut in the middle of the part, or on the plane where that is one of the part's own. */
  async function setPlane(plane) {
    const mine = ++turn
    host.say('')
    try {
      const { json } = await read('reverse_plane_describe', { plane })
      if (now.gone || mine !== turn) return
      const f = json.frame ?? json
      const b = boundsNow()
      const along = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => f.normal.reduce((s, n, i) => s + n * ((k & (1 << i) ? b.max[i] : b.min[i]) - f.origin[i]), 0))
      const [least, most] = [Math.min(...along), Math.max(...along)]
      const side = await sideOf(plane, f, least, most)
      if (now.gone || mine !== turn) return
      Object.assign(now, { plane, side, frame: { origin: f.origin, normal: f.normal, basisU: f.basisU, basisV: f.basisV }, chains: [] })
      range.min = at.min = String(r3(least))
      range.max = at.max = String(r3(most))
      setAt(plane.kind === 'world' ? (least + most) / 2 : 0)
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
    }
  }

  let last = 'z'
  where.onchange = () => {
    last = where.value
    const v = where.value
    if (v === 'face') setPlane(now.face)
    else setPlane(v[0] === 'e' ? { kind: 'plane', id: Number(v.slice(1)) } : { kind: 'world', axis: v })
  }
  face.onclick = async () => {
    host.say('')
    const p = await pick('face', { hint: t('Click a flat face of the part') })
    host.picked()
    if (!p || now.gone) return
    if (p.kind && p.kind !== 'plane') return host.say(t('That face is not flat: pick another.'), { bad: true })
    try {
      const got = await pickResolver(quietly)('face', p)
      if (now.gone) return
      if (!got) return host.say(t('The engine finds nothing there: pick it again, a little to the side.'), { bad: true })
      now.face = { kind: 'bodyFace', body: got.body, face: got.value }
      where.querySelector('[value="face"]').hidden = false
      last = where.value = 'face'
      await setPlane(now.face)
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
      where.value = last
    }
  }
  other.onclick = () => {
    now.side = -now.side
    moved()
  }
  range.oninput = () => setAt(Number(range.value), range)
  at.oninput = () => at.value.trim() !== '' && Number.isFinite(Number(at.value)) && setAt(Number(at.value), at)
  at.onchange = () => (at.value = String(now.at))
  T.oninput = () => now.fitted && (unfit(), show())

  const tolerance = () => (Number(T.value) > 0 ? Number(T.value) : null)
  async function fitNow() {
    if (now.stale || !now.chains.length || fit.disabled) return
    host.say('')
    if (!tolerance()) return host.say(t('The tolerance is more than 0.'), { bad: true })
    const mine = turn
    const [d, tol] = [reads(), tolerance()]
    fit.disabled = true
    said.textContent = t('Fitting…')
    try {
      const { json } = await read('reverse_section_stack', { plane: now.plane, offsets: [d], pieces: true, tolerance: tol, closeGaps: CLOSE_GAPS })
      if (now.gone) return
      if (mine !== turn || d !== reads() || tol !== tolerance() || now.stale) return void (fit.disabled = !now.chains.length)
      const pieces = (json?.levels?.[0]?.chains ?? []).flatMap((c) => c.pieces ?? [])
      // A whole circle comes as an arc all the way round.
      const kindOf = (p) => (p.kind === 'arc' && Math.abs(p.sweep) > 2 * Math.PI - 0.001 ? 'circle' : p.kind)
      const n = (kind) => pieces.filter((p) => kindOf(p) === kind).length
      const counts = [n('line') && tn(n('line'), '{n} line', '{n} lines'), n('arc') && tn(n('arc'), '{n} arc', '{n} arcs'), n('circle') && tn(n('circle'), '{n} circle', '{n} circles')].filter(Boolean)
      if (!counts.length) return unfit(t('Nothing here to fit lines and arcs to.'))
      const off = Math.max(...pieces.map((p) => p.residual?.max).filter(Number.isFinite))
      now.fitted = { pieces }
      said.textContent = [`${counts.join(', ')}.`, Number.isFinite(off) ? tu('The scan strays {n} mm from them at most.', { n: len(off, off < 0.01 ? 3 : 2) }) : ''].filter(Boolean).join(' ')
      fit.disabled = false
      show()
      host.sync()
    } catch (err) {
      if (now.gone) return
      unfit()
      host.say(err.message, { bad: true })
    }
  }
  fit.onclick = fitNow

  setPlane(now.plane)
  return {
    ready: () => Boolean(now.fitted),
    /** Enter in one of its fields: the fit first, then the sketch. */
    enter: fitNow,
    make: () => {
      const level = reads() - now.at
      // A coordinate plane is named by its coordinate, another by how far off it the sketch stands: both its offset.
      const plane = { ...now.plane, ...(now.at ? { offset: now.at } : {}) }
      return quietly('reverse_feature_add', { feature: { kind: 'sketch', plane, sketch: { fit: { chains: 'all', closeGaps: CLOSE_GAPS, tolerance: tolerance(), ...(level ? { level } : {}) } } } })
    },
    focus: () => range.focus(),
    dispose() {
      now.gone = true
      clearTimeout(timer)
      endPick(null)
      viewer()?.setDrawn([])
    },
  }
}
