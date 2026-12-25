// SPDX-License-Identifier: AGPL-3.0-only
// A body from a STEP moved onto the scan (public/studio/refitbody.js, PARITY.md X21): the engine's answer read as rows, each
// face held against the scan by the app itself, and what is said of them. The answers' words are the engine's own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brokenAt, changeTo, facesAt, facesNamed, featureFor, headsUp, heldIn, lies, placesOn, reasonSaid, relationsOf, roundIt, rowsOf, sorted, standsOff, stateOf, takeAll, totalSaid, whySaid } from '../public/studio/refitbody.js'
import { untrimmedSaid } from '../public/studio/answersaid.js'

const print = (kind, centroid) => ({ kind, centroid, dir: [0, 0, 1], area: 100 })
const FACES = [
  { kind: 'plane', area: 98.2, centroid: [-41.5101, -9.99851, 5.90622] },
  { kind: 'cylinder', radius: 2, area: 32, centroid: [-3.81, 6.49676, 12.8] },
  { kind: 'plane', area: 98.2, centroid: [-41.5101, 9.99851, 5.90622] },
  { kind: 'other', area: 1204.5, centroid: [0, 0, 1] },
].map((f) => ({ ...f, fingerprint: print(f.kind, f.centroid) }))
const said = (face, more = {}) => ({ face, at: [0, 0, 0], hold: 'tight', moved: true, shift: 0.2, turnDeg: 0.1, scannedPct: 80, before: { rms: 0.2 }, after: { rms: 0.01 }, ...more })

test('the engine names a face by its kind and its middle, which is the one on the body as it came', () => {
  assert.deepEqual(facesNamed('plane 98 mm² at (-41.5, 10.0, 5.9)', FACES), [2])
  assert.deepEqual(facesNamed('A face stays: cylinder Ø4.0 at (-3.8, 6.5, 12.8) — why; face 1,205 mm² at (0.0, 0.0, 1.0) — why', FACES), [1, 3])
  assert.deepEqual(facesNamed('plane 98 mm² at (-41.5, 10.4, 5.9)', FACES), [])
})

test('faces are asked for by their prints, and only those held otherwise than the rest', () => {
  const f = featureFor({ body: 5, rest: 'tight', held: new Map([[0, 'left'], [1, 'loose'], [2, 'tight']]), faces: FACES, more: { tolerance: null, reach: 3 } })
  assert.deepEqual(f, { kind: 'refitBody', body: 5, hold: 'tight', holds: [{ faces: [FACES[1].fingerprint], hold: 'loose' }, { faces: [FACES[0].fingerprint], hold: 'left' }], reach: 3 })
  assert.deepEqual([...heldIn(f.holds, FACES)], [[1, 'loose'], [0, 'left']], 'and found again when it is opened')
  assert.deepEqual(changeTo({ ...f, tolerance: 0.2 }, featureFor({ body: 5, rest: 'loose', held: new Map(), faces: FACES })), { hold: 'loose', holds: null, tolerance: 0.05, reach: null })
})

test('a face stands off by the app’s own reading, however well the engine moved it', () => {
  const T = 0.1
  const at = (near, far) => lies([...Array(near).fill(0.02), ...Array(far).fill(-1.4)], T)
  assert.equal(stateOf(rowsOf({ faces: [said('plane 98 mm² at (-41.5, 10.0, 5.9)')] }, FACES)[0], at(60, 40), T), 'off')
  assert.equal(standsOff(at(84, 16), T), true, 'a sixth of a large face, far off, too')
  assert.equal(standsOff(at(95, 5), T), false, 'not the few places at an edge')
  assert.equal(stateOf(said(''), lies([0.01, ...Array(9).fill(NaN)], T), T), 'bare')
  assert.equal(stateOf(said('', { moved: false, why: 'a torus is left where it is' }), at(100, 0), T), 'stayed')
  assert.equal(stateOf(said('', { hold: 'left', moved: false }), at(100, 0), T), 'left')
  assert.equal(stateOf(said('', { hold: 'left', moved: false }), at(20, 80), T), 'off', 'one left where the scan is not is said to be off it')
})

test('why one stayed is in plain words, the engine’s numbers kept', () => {
  assert.match(reasonSaid({ why: 'a torus is left where it is' }), /^A ring-shaped face/)
  assert.match(reasonSaid({ why: 'too little scan under it (12 %); what faces as it does lies 3.4 mm off, past the 2.0 mm it is looked for within' }), /^Too little scan close to it \(12 %\); .*3\.4 mm.*2\.0 mm/)
  assert.match(reasonSaid({ hold: 'left', why: 'left, as asked; it goes with the faces it runs on from' }), /went along/)
  assert.equal(reasonSaid({ hold: 'left', why: 'left, as asked' }), '')
  assert.match(whySaid({ state: 'off', moved: true, why: '' }), /another shape/)
})

test('a refusal names the faces it breaks at, to be left as they are', () => {
  const said = 'Moved onto the scan the faces do not close where they stand now: an edge stays open at (8.34, 37.00, 4.25). The 4 faces that met in the corner at (-4494.4, -148.1, -572.3) pass one another there by 0.00 mm. It breaks at plane 98 mm² at (-41.5, -10.0, 5.9); cylinder Ø4.0 at (-3.8, 6.5, 12.8). Leave one of them where it is, or hold it loosely.'
  assert.deepEqual(brokenAt(said, FACES), { why: 'Moved onto the scan the faces do not close where they stand now: an edge stays open at (8.34, 37.00, 4.25).', at: [0, 1] })
  assert.deepEqual(brokenAt('There is no scan here.', FACES), { why: 'There is no scan here.', at: [] })
  const round = 'Moved onto the scan, the round cylinder Ø4.0 at (-3.8, 6.5, 12.8) does not go back on where its faces stand now.'
  assert.deepEqual(brokenAt(round, FACES), { why: round, at: [1] }, 'nor a round that does not go back on')
})

