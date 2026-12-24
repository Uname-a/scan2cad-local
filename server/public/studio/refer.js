// SPDX-License-Identifier: AGPL-3.0-only
// Reference geometry in Studio (PARITY.md X10): the engine's ways to make a
// plane, a line or a point each a row of a menu that says what it takes; and
// the ways it lacks, worked out here and made as elements of numbers — the axis
// a region is turned about, the way one is pulled, the mean of several planes,
// the scan's furthest point along a direction, a plane from a line drawn across
// the view, a line through a point parallel to another. Those of numbers stay
// where they were made: they do not follow what they were made from.
//
// Several elements picked with Shift are offered what is made of just them.

import { t } from '../i18n.js'
import { unitWord } from '../lengths.js'
import { fail } from '../ui.js'
import { back, placed, pointed } from './rigid.js'
import { axisOf, lineAt, lineOf, madeOf, takeRegions } from './regionpick.js'
import { cutOnce, lying, nameOf, now as regions, pickRegions, pickedRegions, placesOf } from './regions.js'
import { moved, scanWhole } from './scan.js'
import { session } from './session.js'
import { $, popMenu } from './shell-ui.js'
import { cross, dot, unit } from './surfit.js'
import { pick, picked, setPicked, viewer } from './view.js'
import { axisFor, pullOf, squared } from './wizardmaths.js'

