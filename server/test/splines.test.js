// SPDX-License-Identifier: AGPL-3.0-only
// A splined shaft built as one tooth patterned round its turned body (splines.js, STUDIO.md W91), on made outlines.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splineOnto, splinesOnto, splineWords, toothOf, toothOutline } from '../src/splines.js'

/** The outline of `teeth` teeth between two circles, their middles at angle + k pitches; halfAt(r): half a tooth's width at radius r. */
function outline({ teeth, tip, root, angle = 0, halfAt }) {
  const out = []
  const put = (r, a) => out.push([r * Math.cos(a), r * Math.sin(a)])
  const across = (r0, r1, n, side, mid) => {
    for (let i = 0; i <= n; i++) {
      const r = r0 + ((r1 - r0) * i) / n
      put(r, mid + side * Math.asin(halfAt(r) / r))
    }
  }
  for (let k = 0; k < teeth; k++) {
    const mid = angle + (2 * Math.PI * k) / teeth
    const [t, g] = [Math.asin(halfAt(tip) / tip), Math.asin(halfAt(root) / root)]
    across(root, tip, 20, -1, mid)
    for (let i = 1; i < 10; i++) put(tip, mid - t + (2 * t * i) / 10)
    across(tip, root, 20, 1, mid)
    const gap = (2 * Math.PI) / teeth - 2 * g
    for (let i = 1; i < 10; i++) put(root, mid + g + (gap * i) / 10)
  }
  return [{ points: out, closed: true }]
}
/** Ten straight sides 6 mm wide, Ø32 × Ø38, turned 7° from the zero direction. */
const TEN = { teeth: 10, tip: 19, root: 16, angle: (7 * Math.PI) / 180, halfAt: () => 3 }
const near = (a, b, off, what) => assert.ok(Math.abs(a - b) <= off, `${what}: ${a}, not ${b}`)

test('a spline’s tooth is read off its outline: its middle, its width, its sides parallel, its circles', () => {
  const t = toothOf([...outline(TEN), { points: [[5, 0], [0, 5], [-5, 0], [0, -5]], closed: true }], { teeth: 10, tip: 19.1, root: 15.8 })
  const pitch = Math.PI / 5
  near(((((t.angle - TEN.angle) % pitch) + 1.5 * pitch) % pitch) - pitch / 2, 0, 1e-3, 'middle')
  near(t.half, 3, 0.01, 'half its width')
  assert.equal(t.slope, 0)
  near(t.tip, 19, 0.01, 'tip')
  near(t.root, 16, 0.01, 'root')
  assert.equal(splineWords({ ...t, teeth: 10 }), '10 splines 6 mm wide, their sides parallel, Ø32 × Ø38')
})

test('sides that lean are read as they lean; a curved side, and no tooth at all, are told by how far off a flat they lie', () => {
  const lean = toothOf(outline({ ...TEN, halfAt: (r) => 3 - 0.4 * (r - 17.5) }), { teeth: 10, tip: 19, root: 16 })
  assert.ok(lean.slopeDeg < -15 && lean.rms < 0.02)
  assert.match(splineWords({ ...lean, teeth: 10 }), /^10 splines 6(\.0\d)? mm wide, their sides \d\d(\.\d+)?° to their middle/)
  assert.ok(toothOf(outline({ ...TEN, halfAt: (r) => 3 - 0.25 * (r - 17.5) ** 2 }), { teeth: 10, tip: 19, root: 16 }).rms > 0.04)
  const round = Array.from({ length: 400 }, (_, i) => [17 * Math.cos((i * Math.PI) / 200), 17 * Math.sin((i * Math.PI) / 200)])
  assert.equal(toothOf([{ points: round, closed: true }], { teeth: 10, tip: 19, root: 16 }), null)
})

test('the tooth’s outline closes, its tip on the tip circle, whichever way the sketch looks at it', () => {
  const tooth = { angle: 3, half: 3, slope: -0.1, tip: 19, root: 16 }
  for (const uv of [(x, y) => [x + 1, y - 2], (x, y) => [x + 1, -y - 2]]) {
    const [l1, arc, l2, l3] = toothOutline(tooth, uv)
    assert.deepEqual([l1.kind, arc.kind, l2.kind, l3.kind], ['line', 'arc', 'line', 'line'])
    assert.deepEqual([l2.b, l3.b], [l3.a, l1.a])
    const at = (a) => [arc.c[0] + arc.r * Math.cos(a), arc.c[1] + arc.r * Math.sin(a)]
    const ends = [at(arc.start), at(arc.start + arc.sweep)]
    for (const p of [l1.b, l2.a]) assert.ok(ends.some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 1e-3))
    assert.ok(arc.sweep > 0 && arc.sweep < Math.PI / 5, 'the short way round')
    // Its foot inside the root circle, to join the body there.
    assert.ok(Math.hypot(l1.a[0] - arc.c[0], l1.a[1] - arc.c[1]) < 16)
  }
})

