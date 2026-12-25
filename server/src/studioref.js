// SPDX-License-Identifier: AGPL-3.0-only
// A reference in Studio (PARITY.md X9): a CAD part, or another scan, beside the
// one worked on. It is no body of the part: nothing of it is built, measured or
// written, it stands in the window to be modelled against, and the scan is laid
// on it — by best fit, by pairs of places clicked on both, or by three of its
// faces as datums (datums.js, ROADMAP.md B7).
//
// By the app's own numbers. The engine has a best fit of its own
// (deviation_align), but onto the one reference its deviation is read against,
// and opening another there (deviation_open_reference) begins its history anew:
// Undo would be gone. Here the rough fit is the cleanup's (cloud/register.js)
// and the close one point to surface, on the reference's own triangles; the
// engine then moves the scan by it in one step that Undo takes back.
//
// Kept in the part's folder until it is taken away: studio-reference.bin, as
// faces.bin is written (stepfaces.js), and studio-reference.json beside it.

import fs from 'node:fs'
import path from 'node:path'
import { outline } from '../public/facemesh.js'
import { nearestOn } from '../public/mesh/signed.js'
import { after, back, between, placed, pointed } from '../public/studio/rigid.js'
import { writeFileAtomic } from './atomic.js'
import { overSurface } from './cloud/placeadded.js'
import { applyTo, compose, fitSteady, intrusion, invert, measure, pairsPose, poseFrom, prepareScan, rodrigues, solve6, voxelFor } from './cloud/register.js'
import { datumRules, setBy } from './datums.js'
import { elementOf, readFaces, wholeRound } from './measured.js'
import { readCloudPly } from './scancheck.js'
import { scanTriangles } from './scanfile.js'
import { packFaces, writeStepFaces } from './stepfaces.js'
import { stlCorners } from './verify.js'

export const REFERENCE_FILE = 'studio-reference.bin'
const NOTE = 'studio-reference.json'
/** What can be one: a CAD part, or a scan with triangles. */
export const REFERENCE_EXT = ['step', 'stp', 'stl', 'ply', 'obj', '3mf']
/** Triangles a reference may have: more would not turn smoothly in the window beside the scan. */
export const MOST_TRIANGLES = 3e6

const bad = (message) => Object.assign(new Error(message), { code: 'bad' })
const r9 = (v) => +v.toFixed(9)

// ---- kept

/** { name, faces, flat (whether it has faces to pick), triangles, size, pose (where it stands: rigid.js, null as its file has it), seq } or null. */
export function referenceIn(dir) {
  try {
    const note = JSON.parse(fs.readFileSync(path.join(dir, NOTE), 'utf8'))
    return fs.existsSync(path.join(dir, REFERENCE_FILE)) ? note : null
  } catch {
    return null
  }
}
export function keepReference(dir, note) {
  writeFileAtomic(path.join(dir, NOTE), JSON.stringify(note))
  return note
}
/** Two places of the scan so near are one: Undo brings back the same numbers, a part opened again nearly so. */
const SAME = 1e-6
const samePose = (a, b) => (between(a, b) ? Object.entries(between(a, b)) : []).every(([k, list]) => list.every((v, i) => Math.abs(v - (k === 'r' && i % 4 === 0 ? 1 : 0)) < SAME))
/** So many places of the scan are remembered with where the reference stood then. */
const PLACES_KEPT = 200
/**
 * What is kept of a reference, as it stands with the scan where it lies now (scan: its pose) after so many steps of the history.
 * One the scan was laid on goes along when that is aligned again (anew); one that was not stays as its file has it. How it stood
 * is kept with each place of the scan (places: [{ steps, scan, pose, laid }]; at: which it is now), for Undo and Redo to bring back:
 * by the steps too, as the scan may be aligned again to where it once lay. since: the session they are of; another begins with
 * the one place, where the part was kept.
 */
