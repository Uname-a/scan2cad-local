// SPDX-License-Identifier: AGPL-3.0-only
// A solid moulded or cast part made as it was drawn (ROADMAP A3): its walls
// lean, and small rounds run along its edges. A profile through it takes the
// lean and two of the rounds into its outline as one shape, in which neither
// is a number, and a cut that falls on a round draws the outline there, too
// small. Here the outline is taken where the walls run straight, clear of the
// rounds above and below, with its corners left sharp; stood up over its own
// height; leaned about the level it was cut at, by what the scan's walls show
// between the rounds; and its edges rounded last, read off the scan. Wall,
// draft and round are then each a number of its own in the tree.
//
// Each outline is one thing — the part's foot, a boss on it, a hollow sunk in
// it — followed from slab to slab between the part's flat levels for as long
// as it goes on by the walls' lean, and built once: cut up at each level, one
// wall is several, a hundredth of a millimetre apart, with an edge between
// them that no round runs over. What is solid is joined, what is hollow cut.
//
// It is one more candidate among the route's (pipeline.js). A moulded cover
// is made by moulded.js, which stands what is on its roof by this too.

import { draftFeature, MAX_DEG, MIN_DEG } from './walldraft.js'
import { cornersOf, cutAway, cutOf, cutPolygons, off, onOtherWalls, outside, samePlace } from './sidenotch.js'
import { buildRounds, outlineCorners, readRounds, roundWords, sharpen } from './rounds.js'
import { wholeAnswer } from './spilled.js'
import { regionPicks } from './profile.js'

const AXES = ['x', 'y', 'z']
const ACROSS = ['YZ', 'XZ', 'XY']
const unit = (i) => [0, 1, 2].map((k) => (k === i ? 1 : 0))
const r3 = (v) => Math.round(v * 1000) / 1000
const tan = (deg) => Math.tan((deg * Math.PI) / 180)
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}

/** Fitting this much of the scan, %, no profile is tried beside it; under it, it is weighed against the best of them; under this much it is none. */
export const LEANING_FITS = 97
/** Nor lacks anything the scan has (profile.js missedFeatures): a notch or a bevel is less than 3 % of a part. */
export const standsAlone = (fit) => fit.withinT >= LEANING_FITS && !fit.missed
export const LEANING_LEAST = 60
/**
 * What rounding its edges may still bring it, % of the scan: further behind the best of the others than this, it is not
 * rounded. A block of 30 x 20 x 12 mm, R3 all round, has 46 % of its skin on its rounds more than 0.1 mm off a sharp corner.
 */
const ROUNDS_BRING = 46
/** Points it must fit better by than a moulded shell or a revolve, to be kept over that: a wall, a diameter and a length are numbers there. */
const OVER = 5
export const fitsOver = (leaning, other) => leaning >= other + OVER
/** Whether a part that reads as turned is one: its revolve lacks nothing the scan has, and fits it so well that nothing can fit better by so much. A moulded disc with a boss off its middle reads as turned too. */
export const isTurned = (tried) => tried.some((t) => t.axis === 'turned' && !t.missed && !fitsOver(100, t.withinT))
/**
 * Whether another solid stands before this one: a revolve, or one that has what this lacks, wherever this does not fit
 * clearly better; any other where it fits better at all. leaning, other: { withinT, missed }, turned: the other is a
 * revolve or has one in it — but a revolve that lacks what this has is as any other.
 */
export function standsBefore(leaning, other, { turned = false } = {}) {
  const clearly = leaning.missed && !other.missed ? true : turned && !(other.missed && !leaning.missed)
  return clearly ? !fitsOver(leaning.withinT, other.withinT) : leaning.withinT < other.withinT
}
/**
 * The time all of it may take, ms, and one outline's fit, s. A part it was made for is built in ten to forty seconds; one
 * of hundreds of pieces is not, and is let go: past its time before its body stands it is taken off again, and past it
 * after, its edges yet sharp are left to the route's own rounds.
 */
export const BUDGET_MS = 120_000
const FIT_S = 30
/** The clock of one making: over() once its time is up. */
export const clockOf = (budgetMs = BUDGET_MS, now = () => performance.now()) => {
  const until = now() + budgetMs
  return { over: () => now() > until }
}
/** The walls that lean are this share of the area of all those along the pull, on so many patches at least. */
const LEANING_SHARE = 0.5
const LEANING_PATCHES = 3
/** Outlines followed at most: more is no part to be drawn so. */
const MOST = 24
/** An outline under this, mm², is a speck of the scan. */
const SPECK = 2
/** Bins of a slab's height; a height is on a round where this many of its points lean, or this share of the most any has. */
const BINS = 40
const ON_ROUND = 5
const ON_ROUND_SHARE = 0.15
/** Two outlines are one, a slab apart, where they lie as far apart as the lean puts them: within this, mm, and this many degrees over the way between. */
const SAME_MM = 0.12
/** Further off than this, mm, over more than a hundredth of it, it is another outline: a notch in one wall begins or ends there. */
const NOTCH_MM = 0.4
const SAME_DEG = 0.5
/** A wall leans as its outline's others do within this, degrees, or as the scatter of its reading allows: one draft, as it was drawn. */
const ALIKE_DEG = 0.4
/** Two outlines' drafts within this of one another, degrees, are one: drawn at 2°, one reads 2° and the next 2.1°. */
const ONE_DRAFT = 0.15
/** A lean read no surer than this, degrees, says nothing of where an outline goes on. */
const UNSURE_DEG = 0.3
/** A flat wall this large, mm², says its own lean, or a smaller one read this surely, degrees (a part of a few millimetres has no larger), and a round one that goes further round than a corner does (half its angle); any other takes the others'. */
const OWN_AREA = 20
const OWN_DEG = 0.1
const QUARTER = 0.3 * Math.PI
/** Walls meeting at less than some 30° (a sine) are a corner's facets; an outline of more pieces than this is fitted once. */
const BENDS = 0.5
const INTRICATE = 40
/** Beside the middle of the straight band, an outline is cut at these shares of it. */
const OTHER_CUTS = [0.25, 0.75]
/** A round outline's points lie this near one circle, mm. */
const ROUND_MM = 0.15
/** A hollow is cut from this far past its mouth, mm. */
const PAST_MOUTH = 1
/** A ledge at a hollow's end is looked for this far in from its outline, mm, and is one along more than this share of it. */
const LEDGE_MM = 0.5
const LEDGE_SHARE = 0.05
/** Less than this past a cover's roof, mm, is its scatter or its dome, nothing standing on it. */
const STANDS = 0.5

/**
 * The heights of a slab clear of the rounds at its ends: the longest run of bins in which few of the scan's points lean as
 * a round's do. counts: profile.js leanBins' over lo to hi. The middle half of the slab where nothing is clear.
 */
