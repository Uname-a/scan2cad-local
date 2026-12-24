// SPDX-License-Identifier: AGPL-3.0-only
// The side of a mirrored part the scanner did not see, filled from the side it did (CLEANUP.md K91): the cleaned points
// are laid across the part's mirror plane, and only where there is no scan do they stay, for the mesh to be made of
// with the scan's own. They are not put in the cleaned scan: so what the mesh has of them lies far from any scanned
// point, and is marked as made up like any side drawn across (madeup.js, K48).
//
// No scan somewhere can also mean there is nothing there: a hole on one side alone, a boss on the other. What is
// brought is told apart in patches, by the scan round each:
// - its points looked along: going out from a surface the first thing met faces back at it, and going in the first
//   thing met is the wall's other face. Met the wrong way round, the scan has seen past where the patch would be.
// - its rim: where the scan goes on round the corner at it, an edge of the part turns away from the patch; the walls of
//   a hole look in at it, so the patch would be a lid.

import { components } from './clusters.js'
import { Grid, eigen3, localFits, spacingOf } from './grid.js'
import { orient, voxelDown, voxelFor } from './register.js'
import { concat, interleaved, pick } from './store.js'

/** The points the patches are told by, about. */
const TOLD_BY = 60_000
/** Of a patch's points, looked along at most this many, and of all the patches'. */
const LOOKED = 400
/** So many of a patch's points met the wrong way round, of those that met anything: nothing is there. */
const AGAINST = 0.3
/** So many of the places on a patch's rim that look at a wall looking in: a hole's mouth. */
const MOUTH = 0.5
/** A patch of fewer points (of those it is told by) is the scan's own thin places, not a side unseen. */
const LEAST = 8

const dot3 = (A, i, B, j) => A[3 * i] * B[3 * j] + A[3 * i + 1] * B[3 * j + 1] + A[3 * i + 2] * B[3 * j + 2]

/** The mirror plane as it is asked for: null for none, { find: true }, or { point, normal } as picked; throws where it is neither. */
export function planeAsked(v) {
  if (v === null || v === '' || v === false) return null
  if (v?.find === true) return { find: true }
  const [point, normal] = [v?.point, v?.normal].map((p) => (Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(Number(x))) ? p.map(Number) : null))
  if (!point || !normal || !(Math.hypot(...normal) > 0)) throw new Error('The other side: none, found, or a plane (point, normal).')
  return { point, normal: normal.map((x) => x / Math.hypot(...normal)) }
}

/** Less symmetric than this and the engine's plane is not the part's (its own SYMMETRY_MAX_RMS_MM and MIN_MATCHED). */
const MOST_RMS = 0.1
const LEAST_MATCHED = 0.5
/** A plane found from one picked is the same one within this many degrees. */
const SAME_WAY = 10

/**
 * The part's mirror plane by the engine, the scan's surface open in it as the scan: { point, normal, rms, matched (share of the
 * surface that has its other side), from: 'found' | 'refined' | 'picked' }, or { error } where it finds none. asked: as
 * planeAsked has it; a plane picked is where the search starts, and stands as picked where it leads to no other.
 */
export async function mirrorPlane(call, asked, { log = () => {}, fatal = () => false } = {}) {
  const make = async (args) => (await call('element_construct', { kind: 'plane', ...args }))?.json
  const picked = asked.find ? null : { point: asked.point, normal: asked.normal, from: 'picked' }
  let why
  try {
    let seed
    if (picked) {
      const [[nx, ny, nz], [px, py, pz]] = [picked.normal, picked.point]
      seed = (await make({ method: 'plane-coords', params: { nx, ny, nz, px, py, pz }, name: 'Middle' }))?.element?.id
    }
    const r = await make({ method: 'plane-symmetry', ...(seed === undefined ? {} : { seed }), name: 'Mirror' })
    const f = r?.element?.fit
    const s = r?.symmetry
    const matched = s?.sampled > 0 ? s.matched / s.sampled : 0
    if (!f?.normal || !s) why = 'the engine found no plane'
    else if (!(s.rms <= MOST_RMS) || matched < LEAST_MATCHED) why = `its two sides are ${s.rms?.toFixed(3) ?? '?'} mm off each other over ${Math.round(100 * matched)} % of it`
    else {
      const turned = picked ? between(f, picked) : 0
      if (turned <= SAME_WAY) return { point: f.center.map((v) => +v.toFixed(4)), normal: f.normal.map((v) => +v.toFixed(6)), rms: +s.rms.toFixed(4), matched: +matched.toFixed(3), from: picked ? 'refined' : 'found', ...(picked ? { was: picked } : {}) }
      why = `the plane found is turned ${turned.toFixed(0)}° from the one picked`
    }
  } catch (err) {
    if (fatal(err)) throw err
    why = err.message
  }
  if (!picked) return { error: `No mirror plane found: ${why}` }
  log(`The plane picked stands as picked: ${why}`)
  return picked
}

