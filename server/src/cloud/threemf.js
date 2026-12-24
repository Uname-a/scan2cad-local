// SPDX-License-Identifier: AGPL-3.0-only
// A cleaned scan's mesh as a 3MF, in millimetres, with what the other files carry of it (CLEANUP.md K48, K53, K63) by
// 3MF's materials extension: the points' colours a corner, what was made up rather than scanned in amber, or the scans'
// picture. A program that knows no materials reads the shape alone. The zip is written as it is made, a part of the
// model at a time: the model of a mesh of millions of triangles is hundreds of megabytes of text.

import fs from 'node:fs'
import zlib from 'node:zlib'
import { crc32, dosTime } from '../zip.js'

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n'
const MODEL = '3D/3dmodel.model'
const PICTURE = '3D/Textures/texture.png'
const MOST = 0xffffffff

/** A zip written to fd a file at a time, its bytes handed in as they are made: file(name, write => …), then end(). */
class ZipOut {
  #fd
  #at = 0
  #entries = []
  constructor(fd) {
    this.#fd = fd
  }
  #put(buf) {
    fs.writeSync(this.#fd, buf)
    this.#at += buf.length
    if (this.#at > MOST) throw new Error('Too large for a 3MF (4 GB at most).')
  }
  /** make(write): write(text or bytes) as often as it likes; each is deflated on its own, one stream together. */
  file(name, make) {
    const nameBuf = Buffer.from(name, 'utf8')
    const { time, date } = dosTime(new Date())
    const e = { nameBuf, at: this.#at, crc: 0, size: 0, packed: 0, time, date }
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x0800, 6)
    head.writeUInt16LE(8, 8)
    head.writeUInt16LE(time, 10)
    head.writeUInt16LE(date, 12)
    head.writeUInt16LE(nameBuf.length, 26)
    this.#put(Buffer.concat([head, nameBuf]))
    const pack = (data, finishFlush) => {
      const packed = zlib.deflateRawSync(data, { level: 5, finishFlush })
      e.crc = crc32(data, e.crc)
      e.size += data.length
      e.packed += packed.length
      if (e.size > MOST) throw new Error('Too large for a 3MF (4 GB at most).')
      this.#put(packed)
    }
    make((data) => pack(typeof data === 'string' ? Buffer.from(data, 'latin1') : data, zlib.constants.Z_SYNC_FLUSH))
    pack(Buffer.alloc(0), zlib.constants.Z_FINISH)
    // Its checksum and sizes, known now, where its header left them out.
    const sums = Buffer.alloc(12)
    sums.writeUInt32LE(e.crc, 0)
    sums.writeUInt32LE(e.packed, 4)
    sums.writeUInt32LE(e.size, 8)
    fs.writeSync(this.#fd, sums, 0, 12, e.at + 14)
    this.#entries.push(e)
  }
  end() {
    const from = this.#at
    for (const e of this.#entries) {
      const c = Buffer.alloc(46)
      c.writeUInt32LE(0x02014b50, 0)
      c.writeUInt16LE(20, 4)
      c.writeUInt16LE(20, 6)
      c.writeUInt16LE(0x0800, 8)
      c.writeUInt16LE(8, 10)
      c.writeUInt16LE(e.time, 12)
      c.writeUInt16LE(e.date, 14)
      c.writeUInt32LE(e.crc, 16)
      c.writeUInt32LE(e.packed, 20)
      c.writeUInt32LE(e.size, 24)
      c.writeUInt16LE(e.nameBuf.length, 28)
      c.writeUInt32LE(e.at, 42)
      this.#put(Buffer.concat([c, e.nameBuf]))
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(this.#entries.length, 8)
    end.writeUInt16LE(this.#entries.length, 10)
    end.writeUInt32LE(this.#at - from, 12)
    end.writeUInt32LE(from, 16)
    this.#put(end)
  }
}

/** count lines, line(i) each ('' for none), written a block at a time. */
function lines(write, count, line) {
  const per = 100_000
  for (let at = 0; at < count; at += per) {
    let s = ''
    for (let i = at; i < Math.min(count, at + per); i++) s += line(i)
    if (s) write(s)
  }
}

const f6 = (v) => (Math.round(v * 1e6) / 1e6).toString()
const hex = (c) => `#${(0x1000000 + c).toString(16).slice(1).toUpperCase()}`

/**
 * The model written to fd (open for writing, empty). positions, triangles: the mesh, its corners joined by their place.
 * colour(f, v): a triangle's corner's colour as 0xrrggbb (f the triangle, v its vertex), or null for a mesh with none.
 * texture: { png, uv (two for each of its coordinates, v up from the bottom), corners (a triangle's corners' coordinate
 * numbers) }, which goes before the colours: a triangle of a 3MF has the one or the other. Returns the triangles
 * written: one two corners of which are one place has no area, and 3MF allows none such.
 */
export function write3mf(fd, { positions: P, triangles: T, colour = null, texture = null }) {
  const zip = new ZipOut(fd)
  const faces = T.length / 3
  const picture = texture ? '<Default Extension="png" ContentType="image/png"/>' : ''
  zip.file('[Content_Types].xml', (w) => w(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>${picture}</Types>`))
  const rels = (target, type) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/${target}" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/${type}"/></Relationships>`
  zip.file('_rels/.rels', (w) => w(rels(MODEL, '3dmodel')))
  if (texture) {
    zip.file('3D/_rels/3dmodel.model.rels', (w) => w(rels(PICTURE, '3dtexture')))
    zip.file(PICTURE, (w) => w(texture.png))
  }
  let written = 0
  zip.file(MODEL, (w) => {
    w(`${XML}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><metadata name="Application">Scan2CAD Local</metadata><resources>\n`)
    // Each colour once, by its number.
    const numbers = new Map()
    const numberOf = (c) => {
      let n = numbers.get(c)
      if (n === undefined) numbers.set(c, (n = numbers.size))
      return n
    }
    let of = null
    if (texture) {
      w(`<m:texture2d id="1" path="/${PICTURE}" contenttype="image/png"/>\n<m:texture2dgroup id="2" texid="1">\n`)
      lines(w, texture.uv.length / 2, (i) => `<m:tex2coord u="${texture.uv[2 * i].toFixed(6)}" v="${texture.uv[2 * i + 1].toFixed(6)}"/>\n`)
      w('</m:texture2dgroup>\n')
      of = texture.corners
    } else if (colour) {
      of = new Uint32Array(T.length)
      for (let i = 0; i < T.length; i++) of[i] = numberOf(colour(Math.floor(i / 3), T[i]))
      const all = [...numbers.keys()]
      w('<m:colorgroup id="2">\n')
      lines(w, all.length, (i) => `<m:color color="${hex(all[i])}"/>\n`)
      w('</m:colorgroup>\n')
    }
    w(`<object id="3" type="model"${of ? ' pid="2" pindex="0"' : ''}><mesh><vertices>\n`)
    lines(w, P.length / 3, (i) => `<vertex x="${f6(P[3 * i])}" y="${f6(P[3 * i + 1])}" z="${f6(P[3 * i + 2])}"/>\n`)
    w('</vertices><triangles>\n')
    lines(w, faces, (f) => {
      const [a, b, c] = [T[3 * f], T[3 * f + 1], T[3 * f + 2]]
      if (a === b || b === c || a === c) return ''
      written++
      const p = of ? ` pid="2" p1="${of[3 * f]}"${of[3 * f] === of[3 * f + 1] && of[3 * f] === of[3 * f + 2] ? '' : ` p2="${of[3 * f + 1]}" p3="${of[3 * f + 2]}"`}` : ''
      return `<triangle v1="${a}" v2="${b}" v3="${c}"${p}/>\n`
    })
    w('</triangles></mesh></object></resources><build><item objectid="3"/></build></model>\n')
  })
  zip.end()
  return written
}
