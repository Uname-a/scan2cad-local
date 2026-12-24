// SPDX-License-Identifier: AGPL-3.0-only
// OK and Preview pressed while faces are still being picked (STUDIO.md W41): the form itself (public/studio/form.js), over a
// stand-in for the page that knows only what the form asks of it.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

class El {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), attrs: {}, dataset: {}, kids: [], parentElement: null, heard: {} })
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v)
  }
  removeAttribute(k) {
    delete this.attrs[k]
  }
  getAttribute(k) {
    return this.attrs[k] ?? null
  }
  get children() {
    return this.kids.filter((k) => k instanceof El)
  }
  get classes() {
    return (this.attrs.class ?? '').split(' ').filter(Boolean)
  }
  get classList() {
    return { contains: (c) => this.classes.includes(c) }
  }
  append(...kids) {
    for (const k of kids) {
      if (k instanceof El) k.parentElement = this
      this.kids.push(k)
    }
  }
  replaceChildren(...kids) {
    this.kids = []
    this.append(...kids)
  }
  remove() {
    if (this.parentElement) this.parentElement.kids = this.parentElement.kids.filter((x) => x !== this)
  }
  addEventListener(what, f) {
    this.heard[what] = f
  }
  focus() {}
  get textContent() {
    return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join('')
  }
  set textContent(text) {
    this.kids = [text]
  }
  all() {
    return this.children.flatMap((k) => [k, ...k.all()])
  }
  matches(one) {
    return one.startsWith('.') ? this.classes.includes(one.slice(1)) : this.tagName === one.toUpperCase()
  }
  querySelectorAll(words) {
    return this.all().filter((k) => words.split(',').some((one) => k.matches(one.trim())))
  }
  querySelector(words) {
    return this.querySelectorAll(words)[0] ?? null
  }
  closest(one) {
    return this.matches(one) ? this : (this.parentElement?.closest(one) ?? null)
  }
}
const was = globalThis.document
globalThis.document = { createElement: (tag) => new El(tag), getElementById: () => null }
after(() => (globalThis.document = was))

const { pickTaken, schemaForm } = await import('../public/studio/form.js')

const face = { oneOf: [{ type: 'integer', minimum: 0, description: 'The face’s index.' }, { type: 'object', title: 'where' }] }
const shell = { type: 'object', required: ['faces', 'thickness'], properties: { faces: { type: 'array', items: { $ref: '#/$defs/face' }, minItems: 1 }, thickness: { type: 'number', description: 'The wall, mm.' } }, $defs: { face } }

/** The form with a pick of faces begun, as the box and the view have it between them. */
function picking(resolve) {
  let asked = null
  const el = new El('div')
  const view = {
    picking: () => Boolean(asked),
    endPick(how) {
      const { got, over } = asked
      asked = null
      over(how === 'done' && got.length ? got : null)
    },
  }
  const form = schemaForm(el, shell, { pick: () => new Promise((over) => (asked = { got: [], over })), resolve, start: { thickness: 2 } })
  el.querySelector('.sf-pick').heard.click()
  return { el, form, view, click: (n) => asked.got.push({ face: n }) }
}
const later = (value) => new Promise((done) => setTimeout(done, 5, value))

test('a field wanted only by another’s choice comes out from under "More" when that is made, and is marked', () => {
  const num = { type: 'number' }
  const schema = { type: 'object', required: ['refs'], properties: { refs: num, type: { type: 'string' }, position: { type: 'object', properties: { x: num } } } }
  const el = new El('div')
  schemaForm(el, schema, { hints: { first: ['refs', 'type'], oneOf: ['position'], oneOfWhen: (v) => v.type === 'loc-position' } })
  const folds = () => el.querySelectorAll('details').filter((d) => /More$|Position/.test(d.querySelector('summary').textContent)).map((d) => Boolean(d.open))
  const star = () => {
    const s = el.querySelector('.sf-asked')
    return s.hidden ?? 'hidden' in s.attrs
  }
  const type = el.querySelectorAll('input')[1]
  assert.deepEqual([folds(), star()], [[false, false], true])
  type.value = 'size-diameter'
  type.heard.input()
  assert.deepEqual([folds(), star()], [[false, false], true])
  type.value = 'loc-position'
  type.heard.input()
  assert.deepEqual([folds(), star()], [[true, true], false])
})

test('what is picked counts when the box is sent with the pick still under way, once the engine has found it', async () => {
  const { form, view, click } = picking((kind, p) => later({ ...p, index: p.face }))
  click(4)
  click(7)
  assert.equal(form.value().faces?.length ?? 0, 0)
  assert.equal(await pickTaken(form, view), true)
  assert.equal(view.picking(), false)
  assert.equal(form.value().faces.length, 2)
  assert.deepEqual(form.problems(), [])
  // Preview, then OK: nothing is under way by then, and nothing is taken twice.
  assert.equal(await pickTaken(form, view), true)
  assert.equal(form.value().faces.length, 2)
})

test('a pick that could not all be taken stops it once, and says so at its field', async () => {
  const { el, form, view, click } = picking((kind, p) => later(p.face === 7 ? null : { ...p, index: p.face }))
  click(4)
  click(7)
  assert.equal(await pickTaken(form, view), false)
  assert.equal(form.value().faces.length, 1)
  assert.match(el.textContent, /That place could not be read/)
  assert.equal(await pickTaken(form, view), true, 'pressed again, it goes with what is there')
})

test('a refusal at a field and one of no field are both said, and what was said at the fields is answered', () => {
  const { el, form } = picking((kind, p) => p)
  const told = form.show([{ text: 'A wall of 2 mm does not fit.' }, { path: 'thickness', text: 'It does not build with this.', bare: true }, { path: 'nowhere.deep', text: 'must be more than 0' }])
  assert.deepEqual(told, ['It does not build with this.'])
  assert.match(el.textContent, /A wall of 2 mm does not fit\./)
  assert.match(el.textContent, /Deep: must be more than 0/)
})

test('nothing picked yet: the pick is over and the box names the field it needs', async () => {
  const { el, form, view } = picking((kind, p) => p)
  assert.equal(await pickTaken(form, view), true)
  form.show(form.problems())
  assert.match(el.textContent, /Needed: Faces/)
})
