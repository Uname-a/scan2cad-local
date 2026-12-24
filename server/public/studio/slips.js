// SPDX-License-Identifier: AGPL-3.0-only
// Slips of the hand in a tool's box, found before anything is sent: more
// copies than the engine can hold, a size no part of this size has (the unit or
// the decimal point), a least and a greatest the wrong way round. What a
// field takes is the schema's (formmodel.js problemsOf); this is what it takes
// and hardly anyone means. The fields are told by what the schema says of them,
// never by the tool. No page needed: node tests it.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { inches, tu } from '../lengths.js'
import { Kept, isLength, numberOf, rawOf } from './formmodel.js'

/** A size is asked about over this many times the part's largest side. */
export const FAR = 100
/** And under this, mm: the page shows no less. */
export const LEAST = 0.001
/**
 * Faces of all the copies together, measured on this app's test part (43 faces, Banana Scan 0.15.11): 25 copies were
 * built and shown in 17 s, 50 in 50 s, 200 (8600 faces) in four minutes. 800 still built, with no time left to show them.
 */
export const ASK = 1500
export const MOST = 10000
/** Turns asked about: a coil of 20 took the engine 110 s, a thread of 200 took 147 s. It gives up by itself after 300 s, so none are refused. */
export const COILS = 15
export const THREADS = 100
/** Faces a body is taken to have where the part does not say. */
const FACES = 50

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const blank = (v) => v === undefined || v === null || v === ''
const NUMBERS = ['number', 'integer', 'expression']

/** A number as the form holds it: typed, or a parameter's by its name. NaN for a formula, and for nothing. */
function read(raw, parameters = []) {
  const text = String((isObject(raw) ? raw.text : raw) ?? '').trim()
  const n = numberOf(text)
  return Number.isNaN(n) && text ? Number(parameters.find((p) => p.name === text)?.value ?? NaN) : n
}

/** Every group and every number of a form: group(fields, raw, path), number(field, raw, path, beside: the group's { fields, raw }). A point's or a corner's numbers come with tuple true. */
function walk(fields, raw, visit, path = '') {
  if (!isObject(raw) || raw instanceof Kept) return
  visit.group?.(fields, raw, path)
  const beside = { fields, raw }
  const one = (f, r, at) => {
    if (blank(r) || r instanceof Kept || f.fixed) return
    if (NUMBERS.includes(f.kind)) visit.number?.(f, r, at, beside)
    else if (f.kind === 'group') walk(f.fields, r, visit, at)
    else if (f.kind === 'either') one(f.variants[r.variant].field, r.raw, at)
    else if (f.kind === 'list') r.forEach((x, i) => (f.tuple ? visit.number?.(f, x, `${at}.${i}`, beside, true) : one(f.item, x, `${at}.${i}`)))
  }
  for (const f of fields) if (!f.rest) one(f, raw[f.key], path ? `${path}.${f.key}` : f.key)
}

/** Whether a number is a length as the form stands. "Circular: … degrees. Linear: the spacing, mm.": by the choice beside it that the words begin with. */
function lengthNow(f, { fields, raw }) {
  if (isLength(f, f.label)) return true
  if (f.unit) return false
  const mm = [...String(f.help).matchAll(/(?:^|[.;] )(\w+): ([^.;]*)/g)].filter((m) => /\bmm\b/.test(m[2])).map((m) => m[1].toLowerCase())
  return mm.length > 0 && fields.some((x) => x.kind === 'choice' && mm.includes(raw[x.key]))
}

/** How many a group makes: its counts with no limit of their own multiplied, a second one only with its direction ("count2" with "axis2"). Null where it counts nothing. */
function copiesOf(fields, raw, parameters) {
  let all = null
  let path = null
  for (const f of fields) {
    const m = /^count(\d*)$/.exec(f.key)
    if (!m || !NUMBERS.includes(f.kind) || f.max !== undefined) continue
    const other = m[1] && fields.find((x) => x.key === `axis${m[1]}`)
    if (other && blank(raw[other.key])) continue
    const n = Math.abs(read(raw[f.key], parameters))
    if (!Number.isFinite(n)) continue
    if (path === null || n > all) path = f.key
    all = (all ?? 1) * n
  }
  return all === null ? null : { n: all, path }
}

/** The turns a group winds, where it has a pitch: by its angle (a coil), else along its length or, with none given, the part's. { n, key, most } or null. */
function turnsOf(fields, raw, parameters, size) {
  if (!fields.some((f) => f.key === 'pitch' && f.kind !== 'json')) return null
  const pitch = Math.abs(read(raw.pitch, parameters))
  if (!(pitch > 0)) return null
  if (fields.some((f) => f.key === 'angleDeg')) return { n: Math.abs(read(raw.angleDeg, parameters)) / 360, key: 'angleDeg', most: COILS }
  return { n: (Math.abs(read(raw.length, parameters)) || size) / pitch, key: 'pitch', most: THREADS }
}

