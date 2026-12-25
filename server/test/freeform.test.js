// SPDX-License-Identifier: AGPL-3.0-only
// Profiles where they fit, surfaces where they stop (ROADMAP A6, freeform.js):
// the pieces of a scan that stand on a flat face and the part misses, a
// freeform body over each joined to the base, and the CAD scripts without it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scriptPlan } from '../src/cadscript.js'
import { barPiece, freeformOnto, inPiece, pastFace, pieceWords, standingPieces, turnedPiece, withoutPieces } from '../src/freeform.js'
import { SURFACE_LIMIT_S } from '../src/rounds.js'

/** Points over the top of a 80 × 50 × 12 block and its underside, and lumps on the top: { at, r, h }, as { positions, count, lump }. */
function cloud(lumps = [], step = 1) {
  const pts = []
  const of = []
  const put = (x, y, z, k) => (pts.push(x, y, z), of.push(k))
  for (let x = 0; x <= 80; x += step)
    for (let y = 0; y <= 50; y += step) {
      put(x, y, 0, -1)
      if (!lumps.some((l) => Math.hypot(x - l.at[0], y - l.at[1]) < l.r)) put(x, y, 12, -1)
    }
  lumps.forEach((l, k) => {
    for (let z = l.from ?? 12; z <= 12 + l.h; z += step) for (let t = 0; t < 2 * Math.PI; t += step / l.r) put(l.at[0] + l.r * Math.cos(t), l.at[1] + l.r * Math.sin(t), z, k)
    for (let q = 0; q < l.r; q += step) for (let t = 0; t < 2 * Math.PI; t += step / Math.max(q, 0.5)) put(l.at[0] + q * Math.cos(t), l.at[1] + q * Math.sin(t), 12 + l.h, k)
  })
  return { positions: Float32Array.from(pts), count: of.length, of }
}
const TOP = { normal: [0, 0, 1], point: [40, 25, 12], area: 3500 }
const UNDER = { normal: [0, 0, -1], point: [40, 25, 0], area: 4000 }
/** Each point off the part where it is on a lump listed as missed. */
const values = (c, missed) => Float32Array.from(c.of, (k) => (missed.includes(k) ? 2 : 0.01))

test('a lump no profile makes, standing on a flat face: the face and the piece', () => {
  const c = cloud([{ at: [30, 25], r: 8, h: 30 }])
  const s = standingPieces(c, values(c, [0]), [UNDER, TOP], { T: 0.1 })
  assert.deepEqual([s.axis, s.sign, s.at, s.normal, s.pieces.length], [2, 1, 12, [0, 0, 1], 1])
  assert.equal(s.pieces[0].top[2], 42)
  assert.ok(s.pieces[0].fits < 0.01 && s.pieces[0].share > 0.1)
  // Readings past reach count as missed.
  const nan = values(c, []).map((v, i) => (c.of[i] === 0 ? NaN : v))
  assert.equal(standingPieces(c, nan, [TOP], { T: 0.1 }).pieces.length, 1)
})

test('nothing where the profiles make it, the face is small, or it is askew', () => {
  const c = cloud([{ at: [30, 25], r: 8, h: 30 }])
  assert.equal(standingPieces(c, values(c, []), [TOP], { T: 0.1 }), null)
  assert.equal(standingPieces(c, values(c, [0]), [{ ...TOP, area: 100 }], { T: 0.1 }), null)
  assert.equal(standingPieces(c, values(c, [0]), [{ ...TOP, normal: [0, 0.2, 0.98] }], { T: 0.1 }), null)
  // Most of the part lies past it: the base is that, not this.
  assert.equal(standingPieces(c, values(c, [0]), [{ normal: [0, 0, 1], point: [40, 25, -3], area: 3500 }], { T: 0.1 }), null)
  assert.equal(standingPieces({ positions: new Float32Array(), count: 0 }, [], [TOP], { T: 0.1 }), null)
})

