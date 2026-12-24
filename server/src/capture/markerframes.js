// SPDX-License-Identifier: AGPL-3.0-only
// Marker frames kept by name (CAPTURE.md Y80): the markers of a mat or a
// fixture, read once off a scan made on it, used again for the scans after.
// A marker that has come off is taken away, and the frame's origin set on its
// markers, so that every scan made on the fixture lands in the fixture's own
// coordinates.
//
// Used by itself: a scan taken to clean, or several as the pieces of one part,
// whose own markers lie on a kept frame (six at least, by the distances among
// them, as pieces.js has it) is placed on it. A frame the program measured
// itself for the project (Brand.frameOf) goes before a kept one. A scan taken
// to model has no places to begin at: the copy in its job is moved there.
//
// Kept in one file of the app's: { frames: [{ id, name, made, from, markers:
// [{ p: [x, y, z] mm, n: [x, y, z] | null }] }] }, no scan and no serial.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from '../atomic.js'
import { MOST_MARKERS, writeMarkerFile } from '../cloud/markerfile.js'
import { fitDots, isRigid } from '../cloud/register.js'
import { smallestEigenvector } from '../pointcloud.js'
import { FRAME_MIN } from './pieces.js'

/** Frames kept at most. */
export const MOST_FRAMES = 100
/** Where the scans of a cleanup stand at first, by their file's name (cloud/clean.js importScans). */
export const START_POSES = 'start-poses.json'

const refuse = (message, status = 400) => Object.assign(new Error(message), { status })
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(...a)
  return l > 1e-9 ? a.map((v) => v / l) : null
}
const r4 = (v) => Math.round(v * 1e4) / 1e4

/** The markers' own flat: the plane through them, facing as most of them do; up where they do not say. */
function flatOf(markers) {
  const c = [0, 1, 2].map((a) => markers.reduce((s, m) => s + m.p[a], 0) / markers.length)
  const cov = [0, 0, 0, 0, 0, 0]
  for (const { p } of markers) {
    const [x, y, z] = sub(p, c)
    for (const [i, v] of [x * x, x * y, x * z, y * y, y * z, z * z].entries()) cov[i] += v
  }
  const n = unit(smallestEigenvector(cov)) ?? [0, 0, 1]
  const facing = markers.reduce((s, m) => s + (m.n ? dot(m.n, n) : 0), 0)
  return facing < 0 || (facing === 0 && n[2] < 0) ? n.map((v) => -v) : n
}

/**
 * The markers moved so that marker `at` is the origin and marker `x` lies along +X; `flat`, a third, lies in the plane
 * z = 0 with them, else the markers' own flat is that plane's direction. Numbers are places in the list.
 */
export function withOrigin(markers, { at, x = null, flat = null }) {
  const one = (i) => (Number.isInteger(i) && markers[i] ? markers[i].p : null)
  const o = one(at)
  if (!o) throw refuse('Which marker is the origin?')
  if ((x !== null && !one(x)) || (flat !== null && !one(flat)) || x === at || flat === at || (flat !== null && flat === x)) throw refuse('Three different markers: the origin, one along X, one in the flat.')
  if (flat !== null && x === null) throw refuse('A marker along X before one in the flat.')
  let z = flatOf(markers)
  if (flat !== null) {
    const n = unit(cross(sub(one(x), o), sub(one(flat), o)))
    if (!n || Math.hypot(...cross(unit(sub(one(x), o)), unit(sub(one(flat), o)))) < 0.05) throw refuse('Those three markers lie in a line: pick another for the flat.')
    z = dot(n, z) < 0 ? n.map((v) => -v) : n
  }
  // Along X as far as it lies in the flat; with none picked, as the file's own X.
  const along = x === null ? [[1, 0, 0], [0, 1, 0]].find((a) => Math.abs(dot(a, z)) < 0.9) : sub(one(x), o)
  const X = unit(sub(along, z.map((v) => v * dot(along, z))))
  if (!X) throw refuse('That marker lies straight above the origin: pick another along X.')
  const Y = cross(z, X)
  const turn = (v) => [dot(v, X), dot(v, Y), dot(v, z)].map(r4)
  return markers.map((m) => ({ p: turn(sub(m.p, o)), n: m.n ? turn(m.n) : null }))
}

/** A name as it is kept: one line, sixty characters. */
const nameOf = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60)

