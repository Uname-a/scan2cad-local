// SPDX-License-Identifier: AGPL-3.0-only
// A scan of several parts asked about and taken apart (ROADMAP.md A9): what
// severalparts.js finds in a job's scan kept beside its look, for the window
// to ask by with a picture, and, on the person's yes, each part written out
// as a scan of its own.
//
// Each is written as the scan has it: a mesh's own triangles, a cloud's own
// points with what they carry, in the file's units and its coordinates. So
// the parts, each modelled by itself and exported in the scan's coordinates
// (scanframe.js), lie to each other as they lay on the table
// (stepassembly.js). The table, marker blocks and loose bits go into none.
//
// Nothing here decides: the parts are written for the numbers named, and what
// makes jobs of them (jobs.js splitInto) takes files whoever made them.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { writePly } from './cloud/clean.js'
import { LOOK_FACTS, LOOK_SHAPE, MAX_LOOK_BYTES, lookKey, lookScans, lookUnits } from './look.js'
import { findParts, labelsAt, readForParts } from './severalparts.js'
import { MM_PER } from './units.js'

/** What was found, kept in the job's folder: the facts, and what each thing the look draws is of (a byte each: 0 none, else the part's number). */
export const PARTS_FACTS = 'parts.json'
export const PARTS_LABELS = 'parts.bin'
/** The parts written out, in the job's folder, until its jobs are made of them. */
export const PARTS_FOLDER = 'parts'

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Whether a job is one to ask about at all: a scan of its own to model whole, nothing on it said to be cut or cleaned another way. */
export function askable(job) {
  return !job.pieces && !job.broken && !job.plan && !['clean', 'inspect'].includes(job.purpose) && !job.prepare?.box && !job.prepare?.marks
}

const keyOf = (found, mm) => `${lookKey(found)}/${mm}`
const unitsOf = (dir, job) => {
  const look = readJson(path.join(dir, LOOK_FACTS))
  return { look, mm: MM_PER[lookUnits(look, job.units).units] ?? 1 }
}

/**
 * What a job's scan holds, kept in dir (parts.json, parts.bin) and given: { v, key, parts: [{ k (its number, from 1),
 * size (mm, longest side first), share (of the largest one's surface), min, max (the file's units) }] — empty where it
 * holds one part, or none to tell —, left: { table, markers, loose }, why }. Seconds on a large scan: run in a worker,
 * after its look (scanwork.js partsApart).
 */
export function readParts({ dir, inputDir, job = {} }) {
  const found = lookScans(inputDir, job)
  const { look, mm } = unitsOf(dir, job)
  const facts = { v: 1, key: keyOf(found, mm), parts: [], left: { table: false, markers: 0, loose: 0 }, why: [] }
  const keep = (labels) => {
    if (labels) writeFileAtomic(path.join(dir, PARTS_LABELS), labels)
    else fs.rmSync(path.join(dir, PARTS_LABELS), { force: true })
    writeFileAtomic(path.join(dir, PARTS_FACTS), JSON.stringify(facts))
    return facts
  }
  const file = found.scans[0]
  if (!file || found.scans.length > 1 || found.pieces || found.reference || !['mesh', 'cloud'].includes(found.kind) || !look?.shown || fs.statSync(file).size > MAX_LOOK_BYTES) return keep(null)
  const r = findParts(readForParts(file, found.kind), mm)
  facts.why = r.why
  if (r.parts.length < 2) return keep(null)
  facts.parts = r.parts.map((p, i) => ({ k: i + 1, size: p.size, share: p.share, min: p.min, max: p.max }))
  facts.left = r.left
  return keep(drawnLabels(path.join(dir, LOOK_SHAPE), look, r))
}

/** Of which part each triangle or point the look draws is: a byte each. */
function drawnLabels(shapeFile, look, r) {
  const b = fs.readFileSync(shapeFile)
  const shape = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const each = look.shown.kind === 'mesh' ? 3 : 1
  const count = Math.floor(shape.length / (3 * each))
  const { origin, mm } = r.found
  const at = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) {
    let v = 0
    for (let c = 0; c < each; c++) v += shape[3 * (each * i + c) + a] / each
    at[3 * i + a] = (v + look.origin[a] - origin[a]) * mm
  }
  const labels = labelsAt({ positions: at, count }, r.found)
  return Buffer.from(Uint8Array.from(labels, (l) => (l < 0 ? 0 : r.partOf[l])))
}

/** The facts kept for a job's scan as it is now, or null: not read yet, or the file or its units have changed since. */
export function keptParts(dir, inputDir, job = {}) {
  const facts = readJson(path.join(dir, PARTS_FACTS))
  if (facts?.v !== 1) return null
  try {
    if (facts.key !== keyOf(lookScans(inputDir, job), unitsOf(dir, job).mm)) return null
  } catch {
    return null
  }
  if (facts.parts.length && !fs.existsSync(path.join(dir, PARTS_LABELS))) return null
  return facts
}

/** Those files put away. */
export function dropParts(dir) {
  for (const f of [PARTS_FACTS, PARTS_LABELS, PARTS_FOLDER]) fs.rmSync(path.join(dir, f), { recursive: true, force: true })
}

/**
 * The parts numbered in `wanted` written out, each a scan by itself in dir/parts: a binary STL of its triangles, or a
 * binary PLY of its points. Found again as readParts found them: the same file read the same way gives the same parts.
 * Returns [{ k, file, size, min, max (the file's units), count (triangles or points) }].
 */