test('a boss the profiles make on the same face is the base’s; one they miss is a piece too', () => {
  const c = cloud([{ at: [25, 25], r: 8, h: 30 }, { at: [62, 25], r: 9, h: 28 }])
  const s = standingPieces(c, values(c, [0]), [TOP], { T: 0.1 })
  assert.deepEqual([s.pieces.length, s.keeps], [1, true])
  const both = standingPieces(c, values(c, [0, 1]), [TOP], { T: 0.1 })
  assert.deepEqual([both.pieces.length, both.keeps], [2, false])
  // The scan without the piece keeps the boss and the block.
  const rest = withoutPieces({ ...c, normals: c.positions }, s)
  const kept = new Set(c.of.filter((k, i) => c.positions[3 * i + 2] > 12.1 && !inPiece(s)(c.positions.subarray(3 * i, 3 * i + 3))))
  assert.deepEqual([...kept], [1])
  assert.equal(rest.count, rest.positions.length / 3)
  assert.ok(rest.count < c.count && rest.normals.length === rest.positions.length)
})

/** A shank's points about (x, y) = c on z = 12 up: its radius at a height, and how its normals lean. */
function shank(c, r, h, { pitch = 0, depth = 0, flat = 0 } = {}) {
  const pos = []
  const nor = []
  for (let z = 0; z <= h; z += 0.1)
    for (let t = 0; t < 2 * Math.PI; t += 0.1) {
      const turn = pitch ? ((z / pitch - t / (2 * Math.PI)) % 1 + 1) % 1 : 0
      const q = typeof r === 'function' ? r(z) : r - depth * Math.abs(2 * turn - 1)
      // flat: a polygon's faces instead of a round.
      const a = flat ? Math.round((t * flat) / (2 * Math.PI)) * ((2 * Math.PI) / flat) : t
      const lean = pitch ? Math.sign(turn - 0.5) * 0.5 : 0
      const k = Math.sqrt(1 - lean * lean)
      pos.push(c[0] + (flat ? q / Math.cos(t - a) : q) * Math.cos(t), c[1] + (flat ? q / Math.cos(t - a) : q) * Math.sin(t), 12 + z)
      nor.push(k * Math.cos(a), k * Math.sin(a), lean)
    }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), count: pos.length / 3 }
}
const all = (c) => Array.from({ length: c.count }, (_, i) => i)

test('a turned piece is told, its steps and its thread’s major diameter read', () => {
  const plain = shank([10, -4], 5, 20)
  const p = turnedPiece(plain, all(plain), 2, 1, 12, 20)
  assert.deepEqual([p.center, p.steps], [[10, -4], [{ from: 0, to: 20, r: 5 }]])
  const thread = shank([10, -4], 5, 20, { pitch: 1.5, depth: 0.92 })
  const t = turnedPiece(thread, all(thread), 2, 1, 12, 20)
  assert.equal(t.steps.length, 1)
  assert.ok(Math.abs(t.steps[0].r - 5) < 0.1, String(t.steps[0].r))
  const stepped = shank([0, 0], (z) => (z < 12 ? 8 : 5), 20)
  const s = turnedPiece(stepped, all(stepped), 2, 1, 12, 20)
  assert.deepEqual(s.steps.map((x) => Math.round(x.r)), [8, 5])
  assert.ok(Math.abs(s.steps[0].to - 12) < 2 && s.steps[0].to === s.steps[1].from && s.steps[1].to === 20)
  // A hexagon faces its axis only along its flats' middles; no normals, nothing said.
  const hex = shank([0, 0], 6, 10, { flat: 6 })
  assert.equal(turnedPiece(hex, all(hex), 2, 1, 12, 10), null)
  assert.equal(turnedPiece({ ...plain, normals: null }, all(plain), 2, 1, 12, 20), null)
})

