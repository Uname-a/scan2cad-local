// SPDX-License-Identifier: AGPL-3.0-only
// The 3D view's place held while a change to a part is tried or made (public/headroom.js; STUDIO.md W47).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdOn, marginFor } from '../public/headroom.js'

const now = { id: 'a', width: 1400, top: 160 }

test('the place before the change is held while it goes on, and let go at its end', () => {
  let s = holdOn({}, now, false)
  assert.equal(s.held, null)
  s = holdOn(s, now, true)
  assert.equal(s.held.top, 160)
  s = holdOn(s, { ...now, top: 143 }, true)
  assert.equal(s.held.top, 160, 'the lines gone since do not move it')
  assert.equal(holdOn(s, now, false).held, null)
})

test('nothing is held of another part, another width, or a part opened with its change under way', () => {
  assert.equal(holdOn({}, now, true).held, null)
  const idle = holdOn({}, now, false)
  assert.equal(holdOn(idle, { ...now, id: 'b' }, true).held, null)
  const s = holdOn(idle, now, true)
  assert.equal(holdOn(s, { ...now, width: 900 }, true).held, null)
  assert.equal(holdOn(s, { ...now, id: 'b' }, true).held, null)
})

test('the place is held in the window and the level it was measured in alone, and a finished part is known as one while it is built again (STUDIO.md W73)', () => {
  const at = { ...now, tall: 800, level: 'simple', built: true, height: 358 }
  const idle = holdOn({}, at, false)
  assert.equal(idle.idle.built, true)
  const s = holdOn(idle, at, true)
  assert.deepEqual([s.held.top, s.held.height, s.held.built], [160, 358, true])
  assert.equal(holdOn(s, { ...at, tall: 700 }, true).held, null)
  assert.equal(holdOn(s, { ...at, level: 'engineer' }, true).held, null)
})

test('the margin that keeps the view in its place: given where lines went, taken from the bar’s gap alone where they came (STUDIO.md W73)', () => {
  // The workbench: the view stays wherever the lines over it go.
  assert.equal(marginFor({ held: 200, top: 140 }), 60)
  assert.equal(marginFor({ held: 200, top: 230 }), -30)
  assert.equal(marginFor({ top: 230 }), 0)
  // Stacked: the bar stands in the gap, and a taller line is never drawn over.
  assert.equal(marginFor({ held: 200, top: 215, gap: 15, stacked: true }), 0 - 15)
  assert.equal(marginFor({ held: 200, top: 260, gap: 15, stacked: true }), -15)
  assert.equal(marginFor({ held: 200, top: 180, gap: 15, stacked: true }), 20)
  assert.equal(marginFor({ top: 180, gap: 15, stacked: true }), -15)
})
