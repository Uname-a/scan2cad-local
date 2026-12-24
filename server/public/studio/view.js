// SPDX-License-Identifier: AGPL-3.0-only
// Studio's 3D view (STUDIO.md W19): what is shown of the part, and what a
// click in it means — a pick somebody asked for (a tool's Pick button), or the
// thing picked for the next tool. The scene itself is shell-stage.js.
//
// Places are in the part's own axes, millimetres: the engine's frame, so a
// point picked here names the same place to the engine. A face's number is the
// view's own (the exported STEP's), not the engine's.

import { cutOnFace, cutsKept, movedTo, reachOf } from '../cutmath.js'
import { legendGradient } from '../deviation.js'
import { lights } from '../facemesh.js'
import { t, tn } from '../i18n.js'
import { inches, len, lenText, tu } from '../lengths.js'
import { api, bytes, jobId } from './api.js'
import { showBox } from '../scalebar.js'
import { between, columns } from './rigid.js'
import { emit, featureFull, on, session, showWith } from './session.js'
import { createStage } from './shell-stage.js'
import { $ } from './shell-ui.js'

let stage = null
/** The scene (shell-stage.js), for what the rest here does not reach: fit, view, bounds, setCutaway, cutaway, faces, setMouseStyle, canvas, camera, scene, draw, onPage. null where the page has no graphics. */
export const viewer = () => stage

/** How near an edge a click takes it, px: asked for one, and with nothing asked. */
const EDGE_ASKED = 14
const EDGE_BY = 4
/** And a sketch's line, px. */
const SKETCH_BY = 6

// ---- the scan's triangles in it (regions.js)

/** { shown(): whether they stand in the view, alone(): and nothing else, at(e): what is under the pointer, { at, far, region: { id, ids, name, kind } | null } or null, light(ids): regions to show as picked }. */
let surface = { shown: () => false, alone: () => false, at: () => null, light: () => {}, want: () => {} }
export const scanSurface = (own) => (surface = own)
/** They are shown, or no more. */
export function redress() {
  layBodies()
  relight()
}

// ---- what is shown

/** The scan begins hidden: its points over the faces and over the colours hide both. It shows by its tick, in its own look, and while a point is asked for. */
const shown = { scan: false, part: true, elements: true, hiddenElements: new Set(), sketches: new Set(), hiddenBodies: new Set() }
/** The scan is shown because there is no part yet, not by its tick: hidden again with the first solid. */
let scanAlone = false
/** What is shown: { scan, part, elements } switches, and by id: hiddenElements, sketches (shown), hiddenBodies. */
export const isShown = () => shown

const settle = (set, by) => Object.entries(by).forEach(([id, yes]) => (yes ? set.add(Number(id)) : set.delete(Number(id))))
/**
 * Show or hide, each left out as it is: scan, part, elements: true or false for all of it; element, sketch, body:
 * { [id]: true | false } for one or some.
 */
export function setShown({ scan, part, elements, element, sketch, body } = {}) {
  if (scan !== undefined) {
    shown.scan = scan
    scanAlone = false
  }
  if (part !== undefined) shown.part = part
  if (elements !== undefined) shown.elements = elements
  const not = (by) => Object.fromEntries(Object.entries(by).map(([id, yes]) => [id, !yes]))
  if (element) settle(shown.hiddenElements, not(element))
  if (body) settle(shown.hiddenBodies, not(body))
  if (sketch) settle(shown.sketches, sketch)
  layBodies()
  drawElements()
  drawSketches()
  emit('shown')
}

