// SPDX-License-Identifier: AGPL-3.0-only
// The part's own shape worked out on its triangles (PARITY.md X30), without a
// view: how thick it is under each place of its skin, how it leaves a mould
// pulled one way and the other, and where that is at fault. In a worker
// (body.worker.js); shapelook.js draws it, shapepanel.js says it.
//
// The triangles stand 0.05 mm off the surface at most (server stepfaces.js),
// so a thickness between two flat walls is exact and one between round walls
// may be 0.1 mm short; the places listed are read again off the surfaces
// themselves (server bodyshape.js readWalls).

import { buildTree, firstMet } from '../mesh/meshtree.js'

/** How many pieces the skin is split into at most: a colour each. */
const PIECES = 60000
/** How far off the skin a ray starts, mm: inside for a thickness, outside for a way out. */
const OFF = 1e-3
/** A place leans no way within this, degrees: upright, as far as the triangles can tell. */
export const UPRIGHT_DEG = 0.05
/** A thin place has its two skins facing opposite ways within this, degrees; a steeper wedge is an edge, thin only at its tip. */
const SKINS_DEG = 30
/** The most places listed, and the least area of one, mm². */
export const MOST_PLACES = 12
const LEAST_MM2 = 0.1

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (v) => {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/**
 * The skin split until its pieces are about as large as one another, at most about `most` of them: { positions, normals (nine
 * numbers a piece), of (its triangle's), mid, way (its middle and the way it faces, three numbers), area, step: how long their sides are }.
 */
export function pieces({ positions, normals, of }, most = PIECES) {
  const n = positions.length / 9
  let all = 0
  for (let t = 0; t < n; t++) all += areaOf(positions, 9 * t)
  // Halved at its longest side, a triangle ends at about a seventh of that length's square. A slender one, as a hole's
  // wall is made of, is small enough long before its side is short: halved on, a part of many holes had four times the pieces.
  const step = Math.sqrt((7 * all) / most) || 1
  const least = all / most
  const [P, N, F] = [[], [], []]
  const stack = []
  for (let t = 0; t < n; t++) {
    stack.push([positions.slice(9 * t, 9 * t + 9), normals.slice(9 * t, 9 * t + 9)])
    while (stack.length) {
      const [p, m] = stack.pop()
      let [side, long] = [0, 0]
      for (let k = 0; k < 3; k++) {
        const [a, b] = [3 * k, 3 * ((k + 1) % 3)]
        const l = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])
        if (l > long) [side, long] = [k, l]
      }
      if (long <= step || areaOf(p, 0) <= least || P.length > 36 * most) {
        P.push(...p)
        N.push(...m)
        F.push(of ? of[t] : t)
        continue
      }
      const [a, b, c] = [3 * side, 3 * ((side + 1) % 3), 3 * ((side + 2) % 3)]
      const half = (v) => [0, 1, 2].map((k) => (v[a + k] + v[b + k]) / 2)
      const at = (v, o) => [v[o], v[o + 1], v[o + 2]]
      const [hp, hm] = [half(p), unit(half(m))]
      stack.push([[...at(p, a), ...hp, ...at(p, c)], [...at(m, a), ...hm, ...at(m, c)]], [[...hp, ...at(p, b), ...at(p, c)], [...hm, ...at(m, b), ...at(m, c)]])
    }
  }
  const count = F.length
  const [mid, way, area] = [new Float32Array(3 * count), new Float32Array(3 * count), new Float32Array(count)]
  for (let i = 0; i < count; i++) {
    const w = [0, 0, 0]
    for (let k = 0; k < 9; k++) {
      mid[3 * i + (k % 3)] += P[9 * i + k] / 3
      w[k % 3] += N[9 * i + k]
    }
    way.set(unit(w), 3 * i)
    area[i] = areaOf(P, 9 * i)
  }
  return { positions: Float32Array.from(P), normals: Float32Array.from(N), of: Int32Array.from(F), mid, way, area, step, count }
}
function areaOf(P, o) {
  const [ux, uy, uz, vx, vy, vz] = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2], P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
}

/** The part's triangles ({ positions, normals, of }: nine numbers each, and each one's face) with the tree its rays go through, and its skin in pieces. */
export function bodyOf(soup, most = PIECES) {
  const P = soup.positions
  const count = Math.floor(P.length / 9)
  const at = new Float32Array(3 * count)
  for (let i = 0; i < 9 * count; i++) at[3 * Math.floor(i / 9) + (i % 3)] += P[i] / 3
  return { P, tree: buildTree({ count, positions: P, middles: { at } }), skin: pieces(soup, most) }
}
const three = (a, i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]]