export function straightBand(counts, lo, hi) {
  const n = counts?.length ?? 0
  const whole = [lo + (hi - lo) / 4, hi - (hi - lo) / 4]
  if (!n) return whole
  const [least, most] = [Math.min(...counts), Math.max(...counts)]
  const quiet = Math.max(ON_ROUND, least + ON_ROUND_SHARE * (most - least), 1.5 * median(counts.filter((c) => c <= (least + most) / 2)))
  let best = [0, 0]
  for (let a = 0; a < n; ) {
    let b = a
    while (b < n && counts[b] <= quiet) b++
    if (b - a > best[1] - best[0]) best = [a, b]
    a = b + 1
  }
  if (best[1] - best[0] < 2) return whole
  const at = (k) => lo + ((hi - lo) * k) / n
  return [at(best[0]), at(best[1])]
}

/** Twice a closed polygon's area, positive where it runs round to the left. */
const twice = (points) => points.reduce((a, p, i) => a + points.at(i - 1)[0] * p[1] - p[0] * points.at(i - 1)[1], 0)

/** A closed polygon's area, unsigned, and its middle. */
function polygon(points) {
  let [a, u, v] = [0, 0, 0]
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const c = points[j][0] * points[i][1] - points[i][0] * points[j][1]
    a += c / 2
    u += ((points[j][0] + points[i][0]) * c) / 6
    v += ((points[j][1] + points[i][1]) * c) / 6
  }
  return { area: Math.abs(a), middle: a ? [u / a, v / a] : points[0] }
}

/**
 * Whether there is material past the end of a hollow: closed there, it is no mouth to be cut out past. Asked just inside its
 * own outline all round, not at its middle: under a wide pocket a narrower one goes on, and the ledge round it is solid.
 * What stands in its mouth closes it too: cut out past it, the foot of that would go with it. So does a rib across it, with
 * a hollow either side: its top would go.
 * outlines: the next slab's.
 */
export function closedBy(hollow, outlines) {
  const ps = hollow.points
  if (outlines.some((o) => o.depth % 2 === 0 && outside(o.points[0], ps) < 0)) return true
  if (outlines.filter((o) => o.depth % 2 === 1 && o.area < hollow.area && outside(o.middle, ps) < 0 && outside(o.points[0], ps) < LEDGE_MM).length > 1) return true
  const turn = twice(ps) > 0 ? 1 : -1
  const at = thinned(ps.map((p, k) => [p, ps[(k + 1) % ps.length]]), 80).flatMap(([a, b]) => {
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
    const len = Math.hypot(ex, ey)
    const p = [(a[0] + b[0]) / 2 - (ey / (len || 1)) * turn * LEDGE_MM, (a[1] + b[1]) / 2 + (ex / (len || 1)) * turn * LEDGE_MM]
    return len > 0 && outside(p, ps) < 0 ? [p] : []
  })
  if (!at.length) return outlines.filter((o) => outside(hollow.middle, o.points) < 0).length % 2 === 1
  return at.filter((p) => outlines.filter((o) => outside(p, o.points) < 0).length % 2 === 1).length > LEDGE_SHARE * at.length
}

/** At most so many of a chain's points, evenly. */
const thinned = (points, most = 120) => (points.length <= most ? points : Array.from({ length: most }, (_, k) => points[Math.floor((k * points.length) / most)]))

/**
 * The closed chains of one cut as outlines: [{ index, points, area, middle, depth }], depth how many of the others lie
 * round it — even is solid, odd a hollow in it.
 */
export function outlinesOf(chains, { least = SPECK } = {}) {
  const all = (chains ?? []).filter((c) => c.closed && c.points?.length > 5).map((c) => ({ index: c.index, points: c.points, ...polygon(c.points) })).filter((c) => c.area >= least)
  return all.map((c) => ({ ...c, depth: all.filter((o) => o !== c && o.area > c.area && outside(c.points[0], o.points) < 0).length }))
}

// ---- How a wall leans, read off the scan's points ----------------------------
// scan.draft goes by the points' normals, which noise bends all one way: 0.05 mm of it reads a 2° wall as 1.4°. Where
// the points lie, against how high they lie, does not: a line through the two, the points off it left out.

/** The walls' points looked at lie at most this far off the outline at its own level, mm, and as far as the largest lean carries them. */
const OFF_WALL = 0.3
/** A line's fewest points, and the most of an outline's looked at. */
const LEAN_POINTS = 30
const OUTLINE_POINTS = 6000
/** A wall's points face its way to within this (a cosine), and along the pull less than this. */
const FACES_IT = 0.8
const ALONG = 0.35

/** The lean of samples [[height, how far out]], degrees, positive where a wall draws in going up: { deg, sigmaDeg, n }, or null. */
export function leanOf(samples) {
  let use = samples
  let line = null
  for (let turn = 0; turn < 4; turn++) {
    if (use.length < LEAN_POINTS) return null
    const n = use.length
    const [mh, md] = [0, 1].map((k) => use.reduce((a, s) => a + s[k], 0) / n)
    let [hh, hd] = [0, 0]
    for (const [h, d] of use) (hh += (h - mh) ** 2), (hd += (h - mh) * (d - md))
    if (!(hh > 0)) return null
    const slope = hd / hh
    const off = ([h, d]) => Math.abs(d - md - slope * (h - mh))
    const spread = 1.483 * median(use.map(off))
    line = { slope, sigma: spread / Math.sqrt(hh), n }
    const near = samples.filter((s) => off(s) <= Math.max(3 * spread, 0.01))
    if (near.length === use.length) break
    use = near
  }
  const deg = (v) => (Math.atan(v) * 180) / Math.PI
  return { deg: -deg(line.slope), sigmaDeg: deg(line.sigma), n: line.n }
}

/** A cloud's points between two heights along an axis that face across it: each(height, [m, n], [nm, nn]). */
function sideways(cloud, axis, lo, hi, each) {
  const [m, n] = [0, 1, 2].filter((k) => k !== axis)
  const [P, N] = [cloud?.positions, cloud?.normals]
  if (!P || !N) return
  for (let k = 0; k < cloud.count; k++) {
    const h = P[3 * k + axis]
    if (h < lo || h > hi || Math.abs(N[3 * k + axis]) > ALONG) continue
    const len = Math.hypot(N[3 * k + m], N[3 * k + n]) || 1
    each(h, [P[3 * k + m], P[3 * k + n]], [N[3 * k + m] / len, N[3 * k + n] / len])
  }
}

/**
 * How each wall of a body stood up over an outline leans in the scan (in the scan's worker): walls [{ plane: { at, normal,
 * half } } | { round: { at, radius, out, toward, half } }], places and directions across the axis, half: half a wall's
 * width, mm, or half its angle; cut: the level it was drawn at; hollow: the body is what is cut, the scan's points facing
 * into it. Returns leanOf's answer for each.
 */