export function standsWith(note, scan, { steps = 0, anew = false, since = null } = {}) {
  let places = note.places ?? [{ steps, scan, pose: note.pose ?? null, laid: Boolean(note.pose) }]
  let last = places[note.at ?? places.length - 1]
  if (note.places && note.since !== since) {
    if (!samePose(last.scan, scan)) last = places.findLast((p) => samePose(p.scan, scan)) ?? last
    places = [(last = { ...last, steps: 0 })]
  }
  const same = places.flatMap((p, i) => (samePose(p.scan, scan) ? [i] : []))
  const at = same.findLast((i) => places[i].steps <= steps) ?? same.at(-1) ?? -1
  if (at >= 0 && (!anew || samePose(last.scan, scan))) return { ...note, since, places, at, pose: places[at].pose, laid: places[at].laid }
  const now = { steps, scan, laid: last.laid, pose: last.laid ? after(between(last.scan, scan), last.pose) : last.pose }
  // Aligned anew, what was undone before is not done again.
  const before = anew ? places.filter((p) => p === last || p.steps < steps) : places
  const all = [...before, now].slice(-PLACES_KEPT)
  return { ...note, since, places: all, at: all.length - 1, pose: now.pose, laid: now.laid }
}
/** It stood elsewhere, with the scan where it is: pose; laid: whether the scan lies on it there. */
export function stoodAt(note, scan, pose, laid = pose !== null, how = {}) {
  const now = standsWith(note, scan, how)
  return { ...now, places: now.places.with(now.at, { ...now.places[now.at], pose, laid }), pose, laid }
}
/** As the window is told it. */
export const toldOf = ({ places: _p, at: _a, since: _s, ...note }) => note
export function dropReference(dir) {
  for (const f of [NOTE, REFERENCE_FILE]) fs.rmSync(path.join(dir, f), { force: true })
}
/** A pose as rigid.js has it, from outside: a turn and a move, or null. Throws where it is neither. */
export function poseGiven(pose) {
  if (pose === null) return null
  const { r, t } = pose ?? {}
  const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && Math.abs(v) < 1e7)
  if (!numbers(r, 9) || !numbers(t, 3)) throw bad('A pose is { r: nine numbers, t: three }.')
  // Each row as long as one, square to the next, and right-handed.
  const rows = [r.slice(0, 3), r.slice(3, 6), r.slice(6, 9)]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const third = [rows[0][1] * rows[1][2] - rows[0][2] * rows[1][1], rows[0][2] * rows[1][0] - rows[0][0] * rows[1][2], rows[0][0] * rows[1][1] - rows[0][1] * rows[1][0]]
  if (rows.some((x, i) => Math.abs(dot(x, x) - 1) > 1e-4 || Math.abs(dot(x, rows[(i + 1) % 3])) > 1e-4) || dot(third, rows[2]) < 0) throw bad('That pose bends or mirrors the reference.')
  return { r, t }
}

/** A file read as a reference, into file (as faces.bin): { faces, flat, triangles, size }. In a worker. */
export async function readReference({ from, file }) {
  if (/\.(step|stp)$/i.test(from)) await writeStepFaces({ step: from, file })
  else {
    const got = scanTriangles(from)
    if (!got?.triangles?.length) throw bad('That file holds no triangles: a reference is a STEP file, or a scan with a surface.')
    if (got.triangles.length / 3 > MOST_TRIANGLES) throw bad(`That scan has ${Math.round(got.triangles.length / 3e5) / 10} million triangles, and a reference takes ${MOST_TRIANGLES / 1e6}: reduce it first.`)
    writeFileAtomic(file, packFaces(ofTriangles(got)))
  }
  const part = readFaces(file)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < part.soup.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], part.soup[i])
    hi[i % 3] = Math.max(hi[i % 3], part.soup[i])
  }
  return { faces: part.faces.length, flat: part.faces.some((f) => f.kind === 'plane'), triangles: part.indices.length / 3, size: hi.map((v, k) => +(v - lo[k]).toFixed(3)) }
}
/** A mesh as stepfaces.js packs a part: one face of no kind, each corner its triangle's own normal. */
function ofTriangles({ positions: P, triangles: T }) {
  const positions = new Float32Array(3 * T.length)
  const normals = new Float32Array(3 * T.length)
  const indices = new Uint32Array(T.length)
  for (let i = 0; i < T.length; i++) {
    indices[i] = i
    for (let a = 0; a < 3; a++) positions[3 * i + a] = P[3 * T[i] + a]
  }
  for (let o = 0; o + 8 < positions.length; o += 9) {
    const [u, v] = [3, 6].map((k) => [0, 1, 2].map((a) => positions[o + k + a] - positions[o + a]))
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n) || 1
    for (let k = 0; k < 9; k++) normals[o + k] = n[k % 3] / l
  }
  return { faces: [{ kind: 'other', area: 0, at: [...positions.subarray(0, 3)], way: [0, 0, 0], meets: [], tris: [0, T.length / 3] }], positions, normals, indices, edges: new Float32Array(0) }
}

