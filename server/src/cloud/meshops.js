// SPDX-License-Identifier: AGPL-3.0-only
// What a cleanup does to its mesh (CLEANUP.md K16, K18–K21): each step a
// Banana Scan mesh tool, run on the engine in the order of the list, every
// time the mesh is made again from the cloud. Each checks its numbers here,
// is applied by a call, and says what it did. Every size is given to the
// engine explicitly: a size left to its panel would carry over from one scan
// to the next.

import { isGone } from '../afresh.js'
import { HOLE_KINDS, holesToFill } from './holeclass.js'
import { fitOps } from './meshfit.js'
import { checkSelection } from './select.js'
import { holeOf, matchHoles } from '../../public/clean/holes.js'
import { MOST_PLACES } from '../../public/mesh/stroke.js'
import { SHAPES } from './ontoshape.js'

const NO = Symbol('none')

function num(v, lo, hi, dflt, what) {
  if (v === undefined || v === null || v === '') return dflt
  const x = Number(v)
  if (!(x >= lo && x <= hi)) throw new Error(`${what}: a number from ${lo} to ${hi}.`)
  return x
}
const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(Number(x)))
const point = (p, what) => {
  if (!isPoint(p)) throw new Error(`${what}: a point, x y z.`)
  return p.map(Number)
}
const noteOf = (p) => (typeof p?.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 200) : null)
const PATCHES = ['tangent', 'curved', 'flat']
const patchOf = (p) => {
  if (p === undefined || p === null) return 'tangent'
  if (!PATCHES.includes(p)) throw new Error(`Patch: ${PATCHES.join(', ')}.`)
  return p
}
/** A hole as the page or the engine lists it, checked, to be known again by its place (public/clean/holes.js). */
function placeOf(h) {
  const { perimeter, across } = h ?? {}
  if (!(Number(perimeter) > 0) || !(Number(across) >= 0)) throw new Error('A hole: its place, how wide and how long round.')
  return holeOf({ centre: point(h.centre, 'A hole'), across, perimeter, kind: HOLE_KINDS.includes(h.kind) ? h.kind : null, normal: isPoint(h.normal) ? h.normal.map(Number) : null })
}
const PLANES = ['XY', 'YZ', 'XZ']
/** The plane square to X, Y and Z. */
const ACROSS = ['YZ', 'XZ', 'XY']
const REPAIR_KINDS = ['degenerateTriangles', 'duplicateTriangles', 'nonManifoldEdges', 'nonManifoldVertices', 'flippedTriangles', 'smallPieces', 'smallHoles']

/** The numbers a fill would take, less those of the openings asked to be left open, each it would have marked (held). */
function lessLeft(numbers, list, leave) {
  const out = new Set(numbers)
  matchHoles(leave, list).forEach((h, i) => {
    if (h && out.delete(h.number)) leave[i].held = true
  })
  return [...out]
}
/** The holes of these numbers, as they are kept with a step. */
const thoseOf = (list, numbers) => {
  const want = new Set(numbers)
  return list.filter((h) => want.has(h.number)).map(holeOf)
}
/** The answer's own words of what a change did, kept short for the list. */
const reportOf = (r) => r?.json?.report ?? null

/**
 * The rims a delete left, among those the engine lists (its numbers are what it fills by): each the one as long round,
 * nearest it.
 */
export function rimNumbers(rims, list) {
  const free = [...list]
  const out = []
  for (const r of rims) {
    const off = (h) => Math.hypot(...[0, 1, 2].map((a) => (h.centre?.[a] ?? 0) - r.centre[a]))
    const h = free.filter((x) => Math.abs(x.perimeter - r.perimeter) <= Math.max(0.01, 0.005 * r.perimeter)).sort((a, b) => off(a) - off(b))[0]
    if (!h) continue
    free.splice(free.indexOf(h), 1)
    out.push(h.number)
  }
  return out
}

/**
 * name → { words, check(params) → params, apply(ctx, params) → did }. ctx: { call, mesh, take } — call(tool, args) on the
 * engine; mesh: { spacing, triangles, size } of the mesh as the steps before left it; take(selection, { keep, rims }):
 * triangles taken off the mesh's file and the rest opened in the engine (triangles.js takeTriangles); flatten({ point,
 * normal }): the flat face a cut was closed with there, without triangles of no area (capflat.js, W69);
 * onto(selection, shape): triangles laid onto the shape that fits them, the mesh opened again (ontoshape.js);
 * within(spheres): the numbers of the mesh's vertices in any of them, null where they cannot be told (smoothplaces.js);
 * holes(): the holes as they are, each classed (holeclass.js); leave: those asked to be left open (the leave steps'),
 * which no fill by size or kind takes, whichever comes first in the list.
 */