/** The three planes across the cloud's own axes, through its middle: a mirror plane lies near one of them. */
function axisPlanes({ positions: P, count }) {
  const step = Math.max(1, Math.ceil(count / 200_000))
  const point = [0, 0, 0]
  let n = 0
  for (let i = 0; i < count; i += step, n++) for (let a = 0; a < 3; a++) point[a] += P[3 * i + a]
  for (let a = 0; a < 3; a++) point[a] /= n
  const m = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < count; i += step) {
    const d = [P[3 * i] - point[0], P[3 * i + 1] - point[1], P[3 * i + 2] - point[2]]
    for (let a = 0, k = 0; a < 3; a++) for (let b = a; b < 3; b++) m[k++] += (d[a] * d[b]) / n
  }
  return eigen3(m).vectors.map((normal) => ({ point, normal }))
}

/** The angle between two planes, degrees. */
const between = (a, b) => (Math.acos(Math.min(1, Math.abs(a.normal.reduce((s, v, i) => s + v * b.normal[i], 0)))) * 180) / Math.PI

/**
 * The planes the part may be its own mirror image across, as mirrorPlane has each, or [{ error }]. Many parts have two:
 * the engine names the better one, which may have both its sides scanned, so where none was picked each of the scan's
 * own axes is tried too, and withOtherSide takes the one that brings the most. Where even its best is no mirror plane
 * the others are not tried: each search is a quarter of a minute.
 */
export async function mirrorPlanes(call, asked, cloud, opts = {}) {
  const first = await mirrorPlane(call, asked, opts)
  if (!asked.find || first.error) return [first]
  const found = [first]
  for (const seed of axisPlanes(cloud)) {
    if (found.some((p) => between(p, seed) < SAME_WAY)) continue
    const p = await mirrorPlane(call, seed, { ...opts, log: () => {} })
    if (p.from === 'refined' && !found.some((f) => between(f, p) < 1)) found.push({ ...p, from: 'found', was: undefined })
  }
  return found
}

/**
 * The cleaned scan with its other side as a PLY to make a mesh of: { …the plane, points (brought across), patches, left },
 * of the planes given the one that brings the most; { error, points: 0 } where the scan does not say where any lies
 * (middleOf; then one picked stands as picked). ends: true where only the ends of its faces do. The two are taken in
 * turn, so that a mesh made of every k-th point has its share of each.
 */
export function withOtherSide(cloud, planes, file, write) {
  const few = fewOf(cloud)
  const sure = planes.flatMap(({ was, ...plane }) => {
    const m = plane.from === 'picked' ? { held: true } : middleOf(few, plane)
    if (m.held) return [plane]
    if (was) return [was]
    return m.plane ? [{ ...m.plane, ends: true }] : []
  })
  if (!sure.length) return { error: 'No mirror plane found: nothing scanned on both sides says where the middle of the part lies', points: 0 }
  const each = sure.map((plane) => ({ plane, ...otherSide(cloud, plane, few) }))
  const { plane, positions, normals, count, patches, left } = each.reduce((a, b) => (b.count > a.count ? b : a))
  if (count) {
    const both = concat([{ positions: cloud.positions, normals: cloud.normals, count: cloud.count }, { positions, normals, count }])
    delete both.scan
    write(file, pick(both, { order: interleaved([cloud.count, count]) }))
  }
  return { ...plane, points: count, patches, left }
}