// ---- the scan laid on it

/** Places of the scan the close fit goes by. */
const PLACES = 30_000
/** How far a place may lie from the reference to count, mm: in turn, the last where the fit is read. */
const GATES = [4, 2, 1, 0.5]
/** Closer than this to a face's rim (mm, or a tenth of the face), a point is not taken for the face's. */
const RIM = 0.5
const FEWEST_ON = 30

const rigidOf = (T) => ({ r: [T[0], T[4], T[8], T[1], T[5], T[9], T[2], T[6], T[10]].map(r9), t: [T[12], T[13], T[14]].map(r9) })
const matrixOf = (m) => (m ? poseFrom(m.r, m.t) : poseFrom([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]))

/** The scan's places with the way each faces: over its triangles evenly, a coarse mesh's flats too; or a cloud's own points. move: from where the file has it to where it lies. */
export function placesOf({ stl = null, ply = null, move = null }) {
  let got
  if (stl) got = overSurface(stlCorners(fs.readFileSync(stl)), PLACES)
  else {
    const c = readCloudPly(ply)
    const step = Math.max(1, Math.floor(c.count / PLACES))
    const n = Math.floor(c.count / step)
    got = { P: new Float32Array(3 * n), N: c.normals ? new Float32Array(3 * n) : null, n }
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) (got.P[3 * i + a] = c.positions[3 * i * step + a], got.N && (got.N[3 * i + a] = c.normals[3 * i * step + a]))
  }
  if (move)
    for (let i = 0; i < 3 * got.n; i += 3) {
      got.P.set(placed(move, got.P.subarray(i, i + 3)), i)
      got.N?.set(pointed(move, got.N.subarray(i, i + 3)), i)
    }
  return got
}

/**
 * The close fit: places moved from T0 so that they lie on the reference's surface, each drawn to the nearest of it
 * that looks its way. Those far off count less than their distance (Huber), so that a boss the reference lacks does
 * not pull the scan to it. { T, gate }.
 */
export function layClose({ P, N, n }, tree, T0, gates = GATES) {
  let T = T0
  for (const gate of gates) {
    for (let round = 0; round < 25; round++) {
      const H = Array.from({ length: 6 }, () => new Array(6).fill(0))
      const b = new Array(6).fill(0)
      const c = [0, 0, 0]
      const at = []
      for (let i = 0; i < n; i++) {
        const p = applyTo(T, P[3 * i], P[3 * i + 1], P[3 * i + 2])
        const way = N && [0, 1, 2].map((a) => T[a] * N[3 * i] + T[4 + a] * N[3 * i + 1] + T[8 + a] * N[3 * i + 2])
        const hit = nearestOn(tree, p, way, gate)
        if (hit) at.push([p, hit])
      }
      if (at.length < FEWEST_ON) return { T, few: true }
      for (const [p] of at) for (let a = 0; a < 3; a++) c[a] += p[a] / at.length
      const wide = gate / 4
      for (const [p, { foot, triangle }] of at) {
        const o = 9 * triangle
        const S = tree.soup
        const [u, v] = [3, 6].map((k) => [0, 1, 2].map((a) => S[o + k + a] - S[o + a]))
        const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        const l = Math.hypot(...nrm)
        if (!l) continue
        const [x, y, z] = nrm.map((w) => w / l)
        const r = (p[0] - foot[0]) * x + (p[1] - foot[1]) * y + (p[2] - foot[2]) * z
        const w = Math.abs(r) <= wide ? 1 : wide / Math.abs(r)
        const q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]
        const J = [q[1] * z - q[2] * y, q[2] * x - q[0] * z, q[0] * y - q[1] * x, x, y, z]
        for (let i = 0; i < 6; i++) {
          b[i] -= w * J[i] * r
          for (let k = 0; k < 6; k++) H[i][k] += w * J[i] * J[k]
        }
      }
      // A little damping: a scan that can slide along the reference (a flat, a cylinder) is not thrown far.
      const size = H.reduce((s, h, i) => s + h[i], 0)
      for (let i = 0; i < 6; i++) H[i][i] += 1e-6 * size + 1e-9
      const x = solve6(H, b)
      if (!x) return { T, few: true }
      const R = rodrigues(x.slice(0, 3))
      T = compose(poseFrom(R, [0, 1, 2].map((k) => c[k] + x[3 + k] - (R[3 * k] * c[0] + R[3 * k + 1] * c[1] + R[3 * k + 2] * c[2]))), T)
      if (Math.hypot(...x.slice(0, 3)) < 2e-6 && Math.hypot(...x.slice(3)) < 2e-4) break
    }
  }
  return { T }
}

