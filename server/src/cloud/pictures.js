// SPDX-License-Identifier: AGPL-3.0-only
// Pictures of a cloud, drawn by the service with no window (CLEANUP.md K32):
// for the AI model to look at, and for the person's own agent. Each view is
// the points splatted into a depth buffer — nearer brighter, an outline where
// the depth jumps — coloured by their own colour, by which piece they are in,
// or grey; pieces lettered A, B, C …; a scale bar; the view's name. Six views
// make one sheet, a close-up one more.

import { writePng } from '../thumbnail.js'

/** Each view: the way the camera looks (into the scene), and up on the picture. */
export const VIEWS = {
  front: { look: [0, 1, 0], up: [0, 0, 1] },
  back: { look: [0, -1, 0], up: [0, 0, 1] },
  left: { look: [1, 0, 0], up: [0, 0, 1] },
  right: { look: [-1, 0, 0], up: [0, 0, 1] },
  top: { look: [0, 0, -1], up: [0, 1, 0] },
  bottom: { look: [0, 0, 1], up: [0, 1, 0] },
  iso: { look: [-1, 1, -1], up: [0, 0, 1] },
}
export const SHEET = ['top', 'front', 'right', 'iso', 'back', 'left']

/** Colours for the pieces, the part's first (as the page's PALETTE). */
export const PIECE_COLOURS = [[242, 153, 51], [77, 153, 242], [115, 204, 102], [217, 102, 191], [242, 217, 77], [102, 217, 217], [230, 89, 89], [166, 166, 166]]
const GREY = [180, 182, 188]
const BACK = [250, 250, 252]

const norm = (v) => {
  const l = Math.hypot(...v) || 1
  return v.map((x) => x / l)
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** A view's axes: right and up on the picture, f into it. */
function axesOf(name) {
  const v = VIEWS[name] ?? VIEWS.iso
  const f = norm(v.look)
  const r = norm(cross(f, v.up))
  return { r, u: cross(r, f), f }
}

// ---------------------------------------------------------------- lettering

/** A 5 × 7 font: each glyph seven rows of five bits. */
const FONT = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11111 00010 00100 00010 00001 10001 01110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', '.': '00000 00000 00000 00000 00000 01100 01100', '-': '00000 00000 00000 11111 00000 00000 00000',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
}

/** Text written into an image at (x, y), its top left, s pixels a dot, with a pale ring round it to read on anything. */
export function writeText(img, text, x, y, { s = 2, colour = [20, 20, 24], ring = [255, 255, 255] } = {}) {
  const glyphs = [...String(text).toUpperCase()].map((ch) => FONT[ch] ?? FONT[' '])
  const put = (px, py, c) => {
    if (px < 0 || py < 0 || px >= img.width || py >= img.height) return
    const o = 4 * (py * img.width + px)
    img.data[o] = c[0]
    img.data[o + 1] = c[1]
    img.data[o + 2] = c[2]
    img.data[o + 3] = 255
  }
  for (const pass of ring ? [ring, colour] : [colour]) {
    const grow = pass === ring && ring ? 1 : 0
    glyphs.forEach((g, n) => {
      const rows = g.split(' ')
      for (let ry = 0; ry < 7; ry++) {
        for (let rx = 0; rx < 5; rx++) {
          if (rows[ry][rx] !== '1') continue
          for (let dy = -grow; dy < s + grow; dy++) for (let dx = -grow; dx < s + grow; dx++) put(x + n * 6 * s + rx * s + dx, y + ry * s + dy, pass)
        }
      }
    })
  }
}

/** The letter for a piece: A … Z, then AA, AB … */
export const letterOf = (k) => (k < 26 ? String.fromCharCode(65 + k) : letterOf(Math.floor(k / 26) - 1) + String.fromCharCode(65 + (k % 26)))

// ---------------------------------------------------------------- drawing

/**
 * One view of points as an RGBA image: { width, height, data }. cloud: { positions, count, colors? }; colourOf(i) →
 * [r, g, b] for each point, its own colour or grey by default; only: the points to draw, by number (all by default):
 * the others are not there, and hide nothing; box: the region to fit ({ min, max }, all the points by default); labels: [{ text, at: [x, y, z] }] written where they fall; title written top left; bar:
 * a scale bar at the foot.
 */