/** A length in full, whatever its size: 0.0000004 as well as 10,000,000. */
function figure(mm) {
  const v = inches() ? mm / 25.4 : mm
  const places = v === 0 ? 0 : Math.min(12, Math.max(0, 2 - Math.floor(Math.log10(Math.abs(v)))))
  const text = v.toFixed(places).replace(/(\.\d*?)0+$/, '$1')
  return num(Number(text), text.split('.')[1]?.length ?? 0)
}

/**
 * What in the form is hardly meant: [{ path, text, key, stop? }]. stop: it is not to be sent at all; else the person may
 * say that they mean it, and key is what they then meant.
 * about: { size: the part's largest side in mm, bodies: [{ id, name, faces }] before this box's own step, parameters,
 * was: the feature as it was opened, of which nothing is asked; fused: its copies are one body with what they copy }.
 */
export function slipsOf(fields, raw, about = {}) {
  const { size, bodies = [], parameters, was, fused } = about
  const out = []
  const before = was ? rawOf(fields, was) : null
  const stood = before && fused ? (groupAt(before, fields, parameters) ?? 1) : 1
  walk(fields, raw, {
    group(own, held, path) {
      const turns = turnsOf(own, held, parameters, size)
      if (turns?.n > turns?.most) {
        const at = path ? `${path}.${turns.key}` : turns.key
        out.push({ path: at, key: `${at}=${turns.n}`, text: t('That makes about {turns} turns. Building them can take minutes.', { turns: num(Math.round(turns.n)) }) })
      }
      const made = copiesOf(own, held, parameters)
      if (!made || made.n < 2) return
      const id = read(held.body, []) || held.body
      const body = bodies.find((b) => b.id === id || b.name === held.body)
      // A pattern opened again whose copies touch: the body has their faces already.
      const faces = Math.max(1, (body?.faces ?? FACES) / stood)
      const all = made.n * faces
      if (all <= ASK) return
      const at = path ? `${path}.${made.path}` : made.path
      const n = num(made.n)
      const most = roundDown(MOST / faces)
      if (all > MOST) out.push({ path: at, key: `${at}=${made.n}`, stop: true, text: tn(most, 'That makes {copies} copies. The engine could run out of memory and build nothing more: {n} copy of this body at most.', 'That makes {copies} copies. The engine could run out of memory and build nothing more: {n} copies of this body at most.', { copies: n, n: num(most) }) })
      else out.push({ path: at, key: `${at}=${made.n}`, text: t('That makes {copies} copies. Building and showing them can take minutes.', { copies: n }) })
    },
    number(f, r, path, beside, tuple) {
      if (!(size > 0) || !lengthNow(f, beside)) return
      const v = Math.abs(read(r, parameters))
      if (!(v > 0)) return
      const say = { value: figure(v), side: figure(size) }
      if (v > size * FAR) out.push({ path, key: `${path}=${v}`, text: tu('{value} mm is {times} times the part’s largest side, {side} mm. Check the unit and the decimal point.', { ...say, times: num(Math.round(v / size)) }) })
      // A place's numbers may well be next to nothing.
      else if (v < LEAST && !tuple) out.push({ path, key: `${path}=${v}`, text: tu('{value} mm is less than this app shows, {least} mm. The part’s largest side is {side} mm. Check the unit and the decimal point.', { ...say, least: figure(LEAST) }) })
    },
  })
  if (!before || !out.length) return out
  const old = new Set(slipsOf(fields, before, { ...about, was: null }).map((x) => x.key))
  return out.filter((x) => !old.has(x.key))
}

/** The copies the whole form makes as it stands. */
function groupAt(raw, fields, parameters) {
  let n = null
  walk(fields, raw, { group: (own, held) => (n ??= copiesOf(own, held, parameters)?.n ?? null) })
  return n
}
/** To a figure easily read: 465 → 460. */
const roundDown = (v) => {
  const ten = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1)
  return Math.max(2, Math.floor(v / ten) * ten)
}

/**
 * A pair the wrong way round put right in what the form holds: a least above its greatest, number by number (two
 * opposite corners of a box, taken any way, are the box), and a tool's own from beyond its to, which the engine refuses.
 * Inside a shape of a choice from and to are left: an extrusion with a draft leans from where it starts. Answers
 * [{ path: the group's, keys }] of those it changed.
 */
export function putRight(fields, raw) {
  const out = []
  const pair = (own, held, path, keys) => {
    const [a, b] = keys.map((k) => own.find((f) => f.key === k))
    const [x, y] = keys.map((k) => held[k])
    if (!a || !b || a.kind !== b.kind || blank(x) || blank(y)) return
    let done = false
    if (a.tuple && Array.isArray(x) && Array.isArray(y)) {
      a.tuple.forEach((_, i) => {
        if (!(read(x[i]) > read(y[i]))) return
        ;[x[i], y[i]] = [y[i], x[i]]
        done = true
      })
    } else if (NUMBERS.includes(a.kind) && read(x) > read(y)) {
      held[keys[0]] = y
      held[keys[1]] = x
      done = true
    }
    if (done) out.push({ path, keys })
  }
  walk(fields, raw, {
    group(own, held, path) {
      pair(own, held, path, ['min', 'max'])
      if (!path) pair(own, held, path, ['from', 'to'])
    },
  })
  return out
}