/** How the scan lies then: { near (% of it within reach of the reference), within (% within ±tol, of those), rms (mm, over those within reach) }. */
export function readLie({ P, N, n }, tree, T, tol, reach = GATES.at(-1)) {
  let [near, within, sum] = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const way = N && [0, 1, 2].map((a) => T[a] * N[3 * i] + T[4 + a] * N[3 * i + 1] + T[8 + a] * N[3 * i + 2])
    const hit = nearestOn(tree, applyTo(T, P[3 * i], P[3 * i + 1], P[3 * i + 2]), way, reach)
    if (!hit) continue
    near++
    sum += hit.d * hit.d
    if (Math.abs(hit.d) <= tol) within++
  }
  return { near: +((100 * near) / n).toFixed(1), within: near ? +((100 * within) / n).toFixed(1) : 0, rms: near ? +Math.sqrt(sum / near).toFixed(4) : null }
}

/** The rough fit with nothing said: the cleanup's, both ways round, the better taken (cloud/align.js alignShape has why). { T, ambiguous } or null. */
function layRoughly(scan, soup) {
  const ref = overSurface(soup, PLACES)
  const v = voxelFor(scan.P, scan.n, 8000)
  const src = prepareScan(scan.P, scan.n, v, { N: scan.N })
  const dst = prepareScan(ref.P, ref.n, v, { N: ref.N })
  const judge = (T) => measure(src.vox.P, src.vox.n, T, dst.vox.P, dst.vox.N, dst.grid, 1.5 * v, 1, src.vox.N).overlap - 20 * Math.max(intrusion(src, T, dst, 1.5 * v, 6 * v), intrusion(dst, invert(T), src, 1.5 * v, 6 * v))
  return (
    [fitSteady(src, dst), fitSteady(dst, src)]
      .map((x, i) => x && { T: i ? invert(x.T) : x.T, ambiguous: x.ambiguous })
      .filter(Boolean)
      .map((x) => ({ ...x, score: judge(x.T) }))
      .sort((a, b) => b.score - a.score)[0] ?? null
  )
}

