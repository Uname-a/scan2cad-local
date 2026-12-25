// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildShell, readOtherwise, readShell, roundWalls, settleRibs, shellParameters, shellWords } from '../src/moulded.js'

const face = (normal, point, min, max, area = 500) => ({ kind: 'plane', normal, point, area, box: { min, max } })
/** The bench's cover: 70 × 45 × 19, a 2 mm wall drafted 1.5°, three 1.2 mm ribs, open underneath. */
const cover = ({ wall = 2, ribs = true, inner = true } = {}) => {
  const [c, s] = [0.99966, 0.02618]
  const out = [
    face([0, -c, s], [0, -22.29, 8.1], [-34.6, -22.5, 0.2], [34.6, -22.1, 16.4], 1114),
    face([0, c, s], [0, 22.29, 8.1], [-34.6, 22.1, 0.5], [34.6, 22.5, 16.4], 1096),
    face([c, 0, s], [34.79, 0, 8.1], [34.5, -22.1, 0.2], [35, 22.3, 16.1], 708),
    face([-c, 0, s], [-34.79, 0, 8.1], [-35, -22.1, 0.2], [-34.5, 22.3, 16.1], 707),
    face([0.03, 0.04, 0.998], [17, 10, 17], [-15, -10, 16.1], [34, 21, 18.9], 385),
  ]
  const w = wall / c
  const z = 7.3
  const at = (half) => half - z * Math.tan((1.5 * Math.PI) / 180) - w
  if (inner)
    out.push(
      face([0, -c, -s], [0, at(22.5), z], [-32.5, 20, 0.5], [32.5, 20.5, 14.6], 885),
      face([0, c, -s], [0, -at(22.5), z], [-32.5, -20.5, 0.2], [32.5, -20, 14.6], 884),
      face([c, 0, -s], [-at(35), 0, z], [-33, -20, 0.2], [-32.6, 20, 14.3], 547),
      face([-c, 0, -s], [at(35), 0, z], [32.6, -20, 0.2], [33, 20, 14.3], 547),
    )
  if (ribs)
    for (const x of [-12, 12])
      for (const [lo, hi] of [[-20, -0.8], [0.9, 20.1]])
        out.push(face([1, 0, 0], [x + 0.6, (lo + hi) / 2, 10], [x + 0.55, lo, 5.3], [x + 0.65, hi, 16.1], 190), face([-1, 0, 0], [x - 0.6, (lo + hi) / 2, 10], [x - 0.65, lo, 5.02], [x - 0.55, hi, 16.1], 190))
  return out
}
const ends = [{ lo: -34.8, hi: 34.8 }, { lo: -22.3, hi: 22.3 }, { lo: 0, hi: 18.5 }]

test('a moulded cover read off its faces: its wall, its open end, its draft, its ribs', () => {
  const s = readShell(cover(), ends)
  assert.equal(s.i, 2)
  assert.equal(s.open, -1)
  assert.ok(Math.abs(s.wall - 2) < 0.02, `${s.wall}`)
  assert.equal(s.leanDeg, 1.5)
  assert.equal(s.outer.length, 4)
  assert.deepEqual(s.ribs.map((r) => [r.n, r.u, r.at, r.t, r.from, r.span, r.roof]), [[0, 1, -12, 1.2, 5.02, [null, null], true], [0, 1, 12, 1.2, 5.02, [null, null], true]])
  assert.equal(shellWords(s), 'a 2 mm wall, open at its low end along Z, drafted 1.5°, 2 ribs')
})

