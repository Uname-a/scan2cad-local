// SPDX-License-Identifier: AGPL-3.0-only
// A part's picture for the parts' list (STUDIO.md W56): picture.png in its
// folder, the part alone, cut to its edges so it fills whatever frame the page
// gives it, its background clear. A CAD part's is the angled view of the sheet
// its run saved (pipeline.js, <part>_model.png), without the room round it, the
// view's name, the axes and the pale coordinate planes, which left a small part
// a speck. A cleanup's is drawn from its points (cloud/pictures.js). Each
// carries the time of the file it was made from: that file changed, it is made
// again, and otherwise only read.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { cutPart, firstView, fitted, readPng, sheetOf, writePng } from './thumbnail.js'
import { drawView } from './cloud/pictures.js'
import { readCloud } from './cloud/store.js'
import { resultFile } from './cloud/clean.js'

/** The picture's name in a part's folder. Empty: its source shows nothing to picture. */
export const LIST_PICTURE = 'picture.png'
/** Its longer side at most, in pixels: sharp in a tile on a screen at twice the size. */
const MOST = 400
/** Points drawn at most: any first ones of a cleaned cloud are an even sample of it (cloud/store.js). */
const POINTS = 400000
/** This far from the sheet's background a pixel is the part's: the coordinate planes are paler. */
const SOLID = 45
/** A part of fewer pixels in its sheet is none: the numbers and axes of a view with no part in it. */
const LEAST = 1500

/** The file a part's picture is made from: a cleanup's points, a CAD part's sheet of views; null with neither. */
export function pictureSource(dir) {
  const sheet = sheetOf(path.join(dir, 'out'))
  if (sheet) return sheet
  const cloud = resultFile(dir)
  return fs.existsSync(cloud) ? cloud : null
}

/** Whether the picture there is of its source as it is now. */
function isMade(dir, source) {
  try {
    return Math.abs(fs.statSync(path.join(dir, LIST_PICTURE)).mtimeMs - fs.statSync(source).mtimeMs) < 5
  } catch {
    return false
  }
}

/** A cut picture at most MOST pixels a side: made smaller where it is larger, never larger. */
function held(img) {
  const k = MOST / Math.max(img.width, img.height)
  return k >= 1 ? img : fitted(img, Math.ceil(img.width * k), Math.ceil(img.height * k), 1)
}

/** The box most of the points are in, a little wider: a few strays far off do not make the part small. */
function mostOf(positions, n) {
  const step = Math.max(1, Math.floor(n / 20000))
  const box = { min: [], max: [] }
  for (let a = 0; a < 3; a++) {
    const v = []
    for (let i = 0; i < n; i += step) v.push(positions[3 * i + a])
    v.sort((x, y) => x - y)
    const [lo, hi] = [v[Math.floor(0.005 * (v.length - 1))], v[Math.ceil(0.995 * (v.length - 1))]]
    const pad = 0.05 * (hi - lo)
    box.min.push(lo - pad)
    box.max.push(hi + pad)
  }
  return box
}

/** A cloud ({ count, positions, colors?, normals? }) seen from an angle, cut to the part; null for one with no points. */
export function pictureOfCloud(cloud) {
  const { count: n, positions, colors, normals } = cloud
  if (!n) return null
  // With no colour of its own, lit by the way its surface faces, where that is known: its edges show.
  const lit = (i) => {
    const l = Math.abs(normals[3 * i] * 0.35 - normals[3 * i + 1] * 0.5 + normals[3 * i + 2] * 0.79)
    return [95 + 105 * l, 105 + 105 * l, 120 + 105 * l]
  }
  const colourOf = colors ? null : normals ? lit : () => [150, 158, 172]
  const img = drawView(cloud, { view: 'iso', width: 520, height: 520, box: mostOf(positions, n), colourOf, bar: false })
  return cutPart({ ...img, data: Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength) }, { differs: 0 })
}

/** A part's picture made and kept in its folder. In a worker (cloud/work.js). Returns whether it shows anything. */
export function makePicture(dir) {
  const source = pictureSource(dir)
  if (!source) return false
  const { mtime } = fs.statSync(source)
  let img
  if (source === resultFile(dir)) img = pictureOfCloud(readCloud(source, { first: POINTS, only: ['positions', 'colors', 'normals'] }))
  else {
    const sheet = readPng(fs.readFileSync(source))
    img = sheet && firstView(sheet, { differs: SOLID, lines: false, least: LEAST })
  }
  const file = path.join(dir, LIST_PICTURE)
  writeFileAtomic(file, img ? writePng(held(img)) : Buffer.alloc(0))
  fs.utimesSync(file, mtime, mtime)
  return Boolean(img)
}

/** Pictures made at once, at most: a list of old parts looked at for the first time asks for a screenful. */
const AT_ONCE = 2

/** The list's pictures: each made when first asked for or when a cleanup changes, one at a time a part. */
export class ListPictures {
  /** apart: a task in a worker (cloud/work.js). */
  constructor(apart) {
    this.apart = apart
    this.making = new Map()
    this.running = 0
    this.waiting = []
  }

  async #inTurn(fn) {
    if (this.running >= AT_ONCE) await new Promise((go) => this.waiting.push(go))
    else this.running++
    try {
      return await fn()
    } finally {
      // The turn is handed on, or given up.
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }

  /** The picture's file, made first where there is none of the part as it is now; null where there is nothing to show. */
  async file(dir) {
    const source = pictureSource(dir)
    if (!source) return null
    // One being made was begun, perhaps, before the part last changed: looked at once it is done.
    while (this.making.has(dir)) await this.making.get(dir).catch(() => {})
    if (!isMade(dir, source)) {
      const p = this.#inTurn(() => this.apart('listPicture', { jobDir: dir })).finally(() => this.making.delete(dir))
      this.making.set(dir, p)
      await p
    }
    const file = path.join(dir, LIST_PICTURE)
    return fs.existsSync(file) && fs.statSync(file).size ? file : null
  }
}
