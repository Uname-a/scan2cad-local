// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A texture's picture read (CLEANUP.md K61): PNG, and JPEG as cameras and
// scanning programs save it (baseline, Huffman-coded, any subsampling). Both
// to { width, height, data: Uint8Array RGB }, so a textured scan's points take
// their colour from it. A progressive or arithmetic-coded JPEG is refused with
// a message; the scan then comes in without its picture.

import zlib from 'node:zlib'

/** The most pixels a picture may have: 16k × 16k (a texture is 4k or 8k). */
const MAX_PIXELS = 16384 * 16384

/** A PNG or JPEG's pixels: { width, height, data (RGB, a row after the last) }. Throws on any other file. */
export function readPicture(buf) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return readPng(buf)
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) return readJpeg(buf)
  throw new Error('Not a PNG or JPEG picture.')
}

/**
 * The colour at (u, v), texture coordinates (0–1, repeating), v counted up from the bottom row as OBJ, PLY and FBX
 * count it (glTF counts down: pass 1 − v). Bilinear between the four pixels round it. Into out (three bytes).
 */
export function sampleAt(pic, u, v, out, at = 0) {
  const { width: w, height: h, data } = pic
  const fx = (u - Math.floor(u)) * w - 0.5
  const fy = (1 - (v - Math.floor(v))) * h - 0.5
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const tx = fx - x0
  const ty = fy - y0
  const wrap = (k, n) => ((k % n) + n) % n
  const xa = wrap(x0, w)
  const xb = wrap(x0 + 1, w)
  const ya = wrap(y0, h)
  const yb = wrap(y0 + 1, h)
  for (let c = 0; c < 3; c++) {
    const top = data[3 * (ya * w + xa) + c] * (1 - tx) + data[3 * (ya * w + xb) + c] * tx
    const bot = data[3 * (yb * w + xa) + c] * (1 - tx) + data[3 * (yb * w + xb) + c] * tx
    out[at + c] = Math.round(top * (1 - ty) + bot * ty)
  }
  return out
}

// ---------------------------------------------------------------- PNG

function readPng(buf) {
  let at = 8
  let width = 0
  let height = 0
  let depth = 8
  let type = 2
  let interlace = 0
  let palette = null
  let alphaKey = null
  const idat = []
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32BE(at)
    const kind = buf.toString('latin1', at + 4, at + 8)
    const body = buf.subarray(at + 8, at + 8 + len)
    if (body.length < len) throw new Error('PNG is cut short.')
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      depth = body[8]
      type = body[9]
      interlace = body[12]
    } else if (kind === 'PLTE') palette = body
    else if (kind === 'tRNS') alphaKey = body
    else if (kind === 'IDAT') idat.push(body)
    else if (kind === 'IEND') break
    at += 12 + len
  }
  void alphaKey
  if (!(width > 0 && height > 0) || width * height > MAX_PIXELS) throw new Error('PNG has no size, or too large a one.')
  if (interlace) throw new Error('An interlaced PNG is not read.')
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) throw new Error(`PNG colour type ${type} at ${depth} bits is not read.`)
  const bpp = Math.max(1, (channels * depth) / 8)
  const stride = Math.ceil((width * channels * depth) / 8)
  const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height + 1 })
  if (raw.length < (stride + 1) * height) throw new Error('PNG is cut short.')
  const rows = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[dst + x - bpp] : 0
      const b = y > 0 ? rows[dst - stride + x] : 0
      const c = x >= bpp && y > 0 ? rows[dst - stride + x - bpp] : 0
      let p = raw[src + x]
      if (f === 1) p += a
      else if (f === 2) p += b
      else if (f === 3) p += (a + b) >> 1
      else if (f === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        p += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      rows[dst + x] = p & 255
    }
  }
  const data = new Uint8Array(width * height * 3)
  // A sample: its byte (the high one of 16 bits), or a few bits scaled up.
  const sample = (y, k) => {
    if (depth === 8) return rows[y * stride + k]
    if (depth === 16) return rows[y * stride + 2 * k]
    const bit = k * depth
    const v = (rows[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1)
    return type === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1))
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = 3 * (y * width + x)
      if (type === 3) {
        const k = sample(y, x)
        if (!palette || 3 * k + 2 >= palette.length) throw new Error('PNG palette is short.')
        data[o] = palette[3 * k]
        data[o + 1] = palette[3 * k + 1]
        data[o + 2] = palette[3 * k + 2]
      } else if (channels <= 2) data[o] = data[o + 1] = data[o + 2] = sample(y, x * channels)
      else for (let c = 0; c < 3; c++) data[o + c] = sample(y, x * channels + c)
    }
  return { width, height, data }
}

// ---------------------------------------------------------------- JPEG (baseline)

const ZIGZAG = Uint8Array.from([0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63])

