// SPDX-License-Identifier: AGPL-3.0-only
// A sliced job drawn from what the printer will do (ROADMAP D7), to look at
// before it is sent: every line the G-code lays down, at an angle and, on the
// printer's bed, from straight above. So the way the parts lie, how many there
// are, their supports and their brim are seen here, not first on the bed.
//
// Lines are drawn as they are printed, the lowest first. Seen from above, at
// an angle too, what lies higher covers what is behind it, so no depth is kept.

import fs from 'node:fs'
import { writePng } from './thumbnail.js'

/** A job past this is not drawn: it would hold its lines in memory. */
const MOST_BYTES = 160 * 1024 ** 2
const [PART, SUPPORT, ROUND] = [0, 1, 2]
const COLOURS = [
  [92, 148, 206],
  [236, 146, 52],
  [150, 158, 168],
]
/** Each view's width and height in the picture, and how much finer it is drawn first. */
const VIEW = { width: 460, height: 380, finer: 2 }
/** How wide a printed line is drawn, mm. */
const LINE_MM = 0.45

/** What a slicer calls the lines that follow: ";TYPE:Support" (OrcaSlicer, PrusaSlicer) or "; FEATURE: Support" (Bambu Studio); null for the printer's own start and end. */
export function kindOf(name) {
  if (/^custom$/i.test(name)) return null
  if (/support/i.test(name)) return SUPPORT
  if (/skirt|brim|tower/i.test(name)) return ROUND
  return PART
}

/** The lines a job lays down: { lines: Float32Array of x, y, x, y, z, kind each, n }. */
export function readLines(file) {
  let lines = new Float32Array(6 * 65536)
  let n = 0
  const at = { x: 0, y: 0, z: 0, e: 0 }
  let moves = true // G90: places, not steps
  let feeds = true // M82: the filament's place, not its step
  // The printer's own start, before the slicer names what it prints; a job that names nothing is all part.
  let kind = null
  let named = false
  const add = (x, y) => {
    if (kind === null && named) return
    if (6 * (n + 1) > lines.length) {
      const more = new Float32Array(lines.length * 2)
      more.set(lines)
      lines = more
    }
    lines.set([at.x, at.y, x, y, at.z, kind ?? PART], 6 * n++)
  }
  const one = (line) => {
    if (line.startsWith(';')) {
      const type = line.match(/^;\s?(?:TYPE|FEATURE):\s*(.+?)\s*$/)
      if (!type) return
      kind = kindOf(type[1])
      if (!named) n = 0
      named = true
      return
    }
    const cmd = line.match(/^([GM])(\d+)\b/)
    if (!cmd) return
    const what = cmd[1] + Number(cmd[2])
    if (what === 'G90') moves = feeds = true
    else if (what === 'G91') moves = feeds = false
    else if (what === 'M82') feeds = true
    else if (what === 'M83') feeds = false
    if (!['G0', 'G1', 'G2', 'G3', 'G92'].includes(what)) return
    const v = {}
    for (const m of line.split(';', 1)[0].matchAll(/([XYZEIJ])(-?\d*\.?\d+)/g)) v[m[1]] = Number(m[2])
    if (what === 'G92') {
      for (const k of ['x', 'y', 'z', 'e']) at[k] = v[k.toUpperCase()] ?? at[k]
      return
    }
    const to = (k) => (v[k.toUpperCase()] === undefined ? at[k] : moves ? v[k.toUpperCase()] : at[k] + v[k.toUpperCase()])
    const [x, y] = [to('x'), to('y')]
    at.z = to('z')
    const fed = v.E === undefined ? 0 : feeds ? v.E - at.e : v.E
    if (v.E !== undefined) at.e = feeds ? v.E : at.e + v.E
    if (fed > 0 && (x !== at.x || y !== at.y || what === 'G2' || what === 'G3')) {
      const r = Math.hypot(v.I ?? 0, v.J ?? 0)
      if ((what === 'G2' || what === 'G3') && r > 0) {
        const c = [at.x + (v.I ?? 0), at.y + (v.J ?? 0)]
        const from = Math.atan2(at.y - c[1], at.x - c[0])
        let turn = Math.atan2(y - c[1], x - c[0]) - from
        if (what === 'G2' && turn >= -1e-9) turn -= 2 * Math.PI
        if (what === 'G3' && turn <= 1e-9) turn += 2 * Math.PI
        const steps = Math.min(180, Math.max(2, Math.ceil(Math.abs(turn) / 0.2)))
        for (let i = 1; i <= steps; i++) {
          const a = from + (turn * i) / steps
          const p = i === steps ? [x, y] : [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]
          add(p[0], p[1])
          ;[at.x, at.y] = p
        }
      } else add(x, y)
    }
    at.x = x
    at.y = y
  }
  const fd = fs.openSync(file, 'r')
  try {
    const b = Buffer.alloc(4 * 1024 ** 2)
    let rest = ''
    for (let got; (got = fs.readSync(fd, b, 0, b.length, null)); ) {
      const all = (rest + b.toString('latin1', 0, got)).split('\n')
      rest = all.pop()
      for (const l of all) one(l)
    }
    if (rest) one(rest)
  } finally {
    fs.closeSync(fd)
  }
  return { lines, n }
}

