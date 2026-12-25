// SPDX-License-Identifier: AGPL-3.0-only
// The boxes a length is typed in, shown in inches (STUDIO.md W52; lengths.js).
//
// A box marked data-mm shows and takes inches, and is millimetres still to the
// code that reads and fills it: its value, valueAsNumber, min, max and step
// are given and set in mm, as they were before there was a choice. So a box
// is brought over by its mark alone. One left as it was filled answers with
// the very number it was filled with, never with that number shown and read
// back. A text beside a box ("mm", its label, its tooltip) follows with it, and
// so does any other element marked data-mm.
//
// In millimetres nothing here is touched, but that a text box also takes a
// length with its unit written behind it.

import { MM_PER_INCH, inches, sizes } from './lengths.js'
import { everyDoc } from './windows.js'

const MARK = '[data-mm]'
const native = (el, key) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), key)
/** A step that reads well in inches: about as long as the one in mm, 1, 2 or 5 at the end. */
export function stepInches(mm) {
  const v = mm / 25.4
  const ten = 10 ** Math.floor(Math.log10(v))
  return Number(([1, 2, 5, 10].reduce((best, k) => (Math.abs(Math.log(v / (k * ten))) < Math.abs(Math.log(v / (best * ten))) ? k : best), 1) * ten).toPrecision(1))
}

/** The step a thing dragged in a view goes by, mm: the one given, or in inches one about as long that reads well there. */
export const dragStep = (mm) => (inches() ? stepInches(mm) * MM_PER_INCH : mm)

/**
 * What the engine says of a box (its schema's own words, in mm), for one that takes inches: "mm; 0.1 by default" is
 * "in; 0.0039 in by default". One with a figure whose unit is not plain stays as the engine has it, mm and all: never
 * "in" beside a number of millimetres.
 */
export function lengthHelp(text) {
  if (!inches() || !text || text.includes('mm²')) return text
  const said = text.replace(/(?<![\w.,/×-])((?:0\.\d+|[1-9]\d*(?:\.\d+)?))(?=(?: at least,?)? by default)/g, '$1 mm')
  const left = said.replace(/\d+(?:\.\d+)?\s?(?:mm|%|°|×|degrees)(?!\w)|(?<!\w)\d+th\b|(?<![\w.])0(?![\w.]*\d)/g, '')
  return /(?<!\w)\d/.test(left) ? text : sizes().words(said)
}

/** The texts of an element that name the unit: those in it, and those a tooltip or a reader has. */
function wordsOf(root) {
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        const text = sizes().words(n.nodeValue)
        if (text !== n.nodeValue) n.nodeValue = text
      } else if (n.nodeType === 1 && !/^(INPUT|SELECT|TEXTAREA|BUTTON|SCRIPT|STYLE)$/.test(n.tagName)) walk(n)
    }
  }
  walk(root)
  attrsOf(root)
}
function attrsOf(el) {
  for (const a of ['title', 'aria-label', 'placeholder']) {
    // data-said: a title that is in its unit already, or names both.
    if (a === 'title' && el.hasAttribute('data-said')) continue
    const was = el.getAttribute(a)
    if (!was) continue
    const mm = a === 'placeholder' && /^-?\d+(\.\d+)?$/.test(was.trim()) ? sizes().field(Number(was)) : sizes().words(was)
    if (mm !== was) el.setAttribute(a, mm)
  }
}

const done = new WeakSet()

