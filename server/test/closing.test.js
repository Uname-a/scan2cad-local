// SPDX-License-Identifier: AGPL-3.0-only
// Surfaces cut by each other and sewn by hand (PARITY.md X24, public/studio/closing.js): the steps asked of the engine,
// on a stand-in that answers as Banana Scan 365280f does; what it does with real surfaces was tried on the engine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carryFor, closeUp, closedSaid, cutKeeping, fillUp, openingAt, patchOver } from '../public/studio/closing.js'

/**
 * An engine with a history. refuse(feature) → why it does not build; rims(id, features) → open edges;
 * far(rule) → how far the place clicked lies from the piece kept.
 */
function engine({ refuse = () => null, rims = () => [], far = () => 0 } = {}) {
  const features = []
  const asked = []
  let id = 10
  const bodies = [1, 2, 3].map((n) => ({ id: n, solid: false }))
  const io = {
    bodies: () => [...bodies, ...features.filter((f) => f.kind === 'trim' && f.solid).map((f) => ({ id: f.id, solid: true, volume: 1234.5 }))],
    rims: async (b) => rims(b, features),
    call: async (tool, args) => {
      asked.push([tool, args])
      if (tool === 'reverse_feature_add') {
        const { feature } = args
        const why = refuse(feature)
        features.push({ ...feature, id: ++id, solid: !why })
        return { ok: true, json: { feature: { id }, result: why ? { status: 'failed', message: why } : { status: 'ok' } } }
      }
      if (tool === 'history_undo') features.pop()
      if (tool === 'reverse_body_probe') return { ok: true, json: { points: [{ distance: far(features.findLast((f) => f.kind === 'split')?.keep ?? null) }] } }
      return { ok: true, json: {} }
    },
  }
  return { io, asked, features, made: () => features.map((f) => f.kind) }
}
const list = (...keeps) => keeps.map((keep, i) => ({ id: i + 1, name: 'ABC'[i], keep, at: null }))
const edge = (body, n, length = 10) => ({ body, edge: n, length })

test('carried on, each cut by all the others, sewn, and a solid where no edge stays open', async () => {
  const e = engine({ rims: (id, f) => (f.some((x) => x.kind === 'boolean') ? [] : [edge(id, 0), edge(id, 2)]) })
  const r = await closeUp(list('scan', 'largest', 'scan'), { carry: 4 }, e.io)
  assert.deepEqual(e.made(), ['extend', 'extend', 'extend', 'split', 'split', 'split', 'boolean', 'trim'])
  assert.deepEqual(e.features[0], { kind: 'extend', body: 1, edges: [0, 2], distance: 4, id: 11, solid: true })
  assert.deepEqual([e.features[4].tools, e.features[4].keep], [[1, 3], 'largest'])
  assert.deepEqual([e.features[6].op, e.features[6].body, e.features[6].tool], ['join', 1, [2, 3]])
  assert.deepEqual([r.solid, r.open, r.cuts, r.left], [{ id: 18, volume: 1234.5 }, [], { 1: 'scan', 2: 'largest', 3: 'scan' }, []])
  assert.equal(closedSaid(r).good, true)
  assert.match(closedSaid(r).text, /^Closed: a solid of 1,?23[45] mm³\.$/)
})

test('what cannot be done is taken back and told, and the rest gone on with', async () => {
  const e = engine({
    refuse: (f) => (f.kind === 'extend' && f.body === 2 && f.distance > 3 ? 'It would fold over itself.' : f.kind === 'split' && f.body === 3 ? 'The tools do not cut C into pieces — a tool has to cross the sheet from edge to edge.' : f.kind === 'boolean' ? 'A and the tool do not meet edge to edge.' : null),
    rims: (id) => [edge(id, 1, 12.5)],
  })
  const r = await closeUp(list('scan', 'scan', 'scan'), { carry: 8 }, e.io)
  assert.deepEqual(e.made(), ['extend', 'extend', 'extend', 'split', 'split'], 'nothing that failed stays among the features')
  assert.deepEqual([r.carried, r.left], [[{ name: 'B', by: 2 }], [{ name: 'C', why: 'apart' }]])
  assert.deepEqual([r.sewn, r.solid, r.open.length], [null, null, 3])
  const { good, text } = closedSaid(r)
  assert.equal(good, false)
  assert.match(text, /by less, or it would fold over itself: B \(2\.0 mm\)\. Left whole: C\. It is not cut right across.* They do not all meet edge to edge, so they were not sewn\. 3 edges are still open: 37\.5 mm in all/)
})

