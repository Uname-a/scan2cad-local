// SPDX-License-Identifier: AGPL-3.0-only
// What a cleanup reads off its cloud without changing it (CLEANUP.md K7, K8,
// K13, K14): the pieces and what each is, the marker dots it would take, and
// the scan check — how dense, how noisy, how much of it doubled, whether a
// base was found — with the steps Simple's one click adds from it. All on the
// result as the list leaves it.

import fs from 'node:fs'
import path from 'node:path'
import { pick, readCloud } from './store.js'
import { loadScans, readState, resultFile } from './clean.js'
import { scorePieces } from './clusters.js'
import { joinedFixtures } from './fixture.js'
import { dotsFromFiles, findDots, findDotsOffBase } from './dots.js'
import { markersPlaced, planesPlaced } from './markerfile.js'
import { overlapMask } from './filters.js'
import { gridFor, localFits, spacingOf } from './grid.js'
import { selectionMask } from './select.js'

/** A point on each of the pieces ks (the first of its points; the cloud is an even sample): Map k → [x, y, z]. */
function pointsOf(c, labels, ks) {
  const want = new Set(ks)
  const at = new Map()
  for (let i = 0; i < c.count && at.size < want.size; i++) {
    const k = labels[i]
    if (want.has(k) && !at.has(k)) at.set(k, [c.positions[3 * i], c.positions[3 * i + 1], c.positions[3 * i + 2]].map((v) => +v.toFixed(4)))
  }
  return at
}

/** The first max points of a cloud, as a cloud (views). */
function prefix(c, max) {
  if (c.count <= max) return c
  const out = { count: max }
  for (const [k, per] of [['positions', 3], ['normals', 3], ['colors', 3], ['intensity', 1], ['scan', 1]]) if (c[k]) out[k] = c[k].subarray(0, max * per)
  return out
}

/**
 * The pieces of the result and what each is (clusters.js scorePieces): { base, pieces (the 200 largest), first: the
 * piece of each of the view's first `first` points (of those inside box, with one), 65535 for none or the base }.
 */
export function analysePieces(jobDir, { first = 600000, box = null } = {}) {
  const c = readCloud(resultFile(jobDir))
  const r = scorePieces(c)
  const inBox = box ? selectionMask({ kind: 'box', ...box }, c) : null
  const out = []
  for (let i = 0; i < c.count && out.length < first; i++) {
    if (inBox && !inBox[i]) continue
    const k = r.labels[i]
    out.push(k < 0 ? 65535 : Math.min(k, 65534))
  }
  return { base: r.base, pieces: r.pieces.slice(0, 200), total: r.pieces.length, spacing: r.spacing, first: Uint16Array.from(out) }
}

/**
 * The marker dots the result holds (dots.js findDots), with those the scans' marker files list (K52) where no markers
 * step takes them already: { dots, spacing }. With listed (the cutting plane through three markers, K66): the marker
 * files' markers alone, even where a markers step took them out, and the search only where the files give none (it
 * takes minutes on a large scan; the files under a second). offScan: how many markers the files list, where none of
 * them lies on the scan's points (Revo Scan cut the mat they were on away before it saved the scan).
 */
export function analyseDots(jobDir, { sizes, find, listed: filesFirst = false } = {}) {
  const cloud = readCloud(resultFile(jobDir))
  const state = readState(jobDir)
  const placed = markersPlaced(jobDir, state.scans)
  if (filesFirst) {
    const sp = spacingOf(cloud.positions, cloud.count)
    const only = dotsFromFiles(cloud, placed, sp)
    if (only.length) return { dots: only, spacing: sp }
  }
  const found = findDotsOffBase(cloud, { ...(sizes ? { sizes } : {}), ...(find ? { find } : {}) })
  if (state.steps.some((s) => s.enabled && s.op === 'markers' && s.params?.files !== false)) return found
  const listed = dotsFromFiles(cloud, placed, found.spacing)
  if (!listed.length) return placed.length ? { ...found, offScan: placed.length } : found
  const near = (a, b) => Math.hypot(a.centre[0] - b.centre[0], a.centre[1] - b.centre[1], a.centre[2] - b.centre[2]) < 0.6 * Math.max(a.d, b.d)
  return { ...found, dots: [...listed, ...found.dots.filter((d) => !listed.some((l) => near(l, d)))] }
}