/** Make a box one of lengths: an <input> of type number or text, holding mm now. */
export function lengthField(el) {
  if (done.has(el)) return el
  const own = sizes()
  const isText = el.type === 'text'
  if (!own.inches && !isText) return el
  done.add(el)
  const value = native(el, 'value')
  /** What it was last filled with, and how that is shown. */
  let given = value.get.call(el)
  /** A number, and one with its unit behind it (the engine writes a parameter "10.4 mm"); a formula as it is. */
  const shownAs = (mm) => {
    if (/^\s*-?(\d+\.?\d*|\.\d+)(e-?\d+)?\s*$/i.test(mm)) return own.field(Number(mm))
    const typed = own.typed(mm)
    return typed?.own ? own.field(typed.mm) : mm
  }
  const put = (mm) => {
    given = mm === null || mm === undefined ? '' : String(mm)
    const text = own.inches ? shownAs(given) : given
    if (value.get.call(el) !== text) value.set.call(el, text)
    shown = value.get.call(el)
  }
  let shown = given
  const read = () => {
    const now = value.get.call(el)
    if (now === shown) return given
    const typed = own.typed(now)
    // Half a fraction in a number's box (fractions): the box is as it was.
    if (!typed && !isText && now.trim()) return given
    // A formula, a name, a fraction in mm: for who asked, as it was typed.
    if (!typed || (!own.inches && !typed.own)) return now
    return String(typed.mm)
  }
  Object.defineProperty(el, 'value', { configurable: true, enumerable: true, get: read, set: put })
  if (!own.inches) return el
  Object.defineProperty(el, 'valueAsNumber', { configurable: true, enumerable: true, get: () => (read().trim() === '' ? NaN : Number(read())), set: (v) => { put(Number.isFinite(v) ? v : '') } })
  const limits = {}
  const lay = () => {
    const step = Number(limits.step) > 0 ? stepInches(Number(limits.step)) : null
    if (limits.step !== undefined) el.setAttribute('step', step ?? 'any')
    for (const k of ['min', 'max']) {
      if (limits[k] === undefined || limits[k] === '') continue
      const v = Number(limits[k]) / 25.4
      // The arrows count from the least: on a whole step where that is no more than the limit itself. Outward always,
      // so that a number at the limit is not said to be past it.
      const whole = step ? Math.floor(v / step + 1e-9) * step : 0
      el.setAttribute(k, k === 'min' && step && (whole > 0 || v <= 0) ? Number(whole.toFixed(6)) : (k === 'min' ? Math.floor(v * 1e4) : Math.ceil(v * 1e4)) / 1e4)
    }
  }
  for (const k of ['min', 'max', 'step']) {
    if (el.hasAttribute(k)) limits[k] = el.getAttribute(k)
    Object.defineProperty(el, k, { configurable: true, enumerable: true, get: () => limits[k] ?? '', set: (v) => { limits[k] = String(v); lay() } })
  }
  lay()
  attrsOf(el)
  put(given)
  if (!isText) fractions(el, () => value.get.call(el), () => put(read()))
  return el
}
/**
 * A number box drops the "/" of 1/8, and 18 was taken: from there on it is a text box, until it is left. text(): what stands
 * in it; settle(): that as a number again.
 */
function fractions(el, text, settle) {
  el.addEventListener('beforeinput', (e) => {
    if (el.type !== 'number' || !/[/ "″]/.test(e.data ?? '')) return
    e.preventDefault()
    // A number box does not say where its caret is: all of it is replaced, or its end added to.
    const from = el.ownerDocument.getSelection().toString() === text() ? 0 : text().length
    // As wide as it stands: some pages give a number box a width of its own.
    el.style.width = `${el.offsetWidth}px`
    el.type = 'text'
    el.setRangeText(e.data, from, text().length, 'end')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  el.addEventListener('blur', () => {
    if (el.type === 'number') return
    settle()
    el.type = 'number'
    el.style.width = ''
  })
}

function bring(el) {
  if (el.tagName !== 'INPUT') return sizes().inches ? wordsOf(el) : undefined
  // Its label's words, once: what is under it in small letters too.
  const label = el.closest('label')
  if (sizes().inches && !done.has(el) && label && !done.has(label)) (done.add(label), wordsOf(label))
  lengthField(el)
}
/** Every box and text marked under an element. */
export function lengthFields(root) {
  if (root.matches?.(MARK)) bring(root)
  for (const el of root.querySelectorAll(MARK)) bring(el)
}

/** The page's: those it has, and those drawn later, before they are seen. After the page is in its language. */
export function watchLengths() {
  const seen = new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) lengthFields(n)
  })
  everyDoc((d) => {
    lengthFields(d.body)
    seen.observe(d.body, { childList: true, subtree: true })
  })
}