export function splitScan({ dir, inputDir, job = {}, wanted }) {
  const found = lookScans(inputDir, job)
  const { mm } = unitsOf(dir, job)
  const s = readForParts(found.scans[0], found.kind)
  const r = findParts(s, mm)
  const to = path.join(dir, PARTS_FOLDER)
  fs.rmSync(to, { recursive: true, force: true })
  fs.mkdirSync(to, { recursive: true })
  const partOf = (label) => (label < 0 ? 0 : r.partOf[label])
  let of
  if (s.T) {
    of = trianglesOf(s, r, partOf)
  } else {
    const { origin } = r.found
    const at = new Float32Array(3 * s.n)
    for (let i = 0; i < s.n; i++) for (let a = 0; a < 3; a++) at[3 * i + a] = (s.P[3 * i + a] - origin[a]) * mm
    of = Uint8Array.from(labelsAt({ positions: at, count: s.n }, r.found), partOf)
  }
  return wanted.map((k) => {
    const p = r.parts[k - 1]
    if (!p) throw new Error(`The scan holds no part ${k}.`)
    const ids = []
    for (let i = 0; i < of.length; i++) if (of[i] === k) ids.push(i)
    const file = path.join(to, `part-${k}.${s.T ? 'stl' : 'ply'}`)
    if (s.T) writeStl(file, s.P, s.T, ids)
    else writePly(file, cloudOf(s.cloud, ids), { comment: 'Scan2CAD Local: one part of a scan' })
    return { k, file, size: p.size, min: p.min, max: p.max, count: ids.length }
  })
}

/**
 * The part each triangle is of, 0 for none: that of most of its corners. On a table, a part's foot is told by the way
 * its triangles face: one lying in the table's own band is the table's, and one standing up from it goes with the part
 * it is joined to, though its corners lie on the table (a wall of two long triangles has half its corners there).
 */
function trianglesOf(s, r, partOf) {
  const { V, of: vertex, labels } = r.mesh
  const n = Math.floor(s.T.length / 3)
  const out = new Uint8Array(n)
  const base = r.found.base
  const at = Uint8Array.from(labels, partOf)
  const height = (v) => [0, 1, 2].reduce((h, a) => h + (V[3 * v + a] - base.point[a]) * base.normal[a], 0)
  const feet = []
  for (let t = 0; t < n; t++) {
    const [i, j, k] = [vertex(3 * t), vertex(3 * t + 1), vertex(3 * t + 2)]
    const [a, b, c] = [at[i], at[j], at[k]]
    out[t] = a === b || a === c ? a : b === c ? b : 0
    if (!base) continue
    const low = [i, j, k].filter((v) => height(v) <= base.tolerance).length
    if (!low) continue
    const e = [0, 1, 2].map((x) => V[3 * j + x] - V[3 * i + x])
    const f = [0, 1, 2].map((x) => V[3 * k + x] - V[3 * i + x])
    const m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
    const flat = Math.abs(m[0] * base.normal[0] + m[1] * base.normal[1] + m[2] * base.normal[2]) > 0.5 * Math.hypot(...m)
    if (flat && low === 3) out[t] = 0
    else if (!flat && !out[t]) feet.push([t, i, j, k])
  }
  // Up from the part's own, triangle by triangle: the band under a wall is a few of them high at most.
  const mine = new Uint8Array(at)
  for (let pass = 0, more = feet.length > 0; more && pass < 20; pass++) {
    more = false
    for (const [t, ...ids] of feet) {
      if (out[t]) continue
      const p = ids.map((v) => mine[v]).find((x) => x > 0)
      if (!p) continue
      out[t] = p
      for (const v of ids) if (!mine[v]) mine[v] = p
      more = true
    }
  }
  return out
}

/** Some of a cloud's points, with all they carry. */
function cloudOf(cloud, ids) {
  const out = { count: ids.length }
  for (const [key, v] of Object.entries(cloud)) {
    if (!ArrayBuffer.isView(v) || !(v.length >= cloud.count) || v.length % cloud.count) continue
    const w = v.length / cloud.count
    const some = new v.constructor(w * ids.length)
    for (let j = 0; j < ids.length; j++) for (let a = 0; a < w; a++) some[w * j + a] = v[w * ids[j] + a]
    out[key] = some
  }
  return out
}

/** Some of a mesh's triangles as a binary STL. Its header names no unit: the job says it. */
function writeStl(file, P, T, ids) {
  const buf = Buffer.alloc(84 + 50 * ids.length)
  buf.write('Scan2CAD Local: one part of a scan', 0, 'latin1')
  buf.writeUInt32LE(ids.length, 80)
  ids.forEach((t, j) => {
    const o = 84 + 50 * j
    const v = [0, 1, 2].map((c) => [0, 1, 2].map((a) => P[3 * T[3 * t + c] + a]))
    const [e, f] = [1, 2].map((c) => v[c].map((x, a) => x - v[0][a]))
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
    const l = Math.hypot(...n) || 1
    for (let a = 0; a < 3; a++) {
      buf.writeFloatLE(n[a] / l, o + 4 * a)
      for (let c = 0; c < 3; c++) buf.writeFloatLE(v[c][a], o + 12 + 12 * c + 4 * a)
    }
  })
  writeFileAtomic(file, buf)
}
