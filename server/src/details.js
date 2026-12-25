// SPDX-License-Identifier: AGPL-3.0-only
// The built-in route's finishing details, read off the scan as its rounds are:
// the chamfers on the edges its profiles left sharp, the threads on its round
// faces, and the holes that repeat in a pattern (a bolt circle, a row) —
// named in the report and the AI model's brief.
//
// Chamfers: Banana Scan reads the bevel across each sharp edge
// (reverse.body.fillet_read, shape "chamfer"), and an edge a round fits
// better is left to the rounds. Threads: each round face of the part read for
// a thread along its axis (reverse.thread.read), whose answer carries the
// feature for the standard size it matches. Each is a feature the person can
// change in the tree; one the kernel will not build is taken off.

import { addEdgeFeature, EDGE_LIMIT_S, limitedCall, putBack, SURFACE_LIMIT_S } from './rounds.js'
import { ROUTE_REACH } from './profile.js'
import { wholeAnswer } from './spilled.js'
import { solidInside } from './holeregions.js'
import { floorsAlong } from './scanholes.js'
import { cutEnds, PAST_END } from './through.js'

/** Thread reads on at most this many round faces: each reads thousands of scan points. */
export const THREAD_FACES = 12

/** Round faces a thread is looked for on, by radius, mm: M1.6 to M30 and their bores. */
const THREAD_RADII = [0.6, 16]

/**
 * The part's fit, % of the scan within ±T, from which squaring its short sides, leaning its walls and putting chamfers
 * on are worth their minutes (pipeline.js). Under it the part misses the scan, and there is little to read them off.
 * Measured on 24 December 2026: a freeform Revo mesh kept at 23.7 % spent most of 17 minutes on them and gained nothing;
 * from a broken gear kept at 40.9 % up, parts gain by them. None measured lies between, so the floor stands just over
 * the first. A part's rounds are not among them: a compressor kept at 17.8 % has five that the scan shows.
 */
export const FINISH_FROM = 25

/** Whether a part of this fit is worth those steps. */
export const worthFinishing = (withinT) => withinT >= FINISH_FROM

const r2 = (v) => Math.round(v * 100) / 100
// A direction to six places: to two, a pattern at an angle was built 0.48° off, 0.17 mm over 20 mm (AUDIT-2026-11-30 V12).
const r6 = (v) => Math.round(v * 1e6) / 1e6 + 0

/**
 * A chamfer's distance as built: the standard size the reading names (to the
 * half millimetre) where the scan agrees with it within its own spread, else
 * the reading to 0.05 mm.
 */
export function chamferSize(e) {
  const d = Number(e.distance ?? e.radius)
  if (!(d > 0)) return null
  const n = Number(e.nominal)
  const sigma = Number(e.sigma) || 0
  if (n > 0 && Math.abs(n - d) <= Math.max(0.05, 2 * sigma)) return n
  return Math.max(0.05, Math.round(d * 20) / 20)
}

/** The bevels the scan shows on the body's sharp edges: [{ mid, distance }]. */
export async function readBevels({ tryCall, body, skip = () => false, exclude = null }) {
  const read = await tryCall('reverse_body_fillet_read', { body, edges: [{ sharp: true, ...(exclude ? { exclude } : {}) }], shape: 'chamfer' }, { quiet: true })
  // An inside corner's bevel is a leaning wall's foot — a pocket's, drafted later (pockets.js) — and a chamfer there keeps it from being cut.
  return (read?.json?.edges ?? [])
    .filter((e) => e.chamfer && !e.inside && Array.isArray(e.mid) && !skip(e.mid))
    .map((e) => ({ mid: e.mid, distance: chamferSize(e) }))
    .filter((b) => b.distance)
}

/** A bevel must fit the scan better than the round read on its edge by this, points of the scan within ±T, to take its place. */
export const BEVEL_GAIN = 0.5

/**
 * A part's rounds and bevels, where the scan reads some edges as both: a round fits a bevel nearly as well, and rounds
 * go on first, so whether a bevelled edge came out a chamfer was down to the kernel refusing the round. Built rounds
 * first; where an edge read as a bevel was read as a round too, built again with the bevels' edges left to them, and
 * kept so where the part fits the scan better for it.
 * bevels: readBevels, before anything is built; run(skip): puts the rounds (none on an edge skip(mid) says) and then the
 * chamfers on, and resolves to { read: the rounds' edges' mids, rounds, chamfers, withinT, built: the features of both,
 * as they were asked for }. Returns run's answer.
 */
