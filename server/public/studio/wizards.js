// SPDX-License-Identifier: AGPL-3.0-only
// The wizards (PARITY.md X16): a chain of the engine's tools from regions of the
// scan to a sketch and a feature. A box here takes the regions, works out the
// plane, the profile and the ends (wizardmaths.js), and builds them at once:
// what is seen in the view, and the fit in the foot line, are the engine's own
// and stand for the scan to be held against; another number builds it again,
// OK keeps it, Cancel takes it back. What it leaves is an axis, a sketch and a
// feature like any others in the History, and one press of Undo.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { len, lenAsIs, tnu, tu, unitWord } from '../lengths.js'
import { focusBy } from '../windows.js'
import { boxOf, cornersAt, oddBox } from './boxmaths.js'
import { CLOSE_GAPS } from './cutmaths.js'
import { showHandle } from './handle.js'
import { elementOf, lineAt } from './regionpick.js'
import { lying, nameOf, now as regions, pickRegions, placesOf, regionOf } from './regions.js'
import { call, joinSteps, session, stop } from './session.js'
import { make } from './shell-ui.js'
import { dot } from './surfit.js'
import { plainly } from './tool-run.js'
import { endPick, pick, viewer } from './view.js'
import { allRims, axisFor, bridged, chainsUnder, cleanest, closedOnAxis, endsOf, looksOut, pullOf, OPENS_MM, opensAt, standing, stationsOf, taperOf, turnedUnder, wallsBeside } from './wizardmaths.js'

const FAR = 1e5
const AXES = ['x', 'y', 'z']
const r3 = (v) => Math.round(v * 1000) / 1000 + 0
const quietly = (tool, args) => call(tool, args, { quiet: true })
async function read(tool, args) {
  const r = await quietly(tool, args)
  if (!r.ok) throw new Error(plainly(r.error))
  return r
}
/** A feature added; one that does not build is refused, as the tools' own boxes do. */
async function add(feature) {
  const r = await read('reverse_feature_add', { feature })
  const f = r.json?.feature ?? r.json
  if (r.json?.result?.status === 'failed' || f?.status === 'failed') throw new Error(plainly(r.json.result?.message ?? f.message ?? t('The engine could not build it.')))
  return f.id
}
const span = (b) => Math.hypot(...b.max.map((v, i) => v - b.min[i]))
const hasBody = () => session.state.bodies.length > 0
/** Joined to what is there, or the first body. */
const adding = () => (hasBody() ? 'join' : 'new')

/** A level's cut with its lines and arcs. */
const cutsAt = async (plane, offsets, tolerance, within = null) => (await read('reverse_section_stack', { plane, offsets, pieces: true, tolerance, closeGaps: CLOSE_GAPS, ...(within ? { within } : {}) })).json?.levels ?? []
const frameOf = async (plane) => {
  const { json } = await read('reverse_plane_describe', { plane })
  return json.frame ?? json
}

// ---- Extrude