/** The faces of each body, by its id: the faces that hang together, matched with the body whose box is theirs. */
function bodyFaces() {
  const faces = stage?.faces() ?? []
  const bodies = session.state?.bodies ?? []
  const of = new Map(bodies.map((b) => [b.id, []]))
  if (bodies.length === 1) return of.set(bodies[0].id, faces.map((_, i) => i))
  const seen = new Set()
  faces.forEach((_, i) => {
    if (seen.has(i)) return
    seen.add(i)
    const run = [i]
    for (const k of run) for (const j of faces[k].meets) if (!seen.has(j)) (seen.add(j), run.push(j))
    const box = stage.boxOf(run)
    // A hollow inside a body has faces of its own that meet none of the others: its box is no body's, but lies in one's.
    const off = (b) => Math.max(...[0, 1, 2].flatMap((k) => [Math.abs(b.bounds.min[k] - box.min[k]), Math.abs(b.bounds.max[k] - box.max[k])]))
    const near = bodies.filter((b) => b.bounds).sort((a, b) => off(a) - off(b))[0]
    if (near) of.get(near.id).push(...run)
  })
  return of
}

function layBodies() {
  if (!stage) return
  const bodies = session.state?.bodies ?? []
  const gone = bodies.filter((b) => shown.hiddenBodies.has(b.id))
  const none = bodies.length > 0 && gone.length === bodies.length
  if (!none && stage.has().model) {
    const of = gone.length ? bodyFaces() : null
    stage.setHiddenFaces(gone.flatMap((b) => of.get(b.id)))
  }
  const own = surface.shown()
  stage.setVisible({ part: shown.part && !none && !surface.alone(), scan: !own && (shown.scan || asked?.kind === 'point'), elements: shown.elements || asked?.kind === 'element' })
}

/** The view seen by the sketch editor's camera, the scan in it (../sketchscan.js); null: as it was. */
export function seeThrough(cameraFor) {
  const was = document.body.classList.contains('sk-through')
  document.body.classList.toggle('sk-through', Boolean(cameraFor))
  if (cameraFor && !was) stage?.setVisible({ scan: true })
  else if (!cameraFor && was) layBodies()
  stage?.setThrough(cameraFor)
}

function drawElements() {
  const all = session.state?.elements ?? []
  stage?.setElements(all.filter((e) => asked?.kind === 'element' || !shown.hiddenElements.has(e.id)), new Set(now?.type === 'element' ? (now.ids ?? [now.id]) : []))
}

// The sketches read whole, by id, and the state they were read in.
const sketches = new Map()
let sketchesOf = -1
let drawing = 0
async function drawSketches() {
  if (!stage) return
  const mine = ++drawing
  const there = new Set((session.state?.features ?? []).filter((f) => f.kind === 'sketch').map((f) => f.id))
  const want = [...new Set([...shown.sketches, ...(now?.type === 'sketch' ? [now.id] : [])])].filter((id) => there.has(id))
  if (sketchesOf !== session.state?.seq) {
    sketches.clear()
    sketchesOf = session.state?.seq ?? -1
  }
  for (const id of want) {
    if (sketches.has(id) || session.ended) continue
    const f = await featureFull(id).catch(() => null)
    if (mine !== drawing) return
    if (f) sketches.set(id, f)
  }
  stage.setSketches(want.map((id) => sketches.get(id)), new Set(now?.type === 'sketch' ? [now.id] : []))
}

// ---- the looks

let look = 'faces'
export const lookNow = () => look
/** 'faces': the part by its faces; 'deviation': by how far the scan lies from it; 'scan': the scan alone. */
export function setLook(next) {
  if (!['faces', 'deviation', 'scan'].includes(next)) return
  look = next
  stage?.setLook(next)
  for (const b of document.querySelectorAll('#st-looks button')) b.setAttribute('aria-pressed', String(b.dataset.look === next))
  syncBar()
}

/** The colour bar down the right edge: its colours, and its limits. */
function syncBar() {
  const bar = $('#st-bar')
  const d = stage?.deviation()
  bar.hidden = look !== 'deviation' || !d
  if (bar.hidden) return
  $('#st-bar-none').hidden = d.measured
  $('#st-bar-scale').style.background = legendGradient(d.T, d.R).replace('to right', 'to top')
  const at = (v) => `${50 - (50 * v) / d.R}%`
  const digits = d.R < 1 ? 2 : 1
  $('#st-bar-ticks').replaceChildren(
    ...[d.R, d.T, 0, -d.T, -d.R].map((v) => {
      const s = document.createElement('span')
      s.textContent = `${v > 0 ? '+' : v < 0 ? '−' : ''}${v === 0 ? 0 : len(Math.abs(v), digits)}`
      s.style.top = at(v)
      return s
    }),
  )
  const range = $('#st-bar-range')
  if (document.activeElement !== range) range.value = String(+d.R.toFixed(3))
}

