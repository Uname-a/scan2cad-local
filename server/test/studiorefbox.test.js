// SPDX-License-Identifier: AGPL-3.0-only
// The box "On a CAD part or scan" (PARITY.md X9, public/studio/referenceform.js) over stand-ins for the page, the view and
// the session: Cancel while a file is read or the scan is laid, and what it says when the reference is changed beside it.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

class El {
  constructor(tag) {
    Object.assign(this, { tagName: tag, attrs: {}, dataset: {}, kids: [], heard: {}, hidden: false, disabled: false })
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v)
    if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v)
    if (k === 'hidden' || k === 'checked' || k === 'value') this[k] = k === 'value' ? v : true
  }
  append(...kids) {
    this.kids.push(...kids)
    if (this.tagName === 'select') this.value ??= kids[0]?.value
  }
  replaceChildren(...kids) {
    this.kids = kids
  }
  addEventListener(what, f) {
    this.heard[what] = f
  }
  focus() {}
  get options() {
    return this.kids
  }
  get textContent() {
    return this.kids.map((k) => (k instanceof El ? (k.hidden ? '' : k.textContent) : String(k))).join(' ')
  }
  set textContent(text) {
    this.kids = [text]
  }
  all() {
    return this.kids.flatMap((k) => (k instanceof El ? [k, ...k.all()] : []))
  }
}
const was = globalThis.document
globalThis.document = { createElement: (tag) => new El(tag), getElementById: () => null, querySelector: () => null }
after(() => (globalThis.document = was))

// What the box asks of the window, answered by the test: globalThis.refbox.
const FROM = {
  './session.js': ['call', 'on', 'session', 'stop'],
  './reference.js': ['change', 'hold', 'light', 'placeOf', 'referenceAt', 'referenceNow', 'rimOf', 'sendReference', 'takeAway'],
  './view.js': ['endPick', 'pick', 'viewer'],
  './answer.js': ['drawAnswer'],
  './tool-run.js': ['plainly'],
}
const made = Object.fromEntries(Object.entries(FROM).map(([from, names]) => [from, `data:text/javascript,${encodeURIComponent(names.map((n) => (n === 'session' ? 'export const session = globalThis.refbox.session' : `export const ${n} = (...a) => globalThis.refbox.${n}(...a)`)).join('\n'))}`]))
register(`data:text/javascript,${encodeURIComponent(`const made = ${JSON.stringify(made)}
export const resolve = (what, of, next) => (/referenceform\\.js$/.test(of.parentURL ?? '') && made[what] ? { url: made[what], shortCircuit: true } : next(what, of))`)}`)
const nothing = () => {}
globalThis.refbox = { session: {} }
const { referenceForm } = await import('../public/studio/referenceform.js')

