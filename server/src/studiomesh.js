// SPDX-License-Identifier: AGPL-3.0-only
// The scan's mesh edited in Studio (PARITY.md X34, X35; STUDIO.md decision 5).
// The rule: the scan as opened is kept, and the edited mesh is what the tools
// read. The part's project (out/<name>.bananascan) always holds the scan as
// opened, so every run, report and comparison goes by it; the edited mesh
// stands beside the part (studio-mesh.ply, its note studio-mesh.json) and is
// put in the scan's place for as long as Studio has the part open (studio.js).
//
// A project is a zip: project.json first, then its files (Banana Scan's
// core/project/archive.ts). Here one scan in it is put in place of the other:
// the file, and what of project.json says how it is read. The fits, the
// features and the pose stay; the engine keeps a fit as it was saved. What is
// named by a vertex's number is numbered anew, by the nearest vertex.

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { back, placed } from '../public/studio/rigid.js'
import { writeFileAtomic } from './atomic.js'
import { readPointCloud } from './pointcloud.js'
import { crc32 } from './zip.js'

/** The edited mesh kept with the part: the engine's own PLY of it, in the axes of the scan's file, mm; and what is known of it. */
export const MESH_FILE = 'studio-mesh.ply'
export const MESH_NOTE = 'studio-mesh.json'
/** The same of a session handed over, until the part is made of it. */
const NEXT_FILE = 'studio-mesh.next.ply'
const NEXT_NOTE = 'studio-mesh.next.json'
/** A part modelled by hand handed over with the scan as opened in it; the session's own save keeps the edited one. */
export const HAND_FILE = 'studio-hand.bananascan'
export const MESH_FILES = [MESH_FILE, MESH_NOTE]

const bad = (message) => Object.assign(new Error(message), { code: 'bad' })

// ---- what the window asks for, as the engine's tools

const number = (v, what, { min = 0, max = Infinity, over = true } = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || (over ? v <= min : v < min) || v > max) throw bad(`${what}: a number ${over ? 'over' : 'from'} ${min}${max < Infinity ? `, ${max} at most` : ''}.`)
  return v
}
const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const point = (p, what) => {
  if (!isPoint(p)) throw bad(`${what}: a place, x y z.`)
  return p
}
const one = (v, of, what) => {
  if (!of.includes(v)) throw bad(`${what}: ${of.join(', ')}.`)
  return v
}
/** Vertices by their numbers, as the scan in use has them. */
const region = (v, what = 'The selection') => {
  if (!Array.isArray(v) || !v.length || !v.every((n) => Number.isInteger(n) && n >= 0)) throw bad(`${what}: nothing is selected there.`)
  return { vertices: v }
}
const plane = (v) => {
  if (!['XY', 'YZ', 'XZ'].includes(v) && !Number.isInteger(v)) throw bad('Plane: XY, YZ, XZ or an element.')
  return v
}
const maybe = (key, v, read) => (v === undefined || v === null ? {} : { [key]: read(v) })
const mm = (v) => `${Number(v.toFixed(3))} mm`

/** What Repair mends, by the engine's names. */
const REPAIRED = ['nonManifoldEdges', 'nonManifoldVertices', 'duplicateTriangles', 'degenerateTriangles', 'flippedTriangles', 'smallHoles']

/**
 * Each edit: calls(given) → the engine's tools for it, in order, every size among them: one left out would be the size last
 * given, on another scan. The first one's answer is what the window reads. told(given): the size it was done at, for the
 * list of what was done. looks: it can be looked at first, with preview: true. long: minutes on a large scan. The names are the window's (meshform.js).
 */