test('a turned piece is cylinders joined to the base, not a surface; refused, taken off', async () => {
  const stand = { ...STAND, pieces: [{ ...STAND.pieces[0], turned: { center: [30, 25], steps: [{ from: 0, to: 12, r: 8 }, { from: 12, to: 30, r: 5 }] } }] }
  const e = engine()
  const made = await freeformOnto({ tryCall: e.tryCall, body: 'Body z base', stand, T: 0.1 })
  assert.deepEqual(made.map((m) => [m.name, m.turned]), [['Turned 1', [{ diameter: 16, length: 12 }, { diameter: 10, length: 18 }]]])
  assert.deepEqual(made[0].features, ['Sketch Turned 1 1', 'Turned 1 1', 'Sketch Turned 1 2', 'Turned 1 2'])
  assert.ok(!e.calls.some(([t]) => t === 'reverse_freeform_body'))
  const [sk, ex] = e.calls.slice(2, 4).map(([, a]) => a.feature)
  assert.deepEqual(sk.sketch.shapes, [{ kind: 'circle', center: [30, 25, 24], world: true, radius: 5 }])
  assert.deepEqual([ex.extent, ex.op, ex.target], [{ kind: 'distance', from: -0.5, to: 18 }, 'join', 'Body z base'])
  // A head on a neck: the wider cannot begin inside the narrower, so the narrower runs on into it. End on end, a rounding parts them.
  const h = engine()
  const head = { ...stand, pieces: [{ ...stand.pieces[0], turned: { center: [30, 25], steps: [{ from: 0, to: 12, r: 5 }, { from: 12, to: 30, r: 8 }] } }] }
  await freeformOnto({ tryCall: h.tryCall, body: 'Body z base', stand: head, T: 0.1 })
  assert.deepEqual(h.calls.map(([, a]) => a?.feature).filter((x) => x?.kind === 'extrude').map((x) => x.extent), [{ kind: 'distance', from: -0.5, to: 12.5 }, { kind: 'distance', from: 0, to: 18 }])
  // Its edges are the part's own: rounds and chamfers are read there.
  assert.equal(pastFace({ stand, made })([30, 25, 20]), false)
  assert.equal(pieceWords(made[0]), 'turned, Ø16 × 12 and Ø10 × 18')
  const no = engine({ joins: false })
  assert.deepEqual(await freeformOnto({ tryCall: no.tryCall, body: 'B', stand, T: 0.1 }), [])
})

test('what hangs over the face without standing on it is none', () => {
  const c = cloud([{ at: [30, 25], r: 8, h: 40, from: 34 }])
  assert.equal(standingPieces(c, values(c, [0]), [TOP], { T: 0.1 }), null)
})

const STAND = { axis: 2, sign: 1, at: 12, point: [40, 25, 12], normal: [0, 0, 1], pieces: [{ top: [30, 25, 42], box: { min: [22, 17, 12.5], max: [38, 33, 42] } }] }
/** The engine standing in: fits(n) the nth freeform try's answer, joins whether the boolean builds. */
function engine({ fits = () => ({ id: 9, closed: true, valid: true, faces: 22, deviation: { within: [{ mm: 0.1, pct: 99.9 }] } }), joins = true, solids = 1 } = {}) {
  const calls = []
  let n = 0
  return {
    calls,
    tryCall: async (tool, a) => {
      calls.push([tool, a])
      if (tool === 'reverse_freeform_body') {
        const r = fits(n++)
        return r && { json: r }
      }
      if (tool === 'reverse_feature_add') return { json: { status: joins ? 'ok' : 'failed' } }
      if (tool === 'reverse_body_check') return { json: { bodies: [{ closed: true, solids }] } }
      return { json: {} }
    },
    removed: () => calls.filter(([t]) => t === 'reverse_feature_remove').map(([, a]) => a.feature),
  }
}

test('a freeform body over the piece, cut off a little past the face, joined to the base', async () => {
  const e = engine()
  const made = await freeformOnto({ tryCall: e.tryCall, body: 'Body z base', stand: STAND, T: 0.1 })
  assert.deepEqual(made, [{ name: 'Freeform 1', features: ['Freeform 1', 'Freeform 1 joined'], faces: 22, withinT: 99.9, box: STAND.pieces[0].box }])
  assert.deepEqual(e.calls[0][1], { at: [30, 25, 42], planes: [{ point: [40, 25, 12.3], normal: [0, 0, 1] }], sink: 1.3, tolerance: 0.1, name: 'Freeform 1', limit: SURFACE_LIMIT_S })
  assert.deepEqual(e.calls[1][1].feature, { kind: 'boolean', name: 'Freeform 1 joined', op: 'join', body: 'Body z base', tool: 9 })
  const on = pastFace({ stand: STAND, made })
  assert.deepEqual([[30, 25, 20], [30, 25, 12], [70, 25, 12], [30, 25, 6]].map(on), [true, true, false, false])
})