async function extrudePlan(list, held) {
  const chosen = list.map(lying)
  let places = await placesOf(list.map((r) => r.id))
  let floor = null
  let basin = false
  const pull = pullOf(chosen, places.N)
  if (pull.why) throw new Error(t('These faces are not pulled one way: leave out those that lean another way, or pick a flat top.'))
  const { dir } = pull
  if (pull.kind === 'top') {
    const walls = wallsBeside(pull.top, dir, (id) => regionOf(id) && lying(regionOf(id)))
    if (!walls.length) throw new Error(t('No wall was found beside this face: pick the walls instead.'))
    places = await placesOf(walls.map((r) => r.id), 4000)
    // A hole's walls say nothing of how deep the part goes under it.
    const sides = walls.filter((r) => r.kind !== 'round' || r.out)
    const own = []
    for (const r of sides.length ? sides : walls) own.push({ ...endsOf((await placesOf([r.id], 200)).P, dir, []), area: r.area })
    ;({ floor, basin } = standing(own, dot(pull.top.at, dir)))
  }
  const T = held.tolerance
  const caps = regions.list.regions.filter((r) => r.kind === 'flat').map(lying)
  const ends = endsOf(places.P, dir, caps, { top: pull.kind === 'top' && !basin ? pull.top : null, floor: basin ? dot(pull.top.at, dir) : floor, reach: Math.max(4 * T, 0.03 * span(session.state.scan.bounds)) })
  const from = held.from ?? r3(ends.lo)
  const to = held.to ?? r3(ends.hi)
  if (Math.abs(to - from) < 0.05) throw new Error(t('The two ends lie on each other: say where it ends.'))
  // On a coordinate plane by its coordinate, else by a place and a way: the heights are along dir from the part's zero in both.
  const s = pull.axis === null ? 1 : Math.sign(dir[pull.axis])
  const plane = pull.axis === null ? { kind: 'oriented', point: [0, 0, 0], normal: dir } : { kind: 'world', axis: AXES[pull.axis] }
  const f = await frameOf(plane)
  const draft = held.draftDeg ?? null
  const levels = [0.5, 0.3, 0.7, 0.15, 0.85].map((k) => r3(from + k * (to - from)))
  const got = await cutsAt(plane, levels.map((h) => s * h), T)
  const cuts = got.map((l) => ({ at: s * l.offset, under: chainsUnder(l.chains ?? [], places.P, places.N, f, { at: l.offset, band: Math.max(0.08 * Math.abs(to - from), 3 * T), tol: Math.max(4 * T, 0.3) }) })).sort((a, b) => a.at - b.at)
  const best = cleanest(cuts)
  if (!best) throw new Error(t('The scan has no outline where these walls stand: pick more of them.'))
  const outer = best.under.filter((x) => x.out)
  const cut = held.op ? held.op === 'cut' : !outer.length
  const [low, high] = cut ? opensAt(ends, dir, session.state.scan.bounds, allRims(chosen)) : [0, 0]
  if (draft === null && pull.draftDeg > 0.25 && outer.length && outer.length < best.under.length) throw new Error(t('These walls lean, some looking out and some in: take the outer ones first, then the inner ones to cut them out.'))
  const taper = draft ?? taperOf(pull.draftDeg, places.N, dir, !cut)
  const { at } = best
  // What the walls stand on: solid inside it, or for a pocket the hollow.
  const seats = (cut ? best.under.filter((x) => !x.out) : outer.length ? outer : best.under).map((x) => (cut ? x.hollow : x.solid))
  return { pull, plane, s, from, to, begin: held.from === undefined ? r3(from - low) : from, end: held.to === undefined ? r3(to + high) : to, through: low + high > 0, at, taper, cut, seats, under: best.under, open: best.under.some((x) => !x.chain.closed), whole: pull.kind === 'top' && !basin && best.under.length === (got.find((l) => Math.abs(s * l.offset - best.at) < 1e-6)?.chains ?? []).filter((c) => c.pieces?.length).length, ends }
}

const EXTRUDE = {
  hint: () => t('Click the walls to pull, or one flat top; Enter when done'),
  what: () => t('Walls or a flat top'),
  fields: [
    { key: 'from', label: () => t('From'), unit: 'mm' },
    { key: 'to', label: () => t('To'), unit: 'mm' },
    { key: 'draftDeg', label: () => t('Lean'), unit: '°', title: () => t('How far the walls lean: positive where it grows narrower on its way') },
  ],
  op: true,
  async build(list, held) {
    const p = await extrudePlan(list, held)
    const { under, plane, s } = p
    const fit = { closeGaps: CLOSE_GAPS, tolerance: held.tolerance, level: r3(s * (p.at - p.begin)), ...(p.taper ? { draftDeg: p.taper } : {}) }
    const first = p.whole ? 'all' : { at: under[0].seat }
    const at = plane.kind === 'world' ? { ...plane, offset: r3(s * p.begin) } : { ...plane, point: plane.normal.map((v) => v * p.begin) }
    const sketch = await add({ kind: 'sketch', plane: at, sketch: { fit: { chains: first, ...fit } } })
    if (!p.whole) for (const c of under.slice(1)) await read('reverse_sketch_edit', { sketch, add: { fit: { chains: { at: c.seat }, ...fit } } })
    const shut = p.open ? await closeUp(sketch, under) : null
    await add({ kind: 'extrude', sketchId: sketch, regions: p.seats.map((q) => ({ at: q.map(r3) })), extent: { kind: 'distance', from: 0, to: r3(s * (p.end - p.begin)) }, ...(p.taper ? { draftDeg: p.taper } : {}), op: p.cut ? 'cut' : adding() })
    const way = p.pull.axis === null ? t('a way of its own') : AXES[p.pull.axis].toUpperCase()
    return {
      values: { from: p.begin, to: p.end, draftDeg: p.taper, op: p.cut ? 'cut' : 'add' },
      said: [
        t('Pulled along {way}.', { way }),
        p.pull.axis !== null && p.pull.off > 0.02 ? t('The faces say {deg}° beside it: taken as square.', { deg: num(p.pull.off, 2) }) : '',
        tu('{n} mm high, the outline read {at} mm up.', { n: len(Math.abs(p.to - p.from), 2), at: len(Math.abs(p.at - p.from), 1) }),
        shut ? tu('{n} mm of the outline was not scanned: closed straight across.', { n: len(shut.gap, 1) }) : '',
        p.through ? tu('Cut {n} mm on where it opens.', { n: len(OPENS_MM, 0) }) : '',
        p.ends.loOn || p.through || held.from !== undefined ? '' : t('No face was scanned at its lower end: it ends where the walls do.'),
        p.ends.hiOn || p.through || held.to !== undefined ? '' : t('No face was scanned at its upper end: it ends where the walls do.'),
      ],
    }
  },
}

