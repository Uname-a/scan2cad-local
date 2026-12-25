// SPDX-License-Identifier: AGPL-3.0-only
// Draft on a moulded part's walls (walldraft.js): the walls matched to the
// scan's leaning patches, grouped by their lean, leaned about the level the
// profile was cut at, wall by wall where they will not all lean together.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftFeature, draftGroups, draftSlabs, draftWalls, leaningWalls, neutralLevels, pickDrafted } from '../src/walldraft.js'

// The bench housing's sides: an outer wall facing −Y leaning 1.5° along +Z, an inner one facing +Y leaning −1.5°, a rib upright.
const wall = (index, normal, centroid, area = 900) => ({ index, kind: 'plane', normal, centroid, area, fingerprint: { kind: 'plane', centroid, n: index } })
const faces = [wall(2, [0, -1, 0], [0, -22.3, 8]), wall(5, [0, 1, 0], [0, -20.3, 7]), wall(9, [0, 1, 0], [0, 0.6, 10], 260), wall(1, [0, 0, 1], [0, 0, 18], 3000), wall(4, [1, 0, 0], [34.8, 0, 8], 20)]
const patches = [
  { draftDeg: 1.52, sigmaDeg: 0.01, facing: [0, -1, 0], box: { min: [-34.6, -22.5, 0.2], max: [34.6, -22, 16.4] } },
  { draftDeg: -1.5, sigmaDeg: 0.01, facing: [0, 1, 0], box: { min: [-32.5, -20.5, 0.5], max: [32.5, -20.1, 14.6] } },
  { draftDeg: -0.08, sigmaDeg: 0.01, facing: [0, 1, 0], box: { min: [-11, 0.5, 5], max: [11, 0.7, 16.7] } },
  { draftDeg: 1.51, sigmaDeg: 0.02, facing: [1, 0, 0], box: { min: [34.5, -22, 0], max: [35, 22, 16] }, round: true },
]

test('walls on a leaning patch, with its lean; upright ones, tops and round patches left out', () => {
  const w = leaningWalls(faces, patches, [0, 0, 1])
  assert.deepEqual(w.map((x) => [x.face.index, x.draftDeg]), [[2, 1.52], [5, -1.5]])
  const g = draftGroups([...w, { face: wall(7, [0, -1, 0], [0, 22, 8]), draftDeg: 1.48 }, { face: wall(8, [0, -1, 0], [0, 22, 3]), draftDeg: 3.2 }])
  assert.deepEqual(g.map((x) => [x.deg, x.faces.map((f) => f.index)]), [[1.5, [2, 7]], [-1.5, [5]]], 'two groups by their lean; one far off its group left out')
})

test('the draft about a level, its angles turned with the neutral plane’s normal', () => {
  const groups = [{ deg: 1.5, faces: [faces[0]] }, { deg: -1.5, faces: [faces[1]] }]
  const up = draftFeature({ body: 'Body', i: 2, at: 9.26, turn: 1, groups })
  assert.deepEqual(up.neutral, { kind: 'oriented', point: [0, 0, 9.26], normal: [0, 0, 1] })
  assert.equal(up.angleDeg, 1.5)
  assert.deepEqual(up.faces, [faces[0].fingerprint])
  assert.deepEqual(up.groups, [{ faces: [faces[1].fingerprint], angleDeg: -1.5 }])
  const down = draftFeature({ body: 'Body', i: 2, at: 18.5, turn: -1, groups })
  assert.deepEqual([down.neutral.normal, down.angleDeg, down.groups[0].angleDeg], [[0, 0, -1], -1.5, 1.5])
})

test('the neutral levels: the middle first, then the sketches square to the pull, then the ends', () => {
  const ends = [{ lo: -35, hi: 35 }, { lo: -22.5, hi: 22.5 }, { lo: 0, hi: 18.5 }]
  const features = [
    { kind: 'sketch', name: 'Sketch z', frame: { origin: [0, 0, 6], normal: [0, 0, 1] } },
    { kind: 'sketch', name: 'Sketch y', frame: { origin: [0, 3, 0], normal: [0, 1, 0] } },
    { kind: 'sketch', name: 'Sketch z again', frame: { origin: [0, 0, 9.27], normal: [0, 0, -1] } },
  ]
  assert.deepEqual(
    neutralLevels(features, 2, ends).map((l) => [l.where, l.at, l.turn]),
    [
      ['its middle', 9.25, 1],
      ['the plane of Sketch z', 6, 1],
      ['its low end', 0, 1],
      ['its high end', 18.5, -1],
    ],
  )
})

