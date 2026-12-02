// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan's faces (server regions.js; public regions.js): flat faces and
// round ones from scan_segment's answer, and each scan point given its face.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN_ROUND_AREA, conesAndSpheres, couldBeCone, couldBeSphere, cylinderAxis, facetedRounds, fittedFace, mostlyFreeform, roundOnCone, readRegions, regionsNote, regionsOf, roundWords } from '../src/regions.js'
import { regionList, regionLabels, labelCounts } from '../public/regions.js'

// A strip of a round surface: its middle on the cylinder at angle a, its normal out (a boss) or in (a bore).
const strip = (id, centre, r, a, side, z = 3) => {
  const n = [Math.cos(a), Math.sin(a), 0]
  const s = side === 'bore' ? -1 : 1
  return { id, curved: { sagitta: 0.01 }, normal: n.map((v) => s * v), point: [centre[0] + r * n[0], centre[1] + r * n[1], z], sigma: 0.02, area: 6, box: { min: [centre[0] - r, centre[1] - r, 0], max: [centre[0] + r, centre[1] + r, 6] } }
}

test('a round run’s axis found from its strips, a bore told from a boss', () => {
  const bore = [0, 1, 2, 3].map((k) => strip(10 + k, [32, 17], 3.3, (k * Math.PI) / 2, 'bore'))
  assert.deepEqual(cylinderAxis(bore, { radius: 3.3, axis: [0, 0, 1] }), { centre: [32, 17, 0], side: 'bore', spread: 0 })
  const boss = [0, 1, 2].map((k) => strip(20 + k, [0, 0], 5, k, 'boss'))
  assert.equal(cylinderAxis(boss, { radius: 5, axis: [0, 0, 2] }).side, 'boss')
  // Strips that meet on no one axis: none.
  assert.equal(cylinderAxis([strip(1, [0, 0], 5, 0, 'boss'), strip(2, [9, 0], 5, Math.PI / 2, 'boss')], { radius: 5, axis: [0, 0, 1] }), null)
})