const REF = { name: 'part.step', seq: 1, size: [60, 40, 20], units: null, flat: true, laid: false, pose: null }
const settle = () => new Promise((done) => setTimeout(done, 5))
/** The box open on a part with a reference, or none; its session's calls as they were made. */
function open(t, { reference = null } = {}) {
  const heard = {}
  const calls = []
  const box = globalThis.refbox
  const held = {}
  const waiting = (what, then = nothing) => () => new Promise((done, no) => (calls.push(what), Object.assign(held, { done: () => (then(), done({ laid: { near: 99, within: 98, rms: 0.02 } })), no })))
  Object.assign(box, {
    calls, held, endPick: nothing, pick: async () => null, light: nothing, hold: nothing, rimOf: nothing, placeOf: () => null, referenceAt: nothing, drawAnswer: nothing, plainly: (e) => e,
    viewer: () => ({ setMarks: nothing, fit: nothing, showOnly: nothing, holdScan: nothing }),
    on: (event, f) => ((heard[event] = f), () => delete heard[event]),
    referenceNow: () => box.session.state.reference,
    call: async (tool, args) => (calls.push(tool), tool === 'history_checkpoint' ? { ok: true, json: { checkpoint: `c${box.session.state.steps}` } } : (Object.assign(box.session.state, { steps: Number(args.checkpoint.slice(1)), reference }), { ok: true })),
    stop: async () => (calls.push('stop'), held.stop?.()),
    sendReference: waiting('send', () => Object.assign(box.session.state, { steps: 1, seq: 2, reference: REF })),
    change: waiting('lay', () => Object.assign(box.session.state, { steps: box.session.state.steps + 1, seq: 3 })),
    takeAway: async () => nothing(),
  })
  Object.assign(box.session, { T: 0.1, state: { steps: 0, seq: 1, features: [], bodies: [], reference, scan: { bounds: { min: [0, 0, 0], max: [60, 40, 20] } } } })
  const el = new El('div')
  const said = []
  const form = referenceForm(el, { say: (text) => text && said.push(text), sync: nothing, picked: nothing, shape: async () => {}, preset: {} })
  t.after(() => form.dispose())
  const button = (text) => el.all().find((x) => x.tagName === 'button' && x.textContent === text)
  return { el, form, box, calls, held, said, heard, press: (text) => button(text).heard.click(), change: (state) => (Object.assign(box.session.state, state), heard.state()), file: () => el.all().find((x) => x.attrs.type === 'file') }
}

test('Cancel while a file is read: stopped and waited for, and one that came in all the same is taken back', async (t) => {
  for (const came of [false, true]) {
    const b = open(t)
    b.file().files = [{ name: 'part.step' }]
    b.file().onchange()
    await settle()
    assert.equal(b.calls.at(-1), 'send')
    let over = false
    const undone = b.form.undo().then(() => (over = true))
    await settle()
    assert.deepEqual([b.calls.at(-1), over], ['stop', false], 'not closed over a file still on its way')
    if (came) b.held.done()
    else b.held.no(new Error('Stopped.'))
    await undone
    assert.deepEqual([b.calls.at(-1), b.box.session.state.steps, b.box.session.state.reference], [came ? 'history_restore' : 'stop', 0, null])
    assert.deepEqual(b.said, [], 'nothing said in a box that is gone')
  }
})

test('Cancel while the scan is laid stops it', async (t) => {
  const b = open(t, { reference: REF })
  b.held.stop = () => b.held.no(new Error('Stopped.'))
  b.press('Best fit')
  await settle()
  assert.equal(b.calls.at(-1), 'lay')
  await b.form.undo()
  assert.deepEqual(b.calls.slice(-2), ['lay', 'stop'])
})

test('what moves changed: back to where it was first, then laid the other way', async (t) => {
  const b = open(t, { reference: REF })
  b.press('Best fit')
  await settle()
  b.held.done()
  await settle()
  const moves = b.el.all().find((x) => x.attrs.id === 'rf-moves')
  moves.value = 'reference'
  moves.onchange()
  assert.equal(moves.disabled, true, 'nothing else is begun meanwhile')
  await settle()
  assert.deepEqual(b.calls.filter((c) => !/checkpoint/.test(c)), ['lay', 'history_restore', 'lay'])
  b.held.done()
  await settle()
  assert.equal(moves.disabled, false)
})

test('undone or taken away beside it, the box says what is there now', async (t) => {
  const b = open(t, { reference: REF })
  assert.match(b.el.textContent, /Nothing is moved yet/)
  b.press('Best fit')
  await settle()
  b.held.done()
  await settle()
  assert.match(b.el.textContent, /98.*of the scan lies within/)
  b.change({ steps: 0, seq: 4 })
  assert.match(b.el.textContent, /Nothing is moved yet/)
  assert.doesNotMatch(b.el.textContent, /lies within/)
  b.change({ seq: 5, reference: { ...REF, laid: true } })
  assert.match(b.el.textContent, /The scan lies on it as it was laid/)
  b.change({ seq: 6, reference: null })
  assert.match(b.el.textContent, /Choose a file/)
  assert.doesNotMatch(b.el.textContent, /Best fit|lies on it/)
})
