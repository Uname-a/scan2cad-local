// SPDX-License-Identifier: AGPL-3.0-only
// What is like the place clicked (CLEANUP.md K86): the points of like colour,
// intensity or roughness, or that face the same way, joined to the click or
// wherever they are. A painted clamp, putty, a hand, a label, one face.
//
// Told on cells a few points wide, each by its points together: one point's
// colour or normal is noise, a dozen's is the surface's. A cell counts where it
// is within so much of the cell clicked, never of its neighbour, so a slow
// change along a surface does not run off with the selection. The points are
// then taken one by one at its border, by their own colour or normal, so an
// edge is not left in steps.

import { Grid, eigen3, spacingOf } from './grid.js'

/** What they can be alike by: what is read of the cloud for it, the cells' width in spacings, and the least and most of within. */
export const ALIKE = {
  // The difference in colour as the eye has it (CIE Lab, ΔE).
  colour: { reads: 'colors', wide: 2.5, within: [1, 100], fall: 15 },
  // A share, %, of the scan's own range of intensity.
  intensity: { reads: 'intensity', wide: 2.5, within: [1, 100], fall: 10 },
  // How far the points scatter off the surface: so many % more, or that much less.
  rough: { reads: null, wide: 4, within: [10, 900], fall: 60 },
  // Degrees between the surface there and at the click.
  facing: { reads: 'normals', wide: 2.5, within: [1, 90], fall: 15 },
}

/** The selection checked, as select.js keeps it; throws on what it cannot be. */
export function checkAlike({ point, by, within, joined }) {
  if (!Array.isArray(point) || point.length !== 3 || !point.every((x) => Number.isFinite(Number(x)))) throw new Error('What is alike is chosen by a point.')
  const how = Object.hasOwn(ALIKE, by) ? ALIKE[by] : null
  if (!how) throw new Error('Alike by colour, intensity, rough or facing.')
  const w = within === undefined || within === null ? how.fall : Number(within)
  if (!(w >= how.within[0] && w <= how.within[1])) throw new Error(`Alike by ${by}: within ${how.within[0]} to ${how.within[1]}.`)
  return { point: point.map(Number), by, within: w, joined: joined !== false }
}

