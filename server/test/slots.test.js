// SPDX-License-Identifier: AGPL-3.0-only
// A slot of a CAD part among its features (CAPTURE.md Y50, src/slots.js): found by its two walls and two round ends, a
// pocket with rounded corners not; its width, its length and its middle read off the scan, and whether their ± covers
// the truth. Seeded; TRIALS in the environment for a longer run.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { across, fitElement, readSize, spread, weigh } from '../src/featurefit.js'
import { featuresOf, measureItems, pickedFaces, readFaces } from '../src/measured.js'
import { featuresCsv, itemOf, measuredTables } from '../src/measureset.js'
import { lengthOf, middleOff } from '../src/slots.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { featureGroups, featureLine, featureName } from '../public/app/measuredwords.js'
import { madeUpCheck, onto, scanner, seeded, surfaceOf, tallies, writeScan } from './madeupcheck.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)
const TRIALS = Number(process.env.TRIALS) || 60
const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a}, not ${b} ± ${e}`)
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i])

/** A block 60 × 40 × 10: a slot 8 × 28 through it along X about 20, 12; a key 6 × 20, 5 tall, along Y about 50, 20; a pocket 20 × 12 with R3 corners about 20, 30. */
async function block() {
  const k = await OcctKernel.init()
  // Along X, or along Y (up).
  const bar = (r, l, h, up = false) => {
    const m = l / 2 - r
    const box = up ? k.translate(k.makeBox(2 * r, 2 * m, h), -r, -m, 0) : k.translate(k.makeBox(2 * m, 2 * r, h), -m, -r, 0)
    return [-m, m].reduce((s, d) => k.fuse(s, k.translate(k.makeCylinder(r, h), up ? 0 : d, up ? d : 0, 0)), box)
  }
  const rounded = (l, w, r, h) => {
    let s = k.fuse(k.translate(k.makeBox(l, w - 2 * r, h), -l / 2, -(w / 2 - r), 0), k.translate(k.makeBox(l - 2 * r, w, h), -(l / 2 - r), -w / 2, 0))
    for (const x of [-1, 1]) for (const y of [-1, 1]) s = k.fuse(s, k.translate(k.makeCylinder(r, h), x * (l / 2 - r), y * (w / 2 - r), 0))
    return s
  }
  const key = k.translate(bar(3, 20, 6, true), 50, 20, 9)
  const body = k.cut(k.cut(k.fuse(k.makeBox(60, 40, 10), key), k.translate(bar(4, 28, 14), 20, 12, -2)), k.translate(rounded(20, 12, 3, 8), 20, 30, 6))
  const step = k.exportStep(k.unifySameDomain(body))
  k.releaseAll()
  return step
}

let dir
let part
let list
before(async () => {
  dir = tempDir('s2c-slots-')
  await madeUpCheck(dir, { step: await block(), scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] })
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file: path.join(dir, 'faces.bin') })
  part = readFaces(path.join(dir, 'faces.bin'))
  list = featuresOf(part)
})
const none = { points: [], faces: [], sizes: [] }
const slots = () => list.filter((f) => f.kind === 'slot')

test('a slot and a key are found, each with its width and its length over the ends; a pocket with rounded corners is none', () => {
  const got = slots().map((f) => [f.groups[0].element.side, Number(f.width.toFixed(3)), Number(f.length.toFixed(3)), f.at.map((v) => Number(v.toFixed(2)))])
  assert.deepEqual(got.sort((a, b) => b[1] - a[1]), [
    ['bore', 8, 28, [20, 12, 5]],
    ['boss', 6, 20, [50, 20, 12.5]],
  ])
  // Its faces are still among the others too.
  assert.equal(list.filter((f) => f.kind === 'cylinder').length, 8)
})

test('its width, its length and its middle are read off the scan, each with its ±; one end not seen, and it is not read', () => {
  const s = seeded(7)
  const slot = slots().find((f) => f.groups[0].element.side === 'bore')
  // Milled 0.1 wider and 0.2 longer than drawn, its middle 0.06 off along it.
  const scan = (seen = () => true) => surfaceOf(part, s).filter(seen).map(({ p, n, face }) => {
    const at = slot.groups.findIndex((g) => g.which.includes(face))
    const noise = 0.008 * s.gauss()
    if (at < 0) return { p: add(p, n, noise), n, off: noise }
    // The ends: a cylinder 0.05 larger, moved out by 0.05; the walls 0.05 back; all 0.06 along X.
    const out = at < 2 ? (slot.groups[at].element.at[0] > 20 ? 0.05 : -0.05) : 0
    const q = add(add(p, n, noise - 0.05), [out + 0.06, 0, 0])
    return { p: q, n, off: noise - 0.05 + (out + 0.06) * n[0] }
  })
  writeScan(dir, scan(), (x) => x.off)
  const f = measureItems({ dir, items: none, T: 0.1, features: true }).features.list.find((x) => x.id === slot.id)
  near(f.value, 8.1, f.u + 1e-3, 'its width')
  near(f.length, 28.2, f.lengthU + 1e-3, 'its length')
  near(f.off, 0.06, f.offU + 1e-3, 'its middle')
  assert.ok(f.read && f.u < 0.03 && f.lengthU < 0.05 && f.offU < 0.04, JSON.stringify(f))
  assert.deepEqual([f.nominal, f.lengthNominal], [8, 28])
  // On the list as two sizes, held to their limits.
  const sizeOf1 = (which, as) => {
    const { a, b, kind, nominal } = pickedFaces({ dir, which, as })
    return itemOf('sizes', { name: as, a, b, kind, nominal, lower: nominal - 0.15, upper: nominal + 0.15 })
  }
  const items = { ...none, sizes: [sizeOf1(f.walls, 'size'), sizeOf1(f.ends, 'length')] }
  assert.deepEqual(items.sizes.map((x) => [x.kind, x.nominal]), [['distance', 8], ['length', 28]])
  const { sizes } = measureItems({ dir, items, T: 0.1 })
  near(sizes.list[0].value, f.value, 0.003)
  near(sizes.list[1].value, f.length, 0.003)
  assert.deepEqual(sizes.list.map((x) => x.verdict), ['in', 'out'])
  const table = measuredTables({ sizes }, { t: (x) => x, sz: { num: (v) => v.toFixed(3), words: (x) => x } }).find((x) => x.title === 'Sizes')
  assert.equal(table.rows[1].cells[1], 'length over its ends')
  // Centre to centre, as two round faces picked by hand are, it is another size; a wall has no such length.
  assert.equal(pickedFaces({ dir, which: f.ends, as: 'size' }).nominal, 20)
  assert.equal(pickedFaces({ dir, which: [f.ends[0], f.walls[0]], as: 'length' }).why, 'ends')
  const gone = slot.groups[1].which
  writeScan(dir, scan((x) => !gone.includes(x.face)), (x) => x.off)
  const not = measureItems({ dir, items: none, T: 0.1, features: true }).features.list.find((x) => x.id === slot.id)
  assert.deepEqual([not.read, not.value, not.length, not.nominal], [false, undefined, undefined, 8])
})

test('in the window and in the CSV: its width by its length, and each with its own ±', () => {
  const f = { id: 'slot1', kind: 'slot', name: 'Slot 1', side: 'bore', nominal: 8, lengthNominal: 28, read: true, value: 8.1, u: 0.01, length: 28.2, lengthU: 0.02, off: 0.06, offU: 0.02, seenPct: 98, n: 900, at: [20, 12, 5] }
  assert.deepEqual(featureGroups([f]).map((g) => [g.head, g.list.length]), [['Slots and keys', 1]])
  assert.equal(featureName(f), 'Slot 1')
  assert.deepEqual(featureLine(f), { value: '8.100 × 28.200 ± 0.020 mm', nominal: 'CAD 8.000 × 28.000', more: 'a slot; 8.100 ± 0.010 mm wide; 28.200 ± 0.020 mm long over its ends; its middle 0.060 ± 0.020 mm off; 98 % of it seen' })
  assert.equal(featureLine({ ...f, read: false }).value, 'no scan there')
  const csv = featuresCsv([f])
  assert.match(csv, /\r\nSlot 1,slot width,slot,mm,8,8\.1,0\.01,0\.1,0\.06,/)
  assert.match(csv, /\r\nSlot 1,slot length,slot,mm,28,28\.2,0\.02,0\.2,0\.06,/)
})

test(`the ± of a slot’s width, length and middle covers the truth 95 times in 100, on ${TRIALS} made-up scans`, (t) => {
  const s = seeded(808)
  const { rnd, gauss } = s
  const { all, count, covers } = tallies()
  for (let k = 0; k < TRIALS; k++) {
    const S = 10 + 50 * rnd()
    const { way, spoil, check } = scanner(s, S)
    const axis = way()
    const at = way().map((v) => (v * S) / 2)
    const [u, w] = across(axis)
    const side = rnd() < 0.5 ? 'bore' : 'boss'
    const out = side === 'bore' ? -1 : 1
    const r = 2 + 5 * rnd()
    const gap = r * (0.5 + 4 * rnd())
    const h = 2 + 8 * rnd()
    // The true slot, and the drawing of it a little off: 0.04 in its sizes, 0.05 in its place.
    const parts = (c, r1, gap1) => {
      const end = (q) => ({ kind: 'cylinder', axis, at: add(c, u, (q * gap1) / 2), radius: r1, side })
      const wall = (q) => ({ kind: 'plane', n: w.map((v) => v * q * out), at: add(c, w, q * r1) })
      return [end(-1), end(1), wall(1), wall(-1)]
    }
    const real = parts(at, r, gap)
    const shift = add(add([0, 0, 0], u, 0.05 * gauss()), w, 0.05 * gauss())
    const drawn = parts(add(at, shift), r + 0.02 * gauss(), gap + 0.04 * gauss())
    const clouds = [[], [], [], []]
    const step = 0.45
    for (let z = -h / 2; z < h / 2; z += step) {
      for (const [i, q] of [[0, -1], [1, 1]]) for (let a = -Math.PI / 2; a < Math.PI / 2; a += step / r) {
        const p = onto(real[i], add(add(add(real[i].at, axis, z), u, q * r * Math.cos(a)), w, r * Math.sin(a)))
        clouds[i].push(...spoil(p.p, p.n))
      }
      for (const i of [2, 3]) for (let x = -gap / 2; x < gap / 2; x += step) {
        const p = onto(real[i], add(add(real[i].at, axis, z), u, x))
        clouds[i].push(...spoil(p.p, p.n))
      }
    }
    const fits = drawn.map((e, i) => fitElement(e, Float64Array.from(clouds[i])))
    if (fits.some((f) => !f)) continue
    count('its width', 2 * r, readSize({ kind: 'distance' }, fits[2], fits[3], { check }))
    count('its length', gap + 2 * r, readSize({ kind: 'length', nominal: lengthOf(drawn[0], drawn[1]).nominal }, fits[0], fits[1], { check }))
    const m = middleOff({ ends: fits.slice(0, 2), walls: fits.slice(2), at: add(at, shift) })
    count('its middle', Math.hypot(...shift), { value: m.off, u: Math.hypot(...m.ways.map(({ on }) => spread(on.map(([f, g]) => weigh(f, g)), { lengthMm: Math.hypot(...at), check }).u)) })
  }
  for (const [name, g] of Object.entries(all)) {
    const p95 = g.parts.sort((x, y) => x - y)[Math.floor(0.95 * g.n)]
    t.diagnostic(`${name}: ${((100 * g.in) / g.n).toFixed(1)} % of ${g.n}; 95 in 100 lie within ${p95.toFixed(2)} of the ±`)
    assert.ok(g.n >= 0.9 * TRIALS && g.in >= 0.9 * g.n && p95 > 0.2, `${name}: ${g.in} of ${g.n}, ${p95.toFixed(2)}`)
  }
  assert.ok(covers() >= 95, `${covers().toFixed(1)} %`)
})