export function wallLeans(cloud, axis, walls, { lo, hi, cut, hollow = false }) {
  const samples = walls.map(() => [])
  const sign = hollow ? -1 : 1
  sideways(cloud, axis, lo, hi, (h, p, q) => {
    const reach = OFF_WALL + Math.abs(h - cut) * tan(MAX_DEG)
    for (const [k, w] of walls.entries()) {
      let d
      let out
      if (w.plane) {
        const { at, normal, half } = w.plane
        const v = [p[0] - at[0], p[1] - at[1]]
        if (Math.abs(v[1] * normal[0] - v[0] * normal[1]) > half) continue
        d = v[0] * normal[0] + v[1] * normal[1]
        out = normal
      } else {
        const { at, radius, out: way, toward, half } = w.round
        const v = [p[0] - at[0], p[1] - at[1]]
        const r = Math.hypot(...v) || 1
        if (toward && (v[0] * toward[0] + v[1] * toward[1]) / r < Math.cos(half)) continue
        d = (r - radius) * way
        out = [(v[0] / r) * way, (v[1] / r) * way]
      }
      if (Math.abs(d) <= reach && (q[0] * out[0] + q[1] * out[1]) * sign > FACES_IT) samples[k].push([h, d])
    }
  })
  return samples.map(leanOf)
}

/** How an outline's walls lean, all of them together (in the scan's worker): outlines [{ points, cut, lo, hi, hollow }]; leanOf's answer for each. */
export function outlineLeans(cloud, axis, outlines) {
  return outlines.map(({ points, cut, lo, hi, hollow }) => {
    const turn = twice(points) > 0 ? 1 : -1
    const found = []
    sideways(cloud, axis, lo, hi, (h, p, q) => found.push([h, p, q]))
    const samples = []
    for (const [h, p, q] of thinned(found, OUTLINE_POINTS)) {
      const o = off(p, points)
      const facing = (q[0] * o.edge[1] - q[1] * o.edge[0]) * turn * (hollow ? -1 : 1)
      if (Math.abs(o.d) <= OFF_WALL + Math.abs(h - cut) * tan(MAX_DEG) && facing > FACES_IT) samples.push([h, o.d])
    }
    return leanOf(samples)
  })
}

/**
 * Whether outline b, cut dz further along the pull, is outline a gone on by its walls' lean (deg, positive where it draws in
 * along the pull, as a solid does; a hollow opens, and leans the other way): the points of the one lie all round the
 * other as far off it as the lean puts them.
 */
export function goesOn(a, b, dz, deg) {
  // Solid goes on as solid, a hollow as a hollow: a boss taller than the pocket it stands in is one boss.
  if (a.depth % 2 !== b.depth % 2) return false
  const by = -dz * tan(deg)
  const within = SAME_MM + Math.abs(dz) * tan(SAME_DEG)
  // Both ways: one of two bosses that touch lies on the outline of the two, but not they on its.
  const on = (p, q, way) => {
    const at = thinned(p.points).map((x) => outside(x, q.points) - way * by)
    return Math.abs(median(at)) <= within && at.filter((d) => Math.abs(d) <= 2 * within).length >= 0.9 * at.length && at.filter((d) => Math.abs(d) > NOTCH_MM + within).length <= 0.01 * at.length
  }
  return on(b, a, 1) && on(a, b, -1)
}

/**
 * The outlines that are holes to be drilled after, over the slabs cut: holes [{ at: [u, v], radius }]. Not a hole that ends on
 * a floor: drilled, it would go past that (scanholes.js), and as a hollow it ends where the floor is.
 */
export function drilledAfter(cuts, holes) {
  const left = new Set()
  for (const h of holes) {
    const its = cuts.map((s) => s.outlines.find((o) => o.depth % 2 === 1 && Math.hypot(o.middle[0] - h.at[0], o.middle[1] - h.at[1]) < 0.3 && Math.abs(Math.sqrt(o.area / Math.PI) - h.radius) < 0.3))
    const solid = (s) => Boolean(s) && s.outlines.filter((o) => outside(h.at, o.points) < 0).length % 2 === 1
    const [first, last] = [its.findIndex(Boolean), its.findLastIndex(Boolean)]
    if (first >= 0 && !solid(cuts[first - 1]) && !solid(cuts[last + 1])) for (const o of its) if (o) left.add(o)
  }
  return left
}

/**
 * The outlines of a part's slabs followed up it: slabs [{ lo, hi, cut, band, outlines }], lowest first; leanAt(outline):
 * its walls' lean, null where its slab is too thin to say: then as they leaned below. Returns [{ depth, lo, hi, cut, slab, outline,
 * notches }], each cut where its walls run straight the furthest; notches: what is cut out of its side (sidenotch.js), each place
 * [{ lo, hi, cut, band, slab, outline, place }] over the slabs it goes through, notch false for none such looked for; depth: the deepest it lies in
 * any of its slabs, what lies in it deeper yet, so that built in that order nothing is cut or filled again.
 */
export function followed(slabs, leanAt = () => 0, { notch = true } = {}) {
  const out = []
  let open = []
  for (const [k, s] of slabs.entries()) {
    const now = []
    // The widest first: what lies round an outline is known before it.
    for (const o of [...s.outlines].sort((a, b) => b.area - a.area)) {
      const own = leanAt(o, s)
      const had = open.find((c) => !now.includes(c) && goesOn(c.last, o, s.cut - c.lastCut, own ?? c.lean ?? 0))
      const long = s.band[1] - s.band[0]
      const cut = !had && notch && o.depth % 2 === 0 ? sideCut(open.filter((c) => !now.includes(c)), o, s, own) : null
      if (cut) {
        const here = { lo: s.lo, hi: s.hi, cut: s.cut, band: s.band, slab: k, outline: o }
        const { c } = cut
        if (cut.part) {
          for (const place of cut.places) {
            const before = c.notches.find((x) => x.hi === s.lo && samePlace(x.place, place))
            if (before) before.hi = s.hi
            else c.notches.push({ ...here, place })
          }
          c.hi = s.hi
        } else {
          // Whole for the first time: what stood below it was cut away there.
          for (const place of cut.places) c.notches.push({ lo: c.lo, hi: c.hi, cut: c.cut, band: c.band, slab: c.slab, outline: c.outline, place })
          Object.assign(c, { ...here, lo: c.lo, long, last: o, lastCut: s.cut, lean: own ?? c.lean })
        }
        now.push(c)
      } else if (had) {
        Object.assign(had, { hi: s.hi, last: o, lastCut: s.cut, lean: own ?? had.lean })
        if (long > had.long) Object.assign(had, { long, cut: s.cut, band: s.band, slab: k, outline: o })
        now.push(had)
      } else {
        const c = { depth: o.depth, lo: s.lo, hi: s.hi, cut: s.cut, band: s.band, slab: k, outline: o, long, last: o, lastCut: s.cut, lean: own, within: [], notches: [] }
        out.push(c)
        now.push(c)
      }
    }
    for (const c of now) c.within.push(...now.filter((w) => w.last.depth === c.last.depth - 1 && outside(c.last.points[0], w.last.points) < 0))
    open = now
  }
  // Each as deep as what lies round it anywhere, and one more.
  for (let again = true, k = 0; again && k <= out.length; k++) {
    again = false
    for (const c of out) {
      const depth = Math.max(c.depth, ...c.within.map((w) => w.depth + 1))
      if (depth > c.depth) [c.depth, again] = [depth, true]
    }
  }
  return out.map(({ long, last, lastCut, lean, within, notches, ...c }) => ({ ...c, ...(notches.length ? { notches } : {}) }))
}