/** How far the material goes from a place on the skin, straight in: { mm, opposite: whether the skin there faces the other way }, or null. */
export function wallAt({ P, tree }, at, way) {
  const dir = way.map((x) => -x)
  const hit = firstMet(tree, P, at.map((x, k) => x + OFF * dir[k]), dir)
  if (!hit) return null
  const o = 9 * hit.triangle
  const [u, v] = [[P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]], [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]]
  const n = unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]])
  return { mm: hit.distance + OFF, opposite: Math.abs(dot(n, dir)) >= Math.cos((SKINS_DEG * Math.PI) / 180), to: hit.point }
}

/** The thickness under each piece of the skin: { mm (NaN: none was read), opposite (1: a wall there, no edge's tip), to: where the other skin was met }. */
export function thickness(body) {
  const { skin } = body
  const [mm, opposite, to] = [new Float32Array(skin.count).fill(NaN), new Uint8Array(skin.count), new Float32Array(3 * skin.count)]
  for (let i = 0; i < skin.count; i++) {
    const got = wallAt(body, three(skin.mid, i), three(skin.way, i))
    if (!got) continue
    mm[i] = got.mm
    opposite[i] = got.opposite ? 1 : 0
    to.set(got.to, 3 * i)
  }
  return { mm, opposite, to }
}

/** How a place leaves a mould that opens along pull: { deg: how far it leans, plus towards the pull, less away from it, under: whether neither half lets it go }. */
export function draftAt({ P, tree }, at, way, pull) {
  const deg = (Math.asin(Math.max(-1, Math.min(1, dot(way, pull)))) * 180) / Math.PI
  const from = at.map((x, k) => x + OFF * way[k])
  const free = (s) => !firstMet(tree, P, from, pull.map((x) => s * x))
  // Upright it may go either way; leaning, only the way it looks.
  const under = deg > UPRIGHT_DEG ? !free(1) : deg < -UPRIGHT_DEG ? !free(-1) : !free(1) && !free(-1)
  return { deg, under }
}
/** And each piece of the skin: { deg, under }. */
export function draft(body, pull) {
  const { skin } = body
  const way = unit(pull)
  const [deg, under] = [new Float32Array(skin.count), new Uint8Array(skin.count)]
  for (let i = 0; i < skin.count; i++) {
    const got = draftAt(body, three(skin.mid, i), three(skin.way, i), way)
    deg[i] = got.deg
    under[i] = got.under ? 1 : 0
  }
  return { deg, under }
}
/** What of the skin lets go, in shares of its area: at the angle wanted or more, less than that, undercut. */
export function draftShares(skin, { deg, under }, wanted) {
  const of = { enough: 0, away: 0, less: 0, under: 0 }
  let all = 0
  for (let i = 0; i < skin.count; i++) {
    all += skin.area[i]
    of[under[i] ? 'under' : Math.abs(deg[i]) >= wanted - 1e-3 ? (deg[i] > 0 ? 'enough' : 'away') : 'less'] += skin.area[i]
  }
  for (const k of Object.keys(of)) of[k] /= all || 1
  return of
}

/**
 * The pieces that are at fault gathered into places: those that lie side by side are one, and with to (thickness) the wall's other skin too.
 * value(i): what is listed of it, the least first. Returns [{ i: the piece where it is least, value, area }], at most MOST_PLACES, and how many more.
 */
export function placesOf(skin, at, value, { to = null } = {}) {
  const size = 1.6 * skin.step
  const cells = new Map()
  const key = (p) => p.map((x) => Math.floor(x / size))
  const mine = []
  for (let i = 0; i < skin.count; i++) if (at(i)) mine.push(i)
  for (const i of mine) {
    const k = key(three(skin.mid, i)).join()
    if (cells.has(k)) cells.get(k).push(i)
    else cells.set(k, [i])
  }
  const seen = new Set()
  const beside = (p, each) => {
    const [x, y, z] = key(p)
    for (let a = x - 1; a <= x + 1; a++) for (let b = y - 1; b <= y + 1; b++) for (let c = z - 1; c <= z + 1; c++) for (const j of cells.get(`${a},${b},${c}`) ?? []) if (!seen.has(j) && Math.hypot(skin.mid[3 * j] - p[0], skin.mid[3 * j + 1] - p[1], skin.mid[3 * j + 2] - p[2]) <= size) each(j)
  }
  const places = []
  for (const first of mine) {
    if (seen.has(first)) continue
    seen.add(first)
    const run = [first]
    const place = { i: first, value: value(first), area: 0 }
    const take = (j) => (seen.add(j), run.push(j))
    for (const i of run) {
      place.area += skin.area[i]
      if (value(i) < place.value) Object.assign(place, { i, value: value(i) })
      beside(three(skin.mid, i), take)
      if (to) beside(three(to, i), take)
    }
    if (place.area >= LEAST_MM2) places.push(place)
  }
  places.sort((a, b) => a.value - b.value || b.area - a.area)
  return { places: places.slice(0, MOST_PLACES), more: Math.max(0, places.length - MOST_PLACES) }
}