test('one that does not close or follow its piece is cut further off, and left off after that', async () => {
  const e = engine({ fits: (n) => (n === 0 ? { id: 1, closed: false } : n === 1 ? { id: 2, closed: true, deviation: { within: [{ mm: 0.1, pct: 40 }] } } : { id: 3, closed: true, faces: 10, deviation: { within: [{ mm: 0.1, pct: 98 }] } }) })
  const made = await freeformOnto({ tryCall: e.tryCall, body: 'B', stand: STAND, T: 0.1 })
  assert.equal(made.length, 1)
  assert.deepEqual(e.removed(), ['Freeform 1', 'Freeform 1'])
  assert.equal(e.calls.filter(([t]) => t === 'reverse_freeform_body')[2][1].planes[0].point[2], 13)
  const said = []
  const none = engine({ fits: () => null })
  assert.deepEqual(await freeformOnto({ tryCall: none.tryCall, body: 'B', stand: STAND, T: 0.1, log: (m) => said.push(m) }), [])
  assert.match(said[0], /1 piece standing on the base could not be made: the engine refused it/)
  // A hole through it is through it at every cut: asked once, and said.
  const holed = async (tool, a, { refused } = {}) => (none.calls.push([tool, a]), refused?.(new Error('invalid_input: The region has 1 hole through it: a freeform body is made over a piece without.')), null)
  none.calls.length = 0
  assert.deepEqual(await freeformOnto({ tryCall: holed, body: 'B', stand: STAND, T: 0.1, log: (m) => said.push(m) }), [])
  assert.equal(none.calls.filter(([t]) => t === 'reverse_freeform_body').length, 1)
  assert.match(said[1], /could not be made: it has a hole through it/)
})

test('one the engine stopped at its time limit is taken off, and not tried again cut further off (SR10)', async () => {
  // The engine past the limit: the call fails, the body left in the tree suppressed.
  const calls = []
  const tryCall = async (tool, a) => {
    calls.push([tool, a])
    if (tool === 'reverse_feature_list') return { json: { features: [{ name: 'Freeform 1', status: 'suppressed' }] } }
    return tool === 'reverse_freeform_body' ? null : { json: {} }
  }
  const said = []
  assert.deepEqual(await freeformOnto({ tryCall, body: 'B', stand: STAND, T: 0.1, log: (m) => said.push(m) }), [])
  assert.equal(calls.filter(([t]) => t === 'reverse_freeform_body').length, 1)
  assert.deepEqual(calls.filter(([t]) => t === 'reverse_feature_remove').map(([, a]) => a.feature), ['Freeform 1'])
  assert.match(said[0], new RegExp(`did not build within ${SURFACE_LIMIT_S} s`))
})

test('one that will not join into a single solid is taken off', async () => {
  for (const o of [{ joins: false }, { solids: 2 }]) {
    const e = engine(o)
    assert.deepEqual(await freeformOnto({ tryCall: e.tryCall, body: 'B', stand: STAND, T: 0.1 }), [])
    assert.deepEqual(e.removed(), ['Freeform 1 joined', 'Freeform 1'])
  }
})

test('the scripts build the base without the piece, and what follows on it', () => {
  const features = [
    { id: 1, kind: 'network', name: 'Freeform 1' },
    { id: 2, kind: 'boolean', name: 'Freeform 1 joined', op: 'join', body: 5, tool: 1 },
    { id: 3, kind: 'boolean', name: 'Both', op: 'join', body: 5, tool: [1, 6] },
    { id: 4, kind: 'boolean', name: 'Cut by it', op: 'cut', body: 5, tool: 'Freeform 1' },
    { id: 5, kind: 'extrude', name: 'Body', sketchId: 99 },
    { id: 6, kind: 'extrude', name: 'Boss', sketchId: 99 },
  ]
  const plan = scriptPlan({ features, parameters: [], elements: [] })
  assert.deepEqual(plan.steps.filter((s) => s.kind === 'boolean').map((s) => [s.name, s.tools.length]), [['Both', 1]])
  assert.ok(plan.missed.includes('Freeform 1 joined: what it joins is not here'))
  assert.ok(plan.missed.includes('Cut by it: the body it works with is not here'))
})

