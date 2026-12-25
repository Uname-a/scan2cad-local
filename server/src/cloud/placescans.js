// SPDX-License-Identifier: AGPL-3.0-only
// Scans placed on one another with no question (CLEANUP.md K76), and scans
// added to a cleanup under way placed on those it has (K82): by their marker
// files, then by their shape; one that is not sure is left out and asked about.

import { MAX_UNDO, addStep, setPoses, snapshot } from './clean.js'
import { stepsFor } from './cleanpresets.js'
import { markerFilesIn } from './markerfile.js'
import { MAX_INSIDE, MIN_OVERLAP } from './register.js'
import { beforeMoved, heldTo } from './scanlist.js'
import { apart } from './work.js'

/** A scan placed by its markers, then fitted closely, is kept placed where this share of it lies on the others. */
const FINE_ON = 0.3

/**
 * Whether the shape's own fit of a scan placed by its markers (alignShape) says the part moved on the mat (K76): the
 * shape sure of its fit (not ambiguous, enough in common, passing through the others no more than alignAuto allows),
 * scoring SHAPE_BETTER more than the markers' place, judged alike both ways, SHAPE_ELSEWHERE spacings from there and
 * more, and fewer than three of the scan's markers on the others' there (the mat did not move with the part). Where the
 * shape leaves it open between two places (ambiguous), its word still counts against a markers' place that passes
 * through the others more than that: whichever of its own is right, that one is not (K58).
 */
export function markersElsewhere(s) {
  if (!s?.pose || !s.there || !s.here || (s.ambiguous && !(s.here.inside > MAX_INSIDE))) return false
  const sure = s.there.overlap >= MIN_OVERLAP && s.there.inside <= MAX_INSIDE
  return sure && s.there.score >= s.here.score + SHAPE_BETTER && s.apart > SHAPE_ELSEWHERE * s.spacing && s.shared < 3
}

/** The shape's fit this many of its spacings from the markers' place is elsewhere (markersElsewhere). */
const SHAPE_ELSEWHERE = 5
/** By this much of a score more, the shape's fit is clearly the better (markersElsewhere). */
const SHAPE_BETTER = 0.1

/**
 * Several scans cleaned unattended (CLEANUP.md K76), placed on one another with no question: by their marker files
 * first where two or more have them (a scan whose part moved on the mat left to its shape), each then fitted closely
 * by shape from there; then the rest by shape, those placed held still; and merged. A scan not placed, or placed only
 * with a doubt, is left out by a step of its own, which the person can switch off to have it back, its offered fit
 * kept. One undo. Returns { state (played), placed, byMarkers, left: [{ k, name, why, offered }] }; throws where the
 * scans cannot be aligned at all.
 */
export async function alignUnattended(dir, state, out, { log, signal }) {
  const { state: at, left, byMarkers } = await placeScans(dir, state, { log, signal, play: (next) => apart('replay', { jobDir: dir, state: next, ply: out }, { log, signal }) })
  let next = at
  for (const l of left) next = addStep(next, leftOut(l)).state
  const placed = state.scans.length - left.length
  if (placed > 1) next = addStep(next, { op: 'merge', params: {}, by: 'app' }).state
  next = { ...next, undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] }
  next.current = await apart('replay', { jobDir: dir, state: next, ply: out }, { log, signal })
  log(`Aligned: ${placed} of ${state.scans.length} scans placed${byMarkers ? `, ${byMarkers} by their marker files` : ''}${placed > 1 ? ', merged' : ''}`)
  return { state: next, placed, byMarkers, left }
}

/** The step that leaves a scan out that is not placed for sure. */
const leftOut = (l) => ({ op: 'delete', params: { selection: { kind: 'scan', scan: l.k }, note: `${l.name}: not placed for sure, left out` }, by: 'app' })

/**
 * Where each scan goes, as alignUnattended says. hold: the scans (their k) placed already, which stay where they are;
 * play(state): the points played with the scans where they stand now, which the fits read, returning what it left;
 * none where the state plays them itself (align.js alignInput, state.asRead); run: a task in a worker.
 * Returns { state (the scans placed), left, byMarkers (how many their markers placed) }.
 */