/** Of the outlines open below, the one an outline is a part of, something cut out of its side (part), or that is such a part of it; { c, part, places (cutAway's) } or null. */
function sideCut(open, o, s, own) {
  const alone = (whole, of) => of.filter((x) => x.depth % 2 === 0 && x !== whole && outside(x.middle, whole.points) < 0).length === 0
  for (const c of open) {
    if (c.last.depth !== o.depth) continue
    const dz = s.cut - c.lastCut
    const by = -dz * tan(own ?? c.lean ?? 0)
    const within = SAME_MM + Math.abs(dz) * tan(SAME_DEG)
    const part = o.area < c.last.area
    if (!part && c.notches.length) continue
    const [whole, others] = part ? [c.last, s.outlines.filter((x) => x !== o)] : [o, open.map((x) => x.last).filter((x) => x !== c.last)]
    const places = alone(whole, others) ? cutAway((part ? o : c.last).points, whole.points, part ? by : -by, within) : null
    if (places?.length) return { c, part, places }
  }
  return null
}

/**
 * The pull a part's walls lean along, most of them and on several sides, or null. read(pull): scan.draft's patches along
 * it. Returns { i, patches }.
 */
export async function pullOf(read) {
  let best = null
  for (const i of [2, 0, 1]) {
    const patches = (await read(unit(i))) ?? []
    const lean = patches.filter((p) => Math.abs(p.draftDeg) >= MIN_DEG && Math.abs(p.draftDeg) <= MAX_DEG)
    const area = (ps) => ps.reduce((n, p) => n + p.area, 0)
    if (lean.length < LEANING_PATCHES && !lean.some((p) => p.round)) continue
    if (area(lean) < LEANING_SHARE * area(patches) || area(lean) <= (best?.area ?? 0)) continue
    best = { i, patches, area: area(lean) }
  }
  return best && { i: best.i, patches: best.patches }
}

/**
 * A body's walls as wallLeans reads them, i the axis they stand along: faces, reverse.body.describe's, of an extrude not
 * yet drafted; height: how high it stands. Returns [{ face, wall }], its two ends left out.
 */
export function wallsOf(faces, i, height) {
  const [m, n] = [0, 1, 2].filter((k) => k !== i)
  const flat = (v) => [v[m], v[n]]
  return (faces ?? []).flatMap((face) => {
    if (!Array.isArray(face.centroid) || !(face.area > 0)) return []
    if (face.kind === 'plane') {
      if (!Array.isArray(face.normal) || Math.abs(face.normal[i]) > 0.02) return []
      return [{ face, wall: { plane: { at: flat(face.centroid), normal: flat(face.normal), half: face.area / height / 2 } } }]
    }
    if (face.kind !== 'cylinder' || !Array.isArray(face.center) || !(face.radius > 0)) return []
    const at = flat(face.center)
    const half = face.area / height / face.radius / 2
    const to = flat(face.centroid).map((v, k) => v - at[k])
    const len = Math.hypot(...to)
    return [{ face, wall: { round: { at, radius: face.radius, out: face.side === 'bore' ? -1 : 1, half, toward: half < 3 && len > 1e-6 ? to.map((v) => v / len) : null } } }]
  })
}

/**
 * The walls of one body and the lean each is given: walls, wallsOf's; leans, wallLeans' for them. One that leans as the
 * most of them do takes theirs, and so does one that does not say (OWN_AREA). Returns { deg (the most of them's), groups: [{ faces,
 * deg }] }, upright walls left out, or null where none leans.
 */
export function leansOf(walls, leans) {
  const read = walls.map(({ face }, k) => ({ face, own: (face.kind === 'plane' ? face.area >= OWN_AREA || leans?.[k]?.sigmaDeg <= OWN_DEG : walls[k].wall.round.half > QUARTER) && Math.abs(leans?.[k]?.deg) <= MAX_DEG ? leans[k] : null }))
  const said = read.filter((w) => w.own)
  if (!said.length) return null
  // The lean of the most of the walls, by their area: of those within the reach of one another, not a mean over all.
  const alike = (w, deg) => Math.abs(w.own.deg - deg) <= Math.max(ALIKE_DEG, 3 * w.own.sigmaDeg)
  const weight = (ws) => ws.reduce((n, w) => n + w.face.area, 0)
  const mean = (ws) => ws.reduce((n, w) => n + w.face.area * w.own.deg, 0) / weight(ws)
  let left = said
  const leaning = []
  while (left.length) {
    const pick = left.map((w) => left.filter((v) => alike(v, w.own.deg))).sort((a, b) => weight(b) - weight(a))[0]
    leaning.push({ ws: pick, deg: Math.round(mean(pick) * 10) / 10 })
    left = left.filter((w) => !pick.includes(w))
  }
  const groups = leaning.map(({ ws, deg }, k) => ({ faces: [...ws, ...(k ? [] : read.filter((w) => !w.own))].map((w) => w.face), deg })).filter((g) => Math.abs(g.deg) >= MIN_DEG)
  return groups.length ? { deg: leaning[0].deg, groups } : null
}

const ok = (r) => Boolean(r) && (r.json?.status ?? 'ok') === 'ok'

/**
 * The outlines of the scan between two levels along axis i: each slab between the part's flat faces there cut where its
 * walls run straight, its outlines followed from slab to slab (followed). holes: the scan's round holes, drilled after
 * and so left out. notch: followed's. clock: clockOf's. Returns [{ depth, lo, hi, cut, band, cuts (drawOutline's), round (circleOf's), middle, area, slabs }] or
 * null with nothing closed.
 */