test('scan_segment’s answer as faces: flat ones, round ones merged, slivers and specks left out', () => {
  const plane = (id, normal, point, area, box) => ({ id, normal, point, sigma: 0.015, area, box })
  const seg = {
    noise: 0.014,
    regions: [
      plane(1, [0, 0, -1], [0, 0, 0], 3400, { min: [-40, -25, 0], max: [40, 25, 0] }),
      plane(2, [0, 1, 0], [0, 25, 3], 460, { min: [-40, 25, 0], max: [40, 25, 6] }),
      plane(3, [1, 0, 0], [40, 0, 3], 2, { min: [40, -1, 2], max: [40, 1, 3] }),
      ...[0, 1, 2, 3].map((k) => strip(10 + k, [32, 17], 3.3, (k * Math.PI) / 2, 'bore')),
      ...[0, 1].map((k) => strip(20 + k, [32.05, 17.02], 3.3, Math.PI / 4 + (k * Math.PI) / 2, 'bore')),
      ...[0, 1].map((k) => strip(30 + k, [-30, 0], 1, k, 'boss')),
    ],
    curvedRuns: [
      { id: 1, regions: [10, 11, 12, 13], area: 40, cylinder: { radius: 3.3, axis: [0, 0, 1], sigma: 0.015 } },
      { id: 2, regions: [20, 21], area: 20, cylinder: { radius: 3.31, axis: [0, 0, -1], sigma: 0.015 } },
      { id: 3, regions: [30, 31], area: MIN_ROUND_AREA - 1, cylinder: { radius: 1, axis: [0, 0, 1] } },
      { id: 4, regions: [], area: 12, note: 'one curved surface cut into 6 strips: freeform — section across' },
    ],
  }
  const r = regionsOf(seg)
  assert.deepEqual(r.faces.map((f) => f.id), ['p1', 'p2'])
  assert.equal(r.faces[0].tol, 0.05)
  assert.equal(r.rounds.length, 1, 'the two runs of one hole are one; the sliver is gone')
  assert.equal(r.rounds[0].area, 60)
  assert.equal(r.rounds[0].side, 'bore')
  assert.deepEqual(r.freeform, [{ id: 'f4', kind: 'freeform', area: 12, note: 'one curved surface cut into 6 strips' }])
  assert.equal(roundWords(r.rounds[0]), 'a bore Ø6.6 along [0, 0, 1] through [32, 17, 0]')
  const note = regionsNote(r)
  assert.match(note, /^The scan's faces as the app segmented them/)
  assert.match(note, /Flat faces: 2; the largest: 3400 mm² facing \[0, 0, -1\] at \[0, 0, 0\]/)
  assert.match(note, /Round: a bore Ø6\.6 along \[0, 0, 1\] through \[32, 17, 0\] mm \(60 mm² seen\)/)
  assert.match(note, /Freeform: 1 curved surface with no one axis, 12 mm² in all/)
  // A little freeform beside the flat faces: no route said.
  assert.doesNotMatch(note, /reverse_freeform_body/)
  assert.equal(regionsNote({ faces: [], rounds: [], freeform: [] }), '')
})

test('a scan mostly freeform (the moulded cap: 16,400 mm² freeform, 40 small flat faces): the brief says to build it in freeform slabs', () => {
  const flat = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, kind: 'plane', area: 120, normal: [0, -1, 0], point: [0, 37, i] }))
  const cap = { faces: flat, rounds: [], freeform: [{ id: 'f1', kind: 'freeform', area: 16391.6 }] }
  assert.equal(mostlyFreeform(cap), true)
  assert.match(regionsNote(cap), /`reverse_freeform_body` fits a region's skins, wall and rim together in one call: give it parallel planes where the scan's sections close/)
  // Half freeform, half flat; or too little of it to matter.
  assert.equal(mostlyFreeform({ ...cap, freeform: [{ area: 4800 }] }), false)
  assert.equal(mostlyFreeform({ faces: [], rounds: [], freeform: [{ area: 1500 }] }), false)
  assert.equal(mostlyFreeform(null), false)
})

test('a bend read as flat strips side by side is one round face, its outside and its inside each; flanges stay flat', () => {
  // A 2 mm sheet bent up about the Y axis through (20, 4) (z), R2 inside: strips of 30° each, 33 mm long.
  const chordStrips = (id0, r, side) =>
    [0, 1, 2].map((k) => {
      const mid = (-90 + 15 + 30 * k) * (Math.PI / 180)
      const out = [Math.cos(mid), 0, Math.sin(mid)]
      // Each strip's plane through the middle of its points on the arc, 30° across.
      const d = (r * Math.sin(Math.PI / 12)) / (Math.PI / 12)
      const point = [20 + d * out[0], 0, 4 + d * out[2]]
      const w = 2 * r * Math.sin((15 * Math.PI) / 180)
      return { id: id0 + k, normal: side === 'boss' ? out : out.map((x) => -x), point, sigma: 0.015, area: 33 * w, box: { min: [point[0] - 0.5 * w, -16.5, point[2] - 0.5 * w], max: [point[0] + 0.5 * w, 16.5, point[2] + 0.5 * w] } }
    })
  const seg = {
    noise: 0.015,
    regions: [
      { id: 1, normal: [0, 0, -1], point: [0, 0, 0], sigma: 0.015, area: 1320, box: { min: [-20, -16.5, 0], max: [20, 16.5, 0] } },
      { id: 2, normal: [0, 0, 1], point: [0, 0, 2], sigma: 0.015, area: 1320, box: { min: [-20, -16.5, 2], max: [20, 16.5, 2] } },
      { id: 3, normal: [1, 0, 0], point: [24, 0, 10], sigma: 0.015, area: 396, box: { min: [24, -16.5, 4], max: [24, 16.5, 16] } },
      { id: 4, normal: [-1, 0, 0], point: [22, 0, 10], sigma: 0.015, area: 396, box: { min: [22, -16.5, 4], max: [22, 16.5, 16] } },
      ...chordStrips(10, 4, 'boss'),
      ...chordStrips(20, 2, 'bore'),
    ],
    curvedRuns: [],
  }
  const r = regionsOf(seg)
  assert.deepEqual(r.faces.map((f) => f.id).sort(), ['p1', 'p2', 'p3', 'p4'])
  assert.equal(r.rounds.length, 2)
  for (const [side, radius] of [['boss', 4], ['bore', 2]]) {
    const c = r.rounds.find((x) => x.side === side)
    assert.ok(Math.abs(c.radius - radius) < 0.01, `${side} R${c.radius}`)
    assert.ok(Math.abs(Math.abs(c.axis[1]) - 1) < 1e-6)
    assert.ok(Math.abs(c.centre[0] - 20) < 0.01 && Math.abs(c.centre[2] - 4) < 0.01)
    assert.equal(c.strips, 3)
  }
  // Wide flat faces turned a little from each other are no round: each as flat as it is, a chord so wide would bow.
  const tilted = (id, deg) => {
    const a = (deg * Math.PI) / 180
    return { id, normal: [Math.sin(a), 0, Math.cos(a)], point: [40 * Math.sin(a), 0, 40 * Math.cos(a)], sigma: 0.015, area: 600, box: { min: [-10, -10, 0], max: [10, 10, 1] } }
  }
  assert.deepEqual(facetedRounds([tilted(1, 0), tilted(2, 10), tilted(3, 20)]).rounds, [])
})

