// SPDX-License-Identifier: AGPL-3.0-only
// Sizes in millimetres or in inches (public/lengths.js, STUDIO.md W52): what is shown, what is typed, and that what
// is kept stays in millimetres to the last figure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { inches, len, lenAsIs, lenText, placesFor, saySizes, setSizes, sizes, sizesIn, tnu, tu, unitWord } from '../public/lengths.js'
import { num } from '../public/format.js'
import { moveSide } from '../public/boxdrag.js'
import { draggedTo } from '../public/cutmath.js'
import { dragStep, lengthField, lengthHelp, stepInches } from '../public/lengthfield.js'
import { measure } from '../public/measure.js'
import { barFor, boxText } from '../public/scalebar.js'

const inch = sizesIn('in')
const mm = sizesIn('mm')

test('in millimetres every number and text is what it was', () => {
  for (const [v, d] of [[6.35, 2], [6.35, undefined], [0.1, undefined], ['?', undefined], [1234.5, 1]]) assert.equal(mm.num(v, d), num(v, d))
  assert.equal(mm.say('Ø6.35 mm, 12 mm deep'), 'Ø6.35 mm, 12 mm deep')
  assert.equal(mm.words('Deepest, mm'), 'Deepest, mm')
  assert.equal(mm.field(6.35), '6.35')
  assert.equal(lenAsIs(0.123456), 0.123456)
})

test('inches have four places where mm has two or three, and no fewer than two figures', () => {
  assert.equal(inch.num(6.35, 2), '0.2500')
  assert.equal(inch.num(6.35), '0.2500')
  assert.equal(inch.num(110.7, 1), '4.358')
  assert.equal(inch.num(0.1), '0.0039')
  assert.equal(inch.num(0.0123, 4), '0.00048')
  assert.equal(inch.num(0, 2), '0.0000')
  assert.equal(inch.num('?'), '?')
  assert.equal(placesFor(0.25, 5), 5)
  assert.equal(inch.text(6.35, 2), '0.2500 in')
  // 1 in² and 1 in³.
  assert.equal(inch.area(645.16), '1.000')
  assert.equal(inch.volume(16387.064), '1.000')
})

test('a number typed is taken in the unit shown, or in the one written behind it', () => {
  for (const [typed, want] of [['0.25', 6.35], ['0,25', 6.35], ['1/4', 6.35], ['1/4"', 6.35], ['1 1/4', 31.75], ['1-1/4 in', 31.75], ['6.35 mm', 6.35], ['-0.1', -2.54], ['.5', 12.7], ['2 inches', 50.8]]) assert.equal(inch.read(typed), want, typed)
  for (const [typed, want] of [['6.35', 6.35], ['0.25 in', 6.35], ['1/4"', 6.35], ['1 cm', 10], ['5 ft', 1524], ['0.5 feet', 152.4], ['0.02 m', 20]]) assert.equal(mm.read(typed), want, typed)
  for (const typed of ['', 'width / 2', '2 * 3', '5 px', '1/0', null]) assert.equal(inch.read(typed), null, String(typed))
})

test('mm to inches and back is what it was, to a billionth', () => {
  for (const v of [6.35, 0.1, 0.0123, 33.333333, 1234.5678, 1e-6, -7.77]) {
    assert.ok(Math.abs(inch.read(String(v / 25.4)) - v) < 1e-9, String(v))
    assert.ok(Math.abs(inch.read(String(inch.read(String(v)) / 25.4)) - inch.read(String(v))) < 1e-9)
  }
  assert.equal(inch.read('0.1'), 2.54, 'no tail of 2.5399999999999996')
})

test('a finished sentence has its figures turned, and nothing that is no length', () => {
  const want = {
    'Ø6.35 mm': 'Ø0.2500 in',
    '±0.1 mm': '±0.0039 in',
    '5 → 6.35 mm': '0.197 → 0.2500 in',
    '110.7 × 42 × 30 mm': '4.358 × 1.654 × 1.181 in',
    'at (1.0, -2.0, 25.4) mm': 'at (0.039, -0.079, 1.000) in',
    '4 × Ø6.35 mm': '4 × Ø0.2500 in',
    '4 × Ø6.35 in a row, 10 mm apart': '4 × Ø0.2500 in in a row, 0.394 in apart',
    'part 5 mm.stl': 'part 5 mm.stl',
    'M6 × 20 mm': 'M6 × 0.787 in',
    '99.5 % at 45°, 3 faces': '99.5 % at 45°, 3 faces',
    '16.387064 mm³': '0.001000 in³',
    'under 5 mm. Then 2 holes': 'under 0.197 in. Then 2 holes',
  }
  for (const [text, says] of Object.entries(want)) assert.equal(inch.say(text, { bare: true }), says)
  assert.equal(inch.say('“plate 5 mm” is 5 mm thick', { keep: ['plate 5 mm'] }), '“plate 5 mm” is 0.197 in thick')
  // Said twice it stays: there is no mm left in it.
  assert.equal(inch.say(inch.say('R3 mm')), 'R0.118 in')
  const german = sizesIn('in', { decimal: () => ',' })
  assert.equal(german.say('1.234,5 mm'), '48.602 in')
  assert.equal(german.say('0,254 mm'), '0.0100 in')
})