export const MESH_OPS = {
  // STUDIO.md W11: the triangles selected on the mesh go; with fill, the holes that leaves are closed.
  delete: {
    words: 'Delete the selection',
    check: (p) => ({ selection: checkSelection(p?.selection, 0, 'triangles'), fill: p?.fill === true, patch: patchOf(p?.patch), note: noteOf(p) }),
    async apply({ call, take }, p) {
      const did = await take(p.selection, { rims: p.fill })
      if (!p.fill || !did.removed) return { removed: did.removed }
      // Only the holes it made: a rim that was there and is larger for it is an opening of the mesh's own, left open.
      const holes = did.rims.filter((r) => r.whole)
      const list = holes.length ? ((await call('mesh_fill_holes_preview', { size: 1000 }))?.json?.list ?? []) : []
      const numbers = rimNumbers(holes, list)
      let filled = numbers.length
      // The triangles are gone by now: a hole the engine cannot close is left open and said so, not the step refused.
      if (filled)
        await call('mesh_fill_holes', { patch: p.patch, holes: numbers }).catch((err) => {
          if (isGone(err)) throw err
          filled = 0
        })
      return { removed: did.removed, filled, leftOpen: did.rims.length - filled }
    },
  },
  keep: {
    words: 'Keep only the selection',
    check: (p) => ({ selection: checkSelection(p?.selection, 0, 'triangles'), note: noteOf(p) }),
    apply: async ({ take }, p) => ({ removed: (await take(p.selection, { keep: true })).removed }),
  },
  // K92: what is selected laid onto the plane or the cylinder that fits it, how far it moved said.
  onto: {
    words: 'Make a face flat or round',
    check(p) {
      if (!SHAPES.includes(p?.shape)) throw new Error(`Shape: ${SHAPES.join(', ')}.`)
      return { selection: checkSelection(p?.selection, 0, 'triangles'), shape: p.shape, note: noteOf(p) }
    },
    apply: ({ onto }, p) => onto(p.selection, p.shape),
  },
  // K16: holes under a size, by number, or the one at a place; flat, curved or tangent.
  fillHoles: {
    words: 'Fill holes',
    check(p) {
      const holes = p?.holes === undefined ? null : p.holes
      if (holes !== null && (!Array.isArray(holes) || !holes.length || holes.length > 500 || !holes.every((h) => Number.isInteger(h) && h > 0))) throw new Error('Holes: their numbers, 1 or more.')
      const at = p?.at === undefined || p?.at === null ? null : point(p.at, 'At')
      if (holes && at) throw new Error('Fill holes by their numbers or at a place, not both.')
      // CLEANUP.md K16: all of one kind, and whether a fill by size takes bores' ends too (it leaves them open).
      const kind = p?.kind === undefined || p?.kind === null ? null : String(p.kind)
      if (kind && !HOLE_KINDS.includes(kind)) throw new Error(`Kind: ${HOLE_KINDS.join(', ')}.`)
      if (kind && (holes || at)) throw new Error('Fill holes of a kind, by their numbers or at a place: one of them.')
      // CLEANUP.md K71: holes round under a perimeter, as the makers' programs fill small holes.
      const perimeter = num(p?.perimeter, 1, 5000, null, 'Holes round under, mm')
      if (perimeter && (holes || at || kind)) throw new Error('Fill holes round under a perimeter, by their numbers, of a kind or at a place: one of them.')
      // CLEANUP.md K83: those numbers by their places, as the numbers change with the steps before.
      const of = p?.of === undefined || p?.of === null ? null : p.of
      if (of && (!Array.isArray(of) || !of.length || of.length > 500)) throw new Error('Holes: 1 to 500 of them.')
      if (of && (holes || at || kind || perimeter)) throw new Error('Fill holes by their places, or another way: one of them.')
      return { size: num(p?.size, 0.01, 1000, holes || at || kind || perimeter || of ? null : 8, 'Holes up to, mm'), perimeter, patch: patchOf(p?.patch), holes, at, kind, bores: p?.bores === true, ...(of ? { of: of.map(placeOf) } : {}), note: noteOf(p) }
    },
    async apply({ call, holes: classed, leave = [] }, p) {
      if (p.of) {
        const list = (await call('mesh_fill_holes_preview', { size: 1000 }))?.json?.list ?? []
        const found = matchHoles(p.of, list)
        const numbers = found.filter(Boolean).map((h) => h.number)
        const missing = p.of.length - numbers.length
        if (!numbers.length) return { filled: 0, missing }
        const r = await call('mesh_fill_holes', { patch: p.patch, holes: numbers })
        return { filled: reportOf(r)?.filled ?? numbers.length, holes: p.of.filter((_, i) => found[i]), ...(missing ? { missing } : {}) }
      }
      // By perimeter: those round under it, bores' ends left open unless asked; across a circle's where the holes
      // cannot be listed.
      if (p.perimeter && !p.size) {
        const list = classed ? await classed() : null
        if (!list) return MESH_OPS.fillHoles.apply({ call }, { ...p, perimeter: null, size: +(p.perimeter / Math.PI).toFixed(3) })
        const under = list.filter((h) => h.perimeter <= p.perimeter)
        const numbers = lessLeft(under.filter((h) => p.bores || h.kind !== 'bore').map((h) => h.number), list, leave)
        const keptOpen = under.filter((h) => !p.bores && h.kind === 'bore').map((h) => h.number)
        if (!numbers.length) return { filled: 0, keptOpen }
        return { ...(await MESH_OPS.fillHoles.apply({ call }, { ...p, perimeter: null, holes: numbers })), keptOpen, holes: thoseOf(list, numbers) }
      }
      // By size or by kind, where the holes can be told apart: the numbers of those to fill, bores' ends left open.
      let numbers = p.holes
      let keptOpen = []
      let taken = []
      if (!numbers && !p.at && classed) {
        const list = await classed()
        numbers = lessLeft(holesToFill(list, { size: p.size, kind: p.kind, bores: p.bores }), list, leave)
        if (!p.kind && !p.bores) keptOpen = list.filter((h) => h.kind === 'bore' && h.across <= p.size).map((h) => h.number)
        if (!numbers.length) return { filled: 0, keptOpen }
        taken = thoseOf(list, numbers)
      }
      const args = { patch: p.patch, ...(numbers ? { holes: numbers } : p.at ? { at: p.at, size: p.size ?? 1000 } : { size: p.size }) }
      const r = await call('mesh_fill_holes', args).catch((err) => {
        // No hole of that size: nothing to fill, not a failure.
        if (/no hole/i.test(err.message)) return NO
        throw err
      })
      if (r === NO) return { filled: 0, keptOpen }
      const e = reportOf(r)
      return { filled: e?.filled ?? e?.holes ?? null, keptOpen, ...(taken.length ? { holes: taken } : {}) }
    },
  },
  // CLEANUP.md K83: an opening left open on purpose: nothing is done to the mesh, but no fill by size or kind takes it.
  leave: {
    words: 'Leave a hole open',
    check: (p) => ({ ...placeOf(p), note: noteOf(p) }),
    apply: async () => ({}),
  },
  // K16: a strip across a large hole, from one place on its rim to another.
  bridge: {
    words: 'Bridge a hole',
    check: (p) => ({ from: point(p?.from, 'From'), to: point(p?.to, 'To'), note: noteOf(p) }),
    async apply({ call }, p) {
      const e = reportOf(await call('mesh_bridge_hole', { from: p.from, to: p.to }))
      return { across: e?.length ?? e?.across ?? null }
    },
  },
  // K18: the scatter smoothed out, never past a limit; everywhere, or within spheres (a brush's strokes).
  smooth: {
    words: 'Smooth the mesh',
    check(p) {
      const spheres = Array.isArray(p?.spheres) ? p.spheres : null
      if (spheres && (!spheres.length || spheres.length > MOST_PLACES || !spheres.every((s) => isPoint(s?.centre) && Number(s?.radius) > 0))) throw new Error(`Smooth here: 1 to ${MOST_PLACES} places, each a centre and a radius.`)
      return {
        size: num(p?.size, 0.05, 100, null, 'Bumps up to, mm'),
        limit: num(p?.limit, 0.001, 5, 0.05, 'Move at most, mm'),
        keepEdges: p?.keepEdges !== false,
        spheres: spheres ? spheres.map((s) => ({ centre: s.centre.map(Number), radius: Number(s.radius) })) : null,
        note: noteOf(p),
      }
    },
    async apply({ call, mesh, within }, p) {
      const size = p.size ?? Number(Math.max(0.5, 6 * (mesh.spacing || 0.2)).toFixed(3))
      const base = { size, limit: p.limit, keepEdges: p.keepEdges }
      if (!p.spheres) {
        await call('mesh_smooth', base)
        return { size }
      }
      // The stroke as one region (smoothplaces.js); a place at a time where the mesh's vertices cannot be numbered.
      const vertices = p.spheres.length > 1 ? await within?.(p.spheres) : null
      if (vertices && !vertices.length) throw new Error('Nothing of the mesh is where this stroke was painted.')
      if (vertices) await call('mesh_smooth', { ...base, region: { vertices: Array.from(vertices) } })
      else for (const s of p.spheres) await call('mesh_smooth', { ...base, region: { sphere: { center: s.centre, radius: s.radius } } })
      return { size, places: p.spheres.length }
    },
  },
  // K19: fewer triangles, held to a tolerance, a count or a share.
  simplify: {
    words: 'Simplify the mesh',
    check(p) {
      const tolerance = num(p?.tolerance, 0.001, 5, null, 'Tolerance, mm')
      const triangles = num(p?.triangles, 4, 50_000_000, null, 'Triangles')
      return { tolerance, triangles, ratio: tolerance || triangles ? null : num(p?.ratio, 0.01, 0.99, 0.5, 'Share removed'), note: noteOf(p) }
    },
    async apply({ call, mesh }, p) {
      const maxTriangles = p.triangles ?? (p.ratio ? Math.max(4, Math.round(mesh.triangles * (1 - p.ratio))) : undefined)
      // A tolerance the spec allows when none is given: half of ±0.1 mm.
      const r = (await call('mesh_reduce', { tolerance: p.tolerance ?? 0.05, ...(maxTriangles ? { maxTriangles } : {}) }))?.json?.reduced ?? null
      await call('mesh_apply_reduced', {})
      // What it cost (CLEANUP.md K19): how far the reduced mesh strays from the one it was made of, shown with the
      // step — the largest, and within what 99.9 % of it lies.
      const r3 = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null)
      return { maxTriangles: maxTriangles ?? null, tolerance: p.tolerance ?? 0.05, from: r?.fromTriangles ?? null, to: r?.triangles ?? null, deviation: r ? { max: r3(r.max), p999: r3(r.p999), rms: r3(r.rms), within: r.withinTolerance ?? null } : null }
    },
  },
  // Pieces of the mesh smaller across than a size.
  islands: {
    words: 'Remove small pieces',
    check: (p) => ({ size: num(p?.size, 0.01, 10000, 3, 'Pieces under, mm'), note: noteOf(p) }),
    async apply({ call }, p) {
      const e = reportOf(await call('mesh_remove_islands', { size: p.size }))
      return { removed: e?.removed ?? e?.islands ?? null }
    },
  },
  // K20: Mesh Doctor's repair, every kind or those named.
  repair: {
    words: 'Repair the mesh',
    check(p) {
      const kinds = p?.kinds === undefined || p?.kinds === null ? null : p.kinds
      if (kinds !== null && (!Array.isArray(kinds) || !kinds.length || !kinds.every((k) => REPAIR_KINDS.includes(k)))) throw new Error(`Kinds: ${REPAIR_KINDS.join(', ')}.`)
      return {
        kinds,
        holePerimeter: num(p?.holePerimeter, 0.01, 10000, 10, 'Small holes round, mm'),
        pieceSize: num(p?.pieceSize, 0.01, 10000, 3, 'Small pieces across, mm'),
        patch: patchOf(p?.patch),
        note: noteOf(p),
      }
    },
    async apply({ call, holes: classed, leave = [] }, p) {
      // An opening left open on purpose that it would fill as a small hole: the others are filled apart from it.
      const wanted = p.kinds ?? REPAIR_KINDS
      const list = classed && wanted.includes('smallHoles') ? await classed() : []
      const small = list.filter((h) => h.perimeter <= p.holePerimeter).map((h) => h.number)
      const numbers = lessLeft(small, list, leave)
      const spare = numbers.length < small.length
      if (spare && numbers.length) await call('mesh_fill_holes', { patch: p.patch, holes: numbers })
      const kinds = spare ? wanted.filter((k) => k !== 'smallHoles') : p.kinds
      const holes = numbers.length ? { holes: thoseOf(list, numbers) } : {}
      if (kinds && !kinds.length) return holes
      const r = await call('mesh_repair', { holePerimeter: p.holePerimeter, pieceSize: p.pieceSize, patch: p.patch, ...(kinds ? { kinds } : {}) }).catch((err) => {
        // Nothing of the kinds named to mend: nothing done, not a failure.
        if (/nothing/i.test(err.message)) return NO
        throw err
      })
      if (r === NO) return { fixed: 0, ...holes }
      const e = reportOf(r) ?? {}
      const sum = (o) => (o && typeof o === 'object' ? Object.values(o).reduce((a, v) => a + (Number(v) || 0), 0) : null)
      return { before: sum(e.before), after: sum(e.after), unfilled: e.unfilled ?? null, ...holes }
    },
  },
  // K21: cut at a plane, the cut closed or left open: one of the three, or any through a point, the side its normal
  // points to kept (STUDIO.md W11: the cutting plane as it stands).
  cut: {
    words: 'Cut the mesh',
    check(p) {
      if (p?.normal !== undefined && p?.normal !== null) {
        const n = point(p.normal, 'Normal')
        const l = Math.hypot(...n)
        if (!(l > 0)) throw new Error('A plane’s normal cannot be zero.')
        return { point: point(p.point, 'Point'), normal: n.map((v) => v / l), cap: p.cap !== false, note: noteOf(p) }
      }
      const plane = p?.plane ?? 'XY'
      if (!PLANES.includes(plane)) throw new Error(`Plane: ${PLANES.join(', ')}.`)
      return { plane, offset: num(p?.offset, -1e6, 1e6, 0, 'Where'), keep: p?.keep === 'minus' ? 'minus' : 'plus', cap: p?.cap !== false, note: noteOf(p) }
    },
    async apply({ call, flatten }, p) {
      if (p.normal) {
        const axis = p.normal.findIndex((v) => Math.abs(v) > 1 - 1e-9)
        if (axis >= 0) await call('mesh_cut', { plane: ACROSS[axis], offset: p.point[axis], keep: p.normal[axis] > 0 ? 'plus' : 'minus', cap: p.cap })
        else {
          // Any other plane is an element for the engine to cut at, by its number.
          const [[nx, ny, nz], [px, py, pz]] = [p.normal, p.point]
          const e = (await call('element_construct', { kind: 'plane', method: 'plane-coords', params: { nx, ny, nz, px, py, pz }, name: 'Cut' }))?.json?.element
          if (e?.id === undefined) throw new Error('The engine made no plane to cut at.')
          await call('mesh_cut', { plane: e.id, offset: 0, keep: 'plus', cap: p.cap })
        }
        if (p.cap) await flatten?.(p)
        return {}
      }
      await call('mesh_cut', { plane: p.plane, offset: p.offset, keep: p.keep, cap: p.cap })
      const normal = ACROSS.map((x) => (x === p.plane ? 1 : 0))
      if (p.cap) await flatten?.({ point: normal.map((v) => v * p.offset), normal })
      return {}
    },
  },
  // K21: mirrored across a plane, whole or one side made symmetric.
  mirror: {
    words: 'Mirror the mesh',
    check(p) {
      const plane = p?.plane ?? 'YZ'
      if (!PLANES.includes(plane)) throw new Error(`Plane: ${PLANES.join(', ')}.`)
      return { plane, offset: num(p?.offset, -1e6, 1e6, null, 'Where'), mode: p?.mode === 'symmetric' ? 'symmetric' : 'whole', keep: p?.keep === 'minus' ? 'minus' : 'plus', note: noteOf(p) }
    },
    async apply({ call }, p) {
      await call('mesh_mirror', { plane: p.plane, mode: p.mode, keep: p.keep, ...(p.offset !== null ? { offset: p.offset } : {}) })
      return {}
    },
  },
  // K21: every triangle turned over (a mesh inside out).
  flip: {
    words: 'Flip the normals',
    check: (p) => ({ note: noteOf(p) }),
    async apply({ call }) {
      await call('mesh_flip_normals', {})
      return {}
    },
  },
  // K90: the mesh made to fit, for a copy that is printed.
  ...fitOps({ num, point, noteOf }),
}

export const REPAIR = REPAIR_KINDS

/** A mesh step's numbers checked; throws where they are not. */
export function checkMeshStep(op, params) {
  const o = MESH_OPS[op]
  if (!o) throw new Error(`Not an operation a mesh step can be: ${op}`)
  return o.check(params ?? {})
}
