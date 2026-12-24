// SPDX-License-Identifier: AGPL-3.0-only
// An item selected whole by one click (CLEANUP.md K64): the part, or any
// other thing in the scan, with nothing that only touches it. A click with the
// piece tool takes the piece the point is in, the base taken out first
// (clusters.js); but on real scans the piece the part is in often carries
// more: a strip of the table or turntable seen at a slant where no base was
// found, a sheet of flare off an edge, a clamp against it. Here that piece is
// cut down to the item, in three moves, on cells a few points wide (so it costs
// the same on 20 million points as on a million):
//
// 1. Only well-held surface: a cell with few neighbours is a thread; the item
//    is grown from the click over the others.
// 2. Cut where it folds inward: the grown surface is split along a band of
//    cells whose normals turn toward a neighbour's by more than an angle (a
//    band, so a corner whose cells turn by steps does not join the two
//    sides). Two pieces of a part meet at an inward fold too (a boss on a
//    plate, a rib, a flange), so a piece is cut away only where it hangs off
//    the rest: it meets the rest only at a fold, is smaller than the rest, and
//    ends in more open edge, still facing the way it faces at the fold, than
//    the fold it shares (a strip of table, a cloth, a sheet of flare, a clamp
//    the scan cut off; a flange's edge turns away, its underside unseen). The
//    one most clearly hanging off goes first, then all is weighed again. The
//    piece clicked is never cut away; what is left is what hangs together
//    with it. A piece whose surface turns round an axis (a bore's wall, a
//    boss's, a body's), however ragged its unseen end, is the part's and never
//    cut; a strip or a sheet does not turn so far. Nor is a piece curved both
//    ways that meets the rest at a soft fold (a person's shoulders off the
//    neck, a trigger in its guard): a strip or a sheet is flat or bent one
//    way, a block stood on the part meets it sharply. Should a piece of the part
//    go all the same, the press says how much goes, and a shift-click adds it
//    back. A click on a speck the rest does not hold to takes the piece whole.
// 3. The item's own rim given back: the cells next to it that step 1 left
//    out, two cells deep, so its edges are not shaved.
// 4. The strands off its open edges left out: on a cloud of millions the
//    cells are widened, and at that width a fringe of Revo Scan's strands
//    holds together as a surface does. K6's hair rule (filters.js), on the
//    item's sparse places only, takes them; each strand's first 1.5 mm stays,
//    and a fringe so thick it counts as surface.

import { eigen3, spacingOf } from './grid.js'
import { baseMask, pieceAt, scorePieces } from './clusters.js'
import { STRAND, strandPoints, usualCount } from './filters.js'

/** Cells this many points' spacings wide. */
const CELL_SPACINGS = 2.5
/** At most this many cells: past it they are made wider. */
const MOST_CELLS = 400000
/** A cell with fewer neighbours than this share of the median cell's (and fewer than CORE_LEAST) is a thread. */
const CORE_SHARE = 0.5
const CORE_LEAST = 4
/** Two cells fold inward where their normals are further apart than this, turned toward each other. */
const CREASE_DEG = 30
/** A cell is on an open edge where its neighbours, seen along its normal, leave a gap wider than this round it. */
const EDGE_GAP_DEG = 150
/** A piece beyond a crease of fewer cells than this goes with the item, whatever it is: noise in the normals. */
const SMALL_CELLS = 24
/** An open edge counts against a piece beyond a crease where it faces within this of the crease's way. */
const COS_SAME_WAY = Math.cos((45 * Math.PI) / 180)
/**
 * A piece beyond a crease whose surface turns this far round an axis (degrees), its normals near one plane (the least
 * of their scatter under WALL_LEAST of it), is a wall of the part, never cut away: the inside of 3aed2317's bore
 * turned 270°, d1b247ea's body 295°; the strips and sheets cut on the Revo scans at most 195°.
 */
const WALL_DEG = 240
const WALL_LEAST = 0.2
/**
 * A piece beyond a crease that meets the rest at a soft fold (the mean normals of FOLD_CELLS cells either side under
 * SOFT_FOLD_DEG apart) and is curved both ways (the least of its normals' scatter at least BODY_LEAST, and under
 * WALL_LEAST) is the item's own body, never cut away: a person's shoulders off the neck on 500c2269 and 9c1bf285 (folds
 * of 6–35°, scatter 0.026–0.112), a pistol's trigger in its guard on b33f7c38 (48°). A strip of table or a sheet of flare
 * is flat or bent one way (scatter under 0.025); a marker block on the part meets it at 62°.
 */
