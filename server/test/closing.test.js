// SPDX-License-Identifier: AGPL-3.0-only
// Surfaces cut by each other and sewn by hand (PARITY.md X24, public/studio/closing.js): the steps asked of the engine,
// on a stand-in that answers as Banana Scan 7d8cde7 does; what it does with real surfaces was tried on the engine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carryFor, closeUp, closedSaid, cutKeeping, fillUp, openingAt, patchOver, piecesOf } from '../public/studio/closing.js'

/**
 * An engine with a history. refuse(feature) → why it does not build; rims(id, features) → open edges; sewn(feature) → what
 * a join or a fill says of its sewing; far: how far each place dropped lies from what is left there.
 */
function engine({ refuse = () => null, rims = () => [], sewn = () => null, far = 9 } = {}) {
  const features = []
  const asked = []
  let id = 10
  const bodies = [1, 2, 3].map((n) => ({ id: n, solid: false }))
  const io = {
    bodies: () => [...bodies, ...features.filter((f) => f.sewn?.solid).map((f) => ({ id: f.body, solid: true, volume: 1234.5 }))].reverse(),
    rims: async (b) => rims(b, features),
    call: async (tool, args) => {
      asked.push([tool, args])
      if (tool === 'reverse_feature_add') {
        const { feature } = args
        const why = refuse(feature)
        const said = why ? null : sewn(feature)
        features.push({ ...feature, id: ++id, ...(said ? { sewn: said } : {}) })
        return { ok: true, json: { feature: { id }, result: why ? { status: 'failed', message: why } : { status: 'ok', ...(said ? { sewn: said } : {}), ...(feature.kind === 'fill' ? { filled: { patches: 1, gap: 0, ...(feature.hold === 'tangent' ? { offTangentDeg: 0.123 } : {}) } } : {}) } } }
      }
      if (tool === 'history_undo') features.pop()
      if (tool === 'reverse_body_probe') return { ok: true, json: { points: args.points.map(() => ({ distance: far })) } }
      return { ok: true, json: {} }
    },
  }
  return { io, asked, features, made: () => features.map((f) => f.kind) }
}
const list = (...keeps) => keeps.map((keep, i) => ({ id: i + 1, name: 'ABC'[i], ...(typeof keep === 'string' ? { keep, pieces: null } : { keep: 'scan', pieces: keep }) }))
const edge = (body, n, length = 10) => ({ body, edge: n, length })
const CLOSED = { joined: ['B', 'C'], widestGap: 0, closed: true, solid: true, openEdges: 0, openLength: 0 }

test('carried on, each cut by all the others, sewn into a solid where no edge stays open', async () => {
  const e = engine({ rims: (id) => [edge(id, 0), edge(id, 2)], sewn: (f) => (f.kind === 'boolean' ? CLOSED : null) })
  const r = await closeUp(list('scan', 'largest', 'scan'), { carry: 4 }, e.io)
  assert.deepEqual(e.made(), ['extend', 'extend', 'extend', 'split', 'split', 'split', 'boolean'])
  assert.deepEqual(e.features[0], { kind: 'extend', body: 1, edges: [{ open: true }], distance: 4, id: 11 })
  assert.deepEqual([e.features[4].tools, e.features[4].keep], [[1, 3], 'largest'])
  const { op, body, tool, solid, tolerance } = e.features[6]
  assert.deepEqual([op, body, tool, solid, tolerance], ['join', 1, [2, 3], true, undefined])
  assert.deepEqual([r.solid, r.open, r.left, r.more], [{ id: 1, volume: 1234.5 }, { n: 0, length: 0 }, [], []])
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
  assert.deepEqual([r.sewn, r.solid, r.open], [null, null, { n: 3, length: 37.5 }])
  const { good, text } = closedSaid(r)
  assert.equal(good, false)
  assert.match(text, /by less, or it would fold over itself: B \(2\.0 mm\)\. Left whole: C\. It is not cut right across.* They do not all meet edge to edge, so they were not sewn\. 3 edges are still open: 37\.5 mm in all/)
})

test('one said to stay whole is neither carried on nor cut; edges still open make no solid, and the gaps sewn over are said', async () => {
  const e = engine({ rims: (id) => [edge(id, 0)], sewn: (f) => (f.kind === 'boolean' ? { joined: ['B', 'C'], widestGap: 0.2996, closed: false, solid: false, openEdges: 1, openLength: 10 } : null) })
  const r = await closeUp(list('whole', 'scan', 'scan'), { carry: 2, gap: 0.5 }, e.io)
  assert.deepEqual(e.features.map((f) => [f.kind, f.body]), [['extend', 2], ['extend', 3], ['split', 2], ['split', 3], ['boolean', 1]])
  assert.equal(e.features.at(-1).tolerance, 0.5)
  assert.deepEqual([r.sewn.n, r.open.n, r.solid], [2, 1, null])
  assert.match(closedSaid(r).text, /^2 surfaces are sewn into one\. 1 edge is still open: 10\.0 mm.* The widest gap sewn over is 0\.300 mm\.$/)
  const apart = await closeUp(list('scan', 'scan'), { sew: false }, engine().io)
  assert.deepEqual([apart.sewn, closedSaid(apart, false).good], [null, true])
})