/** The scan's places on some of the reference's faces, clear of their rims. */
function placesOn(part, scan, T, which) {
  const has = new Set(which)
  const area = which.reduce((s, i) => s + part.faces[i].area, 0)
  const clear = Math.min(RIM, Math.sqrt(area) / 10)
  const ends = outline(part, which)
  const out = []
  for (let i = 0; i < scan.n; i++) {
    const p = applyTo(T, scan.P[3 * i], scan.P[3 * i + 1], scan.P[3 * i + 2])
    const way = scan.N && [0, 1, 2].map((a) => T[a] * scan.N[3 * i] + T[4 + a] * scan.N[3 * i + 1] + T[8 + a] * scan.N[3 * i + 2])
    const hit = nearestOn(part.tree, p, way)
    if (hit && has.has(part.faceOf[hit.triangle]) && !byRim(hit.foot, ends, clear)) out.push(...p)
  }
  return Float64Array.from(out)
}
function byRim(p, E, clear) {
  for (let o = 0; o < E.length; o += 6) {
    const d = [E[o + 3] - E[o], E[o + 4] - E[o + 1], E[o + 5] - E[o + 2]]
    const q = [p[0] - E[o], p[1] - E[o + 1], p[2] - E[o + 2]]
    const l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
    const k = l ? Math.max(0, Math.min(1, (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / l)) : 0
    if (Math.hypot(q[0] - k * d[0], q[1] - k * d[1], q[2] - k * d[2]) < clear) return true
  }
  return false
}

const WHY = { flat: 'The first face must be flat.', kind: 'A datum is a flat or a round face.', apart: 'That is no one flat or round face.', across: 'The second and third face must stand across the first.', square: 'A round datum must stand square on the first face.', same: 'The second and third face set the part the same way: pick another.' }

/**
 * The scan laid on the reference: file, its faces; scan: { stl | ply, move }, where the places lie now; pose, where the
 * reference stands; how: 'best', 'points' (pairs: [{ scan, reference }], both as they are seen) or 'datums' (faces: the
 * numbers of three); close: false leaves the pairs' own fit; tol: ± mm. Returns { move: the scan's, from where it
 * lies now, rigid.js; pairs: how far each pair is left apart; ambiguous; near, within, rms (readLie) }. In a worker.
 */
export function layOnReference({ file, scan: from, pose = null, how = 'best', pairs = [], faces = [], close = true, tol = 0.1 }) {
  const part = readFaces(file)
  const scan = placesOf(from)
  const out = { ambiguous: false }
  // Worked out in the reference's own frame, and given in the one seen.
  const home = pose && back(pose)
  let T
  if (how === 'points') {
    const own = pairs.map((p) => placed(home, p.reference))
    const first = pairsPose(pairs.map((p) => p.scan), own)
    T = first.pose
    // Wider at first where the pairs themselves are far off: a click is a few tenths out, on a coarse scan more.
    if (close) T = layClose(scan, part.tree, T, [Math.max(GATES[0], 2 * first.rms), ...GATES.slice(1)]).T
    out.pairs = pairs.map((p, i) => +Math.hypot(...applyTo(T, ...p.scan).map((v, k) => v - own[i][k])).toFixed(3))
  } else {
    const rough = how === 'datums' ? nearNow(scan, part.tree, home) : null
    const found = rough ?? layRoughly(scan, part.soup)
    if (!found) throw bad('The scan was not found on that reference: is it the same part, in millimetres? Three pairs of places lay it by hand.')
    const got = layClose(scan, part.tree, found.T)
    if (got.few) throw bad('Too little of the scan lies on that reference. Three pairs of places lay it by hand.')
    out.ambiguous = Boolean(found.ambiguous)
    T = how === 'datums' ? layByDatums(part, scan, got.T, faces) : got.T
  }
  return { ...out, move: after(pose, rigidOf(T)), ...readLie(scan, part.tree, T, tol) }
}
/** Where the scan lies on the reference already: its place now, to go on from; else null. */
function nearNow(scan, tree, home) {
  const T = matrixOf(home)
  return readLie(scan, tree, T, 1, 2).within > 50 ? { T, ambiguous: false } : null
}
function layByDatums(part, scan, T0, faces) {
  if (faces.length !== 3 || faces.some((i) => !part.faces[i])) throw bad('Three faces of the reference are needed.')
  const groups = faces.map((i) => wholeRound(part, [i]))
  const elements = groups.map((g) => elementOf(part, g))
  const odd = elements.find((e) => e.why)
  const why = odd?.why ?? datumRules(elements).why
  if (why) throw bad(WHY[why] ?? WHY.kind)
  let T = T0
  // The places on each face are chosen as the scan lies: set, and chosen again, until it moves no more.
  for (let round = 0; round < 5; round++) {
    const got = setBy(elements, groups.map((g) => placesOn(part, scan, T, g)))
    if (got.missing) throw bad(`Too little of the scan lies on ${got.missing.length > 1 ? 'those faces' : 'one of those faces'}: ${got.missing.map((i) => 'ABC'[i]).join(', ')}.`)
    const { R, t } = got.move
    T = compose(poseFrom(R.flat(), t), T)
    if (Math.hypot(...t) < 0.002) break
  }
  return T
}
