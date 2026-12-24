// SPDX-License-Identifier: AGPL-3.0-only
// An engine answer drawn to be read (STUDIO.md W23): rows as a table, an object
// as names and values with what is inside it folded, its pictures, the engine's
// words for a refusal, and anything else as the text that came. The names are
// the engine's own keys made words, English as it gives them.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { areaNum, inches, len, saySizes, unitWord, volumeNum } from '../lengths.js'
import { labelOf } from './formmodel.js'
import { forPerson, plainly } from './plaintext.js'
import { make, picture } from './shell-ui.js'

/** Rows drawn at most: the rest is said, and copied whole. */
const ROWS = 200
const COLUMNS = 10

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const plain = (v) => v === null || typeof v !== 'object'
const numbers = (v) => Array.isArray(v) && v.length > 0 && v.length <= 4 && v.every((x) => typeof x === 'number')

/** The unit a number's name says, by the engine's own naming: lengths in mm, areas mm², volumes mm³, angles °. */
export function unitOfKey(key) {
  const words = labelOf(String(key)).toLowerCase()
  if (/Pct$|Percent$|^within ?T$/i.test(key)) return '%'
  if (/Deg$|angle$/i.test(key)) return '°'
  if (/(^| )volume$/.test(words)) return 'mm³'
  if (/(^| )area$/.test(words)) return 'mm²'
  if (/Mm$|^rms$/i.test(key) || /(^| )(radius|diameter|length|width|height|depth|thickness|distance|gap|offset|spacing|pitch|wall|rms|sigma|deviation|tolerance|extent|reach|size|centroid|mid|center|centre|origin|min|max|mean)$/.test(words)) return 'mm'
  return ''
}

/** A box, or a span: from its lowest to its highest. */
const isBox = (v) => isObject(v) && v.min !== undefined && v.max !== undefined && Object.keys(v).every((k) => ['min', 'max', 'size'].includes(k))

/** A number to as many digits as a person reads: four figures, never past the thousandth of a large one. */
function numberText(v) {
  if (Number.isInteger(v)) return num(v)
  const size = Math.abs(v)
  return num(+v.toFixed(size >= 100 ? 1 : size >= 10 ? 2 : size >= 0.1 ? 3 : 5))
}