test('a cover read otherwise for a region corrected by hand is told, one read the same is not', () => {
  const theirs = readShell(cover(), ends)
  assert.equal(readOtherwise(readShell(cover(), ends), theirs), null)
  assert.equal(readOtherwise(null, null), null)
  assert.match(readOtherwise(readShell(cover({ ribs: false }), ends), theirs), /reads as a moulded cover, a 2 mm wall.* as the run read them itself, as a moulded cover, .*, 2 ribs$/)
  assert.match(readOtherwise(null, theirs), /reads as no moulded cover; /)
  // One face of a rib said to be free: still two ribs, one of them half as long.
  const short = cover()
  short.splice(9, 1)
  const mine = readShell(short, ends)
  assert.equal(shellWords(mine), shellWords(theirs))
  assert.match(readOtherwise(mine, theirs), /the cover’s ribs are read to another size or place/)
})

test('no cover: a solid block, a tube open at both ends, walls of two thicknesses', () => {
  assert.equal(readShell(cover({ inner: false, ribs: false }), ends), null)
  const tube = cover().map((f) => ({ ...f, box: { min: f.box.min, max: [f.box.max[0], f.box.max[1], 18.4] } }))
  assert.equal(readShell(tube, ends), null)
  const uneven = cover({ ribs: false })
  uneven[5].point = [0, 18, 7.3]
  uneven[7].point = [-29, 0, 7.3]
  assert.equal(readShell(uneven, ends), null)
  assert.equal(readShell(undefined, ends), null)
})

test('a rib’s free end stands where the scan shows it', async () => {
  const faces = cover().map((f) => (f.normal[0] === 1 || f.normal[0] === -1 ? { ...f, box: { min: f.box.min, max: [f.box.max[0], Math.min(f.box.max[1], 4.8), f.box.max[2]] } } : f))
  const shell = readShell(faces, ends)
  assert.deepEqual(shell.ribs[0].span, [null, 4.8])
  const asked = []
  const samples = async (frame, opts) => {
    asked.push([frame, opts.band])
    return [...Array.from({ length: 20 }, (_, k) => ({ p: [5, 6 + k / 4], n: [1, 0] })), ...Array.from({ length: 20 }, (_, k) => ({ p: [k - 15, 5], n: [0, -1] })), { p: [4.4, 9], n: [1, 0] }]
  }
  const s = await settleRibs(shell, samples)
  assert.deepEqual([s.ribs[0].from, s.ribs[0].span], [5.02, [null, 5]])
  assert.deepEqual([asked[0][0].origin, Number(asked[0][1].toFixed(2))], [[-12, 0, 0], 0.45])
  // No end face seen: as its sides are.
  const none = await settleRibs(shell, async () => [])
  assert.deepEqual(none.ribs, shell.ribs)
})

/** An engine that says yes; fail: a feature kind it refuses. */
function engine({ fail = null, volume = 64000, half = [35, 22.5] } = {}) {
  const added = []
  const removed = []
  const tryCall = async (name, args) => {
    if (name === 'section_cut') return { json: { section: { id: 7 } } }
    if (name === 'reverse_feature_add') {
      if (args.feature.kind === fail) return null
      added.push(args.feature)
      return { json: { id: added.length, status: 'ok' } }
    }
    if (name === 'reverse_feature_remove') return (removed.push(args.feature), { json: {} })
    if (name === 'reverse_body_describe') {
      const faceList = args.where?.between ? [{ index: 1, fingerprint: 'under', kind: 'plane', normal: [0, 0, -1], centroid: [0, 0, 0] }] : args.where?.kind === 'plane' ? [{ index: 0, fingerprint: 'side', normal: [1, 0, 0], centroid: [35, 0, 9] }, { index: 1, fingerprint: 'under', normal: [0, 0, -1], centroid: [0, 0, 0] }] : args.where?.kind === 'cylinder' ? [{ index: 2, fingerprint: 'round side', kind: 'cylinder' }] : []
      return { json: { bodies: [{ volume, bounds: { min: [-half[0], -half[1], 0], max: [half[0], half[1], 21] }, faceList }] } }
    }
    if (name === 'reverse_body_fillet_read') return { json: { edges: [] } }
    return { json: {} }
  }
  const fitProfile = async () => ({ regions: [{ area: 3000 }], frame: { origin: [0, 0, 8.2], normal: [0, 0, 1] } })
  return { added, removed, tryCall, fitProfile }
}