/** A Ø6 bar up from the block's top (z = 12), along X, then along Y, as points on its skin and its free end's cap. */
function bentBar(route = [[20, 10, 12], [20, 10, 36], [60, 10, 36], [60, 40, 36]], r = 3) {
  const pts = []
  for (let i = 1; i < route.length; i++) {
    const d = route[i].map((v, k) => v - route[i - 1][k])
    const L = Math.hypot(...d)
    const a = d.findIndex((v) => v !== 0)
    const [u, v] = [0, 1, 2].filter((k) => k !== a)
    for (let s = i === 1 ? 0 : r; s <= L - (i === route.length - 1 ? 0 : r); s += 1)
      for (let t = 0; t < 2 * Math.PI; t += 0.4) {
        const p = route[i - 1].map((x, k) => x + (d[k] * s) / L)
        p[u] += r * Math.cos(t)
        p[v] += r * Math.sin(t)
        pts.push(...p)
      }
  }
  const e = route.at(-1)
  for (let q = 0; q < r; q += 0.5) for (let t = 0; t < 2 * Math.PI; t += 0.5) pts.push(e[0] + q * Math.cos(t), e[1], e[2] + q * Math.sin(t))
  return { positions: Float32Array.from(pts), count: pts.length / 3 }
}
const BAR = { r: 3, points: [[20, 10, 12.4], [20, 10, 36], [60, 10, 36], [60, 39.6, 36]], turns: [90, 90], bendRadius: 4.5 }
const every = (c) => Array.from({ length: c.count }, (_, i) => i)

test('a piece that is a bent bar: into the face it stands on, to the middle of its free end’s cap', () => {
  const c = bentBar()
  const b = barPiece(c, every(c), 2, 1, 12, BAR, 0.1)
  assert.deepEqual([b.points[0], b.feet, b.r], [[20, 10, 11], 1, 3])
  assert.ok(Math.abs(b.points.at(-1)[1] - 40) < 0.1, `to its cap: ${b.points.at(-1)}`)
  // A handle: both ends in the face.
  const route = [[20, 10, 12], [20, 10, 36], [60, 10, 36], [60, 10, 12]]
  const h = bentBar(route)
  const both = barPiece(h, every(h), 2, 1, 12, { ...BAR, points: [[20, 10, 12.5], route[1], route[2], [60, 10, 12.7]] }, 0.1)
  assert.deepEqual([both.feet, both.points[0], both.points.at(-1)], [2, [20, 10, 11], [60, 10, 11]])
  // Most of the piece something else, or nothing of it at the face.
  const more = { positions: Float32Array.from([...c.positions, ...new Array(c.count * 3).fill(99)]), count: 2 * c.count }
  assert.equal(barPiece(more, every(more), 2, 1, 12, BAR, 0.1), null)
  assert.equal(barPiece(c, every(c), 2, 1, -40, BAR, 0.1), null)
})

