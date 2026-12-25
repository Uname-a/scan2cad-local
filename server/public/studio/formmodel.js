// SPDX-License-Identifier: AGPL-3.0-only
// Studio's form, without the page (STUDIO.md W21): a JSON Schema as the engine
// publishes one made into the fields a form draws, what the form holds made
// into the value to send, and what is wrong before it is sent. Nothing here
// knows a tool or a feature kind by name: what is not understood becomes a
// 'json' field, never a field lost. form.js draws it; node tests it.
//
// What the engine's schemas do that a plain JSON Schema does not:
// - a choice between shapes is a oneOf, told apart by a one-word enum (`kind`)
// - a body, a sketch, a fitted element … goes by its number or its name: a
//   oneOf of a number and a string, which one is said in the description
// - a face or an edge is its number on the body, a fingerprint, or a query
// - `names` on an object lists the numbers that may follow a formula instead;
//   the formula then goes in another field: exprs: { 'extent.to': 'height / 2' }
// - units and most defaults are said in the description only
//
// What a form holds ("raw"), by the field's kind:
//   number, integer, text, json    the text typed (json: as text)
//   expression                     the text, or { text, number }: a formula and the number it last came to
//   switch                         true, false, or undefined while untouched
//   choice, pick                   the value itself (a pick may also be text typed: a number, or JSON)
//   group                          an object by key
//   list                           an array
//   either                         { variant: which, raw: that one's }
//   any                            null where the engine takes null and it was so; a Kept: a value that fits no field, sent as it came

/** Keys of a value no field shows, kept in a group's raw under this. */
export const EXTRA = Symbol('extra')
/** On a group's or a list's raw: it was there to begin with, so it is sent even when empty. */
export const GIVEN = Symbol('given')
/** A value its field cannot show: sent back as it came. */
export class Kept {
  constructor(value) {
    this.value = value
  }

  /** The same, written over as JSON: what does not read is remembered as typed, and is a problem. */
  static from(text) {
    const p = parsed(text)
    const kept = new Kept(p ? p.value : text)
    kept.text = text
    kept.bad = !p
    return kept
  }
}

const DEEPEST = 14
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const own = (o, k) => Object.hasOwn(o, k)
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
export const same = (a, b) => {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (!isObject(a) || !isObject(b)) return false
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => own(b, k) && same(a[k], b[k]))
}
const put = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true })

// ---- Words

/** Short names the engine uses that say nothing by themselves. */
const WORDS = { dir: 'direction', op: 'operation', exprs: 'formulas', pts: 'points', expr: 'formula', refs: 'references', params: 'parameters', t: 'tolerance', node: 'point', nodes: 'points' }
/** Keys that are a measure's name in statistics: said whole. */
const MEASURES = { rms: 'RMS', p5: '5 % lie below', p10: '10 % lie below', p50: 'Half lie below', p90: '90 % lie below', p95: '95 % lie below', p99: '99 % lie below' }