/** A value under its name as it reads: a length, an area or a volume in the unit chosen (lengths.js). */
function shortAs(key, v, unit = unitOfKey(key)) {
  const own = unit === 'mm' ? (x) => len(x, 3) : unit === 'mm²' ? areaNum : unit === 'mm³' ? volumeNum : null
  if (!inches() || !own || !(typeof v === 'number' || numbers(v))) return short(v)
  return Array.isArray(v) ? v.map((x) => own(x)).join(', ') : own(v)
}
function short(v) {
  if (v === null || v === undefined) return '–'
  if (v === true) return t('Yes')
  if (v === false) return t('No')
  if (typeof v === 'number') return numberText(v)
  if (typeof v === 'string') return saySizes(v)
  if (numbers(v)) return v.map(numberText).join(', ')
  if (Array.isArray(v)) return v.every(plain) && v.length <= 8 ? v.map(short).join(', ') : tn(v.length, '{n} item', '{n} items')
  if (v.name !== undefined) return String(v.name)
  // A face or an edge by its number: "plane 4".
  if (Number.isInteger(v.index) && typeof v.kind === 'string') return `${labelOf(v.kind).toLowerCase()} ${v.index}`
  if (isBox(v)) return `${shortAs('min', v.min)} – ${shortAs('max', v.max)}`
  const pairs = Object.entries(v).filter(([, x]) => plain(x) || numbers(x))
  return pairs.slice(0, 4).map(([k, x]) => `${labelOf(k).toLowerCase()} ${shortAs(k, x)}`).join(', ') + (pairs.length > 4 ? ' …' : '')
}
/** Where the object a number stands in says more than its name: a picture's width and height are pixels, a file's size bytes. */
const unitIn = (o, key) => {
  if (typeof o?.mimeType === 'string' && key === 'size') return 'bytes'
  if (/^image\//.test(o?.file?.mimeType ?? '') && (key === 'width' || key === 'height')) return 'px'
  return unitOfKey(key)
}
const withUnit = (key, v, o) => {
  const unit = typeof v === 'number' || numbers(v) ? unitIn(o, key) : ''
  return unit ? `${shortAs(key, v, unit)}${unit === '°' || unit === '%' ? '' : ' '}${unitWord(unit)}` : short(v)
}

/** Whether a list is rows of the same thing. */
const alike = (v) => Array.isArray(v) && v.length > 0 && v.every(isObject)

function table(rows, name) {
  const seen = new Map()
  for (const r of rows.slice(0, ROWS)) for (const [k, v] of Object.entries(r)) if (v !== null && v !== undefined) seen.set(k, (seen.get(k) ?? 0) + 1)
  // Said by most rows first, then in the order they came; what a cell cannot say is left to the copy.
  const keys = [...seen.keys()]
  const columns = keys.length > COLUMNS ? keys.filter((k) => k === 'id' || k === 'name' || seen.get(k) * 2 >= Math.min(rows.length, ROWS)).slice(0, COLUMNS) : keys
  const head = make('tr', {}, ...columns.map((k) => {
    const v = rows.find((r) => r[k] !== null && r[k] !== undefined)?.[k]
    const unit = typeof v === 'number' || numbers(v) ? unitOfKey(k) : ''
    return make('th', { scope: 'col', class: typeof v === 'number' ? 'n' : null, text: unit ? `${labelOf(k)}, ${unitWord(unit)}` : labelOf(k) })
  }))
  const body = rows.slice(0, ROWS).map((r) => make('tr', {}, ...columns.map((k) => make('td', { class: typeof r[k] === 'number' ? 'n' : numbers(r[k]) || isBox(r[k]) ? 'line' : null, text: r[k] === undefined ? '' : shortAs(k, r[k]), title: isObject(r[k]) || Array.isArray(r[k]) ? JSON.stringify(r[k]).slice(0, 400) : null }))))
  const said = [rows.length > ROWS ? t('The first {shown} of {n} rows', { shown: ROWS, n: num(rows.length) }) : tn(rows.length, '{n} row', '{n} rows'), ...(columns.length < keys.length ? [t('{n} more columns in the copy', { n: keys.length - columns.length })] : [])].join(' · ')
  return make('div', { class: 'an-table' }, make('div', { class: 'an-scroll', tabindex: '0', role: 'group', 'aria-label': name }, make('table', {}, make('thead', {}, head), make('tbody', {}, ...body))), make('div', { class: 'dim small', text: said }))
}

/** One value under a name of its own: a table, a list, or an object's own values. */
function part(key, v, depth) {
  const name = labelOf(key)
  // One row is read across no better than down.
  if (alike(v) && v.length === 1) return part(key, v[0], depth)
  const inside = alike(v) ? table(v, name) : Array.isArray(v) ? list(v) : pairs(v, depth + 1)
  const n = Array.isArray(v) ? v.length : 0
  return make('details', { class: 'an-part', open: depth === 0 && (!Array.isArray(v) || n <= 40) }, make('summary', { text: n ? `${name} (${num(n)})` : name }), inside)
}

const list = (v) => make('ul', { class: 'an-list' }, ...v.slice(0, ROWS).map((x) => make('li', { text: short(x) })))

/** An object: what is said in a word first, then what is inside it. */
function pairs(o, depth = 0) {
  const flat = []
  const deep = []
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || (Array.isArray(v) && !v.length)) continue
    const inLine = plain(v) || numbers(v) || (Array.isArray(v) && v.every((x) => typeof x === 'number') && v.length <= 8)
    ;(inLine ? flat : deep).push([k, v])
  }
  const box = make('div', { class: 'an-pairs' })
  if (flat.length) {
    const dl = make('dl', {})
    for (const [k, v] of flat) dl.append(make('dt', { text: labelOf(k) }), make('dd', { text: withUnit(k, v, o) }))
    box.append(dl)
  }
  for (const [k, v] of deep) box.append(depth > 6 ? make('p', { text: `${labelOf(k)}: ${short(v)}` }) : part(k, v, depth))
  return box
}

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // No leave to use the clipboard that way: by a selection.
    const area = make('textarea', { class: 'an-off' })
    area.value = text
    button.after(area)
    area.select()
    document.execCommand('copy')
    area.remove()
    button.focus()
  }
  const words = button.querySelector('span')
  words.textContent = t('Copied')
  setTimeout(() => (words.textContent = t('Copy')), 1500)
}

