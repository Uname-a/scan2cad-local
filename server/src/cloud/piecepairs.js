// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part scanned in pieces, placed by hand (CLEANUP.md K54). Its run merges
// the pieces on the largest, each placed by the shape the two share (pieces.js)
// or, where given, from pairs of points (K31). Where the shape does not place
// one, the pieces open in a cleanup of their own, where they are placed by
// shape, by marker dots or by three points on each; the places then come back
// to the part as pairs. Both keep a scan in millimetres in its own file's
// frame, as Banana Scan's Merge scans takes pairs, so a pair is exact: a
// point of the piece, and where its place in the cleanup puts it on the first.

import fs from 'node:fs'
import path from 'node:path'
import { classifyInputs } from '../meshprep.js'
import { piecesOf } from '../pieces.js'
import { madeByRun } from '../pipeline.js'
import { readCloud } from './store.js'
import { scanFile } from './clean.js'

/** A part's pieces as its run takes them (pipeline.js): its scans as given, not a run's copies; the first the largest. */
export function partPieces(inputDir) {
  const files = fs.existsSync(inputDir) ? fs.readdirSync(inputDir).filter((f) => !madeByRun(f) && !f.startsWith('.') && fs.statSync(path.join(inputDir, f)).isFile()) : []
  return piecesOf(classifyInputs(files.map((f) => path.join(inputDir, f))).meshes)
}

/** A rigid pose's inverse (16 numbers, column-major). */
function inverse(m) {
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0]
  r.push(-(r[0] * m[12] + r[4] * m[13] + r[8] * m[14]), -(r[1] * m[12] + r[5] * m[13] + r[9] * m[14]), -(r[2] * m[12] + r[6] * m[13] + r[10] * m[14]), 1)
  return r
}

/** a · b, 4 × 4 column-major. */
function times(a, b) {
  const out = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[4 * c + r] += a[4 * k + r] * b[4 * c + k]
  return out
}

const apply = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r])

/** count points of a cloud spread over it: the farthest from its middle, then each the farthest from those chosen. */
export function spreadPoints(P, n, count = 4) {
  if (n < count) return []
  const c = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) c[a] += P[3 * i + a] / n
  const near = new Float64Array(n)
  for (let i = 0; i < n; i++) near[i] = (P[3 * i] - c[0]) ** 2 + (P[3 * i + 1] - c[1]) ** 2 + (P[3 * i + 2] - c[2]) ** 2
  const chosen = []
  for (let k = 0; k < count; k++) {
    let best = 0
    for (let i = 1; i < n; i++) if (near[i] > near[best]) best = i
    const p = [P[3 * best], P[3 * best + 1], P[3 * best + 2]]
    chosen.push(p)
    // From here on, the distance to the nearest chosen.
    for (let i = 0; i < n; i++) {
      const d = (P[3 * i] - p[0]) ** 2 + (P[3 * i + 1] - p[1]) ** 2 + (P[3 * i + 2] - p[2]) ** 2
      near[i] = k === 0 ? d : Math.min(near[i], d)
    }
  }
  return chosen
}

const round = (p) => p.map((v) => Number(v.toFixed(4)))

/**
 * The pairs that place each piece on the first as the cleanup has them placed: { pairs ({ [piece's file name]:
 * [{ other, mesh }] }, pieces.js checkPiecePairs), pieces ([{ name, moved }]) }. first: the first piece's file name;
 * stretch: a calibration's scale per axis, which the run puts into the pieces' files before they are merged (the
 * pairs scaled so too). A piece the cleanup does not hold is left out.
 */
export function pairsFromPlaces(jobDir, state, first, { stretch = null, count = 4 } = {}) {
  const base = state.scans.find((s) => s.name === first)
  if (!base) throw new Error(`The first piece, ${first}, is not in this cleanup.`)
  const k3 = (p) => (stretch ? p.map((v, a) => v * stretch[a]) : p)
  const pairs = {}
  const pieces = []
  for (const s of state.scans) {
    if (s === base) continue
    // The piece's file frame into the first's: undo the first's place, after the piece's own.
    const rel = times(inverse(base.pose), s.pose)
    const cloud = readCloud(scanFile(jobDir, s.k), { first: 20000, only: ['positions'] })
    const points = spreadPoints(cloud.positions, cloud.count, count)
    if (points.length < 3) continue
    pairs[s.name] = points.map((p) => ({ other: round(k3(p)), mesh: round(k3(apply(rel, p))) }))
    pieces.push({ name: s.name, moved: rel.some((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) > 1e-9) })
  }
  return { pairs, pieces }
}