export function drawView(cloud, { view = 'iso', width = 480, height = 360, colourOf = null, only = null, box = null, labels = [], title = null, spacing = null, bar: withBar = true } = {}) {
  const { r, u, f } = axesOf(view)
  const n = cloud.count
  const P = cloud.positions
  // The box's eight corners on the picture: what to fit.
  let lo = [Infinity, Infinity, Infinity]
  let hi = [-Infinity, -Infinity, -Infinity]
  if (box) {
    for (let c = 0; c < 8; c++) {
      const p = [c & 1 ? box.max[0] : box.min[0], c & 2 ? box.max[1] : box.min[1], c & 4 ? box.max[2] : box.min[2]]
      const q = [dot(p, r), dot(p, u), dot(p, f)]
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], q[a])
        hi[a] = Math.max(hi[a], q[a])
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
      const q = [dot(p, r), dot(p, u), dot(p, f)]
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], q[a])
        hi[a] = Math.max(hi[a], q[a])
      }
    }
  }
  if (!Number.isFinite(lo[0])) lo = hi = [0, 0, 0]
  const margin = 0.08
  const spanX = Math.max(hi[0] - lo[0], 1e-6)
  const spanY = Math.max(hi[1] - lo[1], 1e-6)
  const scale = Math.min((width * (1 - 2 * margin)) / spanX, (height * (1 - 2 * margin)) / spanY)
  const ox = width / 2 - ((lo[0] + hi[0]) / 2) * scale
  const oy = height / 2 + ((lo[1] + hi[1]) / 2) * scale
  // Each point a dot about as wide as the gap to the next, so a surface reads as one.
  const sp = spacing ?? Math.sqrt((spanX * spanY) / Math.max(1, n))
  const rad = Math.max(0, Math.min(3, Math.round(sp * scale * 0.6)))
  const depth = new Float32Array(width * height).fill(Infinity)
  const owner = new Int32Array(width * height).fill(-1)
  const drawn = only ? only.length : n
  for (let k = 0; k < drawn; k++) {
    const i = only ? only[k] : k
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    const px = Math.round(ox + (x * r[0] + y * r[1] + z * r[2]) * scale)
    const py = Math.round(oy - (x * u[0] + y * u[1] + z * u[2]) * scale)
    const d = x * f[0] + y * f[1] + z * f[2]
    for (let dy = -rad; dy <= rad; dy++) {
      const yy = py + dy
      if (yy < 0 || yy >= height) continue
      for (let dx = -rad; dx <= rad; dx++) {
        const xx = px + dx
        if (xx < 0 || xx >= width) continue
        const o = yy * width + xx
        if (d < depth[o]) {
          depth[o] = d
          owner[o] = i
        }
      }
    }
  }
  const data = new Uint8Array(width * height * 4)
  const near = lo[2]
  const far = Math.max(hi[2], near + 1e-6)
  // Where the depth jumps more than a few dots' worth: an outline.
  const jump = Math.max(4 * sp, 2 / scale)
  for (let o = 0; o < width * height; o++) {
    const i = owner[o]
    let c = BACK
    let shade = 1
    if (i >= 0) {
      c = colourOf ? colourOf(i) : cloud.colors ? [cloud.colors[3 * i], cloud.colors[3 * i + 1], cloud.colors[3 * i + 2]] : GREY
      shade = 0.62 + 0.38 * (1 - (depth[o] - near) / (far - near))
      const x = o % width
      const yy = (o / width) | 0
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const xx = x + dx
        const y2 = yy + dy
        if (xx < 0 || y2 < 0 || xx >= width || y2 >= height) continue
        const d2 = depth[y2 * width + xx]
        if (d2 === Infinity || d2 - depth[o] > jump) {
          shade *= 0.55
          break
        }
      }
    }
    data[4 * o] = Math.round(c[0] * shade)
    data[4 * o + 1] = Math.round(c[1] * shade)
    data[4 * o + 2] = Math.round(c[2] * shade)
    data[4 * o + 3] = 255
  }
  const img = { width, height, data }
  for (const l of labels) {
    const px = Math.round(ox + dot(l.at, r) * scale)
    const py = Math.round(oy - dot(l.at, u) * scale)
    const s = 3
    writeText(img, l.text, px - Math.round((l.text.length * 6 * s) / 2), py - Math.round(3.5 * s), { s, colour: [0, 0, 0] })
  }
  if (withBar) drawBar(img, scale)
  if (title) writeText(img, title, 8, 8, { s: 2 })
  return img
}