/**
 * The cutting planes the scans' marker files hold (a P3's, K61), placed with each scan's pose: { planes: [{ k, name,
 * point, normal }] }, for "From its P3 file" beside the cutting plane through three markers (K66). Reads the small files
 * only, never the cloud.
 */
export function analysePlanes(jobDir) {
  return { planes: planesPlaced(jobDir, readState(jobDir).scans) }
}

/**
 * What the scan was made with, where it was taken through a scanner add-on (the job's capture, capture/capture.js,
 * CAPTURE.md Y13): its point distance and its marker stickers' size. null otherwise.
 */
function captureOf(jobDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(jobDir, 'job.json'), 'utf8')).capture ?? null
  } catch {
    return null
  }
}

/** Scatter (mm) past which a scan is said to be too noisy to fix: the design spec's ±0.1 mm. */
export const TOO_NOISY = 0.1
/** Scatter (mm) from which smoothing is offered: half of what smoothing may move a point by itself (ops.js smooth). */
const WORTH_SMOOTHING = 0.025

/**
 * Each finding with the steps that mend it (CLEANUP.md K89): the check's words in its order, the steps those one click
 * adds. Those of one step — the marker blocks, the mat and the loose pieces go together — are one finding. The strays
 * and the scatter are said though the check's words do not name them; smoothing is not in the one click, as it moves points.
 */
function mendsOf(words, steps, { noise, tooNoisy }) {
  const of = (test) => words.filter((w) => test.test(w))
  const by = (op, fixture = false) => steps.filter((s) => s.op === op && Boolean(s.params.fixture) === fixture)
  const mends = [
    { words: of(/^a base|^the table/), steps: by('base') },
    { words: of(/^a clamp|^clamps/), steps: by('delete', true) },
    { words: of(/marker blocks?|marker mat|apart from the part$/), steps: by('isolate') },
    { words: of(/seen twice/), steps: by('overlap') },
    { words: of(/marker dots?$/), steps: by('markers') },
    { words: ['stray points off the surface'], steps: by('strays') },
  ]
  if (noise >= WORTH_SMOOTHING && !tooNoisy) mends.push({ words: [`${noise.toFixed(3)} mm of noise`], steps: [{ op: 'smooth', params: { strength: 0.5, limit: 0.05, keepEdges: true } }] })
  return mends.filter((m) => m.words.length && m.steps.length)
}

/**
 * The scan check, on an even sample of the result (its first 400,000 points): { points, spacing, noise (mm, the
 * median scatter off a local plane), doubled (share of points in doubled layers), base (found or not), pieces,
 * colours, raw (a raw scan's signs: doubled layers, uneven spacing), words: [what it says], steps: [{ op, params }] —
 * the steps one click adds, mends: [{ words, steps }] — each finding with the steps that mend it, by itself (K89) }. scan: one of the cleanup's scans by itself, as it was read, where it stands (K82).
 */