test('one said to stay whole is neither carried on nor cut; edges still open make no solid', async () => {
  const e = engine({ rims: (id) => [edge(id, 0)] })
  const r = await closeUp(list('whole', 'scan', 'scan'), { carry: 0 }, e.io)
  assert.deepEqual(e.made(), ['split', 'split', 'boolean'])
  assert.deepEqual([r.sewn, r.open.length, r.solid], [1, 1, null])
  assert.match(closedSaid(r).text, /^Sewn into one surface\. 1 edge is still open: 10\.0 mm/)
  const apart = await closeUp(list('scan', 'scan'), { sew: false }, engine().io)
  assert.deepEqual([apart.sewn, closedSaid(apart, false).good], [null, true])
})

test('no solid of a closed surface: said, and what was made of it taken back', async () => {
  const e = engine({ refuse: (f) => (f.kind === 'trim' ? 'None of the 6 faces the tools cut lies on the scan.' : null) })
  const r = await closeUp(list('scan', 'scan'), {}, e.io)
  assert.deepEqual([e.made().includes('trim'), r.solid], [false, null])
  assert.match(closedSaid(r).text, /No edge is open, but no solid came of it/)
})

test('the piece clicked is kept by whichever rule keeps it, and none other stays', async () => {
  for (const [near, keep] of [[['largest'], 'largest'], [['smallest'], 'smallest'], [['scan', 'smallest'], 'smallest'], [['scan'], 'scan'], [[], null]]) {
    const e = engine({ far: (rule) => (rule === null || near.includes(rule) ? 0.3 : 6) })
    const r = await cutKeeping({ body: 1, tools: [2], at: [0, 0, 0] }, e.io)
    assert.equal(r.keep ?? null, keep)
    assert.equal(e.features.length, keep ? 1 : 0)
    if (!keep) assert.equal(r.why, 'unreachable')
  }
})

test('how far surfaces are carried on at first follows the scan’s size', () => {
  assert.deepEqual([[40, 40, 16], [300, 120, 8], [4, 4, 4]].map((s) => carryFor({ min: [0, 0, 0], max: s })), [8, 20, 1])
  assert.equal(carryFor(null), 5)
})

test('an opening is the open edges round the one clicked; a patch along each, on the face there', async () => {
  const P = [[0, 0, 5], [10, 0, 5], [10, 10, 5], [0, 10, 5]]
  const round = (z, from) => P.map((p, i) => ({ body: 1, edge: from + i, length: 10, faces: [i], ends: i % 2 ? [P[(i + 1) % 4], p] : [p, P[(i + 1) % 4]], mid: p.map((v, k) => (v + P[(i + 1) % 4][k]) / 2) })).map((e) => ({ ...e, ends: e.ends.map(([x, y]) => [x, y, z]), mid: [e.mid[0], e.mid[1], z] }))
  const edges = [...round(0, 0), ...round(5, 10)]
  assert.deepEqual(openingAt(edges, [5, 1, 5]).map((e) => e.edge), [10, 11, 12, 13])
  assert.equal(openingAt(edges.slice(0, 3), [5, 1, 0]), null, 'a rim that does not come round')
  const curves = patchOver(1, openingAt(edges, [5, 1, 5]), 'tangent').curves
  assert.deepEqual([curves.length, curves[0].along, curves[0].side], [4, { body: 1, edge: 10 }, { body: 1, face: 0, mode: 'tangent' }])
  assert.deepEqual(patchOver(1, openingAt(edges, [5, 1, 5]), 'contact').fill, [[5, 5, 5]])
  assert.match((await fillUp({ body: 1, at: [5, 1, 0] }, engine({ rims: () => edges.slice(0, 3) }).io)).refused, /do not come round/)
  // No patch where the scan shows nothing: said, nothing left behind.
  const e = engine({ rims: () => edges })
  assert.match((await fillUp({ body: 1, at: [5, 1, 0] }, e.io)).refused, /No patch came of it/)
  assert.deepEqual(e.asked.map((x) => x[0]), ['reverse_network_create', 'history_undo'])
})
