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
import { chainOf, edgeNet, loopOf } from './edgewalk.js'
import { between, columns } from './rigid.js'
import { rimsOf } from './rims.js'
import { curveDrawn } from './curveline.js'
import { call, emit, featureFull, on, session, showWith } from './session.js'
import { createSheets } from './sheets.js'
import { createStage } from './shell-stage.js'
import { $ } from './shell-ui.js'
import { takesOf } from './takes.js'
import { described, dressed, plainView } from './wearing.js'

let stage = null
/** The scene (shell-stage.js), for what the rest here does not reach: fit, view, bounds, setCutaway, cutaway, faces, setMouseStyle, canvas, camera, scene, draw, onPage. null where the page has no graphics. */
export const viewer = () => stage

/** How near an edge a click takes it, px: asked for one, and with nothing asked. */
const EDGE_ASKED = 14
const EDGE_BY = 4
/** And a sketch's line, px. */
const SKETCH_BY = 6
/** And a corner, px. */
const CORNER_BY = 9

/** What a click takes (takes.js): 'takes' is told when that changes. */
export const takes = takesOf(() => emit('takes'))

// ---- the scan's triangles in it (regions.js)

/**
 * { shown(): whether they stand in the view, alone(): and nothing else, at(e): what is under the pointer, { at, far, region: { id, ids, name, kind } | null } or null, light(ids): regions to show as picked,
 * through(e): every region under the pointer, within(rect, whole): those in a window, see(): show them }.
 */
let surface = { shown: () => false, alone: () => false, at: () => null, light: () => {}, want: () => {}, through: () => [], within: async () => [], see: () => {} }
export const scanSurface = (own) => (surface = own)
/** They are shown, or no more. */
export function redress() {
  layBodies()
  relight()
}

// ---- what is shown

/** One view, or two side by side (twoviews.js), and which is chosen; what is shown in that one. The scan shows by its tick, in its own look, and while a point is asked for. */
let views = [plainView()]
let chosen = 0
let { shown } = views[0]
export const viewsNow = () => ({ list: views, chosen })
/** Other views, or another of them chosen; also what was changed in one drawn anew. */
export function setViews(list, which) {
  views = list
  chosen = which
  shown = views[which].shown
  setLook(views[which].look)
  layBodies()
  drawElements()
  drawSketches()
  drawRims()
  showSheets()
  emit('shown')
}
/** What each view wants drawn otherwise than the stage has it (wear.js). */
let plain = true
function wear() {
  const { bodies = [], elements = [] } = session.state ?? {}
  const list = views.map((v) => described(v, { bodies, elements, faces: bodyFaces, there: stage?.faces().length ?? 0, sketches: [...sketches.values()] }))
  const now = list.length === 1 && !list[0].styled.part && !list[0].styled.scan
  if (stage && !(now && plain)) stage.setWear(list, chosen)
  plain = now
}
/** The scan is shown because there is no part yet, not by its tick: hidden again with the first solid. */
let scanAlone = false
/** What is shown: { scan, part, elements } switches, and by id: hiddenElements, sketches (shown), hiddenBodies. */
export const isShown = () => shown
/** Whether any of the part is to be seen: not with every body hidden, nor the part as a whole. */
export const partSeen = () => shown.part && !(session.state?.bodies ?? []).every((b) => shown.hiddenBodies.has(b.id))

// By number; a coordinate system by its key (systemKey).
const settle = (set, by) => Object.entries(by).forEach(([k, yes]) => set[yes ? 'add' : 'delete'](Number.isNaN(Number(k)) ? k : Number(k)))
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
  drawRims()
  showSheets()
  emit('shown')
}

/** The faces of each body, by its id: the faces that hang together, matched with the body whose box is theirs. Worked out once a shape. */
let bodiesOf = { faces: null, bodies: null, of: null }
function bodyFaces() {
  const faces = stage?.faces() ?? []
  const { bodies } = session.state ?? {}
  if (bodiesOf.faces !== faces || bodiesOf.bodies !== bodies) bodiesOf = { faces, bodies, of: facesByBody() }
  return bodiesOf.of
}
/** The faces of one of them, as the view numbers its faces. */
export const facesOfBody = (id) => bodyFaces().get(id) ?? []
const bodyOf = (face) => {
  const id = [...bodyFaces()].find(([, faces]) => faces.includes(face))?.[0]
  const b = session.state?.bodies.find((x) => x.id === id)
  return b ? { id: b.id, name: b.name } : null
}
function facesByBody() {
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
  if (asked?.own && !asked.beside) stage.setVisible({ part: false, scan: asked.alone === 'scan', elements: false })
  else stage.setVisible({ part: shown.part && !none && !surface.alone(), scan: !own && (shown.scan || (asked?.kind === 'point' && !asked.beside)), elements: shown.elements || asked?.kind === 'element' })
  wear()
}