const SOFT_FOLD_DEG = 50
const FOLD_CELLS = 4
const BODY_LEAST = 0.025
/** The rim given back: this many cells out from the item. */
const RIM_CELLS = 2
/** A cell whose points' normals agree less than this (the length of their mean) holds both sides of a thin wall. */
const ONE_SIDE = 0.5
/**
 * A cell holding, with its neighbours, under this share of the item's median is a sparse place a strand may be in: on
 * the sink's whole cloud 99.98 % of the strand points the rule finds lie in such cells, 6.4 % of the piece (0.45: 99.8 %).
 */
const SPARSE_BLOCK = 0.5

/**
 * The item at a point: { mask (a byte a point, 1 for the item's), piece (the piece it was cut from, or −1), why:
 * { cells, cell (mm), core, median, segments, folds, cut: [{ cells, free, crease }], kept, strands } }. On the base, the
 * base, as the piece tool takes it; nowhere near a point, nothing. hair: false keeps the strands off its edges (step 4);
 * mostCells: the most cells before they are widened (tests make them wide, as on a cloud of millions). pieces, usual
 * (r → usualCount of the cloud) and cellsAs (a piece's number, how its cells are made → its cells): what was worked out
 * for another click on the cloud (selectkept.js).
 */
export function itemMask(cloud, point, { pieces = null, usual = null, cellsAs = (_, make) => make(), hair = true, mostCells = MOST_CELLS } = {}) {
  const n = cloud.count
  const P = cloud.positions
  const mask = new Uint8Array(n)
  const s = pieces ?? scorePieces(cloud)
  const reach = Math.max(5, 10 * s.spacing)
  const [k] = pieceAt(cloud, s.labels, [point], reach)
  if (k < 0) {
    // On the base: the base, as the piece tool takes it.
    if (s.base) {
      const [x, y, z] = point
      const b = s.base
      const h = b.normal[0] * (x - b.point[0]) + b.normal[1] * (y - b.point[1]) + b.normal[2] * (z - b.point[2])
      if (h <= b.tolerance * 3) mask.set(baseMask(cloud, b))
    }
    return { mask, piece: -1, why: { base: !!s.base } }
  }
  // The piece's points.
  let m = 0
  for (let i = 0; i < n; i++) if (s.labels[i] === k) m++
  const idx = new Uint32Array(m)
  for (let i = 0, j = 0; i < n; i++) if (s.labels[i] === k) idx[j++] = i
  const sp = s.spacing > 0 ? s.spacing : spacingOf(P, n)
  const cells = cellsAs(k, () => cellsOf(cloud, idx, Math.max(CELL_SPACINGS * sp, 0.05), mostCells))
  const C = cells.count
  const why = { cells: C, cell: +cells.h.toFixed(3) }
  if (C < 2 * SMALL_CELLS) {
    for (const i of idx) mask[i] = 1
    return { mask, piece: k, why: { ...why, small: true } }
  }
  const { start, list } = cells.adj
  // 1. Well-held surface: the cells with enough neighbours.
  const nb = new Int32Array(C)
  for (let c = 0; c < C; c++) nb[c] = start[c + 1] - start[c]
  const sorted = Int32Array.from(nb).sort()
  const median = sorted[sorted.length >> 1]
  const coreLeast = Math.max(CORE_LEAST, Math.floor(CORE_SHARE * median))
  const core = new Uint8Array(C)
  let cores = 0
  for (let c = 0; c < C; c++) if (nb[c] >= coreLeast) {
    core[c] = 1
    cores++
  }
  why.core = cores
  why.median = median
  // The cell clicked: the core cell nearest the point (any cell where none is near).
  const seed = nearestCell(cells, point, core) ?? nearestCell(cells, point, null)
  // The well-held surface the click is on.
  const grown = new Uint8Array(C)
  const queue = new Int32Array(C)
  let qh = 0
  let qt = 0
  const startAt = core[seed] ? seed : -1
  if (startAt >= 0) {
    grown[startAt] = 1
    queue[qt++] = startAt
  }
  while (qh < qt) {
    const c = queue[qh++]
    for (let t = start[c]; t < start[c + 1]; t++) {
      const o = list[t]
      if (!core[o] || grown[o]) continue
      grown[o] = 1
      queue[qt++] = o
    }
  }
  if (startAt < 0) {
    // Clicked on a thread itself: the piece, as the piece tool takes it.
    for (const i of idx) mask[i] = 1
    return { mask, piece: k, why: { ...why, thread: true } }
  }
  if (qt < 2 * SMALL_CELLS && cores >= 20 * qt) {
    // Clicked on a speck of surface the rest does not hold to (e5e35d26: 20 points of a disc of 180,000): the piece,
    // as the piece tool takes it, not the speck.
    for (const i of idx) mask[i] = 1
    return { mask, piece: k, why: { ...why, island: qt } }
  }
  // 2. Folds inward: segments joined over every pair of grown cells that does not fold inward.
  const cosCrease = Math.cos((CREASE_DEG * Math.PI) / 180)
  const N = cells.normals
  const X = cells.centres
  const inward = (a, b) => {
    if (cells.twoSided[a] || cells.twoSided[b]) return false
    const d = N[3 * a] * N[3 * b] + N[3 * a + 1] * N[3 * b + 1] + N[3 * a + 2] * N[3 * b + 2]
    if (d >= cosCrease) return false
    // Turned toward each other: going from a to b, the normal turns back against the way gone.
    let t = 0
    for (let q = 0; q < 3; q++) t += (N[3 * b + q] - N[3 * a + q]) * (X[3 * b + q] - X[3 * a + q])
    return t < 0
  }
  const parent = new Int32Array(C)
  for (let c = 0; c < C; c++) parent[c] = c
  const find = (c) => {
    while (parent[c] !== c) {
      parent[c] = parent[parent[c]]
      c = parent[c]
    }
    return c
  }
  // The crease: every cell with a neighbour it folds inward against (a band a cell or two wide, so a corner whose
  // cells turn by steps, none of them past the angle, does not join the two sides).
  const crease = new Uint8Array(C)
  let folds = 0
  for (let c = 0; c < C; c++) {
    if (!grown[c]) continue
    for (let t = start[c]; t < start[c + 1]; t++) {
      const o = list[t]
      if (o <= c || !grown[o] || !inward(c, o)) continue
      crease[c] = crease[o] = 1
      folds++
    }
  }
  for (let c = 0; c < C; c++) {
    if (!grown[c] || crease[c]) continue
    for (let t = start[c]; t < start[c + 1]; t++) {
      const o = list[t]
      if (o <= c || !grown[o] || crease[o]) continue
      const a = find(c)
      const b = find(o)
      if (a !== b) parent[a] = b
    }
  }
  const seg = new Int32Array(C).fill(-1)
  const segSize = new Map()
  for (let c = 0; c < C; c++) {
    if (!grown[c] || crease[c]) continue
    seg[c] = find(c)
    segSize.set(seg[c], (segSize.get(seg[c]) ?? 0) + 1)
  }
  why.segments = segSize.size
  why.folds = folds
  // Each crease cell goes with the segment nearest it, through the crease (breadth first from every segment at once).
  const owner = Int32Array.from(seg)
  {
    let front = []
    for (let c = 0; c < C; c++) if (seg[c] >= 0) front.push(c)
    while (front.length) {
      const next = []
      for (const c of front) for (let t = start[c]; t < start[c + 1]; t++) {
        const o = list[t]
        if (!crease[o] || owner[o] >= 0) continue
        owner[o] = owner[c]
        next.push(o)
      }
      front = next
    }
  }
  // The cell clicked on the crease: the segment it went with.
  const seedSeg = owner[seed]
  if (seedSeg < 0) {
    for (const i of idx) mask[i] = 1
    return { mask, piece: k, why: { ...why, allCrease: true } }
  }
  // Each grown cell on an open edge: its grown neighbours, seen along its normal, leave a wide gap round it.
  const edge = openEdges(cells, grown)
  // How flat each segment is: the length of its cells' mean normal (1 all one way; a ring round a bore near 0).
  const flat = new Map()
  {
    const sum = new Map()
    for (let c = 0; c < C; c++) {
      const sc = owner[c]
      if (sc < 0 || cells.twoSided[c]) continue
      let r = sum.get(sc)
      if (!r) sum.set(sc, (r = [0, 0, 0, 0]))
      for (let q = 0; q < 3; q++) r[q] += N[3 * c + q]
      r[3]++
    }
    for (const [sc, r] of sum) flat.set(sc, Math.hypot(r[0], r[1], r[2]) / r[3])
  }
  const round = wrapsRound(cells, owner)
  const foldOf = softFolds(cells, owner)
  // The item: every segment to begin with; then, again and again, each segment that hangs off the rest is taken
  // away: one that meets the rest only at a crease, is smaller than the rest, and ends in more open edge (facing the
  // way it faces at the crease) than the crease it shares: a strip of table or turntable, a cloth, a sheet of flare,
  // a clamp the scan cut off. (A segment standing on the base the rest does not stand on is no sign: a part's own foot
  // beyond a crease stands there.) The segment clicked is never taken away; what is left is what still hangs together
  // with it.
  const inItem = new Set(segSize.keys())
  const cutOff = new Map()
  let total = 0
  for (const v of segSize.values()) total += v
  for (let changed = true; changed; ) {
    changed = false
    const meet = new Map()
    const atCrease = new Uint8Array(C)
    for (let c = 0; c < C; c++) {
      const sc = owner[c]
      if (sc < 0 || !inItem.has(sc)) continue
      for (let t = start[c]; t < start[c + 1]; t++) {
        const o = owner[list[t]]
        if (o >= 0 && o !== sc && inItem.has(o)) {
          atCrease[c] = 1
          break
        }
      }
      let r = meet.get(sc)
      if (!r) meet.set(sc, (r = { crease: 0, free: 0, face: [0, 0, 0] }))
      if (atCrease[c]) r.crease++
    }
    // The way each segment faces where it meets the rest: its own cells (off the crease) next to the meeting.
    for (let c = 0; c < C; c++) {
      if (!atCrease[c]) continue
      const r = meet.get(owner[c])
      for (let t = start[c]; t < start[c + 1]; t++) {
        const o = list[t]
        if (owner[o] !== owner[c] || crease[o] || cells.twoSided[o]) continue
        for (let q = 0; q < 3; q++) r.face[q] += N[3 * o + q]
      }
      if (!crease[c] && !cells.twoSided[c]) for (let q = 0; q < 3; q++) r.face[q] += N[3 * c + q]
    }
    for (const r of meet.values()) {
      const l = Math.hypot(...r.face)
      r.face = l > 0 ? r.face.map((v) => v / l) : null
    }
    for (let c = 0; c < C; c++) {
      if (!edge[c] || atCrease[c] || owner[c] < 0) continue
      const r = meet.get(owner[c])
      if (!r?.face) continue
      if (N[3 * c] * r.face[0] + N[3 * c + 1] * r.face[1] + N[3 * c + 2] * r.face[2] >= COS_SAME_WAY) r.free++
    }
    // The one most clearly hanging off goes first (the largest share of open edge to crease), then all is weighed again.
    let worst = -1
    let worstBy = 0
    let worstWhy = null
    for (const [sc, r] of meet) {
      if (sc === seedSeg || !r.crease) continue
      const size = segSize.get(sc) ?? 0
      if (size < SMALL_CELLS || size >= total - size) continue
      // A wall that turns round an axis (a bore's, a body's) is the part's, however it ends: a strip of table or a
      // sheet of flare does not turn so far, or turns every way at once.
      const w = round.get(sc)
      if (w && w.deg >= WALL_DEG && w.least < WALL_LEAST) continue
      const by = r.free / r.crease
      if (!(by > 1 && by > worstBy)) continue
      // A body curved both ways, met at a soft fold (shoulders off a neck, a trigger in its guard), is the item's own,
      // however it ends: a strip or a sheet is flat or bent one way, a block on the part meets it at a sharp fold.
      if (w && w.least >= BODY_LEAST && w.least < WALL_LEAST && foldOf(sc) < SOFT_FOLD_DEG) continue
      worst = sc
      worstBy = by
      worstWhy = { cells: size, free: r.free, crease: r.crease, flat: +(flat.get(sc) ?? 0).toFixed(3), round: w }
    }
    if (worst >= 0) {
      inItem.delete(worst)
      cutOff.set(worst, worstWhy)
      total -= worstWhy.cells
      changed = true
    }
  }
  // What still hangs together with the segment clicked.
  {
    const reach = new Set([seedSeg])
    for (let grew = true; grew; ) {
      grew = false
      for (let c = 0; c < C; c++) {
        const sc = owner[c]
        if (sc < 0 || !reach.has(sc)) continue
        for (let t = start[c]; t < start[c + 1]; t++) {
          const o = owner[list[t]]
          if (o >= 0 && inItem.has(o) && !reach.has(o)) {
            reach.add(o)
            grew = true
          }
        }
      }
    }
    for (const sc of [...inItem]) if (!reach.has(sc)) inItem.delete(sc)
  }
  why.kept = inItem.size
  why.cut = [...cutOff.values()]
  // 3. The item's cells, and its rim given back: cells not grown, within RIM_CELLS of it, and not of a piece cut off.
  const item = new Uint8Array(C)
  for (let c = 0; c < C; c++) if (owner[c] >= 0 && inItem.has(owner[c])) item[c] = 1
  let ring = []
  for (let c = 0; c < C; c++) if (item[c]) ring.push(c)
  for (let r = 0; r < RIM_CELLS; r++) {
    const next = []
    for (const c of ring) {
      for (let t = start[c]; t < start[c + 1]; t++) {
        const o = list[t]
        if (item[o] || grown[o]) continue
        item[o] = 1
        next.push(o)
      }
    }
    ring = next
  }
  for (let j = 0; j < m; j++) if (item[cells.of[j]]) mask[idx[j]] = 1
  // 4. The strands off its open edges left out (K6's hair rule).
  if (hair) why.strands = leaveStrands(cloud, idx, cells, item, mask, sp, usual)
  return { mask, piece: k, why }
}

