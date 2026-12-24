// SPDX-License-Identifier: AGPL-3.0-only
// What is measured on one part checked against its CAD part, as a list kept
// with it (CAPTURE.md Y48, Y49): named points, chosen faces with their own
// tolerance, and sizes with their limits. A point clicked in the window, one
// typed and one from a CSV are the same record; a plan (plans.js) is this
// list under a name. Read off the scan by measured.js; here the list is
// checked, changed, counted into the part's verdict, and written into its
// result, its tables and its CSVs.
//
// In a job (job.measure) and a plan alike:
//   { points: [{ id, name, at, normal, tolMm, from: 'csv' | 'typed' | 'click' }],
//     faces:  [{ id, name, faces: [{ index, kind, at, way, area, radius? }], tolMm }],
//     sizes:  [{ id, name, kind, nominal, lower, upper, a: [face], b: [face] | null,
//                cut: { plane, offset } }],  only where it is read on a cut through the part (cuts.js)
//     list,    the CSV whose points were taken in, by its fingerprint: read once
//     datums: [{ letter: 'A' | 'B' | 'C', faces: [face] }] }   all three, or none: what the scan is set by
//                                                              (datums.js, ROADMAP B7), else by the best fit
//
// An item's unknown fields are left out here, a list's are kept.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { mark } from '../public/i18n.js'
import { csvOf } from './csv.js'
import { cutIn, cutName } from './cuts.js'
import { LETTERS } from './datums.js'
import { PASS_PCT } from './inspect.js'
import { MAX_POINTS, pointsCsv, pointsWords } from './points.js'

export const MAX_FACES = 100
export const MAX_SIZES = 200
const MOST = { points: MAX_POINTS, faces: MAX_FACES, sizes: MAX_SIZES }
/** A kind's first letter names one with no name given: P1, F1, S1. */
const LETTER = { points: 'P', faces: 'F', sizes: 'S' }
export const KINDS = Object.keys(MOST)

const bad = (why) => Object.assign(new Error(why), { status: 400 })
const three = (v) => (Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e5) ? v.map(Number) : null)
const tolOf = (v) => (Number(v) > 0 && Number(v) < 100 ? Number(v) : null)
const limitOf = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) && Math.abs(Number(v)) < 1e5 ? Number(v) : NaN)
const facesIn = (list) =>
  Array.isArray(list) && list.length && list.length <= 500 && list.every((f) => Number.isInteger(f?.index) && typeof f.kind === 'string' && three(f.at) && three(f.way) && f.area > 0)
    ? list.map((f) => ({ index: f.index, kind: f.kind.slice(0, 20), at: three(f.at), way: three(f.way), area: Number(f.area), ...(f.radius > 0 ? { radius: Number(f.radius) } : {}) }))
    : null

/** The three datums as kept, in their order, or null where they are not three. */
export function datumsOf(list) {
  if (!Array.isArray(list) || list.length !== 3) return null
  const out = LETTERS.map((letter) => ({ letter, faces: facesIn(list.find((d) => d?.letter === letter)?.faces) }))
  return out.every((d) => d.faces) ? out : null
}
/** The list with the scan set by three datums ([{ letter, faces }]), or by the best fit again (null). */
export function withDatums(m, list) {
  const rest = { ...noItems(), ...m }
  delete rest.datums
  if (!list) return rest
  const datums = datumsOf(list)
  if (!datums) throw bad('Pick the faces of all three datums: A, B and C.')
  return { ...rest, datums }
}

/** The list with nothing in it. */
export const noItems = () => ({ points: [], faces: [], sizes: [] })
export const countOf = (m) => KINDS.reduce((n, k) => n + (m?.[k]?.length ?? 0), 0)