// ---- a new shape

/** The scan's pose its points in the view were read in. */
let pointsIn = null
/** The points moved to where the scan lies now, turned since without another reading (align.js). */
function laidScan() {
  const pose = session.state?.scan?.pose ?? null
  const move = between(pointsIn, pose)
  if (move && stage?.has().scan) stage.moveScan(columns(move))
  pointsIn = pose
}

let shownSeq = null
async function showShape(shape) {
  if (!stage || !shape || shape.seq === shownSeq) return
  const get = (what) => bytes(`studio/shape/${shape.seq}/${what}`)
  // Every feature taken back: the part that was is not left standing.
  const emptied = !shape.solid && !session.state?.features.length && stage.has().model
  if (shape.solid) {
    const [faces, reference, scan] = await Promise.all([shape.faces ? get('faces') : null, shape.colours ? get('reference') : null, shape.colours ? get('scan') : null])
    const stl = faces ? null : await get('stl')
    forget()
    stage.setPart({ faces, stl, reference }, session.T)
    // Not measured: the scan without its colours, rather than with another shape's.
    stage.setScan(scan ?? (await bytes('scan-points')), Boolean(scan))
    pointsIn = scan ? (session.state?.scan?.pose ?? null) : (session.state?.scan?.points ?? null)
  } else if (!stage.has().scan) {
    stage.setScan(await bytes('scan-points'), false)
    pointsIn = session.state?.scan?.points ?? null
  }
  if (emptied) {
    forget()
    stage.setPart({}, session.T)
  }
  laidScan()
  // Opened with no part: the scan is all there is to see, until the first solid.
  const alone = !stage.has().model
  if (alone ? (shownSeq === null || emptied) && !shown.scan : scanAlone) {
    shown.scan = scanAlone = alone
    emit('shown')
  }
  shownSeq = shape.seq
  showBox($('#st-size'), stage.size())
  layBodies()
  relight()
  syncBar()
  cutAgain()
}

/** Faces and edges picked are of the shape before: let go. */
function forget() {
  hot = null
  edges.clear()
  if (now?.type === 'face' || now?.type === 'edge') setPicked(null)
}

// ---- what is picked

let now = null
/** What is picked while no tool asks: { type: 'face' | 'edge' | 'point' | 'element' | 'feature' | 'sketch' | 'body', … } or null. */
export const picked = () => now
export function setPicked(p) {
  if (!p && !now) return
  now = p ?? null
  relight()
  drawElements()
  drawSketches()
  emit('picked', now)
}

/** The lines of the edges picked, by the place each was picked at. */
const edges = new Map()
const edgeKey = (e) => e.near.join()

/** The faces a feature made, or those of the features made from it (facemesh.js lights). */
export function facesOf(id) {
  const faces = stage?.faces() ?? []
  const lit = new Set(lights(id, session.state?.tree?.features ?? [], new Set(faces.map((f) => f.by))))
  return faces.flatMap((f, i) => (lit.has(f.by) ? [i] : []))
}