/** An outline open where the scan was not seen, closed straight across: the lines added. Refused where more is missing than was seen. */
async function closeUp(sketch, under) {
  const shut = bridged(looseEnds(await entitiesOf(sketch)))
  const seen = under.reduce((s, x) => s + x.pts.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - x.pts[i - 1][0], p[1] - x.pts[i - 1][1]) : 0), 0), 0)
  if (shut.gap > seen) throw new Error(t('Most of the outline was not scanned: draw it with “Sketch from the scan’s cut”, or pick more of the walls.'))
  if (shut.lines.length) await read('reverse_sketch_edit', { sketch, add: { entities: shut.lines.map(({ a, b }) => ({ kind: 'line', a, b })) } })
  return shut.lines.length ? shut : null
}

// ---- Revolve

/** An axis as the engine's tools take one, a line made for it where it is no coordinate axis through the origin. */
async function axisRef({ at, dir, axis }, length, name) {
  if (axis !== null) return { kind: 'world', axis: AXES[axis] }
  const e = await lineAt({ at, dir, length, name })
  return { kind: 'element', id: e.id }
}
/** The open runs' two ends on a sketch's sheet, from its pieces: a run's pieces share their ends. */
function looseEnds(entities, tol = 0.06) {
  const ends = entities.filter((e) => !e.construction && (e.kind === 'line' || e.kind === 'arc' || e.kind === 'spline')).map(endsOfPiece).filter(Boolean)
  const runs = []
  for (const [a, b] of ends) {
    let run = [a, b]
    for (let i = runs.length - 1; i >= 0; i--) {
      const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol
      const [p, q] = runs[i]
      const joined = near(run[0], p) ? [run[1], q] : near(run[0], q) ? [run[1], p] : near(run[1], p) ? [run[0], q] : near(run[1], q) ? [run[0], p] : null
      if (joined) (run = joined), runs.splice(i, 1)
    }
    runs.push(run)
  }
  return runs.filter(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) > tol)
}
/** A piece's two ends as [u, v, du, dv]: where each lies and the way it would run on. */
function endsOfPiece(e) {
  const c = e.c ?? e.center
  const r = e.r ?? e.radius
  if (e.kind === 'arc' && c) {
    const s = Math.sign(e.sweep)
    const at = (a, k) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), -k * s * Math.sin(a), k * s * Math.cos(a)]
    return [at(e.start, -1), at(e.start + e.sweep, 1)]
  }
  const pts = e.a && e.b ? [e.a, e.b] : (e.points ?? e.through)
  if (!(pts?.length > 1)) return null
  const on = (p, q) => {
    const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1
    return [p[0], p[1], (p[0] - q[0]) / l, (p[1] - q[1]) / l]
  }
  return [on(pts[0], pts[1]), on(pts.at(-1), pts.at(-2))]
}
const entitiesOf = async (id) => {
  const j = (await read('reverse_feature_list', { feature: id, detail: 'full' })).json
  const f = j?.id === id ? j : j?.features?.find((x) => x.id === id)
  return f?.sketch?.entities ?? []
}