/** The view seen by the sketch editor's camera, the scan in it (../sketchscan.js); null: as it was. */
export function seeThrough(cameraFor) {
  const was = document.body.classList.contains('sk-through')
  document.body.classList.toggle('sk-through', Boolean(cameraFor))
  if (cameraFor && !was) stage?.setVisible({ scan: true })
  else if (!cameraFor && was) layBodies()
  stage?.setThrough(cameraFor)
}

/** What a coordinate system is shown and hidden by. */
export const systemKey = (name) => `system ${name}`
function drawElements() {
  stage?.setSystems(shown.elements ? (session.state?.systems ?? []).filter((s) => !shown.hiddenElements.has(systemKey(s.name))) : [])
  const all = session.state?.elements ?? []
  stage?.setElements(all.filter((e) => asked?.kind === 'element' || !shown.hiddenElements.has(e.id)).map((e) => dressed(e, shown.style.element)), new Set(now?.type === 'element' ? (now.ids ?? [now.id]) : []))
}

// The sketches read whole, by id, and the state they were read in.
const sketches = new Map()
let sketchesOf = -1
let drawing = 0
async function drawSketches() {
  if (!stage) return
  const mine = ++drawing
  // A curve is drawn, picked and lit as a sketch is (curveline.js).
  const there = new Map((session.state?.features ?? []).filter((f) => f.kind === 'sketch' || f.kind === 'curve').map((f) => [f.id, f.kind]))
  const want = [...new Set([...views.flatMap((v) => [...v.shown.sketches]), ...(now?.type === 'sketch' ? [now.id] : [])])].filter((id) => there.has(id))
  if (sketchesOf !== session.state?.seq) {
    sketches.clear()
    sketchesOf = session.state?.seq ?? -1
  }
  for (const id of want) {
    if (sketches.has(id) || session.ended) continue
    const f = await (there.get(id) === 'curve' ? curveDrawn : featureFull)(id).catch(() => null)
    if (mine !== drawing) return
    if (f) sketches.set(id, f)
  }
  stage.setSketches(want.filter((id) => shown.sketches.has(id) || now?.id === id).map((id) => sketches.get(id)).map((f) => f && dressed(f, shown.style.sketch)), new Set(now?.type === 'sketch' ? [now.id] : []))
}

// The open edges of the part's surfaces (rims.js): what the engine said of them, of which bodies, and those drawn.
const rims = { json: null, of: '', list: [] }
/** The step and its bodies: while the engine still builds a step, its bodies are not told yet. */
const rimsNow = () => [session.state?.seq, ...(session.state?.bodies ?? []).map((b) => `${b.id} ${b.solid}`)].join()
async function drawRims() {
  if (!stage) return
  const of = rimsNow()
  if (rims.of !== of) {
    Object.assign(rims, { of, json: { bodies: [] } })
    for (const { id, solid } of session.state?.bodies ?? []) {
      if (solid) continue
      // All its edges: describe (365280f) does not take { open: true }.
      const r = await call('reverse_body_describe', { body: id }, { quiet: true }).catch(() => null)
      if (rims.of !== of) return
      rims.json.bodies.push(...((r?.ok && r.json?.bodies) || []))
    }
  }
  rims.list = shown.part ? rimsOf(rims.json, shown.hiddenBodies) : []
  stage.setRims(rims.list)
}

