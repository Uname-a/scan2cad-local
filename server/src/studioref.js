// SPDX-License-Identifier: AGPL-3.0-only
// A reference in Studio (PARITY.md X9): a CAD part, or another scan, beside the
// one worked on. It is no body of the part: nothing of it is built, measured or
// written, it stands in the window to be modelled against, and the scan is laid
// on it — by best fit, by pairs of places clicked on both, or by three of its
// faces as datums (datums.js, ROADMAP.md B7).
//
// The engine holds it and moves the scan onto it, closely (studiobeside.js,
// studiolay.js). Here is what the engine has not, or has worse: the faces to
// draw and click on; the way round the scan lies on it, looked for on its shape
// alone (cloud/register.js: of a part seen in part the engine's own search is
// wrong more often); the three faces as datums, and pairs with no fit after
// them; how the scan lies then, and whether its mirror image would lie closer.

import fs from 'node:fs'
import { outline } from '../public/facemesh.js'
import { nearestOn } from '../public/mesh/signed.js'
import { after, back, placed, pointed } from '../public/studio/rigid.js'
import { writeFileAtomic } from './atomic.js'
import { eigen3 } from './cloud/grid.js'
import { overSurface } from './cloud/placeadded.js'
import { applyTo, compose, fitSteady, intrusion, invert, measure, pairsPose, poseFrom, prepareScan, rodrigues, solve6, voxelFor } from './cloud/register.js'
import { datumRules, setBy } from './datums.js'
import { elementOf, readFaces, wholeRound } from './measured.js'
import { readCloudPly } from './scancheck.js'
import { scanTriangles } from './scanfile.js'
import { packFaces, writeStepFaces } from './stepfaces.js'
import { stlCorners } from './verify.js'

/** What can be one: a CAD part, or a scan with triangles. */
export const REFERENCE_EXT = ['step', 'stp', 'stl', 'ply', 'obj', '3mf']
/** Triangles a reference may have: more would not turn smoothly in the window beside the scan. */
export const MOST_TRIANGLES = 3e6

const bad = (message) => Object.assign(new Error(message), { code: 'bad' })
const r12 = (v) => +v.toFixed(12)

// ---- read