const linear = Float64Array.from({ length: 256 }, (_, v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
const root = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
/** An sRGB colour (0 … 255) as CIE Lab. */
export function labOf(r, g, b) {
  const [R, G, B] = [linear[r], linear[g], linear[b]]
  const x = root((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505)
  const y = root(0.2126 * R + 0.7152 * G + 0.0722 * B)
  const z = root((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** The scan's own range of intensity: the 2nd to the 98th in a hundred, off an even sample. */
function rangeOf(values, n) {
  const s = []
  const step = Math.max(1, Math.floor(n / 50000))
  for (let i = 0; i < n; i += step) if (Number.isFinite(values[i])) s.push(values[i])
  s.sort((a, b) => a - b)
  return s.length ? Math.max(1e-9, s[Math.floor(0.98 * (s.length - 1))] - s[Math.floor(0.02 * (s.length - 1))]) : 1
}

/** One point's own value, and the same for a cell's from its points' sum; for facing where there are no normals, and for roughness, a cell's plane. */
function valuesOf(cloud, by) {
  if (by === 'colour') {
    const C = cloud.colors
    if (!C) throw new Error('This scan has no colour to go by.')
    return { per: 3, own: (i) => labOf(C[3 * i], C[3 * i + 1], C[3 * i + 2]) }
  }
  if (by === 'intensity') {
    const I = cloud.intensity
    if (!I) throw new Error('This scan has no intensity to go by.')
    const range = rangeOf(I, cloud.count) / 100
    return { per: 1, own: (i) => [(Number.isFinite(I[i]) ? I[i] : 0) / range] }
  }
  const N = by === 'facing' ? cloud.normals : null
  return N ? { per: 3, own: (i) => [N[3 * i], N[3 * i + 1], N[3 * i + 2]] } : { per: 0, own: null }
}

/** The cells: { grid, of (each slot's number, −1 empty), slots, values (per a cell), per, own, bytes }. */
export function alikeCells(cloud, by) {
  const { per, own } = valuesOf(cloud, by)
  const P = cloud.positions
  const spacing = Math.max(1e-3, spacingOf(P, cloud.count))
  const grid = new Grid(P, cloud.count, ALIKE[by].wide * spacing)
  const slots = new Int32Array(grid.held)
  const of = new Int32Array(grid.len.length).fill(-1)
  let m = 0
  for (let s = 0; s < grid.len.length; s++) if (grid.len[s]) slots[(of[s] = m++)] = s
  const wide = by === 'facing' ? 3 : per || 1
  const values = new Float32Array(wide * m)
  // With no normals of the scan's own: each cell's plane, of its points and its neighbours', its middle and scatter.
  const planes = by === 'facing' && !own ? planesOf(P, grid, slots, values) : null
  for (let c = 0; c < m && !planes; c++) {
    const at = grid.start[slots[c]]
    const n = grid.len[slots[c]]
    if (own) {
      for (let k = at; k < at + n; k++) {
        const v = own(grid.order[k])
        for (let a = 0; a < per; a++) values[wide * c + a] += v[a] / n
      }
      if (by === 'facing') {
        const l = Math.hypot(values[3 * c], values[3 * c + 1], values[3 * c + 2]) || 1
        for (let a = 0; a < 3; a++) values[3 * c + a] /= l
      }
      continue
    }
    // Of too few points to have a plane: alike to none. A hundredth of the spacing is the file's rounding.
    const m10 = new Float64Array(10)
    for (let k = at; k < at + n; k++) addTo(m10, P, grid.order[k])
    const plane = n > 5 ? planeOf(m10) : null
    values[c] = plane ? Math.log(Math.max(plane.off, spacing / 100)) : NaN
  }
  if (by === 'rough') evened(values, grid, slots, of)
  return { grid, of, slots, values, planes, wide, own, by, turned: by === 'facing' && Boolean(own), spacing, bytes: slots.byteLength + of.byteLength + values.byteLength + 6 * of.byteLength + 16 * cloud.count }
}

/** Each cell's scatter as the middle one of its own and its neighbours': a dozen points tell it to a fifth or so. */
function evened(values, grid, slots, of) {
  const was = values.slice()
  const near = []
  for (let c = 0; c < slots.length; c++) {
    near.length = 0
    const p = 3 * grid.order[grid.start[slots[c]]]
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const s = grid.slotAt(grid.ci[p] + dx, grid.ci[p + 1] + dy, grid.ci[p + 2] + dz)
      if (s >= 0 && Number.isFinite(was[of[s]])) near.push(was[of[s]])
    }
    if (near.length) values[c] = near.sort((a, b) => a - b)[near.length >> 1]
  }
}

/** Point i added to the sums a plane is made of: how many, x y z, then their products two and two. */
function addTo(m, P, i, o = 0) {
  const [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
  m[o]++
  m[o + 1] += x
  m[o + 2] += y
  m[o + 3] += z
  m[o + 4] += x * x
  m[o + 5] += x * y
  m[o + 6] += x * z
  m[o + 7] += y * y
  m[o + 8] += y * z
  m[o + 9] += z * z
}

/** The plane of the points summed: its normal, its middle, and how far they scatter off it, mm. */
function planeOf(m) {
  const n = m[0]
  const [x, y, z] = [m[1] / n, m[2] / n, m[3] / n]
  const e = eigen3([m[4] - n * x * x, m[5] - n * x * y, m[6] - n * x * z, m[7] - n * y * y, m[8] - n * y * z, m[9] - n * z * z])
  return { normal: e.vectors[0], middle: [x, y, z], off: Math.sqrt(Math.max(0, e.values[0]) / Math.max(1, n - 3)) }
}

/** Each cell's plane, of its points and those of the cells round it: its normal into normals, { middle and scatter } four numbers a cell. */
function planesOf(P, grid, slots, normals) {
  const sums = new Float64Array(10 * slots.length)
  const cellOf = new Map()
  for (let c = 0; c < slots.length; c++) {
    cellOf.set(slots[c], c)
    for (let k = grid.start[slots[c]]; k < grid.start[slots[c]] + grid.len[slots[c]]; k++) addTo(sums, P, grid.order[k], 10 * c)
  }
  const out = new Float32Array(4 * slots.length)
  const m = new Float64Array(10)
  for (let c = 0; c < slots.length; c++) {
    m.fill(0)
    const p = 3 * grid.order[grid.start[slots[c]]]
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const s = grid.slotAt(grid.ci[p] + dx, grid.ci[p + 1] + dy, grid.ci[p + 2] + dz)
      if (s < 0) continue
      const o = 10 * cellOf.get(s)
      for (let a = 0; a < 10; a++) m[a] += sums[o + a]
    }
    if (m[0] < 6) continue
    const plane = planeOf(m)
    normals.set(plane.normal, 3 * c)
    out.set([...plane.middle, plane.off], 4 * c)
  }
  return out
}

/**
 * The mask of what is alike: a byte a point. cellsAs(by, make): the cells kept from the click before (selectkept.js),
 * so a slider moved asks for no more than the walk over them.
 */
export function alikeMask(cloud, sel, { cellsAs = (_by, make) => make() } = {}) {
  const mask = new Uint8Array(cloud.count)
  if (!cloud.count) return mask
  const cells = cellsAs(sel.by, () => alikeCells(cloud, sel.by))
  const { grid, of, slots, values, planes, wide, own, turned } = cells
  const at = grid.closest(...sel.point, Math.max(5, 10 * cells.spacing), [0])
  if (at < 0) return mask
  const slotOf = (i) => grid.slotAt(grid.ci[3 * i], grid.ci[3 * i + 1], grid.ci[3 * i + 2])
  const first = of[slotOf(at)]
  const seed = seedOf(cells, at, first)
  if (!seed.every(Number.isFinite)) {
    mask[at] = 1
    return mask
  }
  const limit = limitOf(sel)
  const off = offOf(sel.by, seed, turned)
  const like = new Uint8Array(slots.length)
  for (let c = 0; c < slots.length; c++) if (off(values, wide * c) <= limit) like[c] = 1
  const next = []
  const around = (c, fn) => {
    const p = 3 * grid.order[grid.start[slots[c]]]
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const s = grid.slotAt(grid.ci[p] + dx, grid.ci[p + 1] + dy, grid.ci[p + 2] + dz)
      if (s >= 0 && of[s] !== c) fn(of[s])
    }
  }
  // Those joined to the click, or every one.
  const inIt = new Uint8Array(slots.length)
  if (sel.joined) {
    inIt[first] = 1
    next.push(first)
    while (next.length) around(next.pop(), (c) => {
      if (!like[c] || inIt[c]) return
      inIt[c] = 1
      next.push(c)
    })
  } else {
    inIt.set(like)
    inIt[first] = 1
  }
  const take = (c, most) => {
    const from = grid.start[slots[c]]
    for (let k = from; k < from + grid.len[slots[c]]; k++) {
      const i = grid.order[k]
      if (!own || off(own(i), 0) <= most) mask[i] = 1
    }
  }
  const alongPlane = (c, o) => {
    const P = grid.P
    const [n, q] = [3 * c, 4 * c]
    const near = Math.max(3 * planes[q + 3], 0.2 * cells.spacing)
    const from = grid.start[slots[o]]
    for (let k = from; k < from + grid.len[slots[o]]; k++) {
      const p = 3 * grid.order[k]
      if (Math.abs((P[p] - planes[q]) * values[n] + (P[p + 1] - planes[q + 1]) * values[n + 1] + (P[p + 2] - planes[q + 2]) * values[n + 2]) <= near) mask[grid.order[k]] = 1
    }
  }
  // Inside, a point's own noise does not leave it out, but another colour does; one cell past the border, only what is alike itself.
  const rim = new Uint8Array(slots.length)
  for (let c = 0; c < slots.length; c++) {
    if (!inIt[c]) continue
    if (planes) alongPlane(c, c)
    else take(c, sel.by === 'facing' ? Math.max(2 * limit, limit + 15) : 2 * limit + 4)
    if (own) around(c, (o) => {
      if (inIt[o] || rim[o]) return
      rim[o] = 1
      take(o, limit)
    })
    // A face told by its planes ends a cell short of its edge, where they take in the next face: carried on along it.
    if (planes) around(c, (o) => {
      if (!inIt[o]) alongPlane(c, o)
    })
  }
  mask[at] = 1
  return mask
}

/** What the click is on: its cell's value; for facing, of the points round it that face as it does, so an edge clicked near is one side of it. */
function seedOf({ grid, values, wide, own, by }, at, first) {
  const cell = [...values.subarray(wide * first, wide * first + wide)]
  if (!own || by === 'rough') return cell
  const v0 = own(at)
  const sum = v0.map(() => 0)
  let n = 0
  const p = 3 * at
  grid.near(grid.P[p], grid.P[p + 1], grid.P[p + 2], grid.cell, (j) => {
    const v = own(j)
    const near = by === 'facing' ? v[0] * v0[0] + v[1] * v0[1] + v[2] * v0[2] > 0.8 : v.every((x, a) => Math.abs(x - v0[a]) < 15)
    if (!near) return
    n++
    for (let a = 0; a < sum.length; a++) sum[a] += v[a]
  })
  if (n < 3) return cell
  const l = by === 'facing' ? Math.hypot(...sum) || 1 : n
  return sum.map((x) => x / l)
}

const limitOf = ({ by, within }) => (by === 'rough' ? Math.log(1 + within / 100) : within)

/** How far a value (at o of list) is from the click's, in within's own measure. */
function offOf(by, seed, turned) {
  if (by === 'colour') return (v, o) => Math.hypot(v[o] - seed[0], v[o + 1] - seed[1], v[o + 2] - seed[2])
  if (by !== 'facing') return (v, o) => (Number.isFinite(v[o]) ? Math.abs(v[o] - seed[0]) : Infinity)
  return (v, o) => {
    const l = Math.hypot(v[o], v[o + 1], v[o + 2])
    if (!l) return Infinity
    const d = (v[o] * seed[0] + v[o + 1] * seed[1] + v[o + 2] * seed[2]) / l
    // With no normals of the scan's own a plane has no front: either way round.
    return (Math.acos(Math.max(-1, Math.min(1, turned ? d : Math.abs(d)))) * 180) / Math.PI
  }
}
