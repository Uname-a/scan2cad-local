// SPDX-License-Identifier: AGPL-3.0-only
// What the pages say of the person's own AI apps (public/ownagents.js) and of
// a part one of them has (public/app/ownagent.js's words are read in the
// browser; here the rows'): every state has words and the right buttons.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anyReady, rowSays } from '../public/ownagents.js'

const row = (more = {}) => ({ id: 'claude-code', name: 'Claude Code', found: true, entry: 'yes', ready: true, ...more })

test('each state of an agent has its words and its buttons', () => {
  const says = (more) => rowSays(row(more))
  assert.deepEqual(says({ found: false }).acts, ['get'])
  assert.deepEqual(says({ entry: 'no' }).acts, ['connect'])
  assert.deepEqual(says({ entry: 'old', at: '/old' }).acts, ['connect', 'disconnect'])
  assert.deepEqual(says({ entry: 'other', at: 'npx x' }).acts, ['again'], 'another program\'s is never offered to be taken out')
  assert.match(says({}).text, /^Ready/)
  assert.equal(says({}).cls, 'ok')
  // Connected is not Ready: not before it was tried, nor signed out, nor with the app's part of it not starting.
  for (const more of [{ ready: undefined }, { ready: false, needs: 'sign-in' }, { ready: false, needs: 'consent' }, { ready: false, needs: 'server', why: 'gone' }]) {
    assert.doesNotMatch(says(more).text, /^Ready/)
    assert.notEqual(says(more).cls, 'ok')
  }
  assert.match(says({ ready: false, needs: 'server', why: 'gone' }).text, /gone/)
  // Claude Desktop has no command to take it out by.
  assert.deepEqual(rowSays(row({ id: 'claude-desktop', name: 'Claude Desktop' })).acts, ['again'])
  assert.deepEqual([anyReady([row({ entry: 'no' })]), anyReady([row({ entry: 'no' }), row()])], [false, true])
})