/** The band as gears.js hands it on, and an engine that builds what it is told: normal, the way the sketch's plane faces. */
const BAND = { teeth: 10, module: 3.5, helixDeg: 0, from: 2, to: 30, clearFrom: 0.6, clearTo: 0, tipDiameter: 38.1, rootDiameter: 31.8, axis: { origin: [0.5, 0, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0] } }
function engine({ refuse = null, normal = [0, 0, 1], chains = outline(TEN) } = {}) {
  const calls = []
  let id = 0
  const tryCall = async (tool, args) => {
    calls.push({ tool, args })
    const plane = { origin: [0, 0, args?.offset ?? args?.plane?.offset ?? 0], basisU: [1, 0, 0], basisV: [0, normal[2], 0], normal }
    if (tool === 'reverse_plane_describe') return { json: plane }
    if (tool === 'section_cut') return { json: { section: { id: ++id } } }
    if (tool === 'section_get') return { json: { plane: { ...plane, basisV: [0, 1, 0] }, chains: chains.map((c, index) => ({ index, closed: true, sheet: c.points.map(([x, y]) => [x + 0.5, y]) })) } }
    if (tool === 'element_construct') return { json: { element: { id: ++id } } }
    if (tool === 'history_checkpoint') return { json: { checkpoint: 'c' } }
    if (tool === 'reverse_feature_add' && args.feature.name === refuse) return { json: { status: 'failed', failed: [{ message: 'no' }] } }
    return { json: { status: 'ok' } }
  }
  return { tryCall, calls, made: () => calls.filter((c) => c.tool === 'reverse_feature_add').map((c) => c.args.feature) }
}

test('the spline is put on: cleared to the root circle, one tooth stood up, patterned full circle and joined', async () => {
  const tooth = { angle: 0, half: 3, slope: 0, tip: 19, root: 16 }
  const e = engine()
  const put = await splineOnto({ tryCall: e.tryCall, body: 'Body turned', axis: 'z', band: BAND, tooth, name: 'Spline' })
  assert.deepEqual(put.features, e.made().map((f) => f.name))
  const [ring, clear, cleared, , bar, pattern, joined] = e.made()
  assert.deepEqual(ring.sketch.entities.map((c) => c.r), [16, 20])
  assert.deepEqual([clear.extent.from, clear.extent.to, bar.extent.from, bar.extent.to], [-0.6, 28, 0, 28])
  assert.deepEqual([cleared.op, cleared.body, joined.op, joined.body, joined.tool], ['cut', 'Body turned', 'join', 'Body turned', 'Spline teeth'])
  assert.deepEqual([pattern.mode, pattern.count, pattern.step, pattern.body], ['circular', 10, 360, 'Spline tooth'])
  // The sketch's plane facing against the axis: the run turned with it.
  const back = engine({ normal: [0, 0, -1] })
  await splineOnto({ tryCall: back.tryCall, body: 'Body turned', axis: 'z', band: BAND, tooth, name: 'Spline' })
  assert.deepEqual([back.made()[1].extent.from, back.made()[1].extent.to], [-28, 0.6])
  assert.match((await splineOnto({ tryCall: engine({ refuse: 'Spline teeth' }).tryCall, body: 'b', axis: 'z', band: BAND, tooth, name: 'Spline' })).refused, /^Spline teeth: no$/)
})

test('a spline is kept only where the part fits better with it, and taken back otherwise', async () => {
  const on = async (score, more) => {
    const e = engine(more)
    const said = []
    const got = await splinesOnto({ tryCall: e.tryCall, body: 'Body turned', read: { axis: 'z', splines: [BAND] }, T: 0.1, withinT: 66.8, score: async () => score, log: (m) => said.push(m) })
    return { ...got, said: said.join('\n'), back: e.calls.some((c) => c.tool === 'history_restore') }
  }
  const good = await on(99.7)
  assert.equal(good.withinT, 99.7)
  assert.equal(good.back, false)
  assert.equal(good.made[0].words, '10 splines 6 mm wide, their sides parallel, Ø32 × Ø38')
  assert.match(good.said, /the part 66\.8% → 99\.7% within ±0\.1 mm/)
  for (const bad of [await on(60), await on(99, { refuse: 'Spline' })]) assert.deepEqual([bad.made.length, bad.withinT, bad.back], [0, 66.8, true])
  // Curved sides, and a helix: nothing drawn at all.
  const curved = await on(99, { chains: outline({ ...TEN, halfAt: (r) => 3 - 0.25 * (r - 17.5) ** 2 }) })
  assert.match(curved.said, /have no flat sides to draw, left to the profiles/)
})
