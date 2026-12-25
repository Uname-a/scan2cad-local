// SPDX-License-Identifier: AGPL-3.0-only
// What is selected on Studio's scan (PARITY.md X3) and its regions as things of
// the window (X4 to X6): the scan's triangles drawn, a colour a region; what is
// chosen of them; the edits by hand with their undo, taken in turn with the
// engine's steps; and all of it kept with the part (src/studioregions.js). The
// work on the triangles is the worker's (regionwork.js); regiontools.js draws
// the shapes, regionbar.js the strip and the list.

import * as THREE from 'three'
import { mark, t, tn } from '../i18n.js'
import { num } from '../format.js'
import { areaNum, len, unitWord } from '../lengths.js'
import { ask, fail, notify } from '../ui.js'
import { api, jobId } from './api.js'
import { ROW } from './labels.js'
import { back, before, between, columns, placed, pointed } from './rigid.js'
import { hasTriangles, moved, scanNow, scanWhole } from './scan.js'
import { call, emit, on, session, stepsBeside, taken } from './session.js'
import { plainly } from './tool-run.js'
import { pick, picked, redress, scanSurface, setPicked, viewer } from './view.js'

/** list: regionwork.js list() or null before the scan was cut into regions; chosen: { count, area } selected; fine: the slider, 0 coarse to 1 fine; busy: what runs, in words, or null. */
export const now = { list: null, chosen: { count: 0, area: 0 }, fine: 0.5, busy: null, tab: false, ticked: false }
let labels = null
/** What each region is, beside the labels (regionwork.js kept()). */
let meta = null
/** After an edit of the scan's mesh: the regions as they were on each mesh of this session, by its key, and the mesh they were on last. */
const had = new Map()
let last = null
/** Those an edit left too little of, for when it is undone: had tells a mesh by its triangles' order, which is another once it was edited. */
let lost = null
/** The edit of the mesh the triangles drawn are of (the state's scan.edit). */
let drawn = 0
const editNow = () => session.state?.scan?.edit ?? 0
let mesh = null
let texture = null
/** Region steps to undo and to redo: how many of the engine's stood when each was made. */
let made = []
let gone = []

export const KIND_WORDS = { flat: mark('flat'), round: mark('round'), cone: mark('cone'), ball: mark('ball'), ring: mark('ring'), pulled: mark('pulled'), turned: mark('turned'), free: mark('free') }
export const kindOf = (r) => t(KIND_WORDS[r.kind])
export const nameOf = (r) => r.name ?? t('Region {n}', { n: r.id })
export const regionOf = (id) => now.list?.regions.find((r) => r.id === id) ?? null
/** The regions picked, or none. */
export const pickedRegions = () => (picked()?.type === 'region' ? picked().ids.map(regionOf).filter(Boolean) : [])
/** A region's size and noise in words. */
export const sizeOf = (r) => [r.r && r.kind !== 'ring' ? `Ø ${len(2 * r.r, 2)}` : r.kind === 'ring' ? `R ${len(r.R, 2)} / ${len(r.r, 2)}` : '', r.halfAngle ? `${num(r.halfAngle, 2)}°` : '', r.kind === 'pulled' ? t('draft {deg}°', { deg: num(r.draftDeg, 2) }) : ''].filter(Boolean).join(' · ')

// ---- one thing at a time in the worker

let queue = Promise.resolve()
/** A step of the worker's, after those before it; its picture and labels taken in. */
function work(what, args = {}, say = null) {
  const run = async () => {
    const whole = await scanWhole()
    if (!whole) throw new Error(t('This scan has no triangles to select: it came as points.'))
    lay(whole)
    if (say) (now.busy = say), emit('regions')
    try {
      const got = await whole.mesh.ask(what, args)
      if (got?.picture) paint(got.picture)
      // The regions as they are kept have theirs packed into words: not those a click is read by.
      if (ArrayBuffer.isView(got?.labels)) ({ labels, meta } = got)
      if (got?.runs) now.list = got
      if (got?.chosen) now.chosen = got.chosen
      else if (got && 'count' in got) now.chosen = { count: got.count, area: got.area }
      return got
    } finally {
      if (say) now.busy = null
      emit('regions')
    }
  }
  const mine = queue.then(run)
  queue = mine.catch(() => {})
  return mine
}