export async function roundsOrBevels({ tryCall, bevels, run, log = () => {} }) {
  const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-2
  const mark = bevels.length ? (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint : null
  const first = await run(() => false)
  if (!mark || !first.rounds.length) return first
  const both = bevels.filter((b) => first.read.some((m) => same(m, b.mid)))
  if (!both.length) return first
  const back = async () => Boolean(await tryCall('history_restore', { checkpoint: mark }, { quiet: true }))
  if (!(await back())) return first
  const second = await run((mid) => both.some((b) => same(b.mid, mid)))
  if (second.withinT >= first.withinT + BEVEL_GAIN) {
    log(`${both.length} edge${both.length === 1 ? '' : 's'} read as a round and as a bevel: bevelled, ${second.withinT}% of the scan within tolerance against ${first.withinT}%`)
    return second
  }
  // Rounds after all: undone, and put on as they were — only what built, not read and tried all over: on a part of
  // many edges that took as long as the first time (GPU.md GP19).
  if (!(await back())) return second
  if (first.built) {
    if (await putBack(tryCall, first.built)) {
      log(`${both.length} edge${both.length === 1 ? '' : 's'} read as a round and as a bevel: bevelled, the part fits the scan no better (${second.withinT}% against ${first.withinT}%), so the rounds and chamfers are put back as first built`)
      return first
    }
    await back()
  }
  return run(() => false)
}

/** Chamfers on the body's sharp edges where the scan shows a bevel: [{ distance, edges, feature }]. built: filled with the features that built, as they were asked for (rounds.js putBack). */
export async function chamferEdges({ tryCall, body, skip = () => false, exclude = null, built = [], log = () => {} }) {
  const groups = new Map()
  for (const { mid, distance } of await readBevels({ tryCall, body, skip, exclude })) {
    const key = distance.toFixed(2)
    if (!groups.has(key)) groups.set(key, [])
    // By a point on the edge: each chamfer renumbers the edges.
    groups.get(key).push({ through: { at: mid } })
  }
  const made = []
  for (const [d, edges] of groups) {
    const feature = `Chamfer C${Number(d)}`
    const asked = { kind: 'chamfer', name: feature, body, edges, distance: Number(d), skipFailing: true }
    const { answer: f, stopped } = await addEdgeFeature(tryCall, asked, { quiet: true })
    if (stopped) log(`Chamfer C${Number(d)} did not build within ${EDGE_LIMIT_S} s: left off`)
    if (!f) continue
    if ((f.json?.status ?? 'ok') !== 'ok') {
      await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
      log(`Chamfer C${Number(d)} would not build on the part: left off`)
      continue
    }
    built.push(asked)
    made.push({ distance: Number(d), edges: edges.length, feature })
  }
  if (made.length) log(`Added ${made.length} chamfer${made.length === 1 ? '' : 's'} read off the scan: ${made.map((c) => `C${c.distance} on ${c.edges} edge${c.edges === 1 ? '' : 's'}`).join(', ')}`)
  return made
}

/** A plain stretch at a thread's end is one this long, in pitches and in mm: shorter, it is the run-out. */
const PLAIN_PITCHES = 1.5
const PLAIN_MM = 1.5

/**
 * Where on a round face its thread runs, as the thread feature takes it ({ length, start }), or null for all of it: a
 * bolt's shank is plain under its head, a set screw's hole plain past its thread. Read off the radius along the axis
 * (reverse.thread.read's profile): at one height it runs through a whole tooth round the turn, so on the thread it is
 * the teeth's middle, and on a plain stretch the wall's own — a bolt's crests', a bore's crests' or roots'. A stretch
 * of neither — a chamfer, a taper — is left to the thread. One that starts part of the way up is in step with the
 * scan's by its phase (the reading's, which the feature carries); read none, that end is left to the thread: wound from
 * elsewhere, its teeth would lie across the scan's. Only where the face read is as long as
 * the run it was read along (its end cap is in the run too, and adds nothing to it).
 */
export function threadPart(read) {
  const pts = (read?.profile ?? []).filter((p) => Number.isFinite(p?.z) && Number.isFinite(p?.r)).sort((a, b) => a.z - b.z)
  const { pitch, depth, internal, threaded, radius } = read ?? {}
  const L = Number(read?.axis?.length)
  if (pts.length < 20 || !(pitch > 0) || !(depth > 0) || !Array.isArray(threaded) || !(L > 0) || (read.run && Math.abs(read.run.length - (read.face?.length ?? 0)) > 0.05)) return null
  const middle = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
  // The teeth's middle, read clear of the thread's ends.
  const core = pts.filter((p) => p.z > threaded[0] + pitch && p.z < threaded[1] - pitch)
  if (core.length < 8) return null
  const teeth = middle(core.map((p) => p.r))
  const walls = internal ? [radius?.low, radius?.high] : [radius?.high]
  const plain = pts.map((_, i) => {
    const r = middle(pts.slice(Math.max(0, i - 2), i + 3).map((p) => p.r))
    return Math.abs(r - teeth) > 0.3 * depth && walls.some((w) => Math.abs(r - w) < 0.2 * depth)
  })
  let a = 0
  while (a < plain.length && plain[a]) a++
  let b = plain.length
  while (b > a && plain[b - 1]) b--
  // Half way to the first point of the thread; an end not plain for long enough is the face's own.
  const least = Math.max(PLAIN_PITCHES * pitch, PLAIN_MM)
  let from = a > 0 && a < plain.length ? (pts[a - 1].z + pts[a].z) / 2 : -L / 2
  let to = b > 0 && b < plain.length ? (pts[b - 1].z + pts[b].z) / 2 : L / 2
  if (from + L / 2 < least) from = -L / 2
  if (L / 2 - to < least) to = L / 2
  const P = Number(read.suggested?.pitch) || pitch
  if (!Number.isFinite(read.feature?.phase)) from = -L / 2
  if ((from === -L / 2 && to === L / 2) || to - from < 2 * P) return null
  const r3d = (v) => Math.floor(v * 1000 + 1e-6) / 1000
  // The feature counts from the face's far end along its axis.
  const start = r3d(L / 2 - to)
  return { length: r3d(Math.min(to - from, L - start)), start }
}

/** How high a thread's teeth must stand, as a share of its form's depth, and how sure its hand or its helix must be. */
const TEETH_SHARE = 0.3
const HAND_SURE = 0.4
const HELIX_SURE = 0.5

/**
 * Whether a reading (reverse.thread.read) is a thread and not a round wall whose points happen to repeat: facets on a
 * scan with little noise repeat along any axis. A thread's teeth stand up (a bolt's read 96 % of its depth, the facets
 * of a part with none 5 to 18 %), and its points agree which way it turns or where its helix lies. A figure the reading
 * does not give is not held against it.
 */
export function threadSure({ contrast, basicDepth, handConfidence, phaseAgree }) {
  if (contrast > 0 && basicDepth > 0 && contrast < TEETH_SHARE * basicDepth) return false
  if (!Number.isFinite(handConfidence) && !Number.isFinite(phaseAgree)) return true
  return handConfidence >= HAND_SURE || phaseAgree >= HELIX_SURE
}

/** Threads on the body's round faces where the scan shows one at a standard size: [{ size, standard, face, internal, feature, at }]. had: those it has already. */
export async function cutThreads({ tryCall, body, had = [], log = () => {}, max = THREAD_FACES }) {
  const roundFaces = async () =>
    ((await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies ?? [])
      .flatMap((b) => b.faceList ?? [])
      .filter((f) => f.kind === 'cylinder' && f.radius >= THREAD_RADII[0] && f.radius <= THREAD_RADII[1] && Number.isInteger(f.index ?? f.face))
  // Every round face read first, while the faces are numbered as they stand: one thread per axis and size,
  // however many faces the part has along it (a bolt's shank cut into several by its sections).
  const found = []
  for (const f of (await roundFaces()).slice(0, max)) {
    // On a thread it has already, whatever its faces' own radius.
    if (had.some((x) => sameAxis({ ...x.at, radius: f.radius }, f))) continue
    if (found.some((x) => sameAxis(x.at, f))) continue
    const read = (await tryCall('reverse_thread_read', { axis: { kind: 'face', body, face: f.index ?? f.face }, standard: 'any', profile: true }, { quiet: true }))?.json
    // The form for printing is a choice for a part to print, never what a scanned thread is.
    if (!read?.feature || read.feature.standard === 'print45' || !threadSure(read)) continue
    found.push({ at: f, read })
  }
  const made = []
  for (const { at, read } of found) {
    // Each thread added renumbers the faces: the face found again by its axis and radius.
    const f = (await roundFaces()).find((x) => sameAxis(at, x))
    if (!f) continue
    const face = f.index ?? f.face
    const feature = { ...read.feature, face }
    const name = `Thread ${feature.size}${made.some((m) => m.size === feature.size) ? ` (${made.filter((m) => m.size === feature.size).length + 1})` : ''}`
    // Along the part of the face the scan shows it on; where that would not build, along all of it.
    let part = threadPart(read)
    let ok = false
    for (const over of part ? [part, null] : [null]) {
      part = over
      const f2 = await tryCall('reverse_feature_add', { feature: { ...feature, ...over, name, body }, detail: 'none' }, { quiet: true })
      if (!f2) continue
      ok = (f2.json?.status ?? 'ok') === 'ok'
      if (ok) break
      await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
      if (!over) log(`${name} would not build on the part: left off`)
    }
    if (!ok) continue
    made.push({ size: feature.size, standard: feature.standard, face, internal: read.internal === true, feature: name, at, ...(part ? { length: part.length } : {}) })
  }
  if (made.length) log(`Added ${made.length} thread${made.length === 1 ? '' : 's'} read off the scan: ${made.map((t) => `${t.size}${t.internal ? ' (bore)' : ''}${t.length ? `, ${t.length} mm of it` : ''}`).join(', ')}`)
  return made
}

/** Surfaces are tried beside profiles that fit less of the scan than this, %. */
const SURFACES_BELOW = 60
/**
 * They are kept where they fit more of it by this share of what the profiles fit over the route's reach: 10 points at 60 %.
 * 72f3b78a's do, 59.4 % against 48.7, and its part of surfaces is the better by every measure (CLEANUP.md K80).
 */
const SURFACES_GAIN = 1 / 4

/**
 * Whether surfaces over the whole scan are worth trying on a part whose profiles fit this much of it, %: { gain, budgetMs },
 * by how many points they have to fit more of it to be kept, and how long they may take in all; or null. Beyond the
 * route (profile.js ROUTE_REACH) any more will do and each call's own limit is enough. It was tried there alone, and a
 * capture whose surfaces fit 83 % was left at a profile's 22.2 % (CLEANUP.md K80). A part of profiles has sizes to
 * change, and its holes, walls and rounds still to come: there the surfaces have to win by more, the more it fits, so that
 * no point more or less at an edge decides it (none at 20 %), and they get the time of
 * one body (its layouts, then its build) and of the slabs together, 18 min: that capture's take 13 on a loaded machine.
 */
export function surfacesTry(withinT) {
  if (withinT < ROUTE_REACH) return { gain: 0, budgetMs: Infinity }
  return withinT < SURFACES_BELOW ? { gain: SURFACES_GAIN * (withinT - ROUTE_REACH), budgetMs: 2 * SURFACE_LIMIT_S * 1000 + SLAB_TIME_MS } : null
}

/**
 * One body over the whole scan that fits less of it than this, %, has the scan tried in slabs beside it, and what fits
 * better kept: slabs were made only where the whole did not close, and of one capture, which closes or not by how it
 * lies, the whole fits 74.7 % and its slabs 81.9 % (CLEANUP.md K80). Not where the whole is not to be kept over the
 * part's profiles: e529f51d's, 35.8 % against 39.6 %, had 14 minutes of slabs come to nothing.
 */
const SLABS_BELOW = 90

/**
 * A freeform part's surfaces: Banana Scan's patch network laid out by itself
 * over the whole scan (reverse.network.auto, evenly: a net of four-sided
 * patches of one size, a surface fitted to each and sewn).
 * Kept only where they close into a solid; else taken off. Returns {
 * body, feature, withinT, rms, cells } or { closed: false, why }. Each call
 * is given SURFACE_LIMIT_S, and all of them together budgetMs where the part
 * has profiles to fall back on: past it the engine stops the build and the
 * body is taken off, as one refused. against: what it has to fit more than, %.
 */
export async function surfaceBody({ tryCall, scoreOf, T = 0.1, at = null, bounds = null, log = () => {}, name = 'Surfaces', now = Date.now, budgetMs = Infinity, against = -1 }) {
  const until = now() + budgetMs
  const limitS = () => Math.max(1, Math.min(SURFACE_LIMIT_S, Math.round((until - now()) / 1000)))
  const takeOff = async (features) => {
    for (const feature of features) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
  }
  let whole = null
  // First by the shape of the whole scan (reverse.freeform.body): where that is closed and has no hole through it, it closes.
  if (at) {
    const limit = limitS()
    const { answer, stopped } = await limitedCall(tryCall, 'reverse_freeform_body', { at, tolerance: T, tries: 2, name, limit }, name, { quiet: true })
    const made = answer?.json
    if (stopped) log(`Surfaces over the whole scan did not build within ${limit} s: left off`)
    if (made?.closed && made.valid !== false) {
      const { withinT, rms } = await scoreOf(name, { quiet: true })
      log(`Surfaces fitted over the whole scan in ${made.faces ?? '?'} faces, a closed solid: ${withinT}% of the scan within tolerance`)
      whole = { body: name, feature: name, withinT, rms, cells: made.faces ?? null }
      if (withinT >= SLABS_BELOW || withinT <= against) return whole
    } else if (made) await takeOff([name])
    // Refused whole — a moulded cover's clip windows are holes through it — or followed loosely, so in slabs across its
    // length, joined.
    const as = whole ? `${name} in slabs` : name
    const slabs = bounds && now() < until ? await slabBody({ tryCall, bounds, T, name: as, log, now, budgetMs: Math.min(SLAB_TIME_MS, until - now()) }) : null
    if (slabs) {
      const { withinT, rms, several } = await scoreOf(as, { quiet: true })
      const features = [as, ...slabs.names]
      if (several) {
        await takeOff(features)
        log(`Surfaces in ${slabs.pieces} slabs joined into ${several} solids, not one: left off`)
        return whole ?? { closed: false, why: `its slabs joined into ${several} solids` }
      }
      log(`Surfaces fitted in ${slabs.pieces} slabs across ${'XYZ'[slabs.axis]}, joined into a closed solid: ${withinT}% of the scan within tolerance`)
      const better = !whole || withinT > whole.withinT
      await takeOff(better ? (whole ? [name] : []) : features)
      return better ? { body: as, feature: as, features, withinT, rms, cells: slabs.faces, slabs: slabs.pieces } : whole
    }
    if (whole) return whole
  }
  if (now() > until) {
    const why = `the ${Math.round(budgetMs / 60000)} minutes for it ran out`
    log(`Surfaces laid out over the scan: ${why}; left off`)
    return { closed: false, why }
  }
  const limit = limitS()
  // Evenly over the whole (mode organic): on real scans it closes within the limit, where the edges' own cells left
  // the part open and the even net that keeps the edges was not done by then.
  const bodiesNow = async () => (await tryCall('reverse_body_check', {}, { quiet: true }))?.json?.bodies ?? []
  const before = new Set((await bodiesNow()).map((b) => b.name))
  const { answer: made, stopped } = await limitedCall(tryCall, 'reverse_network_auto', { name, mode: 'organic', detail: 'none', limit }, name, { quiet: true })
  if (stopped) {
    const why = `its network did not build within ${limit} s`
    log(`Surfaces laid out over the scan: ${why}; left off`)
    return { closed: false, why }
  }
  if (!made) return { closed: false, why: `no region of the scan came out a cell, or laying them out alone took over ${limit} s` }
  const body = (await bodiesNow()).find((b) => !before.has(b.name) && b.closed && (Number(b.solids) || 1) >= 1)
  // Laid out by the creases it has cells; over an even net, where those leave a gap, patches.
  const { cells = null, patches = null } = made.json?.layout ?? {}
  const pieces = cells ? `${cells} cells` : patches ? `${patches} patches` : null
  if (made.json?.closed === false || !body) {
    await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
    const why = `its ${pieces ?? 'few cells'} did not close into a solid`
    log(`Surfaces laid out over the scan: ${why}; left off`)
    return { closed: false, why }
  }
  const { withinT, rms } = await scoreOf(body.name, { quiet: true })
  log(`Surfaces laid out over the scan${pieces ? ` in ${pieces}` : ''}, sewn into a solid: ${withinT}% of the scan within tolerance${made.json?.complete === false ? '; something of the scan is missing from it, or made up' : ''}`)
  return { body: body.name, feature: name, withinT, rms, cells: cells ?? patches }
}

/** A slab is halved while refused down to this share of the part's length; the slabs together get this long, ms. */
export const SLAB_MIN_SHARE = 1 / 16
export const SLAB_TIME_MS = 12 * 60 * 1000
/** Each slab's cap is carried this far into its neighbour, mm, so the joined slabs overlap. */
const SLAB_SINK = 0.5

/**
 * A whole scan's freeform body in slabs along one axis (reverse.freeform.body between two parallel planes each: the
 * engine refuses a cut that does not close in the region, so never planes across two axes), every slab refused — a hole
 * through it, a ring — cut in two again at the closed section nearest its middle, the slabs then joined into one solid
 * named `name`. The moulded car cap of 1 Dec, a 3 mm shell with clips: refused whole, its middle band alone came out
 * 63.6 % within ±0.1 mm in one call where the AI model's fitted skin made 12 %; its clip ends, loops along the slabs'
 * axis, no slab opens, so it is left to the model. { pieces, axis, faces, names } or null, nothing left behind, where a
 * span no closed cut makes, or time runs out.
 */
export async function slabBody({ tryCall, bounds, T, name, log = () => {}, now = Date.now, budgetMs = SLAB_TIME_MS }) {
  // Cut only where the scan's section closes: a plane across an unscanned patch is refused, so the axis is the one whose
  // sections close most often, the longest of those alike. The cap's closed across Z but at its clip; across X, its
  // longest side, not over a 43 mm patch the scanner missed.
  const closes = await closedCuts({ tryCall, bounds })
  if (!closes) return null
  const { axis, at: cuts } = closes
  const [lo, hi] = [bounds.min[axis], bounds.max[axis]]
  const least = (hi - lo) * SLAB_MIN_SHARE
  // The closing cut nearest a span's middle, at least `least` from both its ends.
  const cutIn = (a, b) => cuts.filter((c) => c - a >= least && b - c >= least).sort((p, q) => Math.abs(p - (a + b) / 2) - Math.abs(q - (a + b) / 2))[0]
  const until = now() + budgetMs
  const made = []
  const takeBack = async () => {
    for (const m of made) await tryCall('reverse_feature_remove', { feature: m.name, detail: 'none' }, { quiet: true })
    return null
  }
  // From one end to the other, each span tried whole, then cut in two: [a, b] along the axis, the part's own ends left
  // open. The whole was refused already (surfaceBody): cut first.
  const middle = cutIn(lo, hi)
  if (middle === undefined) return null
  const todo = [[lo, middle], [middle, hi]]
  while (todo.length) {
    if (now() > until) return (log(`Surfaces in slabs: out of time after ${made.length}`), takeBack())
    const [a, b] = todo.shift()
    // Each slab its own limit, never past what the slabs have left.
    const limit = Math.max(1, Math.min(SURFACE_LIMIT_S, Math.round((until - now()) / 1000)))
    const piece = await slab({ tryCall, axis, a, b, ends: [lo, hi], bounds, T, name: `${name} ${made.length + 1}`, limit })
    if (piece) {
      made.push(piece)
      continue
    }
    const c = cutIn(a, b)
    if (c === undefined) return (log(`Surfaces in slabs across ${'XYZ'[axis]}: none made between ${r2(a)} and ${r2(b)}, and no closed section to cut it at`), takeBack())
    todo.unshift([a, c], [c, b])
  }
  if (made.length < 2) return takeBack()
  const [first, ...rest] = made.map((m) => m.name)
  const joined = await tryCall('reverse_feature_add', { feature: { kind: 'boolean', name, op: 'join', body: first, tool: rest }, detail: 'none' }, { quiet: true })
  if (!joined || (joined.json?.status ?? 'ok') !== 'ok') {
    if (joined) await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
    log(`Surfaces in slabs: the ${made.length} slabs would not join`)
    return takeBack()
  }
  return { pieces: made.length, axis, faces: made.reduce((n, m) => n + (m.faces ?? 0), 0), names: made.map((m) => m.name) }
}

/** Sections read across each axis to find where cuts close. */
const CUT_SAMPLES = 32

/**
 * Where the scan can be cut into slabs: { axis, at: offsets along it whose section closes (every chain closed), axes:
 * [{ axis, at, step }] each axis's } for the axis with the most such, the longer side where alike; null when no axis has one.
 */
export async function closedCuts({ tryCall, bounds }) {
  const size = [0, 1, 2].map((k) => bounds.max[k] - bounds.min[k])
  let best = null
  const axes = []
  for (const axis of [0, 1, 2]) {
    const step = size[axis] / (CUT_SAMPLES + 1)
    const offsets = Array.from({ length: CUT_SAMPLES }, (_, i) => r2(bounds.min[axis] + step * (i + 1)))
    const read = (await tryCall('reverse_section_stack', { plane: ['YZ', 'XZ', 'XY'][axis], offsets, maxChains: 8, pieces: false }, { quiet: true }))?.json
    const at = (read?.levels ?? []).filter((l) => l.chains?.length && !l.leftOut && l.chains.every((c) => c.closed)).map((l) => l.offset)
    axes.push({ axis, at, step })
    if (!best || at.length > best.at.length || (at.length === best.at.length && size[axis] > size[best.axis])) best = { axis, at }
  }
  return best?.at.length ? { ...best, axes } : null
}

/**
 * For the AI model's brief: where a cut across each axis closes, as ranges ("across Z at 15.9 to 112.4 mm"). The model
 * on the cap of 1 Dec cut across X, its longest side, and was refused a dozen times on the patch the scanner missed.
 */
export function cutsNote(cuts) {
  if (!cuts?.axes) return ''
  const runs = ({ at, step }) => {
    const out = []
    for (const v of at) {
      const last = out.at(-1)
      if (last && v - last[1] <= step * 1.5) last[1] = v
      else out.push([v, v])
    }
    return out.map(([a, b]) => (a === b ? `${r2(a)}` : `${r2(a)} to ${r2(b)}`)).join(', ')
  }
  const said = cuts.axes.map((a) => `across ${'XYZ'[a.axis]} ${a.at.length ? `at ${runs(a)} mm` : 'nowhere'}`).join('; ')
  return `- Where a plane cuts the scan in closed loops (a freeform slab's planes must, else it is refused "open where plane … cuts it"): ${said}. Slab along ${'XYZ'[cuts.axis]}.`
}

/**
 * One slab between a and b along the axis: { name, faces } or null, taken off where it is not a valid closed solid or
 * did not build within `limit` s.
 */
async function slab({ tryCall, axis, a, b, ends, bounds, T, name, limit = SURFACE_LIMIT_S }) {
  const along = (s) => [0, 1, 2].map((k) => (k === axis ? s : 0))
  const planes = [
    ...(a > ends[0] ? [{ point: along(a), normal: along(1) }] : []),
    ...(b < ends[1] ? [{ point: along(b), normal: along(-1) }] : []),
  ]
  // A point of the scan in the slab's middle third: the region is the piece of the scan that holds it.
  const third = (b - a) / 3
  const box = { min: bounds.min.map((v, k) => (k === axis ? a + third : v - 1)), max: bounds.max.map((v, k) => (k === axis ? b - third : v + 1)) }
  const q = (await tryCall('scan_query', { box, limit: 1, fields: 'all' }, { quiet: true }))?.json
  const at = q?.points?.[0]
  if (!at) return null
  const made = (await limitedCall(tryCall, 'reverse_freeform_body', { at, planes, sink: planes.length ? SLAB_SINK : 0, tolerance: T, tries: 3, name, detail: 'none', limit }, name, { quiet: true })).answer?.json
  if (made?.closed && made.valid !== false) return { name, faces: made.faces ?? null }
  if (made) await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
  return null
}

/** Two round faces on one axis and of one radius (within 2 %, 0.05 mm at least): one thread's faces. */
export function sameAxis(a, b) {
  const ca = a.center ?? a.centroid
  const cb = b.center ?? b.centroid
  if (!Array.isArray(a.axis) || !Array.isArray(b.axis) || !Array.isArray(ca) || !Array.isArray(cb)) return a.index === b.index
  if (Math.abs(a.radius - b.radius) > Math.max(0.05, 0.02 * a.radius)) return false
  const da = unit(a.axis)
  const db = unit(b.axis)
  if (!da || !db || Math.abs(dot(da, db)) < 0.999) return false
  const d = sub(cb, ca)
  const t = dot(d, da)
  return len(d.map((v, k) => v - t * da[k])) <= Math.max(0.05, 0.02 * a.radius)
}

const sub = (a, b) => a.map((v, i) => v - b[i])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const unit = (a) => {
  const l = len(a)
  return l > 0 ? a.map((v) => v / l) : null
}
const mid = (h) => h.start.map((v, k) => (v + h.end[k]) / 2)

/**
 * Holes that repeat (scanholes.js holes: { dir, start, end, radius }): those
 * of one size along one direction, three or more, on a circle at even angles
 * (a bolt circle) or in a row at an even pitch, within tol mm. Returns
 * [{ kind: 'circular', count, diameter, pcd, center, dir } | { kind:
 * 'linear', count, diameter, pitch, dir, along } | { kind: 'grid', … }], each
 * with members: the holes' indices.
 */
export function holePatterns(holes, { tol = 0.2 } = {}) {
  const out = []
  const used = new Set()
  for (let i = 0; i < holes.length; i++) {
    if (used.has(i)) continue
    const a = holes[i]
    const da = unit(a.dir)
    if (!da) continue
    const group = [i]
    for (let j = i + 1; j < holes.length; j++) {
      const b = holes[j]
      const db = unit(b.dir)
      if (!used.has(j) && db && Math.abs(b.radius - a.radius) <= Math.max(0.05, 0.03 * a.radius) && Math.abs(dot(da, db)) > 0.995) group.push(j)
    }
    if (group.length < 3) continue
    // The holes' middles projected on the plane square to their direction.
    const pts = group.map((k) => mid(holes[k]))
    const o = pts.reduce((s, p) => s.map((v, k) => v + p[k] / pts.length), [0, 0, 0])
    const flat = pts.map((p) => {
      const d = sub(p, o)
      const t = dot(d, da)
      return d.map((v, k) => v - t * da[k])
    })
    const dia = r2(2 * group.reduce((s, k) => s + holes[k].radius, 0) / group.length)
    // On a circle about their mean, at even angles.
    const radii = flat.map(len)
    const rMean = radii.reduce((s, v) => s + v, 0) / radii.length
    if (rMean > tol && radii.every((r) => Math.abs(r - rMean) <= tol)) {
      const u = unit(flat[0])
      const v = cross(da, u)
      const ang = flat.map((p) => Math.atan2(dot(p, v), dot(p, u))).sort((x, y) => x - y)
      const steps = ang.map((x, k) => (k ? x - ang[k - 1] : x + 2 * Math.PI - ang[ang.length - 1]))
      const even = (2 * Math.PI) / ang.length
      if (steps.every((s) => Math.abs(s - even) * rMean <= tol)) {
        for (const k of group) used.add(k)
        out.push({ kind: 'circular', count: group.length, diameter: dia, pcd: r2(2 * rMean), center: o.map(r2), dir: da.map(r6), members: group })
        continue
      }
    }
    // In a grid (pattern2d, below): on the plane square to their direction, two even pitches across.
    const gu = unit(flat.find((p) => len(p) > 1e-6) ?? [1, 0, 0])
    if (gu) {
      const gv = cross(da, gu)
      const g = pattern2d(flat.map((p) => [dot(p, gu), dot(p, gv)]), tol)
      if (g?.kind === 'grid') {
        for (const k of group) used.add(k)
        out.push({ kind: 'grid', count: group.length, diameter: dia, cols: g.cols, rows: g.rows, pitch: r2(g.pitch), pitch2: r2(g.pitch2), dir: da.map(r6), members: group })
        continue
      }
    }
    // In a row at an even pitch.
    const along = unit(sub(flat[flat.length - 1], flat[0])) ?? unit(sub(flat[1], flat[0]))
    if (!along) continue
    const off = flat.map((p) => len(sub(p, along.map((c) => c * dot(p, along)))))
    if (!off.every((d) => d <= tol)) continue
    const ts = flat.map((p) => dot(p, along)).sort((x, y) => x - y)
    const gaps = ts.slice(1).map((t, k) => t - ts[k])
    const pitch = gaps.reduce((s, g) => s + g, 0) / gaps.length
    if (pitch > tol && gaps.every((g) => Math.abs(g - pitch) <= tol)) {
      for (const k of group) used.add(k)
      out.push({ kind: 'linear', count: group.length, diameter: dia, pitch: r2(pitch), dir: da.map(r6), along: along.map(r6), members: group })
    }
  }
  return out
}

/** A pattern in words: "4 × Ø6.6 on a Ø40 bolt circle", "3 × Ø5 in a row, 12 mm apart". */
export function patternWords(p) {
  if (p.kind === 'grid') return `${p.count} × Ø${p.diameter} in a ${p.cols} × ${p.rows} grid, ${p.pitch} × ${p.pitch2} mm`
  return p.kind === 'circular' ? `${p.count} × Ø${p.diameter} on a Ø${p.pcd} bolt circle` : `${p.count} × Ø${p.diameter} in a row, ${p.pitch} mm apart`
}

// ---- Patterns made exact (ROADMAP A2): circles of a kept sketch that repeat — on a bolt circle, in a row, in
// a grid — moved onto the exact pattern their mean describes, all one size; kept only where the part fits the
// scan as well after. A pattern measured as one is drawn as one: its pitch and circle are numbers that mean something.

const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]]
const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1]
const len2 = (a) => Math.hypot(a[0], a[1])
const r4 = (v) => Number(v.toFixed(4)) + 0