/** Points or directions laid across a plane: { point, normal (unit) }. directions: turned over, not moved. */
export function across(A, count, { point, normal: n }, { directions = false } = {}) {
  const d = directions ? 0 : point[0] * n[0] + point[1] * n[1] + point[2] * n[2]
  const out = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) {
    const h = 2 * (A[3 * i] * n[0] + A[3 * i + 1] * n[1] + A[3 * i + 2] * n[2] - d)
    for (let a = 0; a < 3; a++) out[3 * i + a] = A[3 * i + a] - h * n[a]
  }
  return out
}

/** Of points, those marked, to be found by place: any(x, y, z) within r, middleOf(i) of those within r of the i-th. */
function placesOf({ positions, count }, marked, r) {
  const P = []
  for (let i = 0; i < count; i++) if (marked[i]) P.push(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
  const grid = new Grid(Float32Array.from(P), P.length / 3, r)
  return {
    any(x, y, z) {
      let is = false
      grid.near(x, y, z, r, () => {
        is = true
        return false
      })
      return is
    },
    middleOf(i) {
      const m = [0, 0, 0]
      let k = 0
      grid.near(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2], r, (j) => {
        k++
        for (let a = 0; a < 3; a++) m[a] += P[3 * j + a]
      })
      return m.map((v) => v / k)
    },
  }
}

/** A few of the cloud's points, with the way each faces: by its own normals where it has them, else by its shape. */
function fewOf(cloud) {
  // Shuffled as read (store.js): the first of them are an even sample.
  const m = Math.min(cloud.count, 1_500_000)
  const P = cloud.positions.subarray(0, 3 * m)
  const spacing = spacingOf(cloud.positions, cloud.count)
  const cell = Math.max(2 * spacing, voxelFor(P, Math.min(m, 300_000), TOLD_BY))
  const few = voxelDown(P, m, cell)
  const grid = new Grid(few.positions, few.count, 2 * cell)
  const { normals, variation } = localFits(few, grid, 12)
  if (cloud.normals) {
    const own = new Grid(P, m, cell)
    for (let i = 0; i < few.count; i++) {
      let s = 0
      own.near(few.positions[3 * i], few.positions[3 * i + 1], few.positions[3 * i + 2], cell, (j) => {
        s += dot3(cloud.normals, j, normals, i)
      })
      if (s < 0) for (let a = 0; a < 3; a++) normals[3 * i + a] *= -1
    }
  } else orient(few.positions, normals, few.count, grid)
  return { ...few, normals, variation, grid, cell, spacing }
}

/** Of the points told by that have their other side: so many that face along the normal, at least, say where the middle is. */
const HELD = { points: 30, share: 0.003 }
/** The variation (grid.js localFits) of a place on a face; an edge's is ten times it. */
const SMOOTH = 0.01

/**
 * Where the plane lies along its normal, looked at: a flat face lying along it slides on itself, so of a block with one
 * end unseen the engine's search fits as well with the plane millimetres off its middle. { held: true } where faces that
 * look along the normal, seen on both sides, say where it is. Else it is slid to where the most of the scan has its other
 * side: by where the faces end on the two sides, { held: false, plane } to about a tenth of a millimetre; or
 * { held: false, plane: null } where that says nothing either.
 */
