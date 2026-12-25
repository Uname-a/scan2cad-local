// SPDX-License-Identifier: AGPL-3.0-only
// The lines and planes the engine finds on the scan's own points (public/studio/found.js, PARITY.md X10): what it is asked, how
// sure the answer is said to be, and a guess said on what is made on it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cross, dot, unit } from '../public/studio/surfit.js'
import { elementsOf, foundIn, foundSaid, guessNote, guessUnder, guessed, guessesUnder, ofElements, pulledOf, turnedOf, viewLineOf } from '../public/studio/found.js'

const found = (more) => ({ spreadMm: 0.01, spreadDeg: 1, share: 0.98, points: 900, errorMm: 0.001, errorDeg: 0.02, parts: 'agree', guess: false, note: '', ...more })
const line = (id, f, more = {}) => ({ id, name: `Line ${id}`, kind: 'line', fit: { kind: 'line', dir: [0, 0, 1] }, source: { type: 'constructed', method: 'line-turned-axis', refs: [], found: f }, ...more })

test('an axis and a pull are asked for by points of the scan, or by the elements they are to follow', () => {
  assert.deepEqual(turnedOf(new Uint32Array([4, 9]), 'A'), { kind: 'line', method: 'line-turned-axis', vertices: [4, 9], name: 'A' })
  assert.equal(pulledOf([1], 'B').method, 'line-pull-direction')
  assert.deepEqual(ofElements('line-turned-axis', [{ id: 3 }, { id: 8 }], 'C').refs, [3, 8])
})

test('a plane across the view goes by its line and the way it was looked along, and is the plane asked for', () => {
  const normal = unit([0.2, 1, 0.1])
  const { params: p, method } = viewLineOf({ at: [3, 4, 5], normal, view: [0.3, 0.2, -1], size: 40, name: 'P' })
  assert.equal(method, 'plane-view-line')
  // As the engine makes it: the line's own way crossed with the view's, through its middle.
  const run = unit([p.x2 - p.x1, p.y2 - p.y1, p.z2 - p.z1])
  const made = unit(cross(run, [p.vx, p.vy, p.vz]))
  assert.ok(Math.abs(Math.abs(dot(made, normal)) - 1) < 1e-9)
  assert.deepEqual([p.x1 + p.x2, p.y1 + p.y2, p.z1 + p.z2].map((v) => Math.round(v * 1000) / 2000), [3, 4, 5])
  assert.ok(Math.abs(dot(run, [p.vx, p.vy, p.vz])) < 1e-6, 'seen edge on, square to the line')
})

test('how sure a line is comes in words, a guess with why and what to do', () => {
  assert.equal(foundSaid({ source: { type: 'fitted' } }), '')
  assert.match(foundSaid(line(1, found({ turnDeg: 360 }))), /^Read off the scan, good to about 0\.02\S*° and 0\.001 mm\.$/)
  assert.match(foundSaid(line(1, found({ leanDeg: 1.5, parts: 'unchecked' }))), /check it one part against another/)
  assert.match(foundSaid(line(1, found({ turnDeg: 40, guess: true, errorDeg: 3 }))), /^A guess: .*Too little of the turn/)
  assert.match(foundSaid(line(1, found({ turnDeg: 40, guess: true, parts: 'apart', errorDeg: 3 }))), /other axes/)
  assert.match(foundSaid(line(1, found({ leanDeg: 0, guess: true, assumed: true, errorDeg: 0.3 }))), /no draft/)
  const off = line(1, found({ leanDeg: 0, guess: true, errorDeg: 0.3 }), { fit: { dir: unit([0.007, 0, 1]) } })
  assert.match(foundSaid(off), /The Z axis is 0\.4\d*° off it/)
  assert.doesNotMatch(foundSaid({ ...off, fit: { dir: unit([0.05, 0, 1]) } }), /axis is/, 'further than the guess may be off')
})

test('a guess is said on the line, and on what is made on it', () => {
  const sure = line(1, found({ turnDeg: 360 }))
  const weak = line(2, found({ turnDeg: 40, guess: true, errorDeg: 3 }))
  const plane = { id: 3, name: 'P', kind: 'plane', source: { type: 'constructed', method: 'plane-line-point', refs: [2, 9] } }
  const point = { id: 4, name: 'Q', kind: 'point', source: { type: 'constructed', method: 'point-line-plane', refs: [1, 3] } }
  const own = { id: 5, name: guessed('Axis of Region 7'), kind: 'line', source: { type: 'constructed', method: 'line-coords', refs: [] } }
  const all = [sure, weak, plane, point, own]
  assert.equal(foundIn(weak).guess, true)
  assert.equal(guessNote(sure, all), null)
  assert.equal(guessNote(weak, all).note, 'a guess')
  assert.equal(guessUnder(point, all).id, 2, 'two steps down')
  assert.deepEqual([guessNote(plane, all).note, guessNote(plane, all).title], ['on a guess', 'It is made on Line 2, which is a guess.'])
  assert.equal(guessNote(own, all).note, 'a guess', 'one the app read itself')
  assert.equal(guessNote({ ...own, name: `${own.name} 2` }, all).note, 'a guess')
  assert.equal(guessNote({ ...own, name: 'My line' }, all), null)
  // One in a ring of its own making ends.
  assert.equal(guessUnder({ id: 6, name: 'x', source: { refs: [6] } }, [{ id: 6, name: 'x', source: { refs: [6] } }]), null)
})

test('a feature names its elements wherever they stand in it, a sketch the plane it was drawn on', () => {
  const revolve = { id: 9, kind: 'revolve', axis: { kind: 'element', id: 2 }, extra: [{ plane: { kind: 'plane', id: 3 } }], points: [1, 2, 3] }
  assert.deepEqual(elementsOf(revolve), [2, 3])
  assert.deepEqual(elementsOf({ ...revolve, kind: 'sketch', plane: { kind: 'plane', id: 5 } }), [5])
  assert.deepEqual(elementsOf({ kind: 'sketch', plane: 'XY' }), [])
  assert.deepEqual(elementsOf({ kind: 'extract', element: 7 }), [7])
  assert.deepEqual(guessesUnder(revolve, [line(2, found({ guess: true, turnDeg: 30 })), line(3, found({ turnDeg: 360 }))]).map((e) => e.name), ['Line 2'])
})