/** The bed's outline, [[x, y], …], from an OrcaSlicer or Bambu Studio printer ("0x0", "256x0", …) or PrusaSlicer's answer about one; null where it is not told. */
export function bedOutline(told) {
  if (Array.isArray(told)) {
    const at = told.map((p) => String(p).split('x').map(Number))
    return at.length > 2 && at.every((p) => p.length === 2 && p.every(Number.isFinite)) ? at : null
  }
  if (!told) return null
  if (Number(told.diameter) > 0) return Array.from({ length: 72 }, (_, i) => [0, 1].map((k) => (told.diameter / 2) * (k ? Math.sin : Math.cos)((i * Math.PI) / 36)))
  if (!(told.width > 0 && told.height > 0)) return null
  const o = String(told.origin ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [0, 0]
  const [x, y] = [0 - (o[0] ?? 0), 0 - (o[1] ?? 0)]
  return [[x, y], [x + told.width, y], [x + told.width, y + told.height], [x, y + told.height]]
}

const box = () => [Infinity, Infinity, -Infinity, -Infinity]
const grow = (b, u, v) => {
  if (u < b[0]) b[0] = u
  if (v < b[1]) b[1] = v
  if (u > b[2]) b[2] = u
  if (v > b[3]) b[3] = v
}

/** One view drawn into the picture at column x0: see(x, y, z) → where a place is seen, light(dx, dy, z) → how bright a line is, about: what has to be in view. */
function draw(img, x0, { lines, n }, { bed, see, light, about }) {
  const { width, height } = VIEW
  const [w, h] = [width * VIEW.finer, height * VIEW.finer]
  const scale = Math.min((w * 0.94) / Math.max(about[2] - about[0], 1), (h * 0.94) / Math.max(about[3] - about[1], 1))
  const px = (u) => w / 2 + (u - (about[0] + about[2]) / 2) * scale
  const py = (v) => h / 2 - (v - (about[1] + about[3]) / 2) * scale
  const dot = (cx, cy, size, c, a) => {
    const [ax, ay] = [Math.round(cx - size / 2), Math.round(cy - size / 2)]
    for (let j = Math.max(0, ay); j < Math.min(h, ay + size); j++)
      for (let i = Math.max(0, ax); i < Math.min(w, ax + size); i++) {
        const o = 4 * (j * img.width + x0 + i)
        img.data[o] = c[0]
        img.data[o + 1] = c[1]
        img.data[o + 2] = c[2]
        img.data[o + 3] = a
      }
  }
  const stroke = (a, b, size, c, alpha = 255) => {
    const [ax, ay, bx, by] = [px(a[0]), py(a[1]), px(b[0]), py(b[1])]
    if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > w || Math.max(ay, by) < 0 || Math.min(ay, by) > h) return
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))
    for (let i = 0; i <= steps; i++) dot(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps, size, c, alpha)
  }
  if (bed) for (let i = 0; i < bed.length; i++) stroke(see(...bed[i], 0), see(...bed[(i + 1) % bed.length], 0), 3, [140, 146, 154], 200)
  const size = Math.max(1, Math.round(LINE_MM * scale))
  for (let i = 0; i < n; i++) {
    const [ax, ay, bx, by, z, kind] = lines.subarray(6 * i, 6 * i + 6)
    const l = light(bx - ax, by - ay, z)
    stroke(see(ax, ay, z), see(bx, by, z), size, COLOURS[kind].map((c) => Math.min(255, Math.round(c * l))))
  }
}

