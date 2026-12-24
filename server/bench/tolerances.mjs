#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// The engine's tolerances and alignments (CAPTURE.md Y45, Y47) on a made-up
// part whose errors are known, and beside them what the app's own measuring
// (datums.js, featurefit.js) reads of the same scan, where it reads the same
// thing: a hole out of its place, a seat out of true with its journal, a pin
// that is bent, and three balls to lay the part by.
//
//   node server/bench/tolerances.mjs [--noise=0.015]
//
// It starts the engine by itself (SCANLOCAL_ENGINE_DIR, SCANLOCAL_ENGINE_PORT,
// a scratch SCANLOCAL_CONFIG_DIR and SCANLOCAL_DATA_DIR) in a headless
// browser, opens the scan and prints a line a figure. Not one of the tests:
// it needs the engine built and a minute or two.

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const flags = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')))
const noise = flags.noise === undefined ? 0.015 : Number(flags.noise)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-tolerances-'))
process.env.SCANLOCAL_DATA_DIR ??= path.join(tmp, 'data')
process.env.SCANLOCAL_CONFIG_DIR ??= path.join(tmp, 'config')

const { OcctKernel } = await import('occt-wasm')
const { ENGINE_PORT } = await import('../src/config.js')
const { Engine } = await import('../src/engine.js')
const { BrowserHost } = await import('../src/browser.js')
const { measureItems, readFaces, signatureOf } = await import('../src/measured.js')
const { writeStepFaces } = await import('../src/stepfaces.js')
const { writeScan } = await import('../test/madeupcheck.js')
const { writeStl } = await import('./make.mjs')
const { makeScan } = await import('./parts.js')
const { box, compile, custom, cyl, diff, union } = await import('./shapes.js')

// ---- the part, as drawn and as made

const HOLE = { at: [30, 20], r: 8, made: [0.12, -0.05] }
const JOURNAL = { at: [58, 38], r: 10, from: 12, to: 32 }
/** Out of true with the journal by this, mm: a dial reads twice that. */
const SEAT = { r: 7, from: 32, to: 48, out: 0.05 }
/** The pin's middle stands this far out of the line of its ends. */
const PIN = { at: [15, 45], r: 4, from: 12, to: 52, bow: 0.08 }
const BALLS = [[70, 10, 15], [70, 53, 15], [38, 52, 15]]
const BALL = 5

const ball = ([x, y, z]) => custom((a, b, c) => Math.hypot(a - x, b - y, c - z) - BALL)
const pin = custom((x, y, z) => {
  const s = Math.max(0, Math.min(1, (z - PIN.from) / (PIN.to - PIN.from)))
  const r = Math.hypot(x - PIN.at[0] - 4 * PIN.bow * s * (1 - s), y - PIN.at[1]) - PIN.r
  return Math.max(r, z - PIN.to, PIN.from - 1 - z)
})
const partOf = (made) =>
  union(
    diff(box([0, 0, 0], [80, 60, 12]), cyl('z', [HOLE.at[0] + (made ? HOLE.made[0] : 0), HOLE.at[1] + (made ? HOLE.made[1] : 0), 0], HOLE.r, -1, 13)),
    cyl('z', [...JOURNAL.at, 0], JOURNAL.r, 11, JOURNAL.to),
    cyl('z', [JOURNAL.at[0] + (made ? SEAT.out : 0), JOURNAL.at[1], 0], SEAT.r, 31, SEAT.to),
    made ? pin : cyl('z', [...PIN.at, 0], PIN.r, 11, PIN.to),
    ...BALLS.map(ball),
  )
const scanOf = (hidden = []) => makeScan({ part: partOf(true), bounds: [[0, 0, 0], [80, 60, 52]], cell: 0.4, hidden, markers: [], pose: { rotate: [0, 0, 0], move: [0, 0, 0] }, seed: 45 }, { noise })

async function drawnStep() {
  const k = await OcctKernel.init()
  const round = (r, h, x, y, z) => k.translate(k.makeCylinder(r, h), x, y, z)
  let s = k.cut(k.makeBox(80, 60, 12), round(HOLE.r, 14, ...HOLE.at, -1))
  for (const more of [round(JOURNAL.r, 21, ...JOURNAL.at, 11), round(SEAT.r, 17, ...JOURNAL.at, 31), round(PIN.r, 41, ...PIN.at, 11), ...BALLS.map((b) => k.translate(k.makeSphere(BALL), ...b))]) s = k.fuse(s, more)
  const step = k.exportStep(s)
  k.releaseAll()
  return step
}

// ---- said

