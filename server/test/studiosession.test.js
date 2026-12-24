// SPDX-License-Identifier: AGPL-3.0-only
// What Studio's window makes of the end of its session (public/studio/session.js): Discard is no loss, whatever a call
// still under way answers; an end from elsewhere is one.
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.location ??= { hash: '#job=j1' }
const { beat, call, discard, joinSteps, on, redo, session, undo } = await import('../public/studio/session.js')

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ENDED = () => json({ error: 'This part is not open in Studio any more.', code: 'ended' }, 409)
const ends = []
on('ended', (e) => ends.push(e.how ?? e.code))
/** The page as it is with a part open; answers: what each action of the service answers. */
function open(answers) {
  ends.length = 0
  Object.assign(session, { state: { features: [] }, ended: null, busy: false })
  globalThis.fetch = async (path, { body }) => {
    const { action, tool } = JSON.parse(body)
    return answers[action ?? tool]()
  }
}

test('a call that Discard cuts short answers before it: the session is discarded, not lost', async () => {
  let cut
  let done
  open({ reverse_body_compare: () => new Promise((r) => (cut = () => r(ENDED()))), discard: () => new Promise((r) => (done = () => r(json({ ok: true })))) })
  const compare = call('reverse_body_compare', {}, { quiet: true }).catch((e) => e.code)
  const over = discard()
  cut()
  assert.equal(await compare, 'ended')
  assert.deepEqual(ends, [])
  done()
  await over
  assert.deepEqual(ends, ['discarded'])
})

test('a discard that nothing answers: an end heard meanwhile is said then; without one the session goes on', async () => {
  open({ beat: ENDED, discard: () => Promise.reject(new TypeError('no answer')) })
  const over = discard().catch((e) => e.code)
  await beat()
  assert.equal(await over, 'offline')
  assert.deepEqual(ends, ['ended'])
  open({ discard: () => Promise.reject(new TypeError('no answer')) })
  await assert.rejects(discard(), (e) => e.code === 'offline')
  assert.deepEqual([ends, session.ended], [[], null])
})

test('an end from elsewhere is a loss', async () => {
  open({ beat: ENDED })
  assert.equal(await beat(), false)
  assert.deepEqual(ends, ['ended'])
})

test('the steps of one tool go back at one press, though the engine does not tell every time that there is one to undo', async () => {
  const state = (steps, more = {}) => ({ steps, seq: 1, canUndo: false, canRedo: false, features: [], parameters: [], bodies: [], elements: [], dimensions: [], sections: [], scan: null, ...more })
  let steps = 9
  let asked = 0
  open({
    undo: () => (asked++, steps ? json({ state: state(--steps) }) : json({ error: 'There is nothing to undo.', code: 'refused' }, 409)),
    redo: () => json({ state: state(++steps) }),
  })
  session.state = state(9)
  joinSteps(4, 9)
  await undo()
  assert.deepEqual([steps, asked], [4, 5])
  await redo()
  assert.equal(steps, 9)
  // None joined: one step.
  steps = 12
  session.state = state(12)
  await undo()
  assert.equal(steps, 11)
  // A history that reaches less far back than the steps: what could be undone is, with no error.
  steps = 2
  asked = 0
  joinSteps(0, 9)
  session.state = state(9)
  globalThis.fetch = async () => (asked++ < 2 ? json({ state: state(9 - asked) }) : json({ error: 'There is nothing to undo.', code: 'refused' }, 409))
  await undo()
  assert.deepEqual([asked, session.state.steps], [3, 7])
})