export const MESH_EDITS = {
  fill: {
    title: 'Fill holes',
    calls: ({ size, patch, at }) => [['mesh_fill_holes', { size: number(size, 'Holes up to, mm'), patch: one(patch, ['curved', 'tangent', 'flat'], 'Patch'), ...maybe('at', at, (p) => point(p, 'The hole')) }]],
    told: ({ size, at }) => (at ? 'the one picked' : `up to ${mm(size)}`),
  },
  // The holes it closes are those its own steps may leave, and others as small; loose pieces are Remove islands' own.
  repair: { title: 'Repair the mesh', calls: ({ size }) => [['mesh_repair', { kinds: REPAIRED, holePerimeter: Math.PI * number(size, 'Holes up to, mm'), pieceSize: size, patch: 'curved' }]] },
  islands: { title: 'Remove islands', calls: ({ size }) => [['mesh_remove_islands', { size: number(size, 'Pieces up to, mm') }]], told: ({ size }) => `up to ${mm(size)}` },
  flip: { title: 'Turn triangles over', calls: ({ vertices }) => [['mesh_flip_normals', { ...(vertices ? { region: region(vertices) } : {}) }]], told: ({ vertices }) => (vertices ? 'the selection' : 'all of them') },
  delete: { title: 'Delete the selection', calls: ({ vertices }) => [['mesh_delete_marked', { region: region(vertices) }]] },
  smooth: {
    title: 'Smooth the mesh',
    calls: ({ size, limit, keepEdges, vertices }) => [['mesh_smooth', { size: number(size, 'Bumps up to, mm'), limit: number(limit, 'No further than, mm'), keepEdges: keepEdges === true, ...(vertices ? { region: region(vertices) } : {}) }]],
    told: ({ size, limit }) => `bumps up to ${mm(size)}, no point moved over ${mm(limit)}`,
  },
  reduce: {
    title: 'Reduce the mesh',
    calls: ({ tolerance, maxTriangles }) => [['mesh_reduce', { tolerance: number(tolerance, 'Within, mm'), maxTriangles: Math.round(number(maxTriangles, 'Triangles', { min: 4, over: false })) }], ['mesh_apply_reduced', {}]],
    told: ({ tolerance }) => `within ${mm(tolerance)}`,
  },
  cut: { title: 'Cut the mesh', calls: ({ plane: on, offset, keep, cap }) => [['mesh_cut', { plane: plane(on), offset: number(offset, 'Where, mm', { min: -Infinity }), keep: one(keep, ['plus', 'minus'], 'Keep'), cap: cap === true }]], told: ({ plane: on, offset }) => `${typeof on === 'string' ? on : 'an element'} at ${mm(offset)}` },
  defeature: { title: 'Take a feature off the mesh', looks: true, calls: ({ vertices, margin }) => [['mesh_defeature', { region: region(vertices), ...maybe('margin', margin || null, (v) => number(v, 'Wider by, mm')) }]] },
  remesh: { title: 'Remesh evenly', looks: true, long: true, calls: ({ size, edgesDeg }) => [['mesh_remesh', { size: number(size, 'Triangles of, mm'), edgesDeg: edgesDeg === 'none' ? 'none' : number(edgesDeg, 'Edges over, degrees', { max: 180 }) }]], told: ({ size }) => `triangles of ${mm(size)}` },
  sharpen: { title: 'Make an edge sharp', looks: true, calls: ({ a, b, reach }) => [['mesh_sharpen', { a: region(a, 'The one side'), b: region(b, 'The other side'), ...maybe('reach', reach || null, (v) => number(v, 'Reach, mm')) }]] },
  rim: {
    title: 'Put an open rim right',
    looks: true,
    calls({ rim, to, size, distance, diameter, between }) {
      one(to, ['smooth', 'extend', 'circle', 'line'], 'To')
      const two = () => {
        if (!Array.isArray(between) || between.length !== 2) throw bad('Between: two places on the rim.')
        return between.map((p) => point(p, 'Between'))
      }
      const more = { smooth: () => ({ size: number(size, 'Wiggles up to, mm'), ...maybe('between', between, two) }), extend: () => ({ distance: number(distance, 'By, mm') }), circle: () => maybe('diameter', diameter || null, (v) => number(v, 'Diameter, mm')), line: () => ({ between: two() }) }[to]()
      return [['mesh_edit_rim', { rim: Number.isInteger(rim) ? rim : point(rim, 'The rim'), to, ...more }]]
    },
    told: ({ to, size, distance }) => ({ smooth: () => `smooth, wiggles up to ${mm(size)}`, extend: () => `carried on by ${mm(distance)}`, circle: () => 'to a circle', line: () => 'to a straight line' })[to](),
  },
  split: {
    title: 'Part the mesh',
    looks: true,
    calls({ curve, closed, plane: on, offset, keep }) {
      if (Boolean(curve) === (on !== undefined && on !== null)) throw bad('Part the mesh by a plane, or along a curve: one of them.')
      if (curve && !(Array.isArray(curve) && curve.length >= 2 && curve.length <= 500)) throw bad('The curve: 2 to 500 places on the scan.')
      const by = curve ? { curve: curve.map((p) => point(p, 'The curve')), closed: closed === true } : { plane: plane(on), offset: number(offset, 'Where, mm', { min: -Infinity }) }
      return [['mesh_split', { ...by, ...maybe('keep', keep, (p) => point(p, 'The piece kept')) }]]
    },
    told: ({ curve, plane: on, offset }) => (curve ? 'along a curve' : `${typeof on === 'string' ? on : 'an element'} at ${mm(offset)}`),
  },
}