const REVOLVE = {
  hint: () => t('Click the turned faces; Enter when done'),
  what: () => t('Turned faces'),
  fields: [
    { key: 'cutDeg', label: () => t('Cut at'), unit: '°', title: () => t('The angle about the axis the half outline is read at: clear of holes') },
    { key: 'angleDeg', label: () => t('Turn'), unit: '°', usual: 360 },
  ],
  op: true,
  async build(list, held) {
    const places = await placesOf(list.map((r) => r.id), 4000)
    const chosen = list.filter((r) => r.kind !== 'flat')
    if (!chosen.length) throw new Error(t('Flat faces turn about nothing: pick a round, coned or turned one.'))
    const turned = chosen.length === list.length ? places : await placesOf(chosen.map((r) => r.id), 4000)
    const ax = axisFor(chosen.map(lying), turned.P, turned.N)
    if (ax.why) throw new Error(t('These faces are not turned about one axis: leave out those that are not.'))
    const T = held.tolerance
    const out = looksOut(turned.P, turned.N, ax)
    const cut = held.op ? held.op === 'cut' : !out
    const b = session.state.scan.bounds
    const axis = await axisRef(ax, span(b), t('Axis of the revolve'))
    // How far along the axis: where the chosen faces go, and to the flat faces that end them.
    const caps = regions.list.regions.filter((r) => r.kind === 'flat').map(lying)
    const dir = ax.dir
    const ends = endsOf(places.P, dir, caps, { reach: Math.max(4 * T, 0.03 * span(b)) })
    const plane = (angleDeg) => ({ kind: 'radial', axis, angleDeg })
    const f0 = await frameOf(plane(0))
    const up = Math.sign(dot(f0.basisV, dir)) || 1
    const [low, high] = cut ? opensAt(ends, dir, b, allRims(chosen)) : [0, 0]
    const heights = [ends.lo, ends.hi].map((h) => up * h - dot(f0.origin, f0.basisV)).sort((x, y) => x - y)
    const pad = Math.max(2 * T, 0.1)
    const seats = Array.from({ length: places.P.length / 3 }, (_, i) => [radiusAt(places.P, i, ax), up * dot([0, 1, 2].map((k) => places.P[3 * i + k]), dir) - dot(f0.origin, f0.basisV)])
    const reach = Math.max(...seats.map((q) => q[0])) + (cut ? pad : FAR)
    // Short of the axis by a little: what lies nearer is closed onto it.
    const within = { min: [r3(pad), r3(heights[0] - pad)], max: [r3(reach), r3(heights[1] + pad)] }
    const seen = []
    const some = seats.filter((_, i) => i % Math.ceil(seats.length / 400) === 0)
    for (const a of held.cutDeg === undefined ? [0, 45, 90, 135, 180, 225, 270, 315] : [held.cutDeg]) {
      const [l] = await cutsAt(plane(a), [0], T)
      const under = turnedUnder(l?.chains ?? [], some, within, Math.max(4 * T, 0.3))
      const sum = (k) => under.reduce((s, x) => s + x[k], 0)
      if (under.length) seen.push({ a, under, hits: sum('hits'), pieces: sum('pieces') })
    }
    if (!seen.length) throw new Error(t('The scan has no outline where these faces stand: cut at another angle.'))
    // The one that goes over the faces, and through no hole across them: the fewest runs and pieces.
    const most = Math.max(...seen.map((x) => x.hits))
    const best = seen.filter((x) => x.hits > 0.95 * most).sort((x, y) => x.under.length - y.under.length || x.pieces - y.pieces || y.hits - x.hits)[0]
    const cutDeg = best.a
    const fit = { closeGaps: CLOSE_GAPS, tolerance: T, within }
    const sketch = await add({ kind: 'sketch', plane: plane(cutDeg), sketch: { fit: { chains: { at: best.under[0].seat.map(r3) }, ...fit } } })
    for (const c of best.under.slice(1)) await read('reverse_sketch_edit', { sketch, add: { fit: { chains: { at: c.seat.map(r3) }, ...fit } } })
    const drawn = await entitiesOf(sketch)
    const shut = closedOnAxis(looseEnds(drawn), Math.max(T, 0.05), { cut, grow: up > 0 ? [low, high] : [high, low], corners: drawn.flatMap((e) => endsOfPiece(e) ?? []) })
    if (shut.lines.length) await read('reverse_sketch_edit', { sketch, add: { entities: shut.lines.map(({ a, b: e }) => ({ kind: 'line', a, b: e })) } })
    const angleDeg = held.angleDeg ?? 360
    await add({ kind: 'revolve', sketchId: sketch, axis, angleDeg, op: cut ? 'cut' : adding() })
    return {
      values: { cutDeg, angleDeg, op: cut ? 'cut' : 'add' },
      said: [
        ax.axis === null ? t('Turned about an axis of its own.') : t('Turned about {axis}.', { axis: AXES[ax.axis].toUpperCase() }),
        ax.off > 0.3 ? t('The faces miss one axis by {deg}°.', { deg: num(ax.off, 1) }) : '',
        Math.abs(ax.pitch) > 0.2 ? t('They climb as they turn, as a thread does: a revolve leaves that out.') : '',
        low + high ? tu('Cut {n} mm on where it opens.', { n: len(OPENS_MM, 0) }) : '',
        !cut && shut.gap > 2 * T ? tu('{n} mm of the outline was not scanned: closed straight across.', { n: len(shut.gap, 1) }) : '',
      ],
    }
  },
}
function radiusAt(P, i, { at, dir }) {
  const w = [P[3 * i] - at[0], P[3 * i + 1] - at[1], P[3 * i + 2] - at[2]]
  const k = dot(w, dir)
  return Math.hypot(...w.map((v, j) => v - k * dir[j]))
}
// ---- Pipe