async function readOutlines({ tryCall, scan, i, lo, hi, holes = [], name, notch, clock }) {
  const { slabs } = await scan.axisLevels(i, lo, hi, { holes, minShare: LEVEL_SHARE })
  const [m, n] = [0, 1, 2].filter((q) => q !== i)
  const cutAt = async (at, called) => {
    const sec = (await tryCall('section_cut', { across: ACROSS[i], offset: at, name: called }, { quiet: true }))?.json?.section
    const got = sec?.id ? wholeAnswer((await tryCall('section_get', { section: sec.id, space: 'world', limit: 6000 }, { quiet: true }))?.json) : null
    const chains = (got?.chains ?? []).map((c, q) => ({ index: c.index ?? q, closed: c.closed, points: (c.world ?? []).map((p) => [p[m], p[n]]) }))
    // An outline the scan leaves open is none this can follow.
    return chains.some((c) => c.closed) ? { section: sec.id, outlines: outlinesOf(chains) } : null
  }
  const cuts = []
  for (const [k, s] of (slabs.length ? slabs : [{ lo, hi }]).entries()) {
    const band = straightBand((await scan.leanBins(i, s.lo, s.hi, { bins: BINS }))?.counts, s.lo, s.hi)
    const cut = r3((band[0] + band[1]) / 2)
    if (clock.over()) return null
    const got = await cutAt(cut, `${name} ${k + 1}`)
    if (!got) return null
    cuts.push({ lo: s.lo, hi: s.hi, cut, band, section: got.section, outlines: got.outlines })
  }
  const left = drilledAfter(cuts, holes.filter((h) => Math.abs(h.dir?.[i] ?? 0) > 0.99).map((h) => ({ at: [h.start[m], h.start[n]], radius: h.radius })))
  for (const s of cuts) s.outlines = s.outlines.filter((o) => !left.has(o))
  const flat = cuts.flatMap((s) => s.outlines.map((o) => ({ o, s })))
  const leans = await scan.outlineLeans(i, flat.map(({ o, s }) => ({ points: thinned(o.points, 400), cut: s.cut, lo: s.band[0], hi: s.band[1], hollow: o.depth % 2 === 1 })))
  const said = (o) => leans[flat.findIndex((x) => x.o === o)]
  const out = followed(cuts, (o) => (said(o)?.sigmaDeg > UNSURE_DEG ? null : (said(o)?.deg ?? null)), { notch })
  // The same outline cut a little higher or lower in its straight band, each such cut made once.
  const others = new Map()
  const again = async (c, share) => {
    const at = r3(c.band[0] + share * (c.band[1] - c.band[0]))
    if (!others.has(at)) others.set(at, await cutAt(at, `${name} ${cuts.length + others.size + 1}`))
    const got = others.get(at)
    const lean = leans[flat.findIndex((x) => x.o === c.outline)]?.deg ?? 0
    const same = got?.outlines.find((o) => goesOn(c.outline, o, at - c.cut, lean))
    return same ? { section: got.section, chains: [same.index] } : null
  }
  if (!out.length) return null
  const drawn = (c) => {
    const { slab, notches: _, ...rest } = c
    const { outline } = c
    const first = { section: cuts[slab].section, chains: [outline.index] }
    return { ...rest, cuts: [async () => first, ...OTHER_CUTS.map((share) => () => again(c, share))], round: circleOf(outline.points, ROUND_MM), middle: outline.middle, area: outline.area, slabs: cuts }
  }
  // What is cut out of an outline's side lies one deeper than it.
  return out.flatMap((c) => {
    const of = drawn(c)
    const lean = said(c.outline)?.deg ?? 0
    return [of, ...(c.notches ?? []).map((x) => ({ ...drawn(x), depth: c.depth + 1, of, by: -(x.cut - c.cut) * tan(lean), round: null }))]
  })
}

/** What a fitted outline comes to with its corners sharp: how many pieces are left, and whether they are walls that meet at corners and nothing else, as a drawing has them. */
export function piecesLeft(listed) {
  const pieces = (listed?.sketch?.entities ?? []).filter((e) => !e.construction && !e.projected)
  const gone = new Set(outlineCorners(listed?.sketch).flatMap((c) => [c.arc, ...(c.rest ?? [])]))
  const left = pieces.filter((e) => !gone.has(e.id))
  const speck = (listed?.regions?.length ?? 0) > 1
  const round = left.length === 1 && left[0].kind === 'circle'
  const ways = left.map((e) => (e.kind === 'line' ? (Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]) * 180) / Math.PI : null))
  // In the order the loop runs, as the fit numbers them: a wall that bends a little from the last is a corner's facet.
  const square = ways.every((w, k) => w !== null && Math.abs(Math.sin(((w - ways.at(k - 1)) * Math.PI) / 180)) > BENDS)
  return { count: left.length + (speck ? 1 : 0), tidy: !speck && (!pieces.length || round || square) }
}

/**
 * An outline's sketch, fitted at the first of its cuts and, where that comes out with more than walls and corners, at the
 * others: a noisy scan's slivers fall elsewhere at each, and what is there at every one is the part's. The one with the
 * fewest pieces is kept. cuts: [async () => ({ section, chains }) or null]. Returns the sketch as listed, its corners
 * still as fitted, or null.
 */
export async function drawOutline({ tryCall, fitProfile, sketch, cuts, clock = clockOf() }) {
  let best = null
  for (const [k, cut] of cuts.entries()) {
    const c = await cut()
    const listed = c && (await fitProfile(sketch, c.section, { chains: c.chains, quiet: true, limitS: FIT_S }))
    if (!listed) {
      if (clock.over()) return null
      continue
    }
    const { count, tidy } = piecesLeft(listed)
    if (!best || count < best.count) best = { c, count, k }
    if (tidy || count > INTRICATE || clock.over() || (k === cuts.length - 1 && best.k === k)) return listed
    await tryCall('reverse_feature_remove', { feature: sketch, detail: 'none' }, { quiet: true })
  }
  return best && fitProfile(sketch, best.c.section, { chains: best.c.chains, quiet: true, limitS: FIT_S })
}

/** The circle through an outline's points where it is one, by least squares: { center, r }, or null. within: the most its points may lie off it, mm. */
export function circleOf(points, within) {
  const n = points.length
  if (n < 12) return null
  const [mx, my] = [0, 1].map((k) => points.reduce((a, p) => a + p[k], 0) / n)
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0]
  for (const p of points) {
    const [x, y] = [p[0] - mx, p[1] - my]
    const z = x * x + y * y
    ;[xx, xy, yy, xz, yz, zz] = [xx + x * x, xy + x * y, yy + y * y, xz + x * z, yz + y * z, zz + z]
  }
  const det = xx * yy - xy * xy
  if (!(Math.abs(det) > 1e-9)) return null
  const [a, b] = [(xz * yy - yz * xy) / det / 2, (yz * xx - xz * xy) / det / 2]
  const r = Math.sqrt(a * a + b * b + zz / n)
  const off = points.map((p) => Math.abs(Math.hypot(p[0] - mx - a, p[1] - my - b) - r)).sort((p, q) => p - q)
  // Told from a square with round corners by nearly all of its points, and by a small part of its own size.
  return off[Math.floor(0.95 * (n - 1))] <= Math.min(within, 0.04 * r) ? { center: [mx + a, my + b], r } : null
}