test('the shell built: drafted, its roof cut, its ribs cut off in the middle of the wall, hollowed, joined', async () => {
  const faces = cover()
  const shell = readShell(faces, ends)
  const e = engine()
  const b = await buildShell({ shell, ends, faces, tryCall: e.tryCall, fitProfile: e.fitProfile })
  assert.deepEqual(e.added.map((f) => f.kind), ['extrude', 'draft', 'surface', 'split', 'sketch', 'extrude', 'sketch', 'extrude', 'offsetBody', 'boolean', 'boolean', 'shell', 'boolean'])
  const by = (k) => e.added.find((f) => f.kind === k)
  assert.deepEqual(by('draft').faces, ['side'])
  assert.equal(by('draft').angleDeg, 1.5)
  assert.deepEqual([by('shell').thickness, by('shell').faces], [2, ['under']])
  assert.equal(by('offsetBody').distance, -1)
  // The ribs: 1.2 mm at ±12, from 5 mm up past the roof.
  const rib = e.added.filter((f) => f.kind === 'sketch')[0]
  assert.deepEqual([rib.plane.offset, rib.sketch.shapes[0].from[0], rib.sketch.shapes[0].to[0]], [5.02, -12.6, -11.4])
  assert.deepEqual(e.added.filter((f) => f.op === 'intersect').map((f) => [f.body, f.tool, f.keep]), [['Rib 1', 9, true], ['Rib 2', 9, false]])
  assert.deepEqual(e.added.at(-1).tool, ['Rib 1', 'Rib 2'])
  assert.deepEqual([b.roof, b.ribs, b.wall], ['freeform', 2, 2])
  assert.deepEqual(e.removed, [])
  assert.deepEqual(shellParameters(b).updates, [{ feature: 'Shell', set: { exprs: { thickness: 'wall' } } }])
})

test('the rounds of a hollow’s inside: read on the edges the hollow left, built before the ribs; the rim left alone', async () => {
  const faces = cover()
  const e = engine()
  const asked = []
  const round = (mid, r) => ({ mid, round: true, radius: r, nominal: r, radii: [r, r, r] })
  const tryCall = async (name, args) => {
    if (name !== 'reverse_body_fillet_read') return e.tryCall(name, args)
    asked.push(args.edges[0])
    return { json: { edges: args.edges[0].madeBy === 'Shell' ? [round([33, 20.5, 9], 2.5), round([-33, 20.5, 9], 2.5), round([33, 0, 0], 1)] : [] } }
  }
  const said = []
  const b = await buildShell({ shell: readShell(faces, ends), ends, faces, tryCall, fitProfile: e.fitProfile, log: (m) => said.push(m) })
  const kinds = e.added.map((f) => f.kind)
  const at = kinds.indexOf('fillet')
  assert.equal(at, kinds.indexOf('shell') + 1, 'after the hollow, before the ribs are joined')
  assert.deepEqual([e.added[at].radius, e.added[at].edges], [2.5, [{ through: { at: [33, 20.5, 9] } }, { through: { at: [-33, 20.5, 9] } }]], 'the one at the rim is not rounded')
  assert.deepEqual(b.rounds.map((r) => [r.radius, r.edges]), [[2.5, 2]])
  assert.equal(asked.filter((q) => q.madeBy === 'Shell').length, 1)
})