/** An edit asked for, checked: { calls: [[tool, args]], line: what it did, for the list; looks }. */
export function meshEdit(what, given = {}, { preview = false } = {}) {
  const e = Object.hasOwn(MESH_EDITS, what) ? MESH_EDITS[what] : null
  if (!e) throw bad(`Edits of the mesh: ${Object.keys(MESH_EDITS).join(', ')}.`)
  if (preview && !e.looks) throw bad(`${e.title} cannot be looked at first.`)
  const calls = e.calls(given ?? {})
  const told = e.told?.(given)
  return { calls: preview ? [[calls[0][0], { ...calls[0][1], preview: true }]] : calls, ...(e.long ? { long: true } : {}), line: `${e.title}${told ? `: ${told}` : ''}` }
}

// ---- the zip

/** A zip's files as they are packed: [{ name, method, crc, size, bytes }], bytes still packed. */
export function packedIn(buf) {
  let e = buf.length - 22
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--
  if (e < 0) throw new Error('Not a zip')
  const out = []
  let at = buf.readUInt32LE(e + 16)
  for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip is damaged')
    const long = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const local = buf.readUInt32LE(at + 42)
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    if (from + long > buf.length) throw new Error('The zip is damaged: a file runs past its end')
    out.push({ name: buf.toString('utf8', at + 46, at + 46 + nameLen), method: buf.readUInt16LE(at + 10), crc: buf.readUInt32LE(at + 16), size: buf.readUInt32LE(at + 24), bytes: buf.subarray(from, from + long) })
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
  }
  return out
}
const unpacked = ({ name, method, size, bytes }) => {
  if (method === 0) return bytes
  if (method !== 8) throw new Error(`${name} is packed in a way not read here`)
  return zlib.inflateRawSync(bytes, { maxOutputLength: Math.max(1, size) })
}
/** A file to be packed, as packedIn has one. */
function pack(name, data) {
  const deflated = zlib.deflateRawSync(data, { level: 6 })
  const stored = deflated.length >= data.length
  return { name, method: stored ? 0 : 8, crc: crc32(data), size: data.length, bytes: stored ? data : deflated }
}
/** The zip of them, in their order. */
export function zipOf(files) {
  const parts = []
  const dir = []
  let at = 0
  for (const { name, method, crc, size, bytes } of files) {
    const nameBuf = Buffer.from(name, 'utf8')
    // 20: the version it takes to read, 0x21 << 16: the first of January 1980, as the engine's own have none that means anything.
    const same = Buffer.alloc(26)
    same.writeUInt16LE(20, 0)
    same.writeUInt16LE(0x0800, 2)
    same.writeUInt16LE(method, 4)
    same.writeUInt32LE(0x210000, 6)
    same.writeUInt32LE(crc, 10)
    same.writeUInt32LE(bytes.length, 14)
    same.writeUInt32LE(size, 18)
    same.writeUInt16LE(nameBuf.length, 22)
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), same, nameBuf, bytes)
    const more = Buffer.alloc(14)
    more.writeUInt32LE(at, 10)
    dir.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), same, more, nameBuf)
    at += 30 + nameBuf.length + bytes.length
  }
  const list = Buffer.concat(dir)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, list, end])
}

const MANIFEST = 'project.json'
function projectIn(file) {
  const files = packedIn(fs.readFileSync(file))
  const m = files.find((f) => f.name === MANIFEST)
  if (!m) throw new Error('This is no Banana Scan project.')
  return { files, manifest: JSON.parse(unpacked(m).toString('utf8')) }
}
/** The scan in a project, and what came with it: { read: what of project.json says how it is read, files }. */
function scanIn({ files, manifest }) {
  const { fileName, member, companions, units, scale, scaled } = manifest.scan ?? {}
  if (!member) throw new Error('The project has no scan in it.')
  const names = [member, ...(companions ?? []).map((c) => c.member)]
  return { read: { fileName, member, companions, units, scale, scaled }, files: names.map((n) => files.find((f) => f.name === n)).filter(Boolean) }
}

// ---- the vertices' numbers

