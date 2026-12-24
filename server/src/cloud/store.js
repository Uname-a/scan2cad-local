// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup job's clouds on disk (CLEANUP.md K1, K3): every point the scan
// has, never thinned, with its colour, intensity, normal and the scan it came
// from where there are such. One binary file each: "S2CC", a version, a JSON
// header naming each array's place, then the arrays one after another, each
// starting on 8 bytes. A result is written in an order where any first N
// points are an even sample of the whole (a seeded shuffle), so the 3D view
// reads only the first N of each array and a selection made on them is
// mapped back by index.

import fs from 'node:fs'
import { writeFileAtomic } from '../atomic.js'

const MAGIC = 'S2CC'
const VERSION = 1

/** Each array a cloud may carry: its typed array, and how many numbers a point. */
export const ARRAYS = {
  positions: { Type: Float32Array, per: 3 },
  normals: { Type: Float32Array, per: 3 },
  colors: { Type: Uint8Array, per: 3 },
  intensity: { Type: Float32Array, per: 1 },
  // Which of the job's scans a point came from (its index in the job's list).
  scan: { Type: Uint8Array, per: 1 },
  // A cloud fused from a scanner's frames (CAPTURE.md Y19): how many frames saw
  // a point, the angle (degrees) between its normal and their view, and how far
  // they scattered along the normal (mm).
  frames: { Type: Uint16Array, per: 1 },
  angle: { Type: Float32Array, per: 1 },
  scatter: { Type: Float32Array, per: 1 },
}

const align8 = (n) => (n + 7) & ~7

/** The cloud's bounding box: { min, max, size }; zeros for no points. */
export function boundsOf(positions, n) {
  if (!n) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] }
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = positions[3 * i + a]
      if (v < min[a]) min[a] = v
      if (v > max[a]) max[a] = v
    }
  }
  return { min, max, size: max.map((v, a) => v - min[a]) }
}

/**
 * Write a cloud ({ count, positions, and any of normals, colors, intensity, scan }) with meta (kept in its header) to
 * file, whole or not at all. Returns the header.
 */
export function writeCloud(file, cloud, meta = {}) {
  const n = cloud.count
  const sections = []
  let at = 0
  for (const [name, { Type, per }] of Object.entries(ARRAYS)) {
    const a = cloud[name]
    if (!a) continue
    if (!(a instanceof Type) || a.length < n * per) throw new Error(`A cloud's ${name} is not ${n * per} numbers of its kind`)
    sections.push({ name, offset: at, bytes: n * per * Type.BYTES_PER_ELEMENT })
    at = align8(at + n * per * Type.BYTES_PER_ELEMENT)
  }
  const header = { count: n, bounds: boundsOf(cloud.positions, n), sections, ...meta }
  const json = Buffer.from(JSON.stringify(header), 'utf8')
  const start = align8(12 + json.length)
  const buf = Buffer.alloc(start + at)
  buf.write(MAGIC, 0, 'latin1')
  buf.writeUInt32LE(VERSION, 4)
  buf.writeUInt32LE(json.length, 8)
  json.copy(buf, 12)
  for (const s of sections) {
    const a = cloud[s.name]
    Buffer.from(a.buffer, a.byteOffset, s.bytes).copy(buf, start + s.offset)
  }
  writeFileAtomic(file, buf)
  return header
}

function headerAt(fd) {
  const head = Buffer.alloc(12)
  fs.readSync(fd, head, 0, 12, 0)
  if (head.toString('latin1', 0, 4) !== MAGIC) throw new Error('Not a cleanup cloud file')
  if (head.readUInt32LE(4) !== VERSION) throw new Error(`A cleanup cloud file of version ${head.readUInt32LE(4)}, not ${VERSION}`)
  const len = head.readUInt32LE(8)
  const short = () => new Error('A cleanup cloud file ends before its points do')
  const { size } = fs.fstatSync(fd)
  if (12 + len > size) throw short()
  const json = Buffer.alloc(len)
  fs.readSync(fd, json, 0, len, 12)
  const header = JSON.parse(json.toString('utf8'))
  const start = align8(12 + len)
  // What the header counts is in the file, before room is made for it (AUDIT-2026-11-30 F9).
  const whole = (v) => Number.isSafeInteger(v) && v >= 0
  if (!whole(header.count) || !Array.isArray(header.sections)) throw new Error('A cleanup cloud file whose header is damaged')
  for (const s of header.sections) {
    const kind = ARRAYS[s?.name]
    if (kind && (!whole(s.offset) || start + s.offset + header.count * kind.per * kind.Type.BYTES_PER_ELEMENT > size)) throw short()
  }
  return { header, start }
}