/**
 * The strands that stand off the item's open edges taken out of its mask (CLEANUP.md K64; the rule is K6's hair,
 * filters.js strandPoints): on Revo Scan's fused clouds a fringe of them, a millimetre or two apart, holds together as
 * well as a surface at the cells' width, so the steps above keep it (59c08636, a sink: 91 % of the strands its whole
 * cloud holds). The rule over a whole cloud of 2 million points takes 8 s, so here it reads only the item's sparse
 * places: the cells holding, with their neighbours, under SPARSE_BLOCK of the item's median (a strand's 8 spacings
 * hold under 0.35 of the usual count), and the cloud's points within twice the rule's reach of them (all it counts
 * round them); the usual count the whole cloud's, as the rule takes it. Returns how many points it took out.
 */
function leaveStrands(cloud, idx, cells, item, mask, s, usualOf) {
  const P = cloud.positions
  const C = cells.count
  const m = idx.length
  const { start, list } = cells.adj
  // Each cell's count.
  const cnt = new Int32Array(C)
  for (let j = 0; j < m; j++) cnt[cells.of[j]]++
  // The sparse cells: the piece's, holding with their neighbours under SPARSE_BLOCK of the item's median. Those out of
  // the item too, so a strand whose end the steps above cut away is still as long as it is.
  const block = new Int32Array(C)
  const blocks = []
  for (let c = 0; c < C; c++) {
    let b = cnt[c]
    for (let t = start[c]; t < start[c + 1]; t++) b += cnt[list[t]]
    block[c] = b
    if (item[c]) blocks.push(b)
  }
  if (!blocks.length) return 0
  blocks.sort((a, b) => a - b)
  const least = SPARSE_BLOCK * blocks[blocks.length >> 1]
  const sparse = new Uint8Array(C)
  let any = 0
  for (let c = 0; c < C; c++) if (block[c] < least) {
    sparse[c] = 1
    any += item[c]
  }
  if (!any) return 0
  const reach = STRAND.reach * s
  // The usual count, the whole cloud's as the rule takes it: the piece's alone, 3–7 % higher on the Revo samples, tipped
  // sparsely scanned patches of d7802840 and fac429a2 into strands.
  const usual = usualOf ? usualOf(reach) : usualCount(cloud, reach)
  if (!(usual > 0)) return 0
  // The rule read where the sparse cells are, as over the whole cloud: in the boxes of a coarse grid 2 reach wide that
  // hold a point of a sparse cell, every point of the cloud may be a strand, the piece's or not (on ec3c6def a line of
  // points in a sparsely scanned patch, beside another piece, read as a strand when only the piece's sparse points
  // could be found: the patch's own points, the other piece's too, make it a patch to the whole rule). Every point in
  // those boxes and the boxes about them is counted (all within twice the reach of the first).
  const n = cloud.count
  const W = 2 * reach
  const K = 2 ** 17
  const box = (v) => Math.floor(v / W) + K / 2
  const keyAt = (i) => (box(P[3 * i]) * K + box(P[3 * i + 1])) * K + box(P[3 * i + 2])
  const inner = new Set()
  const outer = new Set()
  for (let j = 0; j < m; j++) {
    if (!sparse[cells.of[j]]) continue
    const i = idx[j]
    const bx = box(P[3 * i])
    const by = box(P[3 * i + 1])
    const bz = box(P[3 * i + 2])
    const key = (bx * K + by) * K + bz
    if (inner.has(key)) continue
    inner.add(key)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) outer.add(((bx + dx) * K + by + dy) * K + bz + dz)
  }
  let k = 0
  for (let i = 0; i < n; i++) if (outer.has(keyAt(i))) k++
  const sub = new Int32Array(k)
  const positions = new Float32Array(3 * k)
  const only = new Uint8Array(k)
  k = 0
  for (let i = 0; i < n; i++) {
    const key = keyAt(i)
    if (!outer.has(key)) continue
    sub[k] = i
    for (let a = 0; a < 3; a++) positions[3 * k + a] = P[3 * i + a]
    only[k] = inner.has(key) ? 1 : 0
    k++
  }
  const r = strandPoints({ count: k, positions }, { spacing: s, usual, only })
  let out = 0
  for (let t = 0; t < k; t++) if (r.mask[t] && mask[sub[t]]) {
    mask[sub[t]] = 0
    out++
  }
  return out
}

