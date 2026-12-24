// SPDX-License-Identifier: AGPL-3.0-only
// A part's picture in its sliced job (ROADMAP D7), for the printer's screen: a
// slicer run by its command line puts none in. It is the first view of the
// part's own sheet of six (pipeline.js, <part>_model.png: three across and two
// down, the angled view first), trimmed to the part and scaled, written as the
// slicers write theirs: PNG, base64, in the G-code's comments.

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pipeline } from 'node:stream/promises'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** A picture past this many pixels is none of ours. */
const MOST_PIXELS = 40e6

/** A PNG of 8 bits a channel, colour with or without alpha, as { width, height, data: RGBA }; null for another kind. */
export function readPng(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIGNATURE)) return null
  const parts = []
  let head = null
  for (let at = 8; at + 12 <= buf.length; ) {
    const n = buf.readUInt32BE(at)
    const type = buf.toString('latin1', at + 4, at + 8)
    if (at + 12 + n > buf.length) return null
    const body = buf.subarray(at + 8, at + 8 + n)
    if (type === 'IHDR') head = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9], interlaced: body[12] }
    else if (type === 'IDAT') parts.push(body)
    else if (type === 'IEND') break
    at += 12 + n
  }
  if (!head || head.depth !== 8 || head.interlaced || ![2, 6].includes(head.colour) || !head.width || !head.height || head.width * head.height > MOST_PIXELS) return null
  const bpp = head.colour === 6 ? 4 : 3
  const stride = head.width * bpp
  let raw
  try {
    raw = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: (stride + 1) * head.height })
  } catch {
    return null
  }
  if (raw.length < (stride + 1) * head.height) return null
  const data = Buffer.alloc(head.width * head.height * 4)
  let before = Buffer.alloc(stride)
  for (let y = 0; y < head.height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    if (filter > 4) return null
    if (filter)
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0
        const b = before[i]
        const c = i >= bpp ? before[i - bpp] : 0
        let add
        if (filter === 1) add = a
        else if (filter === 2) add = b
        else if (filter === 3) add = (a + b) >> 1
        else {
          const p = a + b - c
          const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
          add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        }
        line[i] = (line[i] + add) & 255
      }
    for (let x = 0; x < head.width; x++) {
      const [i, o] = [x * bpp, (y * head.width + x) * 4]
      data[o] = line[i]
      data[o + 1] = line[i + 1]
      data[o + 2] = line[i + 2]
      data[o + 3] = bpp === 4 ? line[i + 3] : 255
    }
    before = line
  }
  return { width: head.width, height: head.height, data }
}

/** RGBA as a PNG. */
export function writePng({ width, height, data }) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  const chunk = (type, body) => {
    const b = Buffer.alloc(12 + body.length)
    b.writeUInt32BE(body.length, 0)
    b.write(type, 4, 'latin1')
    body.copy(b, 8)
    b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + body.length)) >>> 0, 8 + body.length)
    return b
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

/** A shape this much of the largest is the part's too: the view's name and its axes are far less. */
const PART_SHARE = 0.06

/** The first of a sheet's views (three across, two down), its background clear, cut to the part: its large shapes; null where it shows nothing. */
export const firstView = (sheet, opts) => cutPart(sheet, { ...opts, width: Math.floor(sheet.width / 3), height: Math.floor(sheet.height / 2) })

/** The pixels drawn that are in a block of three by three all drawn, as a mask of w × h: what is thinner is gone. */
function opened(w, h, drawn) {
  const is = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (drawn(x, y)) is[y * w + x] = 1
  const out = new Uint8Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      if (!(is[i] && is[i - 1] && is[i + 1] && is[i - w - 1] && is[i - w] && is[i - w + 1] && is[i + w - 1] && is[i + w] && is[i + w + 1])) continue
      for (const j of [i - w, i, i + w]) out.fill(1, j - 1, j + 2)
    }
  return out
}

/**
 * The part in the top left width × height of a picture (all of it by default), its background clear, cut to its large
 * shapes; null where it shows nothing. differs: how far from the background's colour a pixel is the part's; lines: false
 * leaves lines one or two pixels wide out (a coordinate plane's edge, an axis); least: the pixels a part has at least.
 */
export function cutPart(sheet, { width: w = sheet.width, height: h = sheet.height, differs = 10, lines = true, least = 1 } = {}) {
  if (w < 8 || h < 8) return null
  const at = (x, y) => (y * sheet.width + x) * 4
  // Its corner is the background.
  const bg = sheet.data.subarray(at(1, 1), at(1, 1) + 4)
  const drawn = (x, y) => {
    const o = at(x, y)
    return sheet.data[o + 3] > 8 && (bg[3] <= 8 || Math.max(Math.abs(sheet.data[o] - bg[0]), Math.abs(sheet.data[o + 1] - bg[1]), Math.abs(sheet.data[o + 2] - bg[2])) > differs)
  }
  const thick = lines ? null : opened(w, h, drawn)
  const shows = lines ? drawn : (x, y) => thick[y * w + x] === 1
  // Each shape its number, and how many pixels it has.
  const of = new Int32Array(w * h)
  const sizes = [0]
  const stack = []
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      if (of[y * w + x] || !shows(x, y)) continue
      const id = sizes.push(0) - 1
      of[y * w + x] = id
      stack.push(y * w + x)
      while (stack.length) {
        const i = stack.pop()
        sizes[id]++
        const [cx, cy] = [i % w, Math.floor(i / w)]
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]])
          if (nx > 0 && ny > 0 && nx < w - 1 && ny < h - 1 && !of[ny * w + nx] && shows(nx, ny)) {
            of[ny * w + nx] = id
            stack.push(ny * w + nx)
          }
      }
    }
  const most = sizes.reduce((a, b) => Math.max(a, b), 0)
  if (most < least) return null
  const part = (x, y) => of[y * w + x] > 0 && sizes[of[y * w + x]] >= PART_SHARE * most
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++)
      if (part(x, y)) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
  if (x1 < x0) return null
  const [W, H] = [x1 - x0 + 1, y1 - y0 + 1]
  const data = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (part(x0 + x, y0 + y)) {
        const o = at(x0 + x, y0 + y)
        sheet.data.copy(data, (y * W + x) * 4, o, o + 4)
      }
  return { width: W, height: H, data }
}

