// SPDX-License-Identifier: AGPL-3.0-only
// Draft on a moulded or cast part's walls (ROADMAP A3): the built-in route
// extrudes each profile straight, so a side drafted 1.5° comes out upright,
// off the scan by up to its height × tan 1.5° at one end. Here, along each of
// X, Y and Z, the scan's walls are read for their lean (Banana Scan's
// scan.draft: patches of wall, each with the angle it leans off the pull);
// the part's flat walls lying on a leaning patch are drafted by Banana Scan's
// draft feature about a neutral plane at one end of the part, at the angle
// their patches read — the walls leaning one way (a cover's outside) at one
// angle, those leaning the other (its inside) at their own. Walls the scan
// shows upright, or too little of, are left as they are. The best pull and
// end is kept only where the part fits the scan clearly better: a part made
// with upright walls stays as it is.

import { wholeAnswer } from './spilled.js'

const AXES = ['x', 'y', 'z']
const UNIT = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** A wall leaned less than this is upright as far as a scan can tell; more than the most is no draft. */
export const MIN_DEG = 0.3
export const MAX_DEG = 10
/** What a draft must gain, in points of the scan within ±T, to be kept. */
export const GAIN = 0.5
/** The most walls tried one at a time when they will not all lean together. */
export const MAX_WALLS = 40

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}

/**
 * The part's flat walls along a pull that lie on a leaning patch of the scan,
 * with that patch's lean: faces, reverse.body.describe's faceList ({ kind,
 * normal, centroid, area, fingerprint }); patches, scan.draft's ({ draftDeg,
 * sigmaDeg, box, facing, round }). A wall is within 10° of square to the
 * pull, at least minArea mm², its middle inside a patch's box (pad mm round)
 * and facing the way the patch does. Returns [{ face, draftDeg }].
 */
export function leaningWalls(faces, patches, pull, { minArea = 4, withinDeg = 10, pad = 1 } = {}) {
  const s = Math.sin((withinDeg * Math.PI) / 180)
  const leaning = (patches ?? []).filter((p) => !p.round && Number.isFinite(p.draftDeg) && Math.abs(p.draftDeg) >= MIN_DEG && Math.abs(p.draftDeg) <= MAX_DEG && Array.isArray(p.facing) && p.box)
  const out = []
  for (const f of faces ?? []) {
    if (f.kind !== 'plane' || !Array.isArray(f.normal) || !Array.isArray(f.centroid) || !(f.area >= minArea)) continue
    if (Math.abs(dot(f.normal, pull)) > s) continue
    const inBox = (p) => f.centroid.every((v, k) => v >= p.box.min[k] - pad && v <= p.box.max[k] + pad)
    const on = leaning.filter((p) => inBox(p) && dot(p.facing, f.normal) > 0.9)
    if (!on.length) continue
    out.push({ face: f, draftDeg: median(on.map((p) => p.draftDeg)) })
  }
  return out
}

/**
 * The walls in at most two groups, each at one angle: those leaning along the
 * pull and those leaning against it, each group's angle the median of its
 * walls', a wall more than tol° from it left out. Returns [{ faces, deg }].
 */
export function draftGroups(walls, tol = 0.5) {
  const groups = []
  for (const sign of [1, -1]) {
    const mine = walls.filter((w) => Math.sign(w.draftDeg) === sign)
    if (!mine.length) continue
    const deg = median(mine.map((w) => w.draftDeg))
    const faces = mine.filter((w) => Math.abs(w.draftDeg - deg) <= tol).map((w) => w.face)
    if (faces.length) groups.push({ faces, deg: Math.round(deg * 10) / 10 })
  }
  return groups.sort((a, b) => b.faces.length - a.faces.length)
}

/**
 * The draft feature for groups of walls, about a neutral plane square to the
 * pull (axis i) at a level along it, its normal along the axis (turn 1) or
 * against it (turn −1). scan.draft's lean is positive where a wall faces
 * partly along the pull; the engine's is positive where a wall leans in going
 * away from the neutral plane along its normal — the same with turn 1.
 */