test('a tube’s seam is no edge of its rim: carried on by the rims’ numbers where the query takes it in', async () => {
  const e = engine({ rims: (id) => (id === 1 ? [edge(id, 0), edge(id, 2)] : []), refuse: (f) => (f.kind === 'extend' && f.edges[0].open ? 'Extending the sheet: an edge picked is not open.' : null) })
  const r = await closeUp(list('scan', 'scan'), { carry: 8 }, e.io)
  assert.deepEqual([e.features[0].kind, e.features[0].edges, e.features[0].distance, r.carried], ['extend', [0, 2], 8, []])
})

test('closed all round, but no solid of it: said', async () => {
  const e = engine({ sewn: (f) => (f.kind === 'boolean' ? { ...CLOSED, solid: false } : null) })
  assert.match(closedSaid(await closeUp(list('scan', 'scan'), {}, e.io)).text, /No edge is open, but no solid came of it/)
})

test('the pieces chosen are kept by a place on each; one with none left only cuts; more left than was chosen is said', async () => {
  const pick = { at: [[0, 0, 0], [5, 0, 0]], off: [[9, 0, 0]] }
  for (const [far, more] of [[4, []], [0.0001, ['A']]]) {
    const e = engine({ far, sewn: (f) => (f.kind === 'boolean' ? CLOSED : null) })
    const r = await closeUp(list(pick, 'scan', { at: [], off: [[1, 1, 1]] }), {}, e.io)
    assert.deepEqual(e.features.map((f) => [f.kind, f.body, f.keep ?? f.tool]), [['split', 1, { at: pick.at }], ['split', 2, 'scan'], ['boolean', 1, [2]]], 'the third is not sewn in')
    assert.deepEqual(e.features[0].tools, [2, 3], 'and cuts the others')
    assert.deepEqual(e.asked.find((x) => x[0] === 'reverse_body_probe')[1], { points: pick.off, bodies: [1] })
    assert.deepEqual(r.more, more)
    assert.equal(/More stays than was chosen of A/.test(closedSaid(r).text), more.length > 0)
  }
  const none = await cutKeeping({ body: 1, tools: [2] }, engine({ refuse: () => 'The sheet does not cut the body into parts.' }).io)
  assert.equal(none.why, 'The sheet does not cut the body into parts.')
})

test('the pieces a cut would make are read without a change: those the rule keeps, or the largest where it keeps none or all', async () => {
  const piece = (kept, area) => ({ at: [area, 0, 0], kept, area, triangles: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] }, openEdges: [{ length: 2, line: [[0, 0, 0], [1, 0, 0], [1, 1, 0]] }] })
  const asked = []
  const of = (...pieces) => piecesOf({ body: 1, tools: [2] }, async (tool, args) => (asked.push([tool, args]), { ok: true, json: { pieces } }))
  const r = await of(piece(false, 30), piece(true, 20), piece(true, 10))
  assert.deepEqual(asked, [['reverse_feature_add', { feature: { kind: 'split', body: 1, tools: [2], keep: 'scan' }, preview: true }]])
  assert.deepEqual([...r.on], [1, 2])
  assert.deepEqual(r.list.map((p) => [p.at[0], p.size, p.solid]), [[30, 30, false], [20, 20, false], [10, 10, false]])
  assert.deepEqual([...r.list[0].ends], [0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0], 'its rim as pairs of ends')
  for (const kept of [true, false]) assert.deepEqual([...(await of(piece(kept, 2), piece(kept, 1))).on], [0])
  assert.deepEqual(await of(piece(true, 2)), { why: 'apart' })
  assert.deepEqual(await piecesOf({ body: 1, tools: [2] }, async () => ({ ok: false, error: 'The tools do not cut A into pieces — …' })), { why: 'apart' })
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
  // Where the scan shows nothing: nothing of that left behind, and a patch from the edges alone in its place, said so.
  const e = engine({ rims: () => edges, sewn: (f) => (f.kind === 'fill' ? { ...CLOSED, joined: ['A'] } : null) })
  const r = await fillUp({ body: 1, at: [5, 1, 0], meets: 'tangent' }, e.io)
  assert.deepEqual(e.asked.map((x) => x[0]), ['reverse_network_create', 'history_undo', 'reverse_feature_add'])
  assert.deepEqual(e.features[0].edges, [0, 1, 2, 3])
  assert.match(closedSaid(r).text, /^Closed: a solid of 1,?23[45] mm³\. Filled from its edges alone: the scan does not show the surface there\. It meets the faces round it to within 0\.12°\.$/)
  // From the edges alone the scan is not asked; what the engine refuses is said and taken back.
  const alone = engine({ rims: () => edges, refuse: () => 'Hold it in contact where it need not be tangent.' })
  assert.deepEqual(await fillUp({ body: 1, at: [5, 1, 0], over: 'edges' }, alone.io), { refused: 'Hold it in contact where it need not be tangent.' })
  assert.deepEqual([alone.asked.map((x) => x[0]), alone.features], [['reverse_feature_add', 'history_undo'], []])
})