async function placeScans(dir, state, { log, signal, hold = [], play = async () => state.current, run = apart }) {
  const all = state.scans.map((s) => s.k)
  // Those held are placed, and stand still; they alone are none placed.
  const held = new Map(state.scans.filter((s) => hold.includes(s.k)).map((s) => [s.k, s.pose]))
  const sure = new Map(held)
  const few = () => sure.size < Math.max(2, held.size + 1)
  const none = () => {
    sure.clear()
    for (const [k, pose] of held) sure.set(k, pose)
  }
  const posesOf = (of) => Object.fromEntries([...of].filter(([k]) => !held.has(k)))
  const still = new Set(hold)
  // Scans whose markers placed them but are not trusted (not settled, or the part moved on the mat): { pose, why }.
  const notTrusted = new Map()
  const files = markerFilesIn(dir, state.scans)
  const listed = all.filter((k) => files.byScan.has(k))
  if (listed.length >= 2 || ((files.frame || held.size) && listed.some((k) => !held.has(k)))) {
    const m = await run('alignMarkers', { jobDir: dir, state, which: files.frame || held.size ? all : listed }, { log, signal })
    for (const s of m.scans) if (s.placed && !s.moved && !s.ambiguous && !held.has(s.k)) sure.set(s.k, s.pose)
    for (const s of m.scans) if (s.fixed && sure.has(s.k)) still.add(s.k)
    // One alone is nothing placed: the shape chooses which stands still.
    if (few()) none()
    log(`By their marker files: ${sure.size - held.size} of ${m.scans.length - held.size} scans placed`)
  }
  let next = state
  if (!few()) {
    next = setPoses(next, posesOf(sure))
    next.current = await play(next)
    // Markers place the mat, not the part (K59): each then fitted closely by shape onto the others; one that lies
    // little on them is left to the shape.
    const move = [...sure.keys()].filter((k) => !still.has(k))
    const fine = move.length ? await run('alignFine', { jobDir: dir, state: next, move, onto: [...sure.keys()] }, { log, signal }) : []
    for (const f of fine) {
      // A fit that does not settle (K70: tried again from a little off, it lands elsewhere) is not trusted, nor is the
      // markers' place it moved the scan from: left to the shape, the markers' place offered should that fail too.
      if (f.settled === false) {
        notTrusted.set(f.k, { pose: sure.get(f.k), why: 'unsettled' })
        log(`${state.scans.find((s) => s.k === f.k)?.name ?? f.k}: fitted closely, the fit not settled (tried again it lands up to ${f.spread} mm apart)`)
      }
      if (f.overlap === null || f.overlap < FINE_ON || f.settled === false) sure.delete(f.k)
      else sure.set(f.k, f.pose)
    }
    if (few()) none()
    log(`Fitted closely after their markers: ${fine.filter((f) => f.used).length} of ${move.length} moved, ${sure.size - held.size} kept placed`)
    next = setPoses(state, posesOf(sure))
    next.current = await play(next)
    // The shape's own word (K76): a part turned on the mat between scans matches its markers, and the close fit then
    // lays it on the others the wrong way round, nearly as well (Revo's Merge_02, a D-shaped plate turned over: 0.089
    // mm from Revo's merge, 83 % on it, 21.4 mm from its true place), but passes through them where it lies (judged
    // both ways, 7.9 %). Where the shape alone lays a scan elsewhere, clearly better judged alike, sure of it, and
    // fewer than three of its markers on the others' there (markersElsewhere), the markers are not trusted: the scan
    // is left to the shape, the markers' place offered should that fail.
    const ask = [...sure.keys()].filter((k) => !still.has(k))
    const shape = ask.length ? await run('alignShape', { jobDir: dir, state: next, move: ask, onto: [...sure.keys()] }, { log, signal }) : []
    for (const s of shape) {
      if (!markersElsewhere(s)) continue
      notTrusted.set(s.k, { pose: sure.get(s.k), why: 'moved' })
      sure.delete(s.k)
      const pc = (x) => `${(100 * x).toFixed(1)} %`
      log(`${state.scans.find((x) => x.k === s.k)?.name ?? s.k}: where its markers put it, it passes ${pc(s.here.inside)} through the others; its shape lays it ${s.apart} mm from there, ${pc(s.there.inside)} through, ${s.shared ? `only ${s.shared}` : 'none'} of its markers on theirs: the part moved on the mat, left to its shape`)
    }
    if (shape.some((s) => !sure.has(s.k))) {
      if (few()) none()
      next = setPoses(state, posesOf(sure))
      next.current = await play(next)
    }
  }
  const left = []
  if (sure.size < all.length) {
    const held = { ...next, scans: next.scans.map((s) => (sure.has(s.k) ? { ...s, locked: true } : s)) }
    const a = await run('alignAuto', { jobDir: dir, state: held, which: all }, { log, signal })
    const poses = {}
    for (const s of a.scans) {
      if (sure.has(s.k) || s.fixed) continue
      if (s.placed && !s.ambiguous && !s.doubt) poses[s.k] = s.pose
      else if (notTrusted.has(s.k)) left.push({ k: s.k, name: s.name, why: notTrusted.get(s.k).why, offered: notTrusted.get(s.k).pose })
      else left.push({ k: s.k, name: s.name, why: s.doubt ? 'doubt' : s.ambiguous ? 'ambiguous' : s.why || 'unplaced', offered: s.doubt?.pose ?? null })
    }
    next = setPoses(next, poses)
  }
  for (const l of left) log(`${l.name}: not placed for sure (${l.why}), left out`)
  return { state: next, left, byMarkers: sure.size - held.size }
}