export function checkCloud(jobDir, scan = null) {
  const whole = scan ? loadScans(jobDir, [scan]) : readCloud(resultFile(jobDir))
  const c = prefix(whole, 400000)
  const spacing = spacingOf(c.positions, c.count)
  const grid = gridFor(c, spacing)
  const fits = localFits(c, grid, 12)
  // Worked out once, shared by the readings below.
  const ctx = { count: c.count, spacing, grid, fits }
  const sorted = (a) => Array.from(a).filter(Number.isFinite).sort((x, y) => x - y)
  const sc = sorted(fits.scatter)
  const noise = sc.length ? sc[Math.floor(sc.length / 2)] : 0
  const md = sorted(fits.meanDist)
  const q = (p) => md[Math.floor(md.length * p)] ?? 0
  // How uneven the spacing is: the spread of the middle of the points' mean distances, over their median.
  const uneven = md.length ? (q(0.9) - q(0.1)) / Math.max(q(0.5), 1e-9) : 0
  const ov = overlapMask(c, {}, ctx)
  const doubled = c.count ? ov.layered / c.count : 0
  const pieces = scorePieces(c)
  // Dots looked for on the part alone: those on the table go with it, and in one click's order the dots are taken
  // after the base and the loose pieces.
  const onPart = new Uint8Array(c.count)
  let partCount = 0
  for (let i = 0; i < c.count; i++) if (pieces.labels[i] === 0) {
    onPart[i] = 1
    partCount++
  }
  // The stickers' size the scanner program's marker list records, where there is one: looked for at that size alone.
  const capture = captureOf(jobDir)
  const sizes = capture?.markerMm ? { sizes: [capture.markerMm] } : {}
  const partCloud = partCount > 100 ? pick(c, { mask: onPart }) : c
  const dots = partCount > 100 ? findDots(partCloud, sizes).dots : findDots(c, { ctx, ...sizes }).dots
  // The markers the scans' own files list on the part (K52): Revo Scan leaves a flat disc where each was, nothing to
  // find. Those on the mat go with it.
  const listed = dotsFromFiles(partCloud, markersPlaced(jobDir, scan ? [scan] : readState(jobDir).scans), spacing).filter((l) => !dots.some((d) => Math.hypot(l.centre[0] - d.centre[0], l.centre[1] - d.centre[1], l.centre[2] - d.centre[2]) < 0.6 * Math.max(l.d, d.d)))
  const raw = doubled > 0.01 || uneven > 1.2
  const words = []
  const steps = []
  // The point distance its program fused it at, said where the points read otherwise (thinned or filled since).
  const stated = capture?.spacing
  if (stated && (spacing > 1.5 * stated || spacing < stated / 1.5)) words.push(`fused by ${capture.software || 'its scanner program'} at ${stated} mm, its points now about ${+spacing.toPrecision(2)} mm apart`)
  if (pieces.base) {
    words.push('a base the part stood on')
    steps.push({ op: 'base', params: {} })
  } else if (pieces.tableApart) {
    // The table, a piece apart from the part (clusters.js tableApart, K75): taken by its plane, with what lies past it.
    const { point, normal, tolerance } = pieces.tableApart
    words.push('the table under the part, apart from it')
    steps.push({ op: 'base', params: { plane: { point, normal }, tolerance } })
  }
  // A clamp or a block standing on the base against the part, one piece with it (fixture.js, K75): taken where the scan
  // tells it apart (its colour, scatter or spacing); else kept, and the cleanup's check of itself says it is unsure.
  const clamps = joinedFixtures(c, pieces).filter((f) => f.cut)
  if (clamps.length) {
    words.push(clamps.length === 1 ? 'a clamp against the part' : 'clamps against the part')
    for (const f of clamps) steps.push({ op: 'delete', params: { selection: f.selection, fixture: true } })
  }
  // Marker blocks (clusters.js markerPieces) go whatever their size, by a point on each; the part, smaller than a
  // chain of them perhaps, is kept by a point on it.
  const markers = pieces.pieces.filter((p) => p.kind === 'marker')
  const blocks = markers.filter((p) => !p.mat)
  const mat = markers.length - blocks.length
  const loose = pieces.pieces.filter((p) => p.kind !== 'part' && p.kind !== 'marker' && p.kind !== 'base').length
  // Large pieces standing apart (K75: on 3aed2317 a piece 22 % of the part's size, on e529f51d the table 66 mm under
  // a part on a stand the scan did not see, 61 %): neither against the part nor on a base. Isolation takes pieces
  // under 15 % of the part's size; these are named for it to take whatever their size.
  const away = pieces.pieces.filter((p) => p.kind === 'unknown')
  if (blocks.length) words.push(`${blocks.length} marker block${blocks.length === 1 ? '' : 's'} round the part`)
  if (mat) words.push(mat === 1 ? 'the marker mat round the part' : `the marker mat round the part, in ${mat} pieces`)
  // How near the blocks come to the base, mm: they stand on it, so the base is real even where the part stands off it
  // on something the scan did not see (beforerun.js). null without both.
  let blocksOnBase = null
  if (blocks.length && pieces.base) {
    const ks = new Set(blocks.map((p) => p.k))
    const { point, normal } = pieces.base
    const P = c.positions
    blocksOnBase = Infinity
    for (let i = 0; i < c.count; i++) {
      if (!ks.has(pieces.labels[i])) continue
      const h = Math.abs((P[3 * i] - point[0]) * normal[0] + (P[3 * i + 1] - point[1]) * normal[1] + (P[3 * i + 2] - point[2]) * normal[2])
      if (h < blocksOnBase) blocksOnBase = h
    }
    blocksOnBase = +blocksOnBase.toFixed(3)
  }
  if (loose) words.push(`${loose} piece${loose === 1 ? '' : 's'} apart from the part`)
  // How many of the pieces the isolation names are marker pieces: they come first (beforerun.js takes only those from
  // a mesh).
  let markerPieces = 0
  if (markers.length || loose) {
    const named = [...markers, ...away].slice(0, 50)
    markerPieces = Math.min(markers.length, named.length)
    const at = pointsOf(c, pieces.labels, [0, ...named.map((p) => p.k)])
    steps.push({ op: 'isolate', params: { rate: 15, ...(named.length ? { keep: [at.get(0)], remove: named.map((p) => at.get(p.k)) } : {}) } })
  }
  if (doubled > 0.002) {
    words.push(`${(doubled * 100).toFixed(1)} % of it seen twice, a little apart`)
    steps.push({ op: 'overlap', params: {} })
  }
  if (dots.length || listed.length) {
    const n = dots.length + listed.length
    words.push(`${n} marker dot${n === 1 ? '' : 's'}`)
    steps.push({ op: 'markers', params: dots.length ? { sizes: [...new Set(dots.map((d) => d.d))] } : {} })
  }
  // Stray points last: the pieces apart have gone by then, and what is left is single stragglers. Light on a scan
  // already processed; medium on a raw one, whose passes leave more of them, or a noisy one.
  steps.push({ op: 'strays', params: { strength: raw || noise > 0.05 ? 'medium' : 'light' } })
  // Too noisy to fix (CLEANUP.md K14): scatter past the ±0.1 mm a part is held to cannot be smoothed away within the
  // smoothing's limit (half of it). Said, with what to do; the steps are still offered.
  const tooNoisy = noise > TOO_NOISY
  if (tooNoisy) words.push(`too noisy to fix: ${noise.toFixed(2)} mm of scatter, more than the ±0.1 mm a part is held to`)
  return {
    points: whole.count,
    sampled: c.count,
    spacing: +spacing.toFixed(4),
    stated: stated ?? null,
    markerMm: capture?.markerMm ?? null,
    noise: +noise.toFixed(4),
    uneven: +uneven.toFixed(2),
    doubled: +doubled.toFixed(4),
    base: pieces.base ? { point: pieces.base.point.map((v) => +v.toFixed(3)), normal: pieces.base.normal.map((v) => +v.toFixed(4)) } : null,
    pieces: pieces.pieces.length,
    blocks: blocks.length,
    markerPieces,
    blocksOnBase,
    dots: dots.length + listed.length,
    colours: Boolean(whole.colors),
    raw,
    tooNoisy,
    words,
    steps,
    mends: mendsOf(words, steps, { noise, tooNoisy }),
  }
}