const PIPE = {
  hint: () => t('Click the tube, best on its longest straight'),
  what: () => t('A tube'),
  point: true,
  fields: [
    { key: 'outer', label: () => t('Outside Ø'), unit: 'mm' },
    { key: 'inner', label: () => t('Inside Ø'), unit: 'mm', title: () => t('0 for a solid bar') },
  ],
  op: true,
  async build(list, held, place) {
    const { start, dir } = place
    const j = (await read('reverse_scan_tube_trace', { start, dir, both: true })).json
    const { route } = j
    if (!route?.points || route.points.length < 2) throw new Error(t('No tube was found to follow there: click it elsewhere.'))
    const sizes = (j.runs ?? []).map((r) => r.diameter ?? r.major ?? r.size?.major).filter((v) => v > 0).sort((a, b) => a - b)
    const outer = held.outer ?? r3(sizes[Math.floor(sizes.length / 2)] ?? 0)
    if (!(outer > 0)) throw new Error(t('Its size could not be read: type the outside Ø.'))
    const first = route.points[0]
    const along = route.points[1].map((v, i) => v - first[i])
    const l = Math.hypot(...along)
    const plane = { kind: 'oriented', point: first, normal: along.map((v) => v / l) }
    const f = await frameOf(plane)
    const c = [f.basisU, f.basisV].map((d) => r3(dot(first.map((v, i) => v - f.origin[i]), d)))
    let { inner } = held
    if (inner === undefined) inner = await boreAt(plane, f, c, outer, l, held.tolerance)
    const circle = (d) => ({ kind: 'circle', c, r: d / 2 })
    const profile = await add({ kind: 'sketch', plane, sketch: { entities: [circle(outer), ...(inner > 0 ? [circle(inner)] : [])] } })
    const cut = held.op === 'cut'
    await add({ kind: 'sweep', profile, route, op: cut ? 'cut' : adding() })
    const bends = (j.runs ?? []).filter((r) => r.kind === 'bend' || r.kind === 'arc')
    const radii = [...new Set(bends.map((r) => len(r.radius ?? r.bendRadius, 1)))]
    return {
      values: { outer, inner, op: cut ? 'cut' : 'add' },
      said: [
        bends.length ? tnu(bends.length, '{n} bend, radius {radii} mm.', '{n} bends, radius {radii} mm.', { radii: radii.join(', ') }) : t('A straight tube.'),
        j.residual?.rms >= 0.005 ? tu('Its middle strays {n} mm from that line.', { n: len(j.residual.rms, 2) }) : '',
        ...(j.stops ?? []).map((s) => (typeof s === 'string' ? plainly(s) : plainly(s.why ?? ''))).slice(0, 2),
      ],
    }
  },
}
/** The inside of a tube where it was scanned too: a closed ring within the outer one, as a diameter; 0 where there is none. */
async function boreAt(plane, f, c, outer, l, T) {
  const [level] = await cutsAt(plane, [r3(Math.min(l / 2, outer))], T)
  const inside = (level?.chains ?? []).filter((x) => x.circle && Math.hypot(x.circle.center[0] - c[0], x.circle.center[1] - c[1]) < 0.1 * outer && 2 * x.circle.radius < 0.97 * outer)
  return inside.length ? r3(2 * Math.max(...inside.map((x) => x.circle.radius))) : 0
}

// ---- Loft

const LOFT = {
  hint: () => t('Click the faces it goes over; Enter when done'),
  what: () => t('Faces it goes over'),
  fields: [
    { key: 'from', label: () => t('From'), unit: 'mm' },
    { key: 'to', label: () => t('To'), unit: 'mm' },
    { key: 'count', label: () => t('Stations'), unit: '', usual: 5 },
  ],
  along: true,
  op: true,
  async build(list, held) {
    const places = await placesOf(list.map((r) => r.id), 4000)
    let line
    if (held.along && held.along !== 'auto') line = held.along
    else {
      const turned = axisFor(list.map(lying).filter((r) => r.kind !== 'flat'), places.P, places.N)
      const pull = turned.why ? pullOf(list.map(lying), places.N) : null
      const dir = turned.dir ?? pull.dir
      const k = dir ? [0, 1, 2].reduce((m, i) => (Math.abs(dir[i]) > Math.abs(dir[m]) ? i : m), 0) : [0, 1, 2].reduce((m, i) => (session.state.scan.bounds.max[i] - session.state.scan.bounds.min[i] > session.state.scan.bounds.max[m] - session.state.scan.bounds.min[m] ? i : m), 0)
      line = AXES[k]
    }
    const k = AXES.indexOf(line)
    const dir = [0, 0, 0].map((_, i) => (i === k ? 1 : 0))
    const caps = regions.list.regions.filter((r) => r.kind === 'flat').map(lying)
    const { lo, hi } = endsOf(places.P, dir, caps, { reach: Math.max(4 * held.tolerance, 0.03 * span(session.state.scan.bounds)) })
    const from = held.from ?? r3(lo)
    const to = held.to ?? r3(hi)
    const count = Math.round(held.count ?? 5)
    if (!(count >= 2 && count <= 40)) throw new Error(t('Between 2 and 40 stations.'))
    const heights = stationsOf(from, to, count, 0)
    // At an end the scan has no outline to read: read a little inside it, and drawn at the end.
    const inset = Math.min(0.5, 0.02 * Math.abs(to - from)) * Math.sign(to - from)
    const plane = (offset) => ({ kind: 'world', axis: line, offset })
    const T = held.tolerance
    const cut = held.op === 'cut'
    const mid = Math.floor(count / 2)
    const level = (i) => (i === 0 ? r3(inset) : i === count - 1 ? r3(-inset) : 0)
    const station = (i, fit) => add({ kind: 'sketch', plane: plane(heights[i]), sketch: { fit: { closeGaps: CLOSE_GAPS, level: level(i), ...fit } } })
    // Every station falls into the pieces of one: the middle's finely cut, else the first's, where the others fold.
    const ways = [{ lead: mid, tolerance: T, detail: 0.9 }, { lead: 0, tolerance: T / 2 }, { lead: 0, tolerance: T }]
    const mark = (await quietly('history_checkpoint')).json?.checkpoint
    for (const [n, { lead, ...way }] of ways.entries()) {
      try {
        const first = await station(lead, { chains: 'largest', ...way })
        const { json } = await read('reverse_feature_list', { feature: first })
        const like = (json.features?.find((f) => f.id === first) ?? json).name
        const sections = []
        for (let i = 0; i < count; i++) sections.push({ sketch: i === lead ? first : await station(i, { like, tolerance: way.tolerance }) })
        await add({ kind: 'loft', sections, ruled: held.sides === 'straight', op: cut ? 'cut' : adding() })
        break
      } catch (err) {
        if (n === ways.length - 1 || !mark) throw err
        await quietly('history_restore', { checkpoint: mark })
      }
    }
    return { values: { from, to, count, along: line, op: cut ? 'cut' : 'add' }, said: [t('{n} cuts across {axis}, each fitted into the same pieces.', { n: count, axis: line.toUpperCase() })] }
  },
}