const rows = []
const say = (what, truth, engine, app = '—') => rows.push([what, truth, engine, app])
const mm = (v) => (typeof v === 'number' ? v.toFixed(3) : (v ?? '—'))

// ---- the app's own

async function byTheApp(scan) {
  const dir = path.join(tmp, 'check')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  const step = path.join(dir, 'input', 'part.step')
  fs.writeFileSync(step, await drawnStep())
  await writeStepFaces({ step, file: path.join(dir, 'faces.bin') })
  const F = compile(partOf(false))
  const P = scan.positions
  const N = scan.normals
  const points = Array.from({ length: P.length / 3 }, (_, i) => ({ p: [P[3 * i], P[3 * i + 1], P[3 * i + 2]], n: [N[3 * i], N[3 * i + 1], N[3 * i + 2]] }))
  writeScan(dir, points, ({ p }) => F(...p))
  const { faces } = readFaces(path.join(dir, 'faces.bin'))
  const flat = (axis, at) => faces.map((f, index) => ({ f, index })).filter(({ f }) => f.kind === 'plane' && Math.abs(f.at[axis] - at) < 1e-3 && Math.abs(f.way[axis]) > 0.99).map(({ f, index }) => ({ index, ...signatureOf(f) }))
  const datums = [['A', flat(2, 0)], ['B', flat(0, 0)], ['C', flat(1, 0)]].map(([letter, list]) => ({ letter, faces: list }))
  const read = measureItems({ dir, items: { points: [], faces: [], sizes: [], datums }, T: 0.1, features: true })
  if (!read.datums?.set) throw new Error('The app could not set the scan by its datums.')
  return (x, y, r) => read.features.list.find((f) => f.kind === 'cylinder' && Math.hypot(f.at[0] - x, f.at[1] - y) < 1 && Math.abs(f.nominal - 2 * r) < 0.01)
}

// ---- the engine's

const settings = { get: () => ({ engine: { token: crypto.randomBytes(16).toString('hex'), consent: true, showWindow: false } }) }
const kept = settings.get()
settings.get = () => kept
const browser = new BrowserHost({ settings, log: () => {} })
const engine = new Engine({ settings, port: ENGINE_PORT, outDir: path.join(tmp, 'engine-out'), pageHost: browser })
const call = async (tool, args) => (await engine.call(tool, args)).json
const open = async (scan, name) => {
  const file = path.join(tmp, name)
  writeStl(file, scan)
  await engine.call('scan_open', { path: file, discard: true })
}
const fit = async (kind, point, name, more = {}) => (await call('element_fit', { kind, at: { point }, name, ...more })).element
/** A tolerance as the engine answers it, or the refusal's words. */
async function tolerance(type, refs, more = {}) {
  try {
    return (await call('dimension_add', { type, refs, ...more })).dimension
  } catch (err) {
    return { refused: err.message }
  }
}
const read = (d) => (d.refused ? `none: ${d.refused}` : `${d.atLeast ? '≥ ' : ''}${mm(d.value)}`)
const verdict = (d) => (d.refused ? 'no value' : d.verdict ? (d.verdict.pass === null ? `cannot be told (${d.verdict.untold})` : d.verdict.pass ? 'pass' : 'fail') : 'no limit')