test('a bent bar is swept from the face and joined; where it would not, its features come off and it is made as any piece', async () => {
  const calls = []
  const ok = async (tool, args) => {
    calls.push([tool, args])
    return { json: tool === 'reverse_body_check' ? { bodies: [{ closed: true, solids: 1 }] } : { status: 'ok' } }
  }
  const c = bentBar()
  const bar = barPiece(c, every(c), 2, 1, 12, BAR, 0.1)
  const stand = { axis: 2, sign: 1, at: 12, point: [40, 25, 12], normal: [0, 0, 1], pieces: [{ top: [60, 40, 39], box: { min: [17, 7, 12], max: [63, 40, 39] }, bar: { ...bar, points: [...bar.points].reverse() } }] }
  const made = await freeformOnto({ tryCall: ok, body: 'Body z base', stand, T: 0.1 })
  assert.deepEqual([made.length, made[0].bar.diameter, made[0].bar.turns, made[0].features], [1, 6, [90, 90], ['Sketch Bar 1', 'Bar 1']])
  assert.match(pieceWords(made[0]), /a bent bar, Ø6, 2 bends at R4\.5/)
  const sweep = calls.find(([t, a]) => t === 'reverse_feature_add' && a.feature.kind === 'sweep')[1].feature
  // From the end in the face, though it was given the other way round.
  assert.deepEqual([sweep.route.points[0], sweep.route.bendRadius, sweep.op, sweep.target], [[20, 10, 11], 4.5, 'join', 'Body z base'])
  // Its edges are a solid's: rounds may be read there.
  assert.equal(pastFace({ stand, made })([60, 40, 38]), false)
  const log = []
  const removed = []
  const bad = async (tool, args) => {
    if (tool === 'reverse_feature_remove') removed.push(args.feature)
    if (tool === 'reverse_freeform_body') return null
    return { json: tool === 'reverse_body_check' ? { bodies: [{ closed: true, solids: 2 }] } : { status: 'ok' } }
  }
  assert.deepEqual(await freeformOnto({ tryCall: bad, body: 'B', stand, T: 0.1, log: (m) => log.push(m) }), [])
  assert.deepEqual(removed.slice(0, 2), ['Bar 1', 'Sketch Bar 1'])
  assert.match(log.join(' '), /could not be swept/)
})

test('a post on a sloping face: the face as it slopes, the post turned square to it', () => {
  // A wedge, its top rising 1 in 4 along X, and a post square to the slope standing on it at x = 30.
  const n = [-0.25, 0, 1].map((v) => v / Math.hypot(0.25, 1))
  const pts = []
  const nor = []
  const of = []
  const put = (p, k, q = [0, 0, 1]) => (pts.push(...p), nor.push(...q), of.push(k))
  for (let x = 0; x <= 80; x += 1)
    for (let y = 0; y <= 50; y += 1) {
      put([x, y, 0], -1, [0, 0, -1])
      if (Math.hypot(x - 30, y - 25) > 8.5) put([x, y, 6 + 0.25 * x], -1, n)
    }
  const foot = [30, 25, 6 + 0.25 * 30]
  const u = [n[2], 0, -n[0]]
  const side = (t) => [0, 1, 2].map((k) => Math.cos(t) * u[k] + Math.sin(t) * (k === 1 ? 1 : 0))
  for (let h = 0; h <= 15; h += 0.25) for (let t = 0; t < 2 * Math.PI; t += 1 / 16) put([0, 1, 2].map((k) => foot[k] + 8 * side(t)[k] + h * n[k]), 0, side(t))
  const c = { positions: Float32Array.from(pts), normals: Float32Array.from(nor), count: of.length, of }
  const slope = { normal: n, point: [40, 25, 16], area: 4100, box: { min: [0, 0, 6], max: [80, 50, 26] } }
  const s = standingPieces(c, values(c, [0]), [UNDER, slope], { T: 0.1 })
  assert.equal(s.slanted, true)
  assert.deepEqual(s.normal, n.map((v) => Number(v.toFixed(6))))
  assert.equal(s.pieces.length, 1)
  // Turned about a line square to the slope through its foot, Ø16 all the way up.
  const t = s.pieces[0].turned
  assert.ok(t, 'turned')
  assert.ok(t.axis.every((v, k) => Math.abs(v - n[k]) < 1e-6))
  assert.ok(t.foot.every((v, k) => Math.abs(v - foot[k]) < 0.05), t.foot.join())
  assert.equal(t.steps.length, 1)
  assert.ok(Math.abs(t.steps[0].r - 8) < 0.05 && Math.abs(t.steps[0].to - 15) < 0.6, JSON.stringify(t.steps))
  // Without normals it is no turned piece: freeform.
  assert.equal(standingPieces({ ...c, normals: null }, values(c, [0]), [UNDER, slope], { T: 0.1 }).pieces[0].turned, undefined)
  // inPiece by the face's own plane: the post's top in it, the wedge's top beside it not.
  assert.ok(inPiece(s)([foot[0] + 15 * n[0], 25, foot[2] + 15 * n[2]]))
  assert.ok(!inPiece(s)([70, 25, 6 + 0.25 * 70]))
  assert.equal(standingPieces(c, values(c, [0]), [UNDER, slope], { T: 0.1, allowSlanted: false }), null)
})

