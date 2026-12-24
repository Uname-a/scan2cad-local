// SPDX-License-Identifier: AGPL-3.0-only
// Sizes on a cut through the part (src/cuts.js, CAPTURE.md Y51): the lines and arcs the CAD part's faces make there,
// what a size of them is, and whether each is read off made-up scans within its own ±. Seeded; TRIALS in the
// environment for a longer run.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { cutIn, cutName } from '../src/cuts.js'
import { cutSheet, itemsOn, measureItems, pickedFaces, readFaces } from '../src/measured.js'
import { Measuring } from '../src/measurerun.js'
import { measureRoutes } from '../src/measureroutes.js'
import { itemsOf, measuredCsv } from '../src/measureset.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { madeUpCheck, scanner, seeded, surfaceOf, tallies, writeScan } from './madeupcheck.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)
const TRIALS = Number(process.env.TRIALS) || 20
const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a}, not ${b} ± ${e}`)

/**
 * A block 40 × 30 × 12: its corner at 0, 0 rounded by 5 mm, a slot that leaves a wall 2 mm thick along x = 40, a Ø8 hole
 * at 12, 20, a wall cut at 60° across the corner at 0, 30, and a cone Ø6 to Ø8 (over 12) at 24, 10.
 */
async function block() {
  const k = await OcctKernel.init()
  let b = k.cut(k.makeBox(40, 30, 12), k.translate(k.makeBox(6, 6, 14), -1, -1, -1))
  b = k.fuse(b, k.translate(k.makeCylinder(5, 12), 5, 5, 0))
  b = k.cut(b, k.translate(k.makeBox(4, 24, 14), 34, -1, -1))
  b = k.cut(b, k.translate(k.makeCylinder(4, 14), 12, 20, -1))
  b = k.cut(b, k.translate(k.makeCone(3 - 1 / 12, 4 + 1 / 12, 14), 24, 10, -1))
  b = k.cut(b, k.translate(k.rotate(k.makeBox(20, 40, 14), { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } }, -Math.PI / 6), -20, 22, -1))
  const step = k.exportStep(b)
  k.releaseAll()
  return step
}

let dir
let part
const cut = { plane: 'XY', offset: 6 }
/** The face the cut makes a line or an arc of there, by a place on its sheet. */
let at
before(async () => {
  dir = tempDir('s2c-cuts-')
  await madeUpCheck(dir, { step: await block(), scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] })
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file: path.join(dir, 'faces.bin') })
  part = readFaces(path.join(dir, 'faces.bin'))
  const { outline } = cutSheet({ dir, cut })
  const far = ([[a, b], [c, d]], [x, y]) => {
    const l = (c - a) ** 2 + (d - b) ** 2
    const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l))
    return Math.hypot(x - a - t * (c - a), y - b - t * (d - b))
  }
  at = (...p) => outline.map((o) => [Math.min(...o.pts.map((s) => far(s, p))), o.face]).sort((a, b) => a[0] - b[0])[0][1]
})

test('the cut’s sheet: a line or an arc a face, the middle where no place is given, and the scan beside it', () => {
  const sheet = cutSheet({ dir, cut: { plane: 'XY' } })
  assert.deepEqual([sheet.cut, sheet.range], [cut, [0, 12]])
  assert.deepEqual(['line', 'arc', null].map((w) => sheet.outline.filter((o) => o.what === w).length > 0), [true, true, false])
  assert.deepEqual(cutSheet({ dir, cut: { plane: 'XZ', offset: 100 } }).outline, [])
  assert.equal(cutName({ plane: 'XZ', offset: 12.5 }), 'XZ at y = 12.5')
  assert.deepEqual([cutIn({ plane: 'XY', offset: '3' }), cutIn({ plane: 'XY', offset: '' }), cutIn({ plane: '__proto__', offset: 1 }), cutIn(null)], [{ plane: 'XY', offset: 3 }, null, null, null])
})

/** Each size as drawn: [name, places on the sheet, kind, nominal]. */
const DRAWN = [
  ['corner', [[1.46, 1.46]], 'radius', 5],
  ['hole', [[16, 20]], 'diameter', 8],
  ['cone', [[27.5, 10]], 'diameter', 7],
  ['wall', [[40, 10], [38, 10]], 'distance', 2],
  ['width', [[20, 0], [20, 30]], 'distance', 30],
  ['hole to side', [[16, 20], [0, 10]], 'distance', 12],
  ['hole to cone', [[16, 20], [27.5, 10]], 'distance', Math.hypot(12, 10)],
]
const sizes = () => DRAWN.map(([name, places, , nominal]) => ({ name, ...pickedFaces({ dir, which: places.map((p) => at(...p)), as: 'size', cut }), lower: nominal - 0.1, upper: nominal + 0.1 }))

test('a corner’s radius, a hole’s diameter, a thickness, distances and an angle, as drawn', () => {
  for (const [i, s] of sizes().entries()) {
    const [name, , kind, nominal] = DRAWN[i]
    assert.equal(s.kind, kind, name)
    near(s.nominal, nominal, 2e-3, name)
    assert.deepEqual(s.cut, cut)
  }
  const slant = part.faces.findIndex((f) => f.kind === 'plane' && Math.abs(f.way[2]) < 1e-6 && Math.min(Math.abs(f.way[0]), Math.abs(f.way[1])) > 0.1)
  const turned = pickedFaces({ dir, which: [slant, at(20, 30)], as: 'size', cut })
  assert.equal(turned.kind, 'angle')
  near(Math.min(Math.abs(turned.nominal - 120), Math.abs(turned.nominal - 150)), 0, 0.01)
  const why = (which, c) => pickedFaces({ dir, which, as: 'size', cut: c }).why
  const top = part.faces.findIndex((f) => f.kind === 'plane' && f.way[2] > 0.9)
  assert.deepEqual([why([top], cut), why([at(16, 20)], { plane: 'YZ', offset: 12 }), why([at(20, 0)], cut), why([at(0, 10), at(20, 0)], { plane: 'XZ', offset: 10 })], ['cut-apart', 'cut-lean', 'one-flat', 'cut-apart'])
})

test(`each is read off the scan within its own ± 95 times in 100, on ${TRIALS} made-up scans`, (t) => {
  const s = seeded(51)
  const surface = surfaceOf(part, s, 0.12)
  const items = itemsOf({ sizes: sizes() })
  const { all, count, covers } = tallies()
  for (let k = 0; k < TRIALS; k++) {
    const { spoil, check } = scanner(s, 45)
    // Every scan of another part: its hole and its corner larger or smaller, its thin wall too.
    const off = [at(16, 20), at(1.46, 1.46), at(38, 10)].map((face) => ({ face, by: 0.06 * s.gauss() }))
    const by = (face) => off.find((o) => o.face === face)?.by ?? 0
    const scan = surface.map(({ p, n, face }) => {
      const true1 = p.map((v, i) => v + by(face) * n[i])
      const q = spoil(true1, n)
      return { p: q, n, off: q.reduce((x, v, i) => x + (v - p[i]) * n[i], 0) }
    })
    writeScan(dir, scan, (x) => x.off)
    const { list } = measureItems({ dir, items, T: 0.2, calibration: check && { name: 'made up', ...check } }).sizes
    const truth = { corner: 5 + off[1].by, hole: 8 - 2 * off[0].by, cone: 7, wall: 2 + off[2].by, width: 30, 'hole to side': 12, 'hole to cone': Math.hypot(12, 10) }
    for (const x of list) {
      assert.ok(x.value !== undefined && x.seenPct > 90 && x.depthMm <= 1, `${x.name}: ${JSON.stringify(x)}`)
      count(x.name, truth[x.name], x)
    }
  }
  for (const [name, g] of Object.entries(all)) t.diagnostic(`${name}: ${((100 * g.in) / g.n).toFixed(1)} % of ${g.n}; 95 in 100 lie within ${g.parts.sort((x, y) => x - y)[Math.floor(0.95 * g.n)].toFixed(2)} of the ±`)
  t.diagnostic(`all: ${covers().toFixed(1)} %`)
  assert.ok(covers() >= 95)
})

test('in the window: the sheet asked for, a size put on the list on it, in the CSV with its cut; carried to a new CAD part only where the cut still goes through', async () => {
  const job = { id: 'j1', status: 'done' }
  const measuring = new Measuring({ jobs: { get: () => job, dirOf: () => dir, log: () => {}, setMeasured: (id, x) => Object.assign(job, x.measure ? { measure: x.measure } : {}) }, settings: () => ({}) })
  const ask = async (p, body) => {
    let got
    await measureRoutes({ req: {}, res: {}, p: `/api/jobs/j1/measure/${p}`, m: 'POST', send: (_, code, x) => (got = { code, ...x }), readJson: async () => body, measuring })
    return got
  }
  const sheet = await ask('cut', { plane: 'XY', offset: 6 })
  assert.deepEqual([sheet.code, sheet.scan.length > 200], [200, true])
  assert.equal((await ask('cut', { plane: 'XQ' })).code, 400)
  assert.match((await ask('picked', { which: [at(20, 0)], as: 'size', cut: { plane: 'YZ', offset: 12 } })).error, /One flat face/)
  const got = await ask('sizes', { name: '=wall', which: [at(40, 10), at(38, 10)], cut, under: 0.5, over: 0.5 })
  assert.deepEqual([got.code, got.inspect.sizes.list[0].cut, got.inspect.sizes.list[0].verdict], [200, cut, 'in'])
  assert.match(measuredCsv(got.inspect), /,XY at z = 6\r\n$/)
  const file = path.join(dir, 'faces.bin')
  const items = itemsOf(job.measure)
  assert.deepEqual(itemsOn({ file, items }).lost, [])
  assert.deepEqual(itemsOn({ file, items: { ...items, sizes: items.sizes.map((x) => ({ ...x, cut: { plane: 'XY', offset: 20 } })) } }).lost, ['=wall'])
  measuring.stop()
})
