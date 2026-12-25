// SPDX-License-Identifier: AGPL-3.0-only
// Studio's form on the page (STUDIO.md W21): the fields formmodel.js reads out
// of a JSON Schema, drawn into an element and read back. What it holds is one
// plain object (formmodel.js says its shape), changed as the person types; a
// part of the form is drawn again only where its shape changes (another kind
// of extent, a row more). Labels and help are the engine's own words, English
// as it gives them; the form's own words go through t().

import { icon } from '../icons.js'
import { t, tn } from '../i18n.js'
import { lengthHelp } from '../lengthfield.js'
import { inches, lenAsIs, saySizes, sizes, unitWord } from '../lengths.js'
import { find } from '../windows.js'
import { EXTRA, GIVEN, Kept, changesOf, fieldRaw, fieldsOf, isLength, labelOf, pickedValue, problemsOf, rawOf, same, shortPick, startField, startOf, startVariant, valueOf } from './formmodel.js'
import { longText } from './longtext.js'
import { shortHelp } from './plaintext.js'
import { putRight, slipsOf } from './slips.js'

let forms = 0

const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v
    else el.setAttribute(k === 'className' ? 'class' : k, v)
  }
  el.append(...kids.filter((x) => x !== null && x !== undefined))
  return el
}

/** What a shape of a union is called where the engine has no name for it. */
const wordOf = (word) =>
  ({ number: t('A number'), text: t('Text'), list: t('A list'), json: t('Written out (JSON)'), fields: t('Fields'), planes: t('XY, YZ or XZ'), on: t('On'), off: t('Off') })[word] ?? ''

/** A problem as a sentence. One that came with its own words (the engine's) keeps them. */
export function problemText(p, unit) {
  if (p.text) return saySizes(p.text)
  const limit = (v) => (unit === 'mm' ? lenAsIs(v) : v)
  switch (p.why) {
    case 'needed':
      return t('Needed')
    case 'number':
      return t('Not a number')
    case 'whole':
      return t('A whole number is needed')
    case 'min':
      return t('At least {min}', { min: limit(p.min) })
    case 'max':
      return t('At most {max}', { max: limit(p.max) })
    case 'over':
      return t('More than {min}', { min: limit(p.min) })
    case 'under':
      return t('Less than {max}', { max: limit(p.max) })
    case 'json':
      return t('Not valid JSON')
    case 'object':
      return t('JSON in braces is needed: {example}', { example: '{ … }' })
    case 'pick':
      return t('Pick it in the view, or give its number')
    case 'rows':
      return tn(p.min, 'At least {n} is needed', 'At least {n} are needed')
    case 'most':
      return tn(p.max, 'At most {n} is taken', 'At most {n} are taken')
    default:
      return String(p.why ?? '')
  }
}

function pickText(kind, value) {
  const s = shortPick(kind, value)
  if (s.at && inches()) s.at = s.at.split(', ').map((v) => sizes().field(v)).join(', ')
  if (s.what === 'face') return t('Face {n}', { n: s.n })
  if (s.what === 'edge') return t('Edge {n}', { n: s.n })
  if (s.what === 'edgeNear') return t('Edge near {at}', { at: s.at })
  if (s.what === 'faceAt') return t('Face at {at}', { at: s.at })
  return kind === 'edge' ? t('Edges by a query') : t('Faces by a query')
}

/** mm or degrees, by what the rest of the box says: taken as the engine has it, in mm, whatever unit is shown. */
const EITHER = new Set(['step', 'nominal', 'min', 'max', 'plus', 'minus'])
const inUnit = (f, text) => (text && (isLength(f, f.label) || ['group', 'list', 'either', 'pick'].includes(f.kind)) ? lengthHelp(text) : text || undefined)
/** What is said of a field, in a tooltip and to a screen reader: the app's own words, else the engine's first sentence; a length's in the unit it is typed in. */
const helpOf = (f) => inUnit(f, f.said ?? shortHelp(f.help))
/** Its tooltip is in its unit already: lengthfield.js leaves it. */
const said = (f) => (inches() && (f.said ?? f.help) ? { 'data-said': '' } : {})

/**
 * The form of a schema drawn into el.
 * opts: { value: the fields of a feature being edited, start: fields given beforehand to something new, hints (formmodel's, and
 *   first: [keys] shown first in that order, the others under "More"; oneOfWhen(value): whether one of oneOf is wanted now;
 *   choose: { label, of: [{ key, label, without: [keys] }] }: fields of which it has but one, chosen by its word; without: what is not for that one), defs,
 *   lists: { sketches, bodies, features, elements, parameters, sections, dimensions } of [{ id, name, kind? }],
 *   pick(kind, { multiple, hint }) → Promise (studio/view.js pick; null when given up),
 *   resolve(kind, picked) → Promise: a picked face or edge found on the engine's body (formmodel's pickResolver); null when it is not there,
 *   below: { path: (path) => what stands under that field, the same each time it is drawn; 'walls.*.thickness': a row's }, onChange() }
 * Returns { value(), problems(), show(problems), set(path, v), focus(), dispose(), changes() }.
 */
