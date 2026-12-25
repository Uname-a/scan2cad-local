// SPDX-License-Identifier: AGPL-3.0-only
// The engine's sentences made fit to be read by a person: what only a program
// can use (its tools' names, JSON, its kernel's own errors) taken out by rule,
// a long one by its first sentence with the rest behind it, and the first
// sentence of what it says of a field. No page needed: node tests it.

import { t } from '../i18n.js'
import { labelOf } from './formmodel.js'

/** A tool of the engine's by its name ("reverse.body.check", "scan_qa"): not a file's name ("scan.stl"). */
const TOOL = /\b(?:reverse|element|scan|mesh|history|session|section|deviation|dimension|guide)(?:\.(?!(?:stl|ply|obj|3mf|ste?p|asc|xyz)\b)[a-z]\w*|_[a-z]+)/
/** What is written for a program: such a name, fields in braces, or the work order it is given by its guide. */
const PROGRAM = new RegExp(String.raw`${TOOL.source}|\bcompare_in_deviation\b|\bno plan set\b|\bthe handover\b|\bin the chat\b|\bthe model guide\b|\{\s*"?\w+"?\s*[:,}]`)
/** What the kernel said itself, at an end in brackets: "(Shelling: the kernel refused (…))". */
const KERNEL = /^\([A-Z]\w+ing: /

/** The groups in brackets of a text, outermost, [from, to): open and close say which brackets. */
function groups(text, open = '(', close = ')') {
  const out = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (open.includes(text[i])) {
      if (!depth++) from = i
    } else if (close.includes(text[i]) && depth && !--depth) out.push([from, i + 1])
  }
  return out
}
/** Without the groups that fn says yes to, nor the space before them. */
function without(text, fn, open, close) {
  let out = text
  for (const [a, b] of groups(text, open, close).reverse()) if (fn(text.slice(a, b))) out = out.slice(0, a).trimEnd() + out.slice(b)
  return out
}

/** A text cut where a sentence or a clause ends, never inside brackets: [{ text, sep }], sep what follows it. */
function clauses(text, at = / — |; |(?<=[.!?]) (?=\S)/g) {
  const held = groups(text, '([{', ')]}')
  const out = []
  let from = 0
  for (const m of text.matchAll(at)) {
    if (held.some(([a, b]) => m.index > a && m.index < b)) continue
    out.push({ text: text.slice(from, m.index), sep: m[0] })
    from = m.index + m[0].length
  }
  out.push({ text: text.slice(from), sep: '' })
  return out
}

/** Without the clauses written for a program; where nothing else would be left, the text as it is, or none at all (bare). */
function withoutPrograms(text, bare) {
  if (!PROGRAM.test(text)) return text
  const all = clauses(text)
  const kept = all.filter((c) => !PROGRAM.test(c.text))
  if (!kept.length) return bare ? '' : text
  const out = kept.map((c, i) => c.text + (i < kept.length - 1 ? c.sep : '')).join('')
  return /[.!?)]$/.test(out) ? out : `${out}.`
}

const PLANE_OF = { x: 'YZ', y: 'XZ', z: 'XY' }
/** The engine's names for its features and their numbers, where they are not words: "offsetBody", "angleDeg", "extent.to". */
const NAMES = /(?<![\w“"'.])(?:(?:offset|move)Body|(?:delete|move)Face|cutPlane|(?:angle|draft|helix)Deg|(?:region|extent|exprs)\.[a-z]\w*)(?![\w”"])/g