/**
 * The pattern points on a sheet make, within tol mm, or null: { kind: circular | linear | grid, ideal: [[u, v]]
 * in the points' order, and its numbers — circular: centre, radius, count; linear: pitch, count; grid: pitch,
 * pitch2, cols, rows; a row's and a grid's directions as dirs, unit [u, v], the pitch along the first }. Three points at least; a grid two by two at least.
 */
export function pattern2d(pts, tol = 0.2) {
  const n = pts.length
  if (n < 3) return null
  const o = pts.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0])
  // On a circle about their mean, at even angles.
  const radii = pts.map((p) => len2(sub2(p, o)))
  const R = radii.reduce((s, v) => s + v, 0) / n
  if (R > tol && radii.every((r) => Math.abs(r - R) <= tol)) {
    const ang = pts.map((p) => Math.atan2(p[1] - o[1], p[0] - o[0]))
    const order = ang.map((a, i) => i).sort((i, j) => ang[i] - ang[j])
    const even = (2 * Math.PI) / n
    const steps = order.map((i, k) => (k ? ang[i] - ang[order[k - 1]] : ang[i] + 2 * Math.PI - ang[order[n - 1]]))
    if (steps.every((s) => Math.abs(s - even) * R <= tol)) {
      // The turn that best fits them all: the mean of each one's angle less its place in the round.
      const phase = Math.atan2(...order.reduce((s, i, k) => [s[0] + Math.sin(ang[i] - k * even), s[1] + Math.cos(ang[i] - k * even)], [0, 0]))
      const ideal = new Array(n)
      order.forEach((i, k) => (ideal[i] = [o[0] + R * Math.cos(phase + k * even), o[1] + R * Math.sin(phase + k * even)]))
      return { kind: 'circular', count: n, center: o.map(r4), radius: r4(R), ideal: ideal.map((p) => p.map(r4)) }
    }
  }
  // Two directions: the points' principal one, and square to it.
  const sxx = pts.reduce((s, p) => s + (p[0] - o[0]) ** 2, 0)
  const syy = pts.reduce((s, p) => s + (p[1] - o[1]) ** 2, 0)
  const sxy = pts.reduce((s, p) => s + (p[0] - o[0]) * (p[1] - o[1]), 0)
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const e1 = [Math.cos(th), Math.sin(th)]
  const e2 = [-e1[1], e1[0]]
  const t1 = pts.map((p) => dot2(sub2(p, o), e1))
  const t2 = pts.map((p) => dot2(sub2(p, o), e2))
  // Values within tol of each other taken as one, evenly stepped.
  const levels = (ts) => {
    const s = [...ts].sort((a, b) => a - b)
    const out = [[s[0]]]
    for (const t of s.slice(1)) (t - out[out.length - 1][0] <= tol ? out[out.length - 1] : (out.push([]), out[out.length - 1])).push(t)
    return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length)
  }
  const evenly = (ls) => {
    if (ls.length < 2) return { pitch: 0, start: ls[0] ?? 0 }
    const pitch = (ls[ls.length - 1] - ls[0]) / (ls.length - 1)
    return pitch > tol && ls.every((l, k) => Math.abs(l - (ls[0] + k * pitch)) <= tol) ? { pitch, start: ls[0] } : null
  }
  const L1 = levels(t1)
  const L2 = levels(t2)
  const a = evenly(L1)
  const b = evenly(L2)
  if (!a || !b) return null
  const snap = (t, e) => (e.pitch ? e.start + Math.round((t - e.start) / e.pitch) * e.pitch : e.start)
  // Every point on a level of each, and no two on one spot: a row (one level across) or a full grid.
  const cells = new Set(pts.map((p, i) => `${Math.round((t1[i] - a.start) / (a.pitch || 1))},${Math.round((t2[i] - b.start) / (b.pitch || 1))}`))
  if (cells.size !== n || !pts.every((p, i) => Math.abs(snap(t1[i], a) - t1[i]) <= tol && Math.abs(snap(t2[i], b) - t2[i]) <= tol)) return null
  const ideal = pts.map((p, i) => {
    const u = snap(t1[i], a)
    const v = snap(t2[i], b)
    return [o[0] + u * e1[0] + v * e2[0], o[1] + u * e1[1] + v * e2[1]].map(r4)
  })
  if (L2.length === 1) return n >= 3 ? { kind: 'linear', count: n, pitch: r4(a.pitch), ideal, dirs: [e1.map(r4)] } : null
  if (L1.length * L2.length !== n || L1.length < 2) return null
  return { kind: 'grid', count: n, cols: L1.length, rows: L2.length, pitch: r4(a.pitch), pitch2: r4(b.pitch), ideal, dirs: [e1.map(r4), e2.map(r4)] }
}