export function draftFeature({ body, i, at, turn = 1, groups }) {
  const n = UNIT[AXES[i]].map((v) => v * turn + 0)
  const point = [0, 0, 0]
  point[i] = Number(at.toFixed(4)) + 0
  const pick = (fs) => fs.map((f) => f.fingerprint ?? f.index)
  const [first, ...rest] = groups
  return {
    kind: 'draft',
    name: 'Draft',
    body,
    neutral: { kind: 'oriented', point, normal: n },
    faces: pick(first.faces),
    angleDeg: first.deg * turn + 0,
    ...(rest.length ? { groups: rest.map((g) => ({ faces: pick(g.faces), angleDeg: g.deg * turn + 0 })) } : {}),
  }
}

/**
 * Where a draft's neutral plane may lie along axis i: where the walls keep
 * their place. The route extrudes each profile from a section, so its upright
 * walls meet the scan at the section's level — the planes of the sketches
 * square to the axis (features: reverse.feature.list's) — or the part's
 * middle; a part drafted from an end has it at that end. Returns [{ at, turn,
 * where }], each level once.
 */
export function neutralLevels(features, i, ends) {
  const e = ends[i]
  const out = [{ at: (e.lo + e.hi) / 2, turn: 1, where: 'its middle' }]
  for (const f of features ?? []) {
    const fr = f.kind === 'sketch' ? f.frame : null
    if (!fr?.normal || !fr.origin || Math.abs(fr.normal[i]) < 0.999) continue
    const at = fr.origin[i]
    if (at > e.lo && at < e.hi) out.push({ at, turn: 1, where: `the plane of ${f.name}` })
  }
  out.push({ at: e.lo, turn: 1, where: 'its low end' }, { at: e.hi, turn: -1, where: 'its high end' })
  return out.filter((l, k) => out.findIndex((m) => Math.abs(m.at - l.at) < 0.05) === k)
}

/** A part that fits under this share of the scan is drafted in more than one of its makings before one is kept, % … */
export const DRAFT_PICK_BELOW = 90
/** … those within this many points of the best, at most so many of them. */
const DRAFT_PICK_WITHIN = 8
const DRAFT_PICK_MOST = 2

/**
 * Which of the part's makings to keep, where the scan leans its walls: upright, a moulded part's profile in one piece
 * fits a little worse than slabs of it, and drafts whole where the slabs' split walls cannot follow. options, the best
 * first: { kind, axes, withinT, label }; drafted(option): how it fits with its walls drafted, %, everything put back
 * after. The best as it is, or the one whose draft fits better by GAIN.
 */
export async function pickDrafted({ options, drafted, log = () => {} }) {
  const [first] = options
  if (!first || first.withinT >= DRAFT_PICK_BELOW) return first
  const others = options.slice(1).filter((o) => o.kind === 'single' && o.withinT >= first.withinT - DRAFT_PICK_WITHIN).slice(0, DRAFT_PICK_MOST)
  let best = { option: first, at: null }
  for (const option of others) {
    const at = await drafted(option)
    // The first's own is only worth its time where another gains by its draft.
    if (at < option.withinT + GAIN || at < first.withinT + GAIN) continue
    if (best.at === null) best = { option: first, at: await drafted(first) }
    if (at >= best.at + GAIN) best = { option, at }
  }
  if (best.option !== first) log(`${best.option.label} over ${first.label}: with its walls drafted it fits ${best.at}% of the scan, ${first.label} no better`)
  return best.option
}

/** A slab's wall that its lean moves by less than this share of T at its ends is left upright. */
const SLAB_MOVES = 0.25

/**
 * The same of a part made in slabs (pipeline.js buildLevels), whose walls run on past the levels: joined, such a wall is
 * several with a step between them, and none of them can lean without its neighbours. So each slab is drafted by itself
 * before the slabs are joined, about the level its outline was cut at, where it lies on the scan: a wall leans through
 * every slab at the one angle, and two slabs meet within the outlines' scatter where they stepped by the whole lean. A
 * slab whose walls will not all lean is tried a wall at a time, as above; one of several pieces is drafted a piece at a
 * time. slabs: [{ feature, lo, hi, o }], in the order
 * they were made, lowest first, o the level its outline lies at; i: the axis they are stacked along. Kept where the part gains GAIN points. Returns
 * { axis, slabs: [{ level, walls, deg }], left, withinT, was } or null.
 */