/** A file read as a reference, into file (as faces.bin): { faces, flat, triangles, size }; scale: a mesh's own unit in mm. In a worker. */
export async function readReference({ from, file, scale = 1 }) {
  if (/\.(step|stp)$/i.test(from)) await writeStepFaces({ step: from, file })
  else {
    let got
    try {
      got = scanTriangles(from)
    } catch (err) {
      throw bad(`That file could not be read as a scan (${err.message}).`)
    }
    if (!got?.triangles?.length) throw bad('That file holds no triangles: a reference is a STEP file, or a scan with a surface.')
    if (got.triangles.length / 3 > MOST_TRIANGLES) throw bad(`That scan has ${Math.round(got.triangles.length / 3e5) / 10} million triangles, and a reference takes ${MOST_TRIANGLES / 1e6}: reduce it first.`)
    const positions = scale === 1 ? got.positions : Float32Array.from(got.positions, (v) => v * scale)
    writeFileAtomic(file, packFaces(ofTriangles({ ...got, positions })))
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

const rigidOf = (T) => ({ r: [T[0], T[4], T[8], T[1], T[5], T[9], T[2], T[6], T[10]].map(r12), t: [T[12], T[13], T[14]].map(r12) })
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

/** Where a place of the scan comes to lie on the reference, or null: none of it within reach. */
function hitOf({ P, N }, i, tree, T, reach) {
  const way = N && [0, 1, 2].map((a) => T[a] * N[3 * i] + T[4 + a] * N[3 * i + 1] + T[8 + a] * N[3 * i + 2])
  return nearestOn(tree, applyTo(T, P[3 * i], P[3 * i + 1], P[3 * i + 2]), way, reach)
}
/** Of each place, 1 where it lies within the tolerance then. */
const withinAt = (scan, tree, T, tol) => Uint8Array.from({ length: scan.n }, (_, i) => Number(Math.abs(hitOf(scan, i, tree, T, tol)?.d ?? Infinity) <= tol))
/** How the scan lies then: { near (% of it within reach of the reference), within (% within ±tol, of all of it), rms (mm, over those within reach) }. */
export function readLie(scan, tree, T, tol, reach = GATES.at(-1)) {
  const { n } = scan
  let [near, within, sum] = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const hit = hitOf(scan, i, tree, T, reach)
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
  // No finer than the reference bears: a scan read in inches would have it cut into nothing but gaps, for minutes.
  const v = Math.max(voxelFor(scan.P, scan.n, 8000), voxelFor(ref.P, ref.n, 30_000))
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
    const hit = nearestOn(part.tree, p, way, GATES[0])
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
 * reference stands; how: 'rough' (which way round, to be fitted closely after), 'points' (by the pairs alone:
 * [{ scan, reference }], both as they are seen) or 'datums' (faces: the numbers of three). Returns { move: the scan's,
 * from where it lies now, rigid.js; ambiguous }; null where it is not found ('rough'). In a worker.
 */
export function layOnReference({ file, scan: from, pose = null, how = 'rough', pairs = [], faces = [] }) {
  // Worked out in the reference's own frame, and given in the one seen.
  const home = pose && back(pose)
  const seen = (T) => after(pose, rigidOf(T))
  if (how === 'points') return { ambiguous: false, move: seen(pairsPose(pairs.map((p) => p.scan), pairs.map((p) => placed(home, p.reference))).pose) }
  const part = readFaces(file)
  // What cannot be datums is said before anything is looked for.
  const datums = how === 'datums' ? datumsOf(part, faces) : null
  const scan = placesOf(from)
  const found = (how === 'datums' ? nearNow(scan, part.tree, home) : null) ?? layRoughly(scan, part.soup)
  if (!found && how === 'rough') return null
  if (!found) throw bad('The scan was not found on that reference: is it the same part, in the same unit? Three pairs of places lay it by hand.')
  if (how === 'rough') {
    // Drawn in by fewer places: from the rough fit alone the engine's own settled up to a millimetre along a long part.
    const near = layClose(fewer(scan), part.tree, found.T)
    return { ambiguous: Boolean(found.ambiguous), move: seen(near.few ? found.T : near.T) }
  }
  const got = layClose(scan, part.tree, found.T)
  if (got.few) throw bad('Too little of the scan lies on that reference. Three pairs of places lay it by hand.')
  return { ambiguous: Boolean(found.ambiguous), move: seen(layByDatums(part, scan, got.T, datums)) }
}

/** So many places draw a rough fit in, and tell whether the scan's mirror image lies closer. */
const FEW_PLACES = 5000
/**
 * Read place by place, for the two hands of a part differ only in some: so many of them, %, lie within the tolerance in
 * the mirror image alone where it is the other hand, and so many times as many as the scan has so to itself. (Of eight
 * parts the five of the other hand had 5 to 23 %, and next to none the other way; the right ones no plane like it.)
 */
const MIRROR_MORE = 1
const MIRROR_TIMES = 5
/** Where each has so many the other has not, %, and as good as as many, the scan does not tell which hand it is. */
const MIRROR_EITHER = 0.5
const AS_GOOD = 2
const MOST_ON = 60
/**
 * How the scan lies on the reference where it is now (readLie); mirror: asked too whether its mirror image would lie
 * closer, the part of the other hand: mirrored, the % of that within the tolerance, where it is clearly more; either:
 * true, where the two differ by too little for the scan to tell. Not asked where half of what is near is out of the
 * tolerance: then it lies wrong some other way. In a worker.
 */
export function lieOnReference({ file, scan: from, pose = null, tol = 0.1, mirror = false }) {
  const part = readFaces(file)
  const scan = placesOf(from)
  const T = matrixOf(pose && back(pose))
  const out = readLie(scan, part.tree, T, tol)
  if (!mirror || out.near < FEWEST_NEAR || out.within < out.near / 2 || out.within > 100 - MIRROR_MORE) return out
  const seen = mirroredOn(part, scan, T, tol)
  const other = seen.filter((m) => m.more >= MIRROR_MORE && m.more >= MIRROR_TIMES * m.less).sort((a, b) => b.more - b.less - (a.more - a.less))[0]
  if (other) return { ...out, mirrored: other.within }
  // Of a scan that lies half beside the reference, that is what there is to say.
  return out.near >= MOST_ON && seen.some((m) => Math.min(m.more, m.less) >= MIRROR_EITHER && m.less - m.more < AS_GOOD) ? { ...out, either: true } : out
}
/** Less of the scan than this within reach of the reference, %, and it does not lie on it at all. */
export const FEWEST_NEAR = 10
function fewer({ P, N, n }) {
  const step = Math.max(1, Math.floor(n / FEW_PLACES))
  const m = Math.floor(n / step)
  const pick = (A) => A && Float32Array.from({ length: 3 * m }, (_, i) => A[3 * step * Math.floor(i / 3) + (i % 3)])
  return { P: pick(P), N: pick(N), n: m }
}
/**
 * The scan mirrored about each middle plane of the reference as it lies, and fitted closely again: { within, more, less },
 * the % of it within the tolerance, and of its places those that are so in the mirror image alone, and as it lies alone.
 */
function mirroredOn(part, scan, T, tol) {
  const few = fewer(scan)
  const { P, n } = overSurface(part.soup, FEW_PLACES)
  const sum = (of) => { let t = 0; for (let i = 0; i < 3 * n; i += 3) t += of(i); return t / n }
  const c = [0, 1, 2].map((a) => sum((i) => P[i + a]))
  const planes = eigen3([[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => sum((i) => (P[i + a] - c[a]) * (P[i + b] - c[b])))).vectors
  const was = withinAt(few, part.tree, T, tol)
  const out = []
  for (const way of planes) {
    const lies = { n: few.n, P: new Float32Array(3 * few.n), N: few.N && new Float32Array(3 * few.n) }
    for (let i = 0; i < few.n; i++) {
      const p = applyTo(T, few.P[3 * i], few.P[3 * i + 1], few.P[3 * i + 2])
      const off = 2 * (way[0] * (p[0] - c[0]) + way[1] * (p[1] - c[1]) + way[2] * (p[2] - c[2]))
      for (let a = 0; a < 3; a++) lies.P[3 * i + a] = p[a] - off * way[a]
      if (!few.N) continue
      const q = [0, 1, 2].map((a) => T[a] * few.N[3 * i] + T[4 + a] * few.N[3 * i + 1] + T[8 + a] * few.N[3 * i + 2])
      const w = 2 * (way[0] * q[0] + way[1] * q[1] + way[2] * q[2])
      for (let a = 0; a < 3; a++) lies.N[3 * i + a] = q[a] - w * way[a]
    }
    const got = layClose(lies, part.tree, matrixOf(null))
    if (got.few) continue
    const is = withinAt(lies, part.tree, got.T, tol)
    const share = (of) => +((100 * is.reduce((t, x, i) => t + (of(x, was[i]) ? 1 : 0), 0)) / few.n).toFixed(1)
    out.push({ within: share((x) => x), more: share((x, y) => x && !y), less: share((x, y) => y && !x) })
  }
  return out
}
/** Where the scan lies on the reference already: its place now, to go on from; else null. */
function nearNow(scan, tree, home) {
  const T = matrixOf(home)
  return readLie(scan, tree, T, 1, 2).within > 50 ? { T, ambiguous: false } : null
}
function datumsOf(part, faces) {
  if (faces.length !== 3 || faces.some((i) => !part.faces[i])) throw bad('Three faces of the reference are needed.')
  const groups = faces.map((i) => wholeRound(part, [i]))
  const elements = groups.map((g) => elementOf(part, g))
  const odd = elements.find((e) => e.why)
  const why = odd?.why ?? datumRules(elements).why
  if (why) throw bad(WHY[why] ?? WHY.kind)
  return { groups, elements }
}
function layByDatums(part, scan, T0, { groups, elements }) {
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
