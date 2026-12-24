// SPDX-License-Identifier: AGPL-3.0-only
// The scanning sums on the graphics card (CAPTURE.md Y55): the service's side
// of the helper program native/capture-helper (s2c-capture), which CUDA needs
// because neither the window nor the service can run it. Fusion (Y19) is its
// first user: cardCells gives the same interface as fuse.js's Cells (add,
// sums, count), the sums made on the card, and the processor's Cells stays the
// twin it is held to (test/compute.test.js) and the fallback where there is no
// NVIDIA card or no helper.
//
// The laser lines' centres (Y106, Y54) are its second: cardCentres gives
// centres.js's lineCentres for whole camera frames, found on the card, and the
// processor's lineCentres stays their twin (test/compute.test.js).
//
// "GPU, CPU or Auto", as for local models (settings capture.compute, Settings ›
// Add-ons): 'gpu' asks for the card and says plainly when it cannot have it;
// 'cpu' never starts the helper; 'auto' uses the card where the helper and an
// NVIDIA card are both there, and the processor where the card then fails
// (withFallback).

import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { spawn, execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mark } from '../../public/i18n.js'
import { Cells } from './fuse.js'
import { lineCentres } from './centres.js'

const fail = (message, code = 'card-unavailable') => Object.assign(new Error(message), { code })
export const COMPUTE = ['auto', 'gpu', 'cpu']

const here = path.dirname(fileURLToPath(import.meta.url))
const exe = process.platform === 'win32' ? 's2c-capture.exe' : 's2c-capture'

/** Where the helper is: S2C_CAPTURE_HELPER, beside the packaged app, or the build in the source tree; null if none. */
export function helperPath() {
  const tries = [
    process.env.S2C_CAPTURE_HELPER,
    process.resourcesPath && path.join(process.resourcesPath, 'capture-helper', exe),
    path.join(here, '..', '..', '..', 'native', 'capture-helper', 'build', exe),
  ].filter(Boolean)
  return tries.find((f) => fs.existsSync(f)) ?? null
}

/** Why the helper has no card to use, in its own words (s2c-capture.cpp), the first where it gives a reason not known here. */
const WHYS = [
  mark('No NVIDIA card could be used.'),
  mark('There is no NVIDIA driver on this computer.'),
  mark('The NVIDIA driver on this computer is too old for this helper.'),
  mark('This NVIDIA card is too old for this helper (it takes the GTX 16 and RTX 20 series and newer).'),
]

/**
 * The card as the helper sees it: { helper: whether it is here, card: { cards, name, compute, processors, totalBytes,
 * freeBytes, driver } or null, why: in plain words, where there is no card to use }. The helper says a card is there
 * only once its driver has taken the kernels.
 */
export function cardState(helper = helperPath()) {
  if (!helper) return Promise.resolve({ helper: false, card: null, why: mark('The graphics card helper (s2c-capture) is not here.') })
  return new Promise((resolve) => {
    const none = (why) => resolve({ helper: true, card: null, why })
    const answered = (err, out) => {
      if (err) return none(err.killed ? mark('The graphics card did not answer in 30 seconds.') : mark('The graphics card helper did not start.'))
      try {
        const j = JSON.parse(String(out).trim())
        if (j.cards > 0) return resolve({ helper: true, card: j, why: null })
        none(WHYS.includes(j.why) ? j.why : WHYS[0])
      } catch {
        none(mark('The graphics card helper answered in a way this app does not know.'))
      }
    }
    try {
      execFile(helper, ['info'], { timeout: 30000, windowsHide: true }, answered)
    } catch (err) {
      answered(err) // a file Windows will not run at all is refused before it starts
    }
  })
}

/** The card alone, as cardState gives it, or null. */
export const cardInfo = async (helper = helperPath()) => (await cardState(helper)).card

/**
 * The binning on the card, through the helper: { add, sums, close, count } as Cells has, add and sums returning
 * promises. The frames stream to the helper as they come; the sums come back once, at the end.
 */