// ---- Primitive

const PRIMITIVE = {
  hint: () => t('Click a round, coned, ball or ring face, or a flat one of a box'),
  what: () => t('A round, coned, ball or ring face, or a box’s flat one'),
  kinds: ['round', 'cone', 'ball', 'ring', 'flat'],
  fields: [],
  op: true,
  async build(list, held) {
    if (list.length === 1 && list[0].kind === 'flat') return box(lying(list[0]), held)
    if (list.some((r) => !['round', 'cone', 'ball', 'ring'].includes(r.kind))) throw new Error(t('A solid of its own is made from a round, coned, ball or ring face, or one flat face of a box.'))
    const r = lying(list[0])
    const places = await placesOf([r.id])
    const out = r.out ?? (r.axis ? looksOut(places.P, places.N, { at: r.at, dir: r.axis }) : true)
    const e = list.length > 1 ? await elementOf(list[0]) : await elementOf(r)
    const cut = held.op ? held.op === 'cut' : !out
    await add({ kind: 'extract', element: e.id, op: cut ? 'cut' : adding() })
    return { values: { op: cut ? 'cut' : 'add' }, said: [e.fit?.radius ? tu('Ø {n} mm, as long as it was scanned.', { n: lenAsIs(r3(2 * e.fit.radius)) }) : t('As large as it was scanned.')] }
  },
}

/** A box from its flat face and the walls beside it, or a pocket from its floor: a sketch of its outline, pulled. */
async function box(face, held) {
  const caps = regions.list.regions.filter((r) => r.kind === 'flat').map(lying)
  const b = await boxOf(face, { regionOf: (id) => regionOf(id) && lying(regionOf(id)), placesOf, caps, bounds: session.state.scan.bounds, reach: Math.max(4 * held.tolerance, 0.03 * span(session.state.scan.bounds)) })
  if (b.why) throw new Error(t('No flat wall was found beside this face: a box needs one at least.'))
  const cut = held.op ? held.op === 'cut' : b.cut
  const [lo, hi] = [b.min[2], b.max[2]].map(r3)
  const size = [0, 1].map((k) => r3(b.max[k] - b.min[k]))
  if (!(Math.min(...size, hi - lo) > 0.05)) throw new Error(t('These faces enclose no box: use Extrude instead.'))
  const plane = b.axis === null ? { kind: 'oriented', point: b.dir.map((v) => v * lo), normal: b.dir } : { kind: 'world', axis: AXES[b.axis], offset: r3(b.dir[b.axis] * lo) }
  const f = await frameOf(plane)
  const c = cornersAt(b, lo).map((p) => [f.basisU, f.basisV].map((d) => dot(p.map((v, i) => v - f.origin[i]), d)))
  // Along the sheet's own ways a rectangle, which keeps its sizes as dimensions; askew on it four lines.
  const level = Math.abs(dot(b.u, f.basisU)) > 1 - 1e-9 || Math.abs(dot(b.u, f.basisV)) > 1 - 1e-9
  const ends = [0, 1].map((k) => c.map((p) => p[k]))
  const shape = level ? { shapes: [{ kind: 'rectangle', from: ends.map((l) => r3(Math.min(...l))), to: ends.map((l) => r3(Math.max(...l))) }] } : { entities: c.map((a, i) => ({ kind: 'line', a, b: c[(i + 1) % 4] })) }
  const sketch = await add({ kind: 'sketch', plane, sketch: shape })
  const way = Math.sign(dot(f.normal ?? b.dir, b.dir)) || 1
  const deep = hi - lo + (cut && b.through ? OPENS_MM : 0)
  await add({ kind: 'extrude', sketchId: sketch, extent: { kind: 'distance', from: 0, to: r3(way * deep) }, op: cut ? 'cut' : adding() })
  return {
    values: { op: cut ? 'cut' : 'add' },
    said: [
      tu('A box of {a} × {b} × {c} mm.', { a: len(size[0], 2), b: len(size[1], 2), c: len(hi - lo, 2) }),
      b.unseen ? tn(b.unseen, 'On {n} side no wall was scanned: it ends where the face does.', 'On {n} sides no wall was scanned: they end where the face does.') : '',
      b.endOn ? '' : t('No face was scanned at its far end: it ends where the walls do.'),
      b.leans ? t('The walls lean {deg}°, which a box leaves out: Extrude keeps it.', { deg: num(b.leans, 1) }) : '',
      oddBox(b) ? t('The face fills {share} % of the box’s side: Extrude follows its outline.', { share: num(100 * b.fills, 0) }) : '',
      cut && b.through ? tu('Cut {n} mm on where it opens.', { n: len(OPENS_MM, 0) }) : '',
    ],
  }
}