// An engine that builds a draft unless it picks a wall in `stuck`, and scores each neutral level from a table.
function engine({ stuck = [], scores = {} }) {
  const calls = []
  let last = null
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: faces }] } }
    if (name === 'reverse_feature_list') return { json: { features: [] } }
    if (name === 'scan_draft') return { json: { patches: args.pull[2] === 1 ? patches : [] } }
    if (name === 'history_checkpoint') return { json: { checkpoint: 'c' } }
    if (name === 'reverse_feature_add') {
      const f = args.feature
      const picked = [...f.faces, ...(f.groups ?? []).flatMap((g) => g.faces)].map((p) => p.n)
      last = f.neutral.point[2]
      return { json: { status: picked.some((n) => stuck.includes(n)) ? 'failed' : 'ok' } }
    }
    return { json: {} }
  }
  return { calls, tryCall, score: async () => scores[last] ?? 40 }
}

const ends = [{ lo: -35, hi: 35 }, { lo: -22.5, hi: 22.5 }, { lo: 0, hi: 18.5 }]

test('kept about the level it fits best, where it gains half a point; walls that cannot follow left upright', async () => {
  const e = engine({ stuck: [5], scores: { 9.25: 64, 0: 30, 18.5: 38 } })
  const logs = []
  const d = await draftWalls({ tryCall: e.tryCall, body: 'Body', ends, T: 0.1, withinT: 50.9, score: e.score, log: (s) => logs.push(s) })
  assert.deepEqual(d, { axis: 'z', where: 'its middle', at: 9.25, groups: [{ walls: 1, deg: 1.5 }], left: 1, withinT: 64, was: 50.9 })
  assert.match(logs[0], /^Drafted walls pulled along Z, about a neutral plane at its middle, as the scan leans them: 1 at 1\.5°; 1 left upright/)
  // Only the pull with leaning walls read further: X and Y have none.
  assert.equal(e.calls.filter(([n]) => n === 'scan_draft').length, 3)
})

test('no clear gain: the walls left as extruded', async () => {
  const e = engine({ scores: { 9.25: 51.2 } })
  const logs = []
  assert.equal(await draftWalls({ tryCall: e.tryCall, body: 'Body', ends, T: 0.1, withinT: 50.9, score: e.score, log: (s) => logs.push(s) }), null)
  assert.match(logs[0], /^Walls left as extruded: .*51\.2% at best, pulled along Z, against 50\.9%/)
  assert.equal(e.calls.filter(([n]) => n === 'history_restore').length, 4, 'every try taken back')
})

test('the making kept, where the walls lean: the one whose draft fits better, the best as it is where none does', async () => {
  const slabs = { kind: 'intersect', axes: ['y levels', 'z'], withinT: 50.9, label: 'Y levels ∩ Z' }
  const whole = { kind: 'single', axes: ['z'], withinT: 48.8, label: 'Z' }
  const far = { kind: 'single', axes: ['x'], withinT: 20, label: 'X' }
  const go = async (options, fits) => {
    const asked = []
    const got = await pickDrafted({ options, drafted: async (o) => (asked.push(o.label), fits[o.label]) })
    return { got: got?.label, asked }
  }
  // Whole, it drafts to 75; in slabs to 64.
  assert.deepEqual(await go([slabs, whole, far], { Z: 75, 'Y levels ∩ Z': 64 }), { got: 'Z', asked: ['Z', 'Y levels ∩ Z'] })
  // The slabs draft better; or the whole gains nothing by it, and the slabs are not tried.
  assert.equal((await go([slabs, whole], { Z: 60, 'Y levels ∩ Z': 64 })).got, 'Y levels ∩ Z')
  assert.deepEqual(await go([slabs, whole], { Z: 48.8, 'Y levels ∩ Z': 64 }), { got: 'Y levels ∩ Z', asked: ['Z'] })
  // A part that fits well is not drafted to choose, nor one with no other making near.
  assert.deepEqual(await go([{ ...slabs, withinT: 95 }, { ...whole, withinT: 94 }], {}), { got: 'Y levels ∩ Z', asked: [] })
  assert.deepEqual(await go([slabs, far], {}), { got: 'Y levels ∩ Z', asked: [] })
  assert.equal((await go([], {})).got, undefined)
})

