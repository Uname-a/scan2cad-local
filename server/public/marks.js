// SPDX-License-Identifier: AGPL-3.0-only
// Brushing away what is not the part: which of the scan's points are marked.
// Plain arithmetic on the points, without a browser or three.js, so it can be
// checked on its own and the service can read what the page sends
// (server marks.js); marklayer.js draws it in the 3D view.
//
// Points are x y z after one another; a mark is one byte a point, 1 for
// marked. A point cloud of a scan has no surface, so what is seen from where
// the person looks is worked out from a coarse picture of the points' depths.

/** The most points the page is given to mark; a larger scan's are thinned, and its marks carried to every point. */
export const MAX_MARK_POINTS = 750_000
/** The most of a scan that can be left out: more is refused, as marked by mistake. */
export const MAX_MARKED_SHARE = 0.95

// ---- the marks as sent and kept: a bit a point, in base64 or in a file

export function packBits(flags) {
  const out = new Uint8Array(Math.ceil(flags.length / 8))
  for (let i = 0; i < flags.length; i++) if (flags[i]) out[i >> 3] |= 1 << (i & 7)
  return out
}

export function unpackBits(bits, n) {
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = (bits[i >> 3] >> (i & 7)) & 1
  return out
}

export const countOf = (flags) => {
  let n = 0
  for (let i = 0; i < flags.length; i++) n += flags[i]
  return n
}

export function toBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * The points as sent to the page and kept in a job's folder: the header's
 * length (uint32), the header (JSON, padded to 4 bytes), the positions
 * (float32), then, where the header says so, the normals (int8, ×127) and the marks.
 */
export function packPoints(header, { positions, normals = null, bits = null }) {
  const n = positions.length / 3
  const text = new TextEncoder().encode(JSON.stringify({ ...header, points: n, normals: Boolean(normals), bits: Boolean(bits) }))
  const head = Math.ceil(text.length / 4) * 4
  const size = 4 + head + 12 * n + (normals ? 3 * n : 0) + (bits ? bits.length : 0)
  const out = new Uint8Array(size)
  new DataView(out.buffer).setUint32(0, head, true)
  out.fill(0x20, 4, 4 + head)
  out.set(text, 4)
  out.set(new Uint8Array(positions.buffer, positions.byteOffset, 12 * n), 4 + head)
  let at = 4 + head + 12 * n
  if (normals) {
    out.set(new Uint8Array(normals.buffer, normals.byteOffset, 3 * n), at)
    at += 3 * n
  }
  if (bits) out.set(bits, at)
  return out
}

/** packPoints read back: { header, positions, normals, bits }. Refused when it is not whole. */
export function unpackPoints(buffer) {
  // A plain Uint8Array in any case: a Node Buffer's slice is not a copy.
  const bytes = ArrayBuffer.isView(buffer) ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength) : new Uint8Array(buffer)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 4) throw new Error('The points are not whole.')
  const head = view.getUint32(0, true)
  if (head > bytes.length - 4) throw new Error('The points are not whole.')
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + head)))
  const n = header.points
  const bitBytes = Math.ceil(n / 8)
  if (!Number.isInteger(n) || n < 0 || bytes.length !== 4 + head + 12 * n + (header.normals ? 3 * n : 0) + (header.bits ? bitBytes : 0)) throw new Error('The points are not whole.')
  let at = 4 + head
  const positions = new Float32Array(bytes.slice(at, at + 12 * n).buffer)
  at += 12 * n
  let normals = null
  if (header.normals) {
    normals = new Int8Array(bytes.slice(at, at + 3 * n).buffer)
    at += 3 * n
  }
  return { header, positions, normals, bits: header.bits ? bytes.slice(at, at + bitBytes) : null }
}

// ---- marking, and taking back, a stroke at a time

const MAX_UNDO = 200

/**
 * The marks on n points, with undo: begin() a stroke, set(index, value) as it
 * goes, commit() it. Each stroke keeps the points it changed.
 */