/** A sketch's patterns of equal circles: [{ ids, r (their mean), ...pattern2d }]. */
export function sketchPatterns(entities, tol = 0.2) {
  const circles = (entities ?? []).filter((e) => e.kind === 'circle' && !e.construction && Array.isArray(e.c) && e.r > 0)
  const out = []
  const used = new Set()
  for (const a of circles) {
    if (used.has(a.id)) continue
    const group = circles.filter((b) => !used.has(b.id) && Math.abs(b.r - a.r) <= Math.max(0.05, 0.03 * a.r))
    if (group.length < 3) continue
    const p = pattern2d(group.map((c) => c.c), tol)
    if (!p) continue
    for (const c of group) used.add(c.id)
    out.push({ ids: group.map((c) => c.id), r: r4(group.reduce((s, c) => s + c.r, 0) / group.length), was: group.map((c) => ({ id: c.id, c: c.c, r: c.r })), ...p })
  }
  return out
}

/** A sketch's pattern in words: "4 × Ø6.6 on a Ø40 circle", "3 × Ø5 in a row, 12 mm apart", "4 × Ø6.6 in a 2 × 2 grid, 64 × 34 mm". */
export function sketchPatternWords(p) {
  const d = `${p.count} × Ø${r2(2 * p.r)}`
  if (p.kind === 'circular') return `${d} on a Ø${r2(2 * p.radius)} circle`
  if (p.kind === 'linear') return `${d} in a row, ${r2(p.pitch)} mm apart`
  return `${d} in a ${p.cols} × ${p.rows} grid, ${r2(p.pitch)} × ${r2(p.pitch2)} mm`
}