/** A picture within width × height, whole, in the middle, the rest clear (room: the share of it filled): each pixel the mean of those it covers. */
export function fitted(img, width, height, room = 0.94) {
  const k = Math.min((width * room) / img.width, (height * room) / img.height)
  const [w, h] = [Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))]
  const [ox, oy] = [Math.floor((width - w) / 2), Math.floor((height - h) / 2)]
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [x0, x1] = [Math.floor((x * img.width) / w), Math.max(Math.floor((x * img.width) / w) + 1, Math.ceil(((x + 1) * img.width) / w))]
      const [y0, y1] = [Math.floor((y * img.height) / h), Math.max(Math.floor((y * img.height) / h) + 1, Math.ceil(((y + 1) * img.height) / h))]
      const sum = [0, 0, 0, 0]
      let n = 0
      for (let j = y0; j < Math.min(y1, img.height); j++)
        for (let i = x0; i < Math.min(x1, img.width); i++) {
          const o = (j * img.width + i) * 4
          const a = img.data[o + 3]
          for (let c = 0; c < 3; c++) sum[c] += img.data[o + c] * a
          sum[3] += a
          n++
        }
      if (!sum[3]) continue
      const o = ((oy + y) * width + ox + x) * 4
      for (let c = 0; c < 3; c++) data[o + c] = Math.round(sum[c] / sum[3])
      data[o + 3] = Math.round(sum[3] / n)
    }
  return { width, height, data }
}

/** The sizes a printer's preset asks for ("272x272", "110x110/PNG"; one text or a list), those in PNG; four at most. */
export function sizesOf(thumbnails, format = '') {
  return [thumbnails]
    .flat()
    .flatMap((s) => String(s ?? '').split(','))
    .map((s) => s.trim().match(/^(\d{1,4})x(\d{1,4})(?:\/(\w+))?$/i))
    .filter((m) => m && /^(png)?$/i.test(m[3] ?? format ?? '') && Number(m[1]) >= 16 && Number(m[2]) >= 16 && Number(m[1]) <= 800 && Number(m[2]) <= 800)
    .map((m) => [Number(m[1]), Number(m[2])])
    .slice(0, 4)
}

/** The pictures as a G-code's comments, as the slicers write them. */
export function commentsOf(pngs) {
  const out = ['; THUMBNAIL_BLOCK_START']
  for (const { width, height, png } of pngs) {
    const text = png.toString('base64')
    out.push('', ';', `; thumbnail begin ${width}x${height} ${text.length}`, ...text.match(/.{1,78}/g).map((l) => `; ${l}`), '; thumbnail end', ';')
  }
  return `${[...out, '; THUMBNAIL_BLOCK_END', ''].join('\n')}\n`
}

/** A part's sheet of views beside its files: <part>_model.png; null where there is none. */
export function sheetOf(outDir) {
  try {
    const f = fs.readdirSync(outDir).find((x) => /_model\.png$/i.test(x))
    return f ? path.join(outDir, f) : null
  } catch {
    return null
  }
}

/** Fewer pixels than this in a sheet's first view, the pale planes and the thin lines aside, are its numbers and axes: no part. */
const NO_PART = 1500

/** Whether a sheet's file is one that shows no part: a run kept before its workspace was put on screen first (pipeline.js). One not to be read is taken as it is. */
export function emptySheet(file) {
  const sheet = readPng(fs.readFileSync(file))
  return Boolean(sheet) && !firstView(sheet, { differs: 45, lines: false, least: NO_PART })
}

/** Put a part's picture into its G-code: after the slicer's own head, unless it has one. Returns the sizes put in. */
export async function putPicture(gcode, sheetFile, sizes) {
  if (!sheetFile || !sizes.length) return []
  const sheet = readPng(fs.readFileSync(sheetFile))
  const view = sheet && firstView(sheet)
  if (!view) return []
  const fd = fs.openSync(gcode, 'r')
  const start = Buffer.alloc(65536)
  const n = fs.readSync(fd, start, 0, start.length, 0)
  fs.closeSync(fd)
  const text = start.toString('latin1', 0, n)
  if (/^; thumbnail(_\w+)? begin/m.test(text)) return []
  const end = text.match(/^; HEADER_BLOCK_END\r?\n/m)
  // OrcaSlicer's head, or after PrusaSlicer's first line, which says whose it is.
  const at = end ? end.index + end[0].length : text.startsWith(';') ? text.indexOf('\n') + 1 : 0
  const tmp = `${gcode}.tmp`
  fs.writeFileSync(tmp, start.subarray(0, at))
  fs.appendFileSync(tmp, `${at ? '\n' : ''}${commentsOf(sizes.map(([width, height]) => ({ width, height, png: writePng(fitted(view, width, height)) })))}`)
  await pipeline(fs.createReadStream(gcode, { start: at }), fs.createWriteStream(tmp, { flags: 'a' }))
  fs.renameSync(tmp, gcode)
  return sizes
}