export const WIZARDS = { extrude: EXTRUDE, revolve: REVOLVE, pipe: PIPE, loft: LOFT, primitive: PRIMITIVE }

// ---- the box

/** The form of a wizard (toolbox.js OWN). host.preset: { regions: [their numbers] }. */
export const wizardForm = (which) => (el, host) => {
  const spec = WIZARDS[which]
  /** list: the regions chosen; place: for a pipe, where it was clicked; held: numbers typed; mark: the engine's before the box; laid: what stands is the box's; */
  const now = { list: [], place: null, held: {}, mark: null, steps: 0, laid: null, busy: false, gone: false, again: false }
  const chosen = make('span', { class: 'wz-names', text: spec.what() })
  const again = make('button', { class: 'small', id: 'wz-pick', text: t('Pick'), click: () => choose() })
  const halt = make('button', { class: 'small', text: t('Stop'), hidden: true, click: () => stop() })
  const said = make('p', { class: 'cut-said', role: 'status' })
  const inputs = {}
  const row = (label, id, ...rest) => make('div', { class: 'cut-line' }, make('label', { for: id, text: label }), ...rest)
  const T = make('input', { type: 'number', id: 'wz-T', 'data-mm': '', step: '0.01', min: '0', value: String(session.T ?? 0.1), title: t('How near the lines and arcs keep to the scan') })
  const rows = spec.fields.map((f) => {
    const i = make('input', { type: 'number', id: `wz-${f.key}`, step: f.unit === 'mm' ? '0.1' : '1', title: f.title?.() ?? null, ...(f.unit === 'mm' ? { 'data-mm': '' } : {}) })
    if (f.usual !== undefined) i.value = String(f.usual)
    i.onchange = () => {
      const v = i.value.trim() === '' ? undefined : Number(i.value)
      if (v === undefined) delete now.held[f.key]
      else now.held[f.key] = v
      lay()
    }
    inputs[f.key] = i
    return row(f.label(), i.id, i, make('span', { class: 'dim', text: f.unit === 'mm' ? unitWord() : f.unit }))
  })
  const along = spec.along ? make('select', { id: 'wz-along' }, make('option', { value: 'auto', text: t('As the faces lie') }), ...AXES.map((a) => make('option', { value: a, text: a.toUpperCase() }))) : null
  if (along) along.onchange = () => ((now.held.along = along.value), delete now.held.from, delete now.held.to, lay())
  const sides = spec.along ? make('select', { id: 'wz-sides', title: t('What lies between two cuts') }, make('option', { value: 'smooth', text: t('Smooth') }), make('option', { value: 'straight', text: t('Straight') })) : null
  if (sides) sides.onchange = () => ((now.held.sides = sides.value), lay())
  const op = make('select', { id: 'wz-op' }, make('option', { value: '', text: t('As the scan says') }), make('option', { value: 'add', text: t('Add') }), make('option', { value: 'cut', text: t('Cut') }))
  op.onchange = () => {
    if (op.value) now.held.op = op.value
    else delete now.held.op
    lay()
  }
  T.onchange = () => lay()
  el.append(make('div', { class: 'cut-form wz-form' }, make('div', { class: 'cut-line' }, chosen, again, halt), along ? row(t('Along'), 'wz-along', along) : null, ...rows, sides ? row(t('Sides'), 'wz-sides', sides) : null, row(t('Material'), 'wz-op', op), row(t('Tolerance'), 'wz-T', T, make('span', { class: 'dim', text: unitWord() })), said))

  async function choose() {
    host.say('')
    if (spec.point) {
      const p = await pick('point', { hint: spec.hint() })
      host.picked()
      if (!p || now.gone) return
      now.place = { point: p.point }
      chosen.textContent = t('Where it was clicked')
    } else {
      let got = null
      try {
        got = await pickRegions({ multiple: spec !== PRIMITIVE, kinds: spec.kinds, hint: spec.hint() })
      } catch (err) {
        host.say(err.message, { bad: true })
      }
      host.picked()
      if (!got || now.gone) return
      now.list = [got].flat()
      chosen.textContent = now.list.map(nameOf).join(', ')
    }
    now.held = Object.fromEntries(Object.entries(now.held).filter(([k]) => ['op', 'angleDeg', 'count', 'sides'].includes(k)))
    again.textContent = t('Pick again')
    lay()
  }

  // One try at a time, the last asked for in the end.
  let laying = null
  function lay() {
    if (!now.list.length && !now.place) return
    now.again = true
    return (laying ??= run().finally(() => (laying = null)))
  }
  async function run() {
    while (now.again && !now.gone) {
      now.again = false
      busy(true)
      host.say('')
      try {
        await one()
      } catch (err) {
        if (!now.gone) host.say(err.message, { bad: true })
        await back().catch(() => {})
      }
    }
    busy(false)
  }
  async function one() {
    const tolerance = Number(T.value)
    if (!(tolerance > 0)) throw new Error(t('The tolerance is more than 0.'))
    await back()
    if (now.gone) return
    now.steps = session.state.steps
    now.mark = (await quietly('history_checkpoint')).json?.checkpoint ?? null
    now.laid = { ok: true }
    if (spec.point && !now.place.start) Object.assign(now.place, await tubeAt(now.place.point))
    const got = await spec.build(now.list, { ...now.held, tolerance }, now.place)
    if (now.gone) return
    now.laid = { ok: true, json: null, steps: now.steps }
    // At once, not first with OK: Undo may be pressed before that is done.
    joinSteps(now.steps, session.state.steps)
    for (const [k, v] of Object.entries(got.values)) if (inputs[k] && focusBy(inputs[k]) !== inputs[k]) inputs[k].value = String(r3(v))
    if (along) along.value = got.values.along
    op.options[0].textContent = got.values.op === 'cut' ? t('As the scan says: cut') : t('As the scan says: add')
    said.textContent = got.said.filter(Boolean).join(' ')
    await host.shape()
  }
  /** The part as it stood before the box. */
  async function back() {
    if (!now.laid) return true
    if (session.state.steps > now.steps) {
      const r = await quietly('history_restore', { checkpoint: now.mark })
      if (!r.ok) throw new Error(plainly(r.error))
    }
    now.laid = null
    said.textContent = ''
    return true
  }
  function busy(yes) {
    now.busy = yes
    if (now.gone) return
    halt.hidden = !yes
    again.disabled = yes
    if (yes) said.textContent = t('Working it out…')
    else if (!now.laid) said.textContent = ''
    host.sync()
  }

  const given = (host.preset?.regions ?? []).map(regionOf).filter(Boolean)
  if (given.length) {
    now.list = given
    chosen.textContent = given.map(nameOf).join(', ')
    again.textContent = t('Pick again')
    lay()
  } else if (!spec.point || !host.preset?.regions) choose()
  return {
    ready: () => Boolean(now.laid?.steps !== undefined) && !now.busy,
    enter: () => {},
    // As it is seen: what was built stands.
    make: async () => ({ ok: true, json: null, from: now.steps }),
    async undo() {
      now.again = false
      await laying
      const had = Boolean(now.laid)
      await back()
      if (had) await host.shape()
      return true
    },
    focus: () => again.focus(),
    handle: () => showHandle(null),
    dispose() {
      now.gone = true
      now.again = false
      endPick(null)
      viewer()?.setDrawn([])
    },
  }
}

/** A place clicked on a tube as the trace wants it: its middle there and the way it runs, off the region under it or off a cylinder fitted there. */
async function tubeAt(point) {
  const e = await fitHere(point)
  const { axis } = e.fit
  const c = e.fit.center ?? e.fit.point
  const k = dot(point.map((v, i) => v - c[i]), axis)
  return { start: c.map((v, i) => v + k * axis[i]), dir: axis }
}
async function fitHere(point) {
  const was = new Set(session.state.elements.map((e) => e.id))
  await read('element_fit', { kind: 'cylinder', at: { point } })
  const e = session.state.elements.find((x) => !was.has(x.id))
  if (!e) throw new Error(t('No round face was found there: click the tube elsewhere.'))
  return e
}