/** A cloud file's header alone: { count, bounds, sections, …meta }. */
export function readHeader(file) {
  const fd = fs.openSync(file, 'r')
  try {
    return headerAt(fd).header
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * A cloud file's points: the first `first` of them (all by default), and of its arrays those in `only` (all by
 * default). { count, header, positions, … }.
 */
export function readCloud(file, { first = Infinity, only = null } = {}) {
  const fd = fs.openSync(file, 'r')
  try {
    const { header, start } = headerAt(fd)
    const n = Math.min(header.count, Math.max(0, Math.floor(first)))
    const out = { count: n, header }
    for (const s of header.sections) {
      if (only && !only.includes(s.name)) continue
      const kind = ARRAYS[s.name]
      if (!kind) continue
      const bytes = n * kind.per * kind.Type.BYTES_PER_ELEMENT
      const buf = Buffer.alloc(bytes)
      let got = 0
      while (got < bytes) {
        const k = fs.readSync(fd, buf, got, bytes - got, start + s.offset + got)
        if (!k) throw new Error('A cleanup cloud file ends before its points do')
        got += k
      }
      out[s.name] = new kind.Type(buf.buffer, buf.byteOffset, n * kind.per)
    }
    return out
  } finally {
    fs.closeSync(fd)
  }
}

/** A seeded shuffle of 0 … n−1 (mulberry32, Fisher–Yates): the same order for the same n and seed. */
export function shuffled(n, seed = 1) {
  const order = new Uint32Array(n)
  for (let i = 0; i < n; i++) order[i] = i
  let a = seed >>> 0
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const t = order[i]
    order[i] = order[j]
    order[j] = t
  }
  return order
}

/** The cloud with only the points whose mask byte is set (keep = 1), or reordered by `order` (indices): a new cloud. */
export function pick(cloud, { mask = null, order = null } = {}) {
  let idx = order
  if (mask) {
    let m = 0
    for (let i = 0; i < cloud.count; i++) if (mask[i]) m++
    idx = new Uint32Array(m)
    for (let i = 0, j = 0; i < cloud.count; i++) if (mask[i]) idx[j++] = i
  }
  if (!idx) return cloud
  const out = { count: idx.length }
  for (const [name, { Type, per }] of Object.entries(ARRAYS)) {
    const a = cloud[name]
    if (!a) continue
    const b = new Type(idx.length * per)
    for (let j = 0; j < idx.length; j++) for (let k = 0; k < per; k++) b[j * per + k] = a[idx[j] * per + k]
    out[name] = b
  }
  return out
}

/** The colour a scan without any is shown in beside scans with theirs. */
export const NO_COLOUR = 170

/**
 * Several clouds one after another: one cloud. Each point's scan is its cloud's place in the list, or its number in ks,
 * or the one it had where its cloud has scans already. Colour is kept where any has it, the others' points grey
 * (NO_COLOUR); normals and intensity only where every cloud has them.
 */
export function concat(clouds, ks = null) {
  const n = clouds.reduce((s, c) => s + c.count, 0)
  const out = { count: n }
  for (const [name, { Type, per }] of Object.entries(ARRAYS)) {
    if (name === 'colors' ? !clouds.some((c) => c.colors) : name !== 'scan' && !clouds.every((c) => c[name])) continue
    const b = new Type(n * per)
    let at = 0
    clouds.forEach((c, k) => {
      if (name === 'scan') c.scan ? b.set(c.scan.subarray(0, c.count), at) : b.fill(ks ? ks[k] : k, at, at + c.count)
      else if (!c[name]) b.fill(NO_COLOUR, at * per, (at + c.count) * per)
      else b.set(c[name].subarray(0, c.count * per), at * per)
      at += c.count
    })
    out[name] = b
  }
  return out
}

/** The order that takes from lists of these sizes (laid end to end) in proportion: each the next of whichever is furthest behind its share. */
export function interleaved(sizes) {
  const total = sizes.reduce((a, b) => a + b, 0)
  const start = []
  let at = 0
  for (const n of sizes) {
    start.push(at)
    at += n
  }
  const taken = sizes.map(() => 0)
  const order = new Uint32Array(total)
  for (let j = 0; j < total; j++) {
    // Whichever has the most still owed by now: (j + 1) × its share, less what it has given.
    let best = -1
    let owed = -Infinity
    for (let k = 0; k < sizes.length; k++) {
      if (taken[k] >= sizes[k]) continue
      const o = ((j + 1) * sizes[k]) / total - taken[k]
      if (o > owed) {
        owed = o
        best = k
      }
    }
    order[j] = start[best] + taken[best]++
  }
  return order
}

/**
 * A cloud with more points put in among its own, spread evenly through its order (so an even sample stays one):
 * extra holds the same arrays as the cloud, any it lacks filled grey or zero. A new cloud.
 */
export function insertEvenly(cloud, extra) {
  const n = cloud.count
  const m = extra.count
  if (!m) return cloud
  const total = n + m
  const out = { count: total }
  for (const [name, { Type, per }] of Object.entries(ARRAYS)) {
    if (!cloud[name]) continue
    out[name] = new Type(total * per)
  }
  let from = 0
  let added = 0
  for (let at = 0; at < total; at++) {
    // The k-th new point goes at the place its share of the whole puts it.
    const take = added < m && at >= Math.floor(((added + 0.5) * total) / m)
    for (const [name, { per }] of Object.entries(ARRAYS)) {
      const o = out[name]
      if (!o) continue
      if (take) {
        const e = extra[name]
        for (let k = 0; k < per; k++) o[at * per + k] = e ? e[added * per + k] : name === 'colors' ? NO_COLOUR : 0
      } else for (let k = 0; k < per; k++) o[at * per + k] = cloud[name][from * per + k]
    }
    if (take) added++
    else from++
  }
  return out
}