/** The one region an outline encloses, as an extrude picks it: the largest, where a noisy scan's fit crossed itself and left a speck beside it. */
export async function regionOf(tryCall, sketch, listed) {
  if (!(listed.regions?.length > 1)) return 'all'
  // As it is now, its corners sharp.
  const now = (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json?.regions
  const rs = now?.length ? now : listed.regions
  return rs.length < 2 ? 'all' : regionPicks(rs, [rs.reduce((a, r) => (r.area > a.area ? r : a)).key])
}

/** Faces of a body as they are after its other walls were leaned: each the nearest that looks the same way. */
export function sameFaces(faces, now) {
  const way = (f) => f.normal ?? [0, 0, 0]
  const far = (f, g) => Math.hypot(...f.centroid.map((v, k) => v - g.centroid[k]))
  return faces.flatMap((f) => now.filter((g) => g.kind === f.kind && Array.isArray(g.centroid) && way(f).reduce((n, v, k) => n + v * way(g)[k], f.normal ? 0 : 1) > 0.99).sort((a, b) => far(f, a) - far(f, b)).slice(0, 1))
}

/** A face so small a share of those that look along the pull is a level: a notch in a wall has a floor and a roof of a few mm². */
const LEVEL_SHARE = 0.001

/** What stands on the base and is as wide as this share of it, in area, is no boss: the part steps in or out there. */
const STEP_SHARE = 0.4

/** What an outline is, in the tree: the largest its base; else what stands on it or is sunk in it, numbered; on a cover's roof by names of their own beside the cover's bosses. */
function names(outlines, roof) {
  const base = roof ? null : outlines.filter((o) => o.depth === 0).sort((a, b) => b.area * (b.hi - b.lo) - a.area * (a.hi - a.lo))[0]
  const kinds = outlines.map((o) => (o === base ? 'base' : `${roof ? 'roof ' : ''}${o.of ? 'notch' : o.depth % 2 ? 'hollow' : base && o.depth === 0 && o.area >= STEP_SHARE * base.area ? 'step' : 'boss'}`))
  return kinds.map((kind, k) => (kinds.filter((x) => x === kind).length > 1 ? `${kind} ${kinds.slice(0, k + 1).filter((x) => x === kind).length}` : kind))
}

/**
 * The scan between two levels along axis i built so: one body, everything on it drafted and joined, its edges sharp yet.
 * fitProfile(sketch, sectionId, { chains }): the route's own sketch off a section (pipeline.js). body: the name it gets;
 * onto: the body these stand on, joined to it (a cover's, moulded.js). notch: what is cut out of an outline's side is cut
 * from the whole one (sidenotch.js), else a slab of its own; seen.notch is set where there is any. Returns { features, items: [{ name, sketch,
 * feature, lo, hi, o, sg, hollow, past, drafts: [{ feature, deg: [] }] }], sharpened } or null with nothing left behind.
 */
export async function buildOutlines({ tryCall, scan, i, lo, hi, holes = [], fitProfile, body, onto = null, notch = true, seen = {}, clock = clockOf() }) {
  const outlines = await readOutlines({ tryCall, scan, i, lo, hi, holes, name: `Outline ${body}`, notch, clock })
  if (!outlines || outlines.length > MOST || !outlines.some((o) => o.depth === 0)) return null
  seen.notch = outlines.some((o) => o.of)
  // The largest first: what stands on it, or is cut on below it, takes over its walls.
  outlines.sort((a, b) => a.depth - b.depth || b.area - a.area)
  const made = []
  const undo = async () => {
    for (const feature of [...made].reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    return null
  }
  const add = async (feature) => {
    const r = await tryCall('reverse_feature_add', { feature, detail: 'none' }, { quiet: true })
    if (ok(r)) return made.push(feature.name) && r
    if (Number.isFinite(r?.json?.id)) await tryCall('reverse_feature_remove', { feature: feature.name, detail: 'none' }, { quiet: true })
    return null
  }
  const drawRound = async ({ round, cut }, name) => {
    const center = [0, 0, 0]
    ;[0, 1, 2].filter((k) => k !== i).forEach((k, j) => (center[k] = r3(round.center[j])))
    center[i] = cut
    const r = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name, plane: { kind: 'world', axis: AXES[i], offset: cut }, sketch: { shapes: [{ kind: 'circle', center, world: true, radius: r3(round.r) }] } }, detail: 'none' }, { quiet: true })
    return ok(r) ? listedNow(name) : null
  }
  const listedNow = async (name) => (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json
  // What is cut out of a side: the outline there drawn to see where it leaves the whole one, and that much of it kept.
  const cutsAt = async (o, name) => {
    const there = await drawOutline({ tryCall, fitProfile, sketch: name, cuts: o.cuts, clock })
    if (!there) return null
    await sharpen(tryCall, name, outlineCorners(there.sketch))
    const corners = cornersOf({ ...(await listedNow(name)), frame: there.frame }, i)
    await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
    return cutPolygons({ corners, whole: corners && cornersOf({ ...(await listedNow(o.of.sketch)), frame: o.of.frame }, i), by: o.by, points: { part: o.outline.points, whole: o.of.outline.points } })
  }
  const drawPolygon = async (polygon, offset, name) => {
    const [m, n] = [0, 1, 2].filter((k) => k !== i)
    const points = polygon.map((p) => Object.assign([0, 0, 0], { [i]: offset, [m]: p[0], [n]: p[1] }))
    const r = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name, plane: { kind: 'world', axis: AXES[i], offset }, sketch: { shapes: [{ kind: 'polyline', closed: true, world: true, points }] } }, detail: 'none' }, { quiet: true })
    return ok(r) ? listedNow(name) : null
  }
  const cutsBy = new Map()
  const drawNotch = async (o, name) => {
    if (!cutsBy.has(o.outline)) cutsBy.set(o.outline, await cutsAt(o, name))
    const polygon = cutOf(cutsBy.get(o.outline), o.place)
    if (!polygon) return null
    return drawPolygon(polygon.map((p) => p.map(r3)), r3(o.cut), name)
  }
  // What it stands on, or stands on it, drawn already: its walls carried on to this one's height, where all lean alike.
  const beside = (o) =>
    items.flatMap((x) => {
      if (x.depth !== o.depth || !x.corners || x.upright || x.drafts.length > 1 || x.lo > o.hi + 1e-6 || o.lo > x.hi + 1e-6) return []
      return [{ sketch: x.sketch, corners: x.corners, by: -(r3(o.cut) - x.o) * tan(x.drafts[0]?.deg[0] ?? 0) }]
    })
  const called = names(outlines, Boolean(onto))
  const items = []
  const upright = new Set()
  const shared = new Set()
  let sharpened = 0
  const solidAt = (o, h, way) => {
    const next = o.slabs.find((s) => (way > 0 ? Math.abs(s.lo - h) < 1e-6 : Math.abs(s.hi - h) < 1e-6))
    return Boolean(next) && closedBy(o.outline, next.outlines)
  }
  for (const [k, o] of outlines.entries()) {
    if (clock.over()) return undo()
    // The base is the part: it has the body's own name.
    const [sketch, name] = [`Sketch ${called[k]}`, called[k] === 'base' ? body : `${called[k][0].toUpperCase()}${called[k].slice(1)}`]
    let listed = o.of ? await drawNotch(o, sketch) : o.round ? await drawRound(o, sketch) : await drawOutline({ tryCall, fitProfile, sketch, cuts: o.cuts, clock })
    if (!listed) return undo()
    made.push(sketch)
    if (!listed.regions?.length || !listed.frame) return undo()
    if (!o.round && !o.of) sharpened += await sharpen(tryCall, sketch, outlineCorners(listed.sketch))
    // Straight all round, its walls that are another's carried on are laid on them: apart by a thousandth they leave a sliver.
    let corners = o.round ? null : cornersOf({ ...(await listedNow(sketch)), frame: listed.frame }, i)
    const others = corners ? beside(o) : []
    const laid = corners && onOtherWalls(corners, others)
    if (laid) {
      await tryCall('reverse_feature_remove', { feature: sketch, detail: 'none' }, { quiet: true })
      listed = await drawPolygon(laid.corners, r3(o.cut), sketch)
      if (!listed?.regions?.length || !listed.frame) return undo()
      corners = laid.corners
      for (const name of [sketch, ...laid.on.map((k) => others[k].sketch)]) shared.add(name)
    }
    Object.assign(o, { sketch, frame: listed.frame })
    const at = listed.frame.origin[i]
    const sg = Math.sign(listed.frame.normal[i]) || 1
    const hollow = o.depth % 2 === 1
    const past = o.of ? [o.slabs[0].lo === o.lo ? PAST_MOUTH : 0, o.slabs.at(-1).hi === o.hi ? PAST_MOUTH : 0] : hollow ? [solidAt(o, o.lo, -1) ? 0 : PAST_MOUTH, solidAt(o, o.hi, 1) ? 0 : PAST_MOUTH] : [0, 0]
    const ends = [(o.lo - past[0] - at) * sg, (o.hi + past[1] - at) * sg].sort((a, b) => a - b).map(r3)
    if (!(await add({ kind: 'extrude', name, sketchId: sketch, regions: o.of ? 'all' : await regionOf(tryCall, sketch, listed), extent: { kind: 'distance', from: ends[0], to: ends[1] }, op: 'new' }))) return undo()
    // Its walls' lean read between the rounds of the slab it was cut in, not over them.
    const inset = 0.1 * (o.band[1] - o.band[0])
    const facesNow = async () => wholeAnswer((await tryCall('reverse_body_describe', { body: name, edges: false }, { quiet: true }))?.json)?.bodies?.flatMap((b) => b.faceList ?? []) ?? []
    const faces = await facesNow()
    // A base in several pieces (the engine names no one body then) is no part to be built so.
    if (name === body && !faces.length) return undo()
    const walls = wallsOf(faces, i, ends[1] - ends[0])
    const lean = leansOf(walls, await scan.wallLeans(i, walls.map((w) => w.wall), { lo: o.band[0] + inset, hi: o.band[1] - inset, cut: at, hollow }))
    const drafts = []
    let stands = false
    if (lean) {
      const had = items.flatMap((x) => x.drafts.flatMap((d) => d.deg.map(Math.abs)))
      for (const g of lean.groups) g.deg = Math.sign(g.deg) * (had.find((d) => Math.abs(d - Math.abs(g.deg)) < ONE_DRAFT) ?? Math.abs(g.deg))
      // Walls at another angle by a draft of their own, each its own number: the engine has a parameter for a draft's first alone.
      for (const [n, g] of lean.groups.entries()) {
        const feature = `Draft ${called[k]}${n ? ` ${n + 1}` : ''}`
        const walls = n ? sameFaces(g.faces, await facesNow()) : g.faces
        // Walls the kernel will not lean (two bosses that run into one another) are left upright, and said so.
        if (walls.length && (await add({ ...draftFeature({ body: name, i, at, turn: 1, groups: [{ ...g, faces: walls }] }), name: feature }))) drafts.push({ feature, deg: [g.deg] })
        else {
          upright.add(called[k])
          stands = true
        }
      }
    }
    items.push({ name, sketch, feature: name, lo: o.lo, hi: o.hi, o: at, sg, hollow, notch: Boolean(o.of), step: called[k].startsWith('step'), depth: o.depth, past, drafts, corners, upright: stands })
  }
  // The largest solid first, the rest joined to it; what is hollow cut; what stands in a hollow joined after.
  const base = onto ?? body
  for (const depth of [...new Set(items.map((x) => x.depth))].sort((a, b) => a - b)) {
    const these = items.filter((x) => x.depth === depth && x.name !== base)
    const tools = these.map((x) => x.name)
    if (!tools.length) continue
    const op = depth % 2 ? 'cut' : 'join'
    const name = `${onto ? (op === 'cut' ? 'Roof hollows cut' : 'Roof bosses joined') : op === 'cut' ? 'Hollows cut' : these.every((x) => x.step) ? 'Steps joined' : 'Bosses joined'}${depth > 1 ? ` ${depth}` : ''}`
    if (!(await add({ kind: 'boolean', name, op, body: base, tool: tools.length > 1 ? tools : tools[0] }))) return undo()
  }
  return { body: base, features: made, items, sharpened, upright: [...upright], shared: [...shared], i }
}