try {
  await engine.start()
  await engine.ensurePage({ timeoutMs: 120000 })
  const scan = scanOf()
  const app = await byTheApp(scan)
  await open(scan, 'part.stl')
  await fit('plane', [45, 8, 0], 'A')
  await fit('plane', [0, 25, 6], 'B')
  await fit('plane', [45, 0, 6], 'C')
  await fit('cylinder', [HOLE.at[0] - HOLE.r, HOLE.at[1], 6], 'Hole')
  await fit('cylinder', [JOURNAL.at[0], JOURNAL.at[1] - JOURNAL.r, 22], 'Journal')
  await fit('cylinder', [JOURNAL.at[0], JOURNAL.at[1] - SEAT.r, 40], 'Seat')
  await fit('cylinder', [PIN.at[0], PIN.at[1] - PIN.r, 32], 'Pin')

  // Where the hole is: A's Z runs into the part, B's X likewise.
  const truth = 2 * Math.hypot(...HOLE.made)
  const hole = app(...HOLE.at, HOLE.r)
  const position = await tolerance('loc-position', ['Hole', 'A', 'B', 'C'], { position: { x: HOLE.at[0], y: HOLE.at[1] }, limit: { kind: 'max', max: 0.3 } })
  say('Position of the hole from A, B, C, Ø', mm(truth), `${read(position)}, ${verdict(position)} at 0.3`, hole ? `${mm(2 * hole.off)} ± ${mm(2 * hole.offU)} (twice “off its place”)` : 'not read')
  const moved = position.id !== undefined ? (await call('dimension_set_position', { dimension: position.id, position: { x: HOLE.at[0] + HOLE.made[0], y: HOLE.at[1] + HOLE.made[1] } })).dimension : null
  if (moved) say('The same, the place set to where it was made', '0.000', read(moved))
  say('Diameter of the hole', mm(2 * HOLE.r), mm((await tolerance('size-diameter', ['Hole'])).value), hole ? `${mm(hole.value)} ± ${mm(hole.u)}` : 'not read')
  for (const [type, what] of [['runout-circular', 'Circular run-out of the seat about the journal'], ['runout-total', 'Total run-out of the seat about the journal']]) {
    const d = await tolerance(type, ['Seat', 'Journal'], { limit: { kind: 'max', max: 0.15 } })
    say(what, mm(2 * SEAT.out), `${read(d)}, ${verdict(d)} at 0.15`)
  }
  say('Straightness of the pin’s axis, Ø', mm(PIN.bow), read(await tolerance('form-straightness-axis', ['Pin'])))
  say('Straightness of the pin’s lines', mm(PIN.bow), read(await tolerance('form-straightness', ['Pin'])))
  say('Straightness of the underside’s lines', '0.000', read(await tolerance('form-straightness', ['A'])))
  const counts = async () => {
    const r = await call('report_get', { format: 'json' })
    return JSON.stringify((r.report ?? r).checks ?? null)
  }
  say('The report’s count of verdicts', '3 pass', await counts())

  // Laid askew, then back on the three balls.
  const names = []
  for (const [i, b] of BALLS.entries()) names.push((await fit('sphere', [b[0], b[1], b[2] + BALL], `Ball ${i + 1}`)).name)
  await call('align_frame', { origin: { point: [12, -7, 5] }, z: { direction: [0.3, -0.2, 0.9] }, x: { direction: [0.8, 0.6, 0] } })
  const after = async () => {
    const { elements } = await call('session_state', {})
    return Math.max(...BALLS.map((b, i) => Math.hypot(...elements.find((e) => e.name === names[i]).fit.center.map((v, k) => v - b[k]))))
  }
  say('Askew by hand: the furthest ball from its place', '', mm(await after()))
  const laid = await call('align_references', { references: BALLS.map((nominal, i) => ({ element: names[i], nominal })) })
  say('Laid on three balls held every way: RMS', '0.000', mm(laid.rms))
  say('… the furthest ball from its place', '0.000', mm(await after()))
  await call('align_frame', { z: { direction: [0.1, 0.2, 1] }, x: null })
  const six = await call('align_references', { references: BALLS.map((nominal, i) => ({ element: names[i], nominal, hold: ['xyz', 'xz', 'z'][i] })) })
  say('Laid by six holds (xyz, xz, z): RMS', '0.000', mm(six.rms))
  const free = await engine.call('align_references', { references: BALLS.map((nominal, i) => ({ element: names[i], nominal, hold: 'z' })) }).then(() => 'taken', (err) => err.message)
  say('Three balls held along Z alone', 'refused', free)

  // The seat's upper half seen from one side only; then the whole of it.
  for (const [what, from] of [['The seat’s upper half seen from one side', 40], ['All of the seat seen from one side', 31]]) {
    await open(scanOf([{ box: { min: [40, 40, from], max: [75, 60, 47.5] } }]), `part-${from}.stl`)
    await fit('cylinder', [JOURNAL.at[0], JOURNAL.at[1] - JOURNAL.r, 22], 'Journal')
    await fit('cylinder', [JOURNAL.at[0], JOURNAL.at[1] - SEAT.r, 36], 'Seat')
    for (const max of [0.15, 0.05]) {
      const d = await tolerance('runout-total', ['Seat', 'Journal'], { limit: { kind: 'max', max } })
      say(`${what}: total run-out, limit ${max}`, mm(2 * SEAT.out), `${read(d)}${d.refused ? '' : `, ${verdict(d)}`}`)
      if (d.refused) break
    }
    say('… the report’s count of verdicts', '', await counts())
  }
} finally {
  console.log(`Noise ${noise} mm.\n\n| Figure | Truth | The engine | The app’s own |\n|---|---|---|---|`)
  for (const r of rows) console.log(`| ${r.join(' | ')} |`)
  await browser.stop().catch(() => {})
  await engine.client?.close().catch(() => {})
  await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }).catch(() => {})
}