export async function cardCells(spacing, { maxCells = 0xffffffff, helper = helperPath() } = {}) {
  if (!helper) throw fail('The graphics card helper (s2c-capture) is not here: build it with scripts/build-capture-helper.mjs, or choose the processor.')
  const child = spawn(helper, ['fuse'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const out = []
  const err = []
  child.stdout.on('data', (b) => out.push(b))
  child.stderr.on('data', (b) => err.push(b))
  child.stdin.on('error', () => {}) // a helper that stops early is reported from its answer, not as a broken pipe
  const exited = new Promise((resolve) => child.once('close', (code) => resolve(code)))
  child.once('error', () => {})
  let ended = false
  let count = 0

  const stoppedEarly = async () => {
    await reply() // throws the helper's own reason when it gave one
    throw fail('The graphics card helper stopped early.', 'card-failed')
  }
  const write = async (buf) => {
    if (ended) return stoppedEarly()
    try {
      if (!child.stdin.write(buf)) await Promise.race([once(child.stdin, 'drain'), exited])
    } catch {
      return stoppedEarly() // the pipe closed under us: the helper has answered and gone
    }
  }
  const reply = async () => {
    const code = await exited
    ended = true
    const all = Buffer.concat(out)
    const why = Buffer.concat(err).toString('utf8').trim()
    if (all.length < 12 || all.toString('latin1', 0, 4) !== 'S2CR') throw fail(`The graphics card helper stopped (exit ${code})${why ? `: ${why}` : ''}.`, 'card-failed')
    const status = all.readUInt32LE(4)
    if (status === 1) throw fail(`At ${spacing} mm this scan needs more points than the graphics card's memory holds. Choose a larger point distance, fewer frames, or the processor.`, 'fuse-too-fine')
    if (status !== 0) throw fail(`The graphics card could not finish: ${why || `status ${status}`}.`, 'card-failed')
    return all
  }
  exited.then(() => {
    ended = true
  })

  const head = Buffer.alloc(20)
  head.write('S2CF', 0, 'latin1')
  head.writeUInt32LE(1, 4)
  head.writeDoubleLE(spacing, 8)
  head.writeUInt32LE(Math.min(0xffffffff, Math.max(0, Math.floor(maxCells))), 16)
  await write(head)

  return {
    get count() {
      return count
    },
    async add(points, weights, pose, frameNo) {
      const n = points.length / 3
      const h = Buffer.alloc(16 + 96)
      h.writeUInt32LE(1, 0)
      h.writeInt32LE(frameNo, 4)
      h.writeUInt32LE(n, 8)
      h.writeUInt32LE(weights ? 1 : 0, 12)
      for (let i = 0; i < 12; i++) h.writeDoubleLE(pose[i], 16 + 8 * i)
      await write(h)
      await write(Buffer.from(points.buffer, points.byteOffset, n * 12))
      if (weights) await write(Buffer.from(weights.buffer, weights.byteOffset, n * 4))
      if (ended) await reply() // it stopped: say why now, not at the end
    },
    async sums() {
      const end = Buffer.alloc(4)
      end.writeUInt32LE(2, 0)
      await write(end)
      child.stdin.end()
      const all = await reply()
      const n = all.readUInt32LE(8)
      count = n
      let at = 12
      const take = (Type, per) => {
        const bytes = n * per * Type.BYTES_PER_ELEMENT
        if (at + bytes > all.length) throw fail('The graphics card helper sent back less than it said.', 'card-failed')
        const a = new Type(all.buffer.slice(all.byteOffset + at, all.byteOffset + at + bytes))
        at += bytes
        return a
      }
      return { count: n, spacing, key: take(Int32Array, 3), w: take(Float64Array, 1), sum: take(Float64Array, 3), q: take(Float64Array, 6), v: take(Float64Array, 3), frames: take(Uint32Array, 1) }
    },
    async close() {
      if (!ended) child.kill()
      await exited
    },
  }
}

/**
 * The binning to use for `compute` ('auto', 'gpu' or 'cpu'): { makeCells, where, card }. makeCells is what fuseFrames
 * takes; where says 'gpu' or 'cpu'. 'gpu' with no card or helper is refused in plain words.
 */
export async function chooseCells(compute = 'auto', { helper = helperPath() } = {}) {
  const cpu = { makeCells: (spacing, o) => new Cells(spacing, o), where: 'cpu', card: null }
  if (compute === 'cpu') return cpu
  const { card, why } = await cardState(helper)
  if (!card) {
    if (compute === 'gpu') throw fail(`${why} Choose the processor.`)
    return cpu
  }
  return { makeCells: (spacing, o) => cardCells(spacing, { ...o, helper }), where: 'gpu', card }
}

/** What the card may stop on that the processor, with the computer's own memory, can still do. */
const CARD_ONLY = ['card-failed', 'fuse-too-fine']

/**
 * run(makeCells) with the binning chosen (chooseCells); on 'auto', where the card then fails or its memory is too
 * small, run once more on the processor, said in onFallback(err). Asked for the card alone, its failure is the answer.
 */
export async function withFallback(use, compute, run, onFallback = () => {}) {
  try {
    return await run(use.makeCells)
  } catch (err) {
    if (use.where !== 'gpu' || compute !== 'auto' || !CARD_ONLY.includes(err.code)) throw err
    onFallback(err)
    return run(undefined)
  }
}

const CENTRE_DEFAULTS = { minPeak: 48, minContrast: 30, reach: 6, level: 0.15, maxWidth: 24, rowFrom: 0, step: 1 }

/**
 * The laser lines' centres on the card, through the helper, for one frame after another: { centres(pictures),
 * close() }. pictures is an array of 8-bit pictures of width × height (a laser frame's left and right);
 * centres(pictures) gives, for each, rows as lineCentres gives them (rows[y] a Float64Array of x or null, and
 * rows.widths), the same numbers to the last bit. A row with more ridges than the helper keeps is found by the
 * processor instead. Options as lineCentres takes them.
 */
export async function cardCentres(width, height, options = {}, { helper = helperPath() } = {}) {
  if (!helper) throw fail('The graphics card helper (s2c-capture) is not here: build it with scripts/build-capture-helper.mjs, or choose the processor.')
  const o = { ...CENTRE_DEFAULTS, rowTo: height, ...options }
  const child = spawn(helper, ['centres'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const err = []
  child.stderr.on('data', (b) => err.push(b))
  child.stdin.on('error', () => {})
  child.once('error', () => {})
  let buf = Buffer.alloc(0)
  let gone = null
  const waiting = [] // { pictures, resolve, reject }
  const exited = new Promise((resolve) => child.once('close', (code) => resolve(code)))
  exited.then((code) => {
    const why = Buffer.concat(err).toString('utf8').trim()
    gone = fail(`The graphics card helper stopped (exit ${code})${why ? `: ${why}` : ''}.`, 'card-failed')
    for (const w of waiting.splice(0)) w.reject(gone)
  })
  child.stdout.on('data', (b) => {
    buf = buf.length ? Buffer.concat([buf, b]) : b
    for (;;) {
      const w = waiting[0]
      if (!w || buf.length < 12) return
      if (buf.toString('latin1', 0, 4) !== 'S2CC') return w.reject(fail('The graphics card helper answered in a way this app does not know.', 'card-failed'))
      const status = buf.readUInt32LE(4), n = buf.readUInt32LE(8)
      const rows = w.pictures.length * height
      const need = status === 2 ? 12 : 12 + 2 * rows + 9 * n
      if (buf.length < need) return
      waiting.shift()
      if (status === 2) {
        w.reject(fail(`The graphics card could not find the lines: ${Buffer.concat(err).toString('utf8').trim() || 'status 2'}.`, 'card-failed'))
      } else {
        const counts = new Uint16Array(buf.buffer.slice(buf.byteOffset + 12, buf.byteOffset + 12 + 2 * rows))
        const xs = new Float64Array(buf.buffer.slice(buf.byteOffset + 12 + 2 * rows, buf.byteOffset + 12 + 2 * rows + 8 * n))
        const ws = new Uint8Array(buf.buffer.slice(buf.byteOffset + 12 + 2 * rows + 8 * n, buf.byteOffset + need))
        const out = []
        let at = 0
        for (let k = 0; k < w.pictures.length; k++) {
          const r = new Array(height).fill(null), wd = new Array(height).fill(null)
          for (let y = 0; y < height; y++) {
            const c = counts[k * height + y]
            if (c === 0xffff) continue
            r[y] = xs.subarray(at, at + c)
            wd[y] = ws.subarray(at, at + c)
            at += c
          }
          r.widths = wd
          // Rows the helper could not hold whole are found here instead.
          if (status === 3) {
            const cpu = lineCentres(w.pictures[k], width, height, o)
            for (let y = 0; y < height; y++) if (r[y] && r[y].length >= 192) { r[y] = cpu[y]; wd[y] = cpu.widths[y] }
          }
          out.push(r)
        }
        w.resolve(out)
      }
      buf = buf.subarray(need)
    }
  })
  const head = Buffer.alloc(52)
  head.write('S2CL', 0, 'latin1')
  ;[1, width, height, o.rowFrom, o.rowTo, o.step, o.minPeak, o.minContrast, o.reach, o.maxWidth].forEach((v, i) => head.writeUInt32LE(v, 4 + 4 * i))
  head.writeDoubleLE(o.level, 44)
  child.stdin.write(head)
  return {
    centres(pictures) {
      if (gone) return Promise.reject(gone)
      for (const p of pictures) if (p.length < width * height) return Promise.reject(fail('A picture smaller than the frame.', 'card-failed'))
      return new Promise((resolve, reject) => {
        waiting.push({ pictures, resolve, reject })
        const h = Buffer.alloc(8)
        h.writeUInt32LE(1, 0)
        h.writeUInt32LE(pictures.length, 4)
        child.stdin.write(h)
        for (const p of pictures) child.stdin.write(p.length === width * height ? p : p.subarray(0, width * height))
      })
    },
    async close() {
      if (!gone) {
        const end = Buffer.alloc(4)
        end.writeUInt32LE(2, 0)
        child.stdin.end(end)
      }
      await exited
    },
  }
}
