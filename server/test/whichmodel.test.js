// SPDX-License-Identifier: AGPL-3.0-only
// Which AI model a run would use, told before it starts (public/whichmodel.js): one that costs money is never picked for the person.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { againFirst } from '../public/whichmodel.js'

test('"Build again with another model" opens on the built-in route while the AI model is off in Settings', () => {
  const usable = ['openrouter', 'ollama', 'lmstudio', 'custom']
  assert.equal(againFirst({ on: true, provider: 'openrouter', usable }), 'openrouter')
  assert.equal(againFirst({ on: false, provider: 'openrouter', usable }), 'none')
  assert.equal(againFirst({ on: true, provider: 'google', usable }), 'none', 'no key for it')
  // Asked for an AI model all the same: the person picks which.
  assert.equal(againFirst({ on: false, provider: 'openrouter', usable, ai: true }), '')
  assert.equal(againFirst({ on: true, provider: 'google', usable, ai: true }), '')
  assert.equal(againFirst({ on: true, provider: 'openrouter', usable, ai: true }), 'openrouter')
})