/** A list as kept: whole markers only, with their normals where they have them. */
function takeMarkers(list) {
  const ok = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
  const out = (list ?? []).filter((m) => ok(m?.p)).map((m) => ({ p: m.p.map(r4), n: ok(m.n) ? m.n.map(r4) : null }))
  if (out.length < FRAME_MIN) throw refuse(`A frame needs ${FRAME_MIN} markers at least: with fewer, a few match by chance.`)
  if (out.length > MOST_MARKERS) throw refuse(`${out.length} markers, more than the ${MOST_MARKERS} a frame holds.`)
  return out
}

/** The frames, in file (null: in memory only): { list, get, keep, change, remove, matching }. */
export function markerFrames(file = null, { log = () => {}, now = () => new Date() } = {}) {
  let frames = []
  if (file) {
    try {
      const read = JSON.parse(fs.readFileSync(file, 'utf8'))
      frames = (Array.isArray(read?.frames) ? read.frames : []).flatMap((f) => {
        try {
          return typeof f?.id === 'string' && nameOf(f.name) ? [{ id: f.id, name: nameOf(f.name), made: f.made ?? null, from: f.from ?? null, markers: takeMarkers(f.markers) }] : []
        } catch {
          return []
        }
      })
    } catch (err) {
      if (err.code !== 'ENOENT') log(`The marker frames kept could not be read: ${err.message}`)
    }
  }
  const save = () => {
    if (!file) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    writeFileAtomic(file, `${JSON.stringify({ frames }, null, 1)}\n`)
  }
  const get = (id) => {
    const f = frames.find((x) => x.id === id)
    if (!f) throw refuse('That marker frame is no longer kept.', 404)
    return f
  }
  const free = (name, but = null) => {
    const n = nameOf(name)
    if (!n) throw refuse('A name for the marker frame.')
    if (frames.some((f) => f.id !== but && f.name.toLowerCase() === n.toLowerCase())) throw refuse(`A marker frame is already named "${n}".`, 409)
    return n
  }
  return {
    list: () => frames.map((f) => ({ id: f.id, name: f.name, made: f.made, from: f.from, count: f.markers.length })),
    get,
    /** markers: [{ p, n }], as the brand reads them (Brand.markerDotsOf); from: the scan they were read off. */
    keep({ name, markers, from = null }) {
      if (frames.length >= MOST_FRAMES) throw refuse(`${MOST_FRAMES} marker frames are kept already: take one away first.`)
      const f = { id: crypto.randomBytes(4).toString('hex'), name: free(name), made: now().toISOString(), from: from ? nameOf(from) : null, markers: takeMarkers(markers) }
      frames = [...frames, f]
      save()
      log(`Marker frame "${f.name}" kept: ${f.markers.length} markers${f.from ? `, read off ${f.from}` : ''}`)
      return f
    },
    /** name; drop: the places in the list of markers taken away; origin: withOrigin's, by the places before the drop. */
    change(id, { name, drop, origin } = {}) {
      const f = get(id)
      const next = { ...f }
      if (name !== undefined) next.name = free(name, id)
      if (origin) next.markers = withOrigin(next.markers, origin)
      if (drop !== undefined) {
        if (!Array.isArray(drop) || drop.some((i) => !Number.isInteger(i) || !f.markers[i])) throw refuse('The markers to take away, by their numbers.')
        next.markers = takeMarkers(next.markers.filter((_, i) => !drop.includes(i)))
      }
      frames = frames.map((x) => (x.id === id ? next : x))
      save()
      log(`Marker frame "${next.name}": ${next.markers.length} markers${origin ? ', its origin set' : ''}`)
      return next
    },
    remove(id) {
      const f = get(id)
      frames = frames.filter((x) => x.id !== id)
      save()
      log(`Marker frame "${f.name}" no longer kept`)
    },
    /**
     * The kept frame that the most of these scans lie on: scans: [{ as, markers: [[x, y, z]] | null }]. Returns { frame,
     * placed: [{ as, T (the scan into the frame), matched, rms }] } or null.
     */
    matching(scans) {
      let best = null
      for (const frame of frames) {
        const F = frame.markers.map((m) => m.p)
        const placed = scans.flatMap(({ as, markers }) => {
          if (!(markers?.length >= FRAME_MIN)) return []
          const f = fitDots(markers, F)
          return f && !f.ambiguous && f.matched >= FRAME_MIN ? [{ as, T: f.T, matched: f.matched, rms: r4(f.rms) }] : []
        })
        const score = placed.reduce((s, x) => s + x.matched, 0)
        if (placed.length && (!best || placed.length > best.placed.length || (placed.length === best.placed.length && score > best.score))) best = { frame, placed, score }
      }
      return best && { frame: best.frame, placed: best.placed }
    },
  }
}