/** For each place of from (x, y, z), the number of the nearest of to; −1 where none lies within reach, mm. */
export function nearestNumbers(from, to, reach) {
  const key = (x, y, z) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
  const cell = (v) => Math.floor(v / reach)
  const n = to.length / 3
  let size = 16
  while (size < n) size *= 2
  const head = new Int32Array(size).fill(-1)
  const next = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const h = key(cell(to[3 * i]), cell(to[3 * i + 1]), cell(to[3 * i + 2])) & (size - 1)
    next[i] = head[h]
    head[h] = i
  }
  const out = new Int32Array(from.length / 3)
  for (let i = 0; i < out.length; i++) {
    const p = [from[3 * i], from[3 * i + 1], from[3 * i + 2]]
    const [cx, cy, cz] = p.map(cell)
    let best = -1
    let far = reach * reach
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) for (let q = head[key(x, y, z) & (size - 1)]; q >= 0; q = next[q]) {
      const d = (to[3 * q] - p[0]) ** 2 + (to[3 * q + 1] - p[1]) ** 2 + (to[3 * q + 2] - p[2]) ** 2
      if (d < far || (d === far && q < best)) (best = q), (far = d)
    }
    out[i] = best
  }
  return out
}

/** The vertices a project names by number: [the list, what puts another in its place]. */
function* numbered(manifest) {
  for (const e of manifest.scan?.elements ?? []) for (const k of ['seeds', 'selection']) if (Array.isArray(e.source?.[k])) yield [e.source[k], (l) => (e.source[k] = l)]
  for (const f of manifest.reverse?.features ?? []) if (['surface', 'wrap'].includes(f.kind) && Array.isArray(f.region)) yield [f.region, (l) => (f.region = l)]
  const d = manifest.deviation
  if (Array.isArray(d?.scope)) yield [d.scope, (l) => (d.scope = l)]
}

/** The places in a PLY the engine wrote, by its numbers of them, in the scan file's own axes. pose: the one it was written in; scale: to another size. */
export function cloudAt({ ply, pose = null, scale = 1 }) {
  const { positions } = readPointCloud(ply)
  const home = pose ? back(pose) : null
  if (home || scale !== 1) for (let i = 0; i < positions.length; i += 3) positions.set(placed(home, [positions[i], positions[i + 1], positions[i + 2]]).map((v) => v * scale), i)
  return positions
}