/**
 * The kept sketches' patterns of circles made exact (see above): each sketch read from the feature list, its
 * patterns' circles set to their exact places and one size, the part measured again and the change taken back
 * where it fits the scan worse than withinT less a tenth of a point. Returns [{ sketch, words, ...pattern }] kept.
 */
export async function exactPatterns({ tryCall, sketches, body, T, withinT, score, log = () => {} }) {
  if (!sketches?.length) return []
  const list = wholeAnswer((await tryCall('reverse_feature_list', { detail: 'full' }, { quiet: true }))?.json)?.features ?? []
  const made = []
  for (const name of sketches) {
    const f = list.find((x) => x.kind === 'sketch' && x.name === name)
    const pats = sketchPatterns(f?.sketch?.entities, Math.max(0.05, 2 * T))
    for (const p of pats) {
      const set = Object.fromEntries(p.ids.map((id, k) => [id, { c: p.ideal[k], r: p.r }]))
      const r = await tryCall('reverse_sketch_edit', { sketch: name, set, detail: 'none' }, { quiet: true })
      if (!r) continue
      const after = await score()
      if (after >= withinT - 0.1) {
        withinT = Math.max(withinT, after)
        made.push({ sketch: name, words: sketchPatternWords(p), withinT: after, ...p, was: undefined })
        log(`Made exact in ${name}: ${sketchPatternWords(p)} (${after}% within ±${T} mm)`)
      } else {
        await tryCall('reverse_sketch_edit', { sketch: name, set: Object.fromEntries(p.was.map((w) => [w.id, { c: w.c, r: w.r }])), detail: 'none' }, { quiet: true })
        log(`Left as fitted in ${name}: ${sketchPatternWords(p)} — exact, the part came out further from the scan (${after}% against ${withinT}%)`)
      }
    }
  }
  return made
}