/**
 * The piece's points in cells h wide (widened until there are at most `most`): { count, h, of (each of the
 * piece's points' cell), centres, normals (unit, toward the scanner where the cloud has normals), twoSided, adj: {
 * start, list } (the occupied cells among each cell's 26) }.
 */
function cellsOf(cloud, idx, h0, most) {
  const P = cloud.positions
  const Nm = cloud.normals
  const m = idx.length
  let h = h0
  let lo = [Infinity, Infinity, Infinity]
  for (const i of idx) for (let a = 0; a < 3; a++) lo[a] = Math.min(lo[a], P[3 * i + a])
  lo = lo.map((v) => v - 1e-6)
  let span = 0
  for (const i of idx) for (let a = 0; a < 3; a++) span = Math.max(span, P[3 * i + a] - lo[a])
  const OFF = 2 ** 16
  const W = 2 ** 17
  const key = (x, y, z) => (x * W + y) * W + z
  let map
  let of
  for (;;) {
    map = new Map()
    of = new Int32Array(m)
    for (let j = 0; j < m; j++) {
      const i = idx[j]
      const x = Math.floor((P[3 * i] - lo[0]) / h)
      const y = Math.floor((P[3 * i + 1] - lo[1]) / h)
      const z = Math.floor((P[3 * i + 2] - lo[2]) / h)
      const kk = key(x, y, z)
      let c = map.get(kk)
      if (c === undefined) map.set(kk, (c = map.size))
      of[j] = c
      if (map.size > most) break
    }
    if (map.size <= most && span / h < OFF) break
    h *= 1.4
  }
  const C = map.size
  const centres = new Float64Array(3 * C)
  const nsum = new Float64Array(3 * C)
  const count = new Int32Array(C)
  for (let j = 0; j < m; j++) {
    const i = idx[j]
    const c = of[j]
    count[c]++
    for (let a = 0; a < 3; a++) {
      centres[3 * c + a] += P[3 * i + a]
      if (Nm) nsum[3 * c + a] += Nm[3 * i + a]
    }
  }
  for (let c = 0; c < C; c++) for (let a = 0; a < 3; a++) centres[3 * c + a] /= count[c]
  // Each cell's neighbours: the occupied cells among its 26.
  const cellKey = new Float64Array(C)
  for (const [kk, c] of map) cellKey[c] = kk
  const starts = new Int32Array(C + 1)
  const tmp = []
  for (let c = 0; c < C; c++) {
    const kk = cellKey[c]
    const z = kk % W
    const y = ((kk - z) / W) % W
    const x = Math.round((kk - z - y * W) / (W * W))
    starts[c] = tmp.length
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy && !dz) continue
      const o = map.get(key(x + dx, y + dy, z + dz))
      if (o !== undefined) tmp.push(o)
    }
  }
  starts[C] = tmp.length
  const list = Int32Array.from(tmp)
  // Normals: the points' own, averaged (a cell whose points face both ways is two-sided); else fitted to the cells
  // round each and turned to face away from the piece's middle.
  const normals = new Float64Array(3 * C)
  const twoSided = new Uint8Array(C)
  if (Nm) {
    for (let c = 0; c < C; c++) {
      const l = Math.hypot(nsum[3 * c], nsum[3 * c + 1], nsum[3 * c + 2])
      if (l < ONE_SIDE * count[c] || l === 0) twoSided[c] = 1
      for (let a = 0; a < 3; a++) normals[3 * c + a] = l > 0 ? nsum[3 * c + a] / l : 0
    }
  } else fitNormals(centres, C, starts, list, normals, twoSided)
  return { count: C, h, of, centres, normals, twoSided, adj: { start: starts, list } }
}