export function middleOf(few, plane) {
  const { positions: P, normals: N, variation, grid, cell, count } = few
  const n = plane.normal
  const Q = across(P, count, plane)
  const M = across(N, count, plane, { directions: true })
  const every = Math.max(1, Math.floor(count / 15_000))
  /** How many have their other side with the plane t further along; those of them that face along it. */
  const matched = (t) => {
    let all = 0
    let along = 0
    for (let i = 0; i < count; i += every) {
      let is = false
      grid.near(Q[3 * i] + 2 * t * n[0], Q[3 * i + 1] + 2 * t * n[1], Q[3 * i + 2] + 2 * t * n[2], 1.5 * cell, (j) => {
        if (dot3(N, j, M, i) < 0.7) return
        is = true
        return false
      })
      if (!is) continue
      all++
      // Not at an edge: which way one looks there is chance.
      if (variation[i] < SMOOTH && Math.abs(M[3 * i] * n[0] + M[3 * i + 1] * n[1] + M[3 * i + 2] * n[2]) > 0.3) along++
    }
    return { all, along }
  }
  const here = matched(0)
  if (here.along * every >= HELD.points && here.along >= HELD.share * here.all) return { held: true }
  let [lo, hi] = [Infinity, -Infinity]
  for (let i = 0; i < count; i++) {
    const h = P[3 * i] * n[0] + P[3 * i + 1] * n[1] + P[3 * i + 2] * n[2]
    lo = Math.min(lo, h)
    hi = Math.max(hi, h)
  }
  const step = Math.max(cell / 2, (hi - lo) / 250)
  const reach = Math.ceil((0.2 * (hi - lo)) / step)
  const f = []
  for (let k = -reach; k <= reach; k++) f.push(matched(k * step).all)
  let top = 0
  f.forEach((v, k) => v > f[top] && (top = k))
  // Past a flat top the count falls evenly on both sides: the middle is where the two lines meet.
  const line = (from, to) => {
    let [m, sx, sy, sxx, sxy] = [0, 0, 0, 0, 0]
    for (let k = from; k <= to; k++) {
      if (k < 0 || k >= f.length) continue
      m++
      sx += k
      sy += f[k]
      sxx += k * k
      sxy += k * f[k]
    }
    if (m < 4) return null
    const b = (m * sxy - sx * sy) / (m * sxx - sx * sx)
    return { b, a: (sy - b * sx) / m }
  }
  const [l, r] = [line(top - 11, top - 4), line(top + 4, top + 11)]
  // Told by a fall of a five-hundredth of the count a step at least: less is the scan's own unevenness.
  const least = f[top] / 500
  if (!l || !r || l.b < least || r.b > -least) return { held: false, plane: null }
  const t = ((r.a - l.a) / (l.b - r.b) - reach) * step
  return { held: false, plane: { ...plane, point: plane.point.map((v, a) => +(v + t * n[a]).toFixed(4)), slid: +t.toFixed(3) } }
}

/**
 * What the other side has where this one has no scan: { positions, normals (or null, as the cloud's), count, patches
 * (how many were brought), left: { nothing, mouths } (patches left out: where the scan saw past them, and holes) }.
 * cloud: the cleaned points { positions, normals?, count }; plane: { point, normal }, the part's mirror plane.
 */