/** Said better than a rule can: what the engine's words come to, for a person. */
const REWORDED = [
  [/out of memory: the WebAssembly memory could not grow/, () => t('The engine ran out of memory and builds nothing more. Undo this change, restart the engine in the main window’s Settings, then open the part here again.')],
  [/^The (\w+) is missing something it needs — see the feature’s fields\.$/, () => t('Something it needs is missing or does not fit: a size of 0, or the same thing given twice.')],
  [/^(.+) has no closed region — its pieces have to close a loop, their ends coincident\.$/, (m) => t('{name} has no closed outline. Its lines must meet end to end, all the way round: open it with “Edit the sketch” and close the gaps.', { name: m[1] })],
  [/^Nothing of this feature was fitted this session — name the fields to fit/, () => t('There is nothing here to fit again: it can be done to a round, a chamfer, a draft and an extrusion.')],
  [/^The move moves nothing — /, () => t('Nothing would move: give how far to move or to turn, or tick Copy.')],
  // A pick lost by a change above it: what it was is said, and what to do.
  [/^((?:The|A) .+ is gone) \(was: (.+)\)\.$/s, (m) => t('{what} (was: {where}). Pick it again in the feature’s box, or undo the change above it.', { what: m[1], where: m[2] })],
  [/^Reading STEP: .*no shapes found/, () => t('There is no shape in this file to bring in.')],
  [/^The mesh has edges with more than two triangles on them/, () => t('Some edges of the mesh have more than two triangles on them: press Repair on the Mesh tab first.')],
  [/^The faces beside (.+) at \(.*\) lie along its plane: a loft cannot go on from them\.$/, (m) => t('The faces beside “{name}” lie flat along it, so nothing goes on from them. Take Square there, or leave it empty.', { name: m[1] })],
  // A section's place on a curve, and a curve too tight for it: what puts it right, of which the engine tells a program only.
  [/^(.+?)['’]s plane stands ([\d.]+)° off square to it where it starts, more than the ([\d.]+)° it is turned by\. (.+) starts at /, (m) => t('“{name}” is {off}° off square to the start of “{path}” ({most}° at most). Draw it across the start: “With a sketch across its start” in the curve’s box makes a sketch there.', { name: m[1], off: m[2], most: m[3], path: m[4] })],
  [/^(.+?)['’]s (?:plane lies|profile stands) (\S+ \S+) (?:off|aside of) it where it starts.*? (?:reach of|reaches only) \S+ \S+\. (.+?) starts at /, (m) => t('“{name}” lies {far} from the start of “{path}”. Draw it across the start: “With a sketch across its start” in the curve’s box makes a sketch there.', { name: m[1], far: m[2], path: m[3] })],
  [/^(.+) bends (?:to a radius of (\S+ \S+)|too tightly) at (\(.*?\)) and the section reaches (\S+ \S+) to the inside of it/, (m) => (m[2] ? t('“{path}” bends to a radius of {radius}, the section reaches {reach} inwards. Take a smaller section or a gentler path: for a curve, “One smooth curve” or fewer places. It is at {at}.', { path: m[1], radius: m[2], reach: m[4], at: m[3] }) : t('“{path}” bends too tightly for a section that reaches {reach} inwards. Take a smaller section or a gentler path: for a curve, “One smooth curve” or fewer places. It is at {at}.', { path: m[1], reach: m[4], at: m[3] }))],
  [/^The face has (\d+) rims: this is the longest\. A point beside another picks that one \(near\)\.$/, (m) => t('The face has {n} rims: this is the longest. A click beside another picks that one.', { n: m[1] })],
  [/^The surface ends (\S+ \S+) from the curve at (\(.*?\)): there is nothing to carry it on over\./, (m) => t('The surface ends {far} from the curve at {at}. Take a smaller distance or the other side, or a curve further from the edge.', { far: m[1], at: m[2] })],
  [/^(.+) turns a corner of ([\d.]+)° at (\(.*?\)): a section cannot follow it round\./, (m) => t('“{path}” turns a corner of {deg}° at {at}, which the section cannot follow. Round it (for a curve, “One smooth curve”), or sweep each side on its own and join them.', { path: m[1], deg: m[2], at: m[3] })],
  [/^no place over T to point at$/, () => t('No place lies outside the tolerance.')],
  [/^weakDeg \(([\d.]+)\) is over strongDeg \(([\d.]+)\)/, (m) => t('“Weak” ({a}°) must be smaller than “Strong” ({b}°).', { a: m[1], b: m[2] })],
  [/^(.+) make no dimension on their own — name a type\.$/, (m) => t('{name} cannot be measured like this: choose a type, or add what to measure to.', { name: m[1] })],
]

/** An engine's message without what only a program can use: the tools it names, JSON, the kernel's own errors, its features' numbers. bare: nothing where all of it was for a program. */
export function plainly(said, { bare = false } = {}) {
  let text = String(said ?? '').trim()
  for (const [is, words] of REWORDED) {
    const m = is.exec(text)
    if (m) return words(m)
  }
  text = text.replace(/(?:plane )?\{ kind: "world", axis: "([xyz])", offset: (-?[\d.]+) \}/g, (_, axis, n) => `${PLANE_OF[axis]} plane at ${axis.toUpperCase()} = ${n} mm`)
  // What was found on trying says it better than what was read off the body before.
  text = text.replace(/^(Read off the body before .*?) What the \w+['’]s tries found: (.*)$/s, '$2 $1')
  // Its own window for elements, which nobody sees.
  text = text.replace('check the line in Measure before', 'check that line before')
  // It is drawn in the engine's own view, which nobody sees.
  text = text.replace(/(?: —|,) (?:drawn|marked|outlined) red on the part\b/g, '')
  // Rows or an object as JSON after a colon: what they hold is for a program to choose from.
  text = without(text, (g) => /^\[?\{\s*"/.test(g), '[{', ']}').replace(/:$/, '.')
  text = without(text, (g) => PROGRAM.test(g) || KERNEL.test(g) || /^\((?:(?:feature|body) \d+|step \d+(?:, [^()]*)?|limit)\)$/.test(g))
  // The same inside a bracket that stays: "(plane, made by Pocket (feature 66))".
  text = text.replace(/ \(feature \d+\)/g, '')
  text = withoutPrograms(text, bare)
  return text
    .replace(NAMES, (x) => (x.includes('.') ? `“${x.split('.').map(labelOf).join(' › ')}”` : labelOf(x).toLowerCase()))
    .replace(/\bsource elements?\b/g, (x) => x.replace('source ', ''))
    .replace(/\bthe op\b/g, 'the operation')
    .replace(/\ba (?=(?:extrude|extract|offset)\b)/g, 'an ')
    .trim()
}

/** The answers' names that hold advice for a program, or why it was not given one: what to run next, what to tell the person. */
const ADVICE = new Set(['next', 'say', 'targetWhy', 'pictureWhy', 'planWarning'])
/** The names whose text somebody gave, or a file has: never read as the engine's words. */
const GIVEN = new Set(['name', 'madeBy', 'fileName', 'path', 'text', 'mimeType', 'topic', 'title'])
/** The gates the engine puts before a program's first feature: "no plan set: …; the model guide's §2 Building was not read: …". */
const GATE = /(?:^|; )(?:no plan set\b|the model guide['’]s\b).*$/s

/** An answer's text as a person reads it; '' where it was all for a program. */
function answerText(said) {
  const text = said.replace(GATE, '')
  // A finding begins with its kind: "nearParallel 0.65° at …"; others stand in it: "onDatum", "maxRms".
  return text && plainly(text, { bare: true }).replace(/^[a-z]+[A-Z]\w*(?= )/, (x) => labelOf(x)).replace(/(?<![\w“"'.])[a-z]+[A-Z][a-z]\w*/g, (x) => labelOf(x).toLowerCase())
}

/** An engine's answer as a person may read it: every text in it put plainly, and what only sends a program on left out. undefined where nothing is left. */
export function forPerson(value, key = '') {
  if (typeof value === 'string') return GIVEN.has(key) ? value : answerText(value) || undefined
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((x) => forPerson(x, key)).filter((x) => x !== undefined)
  const out = {}
  for (const [k, v] of Object.entries(value)) {
    // "target: null" with its why is a thing never set.
    if (ADVICE.has(k) || (v === null && ADVICE.has(`${k}Why`) && `${k}Why` in value)) continue
    const said = forPerson(v, k)
    if (said !== undefined) out[k] = said
  }
  return Object.keys(out).length || !Object.keys(value).length ? out : undefined
}

/** Longer than this, a text is shown by its first sentence. */
const LONG = 190
/** The sentences worth reading before the rest: how far it would go, and what to try. */
const WORTH = /^(?:(?:It|They) \w+(?: inward| outward)? (?:(?:at a wall of|by) up to |at a wall of [\d.]+ mm at least)|(?:Try|Pick|Check|Choose) )/

/** The first whole pieces of a text that come to at least so many characters, at most so many; null where none do. */
function cutAt(s, at, least, most) {
  let n = 0
  for (const c of clauses(s, at)) {
    const end = n + c.text.length
    if (end > most) return null
    if (end >= least) return s.slice(0, end)
    n = end + c.sep.length
  }
  return null
}
/** The same, as much of it as goes. */
function mostOf(s, at, least, most) {
  let n = 0
  let best = null
  for (const c of clauses(s, at)) {
    const end = n + c.text.length
    if (end > most) break
    if (end >= least) best = s.slice(0, end)
    n = end + c.sep.length
  }
  return best
}
const ended = (s) => (/[.!?…]$/.test(s) ? s : `${s.replace(/\s*[;:,—]$/, '')}.`)

/** A long text as { head, rest }: its first sentence with what is worth reading first; rest the whole of it, '' where it is short enough as it is. */
export function folded(text) {
  const s = String(text ?? '').trim()
  if (s.length <= LONG) return { head: s, rest: '' }
  const cut = cutAt(s, /(?<=[.;:]) (?=\S)/g, 30, LONG) ?? mostOf(s, / — |, /g, 30, LONG)
  if (!cut) return { head: `${s.slice(0, LONG - 30).trimEnd()}…`, rest: s }
  const worth = clauses(s.slice(cut.length).trim(), /(?<=[.!?]) (?=[A-Z])/g).map((c) => c.text.split(' — ')[0]).find((c) => WORTH.test(c) && c.length < 160)
  return { head: [ended(cut), worth && ended(worth)].filter(Boolean).join(' '), rest: s }
}

/** What is said of a field: the first sentence of the engine's description, without what is for a program, short enough to be listened to. */
export function shortHelp(help = '') {
  let s = without(String(help).trim(), (g) => PROGRAM.test(g)).replace(/(?:,| —)? by (?:its )?(?:id or name|name or id)\b/g, '')
  // "ray: … sphere: …" says each choice in turn: the first alone would say half.
  const choices = /^["“]?\w+["”]?(?: \(the default\))?: /.test(s) && s.length <= 220 && !PROGRAM.test(s)
  if (!choices) s = clauses(s, /(?<=[.;]) (?=\S)/g)[0].text
  if (PROGRAM.test(s)) {
    // As far as it goes before what is for a program.
    const parts = clauses(s, / — |; |: |, /g)
    const till = parts.findIndex((c) => PROGRAM.test(c.text))
    s = parts.slice(0, till).map((c, i) => c.text + (i < till - 1 ? c.sep : '')).join('')
  }
  s = s.replace(/^(?:mm²?|in|°|degrees)(?: — | (?=[a-z]))(.)/, (_, c) => c.toUpperCase()).replace(/\b[a-z]+[A-Z]\w*/g, (x) => labelOf(x).toLowerCase())
  if (/^(?:mm²?|in|°|degrees|(?:T, )?± ?mm)?\W*$/i.test(s)) return ''
  if (s.length > 160 && !choices) s = mostOf(s, / — |; |: /g, 30, 160) ?? mostOf(s, /, /g, 30, 160) ?? `${s.slice(0, 159).trimEnd()}…`
  return ended(s)
}