export class Marks {
  constructor(n, start = null) {
    this.flags = start ? Uint8Array.from(start) : new Uint8Array(n)
    this.count = countOf(this.flags)
    this.strokes = []
    this.undone = []
    this.open = null
    this.forgotten = false
  }

  begin() {
    this.commit()
    this.open = []
  }

  /** Mark (1) or take back (0) one point; whether it changed. */
  set(i, value) {
    if (this.flags[i] === value) return false
    this.flags[i] = value
    this.count += value ? 1 : -1
    // A point changes both ways within one stroke only when the stroke's mode does: twice in the list undoes right.
    this.open?.push(i)
    return true
  }

  commit() {
    const s = this.open
    this.open = null
    if (!s?.length) return false
    this.strokes.push(Uint32Array.from(s))
    this.undone = []
    if (this.strokes.length > MAX_UNDO) {
      this.strokes.shift()
      this.forgotten = true
    }
    return true
  }

  /** The stroke under way called off: its points as they were, nothing to undo. Whether it had changed any. */
  drop() {
    const s = this.open
    this.open = null
    if (!s?.length) return false
    for (const i of s) {
      this.flags[i] ^= 1
      this.count += this.flags[i] ? 1 : -1
    }
    return true
  }

  get canUndo() {
    return this.strokes.length > 0
  }

  /** Whether anything stands that was not there to begin with (undone strokes do not). */
  get changed() {
    return this.strokes.length > 0 || this.forgotten
  }

  /** The last stroke undone; whether there was one. */
  undo() {
    this.commit()
    return this.#turn(this.strokes, this.undone)
  }

  /** The last stroke undone made again; whether there was one. */
  redo() {
    this.commit()
    return this.#turn(this.undone, this.strokes)
  }

  #turn(from, to) {
    const s = from.pop()
    if (!s) return false
    for (const i of s) {
      this.flags[i] ^= 1
      this.count += this.flags[i] ? 1 : -1
    }
    to.push(s)
    return true
  }

  /** Every mark taken back, as a stroke that can be undone. */
  clear() {
    this.begin()
    for (let i = 0; i < this.flags.length; i++) if (this.flags[i]) this.set(i, 0)
    return this.commit()
  }

  get share() {
    return this.flags.length ? this.count / this.flags.length : 0
  }
}

// ---- where the points lie on the screen. m: the points' to clip space, column by column (three.js Matrix4.elements).

/**
 * Each point's place on a screen w × h pixels, and how deep it lies: { x, y, depth } (NaN where behind the eye). In a flat
 * view (flatview.js) nothing is behind the eye, and the depths are from the middle of what is in view, in mm all the same.
 */
export function project(positions, m, w, h) {
  const n = positions.length / 3
  const x = new Float32Array(n)
  const y = new Float32Array(n)
  const depth = new Float32Array(n)
  // Without perspective the depth is the clip space's own, scaled to mm (what turns the points does not stretch them).
  const flat = m[3] === 0 && m[7] === 0 && m[11] === 0 ? 1 / Math.hypot(m[2], m[6], m[10]) : 0
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const px = positions[o]
    const py = positions[o + 1]
    const pz = positions[o + 2]
    const cw = m[3] * px + m[7] * py + m[11] * pz + m[15]
    if (!(cw > 0)) {
      x[i] = y[i] = depth[i] = NaN
      continue
    }
    x[i] = ((m[0] * px + m[4] * py + m[8] * pz + m[12]) / cw + 1) * 0.5 * w
    y[i] = (1 - (m[1] * px + m[5] * py + m[9] * pz + m[13]) / cw) * 0.5 * h
    depth[i] = flat ? (m[2] * px + m[6] * py + m[10] * pz + m[14]) * flat : cw
  }
  return { x, y, depth }
}

/**
 * Which points are seen from where the person looks (1 a point): not behind
 * others, and facing that way. The depths of the nearest points are drawn on a
 * grid of cells some points wide, and a point well behind its cell's is
 * hidden. The normals then leave out what faces away (the far face of a thin
 * plate), where they can be told apart: a scan whose seen points face both
 * ways has its normals passed over, one wound inside out has them turned.
 * spacing: the points' own, mm; perPixel(depth): mm a pixel covers there; eye: where the person looks from.
 */