let hot = null
function relight() {
  if (!stage) return
  const lit = { faces: [], edges: [], points: [], hot: hot ?? {} }
  const add = (kind, p) => {
    if (kind === 'face' && p.face !== null) lit.faces.push(p.face)
    else if (kind === 'edge') {
      lit.points.push(p.near)
      if (edges.has(edgeKey(p))) lit.edges.push(edges.get(edgeKey(p)))
    } else if (kind === 'point') lit.points.push(p.point)
  }
  if (asked) for (const p of asked.got) p.region === undefined && add(asked.kind, p)
  else if (now?.type === 'feature') lit.faces = facesOf(now.id)
  else if (now?.type === 'body') lit.faces = bodyFaces().get(now.id) ?? []
  else if (now) add(now.type, now)
  stage.setLit(lit)
  surface.light(asked ? asked.got.map((r) => (asked.kind === 'region' ? r.id : r.region)).filter((id) => id !== undefined) : now?.type === 'region' ? now.ids : [])
}

// ---- a pick asked for

let asked = null
const HINTS = {
  face: () => t('Click a face of the part'),
  edge: () => t('Click near an edge of the part'),
  point: () => t('Click a point on the scan or the part'),
  element: () => t('Click a reference element'),
  region: () => t('Click a region of the scan'),
}
/**
 * Ask the person to pick in the view; the hint is shown until they do. Resolves with what was picked, a list of them when
 * multiple (Enter ends it), or null on Esc.
 * kind 'face'    → { face, at: [x, y, z], normal: [x, y, z] | null, kind, by }   // the face's number as the view has it, a point on it, the feature that made it
 * kind 'edge'    → { near: [x, y, z], faces: [a, b] | null }                     // a point on the part by the edge wanted; the engine takes an edge by a point near it
 * kind 'point'   → { point: [x, y, z], on: 'scan' | 'part', normal: [x, y, z] | null }
 * kind 'element' → { id, name, kind }                                           // a fitted plane, cylinder, …
 * kind 'region'  → { id, name, kind }                                           // a region of the scan (regions.js pickRegions)
 * regions: a region of the scan does too where the scan has been cut into them: { region: its number, name, kind, at }.
 * Another pick asked for ends the one before it, with null.
 */
export function pick(kind, { multiple = false, hint = '', regions = false } = {}) {
  endPick(null)
  if (!stage || !HINTS[kind]) return Promise.resolve(null)
  // Faces and edges are the part's: shown to be picked.
  if (kind === 'face' || kind === 'edge') {
    if (look === 'scan') setLook('faces')
    if (!shown.part) setShown({ part: true })
  }
  return new Promise((resolve) => {
    asked = { kind, multiple, regions, hint: hint || HINTS[kind](), got: [], resolve }
    hot = null
    surface.want(regions)
    layBodies()
    drawElements()
    relight()
    syncHint()
  })
}
export const picking = () => Boolean(asked)
/** The pick asked for ended: 'done' gives what was picked (a list when multiple), null nothing. */
export function endPick(how) {
  if (!asked) return
  const { got, multiple, resolve } = asked
  asked = null
  hot = null
  surface.want(false)
  layBodies()
  drawElements()
  relight()
  syncHint()
  resolve(how === 'done' && got.length ? (multiple ? got : got[0]) : null)
}
function syncHint() {
  const line = $('#st-hint')
  line.hidden = !asked
  $('#st-view').classList.toggle('picking', Boolean(asked))
  if (!asked) return
  const n = asked.got.length
  $('#st-hint-text').textContent = asked.multiple && n ? `${asked.hint} · ${tn(n, '{n} picked', '{n} picked')}` : asked.hint
  $('#st-hint-done').hidden = !asked.multiple
  $('#st-hint-done').disabled = !n
}

const faceOf = (hit) => {
  const f = stage.faces()[hit.face]
  return { face: hit.face ?? null, at: hit.at, normal: hit.normal, kind: f?.kind ?? null, by: f?.by || null }
}
const elementOf = (hit) => {
  const e = session.state?.elements.find((x) => x.id === hit?.id)
  return e ? { id: e.id, name: e.name, kind: e.kind } : null
}

