// SPDX-License-Identifier: AGPL-3.0-only
// What a box of Studio tries on the part and takes back (public/studio/tries.js, PARITY.md X24).
import { test } from 'node:test'
import assert from 'node:assert/strict'

// The session reads its part from the page's address as it loads.
globalThis.location ??= { hash: '#job=j1' }
const { session } = await import('../public/studio/session.js')
const { tries } = await import('../public/studio/tries.js')

/** An engine of features that are names, each call answered when the test lets it: let(n) answers n of them. */
function bench() {
  let stack = []
  const waiting = []
  const count = () => (session.state = { steps: stack.length, bodies: [] })
  count()
  const doings = {
    history_checkpoint: () => ({ checkpoint: `at ${stack.length}` }),
    history_restore: ({ checkpoint }) => ((stack = stack.slice(0, Number(checkpoint.slice(3)))), {}),
    add: ({ name }) => (stack.push(name), { id: stack.length }),
  }
  const settled = () => new Promise((r) => setImmediate(r))
  const shapes = []
  const said = { textContent: '' }
  const host = { said: '', say: (text) => (host.said = text), sync: () => {}, shape: async () => shapes.push([...stack]) }
  const call = (tool, args) => new Promise((r) => waiting.push(() => (r(tool === 'add' && out.answer ? { ok: false, ...out.answer } : { ok: true, json: doings[tool](args) }), count())))
  const own = tries(host, said, { call, leave: () => {} })
  const adding = (...names) => async (by) => {
    for (const name of names) await by('add', { name })
    return { stands: true, text: names.join(' ') }
  }
  const out = {
    call, answer: null, ...own, host, said, shapes, adding,
    stack: () => stack,
    waiting,
    async let(n = 1e3) {
      for (await settled(); n-- > 0 && waiting.length; await settled()) waiting.shift()()
    },
  }
  return out
}

test('left in the middle, what was made is undone and the rest is not made', async () => {
  const b = bench()
  b.run(b.adding('a', 'b', 'c', 'd'))
  await b.let(3)
  assert.deepEqual(b.stack(), ['a', 'b'])
  assert.ok(!b.form.ready())
  const left = b.form.undo()
  await b.let()
  assert.equal(await left, true)
  assert.deepEqual(b.stack(), [])
  assert.equal(b.host.said, '')
  // The view never showed any of it.
  assert.deepEqual(b.shapes, [])
})

test('left in one long call, that is stopped where the box asks for it; with nothing under way nothing is', async () => {
  const b = bench()
  let stops = 0
  const long = tries(b.host, b.said, { call: b.call, leave: () => {}, stop: async () => (stops++, session.stops++) })
  await long.form.undo()
  assert.equal(stops, 0)
  long.run(b.adding('a', 'b'))
  await b.let(1)
  const left = long.form.undo()
  await b.let()
  await left
  assert.deepEqual([stops, b.stack(), b.host.said, b.shapes], [1, [], '', []])
})

test('what the view shows of a try before is taken out of it when a second is left', async () => {
  const b = bench()
  b.run(b.adding('a', 'b'))
  await b.let()
  assert.ok(b.form.ready())
  assert.deepEqual(b.shapes, [['a', 'b']])
  b.run(b.adding('c', 'd', 'e'))
  await b.let(3)
  assert.deepEqual(b.stack(), ['c'])
  const left = b.form.undo()
  await b.let()
  await left
  assert.deepEqual([b.stack(), b.shapes.at(-1), b.shapes.length], [[], [], 2])
  assert.ok(!b.form.ready())
})

test('asked for otherwise meanwhile, the last asked for stands; pressed twice, the first goes on', async () => {
  const b = bench()
  b.run(b.adding('a', 'b', 'c'), { last: true })
  await b.let(2)
  b.run(b.adding('x'), { last: true })
  b.run(b.adding('y', 'z'), { last: true })
  await b.let()
  assert.deepEqual([b.stack(), b.said.textContent, b.shapes], [['y', 'z'], 'y z', [['y', 'z']]])
  assert.ok(b.form.ready())
  assert.deepEqual(await b.form.make(), { ok: true, json: null, from: 0 })
  b.run(b.adding('p', 'q'))
  await b.let(2)
  b.run(b.adding('r'))
  await b.let()
  assert.deepEqual(b.stack(), ['p', 'q'])
})

test('stopped, in a call or between two, nothing of it is tried on and nothing is left', async () => {
  const b = bench()
  const asked = []
  // As closing.js does: refused, tried again otherwise.
  const again = async (by) => {
    for (const name of ['a', 'b', 'b2', 'b3']) (asked.push(name), await by('add', { name }))
    return { stands: true, text: 'made' }
  }
  b.run(again)
  await b.let(2)
  session.stops++
  await b.let()
  assert.deepEqual([b.stack(), asked, b.host.said, b.said.textContent, b.form.ready()], [[], ['a', 'b'], 'Stopped.', '', false])
  // The call itself answers that it was stopped, or that the engine was lost: no more calls, and for a new engine no way back.
  for (const [answer, words] of [[{ stopped: true, error: 'Cancelled' }, 'Stopped.'], [{ lost: true, error: 'It did not answer.' }, 'It did not answer.']]) {
    b.answer = answer
    asked.length = 0
    b.run(again)
    await b.let()
    assert.deepEqual([b.stack(), asked, b.host.said, b.form.ready()], [[], ['a'], words, false])
    b.answer = null
  }
  b.run(b.adding('c'))
  await b.let()
  assert.deepEqual([b.stack(), b.host.said], [['c'], ''])
})

test('undone in the window’s head under the box, there is nothing to keep, and redone there is', async () => {
  const b = bench()
  b.run(b.adding('a', 'b'))
  await b.let()
  session.state = { steps: 0, bodies: [] }
  assert.deepEqual([b.form.ready(), b.stands()], [false, false])
  assert.equal((await b.form.make()).from, 0)
  session.state = { steps: 2, bodies: [] }
  assert.ok(b.form.ready())
})

test('nothing tried on, what is kept is no step of its own: those before are not made one with it', async () => {
  const b = bench()
  b.run(b.adding('a', 'b', 'c'))
  await b.let()
  // A box opened on the part as it stands now, and OK pressed.
  const again = tries(b.host, b.said, { call: () => assert.fail('nothing is asked'), leave: () => {} })
  assert.deepEqual(await again.form.make(), { ok: true, json: null, from: 3 })
})

test('one that does not stand, or is refused, leaves nothing and says why', async () => {
  const b = bench()
  b.run(async (by) => (await by('add', { name: 'a' }), { stands: false, text: 'no opening' }))
  await b.let()
  assert.deepEqual([b.stack(), b.said.textContent, b.host.said, b.form.ready()], [[], 'no opening', '', false])
  b.run(async (by) => { await by('add', { name: 'a' }); throw new Error('no answer') })
  await b.let()
  assert.deepEqual([b.stack(), b.said.textContent, b.host.said, b.form.ready()], [[], '', 'no answer', false])
})