/** A scale bar at a picture's foot, scale pixels a millimetre. */
function drawBar({ width, height, data }, scale) {
  const img = { width, height, data }
  // A scale bar: a round length about a fifth of the picture wide.
  const want = (width / 5) / scale
  const pow = 10 ** Math.floor(Math.log10(want))
  const len = [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= want * 0.6) ?? want
  const bar = Math.round(len * scale)
  for (let y = height - 14; y < height - 10; y++) for (let x = 12; x < 12 + bar && x < width; x++) data.set([30, 30, 34, 255], 4 * (y * width + x))
  writeText(img, `${Number(len.toPrecision(2))} MM`, 12, height - 30, { s: 2 })
}

/** Images side by side in rows of cols, a thin line between: one image. */
export function sheetOf(images, cols = 3) {
  const w = images[0].width
  const h = images[0].height
  const rows = Math.ceil(images.length / cols)
  const W = cols * w + (cols - 1) * 2
  const H = rows * h + (rows - 1) * 2
  const data = new Uint8Array(W * H * 4).fill(200)
  images.forEach((img, k) => {
    const x0 = (k % cols) * (w + 2)
    const y0 = Math.floor(k / cols) * (h + 2)
    for (let y = 0; y < h; y++) data.set(img.data.subarray(4 * y * w, 4 * (y + 1) * w), 4 * ((y0 + y) * W + x0))
  })
  return { width: W, height: H, data }
}

/** A picture as PNG bytes. */
export const png = (img) => writePng({ ...img, data: Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength) })

/**
 * The pictures of a cloud the model and an agent look at: the sheet of six views, fitted to the box fit (all the
 * points by default: a table round a small part fills them otherwise), and, with focus, a close-up of
 * that box from three sides). pieces: { labels (a piece a point, −1 none), pieces: [{ k, centre }] } to colour and
 * letter them; else the points' own colour. Returns [{ name, png }].
 */
export function picturesOf(cloud, { pieces = null, focus = null, spacing = null, views = SHEET, size = [400, 300], fit = null } = {}) {
  const colourOf = pieces
    ? (i) => {
        const k = pieces.labels[i]
        return k < 0 ? GREY : PIECE_COLOURS[k % PIECE_COLOURS.length]
      }
    : null
  const labels = pieces ? pieces.pieces.slice(0, 26).map((p) => ({ text: letterOf(p.k), at: p.at ?? p.centre })) : []
  const out = []
  const [w, h] = size
  if (views.length) out.push({ name: 'views', png: png(sheetOf(views.map((v) => drawView(cloud, { view: v, width: w, height: h, colourOf, labels, title: v, spacing, box: fit })), 3)) })
  if (focus) {
    const pad = focus.pad ?? 0
    const box = { min: focus.min.map((v) => v - pad), max: focus.max.map((v) => v + pad) }
    // What is in the box alone: a wall of the part in front of it would hide it, and a gap stand where it is.
    const only = []
    const P = cloud.positions
    for (let i = 0; i < cloud.count; i++) {
      if (P[3 * i] >= box.min[0] && P[3 * i] <= box.max[0] && P[3 * i + 1] >= box.min[1] && P[3 * i + 1] <= box.max[1] && P[3 * i + 2] >= box.min[2] && P[3 * i + 2] <= box.max[2]) only.push(i)
    }
    out.push({ name: 'close', png: png(sheetOf(['iso', 'top', 'front'].map((v) => drawView(cloud, { view: v, width: w, height: h, colourOf, only, box, labels: focus.labels ?? [], title: `${v} close`, spacing })), 3)) })
  }
  return out
}