// ---- Hole patterns as features (ROADMAP A2): a pattern made exact, drawn as one hole and a pattern feature —
// one hole's cylinder, copied by the engine's pattern with its count and spacing, and cut from the part — in
// place of each hole drawn on its own. The count and the spacing become parameters, so "6 holes on a Ø80
// circle" is a number to change, not six circles to move.

const add3 = (a, b) => a.map((v, i) => v + b[i])
const mul3 = (a, k) => a.map((v) => v * k)

/** A point on a sketch's plane in the part's frame: frame { origin, basisU, basisV }, [u, v]. */
const onFrame = (frame, [u, v]) => add3(add3(frame.origin, mul3(frame.basisU, u)), mul3(frame.basisV, v))

/** An answer the engine took: made, and built. */
const built = (r) => Boolean(r) && (r.json?.status ?? 'ok') === 'ok'

/**
 * Where the pattern's first hole is, and how its copies run, on a sketch's plane: pattern2d's answer. The
 * first is the corner the copies step away from — the lowest along each direction — or, round a circle, any
 * one. Returns { first: [u, v], mode, count, step, dir?: [u, v], count2?, step2?, dir2?, center?: [u, v] }.
 */
export function patternLayout(p) {
  if (p.kind === 'circular') return { first: p.ideal[0], mode: 'circular', count: p.count, step: 360, center: p.center }
  const [e1, e2] = p.dirs ?? []
  if (!e1) return null
  const t = (q, e) => q[0] * e[0] + q[1] * e[1]
  const by = (q) => (e2 ? [t(q, e1), t(q, e2)] : [t(q, e1), 0])
  const first = [...p.ideal].sort((a, b) => {
    const [a1, a2] = by(a)
    const [b1, b2] = by(b)
    return Math.abs(a1 - b1) > 1e-6 ? a1 - b1 : a2 - b2
  })[0]
  if (p.kind === 'linear') return { first, mode: 'linear', count: p.count, step: p.pitch, dir: e1 }
  return { first, mode: 'linear', count: p.cols, step: p.pitch, dir: e1, count2: p.rows, step2: p.pitch2, dir2: e2 }
}

/**
 * The parameters a hole pattern's numbers follow: its count, and a row's or a grid's spacing (a circle's
 * copies go evenly round). name: the pattern feature; tag: what the parameters are called after ("holes",
 * "holes2"). Returns { parameters, updates }, for dimensions.js dimensionPart's also.
 */
export function holePatternPlan({ name, tag, layout }) {
  const parameters = []
  const exprs = {}
  const add = (key, value, what, kind) => {
    const n = `${key}_${tag}`
    parameters.push({ name: n, expression: String(value), kind, comment: `${name}: ${what}` })
    return n
  }
  exprs.count = add('n', layout.count, layout.count2 > 1 ? 'holes in a row' : 'how many holes', 'integer')
  if (layout.mode === 'linear') exprs.step = add('pitch', r2(layout.step), 'the spacing, mm', 'length')
  if (layout.count2 > 1) {
    exprs.count2 = add('rows', layout.count2, 'rows', 'integer')
    exprs.step2 = add('pitch2', r2(layout.step2), 'the spacing of the rows, mm', 'length')
  }
  return { parameters, updates: [{ feature: name, set: { exprs } }] }
}