export function seenPoints({ positions, normals, spacing, projected, w, h, perPixel, eye }) {
  const { x, y, depth } = projected
  const n = depth.length
  let sum = 0
  let count = 0
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 5000))) {
    if (!(x[i] >= 0 && x[i] < w && y[i] >= 0 && y[i] < h)) continue
    sum += depth[i]
    count++
  }
  const seen = new Uint8Array(n)
  if (!count) return seen
  const mmPerPx = perPixel(sum / count)
  const cell = Math.min(64, Math.max(3, (2.5 * spacing) / mmPerPx))
  const cols = Math.ceil(w / cell)
  const rows = Math.ceil(h / cell)
  const near = new Float32Array(cols * rows).fill(Infinity)
  const at = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    if (!(x[i] >= 0 && x[i] < w && y[i] >= 0 && y[i] < h)) continue
    const c = Math.floor(y[i] / cell) * cols + Math.floor(x[i] / cell)
    at[i] = c
    if (depth[i] < near[c]) near[c] = depth[i]
  }
  const behind = 3 * cell * mmPerPx
  for (let i = 0; i < n; i++) if (at[i] >= 0 && depth[i] <= near[at[i]] + behind) seen[i] = 1
  if (!normals) return seen
  const facing = (i) => {
    const o = 3 * i
    return normals[o] * (eye[0] - positions[o]) + normals[o + 1] * (eye[1] - positions[o + 1]) + normals[o + 2] * (eye[2] - positions[o + 2])
  }
  // The nearest point of each cell faces the person, if the normals are right.
  let toward = 0
  let away = 0
  for (let i = 0; i < n; i++) {
    if (at[i] < 0 || depth[i] > near[at[i]]) continue
    const f = facing(i)
    if (f > 0) toward++
    else if (f < 0) away++
  }
  const sign = toward > 3 * away ? 1 : away > 3 * toward ? -1 : 0
  if (sign) for (let i = 0; i < n; i++) if (seen[i] && facing(i) * sign < 0) seen[i] = 0
  return seen
}

/** The points on the screen by the cell of it they lie in, so the brush looks at those round it, not at them all. */
export function screenIndex({ x, y, depth }, w, h, cell = 16) {
  const cols = Math.max(1, Math.ceil(w / cell))
  const rows = Math.max(1, Math.ceil(h / cell))
  const start = new Uint32Array(cols * rows + 1)
  const at = new Int32Array(x.length).fill(-1)
  let nearest = Infinity
  for (let i = 0; i < x.length; i++) {
    if (!(x[i] >= 0 && x[i] < w && y[i] >= 0 && y[i] < h)) continue
    at[i] = Math.floor(y[i] / cell) * cols + Math.floor(x[i] / cell)
    start[at[i] + 1]++
    if (depth[i] < nearest) nearest = depth[i]
  }
  for (let c = 0; c < cols * rows; c++) start[c + 1] += start[c]
  const next = start.slice(0, -1)
  const items = new Uint32Array(start[cols * rows])
  for (let i = 0; i < x.length; i++) if (at[i] >= 0) items[next[at[i]]++] = i
  return { cell, cols, rows, start, items, nearest }
}

/** The points of the cells a box of the screen touches, by their number. */
export function pointsIn({ cell, cols, rows, start, items }, x0, y0, x1, y1) {
  const c0 = Math.max(0, Math.floor(x0 / cell))
  const c1 = Math.min(cols - 1, Math.floor(x1 / cell))
  const r0 = Math.max(0, Math.floor(y0 / cell))
  const r1 = Math.min(rows - 1, Math.floor(y1 / cell))
  if (!(c1 >= c0 && r1 >= r0)) return items.subarray(0, 0)
  let n = 0
  for (let r = r0; r <= r1; r++) n += start[r * cols + c1 + 1] - start[r * cols + c0]
  const out = new Uint32Array(n)
  let o = 0
  for (let r = r0; r <= r1; r++) {
    const row = items.subarray(start[r * cols + c0], start[r * cols + c1 + 1])
    out.set(row, o)
    o += row.length
  }
  return out
}