const r5 = (v) => Math.round(v * 1e5) / 1e5 + 0
const r9 = (v) => Math.round(v * 1e9) / 1e9 + 0
const show = (e) => e && setPicked({ type: 'element', id: e.id, name: e.name, kind: e.kind })
const byId = (id) => session.state.elements.find((e) => e.id === id && e.fit)
const middleOf = (e) => e.fit.center ?? e.fit.point ?? e.fit.at
const wayOf = (e) => e.fit.normal ?? e.fit.axis ?? e.fit.direction ?? e.fit.dir
const span = () => {
  const b = session.state.scan?.bounds ?? viewer().bounds()
  return Math.hypot(...b.max.map((v, i) => v - b.min[i]))
}
const planeAt = (at, normal, name) => {
  const [px, py, pz] = at.map(r5)
  const [nx, ny, nz] = normal.map(r9)
  return madeOf({ kind: 'plane', method: 'plane-coords', params: { nx, ny, nz, px, py, pz }, name })
}
const pointAt = ([x, y, z], name) => madeOf({ kind: 'point', method: 'point-coords', params: { x: r5(x), y: r5(y), z: r5(z) }, name })
const free = (name) => {
  const names = new Set(session.state.elements.map((e) => e.name))
  if (!names.has(name)) return name
  for (let n = 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`
}

/** The elements picked, or asked for: some of these kinds, regions made into elements; null on Esc. */
async function elements(kinds, { multiple = false, hint }) {
  const p = picked()
  const had = p?.type === 'element' ? (p.ids ?? [p.id]).map(byId).filter((e) => e && kinds.includes(e.kind)) : []
  if (had.length && (multiple ? had.length > 1 : true)) return had
  const got = await takeRegions(await pick('element', { multiple, hint, regions: true }), 'element')
  if (!got) return null
  const list = [got].flat().map((x) => byId(x.id)).filter(Boolean)
  if (list.every((e) => kinds.includes(e.kind))) return list
  throw new Error(t('That is of another kind than this takes.'))
}

// ---- the two finders

async function regionsFor(kinds, hint) {
  const had = pickedRegions()
  if (had.length && had.every((r) => kinds.includes(r.kind))) return had
  await cutOnce()
  return pickRegions({ kinds, hint, multiple: true })
}
/** The run of regions one is of, turned about one axis or pulled one way (segment.js runsOf). */
const runWith = (kind, r) => regions.list.runs.find((x) => x.kind === kind && x.regions.includes(r.id))
const inPart = (d) => (moved() ? pointed(moved(), d) : d)

async function turnedAxis() {
  const some = await regionsFor(['turned', 'round', 'cone', 'ring'], t('Click the turned regions, one or more; Enter when done'))
  if (!some) return
  if (some.length === 1) return show(await lineOf(some[0]))
  const { P, N } = await placesOf(some.map((r) => r.id))
  const ax = axisFor(some.map(lying), P, N)
  if (ax.why) throw new Error(t('These faces are not turned about one axis: leave out those that are not.'))
  show(await lineAt({ at: ax.at, dir: ax.dir, length: span(), name: free(t('Axis of {name}', { name: some.map(nameOf).join(', ') })) }))
}
/** One wall is enough where those beside it lean the same way; else two or more. */
async function pulledWay() {
  const some = await regionsFor(['pulled', 'flat', 'round', 'cone'], t('Click the pulled walls, one or more; Enter when done'))
  if (!some) return
  const name = free(t('Direction of {name}', { name: some.map(nameOf).join(', ') }))
  const run = some.length === 1 && runWith('pulled', some[0])
  let dir = run ? inPart(run.dir) : some.length === 1 && some[0].kind === 'pulled' ? lying(some[0]).dir : null
  if (!dir) {
    if (some.length === 1) throw new Error(t('One flat wall can be pulled many ways, and none beside it leans as it does: pick a second wall with Shift.'))
    const pull = pullOf(some.map(lying), (await placesOf(some.map((r) => r.id))).N)
    if (pull.why) throw new Error(t('These faces are not pulled one way: leave out those that lean another way, or pick a flat top.'))
    dir = pull.dir
  }
  show(await lineAt({ at: lying(some[0]).seed, dir, length: span() / 2, name }))
}

// ---- made here, of numbers

async function meanPlane(list) {
  const some = list ?? (await elements(['plane'], { multiple: true, hint: t('Click the planes, or flat regions; Enter when done') }))
  if (!some) return
  if (some.length < 2) throw new Error(t('Two planes or more: click one, then the others.'))
  const first = wayOf(some[0])
  const normals = some.map((e) => wayOf(e).map((v) => v * Math.sign(dot(wayOf(e), first) || 1)))
  if (normals.some((n) => dot(n, first) < 0.5)) throw new Error(t('These planes face too many ways for a mean.'))
  const sum = (A) => A.reduce((s, p) => s.map((v, i) => v + p[i]), [0, 0, 0])
  show(await planeAt(sum(some.map(middleOf)).map((v) => v / some.length), unit(sum(normals)), free(t('Mean plane'))))
}

async function parallelLine(list) {
  let line = list?.find((e) => e.kind !== 'point')
  let point = list?.find((e) => e.kind === 'point') && middleOf(list.find((e) => e.kind === 'point'))
  if (!line) line = (await elements(['line', 'cylinder', 'cone', 'plane'], { hint: t('Click the line, the round face or the plane it runs along') }))?.[0]
  if (!line) return
  if (!point) point = (await pick('point', { hint: t('Click the point it goes through') }))?.point
  if (!point) return
  show(await lineAt({ at: point, dir: wayOf(line), length: span() / 2, name: free(t('Line along {name}', { name: line.name })) }))
}

/** The scan's furthest place along a direction. */
async function furthest(dir) {
  const whole = await scanWhole()
  if (!whole) throw new Error(t('This scan has no triangles to look over: it came as points.'))
  const m = moved()
  const got = await whole.mesh.ask('furthest', { dir: m ? pointed(back(m), dir) : dir })
  return placed(m, got.point)
}
function furthestMenu(at, plane) {
  const go = async (ask) => {
    try {
      const dir = await ask()
      if (!dir) return
      const p = await furthest(dir)
      show(plane ? await planeAt(p, dir, free(t('Furthest plane'))) : await pointAt(p, free(t('Furthest point'))))
    } catch (err) {
      fail(err)
    }
  }
  const e = picked()?.type === 'element' && byId(picked().id)
  const along = async (s) => {
    const x = e && wayOf(e) ? e : (await elements(['line', 'cylinder', 'cone', 'plane', 'circle'], { hint: t('Click what says the direction') }))?.[0]
    return x && wayOf(x).map((v) => s * v)
  }
  popMenu(
    at,
    [
      { say: t('Furthest along') },
      ...['+X', '−X', '+Y', '−Y', '+Z', '−Z'].map((w) => ({ label: w, run: () => go(() => [0, 1, 2].map((i) => ('XYZ'[i] === w[1] ? (w[0] === '+' ? 1 : -1) : 0))) })),
      { line: true },
      { label: t('Along an element or a region'), run: () => go(() => along(1)) },
      { label: t('Against it'), run: () => go(() => along(-1)) },
    ],
    { label: t('The direction') },
  )
}

/** A line drawn over the view: its two ends on the page, or null on Esc. */
function drawnLine() {
  return new Promise((done) => {
    const area = $('#st-view')
    const sheet = document.createElement('div')
    sheet.className = 'rf-sheet'
    sheet.innerHTML = '<svg><line hidden></line></svg>'
    const hint = $('#st-hint')
    const line = sheet.querySelector('line')
    let from = null
    const put = (e) => {
      const r = sheet.getBoundingClientRect()
      const [a, b] = [from, [e.clientX, e.clientY]].map(([x, y]) => [x - r.left, y - r.top])
      for (const [k, v] of Object.entries({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] })) line.setAttribute(k, v)
      line.removeAttribute('hidden')
    }
    const end = (got) => {
      sheet.remove()
      hint.hidden = true
      document.removeEventListener('keydown', key, true)
      $('#st-hint-stop').removeEventListener('click', none)
      done(got)
    }
    const none = () => end(null)
    const key = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      end(null)
    }
    sheet.onpointerdown = (e) => {
      if (e.button) return end(null)
      sheet.setPointerCapture(e.pointerId)
      from = [e.clientX, e.clientY]
    }
    sheet.onpointermove = (e) => from && put(e)
    sheet.onpointerup = (e) => {
      if (!from) return
      const to = [e.clientX, e.clientY]
      if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 12) return void (from = null)
      end([from, to])
    }
    document.addEventListener('keydown', key, true)
    $('#st-hint-stop').addEventListener('click', none)
    $('#st-hint-text').textContent = t('Drag a line across the part: a plane stands on it, seen edge on')
    $('#st-hint-done').hidden = true
    hint.hidden = false
    area.append(sheet)
  })
}
/** Drawn by hand, a plane nearer square to an axis than this was meant so. */
const MEANT_DEG = 1.5
async function viewPlane() {
  const got = await drawnLine()
  if (!got) return
  const v = viewer()
  const [a, b] = got.map(([clientX, clientY]) => v.rayAt({ clientX, clientY }))
  const far = span()
  const on = (r, k) => r.from.map((x, i) => x + k * r.dir[i])
  let normal = unit(cross(a.dir, on(b, far).map((x, i) => x - on(a, far)[i])))
  const s = squared(normal, true)
  if (s.off < MEANT_DEG) normal = [0, 1, 2].map((i) => (Math.abs(s.dir[i]) > 0.9 ? Math.sign(s.dir[i]) : 0))
  // Its middle by the scan's own.
  const box = session.state.scan?.bounds ?? v.bounds()
  const mid = box.min.map((x, i) => (x + box.max[i]) / 2)
  const k = dot(on(a, far).map((x, i) => x - mid[i]), normal)
  show(await planeAt(mid.map((x, i) => x + k * normal[i]), normal, free(t('Plane from the view'))))
}

// ---- the menus

const ROW = (label, takes, run) => ({ label, mark: takes, run: () => Promise.resolve().then(run).catch(fail) })
/** open(method): the engine's own way, in the Construct box. */
const MENUS = {
  plane: (open, at) => [
    ROW(t('Offset from a plane'), t('plane, {unit}', { unit: unitWord() }), () => open('plane-offset')),
    ROW(t('Parallel, through a point'), t('plane, point'), () => open('plane-offset-point')),
    ROW(t('Midway between two planes'), t('2 planes'), () => open('plane-midplane')),
    ROW(t('Mean of several planes'), t('planes'), () => meanPlane()),
    ROW(t('Turned about an axis'), t('axis, plane, °'), () => open('plane-angle')),
    ROW(t('Through three points'), t('3 points'), () => open('plane-three-points')),
    ROW(t('Square to a line, at a point'), t('line, point'), () => open('plane-line-point')),
    ROW(t('Through a line, square to a plane'), t('line, plane'), () => open('plane-line-plane')),
    ROW(t('Through two lines'), t('2 lines'), () => open('plane-two-lines')),
    ROW(t('Touching a ball'), t('ball, point'), () => open('plane-tangent-sphere')),
    ROW(t('Touching a round face'), t('cylinder, point'), () => open('plane-tangent-cylinder')),
    ROW(t('At the scan’s furthest point'), t('direction'), () => furthestMenu(at, true)),
    ROW(t('Drawn across the view'), t('a line drawn'), viewPlane),
    ROW(t('The mirror plane'), t('the scan'), () => open('plane-symmetry')),
    ROW(t('By numbers'), t('point, normal'), () => open('plane-coords')),
  ],
  line: (open) => [
    ROW(t('Axis a region is turned about'), t('region'), turnedAxis),
    ROW(t('Direction a region is pulled along'), t('region'), pulledWay),
    ROW(t('Axis of a round element'), t('cylinder, cone, ring'), () => open('line-axis')),
    ROW(t('Through two points'), t('2 points'), () => open('line-two-points')),
    ROW(t('Where two planes meet'), t('2 planes'), () => open('line-plane-plane')),
    ROW(t('Square to a plane, at a point'), t('plane, point'), () => open('line-plane-point')),
    ROW(t('Parallel to another, at a point'), t('line, point'), () => parallelLine()),
    ROW(t('Laid onto a plane'), t('line, plane'), () => open('line-project')),
    ROW(t('By numbers'), t('direction, point'), () => open('line-coords')),
  ],
  point: (open, at) => [
    ROW(t('Middle of a ball, ring or circle'), t('element'), () => open('point-center')),
    ROW(t('Midway between two points'), t('2 points'), () => open('point-midpoint')),
    ROW(t('Where a line meets a plane'), t('line, plane'), () => open('point-line-plane')),
    ROW(t('Where three planes meet'), t('3 planes'), () => open('point-three-planes')),
    ROW(t('Where two lines meet'), t('2 lines'), () => open('point-line-line')),
    ROW(t('Laid onto a plane'), t('point, plane'), () => open('point-project')),
    ROW(t('The scan’s furthest point'), t('direction'), () => furthestMenu(at, false)),
    ROW(t('Middle of the scan'), t('the scan'), () => open('point-centroid')),
    ROW(t('By numbers'), t('X, Y, Z'), () => open('point-coords')),
  ],
}
/** The menu of one of the three buttons on the Reference tab. */
export function referMenu(what, open) {
  const at = document.querySelector(`#st-tools [data-command="refer-${what}"]`) ?? $('#st-tools')
  const names = { plane: t('A plane'), line: t('A line'), point: t('A point') }
  popMenu(at, MENUS[what](open, at), { label: names[what] })
}

// ---- of several picked

const ROUND = ['cylinder', 'cone', 'torus', 'circle']
/** What is made of just these elements: [{ label, icon, run }]. */
export function madeOfThese(ids) {
  const list = ids.map(byId).filter(Boolean)
  const n = (...kinds) => list.filter((e) => kinds.includes(e.kind)).length
  const only = (planes, lines, points) => n('plane') === planes && n('line') === lines && n('point', 'sphere') === points && list.length === planes + lines + points
  const by = (order) => [...list].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  const make = (label, method, order = []) => ({
    label,
    icon: { plane: 'refPlane', line: 'refLine', point: 'refPoint' }[method.split('-')[0]],
    run: () => madeOf({ kind: method.split('-')[0], method, refs: by(order).map((e) => e.id) }).then(show, fail),
  })
  if (only(2, 0, 0)) return [make(t('Mid-plane'), 'plane-midplane'), make(t('Line where they meet'), 'line-plane-plane')]
  if (only(3, 0, 0)) return [make(t('Point where they meet'), 'point-three-planes'), { label: t('Mean plane'), icon: 'refPlane', run: () => meanPlane(list).catch(fail) }]
  if (list.length > 3 && n('plane') === list.length) return [{ label: t('Mean plane'), icon: 'refPlane', run: () => meanPlane(list).catch(fail) }]
  if (only(0, 0, 2)) return [make(t('Line'), 'line-two-points'), make(t('Point midway'), 'point-midpoint')]
  if (only(0, 0, 3)) return [make(t('Plane'), 'plane-three-points')]
  if (only(0, 2, 0)) return [make(t('Plane'), 'plane-two-lines'), make(t('Point where they meet'), 'point-line-line')]
  if (only(1, 1, 0)) return [make(t('Point where they meet'), 'point-line-plane', ['line', 'plane']), make(t('Plane square to it'), 'plane-line-plane', ['line', 'plane'])]
  if (only(1, 0, 1)) return [make(t('Parallel plane'), 'plane-offset-point', ['plane', 'point']), make(t('Line square to it'), 'line-plane-point', ['plane', 'point'])]
  if (only(0, 1, 1)) return [make(t('Plane square to it'), 'plane-line-point', ['line', 'point']), { label: t('Parallel line'), icon: 'refLine', run: () => parallelLine(list).catch(fail) }]
  if (list.length === 2 && n(...ROUND) === 2) return [{ label: t('Both axes'), icon: 'refLine', run: async () => {
    try {
      for (const e of list) await axisOf(e)
    } catch (err) {
      fail(err)
    }
  } }]
  return []
}