test('a shell that will not build leaves nothing behind; an outline the scan leaves open is none', async () => {
  const faces = cover()
  const shell = readShell(faces, ends)
  const e = engine({ fail: 'shell' })
  assert.equal(await buildShell({ shell, ends, faces, tryCall: e.tryCall, fitProfile: e.fitProfile }), null)
  assert.deepEqual([...e.removed].sort(), ['Sketch shell', ...e.added.map((f) => f.name)].sort())
  const said = []
  const o = engine({ volume: 900 })
  assert.equal(await buildShell({ shell, ends, faces, tryCall: o.tryCall, fitProfile: o.fitProfile, log: (m) => said.push(m) }), null)
  assert.match(said[0], /its outline is open on the scan/)
  // A draft that will not build: upright walls, the rest as ever.
  const d = engine({ fail: 'draft' })
  assert.ok(await buildShell({ shell, ends, faces, tryCall: d.tryCall, fitProfile: d.fitProfile }))
  // A rib down to the rim is cut off by the outside, the middle standing half a wall above it.
  const low = engine()
  await buildShell({ shell: { ...shell, ribs: [{ ...shell.ribs[0], from: 0 }, shell.ribs[1]] }, ends, faces, tryCall: low.tryCall, fitProfile: low.fitProfile })
  assert.deepEqual(low.added.filter((f) => f.op === 'intersect').map((f) => [f.body, f.tool, f.keep]), [['Rib 1', 'Body shell', true], ['Rib 2', 9, false]])
  // A middle that will not offset: the ribs cut off at the outside.
  const m = engine({ fail: 'offsetBody' })
  assert.ok(await buildShell({ shell, ends, faces, tryCall: m.tryCall, fitProfile: m.fitProfile }))
  assert.deepEqual(m.added.filter((f) => f.op === 'intersect').map((f) => [f.tool, f.keep]), [['Body shell', true], ['Body shell', true]])
})

/** A round cover's scan: 60 across, a 1.8 mm wall drafted 1°, 18 mm up, its points every mm or so; arc: how far round it goes. */
function roundCloud(arc = 2 * Math.PI) {
  const [pos, nor] = [[], []]
  const tan = Math.tan(Math.PI / 180)
  for (let a = 0; a < arc; a += 0.04) for (let h = 0.5; h < 17.5; h += 0.8)
    for (const [r, way] of [[30 - h * tan, 1], [28.2 - h * tan, -1]]) {
      pos.push(r * Math.cos(a) + 0.5, r * Math.sin(a) - 0.2, h)
      nor.push(way * Math.cos(a), way * Math.sin(a), way * tan)
    }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), count: pos.length / 3 }
}
const roundEnds = [{ lo: -29.5, hi: 30.5 }, { lo: -30.2, hi: 29.8 }, { lo: 0, hi: 20 }]

test('a round wall fitted on the scan’s points: its cones, and a cover of it with a boss and a rib', () => {
  const [outer, inner] = roundWalls(roundCloud(), 2, roundEnds)
  assert.deepEqual([outer.kind, outer.side, inner.side, outer.axis], ['cone', 'boss', 'bore', [0, 0, 1]])
  assert.ok(Math.abs(outer.halfAngle - 1) < 0.05 && Math.abs(inner.halfAngle - 1) < 0.05, `${outer.halfAngle} ${inner.halfAngle}`)
  assert.ok(Math.abs(outer.centre[0] - 0.5) < 0.02 && Math.abs(outer.centre[1] + 0.2) < 0.02, outer.centre.join())
  const boss = { id: 'b', kind: 'cylinder', side: 'boss', axis: [0, 0, 1], centre: [10.5, 9.8, 0], radius: 3, box: { min: [7.5, 6.8, 4], max: [13.5, 12.8, 18] } }
  const hole = { ...boss, id: 'h', side: 'bore', radius: 1.25, box: { min: [9.2, 8.5, 4], max: [11.8, 11.1, 14] } }
  // A corner's round is no boss: it goes a quarter round.
  const corner = { ...boss, id: 'c', centre: [-10, 0, 0], box: { min: [-10, 0, 4], max: [-7, 3, 18] } }
  const faces = [face([0, 0, 1], [0.5, 0, 20], [-27, -27, 19.9], [28, 27, 20.1], 2300), face([1, 0, 0], [1.2, 0, 12], [1.15, -27.5, 6], [1.25, 27.3, 17.5], 300), face([-1, 0, 0], [-0.2, 0, 12], [-0.25, -27.5, 6], [-0.15, 27.3, 17.5], 300)]
  const s = readShell(faces, roundEnds, [outer, inner, boss, hole, corner])
  assert.equal(shellWords(s), 'a 1.8 mm wall, open at its low end along Z, drafted 1°, 1 rib, 1 boss')
  assert.deepEqual(s.ribs[0].span, [null, null], 'from wall to wall of the round')
  assert.deepEqual([s.bosses[0].r, s.bosses[0].from, s.bosses[0].hole, s.bosses[0].roof], [3, 4, { r: 1.25, to: 14 }, true])
})

