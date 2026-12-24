// SPDX-License-Identifier: AGPL-3.0-only
// The 3D view's place held while a change to a part is tried or made (public/headroom.js; STUDIO.md W47).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdOn } from '../public/headroom.js'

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