test('the app’s own texts keep their keys and change the unit; a name filled in is left as it is', () => {
  const { t, tn } = inch.texts({ t: (key) => key, tn: (n, one, other) => (n === 1 ? one : other) })
  assert.equal(t('{what}, {mm} mm deep', { what: 'plate 5 mm', mm: inch.num(0.4, 2) }), 'plate 5 mm, 0.0157 in deep')
  assert.equal(t('past ±0.1 mm'), 'past ±0.0039 in')
  assert.equal(tn(2, '{n} face, {area} mm²', '{n} faces, {area} mm²', { area: inch.area(645.16) }), '2 faces, 1.000 in²')
  assert.equal(inch.words('Where (x, y, z mm)'), 'Where (x, y, z in)')
})

/** Enough of an <input> for a length field: its value on its prototype, attributes as strings. */
class Input {
  tagName = 'INPUT'
  #v = ''
  #a
  constructor(type, value, attrs = {}) {
    this.type = type
    this.#v = value
    this.#a = attrs
  }
  get value() {
    return this.#v
  }
  set value(v) {
    this.#v = String(v)
  }
  get valueAsNumber() {
    return Number(this.#v)
  }
  set valueAsNumber(v) {
    this.#v = String(v)
  }
  hasAttribute(k) {
    return k in this.#a
  }
  getAttribute(k) {
    return this.#a[k] ?? null
  }
  setAttribute(k, v) {
    this.#a[k] = String(v)
  }
  style = {}
  offsetWidth = 80
  #heard = {}
  addEventListener(k, fn) {
    this.#heard[k] = fn
  }
  dispatchEvent(e) {
    this.#heard[e.type]?.(e)
  }
  ownerDocument = { getSelection: () => '' }
  setRangeText(s, from) {
    this.#v = this.#v.slice(0, from) + s
  }
  /** Key by key, as the browser does: a number box takes no sign that is of no number. */
  key(keys) {
    for (const data of keys) {
      let kept = true
      this.#heard.beforeinput?.({ data, preventDefault: () => (kept = false) })
      if (kept && (this.type === 'text' || /[\d.]/.test(data))) this.#v += data
    }
  }
  /** What the person sees, and types. */
  get shown() {
    return this.#v
  }
  type_(v) {
    this.#v = v
  }
}

test('a box shows and takes inches, and is in mm to the code; one left alone answers with the very number it was given', () => {
  setSizes('in')
  try {
    assert.equal(inches(), true)
    const el = lengthField(new Input('number', '6.349999999999999', { min: '0.05', max: '100', step: '0.5' }))
    assert.equal(el.shown, '0.2500')
    assert.equal(el.value, '6.349999999999999')
    el.type_('0.3')
    assert.equal(el.value, '7.62')
    assert.equal(el.valueAsNumber, 7.62)
    // Typed back as it stood: the number it was filled with, not that shown.
    el.type_('0.2500')
    assert.equal(el.value, '6.349999999999999')
    el.value = '10.123456'
    assert.equal(el.shown, '0.3986')
    assert.equal(el.value, '10.123456')
    assert.equal(el.min, '0.05')
    assert.ok(Number(el.getAttribute('min')) <= 0.05 / 25.4 && Number(el.getAttribute('max')) >= 100 / 25.4)
    assert.equal(el.getAttribute('step'), '0.02')
    el.value = ''
    assert.equal(el.shown, '')
    assert.ok(Number.isNaN(el.valueAsNumber))
    // 1/8 is an eighth, not eighteen: a text box while it is typed, a number's again once it is left.
    el.key('1/8')
    assert.deepEqual([el.type, el.value], ['text', '3.175'])
    el.dispatchEvent({ type: 'blur' })
    assert.deepEqual([el.type, el.value, el.shown], ['number', '3.175', '0.1250'])
    el.type_('')
    el.key('1/')
    el.dispatchEvent({ type: 'blur' })
    assert.deepEqual([el.type, el.value, el.shown], ['number', '3.175', '0.1250'], 'what is no length leaves it as it was')
    // A formula stays one.
    const f = lengthField(new Input('text', 'width / 2'))
    assert.equal(f.shown, 'width / 2')
    f.type_('1/4')
    assert.equal(f.value, '6.35')
    f.type_('width / 3')
    assert.equal(f.value, 'width / 3')
    // A parameter as the engine writes it, its unit behind it.
    f.value = '10.4 mm'
    assert.equal(f.shown, '0.4094')
    assert.equal(f.value, '10.4 mm')
  } finally {
    setSizes('mm')
  }
  const el = lengthField(new Input('text', '6.35'))
  el.type_('1/4 in')
  assert.equal(el.value, '6.35')
  el.type_('10 / 4')
  assert.equal(el.value, '10 / 4', 'in mm a sum is a sum')
  assert.deepEqual([0.01, 0.05, 0.1, 0.5, 1].map(stepInches), [0.0005, 0.002, 0.005, 0.02, 0.05])
})

test('dragged in a view: to round steps of the unit shown', () => {
  const box = { min: [-10, -20, 0], max: [30, 20, 16] }
  const cut = { axis: 'x', at: 5, flip: false }
  const inch = (mm) => Number((mm / 25.4).toFixed(6))
  assert.equal(dragStep(0.1), 0.1)
  assert.equal(moveSide(box, 0, 'max', 41.234, { step: dragStep(0.1) }).max[0], 41.2)
  setSizes('in')
  try {
    assert.equal(inch(dragStep(0.1)), 0.005)
    assert.equal(inch(moveSide(box, 0, 'max', 41.234, { step: dragStep(0.1) }).max[0]), 1.625)
    const at = inch(draggedTo(cut, 7.32, { min: -10, max: 30, step: dragStep(0.1) }).at)
    assert.equal(at, 0.485)
  } finally {
    setSizes('mm')
  }
})

test('what the engine says of a box: its default in inches too, and whole in mm where a figure’s unit is not plain', () => {
  const plain = 'mm: an edge under this is listed; 0.1 by default.'
  assert.equal(lengthHelp(plain), plain)
  setSizes('in')
  try {
    assert.equal(lengthHelp(plain), 'in: an edge under this is listed; 0.0039 in by default.')
    assert.equal(lengthHelp('The spacing along axis2, mm.'), 'The spacing along axis2, in.')
    assert.equal(lengthHelp('A bore’s diameter, mm; 0 (the default) for none.'), 'A bore’s diameter, in; 0 (the default) for none.')
    assert.equal(lengthHelp('mm either way; 2 % of it, 0.05 at least, by default.'), 'in either way; 2 % of it, 0.0020 in at least, by default.')
    for (const s of ['mm: a step under max(0.1, T/2) is asked about; 0.2 by default', '25.4 for a file in inches read as mm.', 'mm²; 1 by default.']) assert.equal(lengthHelp(s), s)
  } finally {
    setSizes('mm')
  }
})

test('the page’s own places in inches: a measurement, a size, the scale bar', () => {
  setSizes('in')
  try {
    assert.equal(unitWord(), 'in')
    assert.equal(unitWord('mm²'), 'in²')
    assert.equal(unitWord('°'), '°')
    assert.equal(len(6.35, 2), '0.2500')
    assert.equal(lenText(6.35, 2), '0.2500 in')
    assert.equal(tu('Depth {mm} mm', { mm: 1 }), 'Depth 1 in')
    assert.equal(tnu(1, '{n} face, {a} mm²', '{n} faces, {a} mm²', { a: 1 }), '1 face, 1 in²')
    assert.equal(saySizes('5 mm'), '0.197 in')
    assert.equal(sizes().unit, 'in')
    assert.equal(measure('distance', [[0, 0, 0], [6.35, 0, 0]]).text, '0.2500 in')
    assert.equal(measure('distance', [[0, 0, 0], [6.35, 0, 0]]).value, 6.35)
    assert.equal(boxText([25.4, 50.8, 6.35]), '1.0000 × 2.0000 × 0.2500 in')
    const bar = barFor(0.25, 120, 25.4)
    assert.equal(Number((bar.mm / 25.4).toPrecision(1)), 1)
  } finally {
    setSizes('mm')
  }
  assert.equal(measure('distance', [[0, 0, 0], [6.35, 0, 0]]).text, '6.35 mm')
})