/**
 * A sliced job's picture: out, a PNG of two views side by side. bed: what bedOutline takes. →
 * { supports: whether it prints any }, or null where the job lays nothing down or is too long to draw.
 */
export function pictureOf(gcode, out, bed = null) {
  if (fs.statSync(gcode).size > MOST_BYTES) return null
  const job = readLines(gcode)
  if (!job.n) return null
  const plate = bedOutline(bed)
  const turn = (-35 * Math.PI) / 180
  const tilt = (38 * Math.PI) / 180
  const [c, s, up, back] = [Math.cos(turn), Math.sin(turn), Math.cos(tilt), Math.sin(tilt)]
  const angled = (x, y, z) => [x * c - y * s, z * up + (x * s + y * c) * back]
  const above = (x, y) => [x, y]
  const [near, flat] = [box(), box()]
  let top = 0
  let supports = false
  for (let i = 0; i < job.n; i++) {
    const [ax, ay, bx, by, z, kind] = job.lines.subarray(6 * i, 6 * i + 6)
    for (const [x, y] of [[ax, ay], [bx, by]]) {
      grow(near, ...angled(x, y, z))
      grow(flat, x, y)
    }
    top = Math.max(top, z)
    supports ||= kind === SUPPORT
  }
  for (const p of plate ?? []) grow(flat, ...p)
  const img = { width: 2 * VIEW.width * VIEW.finer, height: VIEW.height * VIEW.finer }
  img.data = Buffer.alloc(4 * img.width * img.height)
  // A side is lit by the way it faces: of a line's two, the one turned to the eye.
  const light = (dx, dy) => {
    const l = Math.hypot(dx, dy) || 1
    let [nx, ny] = [dy / l, -dx / l]
    if (nx * s + ny * c > 0) [nx, ny] = [-nx, -ny]
    return 0.86 + 0.3 * (nx * -0.8 + ny * -0.2)
  }
  draw(img, 0, job, { bed: plate, see: angled, light, about: near })
  draw(img, VIEW.width * VIEW.finer, job, { bed: plate, see: above, light: (dx, dy, z) => 0.72 + 0.36 * (top ? z / top : 1), about: flat })
  fs.writeFileSync(out, writePng(shrunk(img, VIEW.finer)))
  return { supports }
}

/** A picture brought down by a whole number, its clear pixels counting as none. */
function shrunk(img, by) {
  const [w, h] = [img.width / by, img.height / by]
  const data = Buffer.alloc(4 * w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0, 0]
      for (let j = 0; j < by; j++)
        for (let i = 0; i < by; i++) {
          const o = 4 * ((y * by + j) * img.width + x * by + i)
          const a = img.data[o + 3]
          for (let k = 0; k < 3; k++) sum[k] += img.data[o + k] * a
          sum[3] += a
        }
      const o = 4 * (y * w + x)
      for (let k = 0; k < 3; k++) data[o + k] = sum[3] ? Math.round(sum[k] / sum[3]) : 0
      data[o + 3] = Math.round(sum[3] / (by * by))
    }
  return { width: w, height: h, data }
}