const besideOf = () => {
  const b = stage.bounds()
  return b ? Math.hypot(...b.max.map((v, i) => v - b.min[i])) / 100 : 0
}
/** What a click there would take: { type, value, hot (what to light) }, or null. */
function under(e) {
  const kind = asked?.kind
  const own = surface.shown() && (kind !== 'element' || asked.regions) ? surface.at(e) : null
  const region = asked?.regions && own?.region ? { type: 'region', value: { region: own.region.id, name: own.region.name, kind: own.region.kind, at: own.at }, hot: {} } : null
  if (kind === 'element') {
    const el = elementOf(stage.elementAt(e))
    return el ? { type: 'element', value: el, hot: {} } : region
  }
  if (kind === 'region') return own?.region && { type: 'region', value: own.region, hot: {} }
  const hit = surface.alone() ? null : stage.partAt(e)
  if (kind === 'point') {
    const s = own ? { point: own.at, far: own.far } : stage.scanAt(e)
    // The scan's points lie about the part's surface: one there before it, or on it, is meant.
    const reach = besideOf()
    const scan = s && (!hit || s.far < hit.far + reach) ? s : null
    if (!scan && !hit) return null
    const point = scan ? scan.point : hit.at
    return { type: 'point', value: { point, on: scan ? 'scan' : 'part', normal: hit?.normal ?? null }, hot: { points: [point] } }
  }
  // The part's own face where there is one: the scan lies about its surface.
  if (region && (!hit || hit.cap || own.far < hit.far - besideOf())) return region
  if (!kind && own && (!hit || own.far < hit.far)) return own.region && { type: 'region', value: own.region, hot: {} }
  if (kind !== 'face') {
    const edge = stage.edgeAt(e, kind === 'edge' ? EDGE_ASKED : EDGE_BY, hit)
    // A sketch lies on the edges made from it, and is drawn over them.
    const sketch = kind ? null : stage.sketchAt(e, SKETCH_BY)
    const f = sketch && (!edge || sketch.off <= Math.max(3, edge.off + 1)) && session.state?.features.find((x) => x.id === sketch.id)
    if (f) return { type: 'sketch', value: { id: f.id, name: f.name }, hot: { sketch: sketch.ends } }
    if (edge) return { type: 'edge', value: { near: edge.near, faces: edge.faces }, ends: edge.ends, hot: { edges: [edge.ends] } }
    if (kind === 'edge') return hit && !hit.cap && { type: 'edge', value: { near: hit.at, faces: null }, hot: { points: [hit.at] } }
  }
  if (!kind) {
    // An element lying on the face it was fitted to is not in front of it.
    const el = stage.elementAt(e)
    const b = stage.bounds()
    if (el && (!hit || el.far < hit.far - Math.hypot(...b.max.map((v, i) => v - b.min[i])) / 200)) {
      const value = elementOf(el)
      if (value) return { type: 'element', value, hot: {} }
    }
  }
  // The cutaway's cut face is no face of the part: a point is taken on it, nothing else.
  return hit && !hit.cap && { type: 'face', value: faceOf(hit), hot: { faces: hit.face === undefined ? [] : [hit.face] } }
}

/** One more element picked, or one of them let go: { …the first, ids: all }. */
export function elementToo(x) {
  if (now?.type !== 'element') return setPicked({ type: 'element', ...x })
  const had = now.ids ?? [now.id]
  const ids = had.includes(x.id) ? had.filter((id) => id !== x.id) : [...had, x.id]
  const first = session.state?.elements.find((e) => e.id === ids[0])
  setPicked(first ? { type: 'element', id: first.id, name: first.name, kind: first.kind, ...(ids.length > 1 ? { ids } : {}) } : null)
}