/** A frame as the file a cleanup takes (cloud/markerfile.js): [name, bytes], named after no scan. */
export const frameFile = (frame) => [`Marker frame ${frame.name.replace(/[^\w .()-]/g, '_')}.mkf`, writeMarkerFile(frame.markers.map((m) => ({ centre: m.p, normal: m.n })))]

const PLY_BYTES = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, float: 4, int32: 4, uint32: 4, float32: 4, double: 8, float64: 8 }
/** Of a PLY written over at a time. */
const PLY_CHUNK = 4 << 20

/**
 * A PLY's points, and their normals, moved by T (16, column by column) where they stand in the file; the rest of it is as
 * it was. Only as the scanners' programs write one: binary, little-endian, the vertices first. False, and nothing is
 * written, for any other.
 */
export async function movePly(file, T) {
  const f = await fs.promises.open(file, 'r+')
  try {
    const head = Buffer.alloc(8192)
    const { bytesRead } = await f.read(head, 0, head.length, 0)
    const text = head.toString('latin1', 0, bytesRead)
    const end = text.match(/end_header\r?\n/)
    if (!text.startsWith('ply') || !end || !/^format binary_little_endian /m.test(text)) return false
    const [, count, props] = text.slice(0, end.index).match(/^element \w+ (\d+)\r?\n((?:(?!element )[^\n]*\n)*)/m) ?? []
    if (!/^element vertex /m.test(text.match(/^element .*/m)?.[0] ?? '')) return false
    const at = {}
    let stride = 0
    for (const line of props.split(/\r?\n/)) {
      const [word, type, name] = line.trim().split(/\s+/)
      if (word !== 'property') continue
      if (!PLY_BYTES[type]) return false
      at[name] = { at: stride, double: PLY_BYTES[type] === 8, real: /^(float|double)/.test(type) }
      stride += PLY_BYTES[type]
    }
    const rows = [[['x', 'y', 'z'], 1], [['nx', 'ny', 'nz'], 0]].filter(([names]) => names.every((n) => at[n]?.real)).map(([names, w]) => ({ of: names.map((n) => at[n]), w }))
    if (!rows.length || rows[0].w !== 1) return false
    const start = end.index + end[0].length
    const n = Number(count)
    const each = Math.max(1, Math.floor(PLY_CHUNK / stride))
    if ((await f.stat()).size < start + n * stride) return false
    const buf = Buffer.alloc(each * stride)
    for (let i = 0; i < n; i += each) {
      const bytes = Math.min(each, n - i) * stride
      await f.read(buf, 0, bytes, start + i * stride)
      for (let o = 0; o < bytes; o += stride)
        for (const { of, w } of rows) {
          const p = of.map((a) => (a.double ? buf.readDoubleLE(o + a.at) : buf.readFloatLE(o + a.at)))
          of.forEach((a, k) => {
            const v = T[k] * p[0] + T[4 + k] * p[1] + T[8 + k] * p[2] + w * T[12 + k]
            if (a.double) buf.writeDoubleLE(v, o + a.at)
            else buf.writeFloatLE(v, o + a.at)
          })
        }
      await f.write(buf, 0, bytes, start + i * stride)
    }
    return true
  } finally {
    await f.close()
  }
}

/** The place each scan begins at in a cleanup's folder, by its file's name: a Map, empty where none was written. */
export function startPoses(jobDir) {
  try {
    const read = JSON.parse(fs.readFileSync(path.join(jobDir, START_POSES), 'utf8'))
    return new Map(Object.entries(read).filter(([, T]) => Array.isArray(T) && T.length === 16 && isRigid(T)))
  } catch {
    return new Map()
  }
}
export const writeStartPoses = (jobDir, placed) => fs.writeFileSync(path.join(jobDir, START_POSES), JSON.stringify(Object.fromEntries(placed.map((x) => [x.as, x.T]))))
