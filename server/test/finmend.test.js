// SPDX-License-Identifier: AGPL-3.0-only
// Skins a cut left over a hole, mended at the end of a run (finmend.js): the cut carried on past the face, or left and told.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carriedOn, cuttersOf, endAt, mendSkins } from '../src/finmend.js'
import { PAST_END, ROOM } from '../src/through.js'

const up = { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
const flat = (z, f, more = {}) => ({ at: [23, 0, z], dir: [0, 0, 1], sizeMm: [6.6, 6.6], areaMm2: 34.2, thickMm: [0.001, 0.001], hair: true, faces: f.map((feature, k) => ({ index: k, kind: 'plane', feature })), ...more })
/** The bench flange of 24 Dec as the tree has it: a plate by its parameter, the pattern's tool at the depth it was read. */
const flange = () => [
  { id: 1, kind: 'sketch', name: 'Sketch z', frame: up },
  { id: 2, kind: 'extrude', name: 'Body z', sketchId: 1, op: 'new', extent: { kind: 'distance', from: 0, to: 8.05 }, exprs: { 'extent.to': 'z_2' } },
  { id: 3, kind: 'sketch', name: 'Hole pattern hole', frame: up },
  { id: 4, kind: 'extrude', name: 'Hole pattern tool', sketchId: 3, op: 'new', extent: { kind: 'distance', from: -0.001, to: 8.0489 } },
  { id: 5, kind: 'pattern', name: 'Hole pattern', body: 4 },
  { id: 6, kind: 'boolean', name: 'Hole pattern cut', op: 'cut', body: 2, tool: 5 },
]

/** An engine over a tree: volume(tree) and skins(tree) say what is built of it. */
const engine = (tree, { volume, skins, voids = () => 0 }) => {
  const calls = []
  const marks = []
  let now = tree
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_body_check') return { json: { bodies: [{ name: 'Body z', solids: 1, closed: true, valid: true, voids: voids(now), volume: volume(now) }] } }
    if (tool === 'reverse_feature_list') return { json: { features: now } }
    if (tool === 'history_checkpoint') return { json: { checkpoint: marks.push(now) } }
    if (tool === 'history_restore') return ((now = marks[args.checkpoint - 1]), { json: {} })
    if (tool === 'reverse_feature_update') return ((now = now.map((f) => (f.name === args.feature ? { ...f, ...args.set } : f))), { json: {} })
    return null
  }
  return { tryCall, calls, read: async () => ({ list: skins(now) }), tree: () => now }
}
const to = (tree, name) => tree.find((f) => f.name === name).extent.to

test('the skins over a pattern’s holes go with one edit: its tool carried on past the face, with room to spare', async () => {
  const skins = (t) => (to(t, 'Hole pattern tool') < 8.05 ? [0, 1, 2, 3, 4, 5].map(() => flat(8.0495, ['Body z', 'Hole pattern cut'])) : [])
  const e = engine(flange(), { skins, volume: (t) => 10000 - 6 * 34.2 * Math.min(8.05, to(t, 'Hole pattern tool')) })
  const lines = []
  const r = await mendSkins({ tryCall: e.tryCall, read: e.read, log: (l) => lines.push(l) })
  assert.deepEqual([r.found, r.left, r.mended], [6, 0, [{ cut: 'Hole pattern tool', by: ROOM + 0.001, skins: 6 }]])
  assert.ok(Math.abs(to(e.tree(), 'Hole pattern tool') - 8.5499) < 1e-9)
  assert.equal(e.calls.filter(([t]) => t === 'reverse_feature_update').length, 1)
  assert.match(lines[0], /^Skins: Hole pattern tool ended 0\.001 mm short of a face and left 6 skins there: carried on 0\.501 mm$/)
})

test('where room to spare would dig into the part, the cut goes on as far as the skin is thick; where that seals or spoils, it is put back', async () => {
  // A pocket's floor on a hole of the next slab: 0.5 mm deeper, the whole floor is dug down.
  const pocket = () => [
    { id: 1, kind: 'sketch', name: 'Mouth', frame: { ...up, origin: [0, 0, 10], normal: [0, 0, -1] } },
    { id: 2, kind: 'extrude', name: 'Pocket', sketchId: 1, op: 'cut', target: 9, extent: { kind: 'distance', from: -0.5, to: 4.995 } },
  ]
  const deep = (t) => to(t, 'Pocket')
  const skins = (t) => (deep(t) < 5 ? [flat(5.0025, ['Pocket', 'Body z'], { thickMm: [0.005, 0.005], areaMm2: 20 })] : [])
  const e = engine(pocket(), { skins, volume: (t) => 5000 - 100 * deep(t) + (deep(t) > 4.995 ? 0.4 : 0) })
  const r = await mendSkins({ tryCall: e.tryCall, read: e.read })
  assert.deepEqual([r.left, r.mended], [0, [{ cut: 'Pocket', by: 0.005 + PAST_END, skins: 1 }]])
  // A hollow sealed in by it: back as it was, and left to be told of.
  const s = engine(pocket(), { skins, volume: () => 5000, voids: (t) => (deep(t) > 4.995 ? 1 : 0) })
  const lines = []
  const kept = await mendSkins({ tryCall: s.tryCall, read: s.read, log: (l) => lines.push(l) })
  assert.deepEqual([kept.left, kept.mended, deep(s.tree())], [1, [], 4.995])
  assert.match(lines.at(-1), /^Skins: 1 wall under 0\.05 mm thick left/)
  // None: nothing asked of the engine.
  assert.equal(await mendSkins({ tryCall: async () => assert.fail('asked'), read: async () => ({ list: [] }) }), null)
  assert.equal(await mendSkins({ tryCall: async () => assert.fail('asked'), read: async () => null }), null)
})

test('the cut behind a face by its name, the end of it at the skin, and what carries it on where a parameter drives it', () => {
  const t = flange()
  const names = (n) => cuttersOf(t, n).map((f) => f.name)
  assert.deepEqual(names('Hole pattern cut'), ['Hole pattern tool'])
  assert.deepEqual(names('Hole pattern tool'), ['Hole pattern tool'])
  assert.deepEqual(names('Hole pattern'), ['Hole pattern tool'])
  assert.deepEqual([names('Body z'), names('no such')], [[], []])
  const tool = t[3]
  assert.equal(endAt(tool, up, flat(8.0495, [])), 'to')
  assert.equal(endAt(tool, up, flat(0, [])), 'from')
  // In the hole's middle, or on its wall: at neither end.
  assert.equal(endAt(tool, up, flat(4, [])), null)
  assert.equal(endAt(tool, up, { ...flat(8.0495, []), dir: [1, 0, 0] }), null)
  assert.deepEqual(carriedOn({ ...tool, exprs: { 'extent.from': '-z_2', 'extent.to': 'z_2' } }, 'to', 0.5), { extent: { kind: 'distance', from: -0.001, to: 8.5489 }, exprs: { 'extent.from': '-z_2', 'extent.to': '(z_2) + 0.5' } })
  // The same length both ways of its sketch: each end its own, one carried on.
  assert.deepEqual(carriedOn({ kind: 'extrude', extent: { kind: 'symmetric', total: 10 }, exprs: { 'extent.total': 'len_z' } }, 'from', 0.5), { extent: { kind: 'distance', from: -5.5, to: 5 }, exprs: { 'extent.from': '(-(len_z) / 2) - 0.5', 'extent.to': '(len_z) / 2' } })
  assert.deepEqual(carriedOn({ kind: 'hole', depth: 6 }, 'depth', 0.5), { depth: 6.5 })
})