test('no round wall: one that goes half round, a part not round, a cloud without normals', () => {
  assert.deepEqual(roundWalls(roundCloud(Math.PI), 2, roundEnds), [])
  assert.deepEqual(roundWalls(roundCloud(), 2, [{ lo: -40, hi: 40 }, roundEnds[1], roundEnds[2]]), [])
  assert.deepEqual(roundWalls({ ...roundCloud(), normals: null }, 2, roundEnds), [])
})

test('a boss and a leaning rib built: cut off with the ribs, the pilot hole drilled, the rib drafted', async () => {
  const faces = cover()
  const shell = readShell(faces, ends)
  const boss = { at: [5, 5, 0], r: 3, leanDeg: 0, level: 10, from: 4, roof: true, hole: { r: 1.25, to: 14 } }
  const e = engine()
  const b = await buildShell({ shell: { ...shell, ribs: [{ ...shell.ribs[0], leanDeg: 1, level: 10 }], bosses: [boss] }, ends, faces, tryCall: e.tryCall, fitProfile: e.fitProfile })
  assert.deepEqual([b.ribs, b.bosses], [1, 1])
  assert.deepEqual(e.added.filter((f) => f.op === 'intersect').map((f) => f.body), ['Rib 1', 'Boss 1'])
  const pilot = e.added.find((f) => f.name === 'Pilot 1')
  assert.deepEqual([pilot.op, pilot.target, pilot.extent], ['cut', 'Body shell', { kind: 'distance', from: -0.5, to: 10 }])
  assert.ok(!e.added.some((f) => f.name === 'Boss 1 draft'), 'an upright boss is not drafted')
  // A boss narrowing towards its free end, down the pull: its round side leaned about the level it was read at.
  const e2 = engine()
  await buildShell({ shell: { ...shell, bosses: [{ ...boss, leanDeg: -1.5 }] }, ends, faces, tryCall: e2.tryCall, fitProfile: e2.fitProfile })
  const lean = e2.added.find((f) => f.name === 'Boss 1 draft')
  assert.deepEqual([lean.kind, lean.body, lean.faces, lean.angleDeg, lean.neutral.point[2]], ['draft', 'Boss 1', ['round side'], -1.5, 10])
})

test('a boss read off a cone leans the way it narrows', () => {
  const [outer, inner] = roundWalls(roundCloud(), 2, roundEnds)
  const faces = [face([0, 0, 1], [0.5, 0, 20], [-27, -27, 19.9], [28, 27, 20.1], 2300), face([1, 0, 0], [1.2, 0, 12], [1.15, -27.5, 6], [1.25, 27.3, 17.5], 300), face([-1, 0, 0], [-0.2, 0, 12], [-0.25, -27.5, 6], [-0.15, 27.3, 17.5], 300)]
  // Narrowing downwards, from the roof towards the open rim: its side faces down the pull.
  const cone = { id: 'b', kind: 'cone', side: 'boss', axis: [0, 0, -1], centre: [10.5, 9.8, 11], radius: 3, halfAngle: 1.5, box: { min: [7.5, 6.8, 4], max: [13.5, 12.8, 18] } }
  const s = readShell(faces, roundEnds, [outer, inner, cone])
  assert.equal(s.bosses[0].leanDeg, -1.5)
})