// ---- drawn

function paint(picture) {
  if (!texture || texture.image.data.length !== picture.length) {
    texture?.dispose()
    texture = new THREE.DataTexture(picture, ROW, picture.length / 4 / ROW, THREE.RGBAFormat, THREE.UnsignedByteType)
    texture.colorSpace = THREE.SRGBColorSpace
    if (mesh) mesh.material.userData.colours.value = texture
  }
  texture.image.data = picture
  texture.needsUpdate = true
  viewer()?.draw()
}
/** The triangles in the view, each in the colour the picture has for it. */
function lay(whole) {
  if (mesh?.geometry === whole.geometry || !viewer()) return
  drawn = editNow()
  lies = { P: whole.geometry.getAttribute('position').array, pose: whole.pose }
  const material = new THREE.MeshStandardMaterial({ flatShading: true, metalness: 0, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const colours = (material.userData.colours = { value: texture })
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uColours = colours
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uColours;\nvarying vec3 vOwn;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  int triangle = gl_VertexID / 3;\n  vOwn = texelFetch( uColours, ivec2( triangle % ${ROW}, triangle / ${ROW} ), 0 ).rgb;`)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOwn;').replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = vOwn;')
  }
  material.customProgramCacheKey = () => 'regions'
  mesh = new THREE.Mesh(whole.geometry, material)
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  // Read for something else (By symmetry), it is not to be seen: black, before it has colours.
  mesh.visible = shows()
  place()
  viewer().setSurface(mesh)
}
/** The corners of the triangles drawn, and the pose they were read in. */
let lies = null
/** Where the scan lies now. */
function place() {
  if (!mesh) return
  const m = moved()
  mesh.matrix.copy(m ? new THREE.Matrix4().fromArray(columns(m)) : new THREE.Matrix4())
  mesh.matrixWorldNeedsUpdate = true
}

/** A place on the page as the scan's triangle there: { triangle, point (the mesh's axes), at (the part's), far }, or null. past: only what lies further off than that, mm. */
export function hitAt(e, past = null) {
  const whole = scanNow()
  const v = viewer()
  if (!whole || !v || !mesh) return null
  const m = moved()
  const ray = v.rayAt(e)
  const home = m ? back(m) : null
  const from = placed(home, ray.from)
  const beyond = (x, y, z) => past === null || Math.hypot(x - from[0], y - from[1], z - from[2]) > past
  const got = whole.mesh.hit({ from, dir: pointed(home, ray.dir) }, (x, y, z) => beyond(x, y, z) && v.cutSees(placed(m, [x, y, z])))
  return got ? { triangle: got.triangle, point: got.point, at: placed(m, got.point), far: got.distance } : null
}

/** The triangles of some regions as they lie in the part, nine numbers each. */
export function regionSoup(ids) {
  const are = new Set(ids)
  const P = scanNow()?.geometry.getAttribute('position').array
  const m = moved()
  const out = []
  if (P && labels) for (let i = 0; i < labels.length; i++) if (are.has(labels[i])) for (let k = 0; k < 3; k++) out.push(...placed(m, [P[9 * i + 3 * k], P[9 * i + 3 * k + 1], P[9 * i + 3 * k + 2]]))
  return Float32Array.from(out)
}

/** The material the regions' colours are drawn with (looks.js), or null before they are drawn. */
export const drawnWith = () => (now.list?.regions.length ? (mesh?.material ?? null) : null)
/** Whether the triangles stand in the view, and alone. */
const asking = () => wanted > 0
let wanted = 0
/** A tool's pick is under way that also takes a region: they are shown for it where there are any. */
let also = false
const shows = () => Boolean(mesh) && (now.tab || now.ticked || asking() || (also && Boolean(now.list?.regions.length)))
scanSurface({
  shown: shows,
  alone: () => shows() && (now.tab || asking()),
  at(e) {
    const hit = hitAt(e)
    const r = hit && labels ? regionOf(labels[hit.triangle]) : null
    return hit && { ...hit, region: r && { id: r.id, ids: [r.id], name: nameOf(r), kind: r.kind } }
  },
  /** Every region under the pointer, one behind the other, shown or not: [{ region, far, at }]. */
  through(e) {
    const got = new Map()
    let past = null
    for (let i = 0; labels && i < 40; i++) {
      const hit = hitAt(e, past)
      if (!hit) break
      past = hit.far + 1e-3
      const r = regionOf(labels[hit.triangle])
      if (r && !got.has(r.id)) got.set(r.id, { region: { id: r.id, ids: [r.id], name: nameOf(r), kind: r.kind }, far: hit.far, at: hit.at })
    }
    return [...got.values()]
  },
  /** The regions in a window drawn over the view: rect, its two corners on it, −1 to 1; whole: only those all in it. */
  async within(rect, whole) {
    const v = viewer()
    const sel = { kind: 'screen', shape: 'rect', points: rect, matrix: v.onScreen(moved() ? columns(moved()) : null), viewport: [v.canvas.clientWidth, v.canvas.clientHeight] }
    const { ids } = await work('within', { sel, whole })
    return ids.map(regionOf).filter(Boolean).map((r) => ({ id: r.id, ids: [r.id], name: nameOf(r), kind: r.kind }))
  },
  /** One picked that the view does not show: the regions are shown with the rest from now on. */
  see: () => shows() || setTicked(true),
  light: (ids) => light(ids),
  want(yes) {
    if (also === yes) return
    also = yes
    if (now.list?.regions.length) dress()
  },
})
let lit = ''
function light(ids) {
  const key = ids.join()
  if (key === lit || !mesh) return
  lit = key
  work('show', { hot: ids }).catch(() => {})
}
/** Shown or not, as the tab, the tick and a pick asked for have it. */
function dress() {
  if (mesh) mesh.visible = shows()
  redress()
  emit('shown')
}
/** The Regions tab opened or left. */
export async function setTab(open) {
  if (now.tab === open) return
  now.tab = open
  dress()
  await look()
  emit('regions')
}
/** The scan read for the tab, once a session: the tab may be opened before the part is. */
async function look() {
  if (!now.tab || looked || session.ended || !hasTriangles()) return
  looked = true
  await ready().catch(fail)
}
let looked = false
export async function setTicked(yes) {
  now.ticked = yes
  if (yes) await cutOnce().catch(fail)
  dress()
}

// ---- begun, and kept with the part

let coming = null
/** The scan read and drawn, and the regions kept with the part taken up. */
export function ready() {
  return (coming ??= begin().catch((err) => {
    coming = null
    throw err
  }))
}
/** After an edit of the scan's mesh: once the mesh as it is now is what is drawn and selected on, its regions with it. */
export async function redrawn() {
  await scanWhole()
  await ready()
}
async function begin() {
  now.busy = t('Reading the scan…')
  emit('regions')
  try {
    const edited = Boolean(last)
    if (edited || had.size) {
      const before = last ?? lost
      const { pose, ...of } = before ?? {}
      last = null
      const got = await work('carry', { had: [...had.values()], last: before && of, move: before && between(pose, scanNow()?.pose ?? null) })
      lost = got.fits ? null : before
      if (got.fits) return void keepSoon()
    }
    if (edited) {
      await work('show', {})
      // None are the part's now, until the edit is undone: kept so, or they would be taken for another scan's as it is opened again.
      keepSoon()
      return notify(t('The edit left too little of the scan’s regions: cut it into regions again.'))
    }
    const kept = doc ?? (await api('studio/regions')).regions
    doc = null
    const got = kept ? await work('take', { doc: kept, pose: (await scanWhole())?.pose ?? null }) : null
    if (got?.fits) now.fine = got.how.fine
    else await work('show', {})
    // Dropped with an edit of its mesh, which has said so: no more to say with the next.
    if (kept?.regions.length && !got.fits && !had.size) notify(t('The regions kept with this part are of another scan: they are left out.'))
    work('ready').catch(() => {})
  } finally {
    now.busy = null
    dress()
    emit('regions')
  }
}
/** What the part had kept, looked for as it is opened; drawn once wanted. */
let doc = null
on('opened', () => {
  drop()
  had.clear()
  last = lost = null
  api('studio/regions').then(({ regions }) => {
    doc = regions
    if (regions && hasTriangles()) ready().catch(() => {})
  }).catch(() => {})
})
function drop() {
  if (mesh) (viewer()?.setSurface(null), mesh.material.dispose())
  texture?.dispose()
  mesh = texture = labels = meta = coming = doc = null
  looked = false
  made = []
  gone = []
  lit = ''
  Object.assign(now, { list: null, chosen: { count: 0, area: 0 }, busy: null })
}
on('ended', drop)
on('scan', () => {
  // Another scan's triangles: nothing of the last one's holds.
  if (!mesh) return
  // Its mesh edited: the regions go over to it.
  if (drawn !== editNow() && labels && now.list?.regions.length) {
    had.set(meta.key, { meta, labels })
    if (had.size > 6) had.delete(had.keys().next().value)
    last = { meta, labels, ...lies }
  }
  drop()
  // Without any on the mesh before, those of this very one may be known, as after an undo.
  if (last || had.size) ready().catch(fail)
  else look()
})
on('state', () => {
  look()
  if (mesh && session.state && drawn !== editNow()) scanWhole().catch(fail)
  place()
  viewer()?.draw()
})

let saving = null
/** The regions kept beside the part a moment after the last change, as a draft until the part is updated. */
function keepSoon() {
  clearTimeout(saving)
  saving = setTimeout(keepNow, 700)
}
export async function keepNow() {
  clearTimeout(saving)
  if (saving === null || !session.state || session.ended) return
  saving = null
  try {
    const got = await work('kept', { pose: scanNow().pose, edited: Boolean(editNow() || had.size) })
    const { state } = await api('studio/regions', { body: { regions: got } })
    if (session.state && !session.ended) taken(state)
  } catch (err) {
    fail(err)
  }
}

// ---- the steps

const depth = () => session.state?.steps ?? 0
/** One step on the regions, to be undone. */
async function step(what, args, say) {
  const got = await work(what, args, say)
  if (!got || got.why) return got
  made.push(depth())
  if (made.length > 60) made.shift()
  gone = []
  keepSoon()
  emit('state')
  return got
}
stepsBeside({
  turn: (way) => (way === 'undo' ? made : gone).at(-1) === depth(),
  word: () => t('a change of the regions'),
  async step(way) {
    const [from, to] = way === 'undo' ? [made, gone] : [gone, made]
    await work(way === 'undo' ? 'back' : 'forth')
    to.push(from.pop())
    keepPicked()
    keepSoon()
  },
})
/** Regions picked that are no more are let go. */
function keepPicked() {
  const p = picked()
  if (p?.type === 'region' && p.ids.some((id) => !regionOf(id))) setPicked(null)
}

export const toleranceOf = () => session.T ?? 0.1
let cuts = 0
let cutting = null
/** The scan cut into regions, fine from 0 (coarse) to 1. One still under way for where the slider was is given up, and its asker gets this one's. */
export const segment = (fine = now.fine) => (cutting = cut(fine, ++cuts))
async function cut(fine, turn) {
  now.fine = fine
  await ready()
  scanNow().mesh.ask('newer', { turn }).catch(() => {})
  const args = { how: { fine, T: toleranceOf() }, turn }
  const say = t('Cutting the scan into regions…')
  await work('glance', args, say)
  const got = turn === cuts ? await step('segment', args, say) : null
  if (!got) return turn === cuts ? got : cutting
  keepPicked()
  return got
}
/** Cut once, where it is not yet. */
export async function cutOnce() {
  await ready()
  if (!now.list?.regions.length) await segment()
}
/** The plane the scan mirrors itself about, in the axes its triangles were read in: { normal, at, rms, share }, or null. */
export async function mirrorOf() {
  const flat = (now.list?.regions ?? []).filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area).slice(0, 8)
  return (await work('mirror', { dirs: flat.map((r) => r.normal) })).plane
}
/** A selection made: sel as regionwork.js takes it. */
export async function choose(sel, how = 'add', more = {}) {
  await ready()
  return work('pick', { how, sel, ...more })
}

const WHY = {
  none: () => t('Nothing is selected there: select triangles of the scan first.'),
  all: () => t('All of the region is selected: select a part of it to split it off.'),
  one: () => t('Pick two regions or more: click one, then the others with Shift held.'),
  beside: () => t('The line does not go across the region picked: draw it from one edge of the region to another.'),
}
/** One edit by hand (regionwork.js edit), and the region it was about picked. */
export async function edit(what) {
  await ready()
  const got = await step('edit', { edit: what })
  if (got.why) return void notify(what.do === 'cut' ? t('This region is in one piece.') : WHY[got.why](), { bad: true })
  const r = got.id && regionOf(got.id)
  setPicked(r ? { type: 'region', id: r.id, ids: [r.id], name: nameOf(r), kind: r.kind } : null)
  return got
}

/** A button of the Regions tab. at: the button, for a menu under it. */
export async function regionCommand(what) {
  const some = pickedRegions()
  const one = () => {
    if (some.length === 1) return some[0].id
    notify(t('Pick a region first: click one in the view.'), { bad: true })
    return null
  }
  if (['grow', 'shrink', 'invert', 'none'].includes(what)) return choose({ kind: what })
  if (what === 'segment') return segment()
  if (what === 'new') return edit({ do: 'new' })
  if (what === 'merge') return edit({ do: 'merge', ids: some.map((r) => r.id) })
  if (what === 'delete') {
    if (!some.length) return void one()
    return edit({ do: 'delete', ids: some.map((r) => r.id) })
  }
  const id = one()
  if (id === null) return
  // Nothing selected to split off: the line that parts it is drawn (regiontools.js).
  if (what === 'split' && !now.chosen.count) return void emit('line')
  if (what === 'name') {
    const name = await ask(t('Another name for {name}:', { name: nameOf(some[0]) }), { input: nameOf(some[0]), ok: t('Rename') })
    return name === null || name === undefined ? undefined : edit({ do: 'name', id, name })
  }
  if (what.startsWith('kind:')) return edit({ do: 'kind', id, kind: what.slice(5) || null })
  return edit({ do: { split: 'split', add: 'add', take: 'take', cut: 'cut', larger: 'grow', smaller: 'shrink' }[what], id })
}

// ---- picked by a tool (X6)

/**
 * Regions asked for in the view: one, or a list with multiple; null on Esc. kinds: those that will do; the scan is cut
 * into regions first where it is not yet.
 */
export async function pickRegions({ multiple = false, kinds = null, hint = '' } = {}) {
  await cutOnce()
  wanted++
  dress()
  try {
    for (;;) {
      const got = await pick('region', { multiple, hint: hint || (multiple ? t('Click the regions') : t('Click a region of the scan')) })
      if (!got) return null
      const list = [got].flat().map((x) => regionOf(x.id)).filter(Boolean)
      const wrong = kinds && list.find((r) => !kinds.includes(r.kind))
      if (!wrong) return multiple ? list : list[0]
      notify(t('{name} is {kind}: this takes {kinds}.', { name: nameOf(wrong), kind: kindOf(wrong), kinds: kinds.map((k) => t(KIND_WORDS[k])).join(', ') }), { bad: true })
    }
  } finally {
    wanted--
    dress()
  }
}

/** A region's place and ways in the part's axes: { ...r, at, normal, axis, dir }. */
export function lying(r) {
  const m = moved()
  return { ...r, at: placed(m, r.at), ...Object.fromEntries(['normal', 'axis', 'dir'].filter((k) => r[k]).map((k) => [k, pointed(m, r[k])])), seed: placed(m, r.seed) }
}
/** Places over regions (or the selection, null) with normals, in the part's axes: { P, N, W, area }. */
export async function placesOf(ids, most = 2000) {
  const got = await work('places', { ids, most })
  const m = moved()
  if (m)
    for (let i = 0; i < got.P.length; i += 3) {
      got.P.set(placed(m, [got.P[i], got.P[i + 1], got.P[i + 2]]), i)
      got.N.set(pointed(m, [got.N[i], got.N[i + 1], got.N[i + 2]]), i)
    }
  return got
}

/** The engine's own points in regions (or the selection, null), spread over them. flat: of the flat face that is most of it alone, the rounding round it left out. */
export const verticesOf = async (ids, most = 4000, flat = false) => (await work('vertices', { ids, flat, points: `/api/jobs/${jobId}/studio/scan/${scanNow().n}/points`, most })).vertices
/** The vertices that carry a region past its patch's edges: [{ place, by, reach }], a number or null each (patchmaths.js vertexPast). */
export async function verticesPast(edges) {
  // The points lie as the scan did when it was read: an alignment since has moved the part's axes from under them.
  const m = moved()
  return (await work('past', { edges: edges.map((e) => ({ ...e, place: before(m, e.place) })), points: `/api/jobs/${jobId}/studio/scan/${scanNow().n}/points` })).vertices
}

/** The engine's shape for a region's kind. */
export const SHAPE = { flat: 'plane', round: 'cylinder', cone: 'cone', ball: 'sphere', ring: 'torus' }
/** What was fitted to a region here, by its shape and its triangles: not fitted twice. */
const fitted = new Map()
/**
 * A shape fitted to regions (their numbers), or to what is selected (null), by the engine, to all of their points: the
 * element { id, name, kind, fit }. Throws the engine's refusal in plain words.
 */
export async function fitThere(kind, ids = null, { quiet = false } = {}) {
  const regions = ids?.map(regionOf)
  const key = regions && JSON.stringify([kind, regions.map((r) => [r.id, r.triangles, r.area]), session.state.scan?.pose])
  const had = key && fitted.get(key)
  const there = had && session.state.elements.find((e) => e.id === had && e.fit)
  if (there) return there
  const vertices = await verticesOf(ids)
  if (vertices.length < 3) throw new Error(t('Nothing is selected there: select triangles of the scan first.'))
  const was = new Set(session.state.elements.map((e) => e.id))
  const r = await call('element_fit_marked', { kind, vertices }, { quiet })
  if (!r.ok) throw new Error(plainly(r.error))
  const e = session.state.elements.find((x) => !was.has(x.id))
  if (key && e) fitted.set(key, e.id)
  return e
}
/** A Fit button pressed with triangles selected or a region picked: the shape at once, no box. false: neither is there. */
export async function fitChosen(kind) {
  const some = pickedRegions()
  if (!now.chosen.count && !some.length) return false
  try {
    const e = await fitThere(kind, now.chosen.count ? null : some.map((r) => r.id))
    if (now.chosen.count) await choose({ kind: 'none' })
    if (e) setPicked({ type: 'element', id: e.id, name: e.name, kind: e.kind })
  } catch (err) {
    fail(err)
  }
  return true
}

/** An area in words. */
export const areaText = (mm2) => `${areaNum(mm2, mm2 < 100 ? 1 : 0)} ${unitWord('mm²')}`
/** What is selected, in words for the foot line, or ''. */
export const chosenLine = () => (now.chosen.count ? tn(now.chosen.count, '{n} triangle selected, {area}', '{n} triangles selected, {area}', { area: areaText(now.chosen.area) }) : '')