// The surfaces themselves (sheets.js), by the same step and bodies as their rims.
let sheets = null
let sheetsOf = ''
const openBodies = () => (session.state?.bodies ?? []).filter((b) => !b.solid && b.visible !== false)
function drawSheets() {
  if (!sheets || sheetsOf === rimsNow()) return
  sheetsOf = rimsNow()
  // Before the first solid there is no tolerance in the view for their colours to go by.
  if (openBodies().length && !stage.deviation()) stage.setPart({}, session.T)
  sheets.read(openBodies().map((b) => b.id))
}
const showSheets = () => sheets?.show({ ids: new Set(shown.part && !(asked?.own && !asked.beside) ? openBodies().filter((b) => !shown.hiddenBodies.has(b.id)).map((b) => b.id) : []), look, style: shown.style.body })
/** Put away while the pieces of a cut are drawn in their place (pieces.js). */
export const holdSheets = (yes) => sheets?.hold(yes)
/** The triangles of all that is seen of the part, its bodies' and its surfaces', nine numbers each. */
export const skins = () => [stage?.soup()?.soup, ...(sheets?.soups() ?? [])].filter((s) => s?.length)
/** The part or a surface under the pointer, the nearer: as the stage's partAt gives it, a surface with sheet: { id, name }. */
function partThere(e) {
  const hit = stage.partAt(e)
  const s = sheets?.at(e)
  const b = s && (!hit || s.far < hit.far) && openBodies().find((x) => x.id === s.id)
  return b ? { face: undefined, at: s.at, normal: s.normal, far: s.far, sheet: { id: b.id, name: b.name } } : hit
}
const rimValue = (r) => ({ near: r.near, faces: null, open: r.body })
const rimHit = (at) => at && { type: 'edge', value: rimValue(rims.list[at.id]), ends: rims.list[at.id].ends, hot: { edges: [rims.list[at.id].ends] } }
/** An edge there, of the part or a surface's open one: the nearer to the pointer. */
function anyEdge(e, px, hit) {
  const edge = stage.edgeAt(e, px, hit)
  const rim = stage.rimAt(e, px)
  return rim && (!edge || rim.off <= edge.off) ? { off: rim.off, got: rimHit(rim) } : edge && { off: edge.off, got: edgeThere(edge, hit) }
}
/** The open edges one goes on into: round the surface's rim, or smoothly. */
function rimsOn(ends, how) {
  const i = rims.list.findIndex((r) => r.ends === ends)
  if (i < 0) return []
  const net = edgeNet(rims.list)
  return (how === 'chain' ? chainOf(net, i) : loopOf(net, i, rims.list[i].faces[0])).map((k) => rims.list[k])
}

// ---- the looks

let look = 'faces'
export const lookNow = () => look
/** 'faces': the part by its faces; 'deviation': by how far the scan lies from it; 'scan': the scan alone. */
export function setLook(next) {
  if (!['faces', 'deviation', 'scan'].includes(next)) return
  look = views[chosen].look = next
  stage?.setLook(next)
  wear()
  showSheets()
  emit('look')
  for (const b of document.querySelectorAll('#st-looks button')) b.setAttribute('aria-pressed', String(b.dataset.look === next))
  syncBar()
}

/** The accuracy dock (dock.js) is open: it has the colours' bar, and the scan shows its colours over the part whatever the look. */
let dockOn = false
export function setAccuracy(yes) {
  dockOn = yes
  stage?.setAccuracy(yes)
  syncBar()
}

/** The colour bar down the right edge: its colours, and its limits. */
function syncBar() {
  const bar = $('#st-bar')
  const d = stage?.deviation()
  bar.hidden = look !== 'deviation' || !d || dockOn
  if (bar.hidden) return
  $('#st-bar-none').hidden = d.measured || Boolean(sheets?.measured())
  sheets?.paint()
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
  if (move && stage?.has().scan) {
    stage.moveScan(columns(move))
    emit('laid')
  }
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
  emit('laid')
}

/** Faces and edges picked are of the shape before: let go. */
function forget() {
  hot = null
  edges.clear()
  if (now?.type === 'face' || now?.type === 'edge') setPicked(null)
}

// ---- what is picked

let now = null
/** What is picked while no tool asks: { type: 'face' | 'edge' | 'point' | 'element' | 'feature' | 'sketch' | 'body', … } or null. Several faces, edges or bodies: the first, with items, all of them; several elements or regions: with ids. */
export const picked = () => now
/** All that is picked, one by one. */
export const pickedAll = () => (now ? (now.items ?? [now]) : [])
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
/** The pieces of a picked edge as the view has it, six numbers each, or null. */
export const piecesOf = (e) => edges.get(edgeKey(e)) ?? null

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
  if (asked) for (const p of asked.got) p.region === undefined && add(p.type ?? asked.kind, p)
  else if (now?.type === 'feature') lit.faces = facesOf(now.id)
  else if (now?.type === 'body') lit.faces = pickedAll().flatMap((b) => bodyFaces().get(b.id) ?? [])
  else for (const p of pickedAll()) add(now.type, p)
  stage.setLit(lit)
  sheets?.light(new Set([...(asked ? asked.got.map((p) => p.sheet) : []), ...(now?.type === 'body' && !asked ? pickedAll().map((b) => b.id) : [])]), hot?.sheet ?? null)
  const over = hot?.region === undefined ? [] : [hot.region]
  surface.light([...over, ...(asked ? asked.got.map((r) => (asked.kind === 'region' ? r.id : r.region)).filter((id) => id !== undefined) : now?.type === 'region' ? now.ids : [])])
}