/** A label from a key: 'sketchId' → 'Sketch', 'radiusMm' → 'Radius', 'throughAll' → 'Through all'. */
export function labelOf(key) {
  if (Object.hasOwn(MEASURES, String(key).toLowerCase())) return MEASURES[String(key).toLowerCase()]
  const words = String(key)
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .split(/[\s_.-]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase())
  while (words.length > 1 && /^(ids?|mm|mm2|deg|degrees|pct|ms)$/.test(words.at(-1))) words.pop()
  const s = words.map((w) => WORDS[w] ?? w).join(' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** What a dimension measures, by the engine's name for it: "dist-point-plane", "form-flatness"; null for another word. */
function measureLabel(v) {
  const [, what, of] = /^(dist|angle|size|form|orient|loc|runout)-([a-z-]+)$/.exec(String(v)) ?? []
  if (!what) return null
  if (what === 'runout') return `${labelOf(of)} run-out`
  if (of === 'straightness-axis') return 'Straightness of an axis'
  return what === 'dist' || what === 'angle' ? `${what === 'dist' ? 'Distance' : 'Angle'}, ${of.replaceAll('-', ' to ')}` : labelOf(of)
}

/** The ways a reference point is held: 'xyz', 'xz'; null for another word. */
const waysLabel = (v) => (/^(xyz|xy|xz|yz)$/.test(String(v)) ? [...v.toUpperCase()].join(', ').replace(/, (?=.$)/, ' and ') : null)

/** An edge of a fitted surface, by the number Fit a surface gives it (patchmaths.js EDGES); null for another word. */
const edgeLabel = (v) => (/^[uv][01]$/.test(String(v)) ? `Edge ${1 + ['u0', 'u1', 'v0', 'v1'].indexOf(v)}` : null)

/** A value of an enum as a label: a word of code made plain, a size ("M3", "1/4") or a plane ("XY") as it is. */
const choiceLabel = (v) => measureLabel(v) ?? waysLabel(v) ?? edgeLabel(v) ?? (typeof v === 'string' && /^[a-z][\w-]*$/.test(v) ? labelOf(v) : String(v))

/** The unit of a number, where its key or the first words of its description say one; else undefined. */
export function unitOf(key, description = '') {
  const k = String(key ?? '')
  if (/(Mm2|_mm2)$/.test(k)) return 'mm²'
  if (/(Mm|_mm)$|^mm$/.test(k)) return 'mm'
  if (/(Deg|Degrees|_deg)$/.test(k)) return '°'
  if (/(Pct|Percent)$/.test(k)) return '%'
  if (/Seconds$/.test(k)) return 's'
  if (/Ms$/.test(k)) return 'ms'
  const first = String(description).split(/[.;](?=\s|$)/)[0]
  const said = []
  if (/(^|[\s(,:±])mm²/.test(first)) said.push('mm²')
  if (/(^|[\s(,:±])mm(?![²\w])(?! per)/.test(first)) said.push('mm')
  if (/\bdegrees?\b/i.test(first)) said.push('°')
  if (/\bradians?\b/i.test(first)) said.push('rad')
  if (/\bper cent\b|%/.test(first)) said.push('%')
  if (/\bseconds\b/i.test(first)) said.push('s')
  // "Circular: degrees. Linear: mm": which one depends on another field, so none is shown.
  if (said.length === 1 && !(said[0] === '°' && /(^|[\s(,:±])mm\b/.test(description) && /^\w+:/.test(first))) return said[0]
  return undefined
}

/** A default the description says: "0.5 by default", "join (the default)", "off by default". Undefined where it says none plainly. */
function saidDefault(type, d = '', values) {
  if (values) return values.find((v) => new RegExp(`(^|[^\\w])${String(v).replace(/[^\w]/g, '\\$&')}["”]?,? \\(?the default`).test(d))
  if (type === 'boolean') {
    if (/\boff by default|default (is )?false|\bfalse\W{1,3}(the|by) default/.test(d)) return false
    if (/\bon by default|default (is )?true|\btrue\W{1,3}(the|by) default/.test(d)) return true
    return /\(the default\b/.test(d) ? true : undefined
  }
  const m = /(?<![\d.]|[+×*/]\s?)(-?\d+(?:\.\d+)?)(?:\s*(?:mm²?|°|%|degrees?|per cent|\([^)]*\)))?\s+(?:by default|\(the default\))/.exec(d)
  return m ? Number(m[1]) : undefined
}

/** Lengths the engine's schema gives no unit: where a sweep starts and ends, a cut's overlap, radii to try, a plane's reach. */
const LENGTHS = new Set(['from', 'to', 'overlap', 'radii', 'uMax', 'vMin', 'vMax', 'diameter'])
/** A box a length is typed in (lengthfield.js): its unit says so, or the name the app gives it; a point's three too. */
export const isLength = (f, name) => f.unit === 'mm' || (!f.unit && (f.tuple ? f.pick === 'point' || (f.tuple.length === 3 && ['min', 'max'].includes(f.key)) : ['number', 'expression'].includes(f.kind) && (LENGTHS.has(f.key) || /\bmm\b/.test(name ?? ''))))

// ---- What a field names

const LISTS = { body: 'bodies', sketch: 'sketches', feature: 'features', network: 'features', element: 'elements', parameter: 'parameters', section: 'sections', dimension: 'dimensions' }
const listWord = (list) => labelOf(Object.keys(LISTS).find((k) => LISTS[k] === list) ?? list)
const REF_LISTS = { body: 'bodies', feature: 'features', sketchRef: 'sketches' }

/** Which list a number-or-name field picks from ('bodies', 'elements', …), by what its description says; null when none is said. */
function listOf(key, texts) {
  const all = texts.filter(Boolean).join(' ')
  if (/\b2D (element|dimension)/.test(all)) return null
  const said = [...all.matchAll(/\b(\w+)[’']s (?:id|name)\b/g)].map((m) => LISTS[m[1].toLowerCase()]).find(Boolean)
  if (said) return said
  const k = labelOf(key).toLowerCase().split(' ')[0]
  if (LISTS[k]) return LISTS[k]
  if (/\b(plane|cylinder|cone|circle|line) (or \w+ )?element|\belement of 3D Measure|\belement, by id/i.test(all)) return 'elements'
  if (/\bsection of 3D Measure/.test(all)) return 'sections'
  if (/\bsource element|\bcylinder, cone|\ban element\b/i.test(all)) return 'elements'
  if (/\bfeature\b/i.test(all)) return 'features'
  if (/\bplane\b/.test(all)) return 'elements'
  return null
}

/** The coordinate planes or axes a description offers by name: "XY", "YZ", "XZ". */
function coordinates(texts) {
  const found = [...texts.filter(Boolean).join(' ').matchAll(/["“]([XYZ]{1,2})["”]/g)].map((m) => m[1])
  const out = [...new Set(found)].filter((v) => !(v === 'ZX' && found.includes('XZ')))
  return out.length > 1 ? out : []
}

/** What a point or a direction in space may be picked as: 'point', 'normal' (a face's direction), or undefined. */
function vectorPick(key, d = '') {
  const k = String(key)
  if (/^(min|max|translate|rotate|size)$/.test(k) || /\bcorner\b|^degrees/i.test(d)) return undefined
  if (/^(dir|normal|direction|axis|pull|up|facing|zeroDir|between|u)$/.test(k) || /^(a|an|its|the)( \w+)?( \w+)? (direction|normal)\b/i.test(d)) return 'normal'
  if (/^(point|points|at|origin|center|centre|from|to|start|through|seed|pivot|via|piece|scan|place|mid)$/.test(k) || /\bpoint\b|on the scan/i.test(d)) return 'point'
  return undefined
}

// ---- The schema read

const constOf = (s) => (own(s, 'const') ? { value: s.const } : Array.isArray(s.enum) && s.enum.length === 1 ? { value: s.enum[0] } : null)

/** A schema with its $refs followed (what stands beside a $ref goes over it): { schema, name, missing, again }. */
function follow(schema, ctx) {
  let s = schema
  let name = null
  const seen = [...ctx.refs]
  for (let n = 0; isObject(s) && typeof s.$ref === 'string'; n++) {
    name = decodeURIComponent(s.$ref.split('/').at(-1)).replace(/~1/g, '/').replace(/~0/g, '~')
    const { $ref: _ref, ...beside } = s
    if (s.$ref === '#' || !own(ctx.defs, name)) return { schema: beside, name, missing: true, refs: seen }
    if (n > 8 || seen.filter((r) => r === name).length >= 2) return { schema: beside, name, again: true, refs: seen }
    seen.push(name)
    s = { ...ctx.defs[name], ...beside }
  }
  return { schema: s, name, refs: seen }
}

/** The names a schema's $refs give that its defs do not hold (the engine lists its large shared parts apart): to be asked for and passed as defs. */
export function missingRefs(schema, defs = schema?.$defs ?? {}) {
  const out = new Set()
  const walk = (v) => {
    if (v === null || typeof v !== 'object') return
    if (typeof v.$ref === 'string') {
      const name = v.$ref.split('/').at(-1)
      if (!own(defs, name)) out.add(name)
    }
    for (const x of Object.values(v)) walk(x)
  }
  walk(schema)
  walk(defs)
  return [...out]
}

/**
 * Parts the engine's schemas share, by name ('plane', 'face', …), with every part those name in turn. Given as a form's
 * defs, 'plane' also makes a tool's "a plane as a sketch takes it" into fields, which the tool's own schema leaves open.
 */
export async function sharedDefs(ask, names, have = {}) {
  const defs = {}
  const want = [...names]
  while (want.length) {
    const name = want.shift()
    if (own(have, name) || own(defs, name)) continue
    const part = await ask({ def: name })
    const { $defs, ...schema } = part?.schema ?? { description: part?.what }
    Object.assign(defs, $defs)
    defs[name] = schema
    want.push(...missingRefs(schema, { ...have, ...defs }))
  }
  return defs
}

/**
 * A feature kind's schema whole. The engine's reverse_feature_schema leaves its large shared parts out (named by $ref,
 * asked for with { def }) and answers a sketch's fields one by one; ask(args) runs that tool and gives its JSON.
 * Answers { schema, example, about, what }. A part too long even so is left to be written as JSON.
 */
export async function wholeSchema(ask, kind) {
  const defs = {}
  const take = (s) => {
    const { $defs, ...rest } = s
    Object.assign(defs, $defs)
    return rest
  }
  const first = await ask({ kind })
  // Answered in parts: an object by its fields. A union or a list in parts names its shapes by their kind; which of the two is not said.
  const joined = async (answer, field) => {
    if (answer?.schema) return take(answer.schema)
    const properties = {}
    const required = []
    for (const [key, f] of Object.entries(answer?.fields ?? {})) {
      const path = field ? `${field}.${key}` : key
      const part = await joined(await ask({ kind, field: path }), path)
      if (field && constOf(part.properties?.kind ?? {})?.value === key) return { description: answer.what }
      put(properties, key, part)
      if (f.required) required.push(key)
    }
    if (!Object.keys(properties).length) return { description: answer?.what }
    return { type: 'object', properties, required, additionalProperties: false, ...(answer.what ? { description: answer.what } : {}) }
  }
  const body = await joined(first, '')
  Object.assign(defs, await sharedDefs(ask, missingRefs(body, defs), defs))
  return { schema: { ...body, $defs: defs }, example: first?.example, about: first?.about, what: first?.what }
}

// ---- Fields

/**
 * A JSON Schema made into the fields a form draws, in the schema's order. A field:
 * { key, path, kind, label, help, required, default, min, max, over, under, unit, nullable, hidden, … } and by its kind:
 *   any       fixed: { value } — the one value it takes: always sent when required, never shown
 *   choice    choices: [{ value, label }], list: 'bodies' | 'sketches' | … when it names a thing of the part
 *   group     fields, names (which formulas go where), rest: true on the field that takes what the schema leaves open
 *   list      item, rows: { min, max }, tuple: ['X', 'Y', 'Z'] for numbers side by side, pick when its rows are picked
 *   either    variants: [{ label, word, field }] — word: 'number' | 'text' | 'list' | … where the schema has no name for one
 *   pick      pick: 'face' | 'edge'
 * pick on another kind: 'point', 'normal' (a face's direction), 'plane', 'element': it can be filled by a pick as well.
 * path: dotted keys, '*' for a list's row; a union's shapes share its path. min/max are kept to, over/under are not reached.
 * said: the app's own words on the field, in place of help's first sentence.
 * hints: { hide: [paths], labels: { path }, helps: { path: said }, picks: { path: 'face' }, lists: { path: 'bodies' }, show: [paths],
 * need: [paths the schema calls optional and this use wants filled], oneOf: [top fields of which one is wanted] }. Left out unless show names them: a tool's own wait and timings switches, and its path, a file's (a path that is no text is the tool's own).
 */
export function fieldsOf(schema, { defs = schema?.$defs ?? {}, hints = {} } = {}) {
  const ctx = { defs: { ...schema?.$defs, ...schema?.definitions, ...defs }, hints: { hide: [], labels: {}, helps: {}, picks: {}, lists: {}, show: [], need: [], oneOf: [], ...hints }, refs: [], depth: 0, slots: null }
  const { schema: s, refs } = follow(schema ?? {}, ctx)
  if (!isObject(s?.properties)) {
    const f = fieldOf(s ?? {}, { key: '', path: '', required: true }, { ...ctx, refs })
    return f.kind === 'group' ? f.fields : []
  }
  return groupFields(s, '', { ...ctx, refs, top: true }).fields
}

/** An object's fields. A formula field (`names`) is shown only for the numbers no field of the form stands for. */
function groupFields(s, path, ctx) {
  const names = isObject(s.names) && typeof s.names.field === 'string' && Array.isArray(s.names.slots) ? { field: s.names.field, slots: s.names.slots.map(String) } : null
  const slots = names ? { ...names, base: path, used: new Set() } : ctx.slots
  const inner = { ...ctx, top: false, slots, depth: ctx.depth + 1 }
  const fields = []
  for (const [key, sub] of Object.entries(s.properties ?? {})) {
    const at = path ? `${path}.${key}` : key
    if (ctx.hints.hide.includes(at) || (ctx.top && !ctx.hints.show.includes(at) && (((key === 'wait' || key === 'timings') && sub?.type === 'boolean') || (key === 'path' && sub?.type === 'string')))) continue
    if (names && key === names.field) fields.push({ key, path: at, kind: 'group', label: ctx.hints.labels[at] ?? labelOf(key), help: sub.description ?? '', required: false, fields: [], formulas: true })
    else fields.push(fieldOf(sub, { key, path: at, required: s.required?.includes(key) ?? false }, inner))
  }
  if (names) {
    const f = fields.find((x) => x.formulas)
    if (f) {
      f.fields = names.slots
        .filter((slot) => !slots.used.has(slotPattern(slot)) && /^[a-zA-Z]\w*(\.[a-zA-Z]\w*)*$/.test(slot))
        .map((slot) => ({ key: slot, path: `${f.path}.${slot}`, kind: 'text', label: labelOf(slot), help: '', required: false }))
      f.hidden = f.fields.length === 0
    }
  }
  if (s.additionalProperties === true || isObject(s.additionalProperties)) fields.push({ key: '*', path: path ? `${path}.*` : '*', kind: 'json', label: '', help: '', required: false, rest: true })
  return { fields, names }
}

const slotPattern = (slot) => slot.replace(/<\w+>/g, '*')

/** Whether a number at this path may follow a formula: 'plane.offset', 'sections.*.offset', 'translate.x'. Notes that a field stands for it. */
function takesFormula(path, slots, axes) {
  if (!slots) return false
  const rel = slots.base ? path.slice(slots.base.length + 1) : path
  const wanted = axes ? axes.map((a) => rel.replace(/\*$/, a.toLowerCase())) : [rel]
  const hit = wanted.filter((w) => slots.slots.some((x) => slotPattern(x) === w))
  for (const w of hit) slots.used.add(w)
  return hit.length > 0
}

function fieldOf(schema, { key, path, required, axes }, ctx) {
  const { schema: s, name, missing, again, refs } = follow(schema, ctx)
  const inner = { ...ctx, refs, depth: ctx.depth + 1 }
  const help = typeof s?.description === 'string' ? s.description : ''
  required ||= ctx.hints.need.includes(path)
  const base = { key, path, label: ctx.hints.labels[path] ?? labelOf(key), help, ...(ctx.hints.helps[path] ? { said: ctx.hints.helps[path] } : {}), required, ...(path && path === ctx.hints.oneOf[0] ? { asked: true } : {}) }
  const json = (extra) => ({ ...base, kind: 'json', ...extra })
  const pickHint = ctx.hints.picks[path]
  const listHint = ctx.hints.lists[path]
  if (listHint) return { ...base, kind: 'choice', list: listHint, choices: [], ...(listHint === 'elements' ? { pick: 'element' } : {}) }
  // Which axes a plane or an axis is told on: a system by name. The numbers of those it was made on go along unseen.
  if (key === 'system' && s?.type === 'string') return { ...base, kind: 'choice', list: 'systems', choices: [] }
  if (key === 'pose' && s?.type === 'array' && s.minItems === 12) return json({ hidden: true })
  if (LISTS[pickHint]) return { ...base, kind: 'choice', list: LISTS[pickHint], choices: [], ...(pickHint === 'element' ? { pick: 'element' } : {}) }
  if (pickHint === 'face' || pickHint === 'edge') {
    if (s?.type !== 'array') return { ...base, kind: 'pick', pick: pickHint }
  }
  if (missing) {
    if (REF_LISTS[name]) return { ...base, kind: 'choice', list: REF_LISTS[name], choices: [] }
    if (name === 'face' || name === 'edge') return { ...base, kind: 'pick', pick: name }
    return json({ missing: name, ...(name === 'plane' ? { pick: 'plane', planes: { open: true } } : {}) })
  }
  if (again || !isObject(s) || ctx.depth > DEEPEST) return json()
  if (s.default !== undefined) base.default = s.default

  // Several types at once is a union written short.
  if (Array.isArray(s.type)) return fieldOf({ ...s, type: undefined, oneOf: s.type.map((type) => ({ ...s, type, description: undefined, default: undefined })) }, { key, path, required, axes }, inner)
  const branches = s.oneOf ?? s.anyOf
  if (Array.isArray(branches) && branches.length) {
    const f = unionOf(branches, base, inner, s)
    return pickHint && !f.pick ? { ...f, pick: pickHint } : f
  }

  const one = constOf(s)
  if (one) {
    if (required) return { ...base, kind: 'choice', fixed: one, choices: [{ value: one.value, label: choiceLabel(one.value) }], hidden: true }
    return { ...base, kind: 'choice', choices: [{ value: one.value, label: choiceLabel(one.value) }] }
  }
  if (Array.isArray(s.enum)) {
    const values = s.enum.filter((v) => v !== null)
    base.default ??= saidDefault(null, help, values)
    return { ...base, kind: 'choice', choices: values.map((value) => ({ value, label: choiceLabel(value) })), ...(values.length < s.enum.length ? { nullable: true } : {}) }
  }

  if (s.type === 'boolean') {
    base.default ??= saidDefault('boolean', help)
    return { ...base, kind: 'switch' }
  }
  if (s.type === 'number' || s.type === 'integer') {
    base.default ??= saidDefault('number', help)
    // A whole number that names a thing of the part: { kind: 'element', id }.
    const list = s.type === 'integer' && key === 'id' ? listOf('', [help]) : null
    if (list) return { ...base, label: ctx.hints.labels[path] ?? listWord(list), default: undefined, kind: 'choice', list, choices: [], ...(list === 'elements' ? { pick: 'element' } : {}) }
    const formula = takesFormula(path, ctx.slots, axes)
    const unit = s.type === 'integer' ? unitOf(key, '') : unitOf(key, help)
    return {
      ...base,
      kind: formula ? 'expression' : s.type,
      ...(formula ? { slot: true, whole: s.type === 'integer' } : {}),
      ...(typeof s.minimum === 'number' ? { min: s.minimum } : {}),
      ...(typeof s.maximum === 'number' ? { max: s.maximum } : {}),
      ...(typeof s.exclusiveMinimum === 'number' ? { over: s.exclusiveMinimum } : {}),
      ...(typeof s.exclusiveMaximum === 'number' ? { under: s.exclusiveMaximum } : {}),
      ...(s.type === 'integer' ? { step: 1 } : typeof s.multipleOf === 'number' ? { step: s.multipleOf } : {}),
      ...(unit ? { unit } : {}),
    }
  }
  if (s.type === 'string') {
    const planes = /plane/i.test(help) && !/\bname\b(?! *:)[^:]*element/i.test(help) ? coordinates([help]) : []
    if (planes.length) return { ...base, kind: 'choice', choices: planes.map((value) => ({ value, label: value })) }
    return { ...base, kind: 'text', ...(s.minLength > 0 ? { filled: true } : {}) }
  }
  if (s.type === 'array') {
    if (!isObject(s.items)) return json()
    const number = follow(s.items, inner).schema
    // A place in a sketch may come with a third number nobody types: [u, v] is asked for. One that has it is kept as it is.
    const inSketch = number.type === 'number' && s.minItems === 2 && (s.maxItems === 3 || /\[u, v\]|\balong u\b.*\balong v\b/.test(help))
    const rows = { min: s.minItems ?? 0, max: inSketch ? 2 : (s.maxItems ?? Infinity) }
    if (rows.min === rows.max && rows.min >= 2 && rows.min <= 4 && (number.type === 'number' || number.type === 'integer') && !number.enum) {
      const names = rows.min === 3 ? ['X', 'Y', 'Z'] : rows.min === 2 && (inSketch || /\[?\bd?u, d?v\b/.test(help)) ? ['U', 'V'] : rows.min === 2 && /\[?\bx, y\b/i.test(help) ? ['X', 'Y'] : Array.from({ length: rows.min }, (_, i) => String(i + 1))
      const item = fieldOf(number, { key: '', path: `${path}.*`, required: true, axes: names }, inner)
      const pick = rows.min === 3 ? (pickHint ?? vectorPick(key, help)) : undefined
      const unit = item.unit ?? (pick === 'normal' ? undefined : unitOf(key, help))
      return { ...base, kind: 'list', item: { ...item, ...(unit ? { unit } : {}) }, rows, tuple: names, ...(unit ? { unit } : {}), ...(pick ? { pick } : {}) }
    }
    const forItems = pickHint ? { ...inner, hints: { ...ctx.hints, picks: { ...ctx.hints.picks, [`${path}.*`]: pickHint } } } : inner
    const item = fieldOf(s.items, { key, path: `${path}.*`, required: true }, forItems)
    // Rows filled by a pick: faces and edges; points; or an edge that may also be given with more (a round's own radius).
    const by = item.kind === 'pick' || item.pick === 'point' ? item.pick : item.kind === 'either' ? item.variants.find((v) => v.field.kind === 'pick')?.field.pick : undefined
    return { ...base, kind: 'list', item, rows, ...(by ? { pick: by } : {}) }
  }
  if (s.type === 'object' || isObject(s.properties)) {
    if (!isObject(s.properties) || !Object.keys(s.properties).length) return json({ object: true })
    const g = groupFields(s, path, inner)
    return { ...base, kind: 'group', fields: g.fields, ...(g.names ? { names: g.names } : {}) }
  }
  return json()
}

/** A choice between shapes. */
function unionOf(branches, base, ctx, whole) {
  // Unions in a union are one choice, and null among them is a value the field may have, not a shape of it.
  const flat = []
  let nullable = false
  const spread = (list, refs) => {
    for (const b of list) {
      const r = follow(b, { ...ctx, refs })
      if (r.schema?.type === 'null') nullable = true
      else if (!r.missing && !r.again && Array.isArray(r.schema?.oneOf ?? r.schema?.anyOf) && !namesAThing(r.schema.oneOf ?? r.schema.anyOf, ctx) && !picksFrom((r.schema.oneOf ?? r.schema.anyOf).map((x) => follow(x, ctx)))) spread(r.schema.oneOf ?? r.schema.anyOf, r.refs)
      else flat.push({ from: b, schema: r.schema, name: r.name, missing: r.missing })
    }
  }
  // A plane left open ("as a sketch takes it"), where the shared plane's schema is at hand: that.
  const open = own(ctx.defs, 'plane') && branches.some((b) => b.type === 'object' && !b.properties && /\bplane as a sketch takes it/i.test(`${b.description ?? ''} ${base.help}`))
  spread(open && branches.every((b) => b.type === 'object' || b.type === 'string') ? [{ $ref: '#/$defs/plane' }] : branches, ctx.refs)
  const extra = nullable ? { nullable: true } : {}
  const at = { key: base.key, path: base.path, required: base.required }
  // What stands beside the union says more of it than its one shape does.
  const only = (b) => {
    const f = fieldOf(b.from, at, ctx)
    const help = base.help || f.help
    const unit = f.unit ?? (f.kind === 'number' || f.kind === 'expression' ? unitOf(base.key, help) : undefined)
    return { ...f, ...extra, help, required: base.required, ...(base.default !== undefined ? { default: base.default } : {}), ...(unit ? { unit } : {}) }
  }
  if (!flat.length) return { ...base, kind: 'json', ...extra }
  if (flat.length === 1) return only(flat[0])

  // A face or an edge: its number on the body, a fingerprint, or a query.
  const picked = picksFrom(flat)
  if (picked) return { ...base, kind: 'pick', pick: picked, ...extra }

  // A thing of the part, by its number or its name.
  const thing = namesAThing(flat.map((b) => b.schema), ctx)
  if (thing) {
    const texts = [...flat.map((b) => b.schema.description), base.help]
    const list = listOf(base.key, [base.help, ...flat.map((b) => b.schema.description)])
    const planes = coordinates(texts)
    if (!list && !planes.length && flat.some((b) => b.schema.type === 'number') && !texts.some((x) => /\bid\b/i.test(x ?? ''))) {
      const n = flat.find((b) => b.schema.type === 'number').schema
      const unit = unitOf(base.key, base.help || n.description)
      return { ...base, kind: 'expression', ...extra, ...(typeof n.minimum === 'number' ? { min: n.minimum } : {}), ...(typeof n.maximum === 'number' ? { max: n.maximum } : {}), ...(typeof n.exclusiveMinimum === 'number' ? { over: n.exclusiveMinimum } : {}), ...(unit ? { unit } : {}) }
    }
    return { ...base, ...(base.key === 'id' && list && !ctx.hints.labels[base.path] ? { label: listWord(list) } : {}), kind: 'choice', list: list ?? null, choices: planes.map((value) => ({ value, label: value })), ...(list === 'elements' ? { pick: 'element' } : {}), ...extra }
  }

  if (flat.every((b) => Array.isArray(b.schema?.enum) || own(b.schema ?? {}, 'const'))) {
    const values = flat.flatMap((b) => b.schema.enum ?? [b.schema.const])
    return { ...base, kind: 'choice', choices: values.map((value) => ({ value, label: choiceLabel(value) })), ...extra }
  }

  // The same among other shapes: an element by number or name, or a plane written out.
  const byNumber = flat.find((b) => (b.schema?.type === 'integer' || b.schema?.type === 'number') && !b.schema.enum && /\bid\b/i.test(b.schema.description ?? ''))
  const byName = byNumber && flat.find((b) => b.schema?.type === 'string' && !b.schema.enum)
  if (byName) {
    const both = { oneOf: [byNumber.schema, byName.schema] }
    flat.splice(flat.indexOf(byNumber), 1, { from: both, schema: both })
    flat.splice(flat.indexOf(byName), 1)
  }

  const variants = []
  const fixed = (value, word) => variants.push({ label: word ? '' : choiceLabel(value), ...(word ? { word } : {}), field: { ...base, help: '', kind: 'choice', required: true, fixed: { value }, choices: [], hidden: true } })
  const objects = flat.filter((b) => isObject(b.schema?.properties))
  // The key whose one word tells the shapes apart: in all of them, each its own.
  const told = Object.keys(objects[0]?.schema.properties ?? {}).find((k) => {
    const values = objects.map((b) => constOf(follow(b.schema.properties[k] ?? {}, ctx).schema ?? {})?.value)
    return values.every((v) => v !== undefined) && new Set(values).size === values.length
  })
  for (const b of flat) {
    const s = b.schema ?? {}
    if (Array.isArray(s.enum) || own(s, 'const')) {
      for (const v of s.enum ?? [s.const]) fixed(v)
      continue
    }
    if (s.type === 'boolean') {
      fixed(true, 'on')
      fixed(false, 'off')
      continue
    }
    const f = { ...fieldOf(b.from, { ...at, required: true }, ctx), label: base.label }
    const word = { number: 'number', integer: 'number', expression: 'number', text: 'text', list: 'list', json: 'json', choice: 'planes' }[f.kind] ?? 'fields'
    let label = ''
    if (told && isObject(s.properties)) label = choiceLabel(constOf(follow(s.properties[told], ctx).schema).value)
    else if (f.kind === 'choice' && !f.list && f.choices.length && f.choices.every((c) => /^[XYZ]{1,2}$/.test(c.value))) label = ''
    else if (s.title) label = choiceLabel(s.title)
    else if (f.kind === 'group') label = (s.required?.length ? s.required : Object.keys(s.properties).slice(0, 1)).map((k, i) => (i ? labelOf(k).toLowerCase() : labelOf(k))).join(', ')
    else if (f.kind === 'pick') label = labelOf(f.pick)
    else if (f.kind === 'choice' && f.list) label = listWord(f.list)
    else if (f.tuple && f.pick) label = f.pick === 'point' ? labelOf('point') : labelOf('dir')
    if (!f.unit && (f.kind === 'number' || f.kind === 'expression')) f.unit = unitOf(base.key, base.help)
    variants.push({ label, ...(label ? {} : { word }), field: f })
  }
  if (variants.length === 1) return { ...variants[0].field, ...extra, required: base.required, help: base.help || variants[0].field.help }
  const planes = planesIn(flat, base, whole)
  return { ...base, kind: 'either', variants, ...(planes ? { pick: 'plane', planes } : {}), ...extra }
}

/** A number and a name, and nothing else: how the engine lets a body, an element, a feature … be named. */
function namesAThing(list, ctx) {
  const s = list.map((b) => follow(b, ctx).schema ?? {}).filter((b) => b.type !== 'null')
  return s.length === 2 && s.some((b) => (b.type === 'number' || b.type === 'integer') && !b.enum) && s.some((b) => b.type === 'string' && !b.enum) && !own(s[0], 'const') && !own(s[1], 'const')
}

/** 'face' or 'edge' for a union that names one: its number on the body, or an object that finds it. */
function picksFrom(flat) {
  const index = flat.find((b) => b.schema?.type === 'integer' && /\b(face|edge)[’']s index\b/i.test(b.schema.description ?? ''))
  if (!index || flat.length < 2) return null
  const finds = (b) => b.missing || (b.schema?.type === 'object' && !Object.keys(b.schema.properties ?? {}).some((k) => k === 'edge' || k === 'face'))
  return flat.every((b) => b === index || finds(b)) ? (/edge[’']s index/i.test(index.schema.description) ? 'edge' : 'face') : null
}

/** How a union takes a plane picked on a face: { kind, point: the key its point goes by } for a point and a normal, face for a body's face; null where it takes none. */
function planesIn(flat, base) {
  if (!/plane|neutral|across|split/i.test(base.key) && !/\bplane\b/i.test(base.help.split('.')[0])) return null
  const has = (b, ...keys) => keys.every((k) => isObject(b.schema?.properties) && own(b.schema.properties, k))
  const free = flat.find((b) => has(b, 'normal') && (has(b, 'point') || has(b, 'origin')))
  const face = flat.find((b) => has(b, 'kind', 'body', 'face') && !has(b, 'through'))
  if (free) return { point: has(free, 'point') ? 'point' : 'origin', kind: constOf(free.schema.properties.kind ?? {})?.value, ...(face ? { face: constOf(face.schema.properties.kind)?.value } : {}) }
  // An object the schema leaves open: a plane as the features take it.
  return flat.some((b) => b.schema?.type === 'object' && !b.schema.properties) ? { open: true } : null
}

// ---- Numbers

/** A number typed: a comma for the decimal point and a typographic minus taken. NaN when it is none. */
export function numberOf(text) {
  if (typeof text === 'number') return text
  const s = String(text ?? '').trim().replace(/^[−–]/, '-').replace(/^([+-]?\d*),(\d+)$/, '$1.$2')
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN
}

const textOf = (raw) => (isObject(raw) ? (raw.text ?? '') : (raw ?? ''))
const parsed = (text) => {
  try {
    return { value: JSON.parse(text) }
  } catch {
    return null
  }
}
/** A pick's value from its raw: a number or a query typed, or what was picked. undefined when it is neither. */
const pickValue = (raw) => {
  if (typeof raw !== 'string') return raw
  const n = numberOf(raw)
  if (Number.isInteger(n)) return n
  const v = parsed(raw)?.value
  return isObject(v) ? v : undefined
}

// ---- From a value to what the form holds

/** Whether a value could be this field's: what tells a union's shapes apart when a value is opened. */
function fits(f, v) {
  if (f.fixed) return same(f.fixed.value, v)
  if (v === null) return Boolean(f.nullable)
  switch (f.kind) {
    case 'number':
    case 'integer':
      return typeof v === 'number'
    case 'expression':
      return typeof v === 'number' || typeof v === 'string'
    case 'text':
      return typeof v === 'string'
    case 'switch':
      return typeof v === 'boolean'
    case 'choice':
      return f.list !== undefined ? typeof v === 'number' || typeof v === 'string' : f.choices.some((c) => same(c.value, v))
    case 'pick':
      return Number.isInteger(v) || isObject(v)
    case 'list':
      return Array.isArray(v) && (!f.tuple || v.length === f.tuple.length) && v.every((x) => fits(f.item, x))
    case 'group':
      return isObject(v) && f.fields.every((x) => (v[x.key] === undefined ? !x.required : fits(x, v[x.key]))) && (f.fields.some((x) => x.rest) || Object.keys(v).every((k) => f.fields.some((x) => x.key === k)))
    case 'either':
      return f.variants.some((x) => fits(x.field, v))
    default:
      return !f.object || isObject(v)
  }
}
/** The same, with fields it does not know let through: a feature read back holds more than the schema says. */
const fitsLoosely = (f, v) => f.kind === 'group' && isObject(v) && f.fields.every((x) => (x.fixed ? same(v[x.key], x.fixed.value) : v[x.key] !== undefined || !x.required))

/** A shape only begun, as a tool's box starts one ({ kind: 'point' }): all it has is this shape's, some of it still to be filled in. */
const begins = (f, v) => f.kind === 'group' && isObject(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => f.fields.some((x) => x.key === k && (!x.fixed || same(v[k], x.fixed.value))))

/** What the form holds for a value there already (a feature being edited): every key of it kept, shown or not. */
export function rawOf(fields, value) {
  return groupRaw({ fields, names: namesOf(fields) }, isObject(value) ? value : {}, null, '')
}
const namesOf = (fields) => {
  const f = fields.find((x) => x.formulas)
  return f ? { field: f.key } : null
}

function groupRaw(f, value, formulas, path) {
  const raw = {}
  const names = f.names ?? namesOf(f.fields)
  const here = names && isObject(value[names.field]) ? { map: { ...value[names.field] }, base: path } : names ? null : formulas
  for (const x of f.fields) {
    if (x.rest || x.formulas) continue
    const r = fieldRaw(x, value[x.key], here, path ? `${path}.${x.key}` : x.key)
    if (r !== undefined) put(raw, x.key, r)
  }
  const formula = f.fields.find((x) => x.formulas)
  if (formula && value[formula.key] !== undefined) {
    const map = value[formula.key]
    const r = isObject(map) ? groupRaw({ fields: formula.fields }, here.map, null, '') : new Kept(map)
    if (isObject(map) && !Object.keys(map).length) r[GIVEN] = true
    put(raw, formula.key, r)
  }
  const extra = Object.keys(value).filter((k) => value[k] !== undefined && !f.fields.some((x) => x.key === k && !x.rest))
  const rest = f.fields.find((x) => x.rest)
  if (extra.length && rest) raw[rest.key] = JSON.stringify(Object.fromEntries(extra.map((k) => [k, value[k]])), null, 1)
  else if (extra.length) raw[EXTRA] = Object.fromEntries(extra.map((k) => [k, value[k]]))
  return raw
}

const slotAt = (path, base) => (base ? path.slice(base.length + 1) : path)

/** One field's raw for a value (undefined: none given). */
export function fieldRaw(f, v, formulas = null, path = f.path) {
  if (f.kind === 'expression' && f.slot && formulas) {
    const slot = slotAt(path, formulas.base)
    if (typeof formulas.map[slot] === 'string') {
      const text = formulas.map[slot]
      delete formulas.map[slot]
      return { text, ...(typeof v === 'number' ? { number: v } : {}) }
    }
  }
  if (v === undefined) return undefined
  if (v === null) return f.nullable ? null : new Kept(null)
  if (f.fixed) return same(f.fixed.value, v) ? undefined : new Kept(v)
  if (f.kind === 'json') return f.object && !isObject(v) ? new Kept(v) : JSON.stringify(v, null, 1)
  if (f.kind === 'either') {
    // A word of its own ("fit") is that, not an expression of the name.
    let i = f.variants.findIndex((x) => x.field.fixed && fits(x.field, v))
    if (i < 0) i = f.variants.findIndex((x) => fits(x.field, v))
    if (i < 0) i = f.variants.findIndex((x) => fitsLoosely(x.field, v))
    if (i < 0) i = f.variants.findIndex((x) => begins(x.field, v))
    return i < 0 ? new Kept(v) : { variant: i, raw: fieldRaw(f.variants[i].field, v, formulas, path) }
  }
  if (f.kind === 'group') {
    if (!isObject(v)) return new Kept(v)
    const raw = groupRaw(f, v, formulas, path)
    raw[GIVEN] = true
    return raw
  }
  if (f.kind === 'list') {
    if (!Array.isArray(v) || (f.tuple && v.length !== f.tuple.length)) return new Kept(v)
    const raw = v.map((x, i) => fieldRaw(f.item, x, formulas, `${path}.${f.tuple && f.tuple[0] === 'X' ? 'xyz'[i] : i}`))
    raw[GIVEN] = true
    return raw
  }
  if (!fits(f, v)) return new Kept(v)
  return f.kind === 'number' || f.kind === 'integer' || f.kind === 'expression' ? String(v) : v
}

/** What a form starts with: required fields at their default, a required choice of shapes at its first (or the one a pick fills). */
export function startOf(fields) {
  const raw = {}
  for (const f of fields) {
    // "A number, or fit": the number's box is there to type in at once, whether it is needed or not.
    const number = f.kind === 'either' && !f.required ? f.variants.findIndex((v) => v.field.kind === 'number' || v.field.kind === 'expression') : -1
    const r = f.required ? startField(f) : number >= 0 && f.variants.every((v, i) => i === number || v.field.fixed) ? startVariant(f, number) : undefined
    if (r !== undefined) put(raw, f.key, r)
  }
  return raw
}
export function startField(f) {
  if (f.fixed) return undefined
  if (f.default !== undefined) return fieldRaw(f, f.default)
  if (f.kind === 'group') {
    const raw = startOf(f.fields)
    // { marked: true }: a shape of one switch is chosen by choosing it.
    const shown = f.fields.filter((x) => !x.fixed)
    if (shown.length === 1 && shown[0].kind === 'switch' && shown[0].required) raw[shown[0].key] = true
    return raw
  }
  if (f.kind === 'either') return startVariant(f, Math.max(0, f.variants.findIndex((v) => v.field.kind === 'pick' || v.field.fields?.some((x) => x.required && x.pick === 'point'))))
  if (f.kind === 'list') return Array.from({ length: f.tuple ? f.tuple.length : f.pick || f.rows.min > 4 ? 0 : f.rows.min }, () => (f.tuple ? '' : startField(f.item)))
  return undefined
}
/** A union's raw with this shape chosen. */
export const startVariant = (f, variant) => ({ variant, raw: startField(f.variants[variant].field) })

// ---- From what the form holds to the value to send

/** The value to send, from what the form holds: empty optional fields left out, numbers as numbers, a formula as its text where the engine wants it. */
export function valueOf(fields, raw) {
  return groupValue({ fields, names: namesOf(fields) }, raw ?? {}, null, '')
}

function groupValue(f, raw, formulas, path) {
  const out = {}
  const names = f.names ?? namesOf(f.fields)
  const here = names ? { base: path, found: {} } : formulas
  for (const [k, v] of Object.entries(raw[EXTRA] ?? {})) put(out, k, v)
  for (const x of f.fields) {
    if (x.formulas) continue
    const v = fieldValue(x, raw[x.key], here, path ? `${path}.${x.key}` : x.key)
    if (v === undefined) continue
    if (x.rest) for (const [k, y] of Object.entries(isObject(v) ? v : {})) put(out, k, y)
    else put(out, x.key, v)
  }
  const formula = f.fields.find((x) => x.formulas)
  if (names && raw[names.field] instanceof Kept) put(out, names.field, raw[names.field].value)
  else if (names) {
    const all = { ...(formula ? groupValue({ fields: formula.fields }, raw[formula.key] ?? {}, null, '') : {}), ...here.found }
    if (Object.keys(all).length || out[names.field] !== undefined || raw[names.field]?.[GIVEN]) put(out, names.field, { ...out[names.field], ...all })
  }
  return out
}

/** A union with a box to type in chosen: left empty, it is as if none was. */
const typedShape = (f, raw) => ['number', 'integer', 'expression', 'text'].includes(f.variants[raw.variant].field.kind)

/** Whether a group's raw holds anything a person gave. */
function holds(f, raw) {
  if (raw === undefined || raw === null) return false
  if (raw instanceof Kept) return true
  if (raw[GIVEN]) return true
  if (f.kind === 'group') return raw[EXTRA] !== undefined || f.fields.some((x) => !x.fixed && holds(x, raw[x.key]))
  if (f.kind === 'list') return f.tuple ? raw.some((x) => !blank(textOf(x))) : raw.length > 0
  if (f.kind === 'either') return !typedShape(f, raw) || holds(f.variants[raw.variant].field, raw.raw)
  if (f.kind === 'number' || f.kind === 'integer' || f.kind === 'expression' || f.kind === 'text' || f.kind === 'json') return !blank(textOf(raw))
  return raw !== ''
}

function fieldValue(f, raw, formulas, path) {
  if (raw instanceof Kept) return raw.value
  if (raw === null) return f.nullable ? null : undefined
  if (f.fixed) return f.required ? f.fixed.value : undefined
  switch (f.kind) {
    case 'number':
    case 'integer':
    case 'expression': {
      const text = String(textOf(raw)).trim()
      if (!text) return undefined
      const n = numberOf(text)
      if (!Number.isNaN(n)) return n
      if (!f.slot || !formulas) return text
      formulas.found[slotAt(path, formulas.base)] = text
      // The engine sets the number from the formula; a field it cannot do without still needs one in place.
      if (isObject(raw) && typeof raw.number === 'number') return raw.number
      if (!f.required) return undefined
      return f.over !== undefined ? f.over + 1 : (f.min ?? 0)
    }
    case 'text':
      return blank(raw) ? undefined : String(raw)
    case 'switch':
      return raw ?? (f.required ? (f.default ?? false) : undefined)
    case 'choice': {
      if (blank(raw)) return undefined
      // Typed where no list was given: a number is an id.
      if (f.list !== undefined && typeof raw === 'string' && Number.isInteger(numberOf(raw))) return numberOf(raw)
      return raw
    }
    case 'pick':
      return blank(raw) ? undefined : (pickValue(raw) ?? raw)
    case 'json': {
      if (blank(raw)) return undefined
      const p = parsed(raw)
      return p ? p.value : raw
    }
    case 'group':
      if (!f.required && !holds(f, raw)) return undefined
      return groupValue(f, raw ?? {}, formulas, path)
    case 'list': {
      const rows = raw ?? []
      if (f.tuple ? !holds(f, rows) : !rows.length && !f.required && !rows[GIVEN]) return undefined
      const out = rows.map((x, i) => fieldValue(f.item, x, formulas, `${path}.${f.tuple && f.tuple[0] === 'X' ? 'xyz'[i] : i}`))
      return f.tuple ? out.map((x) => x ?? null) : out.filter((x) => x !== undefined)
    }
    case 'either':
      return raw ? fieldValue(f.variants[raw.variant].field, raw.raw, formulas, path) : undefined
    default:
      return raw
  }
}

/**
 * What to give reverse_feature_update as set for a feature that was one value and is to be another: the fields that
 * differ, null for one emptied. names: the field its formulas go in ('exprs'). All its formulas go with any change, for
 * the engine lets one go when its number comes without it; null lets one go whose number stays, and is refused for one
 * whose number is gone too.
 */
export function changesOf(was, now, names) {
  const out = {}
  for (const k of Object.keys(now)) if (!same(now[k], was[k])) put(out, k, now[k])
  for (const k of Object.keys(was)) if (now[k] === undefined) put(out, k, null)
  if (names && Object.keys(out).length && (now[names] || was[names])) {
    // Of a row that is gone its expression went with it: there is no field to say so of.
    const there = (k) => k.split('.').slice(0, -1).reduce((v, x) => v?.[x], now)
    const gone = Object.keys(was[names] ?? {}).filter((k) => now[names]?.[k] === undefined && !blank(now[k.split('.')[0]]) && there(k))
    const all = { ...Object.fromEntries(gone.map((k) => [k, null])), ...now[names] }
    if (Object.keys(all).length) put(out, names, all)
    else delete out[names]
  }
  return out
}

// ---- What is wrong

/**
 * What is wrong before sending: [{ path, why, … }], the path with a row's number in it ('edges.0.radius').
 * why: 'needed' | 'number' | 'whole' | 'min' { min } | 'max' { max } | 'over' { min } | 'under' { max } | 'json' | 'object' |
 * 'pick' | 'rows' { min } | 'most' { max }. oneOf: fields of which one is wanted; with none, the first is said to be needed.
 */
export function problemsOf(fields, raw, oneOf = []) {
  const out = []
  for (const f of fields) problemsAt(f, (raw ?? {})[f.key], f.rest ? f.path : f.key, out)
  const of = fields.filter((f) => oneOf.includes(f.key))
  if (of.length && !of.some((f) => holds(f, raw?.[f.key]))) out.push({ path: oneOf[0], why: 'needed' })
  return out
}

function problemsAt(f, raw, path, out) {
  const say = (why, more) => out.push({ path, why, ...more })
  if (raw instanceof Kept) {
    if (raw.bad) say('json')
    return
  }
  if (f.fixed || (raw === null && f.nullable)) return
  switch (f.kind) {
    case 'number':
    case 'integer':
    case 'expression': {
      const text = String(textOf(raw)).trim()
      if (!text) {
        if (f.required) say('needed')
        return
      }
      const n = numberOf(text)
      if (Number.isNaN(n)) {
        if (f.kind !== 'expression') say('number')
        return
      }
      if ((f.kind === 'integer' || f.whole) && !Number.isInteger(n)) say('whole')
      else if (f.min !== undefined && n < f.min) say('min', { min: f.min })
      else if (f.over !== undefined && n <= f.over) say('over', { min: f.over })
      else if (f.max !== undefined && n > f.max) say('max', { max: f.max })
      else if (f.under !== undefined && n >= f.under) say('under', { max: f.under })
      return
    }
    case 'text':
    case 'choice':
      if (f.required && blank(raw)) say('needed')
      return
    case 'pick':
      if (blank(raw)) {
        if (f.required) say('needed')
      } else if (pickValue(raw) === undefined) say('pick')
      return
    case 'json': {
      if (blank(raw)) {
        if (f.required) say('needed')
        return
      }
      const p = parsed(raw)
      if (!p) say('json')
      else if ((f.object || f.rest) && !isObject(p.value)) say('object')
      return
    }
    case 'group':
      if (!f.required && !holds(f, raw)) return
      for (const x of f.fields) problemsAt(x, (raw ?? {})[x.key], `${path}.${x.key}`, out)
      // { kind: 'element', id or name }: the schema asks for neither, the engine for one of them.
      if (f.fields.some((x) => x.key === 'id' && x.list && !x.required) && f.fields.some((x) => x.key === 'name') && blank(raw?.id) && blank(raw?.name)) out.push({ path: `${path}.id`, why: 'needed' })
      return
    case 'list': {
      const rows = raw ?? []
      if (f.tuple) {
        if (!holds(f, rows)) {
          if (f.required) say('needed')
          return
        }
        f.tuple.forEach((_, i) => problemsAt(f.item, rows[i], `${path}.${i}`, out))
        return
      }
      if (!rows.length && !f.required && !rows[GIVEN]) return
      if (!rows.length && f.rows.min > 0) say('needed')
      else if (rows.length < f.rows.min) say('rows', { min: f.rows.min })
      else if (rows.length > f.rows.max) say('most', { max: f.rows.max })
      rows.forEach((x, i) => problemsAt(f.item, x, `${path}.${i}`, out))
      return
    }
    case 'either':
      if (raw && (f.required || holds(f, raw))) problemsAt(f.variants[raw.variant].field, raw.raw, path, out)
      else if (f.required) say('needed')
      return
    default:
  }
}

// ---- Picks

/** How near an edge has to pass the point picked, mm, when the engine is asked for it by that point. */
const EDGE_WITHIN = 0.5
const round4 = (p) => p.map((x) => Math.round(x * 1e4) / 1e4)

/**
 * What a pick in the view comes to as this field's value, or undefined where it cannot be said in the engine's form.
 * how: field.pick (a list's rows: theirs). picked: what studio/view.js resolves with, and beside it what a resolver
 * (pickResolver) found: value (the number or fingerprint on the body), body.
 */
export function pickedValue(field, picked) {
  if (!picked) return undefined
  const at = picked.point ?? picked.near ?? picked.at
  switch (field.pick) {
    case 'face':
      return picked.value ?? picked.face
    case 'edge':
      return picked.value ?? (at ? { through: { at: round4(at), within: EDGE_WITHIN } } : undefined)
    case 'point':
      return at ? round4(at) : undefined
    case 'normal':
      return picked.normal ? picked.normal.map((x) => Math.round(x * 1e6) / 1e6) : undefined
    case 'element':
      return picked.id
    case 'plane': {
      const how = field.planes ?? { open: true }
      // A plane fitted to the scan: the element itself, which the plane then follows.
      if (picked.element !== undefined && how.open) return { kind: 'plane', id: picked.element }
      // On the body's face, the plane follows it when the part changes; by a point and a direction it stays where it is.
      if (how.face && picked.value !== undefined && picked.body !== undefined && picked.normal) return { kind: how.face, body: picked.body, face: picked.value }
      if (!picked.normal || !at) return undefined
      if (how.open) return { kind: 'oriented', point: round4(at), normal: picked.normal }
      return { ...(how.kind !== undefined ? { kind: how.kind } : {}), [how.point]: round4(at), normal: picked.normal }
    }
    default:
      return undefined
  }
}

/**
 * Finds a picked face or edge on the engine's bodies: the view's own face number is not the engine's. call(tool, args)
 * runs a tool and answers { ok, json } (session.call, quiet). Answers the pick with body (its id) and value: its number
 * there, or with fingerprint: true its fingerprint, which a feature further up the history needs (its bodies are
 * numbered as they stood before it). Null when the engine finds none there.
 */
export function pickResolver(call, { fingerprint = false } = {}) {
  const ask = async (tool, args) => {
    const r = await call(tool, args)
    return r?.ok === false ? null : (r?.json ?? null)
  }
  return async (kind, picked) => {
    const at = picked?.near ?? picked?.at
    if (!at || (kind !== 'face' && kind !== 'edge')) return picked
    const number = (e) => (fingerprint ? e.fingerprint : e.index)
    // The open edge of a surface, whose body the view knows: the probe would name the solid nearest to it.
    if (kind === 'edge' && picked.open !== undefined) {
      for (const within of [0.02, 0.1, 0.5]) {
        const bodies = (await ask('reverse_body_describe', { body: picked.open, fingerprints: fingerprint, where: { through: { at, within } } }))?.bodies ?? []
        for (const b of bodies) for (const e of b.edgeList ?? []) if (e.faces?.length === 1 && number(e) !== undefined) return { ...picked, body: b.id, value: number(e) }
      }
      return null
    }
    // On a surface it is named too: by itself the engine reads the solids alone.
    const hit = (await ask('reverse_body_probe', { points: [at], ...(picked.sheet === undefined ? {} : { bodies: [picked.sheet] }) }))?.points?.[0]
    const body = hit?.body?.id
    if (body === undefined) return null
    if (kind === 'face') {
      const index = hit.face?.index
      if (!Number.isInteger(index)) return null
      if (!fingerprint) return { ...picked, body, value: index }
      const list = (await ask('reverse_body_describe', { body, edges: false, fingerprints: true, where: { faces: [index] } }))?.bodies?.[0]?.faceList
      const print = list?.find((f) => f.index === index)?.fingerprint
      return print ? { ...picked, body, value: print } : null
    }
    // The nearest edge: looked for ever wider round the point.
    for (const within of [0.02, 0.1, 0.5, 2]) {
      const edges = (await ask('reverse_body_describe', { body, fingerprints: fingerprint, where: { through: { at, within } } }))?.bodies?.[0]?.edgeList ?? []
      const edge = edges[0]
      if (edge) return fingerprint ? (edge.fingerprint ? { ...picked, body, value: edge.fingerprint } : null) : { ...picked, body, value: edge.index }
    }
    return null
  }
}

/** A picked face or edge in short: { what: 'face' | 'edge' | 'faceAt' | 'edgeNear' | 'query', n?, at? }. */
export function shortPick(kind, value) {
  const v = pickValue(value)
  if (typeof v === 'number') return { what: kind, n: v }
  const at = v?.through?.at ?? v?.near?.at ?? v?.mid ?? v?.centroid
  const only = isObject(v) && (v.mid || v.centroid || Object.keys(v).length === 1)
  if (Array.isArray(at) && only) return { what: kind === 'edge' ? 'edgeNear' : 'faceAt', at: at.map((x) => String(Math.round(x * 10) / 10)).join(', ') }
  return { what: 'query' }
}