test('a turned piece on a sloping face is cylinders on planes square to it, from its foot up', async () => {
  const n = [-0.242536, 0, 0.970143]
  const stand = { axis: 2, sign: 1, at: 16, point: [40, 25, 16], normal: n, slanted: true, pieces: [{ top: [26, 25, 28], box: { min: [20, 17, 10], max: [40, 33, 30] }, turned: { center: [0, 25], foot: [30, 25, 13.5], axis: n, steps: [{ from: 0, to: 6, r: 8 }, { from: 6, to: 15, r: 5 }] } }] }
  const e = engine()
  const made = await freeformOnto({ tryCall: e.tryCall, body: 'Body y', stand, T: 0.1 })
  assert.deepEqual(made.map((m) => m.turned), [[{ diameter: 16, length: 6 }, { diameter: 10, length: 9 }]])
  const added = e.calls.filter(([t]) => t === 'reverse_feature_add').map(([, a]) => a.feature)
  const [sk1, ex1, sk2, ex2] = added
  assert.deepEqual([sk1.plane, sk1.sketch.shapes[0].center, sk1.sketch.shapes[0].radius], [{ kind: 'oriented', point: [30, 25, 13.5], normal: n }, [30, 25, 13.5], 8])
  assert.deepEqual(ex1.extent, { kind: 'distance', from: -0.5, to: 6 })
  // The second step from 6 mm up the axis, sunk into the first only where it is no wider.
  assert.deepEqual(sk2.plane.point, [30 + 6 * n[0], 25, 13.5 + 6 * n[2]].map((v) => Math.round(1e4 * v) / 1e4))
  assert.deepEqual([ex2.extent, ex2.op, ex2.target], [{ kind: 'distance', from: -0.5, to: 9 }, 'join', 'Body y'])
})

test('a bent bar on a sloping face: its foot carried into the face square to it', () => {
  // The bar's first run square to a slope rising 1 in 4 along X; its foot 0.4 mm short of the face.
  const n = [-0.25, 0, 1].map((v) => v / Math.hypot(0.25, 1))
  const foot = [30, 10, 6 + 0.25 * 30]
  const up = (h) => foot.map((v, k) => v + h * n[k])
  const route = [up(0), up(20), [up(20)[0] + 30, 10, up(20)[2]]]
  const pts = []
  for (let i = 1; i < route.length; i++) {
    const d = route[i].map((v, k) => v - route[i - 1][k])
    const L = Math.hypot(...d)
    const w = d.map((v) => v / L)
    const a = [w[1] * 0 - w[2] * 1, w[2] * 0 - w[0] * 0, w[0] * 1 - w[1] * 0]
    const la = Math.hypot(...a)
    const p1 = a.map((v) => v / la)
    const p2 = [w[1] * p1[2] - w[2] * p1[1], w[2] * p1[0] - w[0] * p1[2], w[0] * p1[1] - w[1] * p1[0]]
    for (let s = i === 1 ? 0 : 3; s <= L; s += 1) for (let t = 0; t < 2 * Math.PI; t += 0.4) pts.push(...route[i - 1].map((x, k) => x + w[k] * s + 3 * Math.cos(t) * p1[k] + 3 * Math.sin(t) * p2[k]))
  }
  const c = { positions: Float32Array.from(pts), count: pts.length / 3 }
  const bar = { r: 3, points: [up(0.4), ...route.slice(1)], turns: [76], bendRadius: 4.5 }
  const slope = { normal: n, point: [40, 25, 16] }
  const b = barPiece(c, every(c), 2, 1, 16, bar, 0.1, slope)
  assert.equal(b.feet, 1)
  // 1 mm into the face along the bar's own run, which is square to it.
  assert.ok(b.points[0].every((v, k) => Math.abs(v - up(-1)[k]) < 1e-3), b.points[0].join())
  // Read as if the face were level at z = 16, the foot would be past it and free.
  assert.equal(barPiece(c, every(c), 2, 1, 16, bar, 0.1)?.points[0].every((v, k) => Math.abs(v - up(-1)[k]) < 1e-3) ?? false, false)
})