/** The steps a clean-up of the whole makes by itself: where one is on, a scan added is tidied as the others were. */
const TIDIED = new Set(['base', 'isolate', 'overlap', 'markers', 'strays'])

/**
 * Scans added to a cleanup under way (CLEANUP.md K82), state: the cleanup with none of them; scans: as read (clean.js
 * importScans). The steps there are stay the older scans' (scanlist.js heldTo). Where the cleanup was tidied, each new
 * one is tidied first, by itself (its own table would be taken for the part); then each is placed on the scans there
 * as alignUnattended places them, those held still, and merged; one not placed for sure is left out by a step of its
 * own, and asked about. preset: as the cleanup was tidied, or null. Returns { state (one undo, not played), placed: [k],
 * left: [{ k, name, why }] }.
 */
export async function placeAdded(dir, state, scans, { preset = null, log = () => {}, signal, run = apart } = {}) {
  const had = state.scans.map((s) => s.k)
  const added = scans.map((s) => s.k)
  const older = heldTo(state.steps, had, added)
  const tidied = state.steps.some((s) => s.enabled && s.by === 'app' && TIDIED.has(s.op))
  /** A new scan's own steps, where it stands. */
  const tidy = async (s) => {
    if (!tidied) return []
    const check = await run('checkScan', { jobDir: dir, scan: s }, { log, signal })
    log(`${s.name}: ${check.words.length ? check.words.join(', ') : 'nothing found on it'}`)
    return (preset ? stepsFor(check, preset) : check.steps).map((x) => ({ ...addStep({ ...state, steps: [] }, { ...x, by: 'app' }).step, scans: [s.k] }))
  }
  const own = new Map()
  for (const s of scans) own.set(s.k, await tidy(s))
  // The fits read the scans as they were read, not as the cleanup was turned or scaled since; what was split off
  // another scan lies where the cleanup is now, and stays out of it.
  const probe = { ...state, asRead: true, scans: [...state.scans.filter((s) => !s.made).map((s) => ({ ...s, locked: true })), ...scans], steps: [...beforeMoved(older), ...[...own.values()].flat()] }
  let at = { state: probe, left: scans.map((s) => ({ k: s.k, name: s.name, why: 'unplaced' })) }
  try {
    at = await placeScans(dir, probe, { log, signal, hold: probe.scans.filter((s) => s.locked).map((s) => s.k), run })
  } catch (err) {
    if (signal?.aborted || err.status) throw err
    log(`Not aligned: ${err.message}`)
  }
  const poseOf = new Map(at.state.scans.map((s) => [s.k, s.pose]))
  const placed = scans.map((s) => ({ ...s, pose: poseOf.get(s.k) }))
  // Its table's plane and its loose pieces are named by where they stand: found again where it stands now.
  for (const s of placed) if (s.pose.some((v, i) => v !== scans.find((x) => x.k === s.k).pose[i])) own.set(s.k, await tidy(s))
  let next = { ...state, scans: [...state.scans, ...placed], steps: [...older, ...[...own.values()].flat()] }
  for (const l of at.left) next = addStep(next, leftOut(l)).state
  const sure = added.filter((k) => !at.left.some((l) => l.k === k))
  if (sure.length) next = addStep(next, { op: 'merge', params: {}, by: 'app' }).state
  next.asked = [...(state.asked ?? []), ...at.left.map((l) => ({ why: 'unplaced', name: l.name, scan: l.k, at: null, pose: poseOf.get(l.k) }))]
  log(`Added: ${sure.length} of ${scans.length} placed on the scans there were${sure.length ? ' and merged' : ''}`)
  return { state: { ...next, undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] }, placed: sure, left: at.left }
}