/**
 * One hole's cylinder, patterned and cut from the body: hole { at, dir (unit), from, to (mm along dir from
 * at), r, ends (every hole's own, as cutEnds takes them, where they are not an extrude's: from the scan) and guess }: where
 * it comes out of the body it runs on past it (through.js cutEnds); layout as patternLayout's, its directions and centre in the part's frame (dir, dir2, center:
 * [x, y, z]). The features are called after name: "<name> hole" (its sketch), "<name> tool", name (the
 * pattern) and "<name> cut". Returns { features, elements, flip (its tool runs against dir), past (how far the tool runs
 * past hole.from and hole.to, at its own two ends) } or null where the
 * engine refused a step — the caller takes back what was made — or { apart } where the holes do not end alike: some go
 * through and some do not, one tool for them all would dig into the part at one or stop short at another.
 */
// A tool's end rounded away from the part, never into it: rounded to the nearest, a through hole's tool stopped 8 nm
// short of a 6.040615 mm plate's faces and each hole was sealed in by a skin (AUDIT-2026-11-30 V1). And a hair past the
// part's face (through.js PAST_END), its plane at its hole's very place: put down to 0.1 µm, the plane alone took
// a tool 0.02 µm short of the face, and each hole of the bench's plate had a skin again (ROADMAP.md A9).
const outward = (v, side) => (side < 0 ? Math.floor((v - PAST_END) * 1e4) : Math.ceil((v + PAST_END) * 1e4)) / 1e4 + 0
/** A place or a direction as exactly as the engine takes it: a direction to 4 figures tilts a tool 3 µm at 60 mm. */
const r9w = (a) => a.map((v) => Number(v.toFixed(9)) + 0)
/** Holes read off a scan end alike within this, mm: further, and they are no one hole repeated. */
const ENDS_APART = 0.2

export async function buildHolePattern({ tryCall, body, name, hole, layout }) {
  const elements = []
  const construct = async (args) => {
    const id = (await tryCall('element_construct', args, { quiet: true }))?.json?.element?.id
    if (id != null) elements.push(id)
    return id
  }
  const line = async (at, dir, what) => {
    const p0 = await construct({ kind: 'point', method: 'point-coords', params: r9w(at), name: `${name} ${what} start` })
    const p1 = p0 != null ? await construct({ kind: 'point', method: 'point-coords', params: r9w(add3(at, mul3(dir, 10))), name: `${name} ${what} end` }) : null
    return p1 != null ? construct({ kind: 'line', method: 'line-two-points', refs: [p0, p1], name: `${name} ${what}` }) : null
  }
  const [nx, ny, nz] = r9w(hole.dir)
  const [px, py, pz] = r9w(hole.at)
  const plane = await construct({ kind: 'plane', method: 'plane-coords', params: { nx, ny, nz, px, py, pz }, name: `${name} plane` })
  if (plane == null) return null
  const frame = (await tryCall('reverse_plane_describe', { plane: { kind: 'plane', id: plane } }, { quiet: true }))?.json
  if (!frame?.basisU || !frame?.basisV) return null
  const rel = sub(hole.at, frame.origin)
  const c = [dot(rel, frame.basisU), dot(rel, frame.basisV)].map((v) => Number(v.toFixed(4)) + 0)
  // The plane's normal may face against the hole's direction: the extent turned with it.
  const along = Array.isArray(frame.normal) && dot(frame.normal, hole.dir) < 0 ? -1 : 1
  const ends = await cutEnds({ tryCall, body, holes: hole.ends ?? (hole.places ?? [hole.at]).map((at) => ({ at, from: hole.from, to: hole.to })), dir: hole.dir, r: hole.r, guess: hole.guess })
  if (ends.apart > ENDS_APART) return { apart: ends.apart }
  const [from, to] = along > 0 ? [ends.from, ends.to] : [-ends.to, -ends.from]
  const features = [`${name} hole`, `${name} tool`, name, `${name} cut`]
  const sketch = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: features[0], plane: { kind: 'plane', id: plane }, sketch: { entities: [{ kind: 'circle', c, r: Number(hole.r.toFixed(4)) }], infer: false } }, detail: 'none' }, { quiet: true })
  if (!built(sketch)) return null
  const tool = await tryCall('reverse_feature_add', { feature: { kind: 'extrude', name: features[1], sketchId: features[0], regions: 'largest', extent: { kind: 'distance', from: outward(from, -1), to: outward(to, 1) }, op: 'new' }, detail: 'none' }, { quiet: true })
  if (!built(tool)) return null
  const axis = layout.mode === 'circular' ? await line(layout.center, hole.dir, 'axis') : await line(hole.at, layout.dir, 'direction')
  const axis2 = layout.count2 > 1 ? await line(hole.at, layout.dir2, 'second direction') : null
  if (axis == null || (layout.count2 > 1 && axis2 == null)) return null
  const pattern = {
    kind: 'pattern',
    name,
    body: features[1],
    mode: layout.mode,
    axis: { kind: 'element', id: axis },
    count: layout.count,
    step: Number(layout.step.toFixed(4)),
    ...(axis2 != null ? { axis2: { kind: 'element', id: axis2 }, count2: layout.count2, step2: Number(layout.step2.toFixed(4)) } : {}),
  }
  if (!built(await tryCall('reverse_feature_add', { feature: pattern, detail: 'none' }, { quiet: true }))) return null
  if (!built(await tryCall('reverse_feature_add', { feature: { kind: 'boolean', name: features[3], op: 'cut', body, tool: name }, detail: 'none' }, { quiet: true }))) return null
  for (const element of elements) await tryCall('element_set_visible', { element, visible: false }, { quiet: true })
  const past = [hole.from - ends.from, ends.to - hole.to].map((v) => r4(Math.max(PAST_END, v)))
  return { features, elements, flip: along < 0, past: along > 0 ? past : past.reverse() }
}

/**
 * A pattern's numbers given their parameters (holePatternPlan): added, and the pattern set to follow them;
 * both taken back where the pattern would not build on them, the pattern left on its numbers. Returns the
 * parameters' names kept.
 */
async function patternParameters({ tryCall, plan, log }) {
  if (!(await tryCall('reverse_parameter_add', { parameters: plan.parameters }, { quiet: true }))) return []
  const u = (await tryCall('reverse_feature_update', { features: plan.updates, detail: 'none' }, { quiet: true }))?.json
  if (u && !u.stopped && (u.updated ?? []).every((x) => x.status === 'ok')) return plan.parameters.map((p) => p.name)
  log(`${plan.updates[0].feature} left on its numbers: ${JSON.stringify(u ?? 'refused').slice(0, 400)}`)
  if (u) await tryCall('history_undo', {}, { quiet: true })
  await tryCall('history_undo', {}, { quiet: true })
  return []
}

/**
 * The patterns exactPatterns made exact, as holePatternFeatures takes them: each on its sketch's plane, as
 * deep as the one profile its sketch is extruded by, its circles taken out of the sketch. A sketch extruded by
 * more than one feature, or to anything but a set length, is left as it is (said in skipped).
 */