/**
 * An engine answer ({ ok, json, text, images, error }) drawn into el: a table where the JSON is rows, key and value pairs
 * where it is an object, its pictures, the engine's words for a refusal, else the text as it came. What only sends a
 * program on is in the copy alone (plaintext.js forPerson). leave: names drawn elsewhere, which only the copy has here.
 * lead: what the answer comes to, [{ head, rest }], said first with the rest folded under it; alone: with the rest in the copy only.
 */
export function drawAnswer(el, answer, { title = '', leave = [], lead = [], alone = false } = {}) {
  el.replaceChildren()
  const box = make('div', { class: 'answer' })
  el.append(box)
  if (!answer) return
  if (answer.ok === false) {
    box.append(make('p', { class: 'an-bad', role: 'alert', text: saySizes(plainly(answer.error)) || t('The engine refused.') }))
    return
  }
  const { json: all, text, images = [] } = answer
  const whole = all !== null && all !== undefined ? JSON.stringify(all, null, 2) : (text ?? '')
  const json = forPerson(leave.length && isObject(all) ? Object.fromEntries(Object.entries(all).filter(([k]) => !leave.includes(k))) : all)
  if (whole) {
    const b = make('button', { class: 'small ghost an-copy', title: t('Copy the whole answer') }, make('span', { text: t('Copy') }))
    b.onclick = () => copy(whole, b)
    box.append(make('div', { class: 'an-head' }, make('strong', { text: t('Answer') }), b))
  }
  for (const x of lead) box.append(make('p', { class: 'an-lead' }, make('strong', { text: x.head }), x.rest ? make('span', { class: 'dim small', text: x.rest }) : null))
  for (const i of images) {
    // Only pictures: the kind goes into an address.
    if (!/^image\/(png|jpeg|webp|gif)$/.test(i.mime ?? '')) continue
    const src = `data:${i.mime};base64,${i.data}`
    const shown = make('img', { src, alt: title ? t('Picture: {title}', { title }) : t('Picture') })
    const large = make('button', { class: 'an-picture', 'aria-expanded': 'false', title: t('Larger or smaller'), click: () => large.setAttribute('aria-expanded', String(box.classList.toggle('large'))) }, shown)
    box.append(large)
  }
  if (lead.length && alone) return
  if (lead.length && isObject(json)) box.append(make('details', { class: 'an-part' }, make('summary', { text: t('Everything the engine answered') }), pairs(json, 1)))
  else if (alike(json) && json.length > 1) box.append(table(json, title))
  else if (Array.isArray(json) && json.length && !alike(json)) box.append(list(json))
  else if (Array.isArray(json) && json.length) box.append(pairs(json[0]))
  else if (isObject(json) && Object.keys(json).length) {
    // An answer that is one list, or one thing, under a name: that is what is drawn.
    const entries = Object.entries(json)
    const only = entries.length === 1 ? entries[0][1] : null
    if (alike(only)) box.append(only.length > 1 ? table(only, labelOf(entries[0][0])) : pairs(only[0]))
    else if (isObject(only)) box.append(pairs(only))
    else box.append(pairs(json))
  } else if (text && !isObject(all)) box.append(make('pre', { class: 'an-text', tabindex: '0', text: saySizes(text) }))
  else if (!images.length) box.append(make('p', { class: 'an-none' }, picture('info', 14), make('span', { text: t('Nothing was found.') })))
}