// ---- a pick asked for

let asked = null
const HINTS = {
  face: () => t('Click a face of the part'),
  edge: () => t('Click near an edge of the part'),
  point: () => t('Click a point on the scan or the part'),
  element: () => t('Click a reference element'),
  region: () => t('Click a region of the scan'),
  any: () => t('Click a face, an edge, a corner or a reference element'),
}
/**
 * Ask the person to pick in the view; the hint is shown until they do. Resolves with what was picked, a list of them when
 * multiple (Enter ends it), or null on Esc.
 * kind 'face'    → { face, at: [x, y, z], normal: [x, y, z] | null, kind, by }   // the face's number as the view has it, a point on it, the feature that made it
 * kind 'edge'    → { near: [x, y, z], faces: [a, b] | null }                     // a point on the part by the edge wanted; the engine takes an edge by a point near it
 * kind 'point'   → { point: [x, y, z], on: 'scan' | 'part', normal: [x, y, z] | null }
 * kind 'element' → { id, name, kind }                                           // a fitted plane, cylinder, …
 * kind 'region'  → { id, name, kind }                                           // a region of the scan (regions.js pickRegions)
 * kind 'any'     → { type, … as that type has it }                                // any one thing but a region; a point of the scan where no part lies
 * own(e): what is under the pointer in place of all that, as under() gives it, the part away meanwhile; alone: 'scan' for that alone, else nothing of it (referenceform.js).
 * beside: with own, the part stands there meanwhile, and a tool's handles can still be dragged (patchsides.js).
 * regions: a region of the scan does too where the scan has been cut into them: { region: its number, name, kind, at }.
 * Another pick asked for ends the one before it, with null.
 */