/**
 * Normals for cells from clouds without them: a plane fitted to each cell and its neighbours, then turned to agree
 * with its neighbours outward from the cell nearest the piece's highest point (spread through the neighbours, the
 * least-turned first), and all of them turned so most face away from the piece's middle.
 */
function fitNormals(X, C, start, list, normals, twoSided) {
  for (let c = 0; c < C; c++) {
    const cov = [0, 0, 0, 0, 0, 0]
    let mx = X[3 * c]
    let my = X[3 * c + 1]
    let mz = X[3 * c + 2]
    let k = 1
    for (let t = start[c]; t < start[c + 1]; t++) {
      const o = list[t]
      mx += X[3 * o]
      my += X[3 * o + 1]
      mz += X[3 * o + 2]
      k++
    }
    mx /= k
    my /= k
    mz /= k
    const add = (o) => {
      const dx = X[3 * o] - mx
      const dy = X[3 * o + 1] - my
      const dz = X[3 * o + 2] - mz
      cov[0] += dx * dx
      cov[1] += dx * dy
      cov[2] += dx * dz
      cov[3] += dy * dy
      cov[4] += dy * dz
      cov[5] += dz * dz
    }
    add(c)
    for (let t = start[c]; t < start[c + 1]; t++) add(list[t])
    if (k < 4) {
      twoSided[c] = 1
      normals[3 * c + 2] = 1
      continue
    }
    const { vectors } = eigen3(cov)
    for (let a = 0; a < 3; a++) normals[3 * c + a] = vectors[0][a]
  }
  // Turned to agree, cell to cell, from the highest cell.
  let top = 0
  for (let c = 1; c < C; c++) if (X[3 * c + 2] > X[3 * top + 2]) top = c
  if (normals[3 * top + 2] < 0) for (let a = 0; a < 3; a++) normals[3 * top + a] *= -1
  const done = new Uint8Array(C)
  const stack = [top]
  done[top] = 1
  for (let s = 0; s < C; s++) {
    if (!done[s]) {
      done[s] = 1
      stack.push(s)
    }
    while (stack.length) {
      const c = stack.pop()
      for (let t = start[c]; t < start[c + 1]; t++) {
        const o = list[t]
        if (done[o]) continue
        done[o] = 1
        const d = normals[3 * c] * normals[3 * o] + normals[3 * c + 1] * normals[3 * o + 1] + normals[3 * c + 2] * normals[3 * o + 2]
        if (d < 0) for (let a = 0; a < 3; a++) normals[3 * o + a] *= -1
        stack.push(o)
      }
    }
  }
  // Most facing away from the middle.
  const mid = [0, 0, 0]
  for (let c = 0; c < C; c++) for (let a = 0; a < 3; a++) mid[a] += X[3 * c + a] / C
  let out = 0
  for (let c = 0; c < C; c++) out += Math.sign((X[3 * c] - mid[0]) * normals[3 * c] + (X[3 * c + 1] - mid[1]) * normals[3 * c + 1] + (X[3 * c + 2] - mid[2]) * normals[3 * c + 2])
  if (out < 0) for (let i = 0; i < 3 * C; i++) normals[i] *= -1
}