/** The numbers in a project changed from one scan's to another's; how many lists were left empty of all they had. */
function renumber(manifest, from, to) {
  const lists = [...numbered(manifest)]
  if (!lists.length) return 0
  const used = [...new Set(lists.flatMap(([l]) => l))].filter((n) => n < from.length / 3)
  let [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (let i = 0; i < to.length; i++) (lo[i % 3] = Math.min(lo[i % 3], to[i])), (hi[i % 3] = Math.max(hi[i % 3], to[i]))
  // Past a fiftieth of the part there is no vertex that stands for the one that went.
  const got = nearestNumbers(Float32Array.from(used.flatMap((n) => [from[3 * n], from[3 * n + 1], from[3 * n + 2]])), to, Math.max(1e-3, Math.hypot(...hi.map((v, i) => v - lo[i])) / 50))
  const by = new Map(used.map((n, i) => [n, got[i]]))
  let lost = 0
  for (const [list, put] of lists) {
    const now = [...new Set(list.map((n) => by.get(n) ?? -1).filter((n) => n >= 0))]
    if (list.length && !now.length) lost++
    put(now)
  }
  return lost
}

// ---- one scan in place of the other

/** The engine's own list of what was done to its mesh, and an edited copy not in use: of the scan that goes. */
function forgetEdits(manifest) {
  if (!manifest.mesh) return
  const { edits: _e, copy: _c, ...rest } = manifest.mesh
  manifest.mesh = rest
}
function write(out, manifest, files, scan, was) {
  const gone = new Set([...was.files.map((f) => f.name), MANIFEST, 'edited.ply', 'edited-map.bin'])
  const taken = new Set(scan.files.map((f) => f.name))
  writeFileAtomic(out, zipOf([pack(MANIFEST, Buffer.from(JSON.stringify(manifest))), ...scan.files, ...files.filter((f) => !gone.has(f.name) && !taken.has(f.name))]))
}
const read = (manifest, from) => {
  for (const k of ['fileName', 'member', 'companions', 'units', 'scale', 'scaled']) {
    if (from[k] === undefined || from[k] === null) delete manifest.scan[k]
    else manifest.scan[k] = from[k]
  }
}
const factor = (x) => x?.scaled?.factor ?? 1

/** What tells a project's scan (scanIn) from another: its file's check sum and length. */
const keyOf = ({ files: [f] }) => (f ? `${f.crc.toString(16)}:${f.size}` : null)

/**
 * A project saved with the edited mesh in use, parted: out, the project with the scan as opened in it (project: one that
 * has it), and the edited mesh beside the part in dir, to be the part's once it is made (takeMesh). opened: the vertices of
 * the scan as opened, as the engine numbers them, { ply, pose }. Answers { lost }: how many things have no vertex on it.
 */
export function partMesh({ project, saved, out, dir, edits, opened: places = null, at = new Date().toISOString() }) {
  const [now, first] = [projectIn(saved), projectIn(project)]
  const [edited, opened] = [scanIn(now), scanIn(first)]
  const [file] = edited.files
  if (!/\.ply$/i.test(file?.name ?? '')) throw new Error('The edited mesh is not in the project as saved.')
  // Scaled since: the scan as opened as much.
  const by = factor(edited.read) / factor(opened.read)
  const { manifest } = now
  writeFileAtomic(path.join(dir, NEXT_FILE), unpacked(file))
  // The engine reads its own PLY with the vertices in the order they are written.
  const lost = places ? renumber(manifest, cloudAt({ ply: path.join(dir, NEXT_FILE), scale: edited.read.scale ?? 1 }), cloudAt({ ...places, scale: by })) : 0
  const scale = (opened.read.scale ?? 1) * by
  read(manifest, { ...opened.read, scale: scale === 1 ? null : scale, scaled: edited.read.scaled })
  forgetEdits(manifest)
  write(out, manifest, now.files, opened, edited)
  const { fileName, scale: size, scaled } = edited.read
  writeFileAtomic(path.join(dir, NEXT_NOTE), JSON.stringify({ of: keyOf(opened), edits, at, fileName, ...(size ? { scale: size } : {}), ...(scaled ? { scaled } : {}) }))
  return { lost }
}

/** The part's project with its edited mesh in the scan's place, to be opened in Studio: { lost }, or { other: true }, nothing written, where that mesh was of another scan. opened: the vertices of the scan as opened, { ply, pose }. */
export function joinMesh({ project, dir, out, opened = null }) {
  const note = keptMesh(dir)
  const p = projectIn(project)
  const was = scanIn(p)
  if (keyOf(was) !== note.of) return { other: true }
  const data = fs.readFileSync(path.join(dir, MESH_FILE))
  const { manifest } = p
  const scale = ((note.scale ?? 1) * factor(was.read)) / factor(note)
  const lost = opened ? renumber(manifest, cloudAt(opened), cloudAt({ ply: path.join(dir, MESH_FILE), scale })) : 0
  read(manifest, { fileName: note.fileName, member: 'scan.ply', scale: scale === 1 ? null : scale, scaled: was.read.scaled })
  forgetEdits(manifest)
  write(out, manifest, p.files, { files: [pack('scan.ply', data)] }, was)
  return { lost }
}

// ---- beside the part

const readNote = (file) => {
  try {
    const n = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(n?.edits) && n.edits.length ? n : null
  } catch {
    return null
  }
}
/** The edited mesh kept with the part: { of, edits: what was done, at, … }, or null. */
export const keptMesh = (dir) => (fs.existsSync(path.join(dir, MESH_FILE)) ? readNote(path.join(dir, MESH_NOTE)) : null)
/** The one handed over with a session, not the part's yet; null where its mesh was not edited. */
export const nextMesh = (dir) => (fs.existsSync(path.join(dir, NEXT_FILE)) ? readNote(path.join(dir, NEXT_NOTE)) : null)
const drop = (dir, files) => files.forEach((f) => fs.rmSync(path.join(dir, f), { force: true }))
export const dropNext = (dir) => drop(dir, [NEXT_FILE, NEXT_NOTE])
export const dropMesh = (dir) => drop(dir, MESH_FILES)
/** The part is made of what was handed over: its mesh the part's from now on, or none where none was edited. */
export function takeMesh(dir) {
  if (!nextMesh(dir)) return dropMesh(dir)
  fs.renameSync(path.join(dir, NEXT_FILE), path.join(dir, MESH_FILE))
  fs.renameSync(path.join(dir, NEXT_NOTE), path.join(dir, MESH_NOTE))
}
/** Whether the mesh kept is from before the part's first change (edits: its result's), so that the part as built had it. */
export const meshAsBuilt = (dir, edits) => Boolean(keptMesh(dir)?.at < edits?.[0]?.at)
/** What the part's result says of it, for its papers: strokes of the brush, one like the other, said once with how many. */
export function meshSaid(note) {
  if (!note) return null
  const runs = []
  for (const edit of note.edits) {
    if (runs.at(-1)?.edit === edit) runs.at(-1).n++
    else runs.push({ edit, n: 1 })
  }
  return { edits: runs.map(({ edit, n }) => (n > 1 ? `${edit} (× ${n})` : edit)), at: note.at }
}
