// SPDX-License-Identifier: AGPL-3.0-only
// The cover over the 3D view (app/cover.js): up while the part picked loads, never left up after.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadCover } from '../public/app/cover.js'

/** A cover with a clock of its own: tick() lets the wait run out. */
function made() {
  const seen = { up: null }
  let due = new Map()
  let n = 0
  const cover = loadCover({
    show: (what) => (seen.up = what),
    hide: () => (seen.up = null),
    later: (fn) => (due.set(++n, fn), n),
    stop: (id) => due.delete(id),
  })
  const tick = () => {
    const now = due
    due = new Map()
    for (const fn of now.values()) fn()
  }
  return { cover, seen, tick }
}

test('a load over within a moment shows no cover', () => {
  const { cover, seen, tick } = made()
  cover.start('a', 'A')()
  tick()
  assert.equal(seen.up, null)
})

test('a longer load shows it, and takes it away when it ends', () => {
  const { cover, seen, tick } = made()
  const end = cover.start('a', 'A')
  tick()
  assert.equal(seen.up, 'A')
  end()
  assert.equal(seen.up, null)
})

test('the same part drawn again while it loads, that second call ending at once: the cover goes with the first', () => {
  const { cover, seen, tick } = made()
  const first = cover.start('a', 'A')
  const second = cover.start('a', 'A')
  second()
  tick()
  assert.equal(seen.up, 'A', 'still loading')
  first()
  assert.equal(seen.up, null)
  tick()
  assert.equal(seen.up, null, 'and nothing puts it up again')
})

test('a part passed over neither puts its picture over the next one nor takes the next one’s cover away', () => {
  const { cover, seen, tick } = made()
  const a = cover.start('a', 'A')
  cover.start('b', 'B')()
  tick()
  assert.equal(seen.up, null, 'the next part is there already')
  const c = cover.start('c', 'C')
  tick()
  a()
  assert.equal(seen.up, 'C')
  c()
  assert.equal(seen.up, null)
})

test('a part with nothing to load picked while another loads: no cover over it', () => {
  const { cover, seen, tick } = made()
  const a = cover.start('a', 'A')
  tick()
  cover.pick('b')
  assert.equal(seen.up, null)
  tick()
  a()
  assert.equal(seen.up, null)
})

test('ended twice counts once', () => {
  const { cover, seen, tick } = made()
  const first = cover.start('a', 'A')
  const second = cover.start('a', 'A')
  first()
  first()
  tick()
  assert.equal(seen.up, 'A')
  second()
  assert.equal(seen.up, null)
})