/**
 * The point under the pointer: of those within reach of the line from eye
 * along dir (unit), the nearest to the eye, one off the line counting a little
 * further. -1 for none. seen: only those, when given; among: the points looked at, by number (all).
 */
export function pickPoint(positions, eye, dir, reach, seen = null, among = null) {
  const n = among ? among.length : positions.length / 3
  let best = -1
  let score = Infinity
  const r2 = reach * reach
  for (let j = 0; j < n; j++) {
    const i = among ? among[j] : j
    if (seen && !seen[i]) continue
    const o = 3 * i
    const x = positions[o] - eye[0]
    const y = positions[o + 1] - eye[1]
    const z = positions[o + 2] - eye[2]
    const t = x * dir[0] + y * dir[1] + z * dir[2]
    if (t <= 0) continue
    const off = x * x + y * y + z * z - t * t
    if (off > r2) continue
    const s = t + 1.5 * Math.sqrt(Math.max(0, off))
    if (s < score) {
      score = s
      best = i
    }
  }
  return best
}

/** Every point within r of the line from a to b (the brush moved from one to the other), handed to fn. seen: only those; among: as for pickPoint. */
export function nearLine(positions, a, b, r, seen, fn, among = null) {
  const n = among ? among.length : positions.length / 3
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  const r2 = r * r
  for (let j = 0; j < n; j++) {
    const i = among ? among[j] : j
    if (seen && !seen[i]) continue
    const o = 3 * i
    const x = positions[o] - a[0]
    const y = positions[o + 1] - a[1]
    const z = positions[o + 2] - a[2]
    const t = len2 > 0 ? Math.min(1, Math.max(0, (x * d[0] + y * d[1] + z * d[2]) / len2)) : 0
    const ox = x - t * d[0]
    const oy = y - t * d[1]
    const oz = z - t * d[2]
    if (ox * ox + oy * oy + oz * oz <= r2) fn(i)
  }
}

/**
 * Every point inside the outline drawn on the screen ([[x, y], …], closed on
 * itself), handed to fn. seen: only those. The outline is filled in on a grid
 * of pixels first, so however long it is, each point is one look-up.
 */
export function insideLasso(projected, outline, seen, fn) {
  if (outline.length < 3) return
  const { x, y } = projected
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const [a, b] of outline) {
    x0 = Math.min(x0, Math.floor(a))
    x1 = Math.max(x1, Math.ceil(a))
    y0 = Math.min(y0, Math.floor(b))
    y1 = Math.max(y1, Math.ceil(b))
  }
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  // A screen's worth: a drag far off it is not a lasso.
  if (!(w * h <= 1e8)) return
  const inside = new Uint8Array(w * h)
  const cross = []
  for (let r = 0; r < h; r++) {
    const py = y0 + r + 0.5
    cross.length = 0
    for (let j = 0, k = outline.length - 1; j < outline.length; k = j++) {
      const a = outline[j]
      const b = outline[k]
      if (a[1] > py !== b[1] > py) cross.push(((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0] - x0)
    }
    cross.sort((p, q) => p - q)
    for (let c = 0; c + 1 < cross.length; c += 2) inside.fill(1, r * w + Math.max(0, Math.round(cross[c])), r * w + Math.min(w, Math.round(cross[c + 1])))
  }
  for (let i = 0; i < x.length; i++) {
    const cx = Math.floor(x[i] - x0)
    const cy = Math.floor(y[i] - y0)
    if (cx >= 0 && cx < w && cy >= 0 && cy < h && inside[cy * w + cx] && (!seen || seen[i])) fn(i)
  }
}

/** A line drawn by hand, thinned to points some pixels apart, so a long lasso stays quick. */
export function thinOutline(outline, apart = 3) {
  const out = []
  for (const p of outline) if (!out.length || Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) >= apart) out.push(p)
  return out
}