function click(e) {
  const got = under(e) || null
  if (got?.ends) edges.set(edgeKey(got.value), got.ends)
  // With Shift a region goes to those picked, or from them.
  if (!asked && got?.type === 'region' && now?.type === 'region' && (e.shiftKey || e.ctrlKey)) {
    const ids = now.ids.includes(got.value.id) ? now.ids.filter((id) => id !== got.value.id) : [...now.ids, got.value.id]
    return setPicked(ids.length ? { ...now, id: ids[0], ids } : null)
  }
  if (!asked && got?.type === 'element' && (e.shiftKey || e.ctrlKey)) return elementToo(got.value)
  if (!asked) return setPicked(got && { type: got.type, ...got.value })
  if (!got) return
  if (!asked.multiple) {
    asked.got = [got.value]
    return endPick('done')
  }
  // The same one again lets it go.
  const same = { face: (p) => p.face !== null && p.face === got.value.face, element: (p) => p.id === got.value.id, region: (p) => (p.region ?? p.id) === (got.value.region ?? got.value.id), edge: (p) => edges.has(edgeKey(p)) && edges.get(edgeKey(p)) === got.ends }[got.type]
  const i = same ? asked.got.findIndex(same) : -1
  if (i >= 0) asked.got.splice(i, 1)
  else asked.got.push(got.value)
  relight()
  syncHint()
}

/** A right click there (viewmenu.js): the thing under it picked, as by a click. What is picked stays where it was that, or nothing is there, or a pick is asked for. */
export function pickAt(e) {
  const got = asked ? null : under(e)
  if (!got) return
  const { value } = got
  const same = {
    face: () => (now.type === 'feature' ? facesOf(now.id) : now.type === 'body' ? (bodyFaces().get(now.id) ?? []) : now.type === 'face' ? [now.face] : []).includes(value.face),
    edge: () => now.type === 'edge' && edges.get(edgeKey(now)) === got.ends,
    element: () => now.type === 'element' && (now.ids ?? [now.id]).includes(value.id),
    sketch: () => now.type === 'sketch' && now.id === value.id,
    region: () => now.type === 'region' && now.ids.includes(value.id),
  }[got.type]
  if (!now || !same()) click(e)
}

function listen(canvas) {
  let down = null
  canvas.addEventListener('pointerdown', (e) => (down = e.button === 0 ? [e.clientX, e.clientY] : null))
  canvas.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
    down = null
    click(e)
  })
  // Lit under the pointer, once a frame, while no button is held.
  let moved = null
  const over = (next) => {
    if (JSON.stringify([next?.faces, next?.points]) === JSON.stringify([hot?.faces, hot?.points]) && next?.edges?.[0] === hot?.edges?.[0] && next?.sketch === hot?.sketch) return
    hot = next
    relight()
  }
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return
    if (!moved)
      requestAnimationFrame(() => {
        const at = moved
        moved = null
        if (at) over(under(at)?.hot ?? null)
      })
    moved = e
  })
  canvas.addEventListener('pointerleave', () => {
    moved = null
    over(null)
  })
}

// ---- the cutaway's controls

/** The cut kept while the app runs, the page loaded again or not. */
const cuts = cutsKept(globalThis.sessionStorage, 'studio-cuts')
/** The cut kept laid on the part once it is first there. */
let cutAgain = () => {}