/** One item as kept, or an error said plainly. kind: 'points', 'faces' or 'sizes'. */
export function itemOf(kind, x) {
  const id = typeof x?.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : crypto.randomBytes(4).toString('hex')
  const name = String(x?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
  if (kind === 'points') {
    const at = three(x?.at)
    if (!at) throw bad('A point needs x, y and z, in millimetres on the CAD part.')
    const n = three(x.normal)
    const l = n ? Math.hypot(...n) : 0
    return { id, name, at, normal: l > 1e-9 ? n.map((v) => v / l) : null, tolMm: tolOf(x.tolMm), from: ['csv', 'typed', 'click'].includes(x.from) ? x.from : 'typed' }
  }
  if (kind === 'faces') {
    const faces = facesIn(x?.faces)
    if (!faces) throw bad('Pick the faces first.')
    return { id, name, faces, tolMm: tolOf(x.tolMm) }
  }
  if (kind === 'sizes') {
    const a = facesIn(x?.a)
    const b = x?.b ? facesIn(x.b) : null
    if (!a || (x.b && !b) || !['diameter', 'radius', 'distance', 'length', 'angle'].includes(x.kind)) throw bad('Pick one round face, or two faces, for a size.')
    const [lower, upper] = [limitOf(x.lower), limitOf(x.upper)]
    if (Number.isNaN(lower) || Number.isNaN(upper)) throw bad('A limit is a number, or left empty.')
    if (lower === null && upper === null) throw bad('A size needs a limit, at least one.')
    if (lower !== null && upper !== null && lower > upper) throw bad('The lower limit is above the upper one.')
    const cut = cutIn(x.cut)
    if (x.cut && !cut) throw bad('A cut is square to X, Y or Z, at a place along it.')
    return { id, name, kind: x.kind, nominal: Number(x.nominal), lower, upper, a, b, ...(cut ? { cut } : {}) }
  }
  throw bad('No such kind of measurement.')
}

/** The item with a name none other of its kind has: its own, or the next of its letter. */
function named(m, kind, item) {
  const taken = new Set(m[kind].filter((x) => x.id !== item.id).map((x) => x.name))
  let { name } = item
  for (let i = 1; !name; i++) if (!taken.has(`${LETTER[kind]}${i}`)) name = `${LETTER[kind]}${i}`
  if (taken.has(name)) throw bad(`${name} is named already.`)
  return { ...item, name }
}

/** The list as kept in a file or sent whole: each item checked, those that are not one left out. */
export function itemsOf(m) {
  const out = { ...(m && typeof m === 'object' ? m : {}), ...noItems() }
  delete out.datums
  const datums = datumsOf(m?.datums)
  if (datums) out.datums = datums
  for (const k of KINDS)
    for (const x of Array.isArray(m?.[k]) ? m[k].slice(0, MOST[k]) : []) {
      try {
        out[k].push(named(out, k, itemOf(k, x)))
      } catch {
        /* not one */
      }
    }
  return out
}

/** The list with an item added, or changed where one has its id: { measure, item }. */
export function withItem(m, kind, x) {
  if (!KINDS.includes(kind)) throw bad('No such kind of measurement.')
  const base = { ...noItems(), ...m }
  const item = named(base, kind, itemOf(kind, x))
  const at = base[kind].findIndex((o) => o.id === item.id)
  if (at < 0 && base[kind].length >= MOST[kind]) throw bad(`There are ${MOST[kind]} already.`)
  return { measure: { ...base, [kind]: at < 0 ? [...base[kind], item] : base[kind].map((o, i) => (i === at ? item : o)) }, item }
}

/** The list without an item, or null where there is none by that id. */
export function withoutItem(m, id) {
  if (id === 'datums' && m?.datums) return withDatums(m, null)
  if (!KINDS.some((k) => m?.[k]?.some((x) => x.id === id))) return null
  return { ...m, ...Object.fromEntries(KINDS.map((k) => [k, (m[k] ?? []).filter((x) => x.id !== id)])) }
}

/**
 * The list with a CSV's points taken in ({ file, sha256, points } as points.js reads them), once: a run again does not
 * bring back one taken off since. Another CSV's take the place of the last one's.
 */
export function withList(m, csv) {
  const base = { ...noItems(), ...m }
  if (!csv?.points?.length || base.list?.sha256 === csv.sha256) return base
  const points = base.points.filter((p) => p.from !== 'csv')
  const taken = new Set(points.map((p) => p.name))
  const fresh = csv.points.filter((p) => !taken.has(p.name)).map((p) => itemOf('points', { ...p, from: 'csv' }))
  return { ...base, points: [...points, ...fresh].slice(0, MAX_POINTS), list: { file: csv.file, sha256: csv.sha256 } }
}

// ------------------------------------------------------------ into the verdict

const WHAT = {
  points: { list: (r) => r?.points, one: 'named point', many: 'named points', out: 'outside their tolerance' },
  faces: { list: (r) => r?.list, one: 'chosen face', many: 'chosen faces', out: 'outside their tolerance' },
  sizes: { list: (r) => r?.list, one: 'size', many: 'sizes', out: 'outside their limits' },
}
/** What was read of a kind (result.inspect), item by item. */
export const readOf = (inspect, kind) => WHAT[kind].list(inspect?.[kind]) ?? []
const namesOf = (list, v) => list.filter((x) => x.verdict === v).slice(0, 6).map((x) => x.name).join(', ')

/**
 * The part's verdict with what was measured on it (points, faces, sizes, as result.inspect has them): one outside its
 * tolerance or its limits fails the part; one its own ± could take either way leaves a pass "cannot be told", and so
 * does, for a plan (every: true), one that could not be read. Else those with no scan under them change nothing.
 */
export function withMeasured(verdict, inspect, { every = false } = {}) {
  if (!verdict) return verdict
  const groups = KINDS.map((k) => ({ ...WHAT[k], rows: readOf(inspect, k) })).filter((g) => g.rows.length)
  const rest = verdict.words.replace(/^(Pass|Fail|Cannot be told): /, '')
  const say = (v, words) =>
    groups
      .filter((g) => g.rows.some((x) => x.verdict === v))
      .map((g) => `${g.rows.filter((x) => x.verdict === v).length} of the ${g.rows.length} ${g.rows.length === 1 ? g.one : g.many} ${words ?? g.out} (${namesOf(g.rows, v)})`)
  const out = say('out')
  if (out.length) return { ...verdict, pass: false, untold: false, words: `Fail: ${out.join('; ')}. ${rest}` }
  if (verdict.pass !== true) return verdict
  const open = [...say('untold', 'within their own ± of a limit'), ...(every ? say('none', 'could not be read off the scan') : [])]
  return open.length ? { ...verdict, pass: null, untold: true, words: `Cannot be told: ${open.join('; ')}. ${rest}` } : verdict
}

const LIST_WORDS = { gone: 'is not on this CAD part', missing: 'has no scan on it to be set by' }
/** Why the scan could not be set by its datums, in words. */
export function notSetWords(d) {
  const which = d.gone ?? d.missing
  if (which?.length) return `datum ${which.join(' and ')} ${LIST_WORDS[d.gone ? 'gone' : 'missing']}`
  return d.letter ? `datum ${d.letter} does not set the part` : 'the faces of the CAD part could not be read'
}

/**
 * The whole part's verdict with the scan set by its datums (measured.js: result.inspect.datums), judged as the best
 * fit's is (inspect.js inspectVerdict), each reading's error with the datums' own ± in it. A scan that could not be set
 * cannot be told, whatever the best fit says.
 */
export function datumVerdict(d, whole) {
  const T = d.T ?? whole.T
  const base = { T, passPct: PASS_PCT, errorMm: null, datums: true }
  if (!d.set) return { ...base, pass: null, untold: true, withinT: null, words: `Cannot be told: the scan could not be set by its datums (${notSetWords(d)}), so nothing was read from them. By best fit: ${whole.withinT.toFixed(1)} % of it within ±${T} mm.` }
  const pass = d.lowPct >= PASS_PCT ? true : d.highPct < PASS_PCT ? false : null
  const own = `the datums' own ± is up to ${d.u} mm`
  const said = `${d.withinT.toFixed(1)} % of the scan within ±${T} mm of the CAD part, set by the datums A, B and C`
  const fit = `by best fit ${whole.withinT.toFixed(1)} %`
  const words =
    pass === true ? `Pass: ${said} (the mark is ${PASS_PCT} %; ${own}; ${fit}).` : pass === false ? `Fail: ${said}, under the mark of ${PASS_PCT} % (${own}; ${fit}).` : `Cannot be told: ${said}, against the mark of ${PASS_PCT} %, but ${own}, which with the scanner's error could take it either way: ${d.lowPct.toFixed(1)} to ${d.highPct.toFixed(1)} % (${fit}).`
  return { ...base, pass, untold: pass === null, withinT: d.withinT, lowPct: d.lowPct, highPct: d.highPct, words }
}
/** The verdict the whole part has by itself: by its datums where it has them, else by the best fit. */
export const wholeOf = (inspect) => inspect?.datums?.verdict ?? inspect?.whole ?? inspect?.verdict ?? null

/**
 * What was read (measured.js measureItems) taken into a run's result: its tables, and the verdict of the whole part
 * (kept apart as inspect.whole, so a measurement added later is judged with it) taken together with theirs. Set by
 * datums, the whole part is judged as it lies by them.
 */
export function takeMeasured(result, read, { measure = null, every = false, unfit = null } = {}) {
  const i = result.inspect
  i.whole ??= i.verdict
  for (const k of [...KINDS, 'datums', 'unfit']) delete i[k]
  // What a study of the plan (repeatability.js) found the measuring not fit for, of what is measured here.
  const shaky = (unfit ?? []).filter((x) => [...(measure?.points ?? []), ...(measure?.sizes ?? [])].some((m) => m.id === x.id))
  if (shaky.length) i.unfit = shaky
  if (read?.points) {
    const { list, ...n } = read.points
    i.points = { file: measure?.list?.file ?? null, points: list, ...n }
  }
  if (read?.faces) i.faces = read.faces
  if (read?.sizes) i.sizes = read.sizes
  if (read?.datums) i.datums = { ...read.datums, verdict: datumVerdict(read.datums, i.whole) }
  i.verdict = withMeasured(wholeOf(i), i, { every })
  return result
}

/** The log's line of it, or null. */
export function measuredWords(inspect) {
  const say = KINDS.map((k) => {
    const rows = readOf(inspect, k)
    if (!rows.length) return null
    const n = inspect[k]
    return `${{ points: 'named points', faces: 'chosen faces', sizes: 'sizes' }[k]}: ${n.in} of ${rows.length} within${n.out ? `, ${n.out} outside` : ''}${n.untold ? `, ${n.untold} cannot be told` : ''}${n.none ? `, ${n.none} not read` : ''}`
  }).filter(Boolean)
  const d = inspect?.datums
  if (d) say.unshift(d.set ? `set by the datums A, B and C, ${d.movedMm} mm and ${d.turnedDeg}° from the best fit` : `not set by its datums: ${notSetWords(d)}`)
  return say.length ? `Measured: ${say.join('; ')}` : null
}

// ------------------------------------------------------------ into the papers

const VERDICT = { in: mark('within'), out: mark('outside'), untold: mark('cannot be told'), none: mark('no scan there') }
const KIND = { diameter: mark('diameter'), radius: mark('radius'), distance: mark('distance'), length: mark('length over its ends'), angle: mark('angle') }
const SHAPE = { plane: mark('flat face'), bore: mark('hole'), boss: mark('pin'), cylinder: mark('round face') }
const RESULT = { in: mark('pass'), out: mark('fail'), untold: mark('cannot be told'), none: mark('not measured') }

/**
 * All that is measured as the numbered characteristics of a first-article check: [{ no, name, what, unit, nominal, lower,
 * upper, tolMm, value, u, off (from nominal), verdict, seenPct }], points, faces, sizes. A face is held to a share: its
 * value is how much of it is within tolMm.
 */
export function characteristicsOf(inspect) {
  const of = {
    points: (p) => ({ what: 'point', unit: 'mm', nominal: 0, lower: -p.tolMm, upper: p.tolMm, tolMm: p.tolMm, value: p.deviationMm ?? null, u: p.u ?? null, off: p.deviationMm ?? null }),
    faces: (f) => ({ what: 'face', unit: '%', nominal: null, lower: PASS_PCT, upper: null, tolMm: f.tolMm, value: f.withinPct ?? null, u: null, off: null }),
    sizes: (s) => ({ what: s.kind, ...(s.cut ? { cut: s.cut } : {}), unit: s.kind === 'angle' ? '°' : 'mm', nominal: s.nominal ?? null, lower: s.lower ?? null, upper: s.upper ?? null, tolMm: null, value: s.value ?? null, u: s.u ?? null, off: s.value == null || s.nominal == null ? null : Number((s.value - s.nominal).toFixed(4)) }),
  }
  return KINDS.flatMap((k) => readOf(inspect, k).map((x) => ({ name: x.name, ...of[k](x), verdict: x.verdict, seenPct: x.seenPct ?? null }))).map((x, i) => ({ no: i + 1, ...x }))
}

/** Rows a paper shows of one table; the CSV has them all. */
const SHOWN = 60

/**
 * The tables of what was measured, for the PDF and the Markdown report alike: [{ title, note, heads: [{ text, num }],
 * rows: [{ cells, out }], more }]. t and sz: the report's translator and its unit (public/lengths.js).
 */
export function measuredTables(inspect, { t, sz }) {
  const out = []
  if (!inspect) return out
  const mm = (v) => (typeof v === 'number' ? sz.num(v, 3) : '—')
  const at = (p) => (p ? p.map((v) => sz.num(v, 3)).join(', ') : '—')
  const pct = (v) => (typeof v === 'number' ? v.toFixed(1) : '—')
  const onCut = (x) => (x.cut ? `, ${cutName(x.cut, mm)}` : '')
  const word = (x) => (x.gone ? t(mark('not on this CAD part')) : t(VERDICT[x.verdict]))
  // Where no check of the scanner is on record, each ± is the scan's own scatter alone.
  const scanners = inspect.check
    ? t(mark('Each value has its own ±, at 95 in 100: from the scatter of its points, how much of it was seen, and the scanner’s error by its last check.'))
    : t(mark('Each value has its own ±, at 95 in 100, from the scatter of its points and how much of it was seen. No check of the scanner is on record, so its own error is not in it.'))
  // Brought back to 20 °C (parttemp.js): what that leaves open, by each value's own length.
  const own = (inspect.whole ?? inspect.verdict)?.tempMm ? `${scanners} ${t(mark('What bringing the part back to 20 °C leaves open is in it too, by the length it is of.'))}` : scanners
  const add = (title, note, heads, all, cells) =>
    out.push({ title: t(title), note: `${note} ${own}`, heads: heads.map(([text, num]) => ({ text: sz.words(t(text)), num: Boolean(num) })), rows: all.slice(0, SHOWN).map((x) => ({ cells: cells(x), out: x.verdict === 'out' })), more: Math.max(0, all.length - SHOWN) })
  const d = inspect.datums
  if (d) {
    const note = d.set
      ? sz.words(t(mark('The scan is set by these three, A before B before C, {mm} mm and {deg}° from where the best fit had it. The points, faces and sizes below and the verdict are read from there; the colour map, the places on it, the sections and the angles by the best fit. The datums’ own ± is up to {u} mm, and in each value’s.'), { mm: d.movedMm, deg: d.turnedDeg, u: d.u }))
      : t(mark('The scan could not be set by these three ({which}), so nothing below was read.'), { which: [...(d.gone ?? d.missing ?? [d.letter ?? '—'])].join(', ') })
    out.push({
      title: t(mark('Datums')),
      note,
      heads: [[mark('Datum')], [mark('What')], [mark('Where (x, y, z mm)')], [mark('Points read'), 1], [mark('Scatter, mm'), 1], [mark('Seen, %'), 1]].map(([text, num]) => ({ text: sz.words(t(text)), num: Boolean(num) })),
      rows: d.list.map((x) => ({ cells: [x.letter, `${t(SHAPE[x.side] ?? SHAPE[x.kind] ?? x.kind)}${x.radius ? sz.words(` Ø${(2 * x.radius).toFixed(3)} mm`) : ''}`, at(x.at ?? x.face), x.n ?? '—', mm(x.scatterMm), pct(x.seenPct)], out: !d.set && (d.gone ?? d.missing ?? [d.letter]).includes(x.letter) })),
      more: 0,
    })
    const all = characteristicsOf(inspect)
    const by = (x, v, sign = '') => (typeof v !== 'number' ? '—' : x.unit === '%' ? `${v.toFixed(1)} %` : `${sign && v > 0 ? sign : ''}${x.unit === '°' ? `${v.toFixed(3)}°` : mm(v)}`)
    const what = { point: mark('point, along its normal'), face: mark('face'), ...KIND }
    if (all.length)
      out.push({
        title: t(mark('First article')),
        note: t(mark('Every characteristic, numbered as in its CSV, from the datums A, B and C.')),
        heads: [[mark('No.')], [mark('Characteristic')], [mark('What')], [mark('On the CAD part'), 1], [mark('Lower'), 1], [mark('Upper'), 1], [mark('Measured'), 1], [mark('Its own ±'), 1], [mark('Off nominal'), 1], [mark('Result')]].map(([text, num]) => ({ text: sz.words(t(text)), num: Boolean(num) })),
        rows: all.slice(0, SHOWN).map((x) => ({ cells: [x.no, x.name, `${t(what[x.what] ?? x.what)}${x.what === 'face' ? ` ±${mm(x.tolMm)}` : ''}${onCut(x)}`, by(x, x.nominal), by(x, x.lower), by(x, x.upper), by(x, x.value), by(x, x.u), by(x, x.off, '+'), t(RESULT[x.verdict])], out: x.verdict === 'out' })),
        more: Math.max(0, all.length - SHOWN),
      })
  }
  const pts = inspect.points
  if (pts?.points?.length)
    add(
      mark('Named points'),
      `${pointsWords(pts, t)}. ${t(mark('Each read where the scan meets the line through it along its normal; deviation outward +.'))}`,
      [[mark('Point')], [mark('Nominal (x, y, z mm)')], [mark('Deviation, mm'), 1], [mark('Its own ±'), 1], [mark('Tolerance ±'), 1], [mark('Verdict')]],
      pts.points,
      (p) => [p.name, at(p.nominal), mm(p.deviationMm), mm(p.u), mm(p.tolMm), word(p)],
    )
  const faces = readOf(inspect, 'faces')
  if (faces.length)
    add(
      mark('Chosen faces'),
      t(mark('A face is within its tolerance where at least 99 % of the scan on it is.')),
      [[mark('Face')], [mark('Tolerance ±'), 1], [mark('Within it, %'), 1], [mark('Mean, mm'), 1], [mark('Its own ±'), 1], [mark('Farthest, mm'), 1], [mark('Seen, %'), 1], [mark('Verdict')]],
      faces,
      (f) => [f.name, mm(f.tolMm), pct(f.withinPct), mm(f.meanMm), mm(f.u), mm(f.worstMm), pct(f.seenPct), word(f)],
    )
  const sizes = readOf(inspect, 'sizes')
  if (sizes.length) {
    const by = (s, v) => (s.kind === 'angle' ? (typeof v === 'number' ? `${v.toFixed(3)}°` : '—') : mm(v))
    add(
      mark('Sizes'),
      t(mark('Each fitted to the scan on its faces, their edges left out.')),
      [[mark('Size')], [mark('What')], [mark('On the CAD part'), 1], [mark('Lower'), 1], [mark('Upper'), 1], [mark('Measured'), 1], [mark('Its own ±'), 1], [mark('Seen, %'), 1], [mark('Verdict')]],
      sizes,
      (s) => [s.name, `${t(KIND[s.kind] ?? s.kind)}${onCut(s)}`, by(s, s.nominal), by(s, s.lower), by(s, s.upper), by(s, s.value), by(s, s.u), pct(s.seenPct), word(s)],
    )
  }
  return out
}

/** The names given to what was measured, and its list's file: left as they are where a paper turns mm to inches. */
export const measuredNames = (inspect) => (inspect ? [inspect.points?.file, ...KINDS.flatMap((k) => readOf(inspect, k).map((x) => x.name))] : [])

/** What a repeatability study found the measuring not fit for (CAPTURE.md Y93), in words, or null. */
export function unfitWords(inspect, t) {
  if (!inspect?.unfit?.length) return null
  return t(mark('Not fit to be measured this way: {which}. A repeatability study of this plan found that over 30 % of the tolerance is taken by the scatter from scan to scan and person to person, so a pass or fail of these says little.'), { which: inspect.unfit.map((x) => `${x.name} (${Math.round(100 * x.share)} %)`).join(', ') })
}

const moreWords = (n, t) => t(mark('And {n} more, in the CSV beside this report.'), { n })

/** The tables as the inspection report on paper has them (inspection.js), HTML. */
export function measuredHtml(inspect, { t, sz, esc }) {
  const cls = (h, out) => [h.num ? 'n' : '', out ? 'warning' : ''].filter(Boolean).join(' ')
  const cell = (tag, text, c) => `<${tag}${c ? ` class="${c}"` : ''}>${esc(text)}</${tag}>`
  const unfit = unfitWords(inspect, t)
  const tables = measuredTables(inspect, { t, sz })
    .map((x) => {
      const rows = x.rows.map((r) => `<tr>${r.cells.map((c, i) => cell('td', c, cls(x.heads[i], r.out && i === r.cells.length - 1))).join('')}</tr>`)
      return `<h2>${esc(x.title)}</h2><p class="note">${esc(x.note)}</p><table><thead><tr>${x.heads.map((h) => cell('th', h.text, cls(h))).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>${x.more ? `<p class="note">${esc(moreWords(x.more, t))}</p>` : ''}`
    })
    .join('\n')
  return unfit ? `<p class="warning">${esc(unfit)}</p>\n${tables}` : tables
}

/** The tables as the Markdown report has them (report.js): its lines. */
export function measuredMarkdown(inspect, { t, sz }) {
  const row = (cells) => `| ${cells.map((c) => String(c).replace(/\|/g, '/')).join(' | ')} |`
  const unfit = unfitWords(inspect, t)
  const tables = measuredTables(inspect, { t, sz }).flatMap((x) => [`**${x.title}.** ${x.note}`, '', row(x.heads.map((h) => h.text)), `| ${x.heads.map((h) => (h.num ? '---:' : '---')).join(' | ')} |`, ...x.rows.map((r) => row(r.cells)), '', ...(x.more ? [moreWords(x.more, t), ''] : [])])
  return unfit ? [`**${unfit}**`, '', ...tables] : tables
}

/** The faces and sizes measured, as a CSV: one line each, mm (an angle: degrees). */
export function measuredCsv(inspect) {
  const rows = [['what', 'name', 'nominal', 'lower', 'upper', 'measured', 'plus_minus', 'within_pct', 'farthest_mm', 'seen_pct', 'points_read', 'verdict', 'cut']]
  for (const f of readOf(inspect, 'faces')) rows.push(['face', f.name, 0, -f.tolMm, f.tolMm, f.meanMm, f.u, f.withinPct, f.worstMm, f.seenPct, f.n, f.verdict, ''])
  for (const s of readOf(inspect, 'sizes')) rows.push([s.kind, s.name, s.nominal, s.lower, s.upper, s.value, s.u, '', '', s.seenPct, s.n, s.verdict, s.cut ? cutName(s.cut) : ''])
  return csvOf(rows)
}

/** Every feature of the CAD part as it was read off the scan (measured.js readFeatures), as a CSV: a flat one's value is how far it stands off the CAD part; a cone's its whole angle, degrees; a slot has a line for its width and one for its length. */
export function featuresCsv(list) {
  const rows = [['feature', 'kind', 'side', 'unit', 'nominal', 'measured', 'plus_minus', 'off_nominal', 'place_off_mm', 'place_plus_minus', 'lean_deg', 'seen_pct', 'points_read', 'x', 'y', 'z']]
  const lines = list.flatMap((f) => (f.kind === 'slot' ? [{ ...f, kind: 'slot width' }, { ...f, kind: 'slot length', nominal: f.lengthNominal, value: f.length, u: f.lengthU }] : [f]))
  for (const f of lines) rows.push([f.name, f.kind, (f.kind.startsWith('slot') ? { bore: 'slot', boss: 'key' } : { bore: 'hole', boss: 'pin' })[f.side] ?? '', f.kind === 'cone' ? 'deg' : 'mm', f.nominal, f.value, f.u, f.value === undefined ? '' : Number((f.value - f.nominal).toFixed(4)), f.off, f.offU, f.leanDeg, f.seenPct, f.n, ...f.at])
  return csvOf(rows)
}

/** The first-article table as a CSV: a line a characteristic, all of them, what it is held to and how it came out. */
export function firstArticleCsv(inspect) {
  const rows = [['no', 'characteristic', 'what', 'datums', 'unit', 'nominal', 'lower', 'upper', 'tolerance_mm', 'measured', 'plus_minus', 'off_nominal', 'seen_pct', 'result', 'cut']]
  const result = { in: 'pass', out: 'fail', untold: 'cannot be told', none: 'not measured' }
  for (const x of characteristicsOf(inspect)) rows.push([x.no, x.name, x.what, LETTERS.join(' '), { '%': 'percent', '°': 'deg' }[x.unit] ?? x.unit, x.nominal, x.lower, x.upper, x.tolMm, x.value, x.u, x.off, x.seenPct, result[x.verdict], x.cut ? cutName(x.cut) : ''])
  return csvOf(rows)
}

/** The CSVs beside the report, of what is measured now: <part>_points.csv, <part>_measured.csv and, set by datums, <part>_first_article.csv, each only where it has a line. */
export function writeMeasured(outDir, base, inspect) {
  const put = (name, text) => (text ? fs.writeFileSync(path.join(outDir, name), text) : fs.rmSync(path.join(outDir, name), { force: true }))
  put(`${base}_points.csv`, inspect.points?.points.length ? pointsCsv(inspect.points.points) : null)
  put(`${base}_measured.csv`, readOf(inspect, 'faces').length || readOf(inspect, 'sizes').length ? measuredCsv(inspect) : null)
  put(`${base}_first_article.csv`, inspect.datums && characteristicsOf(inspect).length ? firstArticleCsv(inspect) : null)
}