test('a face it breaks at is left with those it meets: alone it breaks as before', () => {
  const edges = [{ faces: [4, 7] }, { faces: [7, 9] }, { faces: [4, 7] }, { faces: [1, 2] }, { faces: [7] }, {}]
  const faces = Array.from({ length: 10 }, (_, i) => ({ area: [1, 9].includes(i) ? 0.04 : 20 }))
  assert.deepEqual(roundIt(7, { faces, edges }, () => false), [7, 4, 9])
  assert.deepEqual(roundIt(7, { faces, edges }, (i) => [7, 9].includes(i)), [4])
  assert.deepEqual(roundIt(7, { faces, edges }, () => true), [], 'nothing more to be left there')
  assert.deepEqual(roundIt(9, { faces, edges }, () => false), [1, 9, 7, 2], 'at a sliver every sliver goes, or the next round breaks at the next')
})

test('all of it in words: what moved, what still stands off, what is no longer square or in line', () => {
  const rows = [said('a', { state: 'off' }), said('b', { state: 'on', shift: 0.0021 }), said('c', { state: 'on', hold: 'round', shift: 9 })]
  const refit = { coverPct: 90, relations: [{ kind: 'square', of: [0], to: [1], kept: false, off: 0.3 }, { kind: 'parallel', of: [0, 1], kept: false, off: 0 }] }
  const text = totalSaid(rows, refit, 0.1)
  assert.match(text, /2 of 2 faces moved/)
  assert.match(text, /One face still stands off the scan by more than 0\.1/)
  assert.match(text, /One pair of faces/, 'one let go that never turned is not told')
  assert.deepEqual(relationsOf({ i: 0 }, refit).map((r) => [r.others, r.kept, r.off]), [[[1], false, '0.30°'], [[1], true, '']])
  assert.deepEqual(sorted(rows.map((r, i) => ({ ...r, i }))).on.map((r) => r.i), [2, 1])
})

test('a scan elsewhere or of another unit is said first', () => {
  assert.match(headsUp({ coverPct: 12 }, ''), /Only 12 %/)
  assert.match(headsUp({ coverPct: 90 }, 'The scan is about 25 times as long as the body: see that both are of one unit — 25.4 is an inch in millimetres. A face stays where it was: plane 4 mm² at (1.0, 2.0, 3.0) — why.'), /25 times.*inch/)
  assert.equal(headsUp({ coverPct: 90 }, 'A face stays where it was: plane 4 mm² at (1.0, 2.0, 3.0) — why.'), '')
})

/** A roof of two flat halves of one plane and a wall: three faces of two triangles each. */
const quad = (a, b, c, d, n) => ({ at: [a, b, c, d], n })
function viewOf(quads, meets) {
  const positions = []
  const normals = []
  const indices = []
  const faces = quads.map((q, i) => {
    const from = positions.length / 3
    for (const p of q.at) (positions.push(...p), normals.push(...q.n))
    indices.push(from, from + 1, from + 2, from, from + 2, from + 3)
    return { kind: 'plane', meets: meets[i], tris: [2 * i, 2] }
  })
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices), faces }
}
const read = viewOf([
  quad([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 1]),
  quad([10, 0, 0], [20, 0, 0], [20, 10, 0], [10, 10, 0], [0, 0, 1]),
  quad([20, 0, 0], [20, 0, -5], [20, 10, -5], [20, 10, 0], [1, 0, 0]),
], [[1], [0, 2], [1]])

test('a row’s place finds its face in the view, and the other half of a face the file has in two', () => {
  const surface = { positions: read.positions, index: read.indices }
  assert.deepEqual(facesAt([[3, 4, 0], [20, 5, -2], [0, 0, 40]], surface, read.faces), [0, 2, null])
  const rows = [{ view: 0 }, { view: null }]
  assert.deepEqual(takeAll(rows, read), [2], 'the wall is of no row')
  assert.deepEqual(rows.map((r) => r.views), [[0, 1], []])
  // Another body touching it there: only its own faces are asked.
  assert.deepEqual(facesAt([[3, 4, 0], [20, 5, -2]], surface, read.faces, [1, 2]), [null, 2])
  assert.deepEqual(facesAt([[3, 4, 0]], surface, read.faces, []), [null])
  const mine = [{ view: 0 }]
  assert.deepEqual(takeAll(mine, read, [0, 2]), [2])
  assert.deepEqual(mine[0].views, [0], 'nor is a face of the other taken for a piece of one')
  const at = placesOn(surface, read.faces, 40)
  assert.equal(at.from.length, 4)
  assert.equal(at.P.length, 3 * at.from[3])
})

test('a face untrimmed is said by its size, its holes and how far it goes on', () => {
  assert.equal(untrimmedSaid({ result: {} }), '')
  assert.equal(untrimmedSaid({ result: { untrimmed: { kind: 'plane', area: 10400, from: 8321, holes: 1, outer: 'all', by: 5 } } }), 'The surface is 10,400 mm², where the face is 8321 mm². One hole is closed. It goes on past the face by 5.00 mm.')
  assert.match(untrimmedSaid({ result: { untrimmed: { area: 100, from: 90, holes: 2, outer: 'kept' } } }), /2 holes are closed\. Its outer edge is as it was\./)
})
