// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanning sums on the graphics card (CAPTURE.md Y55): the service's side
// of the helper program native/capture-helper (s2c-capture), which CUDA needs
// because neither the window nor the service can run it. Fusion (Y19) is its
// first user: cardCells gives the same interface as fuse.js's Cells (add,
// sums, count), the sums made on the card, and the processor's Cells stays the
// twin it is held to (test/compute.test.js) and the fallback where there is no
// NVIDIA card or no helper.
//
// "GPU, CPU or Auto", as for local models: 'gpu' asks for the card and says
// plainly when it cannot have it; 'cpu' never starts the helper; 'auto' uses
// the card where the helper and an NVIDIA card are both there.

import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { spawn, execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Cells } from './fuse.js'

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

/** The card as the helper sees it: { cards, name, compute, processors, totalBytes, freeBytes, runtime, driver }, or null. */
export function cardInfo(helper = helperPath()) {
  if (!helper) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(helper, ['info'], { timeout: 20000, windowsHide: true }, (err, out) => {
      if (err) return resolve(null)
      try {
        const j = JSON.parse(String(out).trim())
        resolve(j.cards > 0 ? j : null)
      } catch {
        resolve(null)
      }
    })
  })
}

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
  const card = await cardInfo(helper)
  if (!card) {
    if (compute === 'gpu') throw fail(helper ? 'No NVIDIA card could be used here (its driver may be too old for the helper). Choose the processor.' : 'The graphics card helper (s2c-capture) is not here. Choose the processor.')
    return cpu
  }
  return { makeCells: (spacing, o) => cardCells(spacing, { ...o, helper }), where: 'gpu', card }
}