export async function draftSlabs({ tryCall, i, slabs, T, withinT, score, log = () => {} }) {
  const axis = AXES[i]
  const read = (await tryCall('scan_draft', { pull: UNIT[axis], patches: 30, minArea: 10 }, { quiet: true }))?.json
  if (!read?.patches?.some((p) => !p.round && Math.abs(p.draftDeg) >= MIN_DEG && Math.abs(p.draftDeg) <= MAX_DEG)) return null
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return null
  const back = async () => {
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    return null
  }
  // The part as it stood before the slabs were joined; what is added now stands there.
  if (!(await tryCall('reverse_feature_rollback', { after: slabs.at(-1).feature, detail: 'none' }, { quiet: true }))) return back()
  const made = []
  let left = 0
  // By the feature that made them: a slab of two outlines is two bodies, which no one name stands for.
  const all = (await tryCall('reverse_body_describe', { edges: false, where: { kind: 'plane' } }, { quiet: true }))?.json?.bodies ?? []
  const pieces = slabs.flatMap((slab, k) => all.filter((b) => b.faceList?.some((f) => f.madeBy?.name === slab.feature)).map((b, n) => ({ slab, k, n, body: b.id, faces: b.faceList })))
  for (const { slab, k, n: nth, body, faces } of pieces) {
    const reach = Math.max(slab.hi - slab.o, slab.o - slab.lo)
    const walls = leaningWalls(faces, read.patches, UNIT[axis]).filter((w) => reach * Math.tan((Math.abs(w.draftDeg) * Math.PI) / 180) >= SLAB_MOVES * T)
    const groups = draftGroups(walls)
    if (!groups.length) continue
    const name = `Draft level ${k + 1}${nth ? ` (${nth + 1})` : ''}`
    const build = async (gs) => {
      const r = await tryCall('reverse_feature_add', { feature: { ...draftFeature({ body, i, at: slab.o, turn: 1, groups: gs }), name }, detail: 'none' }, { quiet: true })
      if (r && (r.json?.status ?? 'ok') === 'ok') return true
      if (r) await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
      return false
    }
    let use = groups
    if (!(await build(use))) {
      const order = groups.flatMap((g, n) => g.faces.map((f) => ({ f, n }))).sort((a, b) => b.f.area - a.f.area).slice(0, MAX_WALLS)
      const chosen = groups.map(() => [])
      const withChosen = () => groups.map((g, n) => ({ ...g, faces: chosen[n] })).filter((g) => g.faces.length)
      let stands = false
      for (const { f, n } of order) {
        if (stands) await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
        chosen[n].push(f)
        stands = await build(withChosen())
        if (stands) continue
        chosen[n].pop()
        stands = withChosen().length > 0 && (await build(withChosen()))
      }
      use = withChosen()
    }
    const count = (gs) => gs.reduce((n, g) => n + g.faces.length, 0)
    left += count(groups) - count(use)
    if (!count(use)) continue
    const same = made.find((m) => m.level === k + 1)
    if (same) (same.walls += count(use), (same.deg = [...new Set([...same.deg, ...use.map((g) => g.deg)])]))
    else made.push({ level: k + 1, walls: count(use), deg: use.map((g) => g.deg) })
  }
  if (!made.length) return back()
  const rolled = (await tryCall('reverse_feature_rollback', { to: null, detail: 'none' }, { quiet: true }))?.json
  const now = rolled && !rolled.failed?.length ? await score() : -1
  if (now < withinT + GAIN) {
    if (now > 0) log(`The slabs' walls left upright: drafted as the scan leans them, the part fits it no better (${now}% against ${withinT}%)`)
    return back()
  }
  const walls = made.reduce((n, m) => n + m.walls, 0)
  log(`Drafted walls pulled along ${axis.toUpperCase()}, each slab by itself about the level its outline was cut at: ${walls} walls of ${made.length} slab${made.length === 1 ? '' : 's'}, ${[...new Set(made.flatMap((m) => m.deg))].map((d) => `${d}°`).join(' and ')}${left ? `; ${left} left upright` : ''} (${now}% within ±${T} mm, was ${withinT}%)`)
  return { axis, slabs: made, left, withinT: now, was: withinT }
}