// ---- how it bends

/** The bend that says most of two, 1/mm: the greater, whichever way. */
export const strongest = (least, most) => (least === null || most === null ? null : Math.abs(least) > Math.abs(most) ? least : most)

/** The radius the full colours stand for, mm: what the tightest tenth of the curved skin stays under; 0 where nothing bends. */
export function usualRadius({ positions, indices }, bends) {
  const all = []
  let sum = 0
  for (let t = 0; t < indices.length; t += 3) {
    const b = Math.max(...[0, 1, 2].map((k) => Math.abs(strongest(bends[2 * indices[t + k]], bends[2 * indices[t + k] + 1]) ?? 0)))
    if (b < 1e-4) continue
    const P = [0, 1, 2].flatMap((k) => [...positions.subarray(3 * indices[t + k], 3 * indices[t + k] + 3)])
    const area = areaOf(P, 0)
    all.push([b, area])
    sum += area
  }
  all.sort((a, b) => b[0] - a[0])
  let so = 0
  for (const [b, area] of all) if ((so += area) >= 0.1 * sum) return 1 / b
  return 0
}

/** Colours, red, green and blue of 0 to 1. The view lights them, so none is dark. */
export const COLOURS = {
  none: [0.55, 0.57, 0.6],
  flat: [0.86, 0.87, 0.88],
  out: [0.85, 0.2, 0.14],
  in: [0.12, 0.34, 0.88],
  thin: [0.88, 0.12, 0.14],
  nearly: [1, 0.79, 0.16],
  thick: [0.62, 0.82, 0.72],
  thickest: [0.23, 0.45, 0.72],
  enough: [0.36, 0.72, 0.42],
  enoughAway: [0.3, 0.6, 0.74],
  less: [1, 0.78, 0.16],
  under: [0.88, 0.12, 0.14],
}
const mix = (a, b, t) => a.map((x, k) => x * (1 - t) + b[k] * t)
/** Of a bend, 1/mm: grey where flat, red where it bulges, blue where it is hollow, full at radius mm. */
export function bendColour(bend, radius) {
  if (bend === null || !Number.isFinite(bend)) return COLOURS.none
  const t = Math.min(1, Math.abs(bend) * radius)
  return mix(COLOURS.flat, bend > 0 ? COLOURS.out : COLOURS.in, Math.sqrt(t))
}
/** Of a thickness: red under the limit, yellow just over it, to green at three times and blue at ten. */
export function wallColour(mm, limit) {
  if (!Number.isFinite(mm)) return COLOURS.none
  const x = mm / limit
  if (x < 1) return COLOURS.thin
  return x < 3 ? mix(COLOURS.nearly, COLOURS.thick, (x - 1) / 2) : mix(COLOURS.thick, COLOURS.thickest, Math.min(1, Math.log(x / 3) / Math.log(10 / 3)))
}
/** Of a place in a mould: undercut red, leaning less than wanted yellow, else green for the half on the pull's side and blue for the other. */
export const draftColour = (deg, under, wanted) => (under ? COLOURS.under : Math.abs(deg) < wanted - 1e-3 ? COLOURS.less : deg > 0 ? COLOURS.enough : COLOURS.enoughAway)

/** A colour a piece, three numbers a corner of a byte each. */
export function painted(count, colourOf) {
  const out = new Uint8Array(9 * count)
  for (let i = 0; i < count; i++) {
    const rgb = colourOf(i).map((x) => Math.round(255 * x))
    for (let k = 0; k < 9; k++) out[9 * i + k] = rgb[k % 3]
  }
  return out
}