/**
 * How far round an axis each segment's surface turns (degrees, 0 to 360): its cells' normals seen along the axis they
 * most turn about (the least-spread way of their scatter), and the circle less its widest gap. A bore's or a boss's
 * wall turns most of the way round; a strip of table, a sheet of flare, a bent one, much less. Also the scatter's
 * least share (λ3 / Σλ): a dome's normals spread every way, a wall's lie in one plane. Map segment → { deg, least }.
 */
function wrapsRound(cells, owner) {
  const N = cells.normals
  const C = cells.count
  const cov = new Map()
  for (let c = 0; c < C; c++) {
    const sc = owner[c]
    if (sc < 0 || cells.twoSided[c]) continue
    let m = cov.get(sc)
    if (!m) cov.set(sc, (m = [0, 0, 0, 0, 0, 0, 0]))
    const x = N[3 * c]
    const y = N[3 * c + 1]
    const z = N[3 * c + 2]
    m[0] += x * x
    m[1] += x * y
    m[2] += x * z
    m[3] += y * y
    m[4] += y * z
    m[5] += z * z
    m[6]++
  }
  const axes = new Map()
  for (const [sc, m] of cov) {
    if (m[6] < 3) continue
    const { values, vectors } = eigen3(m.slice(0, 6))
    const sum = values[0] + values[1] + values[2]
    axes.set(sc, { a: vectors[0], least: sum > 0 ? values[0] / sum : 1, bins: new Uint32Array(72), n: m[6] })
  }
  for (let c = 0; c < C; c++) {
    const r = axes.get(owner[c])
    if (!r || cells.twoSided[c]) continue
    const a = r.a
    const ref = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    let u = [a[1] * ref[2] - a[2] * ref[1], a[2] * ref[0] - a[0] * ref[2], a[0] * ref[1] - a[1] * ref[0]]
    const lu = Math.hypot(...u)
    u = u.map((v) => v / lu)
    const v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]]
    const x = N[3 * c] * u[0] + N[3 * c + 1] * u[1] + N[3 * c + 2] * u[2]
    const y = N[3 * c] * v[0] + N[3 * c + 1] * v[1] + N[3 * c + 2] * v[2]
    if (Math.hypot(x, y) < 0.3) continue
    const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    r.bins[Math.min(71, Math.floor(deg / 5))]++
  }
  const out = new Map()
  for (const [sc, r] of axes) {
    // The widest run of empty bins, round the circle.
    let widest = 0
    let run = 0
    for (let i = 0; i < 144; i++) {
      if (r.bins[i % 72] >= Math.max(2, 0.005 * r.n)) run = 0
      else widest = Math.max(widest, Math.min(72, ++run))
    }
    out.set(sc, { deg: 360 - 5 * widest, least: +r.least.toFixed(3) })
  }
  return out
}