export function pick(kind, { multiple = false, hint = '', regions = false, own = null, alone = null, beside = false } = {}) {
  endPick(null)
  if (!stage || !HINTS[kind]) return Promise.resolve(null)
  // Faces and edges are the part's: shown to be picked.
  if (kind === 'face' || kind === 'edge') {
    if (look === 'scan') setLook('faces')
    if (!shown.part) setShown({ part: true })
  }
  return new Promise((resolve) => {
    asked = { kind, multiple, regions, own, alone, beside, hint: hint || HINTS[kind](), got: [], resolve }
    hot = null
    takes.begin(kind, regions)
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
  takes.end()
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
  $('#st-view').classList.toggle('picking', Boolean(asked) && !asked.beside)
  if (!asked) return
  const n = asked.got.length
  $('#st-hint-text').textContent = asked.multiple && n ? `${asked.hint} · ${tn(n, '{n} picked', '{n} picked')}` : asked.hint
  $('#st-hint-done').hidden = !asked.multiple
  $('#st-hint-done').disabled = !n
  const wide = asked.multiple && n && ['edge', 'face'].includes(asked.kind) ? asked.kind : null
  for (const [id, kind] of [['#st-hint-chain', 'edge'], ['#st-hint-loop', 'edge'], ['#st-hint-feature', 'face']]) $(id).hidden = wide !== kind
}
/** Whether several things are being asked for. */
export const pickingSeveral = () => Boolean(asked?.multiple)

const faceOf = (hit) => {
  const f = stage.faces()[hit.face]
  return { face: hit.face ?? null, at: hit.at, normal: hit.normal, kind: f?.kind ?? null, by: f?.by || null, ...(hit.sheet ? { sheet: hit.sheet.id } : {}) }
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
  if (asked?.own) return asked.own(e)
  if (!kind) return nearest(e)
  if (kind === 'any') return anything(e)
  const own = surface.shown() && (kind !== 'element' || asked.regions) ? surface.at(e) : null
  const region = asked.regions && own?.region && takes.may('region') ? { type: 'region', value: { region: own.region.id, name: own.region.name, kind: own.region.kind, at: own.at }, hot: {} } : null
  if (kind === 'element') {
    const el = takes.may('element') && elementOf(stage.elementAt(e))
    return el ? { type: 'element', value: el, hot: {} } : region
  }
  if (kind === 'region') return own?.region && { type: 'region', value: own.region, hot: {} }
  const hit = surface.alone() || (kind === 'point' && !takes.may('face') && !takes.may('corner')) ? null : partThere(e)
  if (kind === 'point') {
    const corner = takes.may('corner') && cornerThere(e, hit)
    if (corner) return corner
    const s = !takes.may('scan') ? null : own ? { point: own.at, far: own.far } : stage.scanAt(e)
    // The scan's points lie about the part's surface: one there before it, or on it, is meant.
    const reach = besideOf()
    const scan = s && (!hit || s.far < hit.far + reach) ? s : null
    if (!scan && !(hit && takes.may('face'))) return null
    const point = scan ? scan.point : hit.at
    return { type: 'point', value: { point, on: scan ? 'scan' : 'part', normal: hit?.normal ?? null }, hot: { points: [point] } }
  }
  // The part's own face where there is one: the scan lies about its surface.
  if (region && (!hit || hit.cap || own.far < hit.far - besideOf())) return region
  if (kind === 'edge') {
    const edge = anyEdge(e, EDGE_ASKED, hit)?.got
    return edge ?? (hit && !hit.cap && { type: 'edge', value: { near: hit.at, faces: null }, hot: { points: [hit.at] } })
  }
  return takes.may('face') ? faceThere(hit) : null
}
const cornerThere = (e, hit) => {
  const c = stage.cornerAt(e, CORNER_BY, hit)
  return c && { type: 'point', value: { point: c.point, on: 'part', normal: null }, hot: { points: [c.point] } }
}
/** on: the face the edge was picked over, whose loop is then meant. */
const edgeThere = (edge, hit) => edge && { type: 'edge', value: { near: edge.near, faces: edge.faces, on: hit?.face ?? edge.faces?.[0] }, ends: edge.ends, hot: { edges: [edge.ends] } }
// The cutaway's cut face is no face of the part: a point is taken on it, nothing else.
const faceThere = (hit) => hit && !hit.cap && { type: 'face', value: faceOf(hit), hot: { faces: hit.face === undefined ? [] : [hit.face], sheet: hit.sheet?.id } }
const bodyThere = (hit) => {
  if (hit?.sheet) return { type: 'body', value: hit.sheet, hot: { faces: [], sheet: hit.sheet.id } }
  const b = hit && !hit.cap && hit.face !== undefined && bodyOf(hit.face)
  return b ? { type: 'body', value: b, hot: { faces: bodyFaces().get(b.id) } } : null
}
const sketchThere = (sketch) => {
  const f = sketch && session.state?.features.find((x) => x.id === sketch.id)
  return f ? { type: 'sketch', value: { id: f.id, name: f.name }, hot: { sketch: sketch.ends } } : null
}
const elementThere = (el) => {
  const value = elementOf(el)
  return value && { type: 'element', value, hot: {} }
}

/** Any one thing, its type said with it; off the part, the scan's own point. */
function anything(e) {
  const got = nearest(e, 7) || (!partThere(e) && scanThere(e, surface.shown() ? surface.at(e) : null))
  // A surface is a body to the tools; asked for any one thing, the place on it.
  if (got?.hot?.sheet) {
    const { at, normal } = partThere(e)
    return { type: 'point', value: { type: 'point', point: at, on: 'part', normal }, hot: { points: [at] } }
  }
  return got ? { ...got, value: { type: got.type, ...got.value } } : null
}
const scanThere = (e, own) => {
  const s = own ? { point: own.at, far: own.far } : stage.scanAt(e)
  return s && { far: s.far, type: 'point', value: { point: s.point, on: 'scan', normal: null }, hot: { points: [s.point] } }
}

/** With nothing asked for: the nearest thing of the kinds a click takes; by: how near an edge a click takes it, px. */
function nearest(e, by = EDGE_BY) {
  const { may } = takes
  const own = surface.shown() ? surface.at(e) : null
  const hit = surface.alone() ? null : partThere(e)
  const region = own?.region && may('region') ? { type: 'region', value: own.region, hot: {} } : null
  const scan = may('scan') && !region ? scanThere(e, own) : null
  if (region && (!hit || own.far < hit.far)) return region
  if (scan && (!hit || scan.far < hit.far + besideOf())) return scan
  const corner = may('corner') && cornerThere(e, hit)
  if (corner) return corner
  const edge = may('edge') ? anyEdge(e, by, hit) : null
  // A sketch lies on the edges made from it, and is drawn over them.
  const sketch = may('sketch') ? stage.sketchAt(e, SKETCH_BY) : null
  const drawn = sketch && (!edge || sketch.off <= Math.max(3, edge.off + 1)) ? sketchThere(sketch) : null
  if (drawn) return drawn
  if (edge) return edge.got
  const face = hit?.sheet ? (may('face') || may('body')) && bodyThere(hit) : may('face') ? faceThere(hit) : may('body') ? bodyThere(hit) : null
  // An element lying on the face it was fitted to is not in front of it.
  const el = may('element') ? stage.elementAt(e) : null
  if (el && (!face || el.far < hit.far - 2 * besideOf())) return elementThere(el) ?? face
  // Nothing of the part may be taken there: what lies behind it is.
  return face || region || scan || null
}

/** All that lies under the pointer, one behind the other, as under() gives each: what a click there could take, whatever the bar lets through, or only what the pick asked for does. */
export function lying(e) {
  if (!stage || asked?.own) return []
  const want = asked ? { face: ['face'], edge: ['edge'], element: ['element'], region: ['region'], point: [], any: ['edge', 'face', 'element'] }[asked.kind].concat(asked.regions ? ['region'] : []) : ['region', 'element', 'sketch', 'edge', 'face', 'body']
  const faces = stage.partThrough(e)
  const got = []
  if (want.includes('edge')) {
    const seen = new Set()
    for (const rim of stage.rimAt(e, asked ? EDGE_ASKED : EDGE_BY, true) ?? []) got.push({ far: 0, ...rimHit(rim) })
    for (const hit of faces) {
      const edge = stage.edgeAt(e, asked ? EDGE_ASKED : EDGE_BY, hit)
      if (edge && !seen.has(edge.ends)) (seen.add(edge.ends), got.push({ far: hit.far - 0.02, ...edgeThere(edge, hit) }))
    }
  }
  if (want.includes('face')) for (const hit of faces) got.push({ far: hit.far, ...faceThere(hit) })
  if (want.includes('element')) for (const el of stage.elementsThrough(e)) if (elementOf(el)) got.push({ far: el.far, ...elementThere(el) })
  if (want.includes('region')) for (const { region, far, at } of surface.through(e)) got.push({ far, type: 'region', value: asked && asked.kind !== 'region' ? { region: region.id, name: region.name, kind: region.kind, at } : region, hot: { region: region.id } })
  if (want.includes('body')) {
    const seen = new Set()
    for (const hit of faces) {
      const b = bodyThere(hit)
      if (b && !seen.has(b.value.id)) (seen.add(b.value.id), got.push({ far: hit.far + 0.02, ...b }))
    }
  }
  const sheet = surface.alone() ? null : partThere(e)
  if (sheet?.sheet && (want.includes('body') || want.includes('face'))) got.push({ far: sheet.far, ...(want.includes('body') ? bodyThere(sheet) : faceThere(sheet)) })
  got.sort((a, b) => a.far - b.far)
  if (asked?.kind === 'any') return got.map((g) => ({ ...g, value: { type: g.type, ...g.value } }))
  // Drawn over everything: first.
  if (want.includes('sketch')) got.unshift(...stage.sketchAt(e, SKETCH_BY, true)?.map(sketchThere).filter(Boolean) ?? [])
  return got
}
/** One of them lit meanwhile, as if the pointer were on it; null: none. */
export function lightUp(got) {
  hot = got?.hot ?? null
  relight()
}

/** One more element picked, or one of them let go: { …the first, ids: all }. */
export function elementToo(x) {
  if (now?.type !== 'element') return setPicked({ type: 'element', ...x })
  const had = now.ids ?? [now.id]
  const ids = had.includes(x.id) ? had.filter((id) => id !== x.id) : [...had, x.id]
  const first = session.state?.elements.find((e) => e.id === ids[0])
  setPicked(first ? { type: 'element', id: first.id, name: first.name, kind: first.kind, ...(ids.length > 1 ? { ids } : {}) } : null)
}

/** Whether two picks of a kind are of one thing. */
const SAME = {
  face: (a, b) => a.face !== null && a.face === b.face,
  element: (a, b) => a.id === b.id,
  body: (a, b) => a.id === b.id,
  region: (a, b) => (a.region ?? a.id) === (b.region ?? b.id),
  edge: (a, b) => edges.has(edgeKey(a)) && edges.get(edgeKey(a)) === edges.get(edgeKey(b)),
}
/** A list with one more, or, where it has it and only is not said, without it. */
function withIt(type, list, value, only = false) {
  const i = SAME[type] ? list.findIndex((p) => SAME[type](p, value)) : -1
  if (i < 0) return [...list, value]
  return only ? list : list.filter((_, k) => k !== i)
}
/** Several of a kind picked, no tool asking. */
function pickThese(type, list) {
  if (!list.length) return setPicked(null)
  const first = { type, ...list[0] }
  if (type === 'element' || type === 'region') return setPicked({ ...first, ids: list.map((x) => x.id) })
  setPicked(list.length > 1 ? { ...first, items: list } : first)
}
/** What is picked as pickThese takes it: elements and regions by what they are now. */
function pickedList() {
  if (now?.type === 'element') return (now.ids ?? [now.id]).map((id) => elementOf({ id })).filter(Boolean)
  if (now?.type === 'region') return now.ids.map((id) => ({ ...now, id }))
  return pickedAll()
}

/** One thing taken as a click takes it (got: as under() gives it); add: beside what is picked, or from it. */
export function take(got, add = false) {
  if (got?.ends) edges.set(edgeKey(got.value), got.ends)
  if (!asked) {
    if (got?.type === 'region') surface.see()
    if (!got || !add || now?.type !== got.type || !SAME[got.type]) return setPicked(got && { type: got.type, ...got.value })
    if (got.type === 'element') return elementToo(got.value)
    return pickThese(got.type, withIt(got.type, pickedList(), got.value))
  }
  if (!got) return
  if (!asked.multiple) {
    asked.got = [got.value]
    return endPick('done')
  }
  // The same one again lets it go.
  asked.got = withIt(got.type, asked.got, got.value)
  relight()
  syncHint()
}
export const click = (e) => take(under(e) || null, e.shiftKey || e.ctrlKey || e.metaKey)

/** Several of a kind taken at once, none of them let go: { value, ends? } each. add: beside what is picked. */
function takeAll(type, list, add) {
  for (const x of list) if (x.ends) edges.set(edgeKey(x.value), x.ends)
  if (asked) {
    for (const { value } of list) asked.got = withIt(type, asked.got, value, true)
    relight()
    return syncHint()
  }
  let all = add && now?.type === type ? pickedList() : []
  for (const { value } of list) all = withIt(type, all, value, true)
  pickThese(type, all)
}

/** The kinds a window may take, the first of them there is any of; one at a time, so that what is picked is all of a kind. */
const IN_WINDOW = ['region', 'face', 'edge', 'element', 'body']
/** What a window drawn over the view takes (windowmaths.js windowOf); add: beside what is picked. Resolves with how many. */
export async function takeWindow(w, add = false) {
  if (!stage || (asked && !asked.multiple)) return 0
  const mine = asked
  const { may } = takes
  const kinds = IN_WINDOW.filter((k) => may(k) && (!asked || k === asked.kind || k === 'region'))
  // More of what is picked already, before another kind.
  if (add && !asked && kinds.includes(now?.type)) kinds.sort((a, b) => (b === now.type) - (a === now.type))
  const [W, H] = [stage.canvas.clientWidth, stage.canvas.clientHeight]
  for (const kind of kinds) {
    let list
    if (kind === 'region') {
      if (!surface.shown()) continue
      const rect = [[w.x0, w.y1], [w.x1, w.y0]].map(([x, y]) => [(x / W) * 2 - 1, 1 - (y / H) * 2])
      const got = await surface.within(rect, !w.touch)
      if (asked !== mine) return 0
      list = got.map((r) => ({ value: asked && asked.kind !== 'region' ? { region: r.id, name: r.name, kind: r.kind, at: null } : r }))
    } else if (surface.alone() && kind !== 'element') continue
    else if (kind === 'edge') list = stage.inWindow(w, 'edge').map((x) => ({ value: { near: x.near, faces: x.faces, on: x.faces[0] }, ends: x.ends }))
    else if (kind === 'element') list = stage.inWindow(w, 'element').map((id) => ({ value: elementOf({ id }) })).filter((x) => x.value)
    else {
      const faces = stage.inWindow(w, 'face')
      if (kind === 'face') list = faces.map((i) => ({ value: wholeFace(i) }))
      else {
        const open = sheets?.within(w) ?? []
        list = (session.state?.bodies ?? []).filter((b) => (b.solid ? (bodyFaces().get(b.id) ?? [])[w.touch ? 'some' : 'every']((i) => faces.includes(i)) : open.includes(b.id))).map((b) => ({ value: { id: b.id, name: b.name } }))
      }
    }
    if (!list.length) continue
    takeAll(kind, list, add)
    return list.length
  }
  if (!asked && !add) setPicked(null)
  return 0
}
/** A face as a click on it would give it, at a place of its own. */
const wholeFace = (i) => {
  const f = stage.faces()[i]
  return { face: i, ...stage.placeOn(i), kind: f.kind, by: f.by || null }
}

/** What is picked widened: 'chain', the edges each goes on into smoothly; 'loop', those round the face it was picked on, or, had already, round its other; 'feature', every face of the features that made them. */
export function widen(how) {
  const type = asked ? asked.kind : now?.type
  const had = asked ? asked.got : pickedAll()
  let list = []
  if (how === 'feature' && type === 'face') list = [...new Set(had.filter((p) => p.by).map((p) => p.by))].flatMap((by) => stage.faces().flatMap((f, i) => (f.by === by ? [{ value: wholeFace(i) }] : [])))
  if (how !== 'feature' && type === 'edge') {
    const are = new Set(had.map((p) => edges.get(edgeKey(p))))
    for (const p of had) {
      if (p.open !== undefined) {
        list.push(...rimsOn(edges.get(edgeKey(p)), how).map((r) => ({ value: rimValue(r), ends: r.ends })))
        continue
      }
      const round = (face) => stage.edgesOn(edges.get(edgeKey(p)), how, face)
      let got = round(p.on)
      if (how === 'loop' && p.faces && got.every((x) => are.has(x.ends))) got = round(p.faces.find((f) => f !== p.on))
      list.push(...got.map((x) => ({ value: { near: x.near, faces: x.faces, on: p.on }, ends: x.ends })))
    }
  }
  if (list.length) takeAll(type, list, true)
  return list.length
}

/** A right click there (viewmenu.js): the thing under it picked, as by a click. What is picked stays where it was that, or nothing is there, or a pick is asked for. */
export function pickAt(e) {
  const got = asked ? null : under(e)
  if (!got) return
  const { value } = got
  const same = {
    face: () => (now.type === 'feature' ? facesOf(now.id) : now.type === 'body' ? (bodyFaces().get(now.id) ?? []) : now.type === 'face' ? pickedAll().map((p) => p.face) : []).includes(value.face),
    edge: () => now.type === 'edge' && pickedAll().some((p) => edges.get(edgeKey(p)) === got.ends),
    element: () => now.type === 'element' && (now.ids ?? [now.id]).includes(value.id),
    sketch: () => now.type === 'sketch' && now.id === value.id,
    region: () => now.type === 'region' && now.ids.includes(value.id),
    body: () => now.type === 'body' && pickedAll().some((b) => b.id === value.id),
    point: () => false,
  }[got.type]
  if (!now || !same()) take(got)
}

/** What the pointer passes over lit; its presses are pickbar.js's. */
function listen(canvas) {
  // Lit under the pointer, once a frame, while no button is held.
  let moved = null
  const over = (next) => {
    if (JSON.stringify([next?.faces, next?.points]) === JSON.stringify([hot?.faces, hot?.points]) && next?.sheet === hot?.sheet && next?.edges?.[0] === hot?.edges?.[0] && next?.sketch === hot?.sketch) return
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
  sheets = stage && createSheets(stage, { load: (id) => bytes(`studio/sheet/${id}`), changed: () => syncBar() })
  $('#st-hint-done').onclick = () => endPick('done')
  $('#st-hint-stop').onclick = () => endPick(null)
  $('#st-bar-range').onchange = (e) => {
    stage?.setDeviation({ R: Number(e.target.value) })
    e.target.blur()
    syncBar()
  }
  let seq = null
  on('state', () => {
    if (rims.of !== rimsNow()) drawRims()
    drawSheets()
    showSheets()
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
    drawRims()
    relight()
    showSheets()
  })
  on('laid', () => showSheets())
  // Opened again: the shapes are numbered from one again.
  on('opened', () => (shownSeq = null))
}