test('a part made in slabs: each slab drafted before the join about the level its outline was cut at; a wall that will not lean left upright', async () => {
  // A back wall leaning 2.5° through both slabs, a side of the lower one alone; the lower slab's side will not build.
  const lean = [
    { draftDeg: 2.5, facing: [-1, 0, 0], box: { min: [-32, -20, 0], max: [-30, 20, 30] } },
    { draftDeg: 2.4, facing: [1, 0, 0], box: { min: [30, -20, 0], max: [32, 20, 12] } },
  ]
  const by = (name, faces) => faces.map((f) => ({ ...f, madeBy: { name } }))
  // The upper slab is two pieces, two bodies: the second beside the lower one's back wall.
  const bodies = [
    { id: 1, faceList: by('Body z level 1', [wall(0, [-1, 0, 0], [-31.7, 0, 6], 480), wall(1, [1, 0, 0], [31.7, 0, 6], 470), wall(2, [0, 0, 1], [0, 0, 12], 2000)]) },
    { id: 2, faceList: by('Body z level 2', [wall(0, [-1, 0, 0], [-31, 0, 21], 700), wall(1, [1, 0, 0], [-4, 0, 21], 700)]) },
    { id: 2.1, faceList: by('Body z level 2', [wall(0, [-1, 0, 0], [-30.9, 5, 21], 300)]) },
    { id: 9, faceList: by('Hole 1', [wall(0, [-1, 0, 0], [-31, 0, 21], 700)]) },
  ]
  const slabs = [{ feature: 'Body z level 1', lo: 0, hi: 12, o: 6 }, { feature: 'Body z level 2', lo: 12, hi: 30, o: 21 }]
  const run = async (fits, failed = []) => {
    const calls = []
    const tree = new Map()
    const tryCall = async (tool, a) => {
      calls.push([tool, a])
      if (tool === 'scan_draft') return { json: { patches: lean } }
      if (tool === 'history_checkpoint') return { json: { checkpoint: 7 } }
      if (tool === 'reverse_body_describe') return { json: { bodies } }
      if (tool === 'reverse_feature_rollback') return { json: { failed: a.to === null ? failed : [] } }
      if (tool === 'reverse_feature_remove') return tree.delete(a.feature) && { json: {} }
      if (tool === 'reverse_feature_add') {
        const picked = [a.feature, ...(a.feature.groups ?? [])].flatMap((g) => g.faces.map((x) => x.n))
        tree.set(a.feature.name, a.feature)
        return { json: { status: a.feature.body === 1 && picked.includes(1) ? 'failed' : 'ok' } }
      }
      return { json: {} }
    }
    const logs = []
    const d = await draftSlabs({ tryCall, i: 2, slabs, T: 0.1, withinT: 70, score: async () => fits, log: (m) => logs.push(m) })
    return { d, calls, tree, logs }
  }
  const { d, calls, tree, logs } = await run(97)
  assert.deepEqual(d, { axis: 'z', slabs: [{ level: 1, walls: 1, deg: [2.5] }, { level: 2, walls: 2, deg: [2.5] }], left: 1, withinT: 97, was: 70 })
  assert.deepEqual([...tree.values()].map((f) => [f.name, f.body, f.neutral.point[2], f.faces.map((x) => x.n)]), [['Draft level 1', 1, 6, [0]], ['Draft level 2', 2, 21, [0]], ['Draft level 2 (2)', 2.1, 21, [0]]])
  assert.deepEqual(calls.filter(([n]) => n === 'reverse_feature_rollback').map(([, a]) => a.after ?? a.to), ['Body z level 2', null], 'made before the join')
  assert.match(logs[0], /^Drafted walls pulled along Z, each slab by itself .*: 3 walls of 2 slabs, 2\.5°; 1 left upright \(97%/)
  assert.ok(!calls.some(([n]) => n === 'history_restore'))
  // No better, or the slabs no longer join: as they were.
  for (const r of [await run(70.2), await run(97, [{ id: 9 }])]) assert.deepEqual([r.d, r.calls.at(-1)[0]], [null, 'history_restore'])
})
