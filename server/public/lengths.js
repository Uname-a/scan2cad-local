// SPDX-License-Identifier: AGPL-3.0-only
// Sizes shown in millimetres or in inches (STUDIO.md W52), one choice for the
// whole app (Settings, ui.sizes). Everything the app keeps, sends and measures
// is in millimetres; only what a person reads or types goes through here:
//
//   num, area, volume   a length, an area, a volume as the number shown
//   text                a length with its unit
//   t(translator)       a translator whose texts say "in" where they say "mm":
//                       the texts stay the ones translated, "{T} mm deep"
//   say                 a finished sentence with millimetres in it (the
//                       server's, the engine's), its figures turned to inches
//   read, field         a number typed, and a number in a box
//
// In millimetres every one of them gives what was shown before. The page has
// one of these (setSizes, then len, tu, …); the service makes one for what it
// prints (sizesIn). Needs no browser: tested in Node.

import { num as pageNum } from './format.js'
import { t, tn } from './i18n.js'

export const MM_PER_INCH = 25.4
export const SIZES = ['mm', 'in']

/** The decimals a length has in inches, by those it has in mm: 4 for the usual 2 and 3; more where it would show no more than one figure. */
export function placesFor(inches, digits = 3) {
  let p = digits >= 4 ? 5 : digits >= 2 ? 4 : 3
  for (const v = Math.abs(inches); v > 0 && p < 6 && v * 10 ** p < 9.5; ) p++
  return p
}

/** A unit's word standing by itself in a text ("mm", "mm²"), not a name filled in ({mm}). */
const WORD = /(?<![\w{])mm(?![\w}])/g
const NUM = String.raw`\d+(?:[.,\u00a0\u202f]\d+)*`
const ONE = String.raw`(?:[±Ø≤≥<>+−-]\s?|R)?${NUM}`
const LIST = String.raw`\(${ONE}(?:[,;]\s?${ONE})*\)`
const BETWEEN = String.raw`\s?(?:[×x/→–…-]|to)\s?`
/** Figures with mm after them ("5 → 6 mm", "2 × 3 × 4 mm", "(1.0, 2.0, 3.0) mm"); the last part, a Ø with no unit. */
const FIGURES = new RegExp(
  String.raw`(?<![\w.,])(${ONE}(?:${BETWEEN}${ONE})*)\s?mm([²³]?)(?![\w}]|\.\w)|(${LIST}(?:\s?(?:–|to|and)\s?${LIST})?)( ?)mm(?![\w²³])|(Ø\s?${NUM})(?!\s?(?:mm|in(?! an? ))(?!\w)|[\d"″])`,
  'g',
)
const EACH = new RegExp(NUM, 'g')

/** A number as written, by the decimal sign of the text's language: "1,234.5" and "1.234,5", "0.1" in either. */
function readFigure(s, decimal) {
  const at = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  if (at < 0) return { v: Number(s.replace(/\D/g, '')), digits: 0 }
  const tail = s.length - at - 1
  const both = s.includes('.') && s.includes(',')
  const grouped = !both && s[at] !== decimal && tail === 3 && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s) && (s[at] === ',' || at > 1)
  if (grouped) return { v: Number(s.replace(/\D/g, '')), digits: 0 }
  return { v: Number(`${s.slice(0, at).replace(/\D/g, '')}.${s.slice(at + 1)}`), digits: tail }
}