/** A Huffman table as lookup: code lengths 1–16 and their values to { max code a length, its first index, values }. */
function huffman(counts, values) {
  const maxcode = new Int32Array(18).fill(-1)
  const valptr = new Int32Array(17)
  const mincode = new Int32Array(17)
  let code = 0
  let k = 0
  for (let l = 1; l <= 16; l++) {
    valptr[l] = k
    mincode[l] = code
    code += counts[l - 1]
    k += counts[l - 1]
    maxcode[l] = counts[l - 1] ? code - 1 : -1
    code <<= 1
  }
  maxcode[17] = 0x7fffffff
  return { maxcode, valptr, mincode, values }
}

/** 8 × 8 inverse DCT of a block (natural order, dequantised), into bytes 0–255 at out[o + y·stride + x]. */
const COS = (() => {
  const c = new Float64Array(64)
  for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) c[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos(((2 * x + 1) * u * Math.PI) / 16)
  return c
})()
function idct(block, out, o, stride) {
  const tmp = new Float64Array(64)
  for (let y = 0; y < 8; y++)
    for (let u = 0; u < 8; u++) {
      let s = 0
      for (let v = 0; v < 8; v++) s += COS[y * 8 + v] * block[v * 8 + u]
      tmp[y * 8 + u] = s
    }
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      let s = 0
      for (let u = 0; u < 8; u++) s += COS[x * 8 + u] * tmp[y * 8 + u]
      const p = Math.round(s / 4 + 128)
      out[o + y * stride + x] = p < 0 ? 0 : p > 255 ? 255 : p
    }
}

function readJpeg(buf) {
  const qt = []
  const dcTables = []
  const acTables = []
  let frame = null
  let restart = 0
  let adobe = null
  let at = 2
  const u16 = (p) => buf.readUInt16BE(p)
  while (at + 4 <= buf.length) {
    if (buf[at] !== 0xff) {
      at++
      continue
    }
    const marker = buf[at + 1]
    if (marker === 0xff) {
      at++
      continue
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2
      continue
    }
    if (marker === 0xd9) break
    const len = u16(at + 2)
    const seg = buf.subarray(at + 4, at + 2 + len)
    if (marker === 0xdb) {
      for (let p = 0; p < seg.length; ) {
        const wide = seg[p] >> 4
        const id = seg[p] & 15
        const t = new Int32Array(64)
        for (let k = 0; k < 64; k++) t[ZIGZAG[k]] = wide ? seg.readUInt16BE(p + 1 + 2 * k) : seg[p + 1 + k]
        qt[id] = t
        p += 1 + (wide ? 128 : 64)
      }
    } else if (marker === 0xc4) {
      for (let p = 0; p < seg.length; ) {
        const cls = seg[p] >> 4
        const id = seg[p] & 15
        const counts = seg.subarray(p + 1, p + 17)
        const n = counts.reduce((a, b) => a + b, 0)
        const table = huffman(counts, seg.subarray(p + 17, p + 17 + n))
        ;(cls ? acTables : dcTables)[id] = table
        p += 17 + n
      }
    } else if (marker === 0xc0 || marker === 0xc1) {
      const height = u16(at + 5)
      const width = u16(at + 7)
      const comps = []
      for (let i = 0; i < seg[5]; i++) comps.push({ id: seg[6 + 3 * i], h: seg[7 + 3 * i] >> 4, v: seg[7 + 3 * i] & 15, q: seg[8 + 3 * i] })
      if (!(width > 0 && height > 0) || width * height > MAX_PIXELS) throw new Error('JPEG has no size, or too large a one.')
      frame = { width, height, comps }
    } else if (marker === 0xc2 || marker === 0xc6 || marker === 0xca || marker === 0xce) {
      throw new Error('A progressive JPEG is not read: save the texture as baseline JPEG or PNG.')
    } else if ((marker >= 0xc3 && marker <= 0xcf) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      throw new Error('This kind of JPEG (lossless or arithmetic-coded) is not read.')
    } else if (marker === 0xdd) restart = u16(at + 4)
    else if (marker === 0xee && seg.toString('latin1', 0, 5) === 'Adobe') adobe = seg[11]
    else if (marker === 0xda) {
      if (!frame) throw new Error('JPEG scan before its frame.')
      const n = seg[0]
      const scan = []
      for (let i = 0; i < n; i++) {
        const c = frame.comps.find((k) => k.id === seg[1 + 2 * i])
        if (!c) throw new Error('JPEG scan names no component of its frame.')
        scan.push({ c, dc: dcTables[seg[2 + 2 * i] >> 4], ac: acTables[seg[2 + 2 * i] & 15] })
      }
      at = decodeScan(buf, at + 2 + len, frame, scan, qt, restart)
      continue
    }
    at += 2 + len
  }
  if (!frame || !frame.comps[0].pixels) throw new Error('JPEG has no picture in it.')
  return toRgb(frame, adobe)
}