export async function sketchPatternItems({ tryCall, exact }) {
  const list = wholeAnswer((await tryCall('reverse_feature_list', { detail: 'full' }, { quiet: true }))?.json)?.features ?? []
  const items = []
  const skipped = []
  for (const p of exact) {
    const sk = list.find((f) => f.kind === 'sketch' && f.name === p.sketch)
    const users = list.filter((f) => f.kind === 'extrude' && (f.sketchId === sk?.id || f.sketchId === sk?.name))
    const x = users.length === 1 ? users[0].extent : null
    const span = x?.kind === 'distance' ? [x.from, x.to] : x?.kind === 'symmetric' ? [-x.total / 2, x.total / 2] : null
    if (!sk?.frame?.basisU || !span) {
      skipped.push(`${p.words}: left as circles in ${p.sketch} — its sketch is not one profile extruded a set length`)
      continue
    }
    // Circles the extrude is solid in — pegs, or holes that are drilled (holeregions.js) — are no holes of its.
    if (p.ideal.some((c) => solidInside(users[0], sk, c, p.r))) continue
    items.push({ words: p.words, from: p.sketch, follows: users[0].name, pattern: p, frame: sk.frame, span, r: p.r, remove: async () => Boolean(await tryCall('reverse_sketch_edit', { sketch: p.sketch, remove: { pieces: p.ids }, detail: 'none' }, { quiet: true })) })
  }
  return { items, skipped }
}

/**
 * The patterns among the holes drilled off the scan (scanholes.js drillScanHoles), as holePatternFeatures
 * takes them: holes, the holes read off the scan ({ dir, start, end, radius }); drilled, drillScanHoles's
 * holes made ({ index into holes, feature, elements }). A pattern is of drilled holes alone; it lies on the
 * plane through their middles square to them, on past where they come out or to the floor the scan shows — as
 * drillScanHoles drills them — and its holes' features and their elements are taken off.
 */
export function drilledPatternItems({ tryCall, holes, drilled, margin = 0.6, tol = 0.2 }) {
  const byIndex = new Map((drilled ?? []).map((d) => [d.index, d]))
  const items = []
  for (const hp of holePatterns(holes, { tol })) {
    const ds = hp.members.map((i) => byIndex.get(i))
    if (ds.some((d) => !d)) continue
    const da = unit(hp.dir)
    const mids = hp.members.map((i) => mid(holes[i]))
    const o = mids.reduce((s, q) => s.map((v, k) => v + q[k] / mids.length), [0, 0, 0])
    const gu = unit(cross(da, Math.abs(da[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
    const gv = cross(da, gu)
    const frame = { origin: o, basisU: gu, basisV: gv, normal: da }
    const flat = mids.map((q) => [dot(sub(q, o), gu), dot(sub(q, o), gv)])
    const p = pattern2d(flat, tol)
    if (!p) continue
    const L = hp.members.reduce((s, i) => s + len(sub(holes[i].end, holes[i].start)), 0) / hp.members.length
    const r = hp.members.reduce((s, i) => s + holes[i].radius, 0) / hp.members.length
    const words = patternWords(hp)
    // Each one's own ends along the pattern's direction, from its place on the plane.
    const ends = hp.members.map((i, k) => {
      const h = holes[i]
      const along = floorsAlong(h, len(sub(h.end, h.start)))
      const from = dot(sub(h.start, o), da)
      const back = dot(sub(h.end, h.start), da) < 0
      const on = (t) => (t === null ? null : from + (back ? -t : t))
      const [a, b] = [from, dot(sub(h.end, o), da)]
      return { at: onFrame(frame, p.ideal[k]), from: Math.min(a, b), to: Math.max(a, b), floors: back ? [on(along[1]), on(along[0])] : along.map(on) }
    })
    items.push({
      words,
      from: 'the holes drilled',
      ends,
      guess: margin,
      pattern: { ...p, words },
      frame,
      span: [-(L / 2 + margin), L / 2 + margin],
      r,
      remove: async () => {
        for (const d of ds) {
          if (!(await tryCall('reverse_feature_remove', { feature: d.feature, detail: 'none' }, { quiet: true }))) return false
          for (const element of [...(d.elements ?? [])].reverse()) await tryCall('element_remove', { element }, { quiet: true })
        }
        return true
      },
    })
  }
  return items
}

/**
 * Patterns of holes, each built as one hole and a pattern feature (buildHolePattern) in place of its holes —
 * items as sketchPatternItems and drilledPatternItems give them: { words, from, pattern (pattern2d's answer),
 * frame (the plane the layout is on: origin, basisU, basisV, normal), span ([from, to] mm along the normal),
 * r, ends and guess (each hole's own, off the scan: buildHolePattern), remove(), follows (the extrude its holes went through, where they were its sketch's) }. Each kept where the part fits the scan as well after (score: its % within ±T; withinT: as it
 * fits before), taken back to a checkpoint otherwise; its count and spacing given parameters
 * (patternParameters). Returns { made: [{ name, from, words, count, withinT, depth }], parameters: [names] }, depth
 * { tool, feature, flip, past } where it follows an extrude: for dimensions.js depthUpdates, once that has its parameters.
 */
/** How many hollows the visible bodies have sealed inside them (reverse_body_check), 0 where it does not answer. */
async function hollows(tryCall) {
  const bodies = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json?.bodies ?? []
  return bodies.reduce((n, b) => n + (Number(b.voids) || 0), 0)
}

export async function holePatternFeatures({ tryCall, body, items, T, withinT, score, log = () => {} }) {
  const made = []
  const parameters = []
  for (const [k, it] of items.entries()) {
    const name = `Hole pattern${items.length === 1 ? '' : ` ${k + 1}`}`
    const tag = items.length === 1 ? 'holes' : `holes${k + 1}`
    const layout = patternLayout(it.pattern)
    if (!layout) continue
    const world = (uv) => onFrame(it.frame, uv)
    const dirOf = (e) => add3(mul3(it.frame.basisU, e[0]), mul3(it.frame.basisV, e[1]))
    const placed = { ...layout, ...(layout.center ? { center: world(layout.center) } : {}), ...(layout.dir ? { dir: dirOf(layout.dir) } : {}), ...(layout.dir2 ? { dir2: dirOf(layout.dir2) } : {}) }
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) break
    const sealedBefore = await hollows(tryCall)
    const b = (await it.remove()) ? await buildHolePattern({ tryCall, body, name, hole: { at: world(layout.first), dir: it.frame.normal, from: it.span[0], to: it.span[1], r: it.r, places: it.pattern.ideal.map(world), ends: it.ends, guess: it.guess }, layout: placed }) : null
    const unlike = b?.apart !== undefined
    const after = b && !unlike ? await score() : -1
    // A pattern that seals a hollow inside the part is taken back, whatever its score (AUDIT-2026-11-30 V1).
    const sealed = b && !unlike ? (await hollows(tryCall)) > sealedBefore : false
    if (b && !unlike && !sealed && after >= withinT - 0.1) {
      withinT = Math.max(withinT, after)
      made.push({ name, from: it.from, words: it.words, count: it.pattern.count, withinT: after, ...(it.follows ? { depth: { tool: b.features[1], feature: it.follows, flip: b.flip, past: b.past } } : {}) })
      const params = await patternParameters({ tryCall, plan: holePatternPlan({ name, tag, layout }), log })
      parameters.push(...params)
      log(`${name}: ${it.words} — one hole and a pattern feature${params.length ? `, its numbers the parameters ${params.join(', ')}` : ''} (${after}% within ±${T} mm)`)
    } else {
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      log(`${it.words}: left as ${it.from === 'the holes drilled' ? 'holes of their own' : `circles in ${it.from}`} — ${unlike ? 'its holes do not all end alike, and one tool cuts them all to one depth' : sealed ? 'as a pattern feature its holes came out sealed inside the part' : b ? `as a pattern feature the part came out further from the scan (${after}% against ${withinT}%)` : 'the engine would not build it as a pattern feature'}`)
    }
  }
  return { made, parameters }
}