function initCut() {
  const box = $('#st-cut-box')
  const range = $('#st-cut-at')
  const onFace = $('#st-cut-face')
  let cut = { axis: 'x', at: null, flip: false }
  // A face is being asked for, to set the plane on.
  let asking = false
  /** The controls as the cut is. */
  const write = () => {
    const reach = reachOf(cut, stage.bounds())
    range.min = String(reach.min)
    range.max = String(reach.max)
    range.value = String(cut.at)
    $('#st-cut-say').textContent = lenText(cut.at, 1)
    if (inches()) range.setAttribute('aria-valuetext', lenText(cut.at, 1))
    $('#st-cut-say').title = cut.axis === 'face' ? tu('How deep from the face clicked, mm') : ''
    for (const a of box.querySelectorAll('[data-axis]')) a.setAttribute('aria-pressed', String(!asking && a.dataset.axis === cut.axis))
    onFace.setAttribute('aria-pressed', String(asking || cut.axis === 'face'))
    $('#st-cut-flip').setAttribute('aria-pressed', String(cut.flip))
    cuts.keep(jobId ?? '', cut)
  }
  const lay = () => {
    const b = stage?.bounds()
    if (!b) return
    const k = 'xyz'.indexOf(cut.axis)
    cut = movedTo(cut, cut.at ?? (b.min[k] + b.max[k]) / 2, reachOf({ ...cut, at: cut.at ?? 0 }, b))
    stage.setCutaway(cut)
    write()
  }
  const open = (on) => {
    box.hidden = !on
    $('#st-cut').setAttribute('aria-pressed', String(on))
  }
  $('#st-cut').onclick = () => {
    open(box.hidden)
    if (!box.hidden) return lay()
    if (asking) endPick(null)
    stage?.setCutaway(null)
    cuts.keep(jobId ?? '', null)
  }
  for (const a of box.querySelectorAll('[data-axis]'))
    a.onclick = () => {
      if (asking) endPick(null)
      cut = { ...cut, axis: a.dataset.axis, at: null }
      lay()
    }
  onFace.onclick = async () => {
    if (asking) return endPick(null)
    const asked = pick('face', { hint: t('Click the face to set the cut on') })
    asking = true
    lay()
    const got = await asked
    asking = false
    // Put away meanwhile: whole it stays.
    if (box.hidden) return
    const eye = stage.camera.position.toArray()
    cut = (got?.normal && cutOnFace(got.at, got.normal, got.at.map((v, i) => v - eye[i]))) || cut
    lay()
  }
  range.oninput = () => {
    cut = { ...cut, at: Number(range.value) }
    lay()
  }
  $('#st-cut-flip').onclick = () => {
    cut = { ...cut, flip: !cut.flip }
    lay()
  }
  stage?.onCutaway((next) => {
    cut = next
    write()
  })
  cutAgain = () => {
    cutAgain = () => {}
    const was = cuts.of(jobId ?? '')
    if (!was || !box.hidden) return
    cut = was
    open(true)
    lay()
  }
}

/** The flat view (flatview.js), kept in Settings for the main window's too. */
function initFlat(on) {
  const lay = () => {
    $('#st-flat').setAttribute('aria-pressed', String(on))
    stage?.setFlat(on)
  }
  $('#st-flat').onclick = () => {
    on = !on
    lay()
    // Not kept: flat in this window all the same.
    api('/api/settings', { body: { ui: { flatView: on } } }).catch((err) => console.warn(err))
  }
  lay()
}

/** The view made in el; mouseStyle: how the mouse moves it, flatView: without perspective (Settings, 3D view). */
export function initView(el, { mouseStyle, flatView = false } = {}) {
  showWith(showShape)
  try {
    stage = createStage(el, { cubeHost: $('#st-cube') })
  } catch (err) {
    console.warn(err)
    el.textContent = t('The 3D view needs WebGL, which this window does not have. The lists and tools work without it.')
    el.classList.add('none')
  }
  if (stage) {
    stage.setMouseStyle(mouseStyle)
    listen(stage.canvas)
  }
  initCut()
  initFlat(flatView === true)
  for (const b of document.querySelectorAll('#st-looks button')) b.onclick = () => setLook(b.dataset.look)
  $('#st-hint-done').onclick = () => endPick('done')
  $('#st-hint-stop').onclick = () => endPick(null)
  $('#st-bar-range').onchange = (e) => {
    stage?.setDeviation({ R: Number(e.target.value) })
    e.target.blur()
    syncBar()
  }
  let seq = null
  on('state', () => {
    if (session.state?.seq === seq) return
    seq = session.state?.seq
    // What was picked and is no more, with an undo or a delete.
    const list = { feature: 'features', sketch: 'features', element: 'elements', body: 'bodies' }[now?.type]
    if (list && !session.state[list].some((x) => x.id === now.id)) setPicked(null)
    laidScan()
    drawElements()
    drawSketches()
  })
  on('ended', () => endPick(null))
  // The colours are the theme's.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    setLook(look)
    drawElements()
    drawSketches()
    relight()
  })
  // Opened again: the shapes are numbered from one again.
  on('opened', () => (shownSeq = null))
}