/**
 * How sharply each segment folds against the rest where they meet (degrees): the mean normal of its own cells within
 * FOLD_CELLS of the meeting against the mean normal of the others' cells within FOLD_CELLS of it. The crease the
 * segments were split along is a turn of over CREASE_DEG between neighbouring cells, which noise in the normals of a
 * doubled or ragged surface makes too; over a few cells a table meeting a part still turns 45–90°, a body's soft fold
 * much less. Returns a function segment → degrees, each worked out once when first asked.
 */
function softFolds(cells, owner) {
  const { start, list } = cells.adj
  const N = cells.normals
  const C = cells.count
  // Each segment's cells, grouped once.
  const at = new Map()
  for (let c = 0; c < C; c++) {
    if (owner[c] < 0) continue
    let a = at.get(owner[c])
    if (!a) at.set(owner[c], (a = []))
    a.push(c)
  }
  const meanNear = (from, ok) => {
    const seen = new Set()
    let front = []
    for (const c of from) if (ok(c) && !seen.has(c)) {
      seen.add(c)
      front.push(c)
    }
    for (let d = 0; d < FOLD_CELLS; d++) {
      const next = []
      for (const c of front) for (let t = start[c]; t < start[c + 1]; t++) {
        const o = list[t]
        if (seen.has(o) || !ok(o)) continue
        seen.add(o)
        next.push(o)
      }
      front = next
    }
    const m = [0, 0, 0]
    for (const c of seen) if (!cells.twoSided[c]) for (let q = 0; q < 3; q++) m[q] += N[3 * c + q]
    const l = Math.hypot(m[0], m[1], m[2])
    return l > 0 ? m.map((v) => v / l) : null
  }
  const done = new Map()
  return (sc) => {
    if (done.has(sc)) return done.get(sc)
    const own = []
    const other = []
    for (const c of at.get(sc) ?? []) {
      let meets = false
      for (let t = start[c]; t < start[c + 1]; t++) {
        const o = list[t]
        if (owner[o] >= 0 && owner[o] !== sc) {
          meets = true
          other.push(o)
        }
      }
      if (meets) own.push(c)
    }
    const a = meanNear(own, (c) => owner[c] === sc)
    const b = meanNear(other, (c) => owner[c] >= 0 && owner[c] !== sc)
    const deg = a && b ? (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI : 180
    done.set(sc, deg)
    return deg
  }
}

/** The cell nearest a point, among those `among` marks (all where null), or null where none is. */
function nearestCell(cells, p, among) {
  let best = null
  let bd = Infinity
  const X = cells.centres
  for (let c = 0; c < cells.count; c++) {
    if (among && !among[c]) continue
    const d = (X[3 * c] - p[0]) ** 2 + (X[3 * c + 1] - p[1]) ** 2 + (X[3 * c + 2] - p[2]) ** 2
    if (d < bd) {
      bd = d
      best = c
    }
  }
  return best
}

/**
 * The grown cells on an open edge (a byte a cell): seen along the cell's normal, the directions to its grown
 * neighbours leave a gap wider than EDGE_GAP_DEG round it. A cell inside a surface has neighbours all round.
 */
function openEdges(cells, grown) {
  const { start, list } = cells.adj
  const X = cells.centres
  const N = cells.normals
  const C = cells.count
  const out = new Uint8Array(C)
  const gapRad = (EDGE_GAP_DEG * Math.PI) / 180
  const angles = []
  for (let c = 0; c < C; c++) {
    if (!grown[c]) continue
    const n = [N[3 * c], N[3 * c + 1], N[3 * c + 2]]
    if (!(Math.hypot(...n) > 0.5)) continue
    const ref = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    let u = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]]
    const lu = Math.hypot(...u)
    u = u.map((v) => v / lu)
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    angles.length = 0
    for (let t = start[c]; t < start[c + 1]; t++) {
      const o = list[t]
      if (!grown[o]) continue
      const d = [X[3 * o] - X[3 * c], X[3 * o + 1] - X[3 * c + 1], X[3 * o + 2] - X[3 * c + 2]]
      const a = Math.atan2(d[0] * v[0] + d[1] * v[1] + d[2] * v[2], d[0] * u[0] + d[1] * u[1] + d[2] * u[2])
      angles.push(a)
    }
    if (angles.length < 2) {
      out[c] = 1
      continue
    }
    angles.sort((a, b) => a - b)
    let gap = angles[0] + 2 * Math.PI - angles[angles.length - 1]
    for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1])
    if (gap > gapRad) out[c] = 1
  }
  return out
}