/** One scan's entropy-coded data, from `at`, into each component's pixels. Returns where it ends. */
function decodeScan(buf, at, frame, scan, qt, restart) {
  const hmax = Math.max(...frame.comps.map((c) => c.h))
  const vmax = Math.max(...frame.comps.map((c) => c.v))
  const mcuX = Math.ceil(frame.width / (8 * hmax))
  const mcuY = Math.ceil(frame.height / (8 * vmax))
  for (const c of frame.comps) {
    c.bw = mcuX * c.h * 8
    c.bh = mcuY * c.v * 8
    c.pixels ??= new Uint8Array(c.bw * c.bh)
    c.pred = 0
  }
  let bits = 0
  let nbits = 0
  let p = at
  const bit = () => {
    if (nbits === 0) {
      let b = p < buf.length ? buf[p++] : 0
      if (b === 0xff) {
        // Stuffed: the zero after it dropped. A marker: reached early, zeros fed and the marker left where it is.
        if (buf[p] === 0) p++
        else {
          p--
          b = 0
        }
      }
      bits = b
      nbits = 8
    }
    nbits--
    return (bits >> nbits) & 1
  }
  const receive = (s) => {
    let v = 0
    for (let i = 0; i < s; i++) v = (v << 1) | bit()
    return v
  }
  const extend = (v, s) => (s && v < 1 << (s - 1) ? v - (1 << s) + 1 : v)
  const decode = (t) => {
    if (!t) throw new Error('JPEG names a Huffman table it does not have.')
    let code = bit()
    let l = 1
    while (code > t.maxcode[l]) {
      code = (code << 1) | bit()
      if (++l > 16) throw new Error('JPEG data is damaged.')
    }
    return t.values[t.valptr[l] + code - t.mincode[l]]
  }
  const block = new Float64Array(64)
  const decodeBlock = (sc, bx, by) => {
    const c = sc.c
    const q = qt[c.q]
    if (!q) throw new Error('JPEG names a quantisation table it does not have.')
    block.fill(0)
    const s = decode(sc.dc)
    c.pred += s ? extend(receive(s), s) : 0
    block[0] = c.pred * q[0]
    for (let k = 1; k < 64; ) {
      const rs = decode(sc.ac)
      const r = rs >> 4
      const sz = rs & 15
      if (sz === 0) {
        if (r !== 15) break
        k += 16
        continue
      }
      k += r
      if (k > 63) break
      block[ZIGZAG[k]] = extend(receive(sz), sz) * q[ZIGZAG[k]]
      k++
    }
    idct(block, c.pixels, by * 8 * c.bw + bx * 8, c.bw)
  }
  const single = scan.length === 1
  const total = single ? Math.ceil((Math.ceil((frame.width * scan[0].c.h) / hmax) / 8)) * Math.ceil((Math.ceil((frame.height * scan[0].c.v) / vmax) / 8)) : mcuX * mcuY
  const perRow = single ? Math.ceil(Math.ceil((frame.width * scan[0].c.h) / hmax) / 8) : mcuX
  for (let m = 0; m < total; m++) {
    if (restart && m > 0 && m % restart === 0) {
      // To the restart marker: the bits left in the byte dropped, the predictions reset.
      nbits = 0
      while (p + 1 < buf.length && !(buf[p] === 0xff && buf[p + 1] >= 0xd0 && buf[p + 1] <= 0xd7)) p++
      p += 2
      for (const sc of scan) sc.c.pred = 0
    }
    const mx = m % perRow
    const my = Math.floor(m / perRow)
    if (single) decodeBlock(scan[0], mx, my)
    else for (const sc of scan) for (let v = 0; v < sc.c.v; v++) for (let h = 0; h < sc.c.h; h++) decodeBlock(sc, mx * sc.c.h + h, my * sc.c.v + v)
  }
  // To the next marker that is not a restart or stuffing.
  while (p + 1 < buf.length && !(buf[p] === 0xff && buf[p + 1] !== 0 && !(buf[p + 1] >= 0xd0 && buf[p + 1] <= 0xd7))) p++
  return p
}

function toRgb(frame, adobe) {
  const { width: w, height: h, comps } = frame
  const hmax = Math.max(...comps.map((c) => c.h))
  const vmax = Math.max(...comps.map((c) => c.v))
  const data = new Uint8Array(w * h * 3)
  const at = (c, x, y) => c.pixels[Math.floor((y * c.v) / vmax) * c.bw + Math.floor((x * c.h) / hmax)]
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))
  // Three components are YCbCr, unless an Adobe mark says RGB (its transform 0).
  const ycc = comps.length >= 3 && adobe !== 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = 3 * (y * w + x)
      if (comps.length < 3) {
        data[o] = data[o + 1] = data[o + 2] = at(comps[0], x, y)
        continue
      }
      const Y = at(comps[0], x, y)
      const cb = at(comps[1], x, y)
      const cr = at(comps[2], x, y)
      if (!ycc) {
        data[o] = Y
        data[o + 1] = cb
        data[o + 2] = cr
        continue
      }
      data[o] = clamp(Y + 1.402 * (cr - 128))
      data[o + 1] = clamp(Y - 0.344136 * (cb - 128) - 0.714136 * (cr - 128))
      data[o + 2] = clamp(Y + 1.772 * (cb - 128))
    }
  return { width: w, height: h, data }
}
