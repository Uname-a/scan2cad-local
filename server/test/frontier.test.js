// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The frontier models suggested in Settings and the setup: matched in what a provider lists, small variants left out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frontierOf, frontierFirst } from '../public/frontier.js'

test('frontier models are found in a listing and put first, small variants not', () => {
  const listed = [
    { id: 'openai/gpt-4o' },
    { id: 'sol/6.1-sol-mini' },
    { id: 'anthropic/claude-fable-5.2' },
    { id: 'sol/6.1-sol' },
    { id: 'anthropic/claude-opus-5.5' },
    { id: 'google/gemini-flash', name: 'Flash' },
    { id: 'openai/gpt-6.1-sol:batch', name: 'OpenAI: GPT-6.1 Sol (batch)' },
  ]
  assert.equal(frontierOf({ id: 'sol/6.1-sol-mini' }), undefined)
  assert.equal(frontierOf({ id: 'claude-opus-5-5' }).label, 'Claude Opus 5.5')
  assert.equal(frontierOf({ id: 'claude-opus-5-50' }), undefined)
  const { suggested, rest } = frontierFirst(listed)
  assert.deepEqual(suggested.map((m) => m.id), ['anthropic/claude-opus-5.5', 'sol/6.1-sol', 'anthropic/claude-fable-5.2'])
  assert.deepEqual(rest.map((m) => m.id), ['openai/gpt-4o', 'sol/6.1-sol-mini', 'google/gemini-flash', 'openai/gpt-6.1-sol:batch'])
})