export function otherSide(cloud, plane, few = cloud.count ? fewOf(cloud) : null) {
  const l = Math.hypot(...plane.normal)
  const S = { point: plane.point, normal: plane.normal.map((v) => v / l) }
  const none = { positions: new Float32Array(0), normals: cloud.normals ? new Float32Array(0) : null, count: 0, patches: 0, left: { nothing: 0, mouths: 0 } }
  if (!cloud.count) return none
  const { positions: P, normals: N, grid, cell } = few
  // Laid across, and those with nothing of the scan near.
  const Q = across(P, few.count, S)
  const M = across(N, few.count, S, { directions: true })
  const gone = 2 * cell
  const want = new Uint8Array(few.count)
  let any = 0
  for (let i = 0; i < few.count; i++) {
    let near = false
    grid.near(Q[3 * i], Q[3 * i + 1], Q[3 * i + 2], gone, () => {
      near = true
      return false
    })
    if (!near) any += want[i] = 1
  }
  if (!any) return none
  const laid = { positions: Q, count: few.count }
  const { labels, sizes } = components(laid, 2 * cell, want)
  const patches = sizes.map((size) => ({ size, against: 0, met: 0, mouth: 0, rim: 0 }))

  // Along each: the first of the scan met, out and in.
  const lo = [0, 1, 2].map((a) => grid.lo[a])
  let far = 0
  for (let a = 0; a < 3; a++) far += ((grid.last[a] + 1) * grid.cell) ** 2
  far = Math.sqrt(far)
  const hi = lo.map((v, a) => v + (grid.last[a] + 1) * grid.cell)
  const every = sizes.map((size) => Math.max(1, Math.floor(size / LOOKED)))
  const seen = sizes.map(() => 0)
  const at = [0, 0, 0]
  /** Which way the first of the scan met from laid point i faces, to what i does: 1 the same, −1 the other, 0 none met. */
  const meets = (i, way) => {
    for (let t = gone; t < far; t += 0.8 * cell) {
      let out = false
      for (let a = 0; a < 3; a++) {
        at[a] = Q[3 * i + a] + way * t * M[3 * i + a]
        // Past the scan, and going further from it.
        if ((at[a] < lo[a] - cell && way * M[3 * i + a] <= 0) || (at[a] > hi[a] + cell && way * M[3 * i + a] >= 0)) out = true
      }
      if (out) return 0
      let s = 0
      grid.near(at[0], at[1], at[2], cell, (j) => {
        s += dot3(N, j, M, i)
      })
      if (Math.abs(s) > 0.5) return Math.sign(s)
    }
    return 0
  }
  for (let i = 0; i < few.count; i++) {
    const k = labels[i]
    if (k < 0 || seen[k]++ % every[k]) continue
    for (const way of [1, -1]) {
      const m = meets(i, way)
      if (m) patches[k].met++
      if (m > 0) patches[k].against++
    }
  }

  // At its rim: the scan's walls beside it, below its surface, look away from it at an edge, in at it at a hole.
  const own = placesOf(laid, want, 6 * cell)
  for (let i = 0; i < few.count; i++) {
    const k = labels[i]
    if (k < 0) continue
    const wall = [0, 0, 0]
    let walls = 0
    grid.near(Q[3 * i], Q[3 * i + 1], Q[3 * i + 2], 2 * gone, (j) => {
      if (Math.abs(dot3(N, j, M, i)) > 0.5) return
      let below = 0
      for (let a = 0; a < 3; a++) below += (P[3 * j + a] - Q[3 * i + a]) * M[3 * i + a]
      if (below > -0.3 * cell) return
      walls++
      for (let a = 0; a < 3; a++) wall[a] += N[3 * j + a]
    })
    if (!walls) continue
    const middle = own.middleOf(i)
    const into = [0, 1, 2].map((a) => middle[a] - Q[3 * i + a])
    const reach = Math.hypot(...into) * Math.hypot(...wall)
    if (!(reach > 0) || Math.hypot(...into) < 0.3 * cell) continue
    const s = (into[0] * wall[0] + into[1] * wall[1] + into[2] * wall[2]) / reach
    if (Math.abs(s) < 0.3) continue
    patches[k].rim++
    if (s > 0) patches[k].mouth++
  }

  const left = { nothing: 0, mouths: 0 }
  const brought = patches.map((p) => {
    if (p.size < LEAST) return false
    if (p.met >= 3 && p.against > AGAINST * p.met) return void left.nothing++
    if (p.rim >= 6 && p.mouth > MOUTH * p.rim) return void left.mouths++
    return true
  })
  const kept = brought.filter(Boolean).length
  if (!kept) return { ...none, left }

  // Every point of the scan laid across that is of a patch brought, up to where the scan's own begin.
  const chosen = new Uint8Array(few.count)
  for (let i = 0; i < few.count; i++) if (labels[i] >= 0 && brought[labels[i]]) chosen[i] = 1
  const places = placesOf(laid, chosen, 2.5 * cell)
  const all = across(cloud.positions, cloud.count, S)
  const scan = new Grid(cloud.positions, cloud.count, 2 * few.spacing)
  const take = []
  for (let i = 0; i < cloud.count; i++) {
    const [x, y, z] = [all[3 * i], all[3 * i + 1], all[3 * i + 2]]
    if (!places.any(x, y, z)) continue
    let near = false
    scan.near(x, y, z, 1.5 * few.spacing, () => {
      near = true
      return false
    })
    if (!near) take.push(i)
  }
  const positions = new Float32Array(3 * take.length)
  take.forEach((i, j) => positions.set(all.subarray(3 * i, 3 * i + 3), 3 * j))
  let normals = null
  if (cloud.normals) {
    const turned = across(cloud.normals, cloud.count, S, { directions: true })
    normals = new Float32Array(3 * take.length)
    take.forEach((i, j) => normals.set(turned.subarray(3 * i, 3 * i + 3), 3 * j))
  }
  return { positions, normals, count: take.length, patches: kept, left }
}