const UNIT_MM = { mm: 1, millimetre: 1, millimetres: 1, millimeter: 1, millimeters: 1, cm: 10, m: 1000, ft: 12 * MM_PER_INCH, foot: 12 * MM_PER_INCH, feet: 12 * MM_PER_INCH, in: MM_PER_INCH, inch: MM_PER_INCH, inches: MM_PER_INCH, '"': MM_PER_INCH, '″': MM_PER_INCH, "''": MM_PER_INCH }
const TYPED = /^([+-]?)(?:(\d+)[ -](\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:[.,]\d*)?|[.,]\d+)(e[+-]?\d+)?)\s*([a-z]+|"|″|'')?$/i

/** What was typed as a length: "0.25", "0,25", "1/4", "1 1/4", and with a unit of its own, "6.35 mm", "0.25 in", '1/4"'. { mm, own (it named a unit), fraction }, or null where it is no plain length. */
function readTyped(text, perUnit) {
  const m = TYPED.exec(String(text ?? '').trim().replace(/[−–]/g, '-'))
  if (!m) return null
  const [, sign, whole, a, b, c, d, plain, exp, unit] = m
  const per = unit ? UNIT_MM[unit.toLowerCase()] : perUnit
  if (!per) return null
  const v = plain !== undefined ? Number(plain.replace(',', '.') + (exp ?? '')) : whole !== undefined ? Number(whole) + Number(a) / Number(b) : Number(c) / Number(d)
  if (!Number.isFinite(v)) return null
  // To 13 figures: 0.1 in is 2.54 mm, not 2.5399999999999996.
  return { mm: Number(((sign === '-' ? -v : v) * per).toPrecision(13)), own: Boolean(unit), fraction: plain === undefined }
}

/**
 * Sizes in a unit, 'mm' or 'in'. num(v, digits): how a number is written there (format.js num, or a report's own);
 * decimal: the sign a finished text's numbers have, '.' or ','.
 */
export function sizesIn(unit, { num = pageNum, decimal = () => '.' } = {}) {
  const inches = unit === 'in'
  const per = inches ? MM_PER_INCH : 1
  const word = inches ? 'in' : 'mm'
  /** The page's num takes '?' and '—' as they are: so do these. */
  const isNumber = (v) => typeof v !== 'boolean' && v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))
  const fixed = (v, places) => (typeof v === 'number' ? num(v, places) : v)
  const length = (mm, digits) => (inches && isNumber(mm) ? fixed(Number(mm) / per, placesFor(Number(mm) / per, digits)) : num(mm, digits))
  /** An area or a volume: enough decimals for four figures, two at least. */
  const power = (v, digits, n) => {
    if (!inches || !isNumber(v)) return num(v, digits)
    const x = Number(v) / per ** n
    const size = Math.abs(x)
    return fixed(x, size === 0 || size >= 100 ? 2 : Math.min(6, Math.max(2, 3 - Math.floor(Math.log10(size)))))
  }
  const figure = (s, n = 1) => {
    const { v, digits } = readFigure(s, decimal())
    return n === 1 ? length(v, digits) : power(v, digits, n)
  }
  const each = (s, n) => s.replace(EACH, (x) => figure(x, n))

  /**
   * keep: words left as they are (a file's name with "5 mm" in it). bare: a Ø with no unit after it is mm too.
   * word: a "mm" with no figure before it as well.
   */
  function say(text, { keep = [], bare = false, word: alone = false } = {}) {
    const s = String(text ?? '')
    if (!inches || !s) return s
    const names = keep.filter((k) => typeof k === 'string' && /\d/.test(k) && s.includes(k))
    if (names.length) {
      const cut = new RegExp(`(${names.sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`)
      return s.split(cut).map((x, i) => (i % 2 ? x : say(x, { bare, word: alone }))).join('')
    }
    const said = s.replace(FIGURES, (all, run, square, list, gap, round) => {
      if (round) return bare ? `${each(round)} in` : all
      if (list) return `${each(list)}${gap}in`
      // "4 × Ø6.5 mm": the 4 is how many.
      const many = /^\d+\s?[×x]\s?(?=Ø)/.exec(run)?.[0] ?? ''
      return `${many}${each(run.slice(many.length), square === '²' ? 2 : square === '³' ? 3 : 1)} in${square}`
    })
    // "— mm": a figure that is not known.
    return said.replace(alone ? WORD : /(?<=[—–?] )mm(?!\w)/g, 'in')
  }
  /** A text of the app's own: its figures and its "mm" both, in a head ("Deepest, mm") or before its {names} are filled in. */
  const words = (text, opts) => say(text, { ...opts, word: true })
  const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k]))) : s)

  return {
    unit: word,
    inches,
    num: length,
    area: (v, digits) => power(v, digits, 2),
    volume: (v, digits) => power(v, digits, 3),
    text: (mm, digits) => `${length(mm, digits)} ${word}`,
    /** A translator ({ t, tn } of i18n.js) whose texts are in this unit: the {names} are filled with lengths already in it. */
    texts: ({ t: say1, tn: sayN }) =>
      inches
        ? {
            t: (key, vars) => fill(words(say1(key)), vars),
            tn: (n, one, other, vars) => fill(words(sayN(n, one, other, { n: '{n}' })), { n, ...vars }),
          }
        : { t: say1, tn: sayN },
    say,
    words,
    /** What was typed, in mm; null where it is no plain length (nothing, a formula). */
    read: (text) => readTyped(text, per)?.mm ?? null,
    typed: (text) => readTyped(text, per),
    /** A length in a box, with a point whatever the language: four decimals in inches, so 6.35 mm is 0.2500. */
    field: (mm) => (inches && isNumber(mm) ? (Number(mm) / per).toFixed(placesFor(Number(mm) / per)) : String(mm ?? '')),
  }
}

// ---- the page's own

const decimal = () => (pageNum(1.5, 1).includes(',') ? ',' : '.')
let own = sizesIn('mm')
let texts = { t, tn }

/** How sizes are shown on this page: 'mm' or 'in' (Settings, ui.sizes). Set once, before anything is written. */
export function setSizes(unit) {
  own = sizesIn(SIZES.includes(unit) ? unit : 'mm', { decimal })
  texts = own.texts({ t, tn })
}
export const sizes = () => own
export const inches = () => own.inches
/** The unit's word, 'mm' or 'in'; for another of mm (mm², a feature's own), that in it. */
export const unitWord = (unit = 'mm') => own.words(unit)
/** A length, given in mm, as the number shown; digits: its decimals in mm. */
export const len = (mm, digits) => own.num(mm, digits)
/** A figure a text has as it is, the service's own rounding kept: in inches as len() has it. */
export const lenAsIs = (mm, digits) => (own.inches ? own.num(mm, digits) : mm)
export const lenText = (mm, digits) => own.text(mm, digits)
export const areaNum = (mm2, digits) => own.area(mm2, digits)
export const volumeNum = (mm3, digits) => own.volume(mm3, digits)
/** t() and tn() for a text with "mm" in it, its lengths given by len(). */
export const tu = (key, vars) => texts.t(key, vars)
export const tnu = (n, one, other, vars) => texts.tn(n, one, other, vars)
/** A finished sentence in mm (the server's, the engine's, the AI model's) as it is shown. */
export const saySizes = (text, opts) => own.say(text, opts)

