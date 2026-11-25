// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildShell, readShell, settleRibs, shellParameters, shellWords } from '../src/moulded.js'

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
      const faceList = args.where?.between ? [{ index: 1, fingerprint: 'under', kind: 'plane', normal: [0, 0, -1], centroid: [0, 0, 0] }] : args.where?.kind === 'plane' ? [{ index: 0, fingerprint: 'side', normal: [1, 0, 0], centroid: [35, 0, 9] }, { index: 1, fingerprint: 'under', normal: [0, 0, -1], centroid: [0, 0, 0] }] : []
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