/**
 * The part's walls drafted where the scan shows them leaned (above). ends:
 * the scan's face extents along X, Y, Z (profile.js faceExtents); score():
 * the part's % within ±T; withinT: as it fits now. Along each pull with
 * leaning walls: which of them can lean together (all, or one at a time, the
 * largest first, those that still build), then that draft about each neutral
 * level (neutralLevels), between checkpoints; the best kept where it gains at
 * least GAIN points. Returns { axis, where, groups: [{ walls, deg }], left,
 * withinT, was } or null.
 */
export async function draftWalls({ tryCall, body, ends, T, withinT, score, log = () => {} }) {
  const faces = (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'plane' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? [])
  if (!faces?.length) return null
  const features = wholeAnswer((await tryCall('reverse_feature_list', { detail: 'full' }, { quiet: true }))?.json)?.features ?? []
  const tried = []
  for (const [i, axis] of AXES.entries()) {
    const read = (await tryCall('scan_draft', { pull: UNIT[axis], patches: 30, minArea: 10 }, { quiet: true }))?.json
    const groups = draftGroups(leaningWalls(faces, read?.patches, UNIT[axis]))
    if (!groups.length) continue
    const levels = neutralLevels(features, i, ends)
    // One draft tried between checkpoints: whether it builds, and how the part then fits (scored where asked).
    const attempt = async (gs, level, scored) => {
      const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
      if (!mark) return null
      const r = await tryCall('reverse_feature_add', { feature: draftFeature({ body, i, at: level.at, turn: level.turn, groups: gs }), detail: 'none' }, { quiet: true })
      const ok = Boolean(r) && (r.json?.status ?? 'ok') === 'ok'
      const at = ok && scored ? await score() : -1
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      return { ok, at }
    }
    // A wall whose edges with its neighbours cannot follow the lean (a side split where two slabs meet) fails
    // the whole draft: the walls then taken one at a time, the largest first, each kept where it still builds.
    let use = groups
    const all = await attempt(use, levels[0], false)
    if (!all) return null
    if (!all.ok) {
      const order = groups
        .flatMap((g, k) => g.faces.map((f) => ({ f, k })))
        .sort((a, b) => b.f.area - a.f.area)
        .slice(0, MAX_WALLS)
      const chosen = groups.map(() => [])
      const withChosen = () => groups.map((g, k) => ({ ...g, faces: chosen[k] })).filter((g) => g.faces.length)
      for (const { f, k } of order) {
        chosen[k].push(f)
        if (!(await attempt(withChosen(), levels[0], false))?.ok) chosen[k].pop()
      }
      use = withChosen()
    }
    if (!use.length) continue
    const walls = groups.reduce((n, g) => n + g.faces.length, 0)
    const left = walls - use.reduce((n, g) => n + g.faces.length, 0)
    for (const level of levels) {
      const res = await attempt(use, level, true)
      if (!res) return null
      tried.push({ i, axis, level, groups: use, left, withinT: res.at })
    }
  }
  const best = tried.reduce((b, t) => (t.withinT > (b?.withinT ?? -1) ? t : b), null)
  if (!best || best.withinT < withinT + GAIN) {
    if (best?.withinT > 0) log(`Walls left as extruded: drafted as the scan leans them, the part fits it no better (${best.withinT}% at best, pulled along ${best.axis.toUpperCase()}, against ${withinT}%)`)
    return null
  }
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  const kept = await tryCall('reverse_feature_add', { feature: draftFeature({ body, i: best.i, at: best.level.at, turn: best.level.turn, groups: best.groups }), detail: 'none' }, { quiet: true })
  const now = kept && (kept.json?.status ?? 'ok') === 'ok' ? await score() : -1
  if (now < withinT + GAIN) {
    if (mark) await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    return null
  }
  const said = best.groups.map((g) => `${g.faces.length} at ${g.deg}°`).join(', ') + (best.left ? `; ${best.left} left upright, their edges with the walls beside them unable to follow` : '')
  log(`Drafted walls pulled along ${best.axis.toUpperCase()}, about a neutral plane at ${best.level.where}, as the scan leans them: ${said} (${now}% within ±${T} mm, was ${withinT}%)`)
  return { axis: best.axis, where: best.level.where, at: Number(best.level.at.toFixed(3)), groups: best.groups.map((g) => ({ walls: g.faces.length, deg: g.deg })), left: best.left, withinT: now, was: withinT }
}