/**
 * The solid part whole: its outlines built so, its edges then rounded as the scan shows them, the larger rounds first (a
 * small one along the top runs over the corners rounded before it). bounds, score(): the scan's whole box, and the part's %
 * within ±T, for what stands on its ends; best: the best fit of the others so far. Returns buildOutlines' with { rounds, sharp (roundEdges'), words } or null.
 */
export async function buildLeaning({ tryCall, scan, ends, bounds = null, holes = [], fitProfile, body, taken = new Set(), score = null, best = 0, clock = clockOf(), log = () => {} }) {
  const read = async (pull) => (await tryCall('scan_draft', { pull, patches: 50, minArea: 5 }, { quiet: true }))?.json?.patches
  const pull = await pullOf(read)
  if (!pull) return null
  const { i } = pull
  const seen = {}
  const given = { seen, tryCall, scan, i, lo: ends[i].lo, hi: ends[i].hi, holes, fitProfile, body, clock }
  const sound = async () => ((await tryCall('reverse_body_check', { body }, { quiet: true }))?.json?.bodies ?? []).every((b) => b.ok !== false && (b.solids ?? 1) <= 1)
  const takeOff = async (features) => {
    for (const feature of [...features].reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    return null
  }
  // Something cut out of a side that straight lines do not make is tried once more as slabs of their own.
  const made = (await buildOutlines(given)) ?? (seen.notch && !clock.over() ? await buildOutlines({ ...given, notch: false }) : null)
  if (!made) {
    if (clock.over()) log('Moulded solid: not built in its time, left to the profiles')
    return null
  }
  const at = score && best > ROUNDS_BRING ? await score() : null
  if (at !== null && at < best - ROUNDS_BRING) {
    log(`Moulded solid: ${at}% of the scan before its edges are rounded, against ${best}%: left there`)
    return takeOff(made.features)
  }
  const { rounds, sharp } = await roundEdges({ tryCall, body: made.body, i, taken, clock, log })
  const all = { ...made, features: [...made.features, ...rounds.map((r) => r.feature)], rounds, sharp }
  // What stands out past an end face by less than the face's own reading takes in: letters a millimetre high, a foot.
  for (const [roofAt, endAt] of bounds && score ? [[ends[i].hi, bounds.max[i]], [ends[i].lo, bounds.min[i]]] : []) {
    if (Math.abs(endAt - roofAt) < STANDS || clock.over()) continue
    const on = await standOnRoof({ tryCall, scan, i, roofAt, endAt, holes, fitProfile, body: made.body, taken: new Set([...taken, ...all.features]), score, withinT: await score(), clock, log })
    if (on) for (const key of ['features', 'items', 'rounds', 'shared']) all[key] = [...all[key], ...on[key]]
  }
  // Two of its faces a hair apart, or a sliver: such a part takes no round and no change after, whatever it fits.
  if (!(await sound())) {
    log('Moulded solid: the engine finds it unsound (faces a hair apart, or slivers), left to the profiles')
    return takeOff(all.features)
  }
  return { ...all, words: leaningWords(all) }
}

/**
 * A body's edges rounded as the scan shows them, the largest radius first. A radius the kernel will not build on all its
 * edges at once is built level by level along the pull: one edge it cannot close costs no other level its round.
 * Returns { rounds, sharp }, sharp the largest radius read off an edge that stayed sharp, 0 for none.
 */
async function roundEdges({ tryCall, body, i, taken, skip, clock, log = () => {} }) {
  const found = await readRounds({ tryCall, body, ...(skip ? { skip } : {}) })
  const edges = [...found.one].sort((a, b) => b.radius - a.radius)
  const rounds = await buildRounds({ tryCall, body, running: found.running, one: [], taken, log })
  for (const radius of [...new Set(edges.map((e) => e.radius))]) {
    if (clock.over()) break
    const of = edges.filter((e) => e.radius === radius)
    const at = (e) => Math.round(e.mid[i] * 2) / 2
    const levels = [...new Set(of.map(at))]
    // Said once, and only where the levels one by one do no better.
    const said = []
    const whole = await buildRounds({ tryCall, body, running: [], one: of, taken, log: (m) => said.push(m) })
    if (whole.length || levels.length < 2) {
      said.forEach((m) => log(m))
      rounds.push(...whole)
    } else for (const l of levels) if (!clock.over()) rounds.push(...(await buildRounds({ tryCall, body, running: [], one: of.filter((e) => at(e) === l), taken, log })))
  }
  // As the rounds are named and built, to a hundredth.
  const built = (radius) => rounds.filter((r) => r.radius === Number(radius.toFixed(2))).reduce((n, r) => n + (r.edges ?? 0), 0)
  const sharp = Math.max(0, ...edges.map((e) => e.radius).filter((radius) => built(radius) < edges.filter((e) => e.radius === radius).length))
  return { rounds, sharp }
}

/**
 * What stands on a moulded cover's flat roof (moulded.js), between the roof and the part's end past it: built so and
 * joined to the cover once that is hollow, its own edges rounded. Kept where the part fits the scan better for it.
 * roofAt, endAt: the two levels along axis i; score(): the part's % within ±T; withinT: as it fits without. Returns
 * buildOutlines' with { rounds, withinT } or null with everything as it was.
 */
export async function standOnRoof({ tryCall, scan, i, roofAt, endAt, holes = [], fitProfile, body, taken = new Set(), score, withinT, clock = clockOf(), log = () => {} }) {
  const [lo, hi] = [roofAt, endAt].sort((a, b) => a - b)
  if (hi - lo < STANDS) return null
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return null
  const made = await buildOutlines({ tryCall, scan, i, lo, hi, holes, fitProfile, body, onto: body, clock })
  if (!made) return null
  const past = (p) => (p[i] - roofAt) * Math.sign(endAt - roofAt) > -0.05
  const { rounds } = await roundEdges({ tryCall, body, i, taken, skip: (p) => !past(p), clock, log })
  const now = await score()
  if (now > withinT) return { ...made, features: [...made.features, ...rounds.map((r) => r.feature)], rounds, withinT: now }
  await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
  return null
}

/** The part in words: "pulled along Z, drafted 2°: a base, 1 boss, 1 hollow; R1 ×12". */
export function leaningWords({ i, items, rounds = [], upright = [] }) {
  const degs = [...new Set(items.flatMap((x) => x.drafts.flatMap((d) => d.deg.map(Math.abs))))].sort((a, b) => a - b)
  const notches = items.filter((x) => x.notch).length
  const hollows = items.filter((x) => x.hollow).length - notches
  const steps = items.filter((x) => x.step).length
  const bosses = items.length - hollows - notches - steps - 1
  const parts = ['a base', steps ? `${steps} step${steps === 1 ? '' : 's'}` : '', bosses > 0 ? `${bosses} boss${bosses === 1 ? '' : 'es'}` : '', hollows ? `${hollows} hollow${hollows === 1 ? '' : 's'}` : '', notches ? `${notches} notch${notches === 1 ? '' : 'es'}` : ''].filter(Boolean)
  return `${degs.length ? 'pulled ' : ''}along ${AXES[i].toUpperCase()}${degs.length ? `, drafted ${degs.map((d) => `${d}°`).join(' and ')}` : ''}: ${parts.join(', ')}${rounds.length ? `; ${rounds.map(roundWords).join(', ')}` : ''}${upright.length ? `; walls that would not lean left upright (${upright.join(', ')})` : ''}`
}

/**
 * Its numbers to change on the results page: the levels its outlines run between and the drafts, one parameter for all the
 * walls drawn at one angle. (Its rounds and the sketches' sizes are given theirs with every part's, dimensions.js.)
 */
export function leaningParameters({ i, items }) {
  const axis = AXES[i]
  const parameters = []
  const updates = []
  const levels = []
  for (const h of items.flatMap((x) => [x.lo, x.hi]).sort((a, b) => a - b)) if (!levels.some((l) => Math.abs(l - h) < 1e-6)) levels.push(h)
  const level = (h) => `${axis}_level_${levels.findIndex((l) => Math.abs(l - h) < 1e-6) + 1}`
  for (const [k, h] of levels.entries()) parameters.push({ name: `${axis}_level_${k + 1}`, expression: String(Math.round(h * 100) / 100), comment: `The part's ${k === 0 ? 'low end' : k === levels.length - 1 ? 'high end' : 'level'} along ${axis.toUpperCase()}, read off the scan's faces` })
  for (const x of items) {
    const o = x.o < 0 ? `(${x.o})` : String(x.o)
    const lo = `${level(x.lo)}${x.past[0] ? ` - ${x.past[0]}` : ''}`
    const hi = `${level(x.hi)}${x.past[1] ? ` + ${x.past[1]}` : ''}`
    updates.push({ feature: x.feature, set: { exprs: x.sg >= 0 ? { 'extent.from': `${lo} - ${o}`, 'extent.to': `${hi} - ${o}` } : { 'extent.from': `${o} - (${hi})`, 'extent.to': `${o} - (${lo})` } } })
  }
  const degs = [...new Set(items.flatMap((x) => x.drafts.flatMap((d) => d.deg.map(Math.abs))))].sort((a, b) => a - b)
  const named = (deg) => (degs.length === 1 ? 'draft' : `draft_${degs.indexOf(Math.abs(deg)) + 1}`)
  for (const d of degs) parameters.push({ name: named(d), kind: 'angle', expression: String(d), comment: `The draft of the walls, ${d}°, read off the scan` })
  for (const d of items.flatMap((x) => x.drafts)) updates.push({ feature: d.feature, set: { exprs: { angleDeg: `${d.deg[0] < 0 ? '-' : ''}${named(d.deg[0])}` } } })
  return { parameters, updates }
}