test('the strips of a drafted boss read as a round of their own are the cone’s', () => {
  // A boss narrowing 1.5° downwards, R3.01 at z = 11.27; its strips read R3.2 a little higher and off its axis.
  const cone = { kind: 'cone', side: 'boss', axis: [0, 0, -1], centre: [-10.009, 14.001, 11.271], radius: 3.01, halfAngle: 1.5 }
  assert.equal(roundOnCone({ axis: [-0.006, 0.026, -1], centre: [-10.032, 14.183, 11.872], radius: 3.2 }, cone), true)
  assert.equal(roundOnCone({ axis: [0, 0, 1], centre: [-10, 14, 11], radius: 4 }, cone), false, 'another size')
  assert.equal(roundOnCone({ axis: [0, 0, 1], centre: [-6, 14, 11], radius: 3 }, cone), false, 'another axis')
  assert.equal(roundOnCone({ axis: [1, 0, 0], centre: [-10, 14, 11], radius: 3 }, cone), false, 'across it')
})

test('each scan point given its face, the larger first; points on none left grey', () => {
  const r = {
    faces: [
      { id: 'p1', kind: 'plane', normal: [0, 0, -1], point: [0, 0, 0], tol: 0.05, area: 3400, box: { min: [-40, -25, 0], max: [40, 25, 0] } },
      { id: 'p2', kind: 'plane', normal: [0, 1, 0], point: [0, 25, 3], tol: 0.05, area: 460, box: { min: [-40, 25, 0], max: [40, 25, 6] } },
    ],
    rounds: [{ id: 'r1', kind: 'cylinder', side: 'bore', axis: [0, 0, 1], centre: [32, 17, 0], radius: 3.3, tol: 0.05, area: 60, box: { min: [28.7, 13.7, 0], max: [35.3, 20.3, 6] } }],
  }
  const list = regionList(r)
  assert.deepEqual(list.map((f) => f.id), ['p1', 'p2', 'r1'])
  assert.ok(list.every((f) => /^#[0-9a-f]{6}$/.test(f.colour)))
  const xyz = new Float32Array([
    1, 2, 0.02, // the bottom
    -39, 25, 0.0, // the bottom's edge, also the side's: the larger takes it
    5, 25.03, 4, // the side
    32 + 3.31, 17, 2, // the bore's wall
    32 + 3.6, 17, 2, // off the wall
    0, 0, 9, // nowhere
  ])
  const labels = regionLabels(xyz, list)
  assert.deepEqual([...labels], [0, 0, 1, 2, -1, -1])
  assert.deepEqual(labelCounts(labels, list.length), { counts: [2, 1, 1], sharePct: 66.7 })
})

/** Fits as the engine gives them: a dome R12 at (60, 25, 14); a cone of 20° half angle narrowing upwards, given from its narrow end. */
const DOME = { element: { fit: { kind: 'sphere', center: [60, 25, 14], radius: 12, sigma: 0.015 } }, region: { area: 870, box: { min: [48, 13, 14], max: [72, 37, 26] } } }
const CONE = { element: { fit: { kind: 'cone', center: [20, 25, 22], axis: [0, 0, -1], halfAngle: 20, radius: 7.09, radius1: 4.3, radius2: 9.9, coverage: 358, sigma: 0.015 } }, region: { area: 725, box: { min: [10, 15, 14], max: [30, 35, 30] } } }

test('a fit as a face: a sphere, a cone pointing the way it narrows; a speck, a rough one, a cylinder nearly, none', () => {
  const c = fittedFace(CONE, 0.02)
  assert.deepEqual([c.kind, c.axis.map((x) => x + 0), c.halfAngle, c.radius, c.tol], ['cone', [0, 0, 1], 20, 7.09, 0.05])
  assert.deepEqual([fittedFace(DOME, 0.02).kind, fittedFace(DOME, 0.02).radius], ['sphere', 12])
  const cone = (over, region = {}) => fittedFace({ element: { fit: { ...CONE.element.fit, ...over } }, region: { ...CONE.region, ...region } }, 0.02)
  assert.equal(cone({ halfAngle: 0.5, radius1: 7, radius2: 7.05 }), null)
  // A moulding's wall drafted 1°: seen all round, narrowing by far more than its scatter; a bore read a hair off its cylinder is none.
  const draft = cone({ halfAngle: 1.008, radius: 29.84, radius1: 30, radius2: 29.69 }, { area: 3239 })
  assert.deepEqual([draft.kind, draft.halfAngle, draft.axis.map((x) => x + 0)], ['cone', 1.01, [0, 0, -1]])
  assert.equal(cone({ halfAngle: 1.008, radius1: 30, radius2: 29.69, coverage: 111 }), null, 'a corner’s round')
  assert.equal(cone({ halfAngle: 0.1, radius1: 2.6, radius2: 2.8 }), null)
  assert.equal(cone({ coverage: 20 }), null)
  assert.equal(cone({ sigma: 0.2 }), null)
  assert.equal(cone({}, { area: 5 }), null)
  // A scrap of a great sphere is no sphere.
  assert.equal(fittedFace({ element: { fit: { ...DOME.element.fit, radius: 300 } }, region: DOME.region }, 0.02), null)
  assert.equal(fittedFace(null, 0.02), null)
})

/** A strip of the dome, or of the cone, facing out. */
const onDome = (id, d, area = 10) => {
  const n = d.map((x) => x / Math.hypot(...d))
  return { id, area, curved: true, point: n.map((x, k) => [60, 25, 14][k] + 12 * x), normal: n, box: { min: [0, 0, 0], max: [1, 1, 1] } }
}
const onCone = (id, t, z, area = 10) => {
  const a = Math.PI / 9
  const r = 7.09 - (z - 22) * Math.tan(a)
  return { id, area, curved: true, point: [20 + r * Math.cos(t), 25 + r * Math.sin(t), z], normal: [Math.cos(a) * Math.cos(t), Math.cos(a) * Math.sin(t), Math.sin(a)], box: { min: [0, 0, 0], max: [1, 1, 1] } }
}
const SEG = {
  noise: 0.02,
  regions: [onDome(1, [0, 0, 1], 20), onDome(2, [1, 0, 1]), onDome(3, [0, 1, 1]), onCone(4, 0, 20, 20), onCone(5, 1, 22), onCone(6, 2, 24), onCone(7, 3, 20), { id: 9, area: 500, normal: [0, 0, 1], point: [0, 0, 14], box: { min: [0, 0, 14], max: [80, 50, 14] } }],
  curvedRuns: [
    { id: 1, regions: [1, 2], area: 160 },
    { id: 2, regions: [4, 5], area: 150 },
    { id: 3, regions: [3], area: 100 },
    // Read as a cylinder, though it is the cone.
    { id: 4, regions: [6, 7], area: 90, cylinder: { radius: 8.8, sigma: 0.05, axis: [0.4, 0, 0.9] } },
  ],
}
const asked = []
const tryCall = async (tool, args) => {
  if (tool === 'scan_segment') return { json: SEG }
  asked.push([tool, args.kind ?? args.element])
  if (tool !== 'element_fit') return { json: {} }
  const dome = args.at.point[0] > 45
  return (args.kind === 'sphere') === dome ? { json: dome ? DOME : CONE } : null
}

test('the cones and spheres of a segmented scan: each asked for once, its other runs its own, the elements removed', async () => {
  const found = await conesAndSpheres({ tryCall, seg: SEG })
  assert.deepEqual(found.map((f) => [f.face.kind, f.face.side, f.runs]), [['sphere', 'boss', [1, 3]], ['cone', 'boss', [2, 4]]])
  assert.deepEqual(asked, [['element_fit', 'sphere'], ['element_remove', 'Face sphere 1'], ['element_fit', 'cone'], ['element_remove', 'Face cone 2']])
  const said = []
  const r = await readRegions({ tryCall, log: (m) => said.push(m) })
  assert.deepEqual([r.faces.length, r.rounds.map((x) => x.id), r.freeform.length], [1, ['c1', 'c2'], 0])
  assert.match(said[0], /1 flat, 2 round \(1 cone, 1 sphere\)/)
  assert.match(roundWords(r.rounds[0]), /a sphere R12 centred at \[60, 25, 14\]/)
  assert.match(roundWords(r.rounds[1]), /a cone, 40° across, narrowing along \[0, 0, 1\], Ø14\.18/)
  // A true cylinder is asked for nothing; a hole facing in is one.
  asked.length = 0
  assert.deepEqual(await conesAndSpheres({ tryCall, seg: { ...SEG, curvedRuns: [{ ...SEG.curvedRuns[3], cylinder: { radius: 8, sigma: 0.02, axis: [0, 0, 1] } }] } }), [])
  assert.equal(asked.length, 0)
  const inward = { ...SEG, regions: SEG.regions.map((x) => ({ ...x, normal: x.normal.map((v) => -v) })), curvedRuns: [SEG.curvedRuns[0]] }
  assert.equal((await conesAndSpheres({ tryCall, seg: inward }))[0].face.side, 'bore')
})

test('only what the strips could be is asked for, and nothing more once it has taken long', async () => {
  const dome = [[0, 0, 1], [1, 0, 1], [0, 1, 1], [-1, 0, 1]].map((d, k) => onDome(k, d))
  const cone = [0, 1, 2, 3, 4].map((t, k) => onCone(k, t, 19 + k))
  assert.deepEqual([couldBeSphere(dome), couldBeSphere(cone), couldBeCone(cone)], [true, false, true])
  // A long round along an edge: its strips' middles are on a sphere, the strips run on past it.
  const round = [0, 0.4, 0.8].map((t, k) => ({ id: k, point: [0, 2.5 * Math.cos(t), 2.5 * Math.sin(t)], normal: [0, Math.cos(t), Math.sin(t)], box: { min: [-40, 0, 0], max: [40, 2, 2] } }))
  assert.equal(couldBeSphere(round), false)
  // The round of a rim, all ways at once: neither.
  const rim = [[0, 0], [0.8, 1], [1.6, 0], [2.4, 1.2], [3.2, 0.3], [4, 0.9]].map(([t, u], k) => ({ id: k, point: [(30 + 3 * Math.cos(u)) * Math.cos(t), (30 + 3 * Math.cos(u)) * Math.sin(t), 3 * Math.sin(u)], normal: [Math.cos(u) * Math.cos(t), Math.cos(u) * Math.sin(t), Math.sin(u)], box: { min: [0, 0, 0], max: [2, 2, 2] } }))
  assert.deepEqual([couldBeSphere(rim), couldBeCone(rim)], [false, false])
  const ask = async (seg, now) => {
    asked.length = 0
    const said = []
    const found = await conesAndSpheres({ tryCall, seg, now, log: (m) => said.push(m) })
    return { found: found.length, fits: asked.filter(([n]) => n === 'element_fit').length, said }
  }
  assert.deepEqual(await ask({ noise: 0.02, regions: rim, curvedRuns: [{ id: 1, regions: [0, 1, 2, 3, 4, 5], area: 90 }] }), { found: 0, fits: 0, said: [] })
  // Each look at the clock a quarter of a minute on: the dome is asked for, the cone after it is not.
  let t = 0
  const slow = await ask(SEG, () => (t += 25000))
  assert.deepEqual([slow.found, slow.fits, slow.said.length], [1, 1, 1])
  assert.match(slow.said[0], /2 small round runs not asked about/)
})

test('the points on a sphere and on a cone are theirs', async () => {
  const r = await readRegions({ tryCall })
  const list = regionList({ faces: [], rounds: r.rounds })
  const p = [onDome(1, [1, 2, 2]).point, onCone(1, 0.7, 23).point, [60, 25, 20], [20, 25, 23]]
  assert.deepEqual([...regionLabels(p.flat(), list)], [0, 1, -1, -1])
})

test('a freeform surface is one face: its strips tell its points, after the flat and round faces take theirs', () => {
  // A roof bowed along x: two strips, each a flat piece of it tilted a little, bowing 0.03 mm from its plane.
  const roof = (id, x0, tilt) => ({ id, curved: { sagitta: 0.03 }, normal: [Math.sin(tilt), 0, Math.cos(tilt)], point: [x0 + 5, 0, 10], sigma: 0.01, area: 100 + id, box: { min: [x0, -5, 9.5], max: [x0 + 10, 5, 10.5] } })
  const seg = {
    noise: 0.01,
    regions: [{ id: 1, normal: [0, 0, -1], point: [0, 0, 0], sigma: 0.01, area: 400, box: { min: [0, -5, 0], max: [20, 5, 0] } }, roof(7, 0, -0.05), roof(8, 10, 0.05)],
    curvedRuns: [{ id: 2, regions: [7, 8], area: 201, note: 'one curved surface cut into 2 strips — smooth joins 5°' }],
  }
  const r = regionsOf(seg)
  assert.deepEqual(r.freeform, [
    {
      id: 'f2',
      kind: 'freeform',
      area: 201,
      note: 'one curved surface cut into 2 strips — smooth joins 5°',
      box: { min: [0, -5, 9.5], max: [20, 5, 10.5] },
      tol: 0.06,
      strips: [
        { point: [15, 0, 10], normal: [0.05, 0, 0.999], box: { min: [10, -5, 9.5], max: [20, 5, 10.5] }, tol: 0.06 },
        { point: [5, 0, 10], normal: [-0.05, 0, 0.999], box: { min: [0, -5, 9.5], max: [10, 5, 10.5] }, tol: 0.06 },
      ],
    },
  ])
  const list = regionList(r)
  assert.deepEqual(list.map((f) => f.id), ['p1', 'f2'], 'the freeform surface after the flat face')
  // On the roof's first strip, on its second, on the floor, and above the roof by a millimetre.
  const labels = regionLabels([5, 0, 10, 15, 1, 10.02, 4, 2, 0, 5, 0, 11], list)
  assert.deepEqual([...labels], [1, 1, 0, -1])
  // A freeform run without strips to tell it by is listed, but colours nothing.
  assert.deepEqual(regionList({ faces: [], rounds: [], freeform: [{ id: 'f3', kind: 'freeform', area: 9 }] }), [])
})