export function schemaForm(el, schema, opts = {}) {
  const id = `sf${++forms}`
  const { lists = {}, onChange = () => {} } = opts
  const fields = fieldsOf(schema, { ...(opts.defs ? { defs: { ...schema?.$defs, ...opts.defs } } : {}), hints: opts.hints })
  // A value given beforehand goes over the defaults; a feature being edited shows what it has.
  let raw = { ...startOf(fields), ...rawOf(fields, opts.value ?? opts.start ?? {}) }
  const first = opts.value === undefined ? {} : valueOf(fields, rawOf(fields, opts.value))
  /** The fields on the page now: path → { box, put(v), redraw() }. */
  let spots = new Map()
  let picking = null
  /** The last pick, over once what was picked is in its field; false where some of it could not be taken. */
  let taken = Promise.resolve()
  let alive = true
  let count = 0
  const newId = () => `${id}-${++count}`
  // Of the fields the hints choose between, the one shown. The others, and what is not for it, are out of the form; what was in them is put aside.
  const choose = opts.hints?.choose
  let turned = choose && (choose.of.find((x) => raw[x.key]?.length) ?? choose.of[0])
  const aside = {}
  const putAway = () => (choose ? [...choose.of.filter((x) => x !== turned).map((x) => x.key), ...(turned.without ?? [])] : [])
  function turnTo(to) {
    turned = to
    const away = putAway()
    for (const k of away) if (raw[k] !== undefined) (aside[k] = raw[k]), delete raw[k]
    for (const k of Object.keys(aside)) if (!away.includes(k)) (raw[k] ??= aside[k]), delete aside[k]
    // One that always has so many rows has them from the start.
    raw[turned.key] ??= startField(fields.find((f) => f.key === turned.key))
  }
  if (choose) turnTo(turned)

  const root = h('div', { class: 'sform' })
  root.addEventListener('keydown', (e) => {
    // Enter in a field is for the box round the form to take: no form element sends itself.
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault()
  })
  const lines = h('datalist', { id: `${id}-params` })
  for (const p of lists.parameters ?? []) lines.append(h('option', { value: p.name ?? String(p.id) }))

  /** What is folded over a field, and the field itself, opened. */
  const unfold = (box) => {
    for (let d = box?.querySelector('details') ?? box?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true
  }
  /** The field that is wanted only because of another, as the form last stood. */
  let wanted = null
  /** The fields of which one is wanted, as the form stands. */
  const oneOf = () => (choose ? [turned.key] : !opts.hints?.oneOfWhen || opts.hints.oneOfWhen(valueOf(fields, raw)) ? opts.hints?.oneOf : [])

  function changed(path) {
    if (!alive) return
    for (const x of root.querySelectorAll('.sf-righted')) x.remove()
    for (const m of root.querySelectorAll('.sf-asked')) m.hidden = !oneOf()?.length
    // Wanted only since this choice (a position's place): not left folded away under "More".
    const first = opts.hints?.oneOfWhen ? oneOf()?.[0] : null
    if (first && first !== wanted) unfold(spots.get(first)?.box)
    wanted = first
    // What was said of a field, or of what it is part of, no longer stands.
    for (const at of [...spots.keys()]) if (path !== undefined && (at === path || path.startsWith(`${at}.`) || at.startsWith(`${path}.`))) say(at, null)
    onChange()
  }

  // ---- One field

  /** at: { get(), set(raw) } of its raw; bare: no label of its own (a row, a union's shape: the label is over it). */
  function draw(f, at, path, { bare = false, name = f.label, shape = false } = {}) {
    const box = h('div', { class: `sf-field sf-${f.kind}` })
    const spot = {
      box,
      name,
      f,
      put(v) {
        at.set(fieldRaw(f, v))
        spot.redraw()
      },
      redraw() {
        for (const p of [...spots.keys()]) if (p.startsWith(`${path}.`)) spots.delete(p)
        fill()
      },
    }
    // A union's shape stands at the union's own path: the union keeps the place.
    if (!shape) spots.set(path, spot)
    const fill = () => {
      box.replaceChildren()
      const v = at.get()
      if (v instanceof Kept) jsonBox(f, box, at, path, { bare, name })
      else (DRAW[f.kind] ?? jsonBox)(f, box, at, path, { bare, name })
      // What the tool puts under this field, the same each time it is drawn.
      const below = (opts.below?.[path] ?? opts.below?.[path.replace(/\.\d+(?=\.|$)/g, '.*')])?.(path)
      if (below) box.append(below)
    }
    fill()
    return box
  }

  const star = (f) => (f.required || f.asked || (choose && f.path === turned.key) ? h('span', { class: f.required ? 'sf-need' : 'sf-need sf-asked', 'aria-hidden': 'true', hidden: !f.required && !oneOf()?.length }, ' *') : null)
  const labelled = (f, name, forId) => h('label', { for: forId, title: helpOf(f), class: 'sf-label' }, unitWord(name), star(f))
  const common = (f, bare, name) => ({ title: helpOf(f), ...said(f), ...(bare ? { 'aria-label': name } : {}), ...(f.required ? { 'aria-required': 'true' } : {}) })
  const unit = (f) => (f.unit ? h('span', { class: 'sf-unit' }, f.unit === 'mm' ? unitWord() : f.unit) : !inches() ? null : isLength(f) ? h('span', { class: 'sf-unit' }, unitWord()) : ['number', 'expression'].includes(f.kind) && EITHER.has(f.key) ? h('span', { class: 'sf-unit' }, t('mm or °')) : null)
  const line = (box, label, ...kids) => box.append(h('div', { class: label ? 'sf-line' : 'sf-line bare' }, label, h('div', { class: 'sf-cell' }, ...kids)))
  const small = (name, words, onclick) => {
    const b = h('button', { type: 'button', class: 'ghost sf-icon', 'aria-label': words, title: words, onclick })
    b.innerHTML = icon(name, { size: 14 })
    return b
  }

  function typed(f, box, at, path, { bare, name }) {
    const nid = newId()
    const v = at.get()
    const isNumber = f.kind !== 'text'
    const input = h('input', {
      type: 'text',
      id: nid,
      autocomplete: 'off',
      spellcheck: 'false',
      ...(isLength(f, name) ? { 'data-mm': '' } : {}),
      ...(isNumber && f.kind !== 'expression' ? { inputmode: 'decimal' } : {}),
      ...(f.kind === 'expression' && lists.parameters?.length ? { list: lines.id } : {}),
      ...common(f, bare, name),
      placeholder: f.default !== undefined ? String(f.default) : undefined,
      oninput: () => {
        const was = at.get()
        // A formula's last number stays with it: the engine wants one beside it.
        at.set(was !== null && typeof was === 'object' ? { ...was, text: input.value } : input.value)
        changed(path)
      },
    })
    input.value = v !== null && typeof v === 'object' ? (v.text ?? '') : (v ?? '')
    line(box, bare ? null : labelled(f, name, nid), input, unit(f))
  }

  function jsonBox(f, box, at, path, { bare, name }) {
    const nid = newId()
    const v = at.get()
    const label = f.rest ? t('Other fields (JSON)') : name
    const area = h('textarea', {
      id: nid,
      rows: 2,
      spellcheck: 'false',
      class: 'sf-code',
      ...common(f, bare, label),
      placeholder: f.object || f.rest ? '{ }' : 'JSON',
      oninput: () => {
        // A value here only because it fits nothing the schema says stays so: what is written is sent as it is.
        if (v instanceof Kept) at.set(area.value.trim() ? Kept.from(area.value) : undefined)
        else at.set(area.value)
        changed(path)
      },
    })
    area.value = v instanceof Kept ? (v.text ?? JSON.stringify(v.value, null, 1)) : (v ?? '')
    const plane = f.pick === 'plane' ? pickButton(f, at, path, false) : null
    box.append(h('div', { class: 'sf-head' }, bare ? null : labelled(f, label, nid), plane), area)
  }

  function switchBox(f, box, at, path, { bare, name }) {
    const nid = newId()
    const input = h('input', {
      type: 'checkbox',
      id: nid,
      ...common(f, bare, name),
      'aria-required': undefined,
      onchange: () => {
        at.set(input.checked)
        changed(path)
      },
    })
    input.checked = at.get() ?? f.default ?? false
    box.append(h('label', { class: 'check row sf-check', title: helpOf(f) }, input, bare ? t('Yes') : name))
  }

  function choiceBox(f, box, at, path, { bare, name }) {
    if (f.fixed) return
    const list = f.list ? lists[f.list] : undefined
    const nid = newId()
    const v = at.get()
    const pick = f.pick === 'element' ? pickButton(f, at, path, false) : null
    const label = bare ? null : labelled(f, name, nid)
    if (f.list !== undefined && !list) {
      // No list to choose from: its number or its name typed, the coordinate planes offered.
      const offer = f.choices.length ? h('datalist', { id: `${nid}-l` }, ...f.choices.map((c) => h('option', { value: c.value }))) : null
      const input = h('input', { type: 'text', id: nid, autocomplete: 'off', ...(offer ? { list: offer.id } : {}), ...common(f, bare, name), placeholder: t('Number or name'), oninput: () => (at.set(input.value), changed(path)) })
      input.value = v ?? ''
      line(box, label, input, offer, pick)
      return
    }
    const options = [...(list ?? []).map((x) => ({ value: x.id, label: x.name ?? String(x.id), also: x.name })), ...f.choices]
    // By its number or by its name: what was given is what is sent back.
    let now = v === undefined || v === null || v === '' ? -1 : options.findIndex((o) => same(o.value, v))
    if (now < 0 && v !== undefined && v !== null && v !== '') {
      now = options.findIndex((o) => o.also !== undefined && o.also === v)
      if (now >= 0) options[now] = { ...options[now], value: v }
      // A body that went into another is no body now: by the name of the feature that made it.
      else now = options.push({ value: v, label: (f.list && lists.features?.find((x) => x.id === v)?.name) || String(v) }) - 1
    }
    const usual = options.find((o) => f.default !== undefined && same(o.value, f.default))
    const none = usual && !f.required ? t('Usual ({name})', { name: usual.label }) : list && !options.length ? t('None yet') : f.required ? t('Choose…') : '–'
    const select = h('select', {
      id: nid,
      ...common(f, bare, name),
      onchange: () => {
        at.set(select.value === '' ? undefined : options[Number(select.value)].value)
        changed(path)
      },
    })
    select.append(h('option', { value: '' }, none), ...options.map((o, i) => h('option', { value: String(i) }, o.label)))
    select.value = now < 0 ? '' : String(now)
    line(box, label, select, pick)
  }

  /** A face or an edge: what was picked with a button to let it go, else its number typed or a pick. */
  function pickBox(f, box, at, path, { bare, name }) {
    const v = at.get()
    const nid = newId()
    if (v !== undefined && v !== null && typeof v !== 'string') {
      const clear = small('close', t('Clear {name}', { name }), () => {
        at.set(undefined)
        spots.get(path)?.redraw()
        changed(path)
        box.querySelector('button, input')?.focus()
      })
      const chip = h('span', { class: 'sf-chip', id: nid, title: typeof v === 'object' ? JSON.stringify(v) : undefined }, pickText(f.pick, v))
      // A row has its own button to take it away.
      line(box, bare ? null : h('span', { class: 'sf-label', title: helpOf(f) }, name), chip, bare ? null : clear, bare ? null : pickButton(f, at, path, false))
      return
    }
    const input = h('input', { type: 'text', id: nid, autocomplete: 'off', ...common(f, bare, name), placeholder: t('Number'), oninput: () => (at.set(input.value), changed(path)) })
    input.value = v ?? ''
    line(box, bare ? null : labelled(f, name, nid), input, pickButton(f, at, path, false))
  }

  function child(at, key) {
    return {
      get: () => at.get()?.[key],
      set: (v) => {
        const o = at.get() ?? {}
        if (v === undefined) delete o[key]
        else o[key] = v
        at.set(o)
      },
    }
  }

  function groupBody(f, at, path) {
    const shown = f.fields.filter((x) => !x.hidden && !x.fixed)
    const out = []
    const away = path ? [] : putAway()
    for (const x of shown) {
      if (away.includes(x.key)) continue
      if (!path && x.key === turned?.key) out.push(chooser())
      // An element by its number has a name field beside it: a choice from the list covers both.
      const byId = x.key === 'name' && f.fields.find((y) => y.key === 'id' && y.list && lists[y.list])
      if (byId && !at.get()?.name) continue
      out.push(draw(x, child(at, x.key), path ? `${path}.${x.key}` : x.key))
    }
    return out
  }

  /** Which of the fields the hints choose between is shown. */
  function chooser() {
    const nid = newId()
    const select = h('select', { id: nid, onchange: () => {
      turnTo(choose.of[Number(select.value)])
      drawAll()
      changed(turned.key)
      find(`#${CSS.escape(root.querySelector('[data-choose]').id)}`)?.focus()
    } }, ...choose.of.map((x, i) => h('option', { value: String(i) }, x.label)))
    select.dataset.choose = ''
    select.value = String(choose.of.indexOf(turned))
    const box = h('div', { class: 'sf-field sf-choice' })
    line(box, h('label', { for: nid, class: 'sf-label' }, choose.label), select)
    return box
  }

  function groupBox(f, box, at, path, { bare, name }) {
    const kids = groupBody(f, at, path)
    if (bare) {
      box.append(...kids)
      return
    }
    if (f.required) {
      const nid = newId()
      box.append(h('div', { class: 'sf-head' }, h('span', { class: 'sf-label', id: nid, title: helpOf(f) }, name)), h('div', { class: 'sf-in', role: 'group', 'aria-labelledby': nid }, ...kids))
      return
    }
    const v = at.get()
    const open = v !== undefined && v !== null && (v[GIVEN] || Object.keys(v).length > 0 || v[EXTRA] !== undefined)
    box.append(h('details', { class: 'sf-more', open }, h('summary', { title: helpOf(f) }, name, star(f)), h('div', { class: 'sf-in' }, ...kids)))
  }

  function listBox(f, box, at, path, { bare, name }) {
    const nid = newId()
    const label = bare ? null : h('span', { class: 'sf-label', id: nid, title: helpOf(f) }, unitWord(name), star(f))
    const row = (i) => ({
      get: () => at.get()?.[i],
      set: (v) => {
        const a = at.get() ?? []
        a[i] = v
        at.set(a)
      },
    })
    if (f.tuple) {
      const cells = f.tuple.map((axis, i) => {
        const input = h('input', {
          type: 'text',
          'data-mm': isLength(f) ? '' : undefined,
          inputmode: f.item.kind === 'expression' ? undefined : 'decimal',
          autocomplete: 'off',
          'aria-label': `${name} ${axis}`,
          title: helpOf(f),
          ...said(f),
          placeholder: axis,
          ...(f.item.kind === 'expression' && lists.parameters?.length ? { list: lines.id } : {}),
          oninput: () => {
            const a = at.get() ?? []
            // Every place there from the first: a gap in the middle is a place left empty.
            for (let k = 0; k < f.tuple.length; k++) a[k] ??= ''
            const was = a[i]
            a[i] = typeof was === 'object' ? { ...was, text: input.value } : input.value
            at.set(a)
            changed(`${path}.${i}`)
          },
        })
        const v = at.get()?.[i]
        input.value = v !== null && typeof v === 'object' ? (v.text ?? '') : (v ?? '')
        const cell = h('span', { class: 'sf-axis' }, input)
        spots.set(`${path}.${i}`, { box: cell, name: `${name} ${axis}`, put: (n) => (row(i).set(fieldRaw(f.item, n) ?? ''), spots.get(path)?.redraw()), redraw() {} })
        return cell
      })
      const pick = f.pick ? pickButton(f, at, path, false) : null
      if (label || pick) box.append(h('div', { class: 'sf-head' }, label, pick))
      box.append(h('div', { class: 'sf-tuple', role: 'group', ...(bare ? { 'aria-label': name } : { 'aria-labelledby': nid }) }, ...cells, unit(f)))
      return
    }
    const rows = at.get() ?? []
    const locked = f.rows.min === f.rows.max
    const count = f.pick && rows.length ? h('span', { class: 'dim small' }, f.pick === 'edge' ? tn(rows.length, '{n} edge', '{n} edges') : f.pick === 'face' ? tn(rows.length, '{n} face', '{n} faces') : tn(rows.length, '{n} point', '{n} points')) : null
    const again = () => spots.get(path)?.redraw()
    const list = h('div', { class: 'sf-rows', role: 'group', ...(bare ? { 'aria-label': name } : { 'aria-labelledby': nid }) })
    rows.forEach((_, i) => {
      // Always so many rows: each is there for something of its own, which the tool may have a word for.
      const word = locked && opts.hints?.rows?.[f.path]?.[i]
      const rowName = word || `${name} ${i + 1}`
      const remove = small('close', t('Remove row {n}', { n: i + 1 }), () => {
        at.get().splice(i, 1)
        again()
        changed(path)
        ;(list.isConnected ? list : box).querySelector('button')?.focus()
      })
      list.append(h('div', { class: 'sf-row' }, draw(f.item, row(i), `${path}.${i}`, { bare: !word, name: rowName }), locked ? null : remove))
    })
    const add =
      locked && rows.length === f.rows.min
        ? null
        : h('button', {
            type: 'button',
            class: 'small ghost sf-add',
            'aria-label': t('Add to {name}', { name: unitWord(name) }),
            onclick: () => {
              const a = at.get() ?? []
              a.push(startField(f.item))
              at.set(a)
              again()
              changed(path)
              spots.get(`${path}.${a.length - 1}`)?.box.querySelector('input, select, textarea, button')?.focus()
            },
          }, t('Add'))
    if (add && rows.length >= f.rows.max) add.disabled = true
    box.append(h('div', { class: 'sf-head' }, label, count, h('span', { class: 'sf-acts' }, f.pick ? pickButton(f, at, path, true) : null, add)), list)
  }

  function eitherBox(f, box, at, path, { bare, name }) {
    const nid = newId()
    const v = at.get()
    const select = h('select', {
      id: nid,
      ...common(f, bare, name),
      onchange: () => {
        const was = at.get()
        // Going back to a shape finds what was typed in it; one with the same fields takes them over.
        const kept = { ...was?.kept, ...(was ? { [was.variant]: was.raw } : {}) }
        if (select.value === '') at.set(undefined)
        else {
          const i = Number(select.value)
          const next = own(kept, i) ? { variant: i, raw: kept[i] } : startVariant(f, i)
          if (!own(kept, i) && was) carry(f.variants[was.variant].field, was.raw, f.variants[i].field, next)
          next.kept = kept
          at.set(next)
        }
        spots.get(path)?.redraw()
        changed(path)
        find(`#${CSS.escape(box.querySelector('select')?.id ?? '')}`)?.focus()
      },
    })
    if (!f.required || !v) select.append(h('option', { value: '' }, f.required ? t('Choose…') : '–'))
    f.variants.forEach((x, i) => select.append(h('option', { value: String(i) }, x.label || wordOf(x.word))))
    select.value = v ? String(v.variant) : ''
    line(box, bare ? null : labelled(f, name, nid), select, f.pick === 'plane' ? pickButton(f, at, path, false) : null)
    if (!v) return
    const shape = f.variants[v.variant].field
    if (shape.fixed) return
    const inner = { get: () => at.get()?.raw, set: (r) => (at.get().raw = r) }
    const body = draw(shape, inner, path, { bare: true, name, shape: true })
    // One line of its own needs no block round it.
    box.append(h('div', { class: shape.kind === 'group' || shape.kind === 'list' ? 'sf-in' : 'sf-under' }, body))
  }

  const DRAW = { number: typed, integer: typed, text: typed, expression: typed, switch: switchBox, choice: choiceBox, pick: pickBox, group: groupBox, list: listBox, either: eitherBox, json: jsonBox }

  // ---- Picks

  function pickButton(f, at, path, multiple) {
    if (!opts.pick) return null
    const mine = picking?.path === path
    const b = h('button', { type: 'button', class: `small sf-pick${mine ? ' on' : ''}`, 'aria-pressed': String(mine), title: mine ? t('Picking… click in the view, Esc to stop') : t('Pick in the view') }, mine ? t('Picking…') : t('Pick'))
    // Several stand in one box: each says what for.
    b.setAttribute('aria-label', `${b.textContent}: ${f.label}`)
    b.dataset.pick = f.pick
    b.addEventListener('click', () => {
      if (!picking) taken = pickFor(f, at, path, multiple)
    })
    return b
  }

  const drawAgain = (path) => alive && spots.get(path)?.redraw()

  async function pickFor(f, at, path, multiple) {
    if (picking) return
    const turn = (picking = { path })
    drawAgain(path)
    note(path, multiple ? t('Click in the view; Enter when done, Esc to stop') : t('Picking… click in the view, Esc to stop'))
    const kind = f.pick === 'normal' || f.pick === 'plane' ? 'face' : f.pick
    let got = null
    let lost = false
    try {
      got = await opts.pick(kind, { multiple, hint: f.label, wants: f.pick })
      if (got && opts.resolve && (f.pick === 'face' || f.pick === 'edge' || f.pick === 'plane')) {
        const found = await Promise.all((Array.isArray(got) ? got : [got]).map((p) => (p.element === undefined ? opts.resolve(kind, p) : p)))
        // A plane needs no face of the engine's: its point and its direction do.
        const usable = f.pick === 'plane' ? found.map((x, i) => x ?? (Array.isArray(got) ? got[i] : got)) : found.filter(Boolean)
        lost = usable.length < found.length
        got = usable
      }
    } catch (err) {
      got = null
      lost = err?.message || true
    }
    if (picking === turn) picking = null
    if (!alive) return
    const picks = got ? (Array.isArray(got) ? got : [got]) : []
    const values = picks.map((p) => pickedValue(f, p))
    const good = values.filter((v) => v !== undefined)
    // The part of the form that asked may be gone: another shape chosen meanwhile.
    if (!spots.has(path)) return
    if (good.length) {
      if (multiple) {
        const rows = at.get() ?? []
        for (const v of good) {
          const row = fieldRaw(f.item, v)
          if (!rows.some((x) => same(x, row))) rows.push(row)
        }
        at.set(rows)
      } else at.set(fieldRaw(f, good[0]))
      drawAgain(path)
      fillBody(path, picks.find((p) => p.body !== undefined)?.body)
      changed(path)
    } else drawAgain(path)
    if (lost || good.length < values.length) say(path, typeof lost === 'string' ? lost : f.pick === 'normal' || f.pick === 'plane' ? t('No flat face there: pick a flat one') : t('That place could not be read: pick again, or give its number'))
    spots.get(path)?.box.querySelector('.sf-pick')?.focus()
    return !lost && good.length === values.length
  }

  /** A face or an edge says which body it is on: the field for it beside the pick is filled when it is empty. */
  function fillBody(path, body) {
    if (body === undefined) return
    const parts = path.split('.')
    for (let n = parts.length - 1; n >= 0; n--) {
      const at = [...parts.slice(0, n), 'body'].join('.')
      const spot = spots.get(at)
      if (!spot) continue
      if (getIn(valueOf(fields, raw), at) === undefined) spot.put(body)
      return
    }
  }

  // ---- Problems

  const inputsOf = (spot) => spot.box.querySelectorAll('input, select, textarea')

  function note(path, words) {
    const spot = spots.get(path)
    if (!spot) return
    spot.box.querySelector(':scope > .sf-note')?.remove()
    if (words) spot.box.append(h('div', { class: 'sf-note', role: 'status' }, words))
  }

  /**
   * What the field could be given (a refusal's offers), as buttons: several may be chosen, one pressed again is let go.
   * They stay while the field has nothing else in it.
   */
  function offered(path, words, offers) {
    const chosen = () => (getIn(valueOf(fields, raw), path) ?? [])
    const has = (list, o) => Array.isArray(list) && list.some((x) => same(x, o.value))
    return h('div', { class: 'sf-offers', role: 'group', 'aria-label': words }, ...offers.map((o, i) => {
      const read = (v) => lenAsIs(Math.round(v * 100) / 100, 2)
      const size = `${o.size.map(read).join(' × ')} ${unitWord()}`
      const where = t('its middle at {at}', { at: o.at.map(read).join(', ') })
      const label = [size, where, o.holes ? tn(o.holes, 'with {n} hole in it', 'with {n} holes in it') : ''].filter(Boolean).join(', ')
      return h('button', {
        type: 'button',
        class: 'small',
        'aria-pressed': String(has(chosen(), o)),
        onclick: () => {
          const list = offers.filter((x) => (x === o ? !has(chosen(), o) : has(chosen(), x))).map((x) => x.value)
          spots.get(path).put(list.length ? list : undefined)
          changed(path)
          say(path, words, '', offers)
          spots.get(path).box.querySelectorAll('.sf-offers button')[i]?.focus()
        },
      }, label)
    }))
  }

  /** go: what a press on "Use it anyway" does, where the person may mean it all the same. */
  function say(path, words, help, offers, go) {
    const spot = spots.get(path)
    if (!spot) return
    const host = spot.box.classList.contains('sf-axis') ? spot.box.closest('.sf-field') : spot.box
    const mine = [...host.children].find((x) => x.classList.contains('sf-wrong') && x.dataset.at === path)
    const input = spot.box.querySelector(':scope > .sf-under :is(input, select, textarea)') ?? inputsOf(spot)[0]
    if (!words) {
      if (!mine) return
      mine.remove()
      input?.removeAttribute('aria-invalid')
      input?.removeAttribute('aria-describedby')
      return
    }
    const el = mine ?? h('div', { class: 'sf-wrong', id: newId() })
    el.dataset.at = path
    el.replaceChildren(h('strong', {}, ...longText(spot.box.classList.contains('sf-axis') ? `${spot.name.split(' ').at(-1)}: ${words}` : words)), ...(help ? [h('span', {}, `${/[.!?:]$/.test(words) ? '' : ':'} ${help}`)] : []), ...(offers ? [offered(path, words, offers)] : []), ...(go ? [h('button', { type: 'button', class: 'small sf-anyway', onclick: go }, t('Use it anyway'))] : []))
    // Chosen from what was offered: nothing is wrong any more, the buttons stay for another choice.
    const settled = Boolean(offers) && getIn(valueOf(fields, raw), path) !== undefined
    el.className = `sf-wrong${settled ? ' settled' : ''}`
    if (!mine) host.append(el)
    if (settled) return
    input?.setAttribute('aria-invalid', 'true')
    input?.setAttribute('aria-describedby', el.id)
    for (let d = spot.box.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true
  }

  const general = h('div', { class: 'sf-wrong sf-all', role: 'alert', hidden: true })

  /** What is wrong shown at its fields, the rest under the form. Answers what was said at the fields. */
  function show(problems = []) {
    const told = []
    for (const path of [...spots.keys()]) say(path, null)
    const loose = []
    for (const p of problems) {
      // A part no field shows (the engine names a list's inside, a shape's word): said of the nearest field it is in.
      let at = p.path
      while (at && !spots.has(at)) at = at.includes('.') ? at.slice(0, at.lastIndexOf('.')) : ''
      // What is missing by its name in the box: what the engine says of it tells how it is given, not what to give.
      const missing = at && p.why === 'needed' && !p.text && !spots.get(at).box.classList.contains('sf-axis')
      const words = missing ? t('Needed: {field}', { field: unitWord(spots.get(at).name) }) : problemText(p, at ? unitAt(at) : undefined)
      if (at) {
        say(at, words, missing || p.bare ? '' : helpAt(at), p.offers, p.go)
        told.push(words)
      } else loose.push(p.path && !p.bare ? `${labelOf(p.path.split('.').at(-1))}: ${words}` : words)
    }
    general.replaceChildren(...loose.map((x) => h('div', {}, ...longText(x))))
    general.hidden = !loose.length
    // What there is to choose from is where the keyboard goes on.
    root.querySelector('.sf-offers button')?.focus()
    return told
  }

  /** What the schema says of the field at a path. */
  function helpAt(path) {
    const f = fieldAt(path)
    const s = f ? (helpOf(f) ?? '') : ''
    return s.length > 160 ? '' : s
  }
  /** The unit of the number at a path: mm for a length the engine gives none. */
  function unitAt(path) {
    const f = fieldAt(path)
    return f && isLength(f, spots.get(path)?.name) ? 'mm' : f?.unit
  }
  function fieldAt(path) {
    let list = fields
    let f = null
    for (const step of path.split('.')) {
      if (/^\d+$/.test(step) && f?.item) f = f.item
      else f = list.find((x) => x.key === step) ?? null
      if (!f) return null
      list = f.fields ?? f.variants?.flatMap((v) => v.field.fields ?? []) ?? []
    }
    return f
  }

  /** The engine's whole text on the fields shown, for those the tooltip says less of: written when it is opened. */
  function aboutFields() {
    const list = h('dl', { class: 'sf-about' })
    const more = () => [...spots.values()].filter((s) => s.f?.help && !s.box.classList.contains('sf-axis') && inUnit(s.f, s.f.help).replace(/\.$/, '') !== String(helpOf(s.f) ?? '').replace(/\.$/, ''))
    if (!more().length) return null
    const el = h('details', { class: 'sf-more sf-rest' }, h('summary', {}, t('More about these fields')), list)
    el.addEventListener('toggle', () => {
      const seen = new Set()
      list.replaceChildren()
      if (el.open) for (const s of more()) if (!seen.has(s.name + s.f.help) && seen.add(s.name + s.f.help)) list.append(h('dt', {}, unitWord(s.name)), h('dd', {}, inUnit(s.f, s.f.help)))
    })
    return el
  }

  // ---- The whole

  function drawAll() {
    spots = new Map()
    const at = { get: () => raw, set: (v) => (raw = v) }
    const order = opts.hints?.first
    if (!order) {
      root.replaceChildren(...[lines, ...groupBody({ fields }, at, ''), aboutFields(), general].filter(Boolean))
      return
    }
    // What a person needs most first; a field that must be filled is never put away.
    const front = [...order.map((k) => fields.find((f) => f.key === k)).filter(Boolean), ...fields.filter((f) => f.required && !order.includes(f.key))]
    const rest = groupBody({ fields: fields.filter((f) => !front.includes(f)) }, at, '')
    root.replaceChildren(...[lines, ...groupBody({ fields: front }, at, ''), ...(rest.length ? [h('details', { class: 'sf-more sf-rest' }, h('summary', {}, t('More')), h('div', { class: 'sf-in' }, ...rest))] : []), aboutFields(), general].filter(Boolean))
  }

  // One body, one sketch: no question which.
  if (opts.value === undefined) for (const f of fields) if (f.required && f.list && lists[f.list]?.length === 1 && raw[f.key] === undefined && !f.choices.length) raw[f.key] = lists[f.list][0].id

  drawAll()
  el.append(root)

  const value = () => valueOf(fields, raw)
  return {
    value,
    /** Resolves once a pick that has ended is in its field (the engine is asked for its face or edge first): false where that failed. */
    picked: () => taken,
    problems: () => problemsOf(fields.filter((f) => !putAway().includes(f.key)), raw, oneOf()),
    /** What is hardly meant (slips.js slipsOf). */
    slips: (about) => slipsOf(fields, raw, about),
    /** A pair the wrong way round (a least above its greatest) exchanged, and said there. */
    putRight() {
      for (const { path, keys } of putRight(fields, raw)) {
        const two = keys.map((k) => spots.get(path ? `${path}.${k}` : k))
        if (two.includes(undefined)) continue
        for (const s of two) s.redraw()
        two[1].box.append(h('div', { class: 'sf-note sf-righted', role: 'status' }, t('“{first}” was larger than “{last}”: the two are exchanged.', { first: two[0].name, last: two[1].name })))
      }
    },
    show,
    /** Set the field at a path ('radius', 'extent.to', 'edges.0') to a value; undefined empties it. */
    set(path, v) {
      const spot = spots.get(path)
      // "fit" in the number's box would be an expression of that name.
      const word = fields.find((f) => f.key === path && f.kind === 'either')?.variants.some((x) => x.field.fixed && same(x.field.fixed.value, v))
      if (spot && !word) spot.put(v)
      else {
        raw = rawOf(fields, setIn(value(), path, v))
        if (choose) turnTo(choose.of.find((x) => x.key === path.split('.')[0]) ?? turned)
        drawAll()
      }
      changed(path)
    },
    /** Drawn again, what it holds kept: its lists have changed. path: that field alone. */
    redraw: (path) => (path === undefined ? drawAll() : spots.get(path)?.redraw()),
    focus() {
      ;[...root.querySelectorAll('input, select, textarea, button')].find((x) => !x.disabled && x.getClientRects().length)?.focus()
    },
    dispose() {
      alive = false
      root.remove()
      spots.clear()
    },
    /** What to give reverse_feature_update as set: what differs from opts.value (formmodel's changesOf). */
    changes: () => changesOf(first, value(), schema?.names?.field),
  }
}

const own = (o, k) => o !== undefined && Object.hasOwn(o, k)

/** A pick still under way ended with what it has, and in its field: true once the form can be sent, false where a part of the pick was not taken. */
export async function pickTaken(form, { picking, endPick }) {
  const ending = picking()
  if (ending) endPick('done')
  return (await form.picked()) !== false || !ending
}

/** Fields of the same name and kind take over what was typed in the shape left. */
function carry(from, raw, to, next) {
  if (from.kind !== 'group' || to.kind !== 'group' || !raw) return
  next.raw ??= {}
  for (const f of to.fields) {
    const was = from.fields.find((x) => x.key === f.key && x.kind === f.kind && x.list === f.list && !x.choices?.length)
    if (was && !f.fixed && raw[f.key] !== undefined && next.raw[f.key] === undefined) next.raw[f.key] = raw[f.key]
  }
}

const getIn = (v, path) => path.split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), v)

function setIn(value, path, v) {
  const [key, ...rest] = path.split('.')
  const out = Array.isArray(value) ? [...value] : { ...value }
  const next = rest.length ? setIn(out[key] ?? (/^\d+$/.test(rest[0]) ? [] : {}), rest.join('.'), v) : v
  if (next === undefined && !Array.isArray(out)) delete out[key]
  else out[key] = next
  return out
}
