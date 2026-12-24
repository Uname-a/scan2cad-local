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
/** Sides no flat and no arc lies near. */
const WAVY = (r) => 3 + 0.2 * Math.sin(5 * (r - 16))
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

test('sides that lean are read as they lean, a curved side as it bends; a wavy one lies off both, and a round is no tooth', () => {
  const lean = toothOf(outline({ ...TEN, halfAt: (r) => 3 - 0.4 * (r - 17.5) }), { teeth: 10, tip: 19, root: 16 })
  assert.ok(lean.slopeDeg < -15 && lean.rms < 0.02)
  assert.equal(lean.bend, 0)
  assert.match(splineWords({ ...lean, teeth: 10 }), /^10 splines 6(\.0\d)? mm wide, their sides \d\d(\.\d+)?° to their middle/)
  // An involute spline's, 24° at its middle: 0.015 mm off a flat, but ten degrees from root to tip.
  const bent = toothOf(outline({ ...TEN, halfAt: (r) => 2.5 - 0.45 * (r - 17.5) - 0.03 * (r - 17.5) ** 2 }), { teeth: 10, tip: 19, root: 16 })
  assert.ok(bent.bend < -0.02 && bent.rms < 0.005, JSON.stringify(bent))
  assert.match(splineWords({ ...bent, teeth: 10 }), /their sides curved, 2\d(\.\d+)?° to their middle/)
  assert.ok(toothOf(outline({ ...TEN, halfAt: WAVY }), { teeth: 10, tip: 19, root: 16 }).rms > 0.04)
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

test('a curved side is an arc from the foot to the tip, bulging as the tooth does', () => {
  const tooth = { angle: 0, half: 10.3, slope: -0.45, bend: -0.03, mid: 17.5, tip: 19, root: 16 }
  const [s1, , s2] = toothOutline(tooth, (x, y) => [x, y])
  for (const s of [s1, s2]) {
    assert.equal(s.kind, 'arc')
    const middle = s.start + s.sweep / 2
    const [x, y] = [s.c[0] + s.r * Math.cos(middle), s.c[1] + s.r * Math.sin(middle)]
    near(Math.abs(y), 10.3 - 0.45 * x - 0.03 * (x - 17.5) ** 2, 0.003, 'the arc’s middle')
  }
  assert.ok(s2.sweep > 0.05 && s2.sweep < 0.4)
})

/** The band as gears.js hands it on, and an engine that builds what it is told: normal, the way the sketch's plane faces. */
const BAND = { teeth: 10, module: 3.5, helixDeg: 0, from: 2, to: 30, clearFrom: 0.6, clearTo: 0, tipDiameter: 38.1, rootDiameter: 31.8, axis: { origin: [0.5, 0, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0] } }
function engine({ refuse = null, why = 'no', stuck = null, normal = [0, 0, 1], chains = outline(TEN) } = {}) {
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
    if (tool === 'reverse_feature_add' && args.feature.name === refuse) return { json: { status: 'failed', failed: [{ message: why }] } }
    if (tool === 'reverse_feature_remove' && args.feature === stuck) return null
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

test('on a body turned at the teeth’s root there is nothing to clear: the cut goes again and the teeth are put on', async () => {
  const tooth = { angle: 0, half: 3, slope: 0, tip: 19, root: 16 }
  const why = 'Spline clear meets nothing of Body turned — the cut took nothing out. Check where it stands against the body and how far it reaches.'
  const put = async (more) => {
    const e = engine({ refuse: 'Spline cleared', why, ...more })
    const got = await splineOnto({ tryCall: e.tryCall, body: 'Body turned', axis: 'z', band: BAND, tooth, name: 'Spline' })
    return { ...got, removed: e.calls.filter((c) => c.tool === 'reverse_feature_remove').map((c) => c.args.feature), last: e.made().at(-1) }
  }
  const good = await put()
  assert.equal(good.refused, undefined)
  assert.deepEqual(good.removed, ['Spline cleared', 'Spline clear', 'Spline ring'])
  assert.deepEqual(good.features, ['Spline tooth outline', 'Spline tooth', 'Spline teeth', 'Spline'])
  assert.deepEqual([good.last.op, good.last.body, good.last.tool], ['join', 'Body turned', 'Spline teeth'])
  // Any other refusal of that cut is one, and so is a clearing body that would not go.
  const other = await put({ why: 'The cut left no closed solid.' })
  assert.match(other.refused, /^Spline cleared: The cut left no closed solid\.$/)
  assert.deepEqual(other.removed, [])
  assert.match((await put({ stuck: 'Spline clear' })).refused, /^Spline cleared: /)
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
  // Wavy sides: nothing drawn at all.
  const wavy = await on(99, { chains: outline({ ...TEN, halfAt: WAVY }) })
  assert.match(wavy.said, /have no sides to draw as a flat or an arc, left to the profiles/)
})
