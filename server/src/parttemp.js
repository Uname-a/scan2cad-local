// SPDX-License-Identifier: AGPL-3.0-only
// A part measured warm or cold (CAPTURE.md Y88): a drawing's sizes are the
// part's at 20 °C (ISO 1), and a scan is of the part as warm as it was. Where
// the part's temperature and its material are typed in, a check against a CAD
// part brings the scan back to 20 °C, one scale in every direction, before
// anything is read off it.
//
// How much a material grows is a handbook's middle figure for its kind; alloys
// and grades lie about it, so its spread and a degree's doubt of the typed
// temperature are said as a ± over the part. A material not known here, or one
// filled with fibres (which grow by where the fibres lie), is not guessed at:
// the person writes its own figure, "24 ppm", behind its name.

import { mark } from '../public/i18n.js'

/** The temperature sizes are given at, °C. */
export const AT_C = 20
/** How far out a typed temperature is taken to be, °C. */
const TYPED_C = 1

/**
 * Materials by the words that name them: [words, ppm a degree, its spread as a share]. The first that matches counts,
 * so what a word is part of ("stainless steel", "aluminium bronze") comes before it.
 */
const KINDS = [
  ['invar', 1.5, 0.4],
  ['bronze|cusn\\w*', 18, 0.05],
  ['brass|cuzn\\w*|ms58', 19, 0.08],
  ['copper', 17, 0.04],
  ['titan\\w*|ti-?6al-?4v', 8.8, 0.05],
  ['magnesium|az91', 26, 0.04],
  ['zamak\\s?\\d*', 27, 0.05],
  ['zinc', 30, 0.15],
  ['cast iron|gg-?\\d+|ggg-?\\d+|gjl\\S*|gjs\\S*', 11, 0.1],
  ['4(?:10|20|30|40c?)', 10.4, 0.05],
  // Not A2 or A4 alone: a stainless grade on a screw, a tool steel on a die.
  ['stainless|inox|30[1-9]l?|316l?|v[24]a|1\\.4[34]\\d\\d', 16.5, 0.06],
  ['alumin(?:i?um|a?)|alu|(?:20|50|60|70)\\d\\d(?:-?t\\d+)?|adc12|a3[58]\\d', 23.4, 0.07],
  ['steel|iron|s[23][357]5\\w*|4140|4130|1045|1018|42crmo4|c45|h13|p20', 11.8, 0.07],
  ['peek', 47, 0.15],
  ['polycarbonate|pc', 68, 0.08],
  ['pla\\+?', 70, 0.15],
  ['petg|pet', 68, 0.2],
  ['abs', 90, 0.15],
  ['asa', 95, 0.2],
  ['nylon|polyamide?|pa\\s?(?:6|12|66)?', 90, 0.2],
  ['pom|acetal|delrin', 110, 0.12],
  ['pmma|acrylic|plexiglas', 72, 0.1],
  ['polypropylene|pp', 120, 0.35],
].map(([words, ppm, spread]) => ({ re: new RegExp(`(?:^|[^a-z0-9.])(?:${words})(?=$|[^a-z0-9])`), ppm, spread }))
/** What a part is only covered with: "zinc plated steel", "steel, zinc-plated", "nickel coated brass". */
const COVER = /(?:plated|coated|clad) (?:with|in) [a-z]+|[a-z]+[\s-]*(?:plated|coated|clad)\b(?! (?:with|in) )/g
const FILLED = /\b(?:gf|cf)\s?\d*\b|glass|carbon.?(?:fib|fill)|fib(?:re|er)|filled|composite/

/** What a material grows: { ppm (a degree), spread (its share) } by the words typed, or null where it is not known. */
export function expansionOf(material) {
  const s = String(material ?? '').toLowerCase()
  const own = s.match(/(\d+(?:[.,]\d+)?)\s*(?:ppm|µm\/m|μm\/m|um\/m|e-6)/)
  if (own) {
    const ppm = Number(own[1].replace(',', '.'))
    return ppm > 0 && ppm <= 400 ? { ppm, spread: 0.02 } : null
  }
  if (FILLED.test(s)) return null
  const bare = s.replace(COVER, ' ')
  const kind = KINDS.find((k) => k.re.test(bare))
  return kind ? { ppm: kind.ppm, spread: kind.spread } : null
}

/**
 * The part's own temperature and material ({ temperature, material }: partfields.js) over a part sizeMm across:
 * { c, material, ppm, factor (the scan times this is the part at 20 °C), mm (how much smaller or larger that is over the
 * part), uMm (its ±), uPct (the same ± as a share of any length, %) }; { c, material, unknown: true } where the material is not known; null where no temperature is
 * typed, or it is 20 °C.
 */
export function toTwenty({ temperature, material } = {}, sizeMm) {
  if (temperature === undefined || temperature === null || temperature === '') return null
  const c = Number(temperature)
  if (!Number.isFinite(c) || c === AT_C) return null
  const grows = expansionOf(material)
  if (!grows) return { c, material: material || null, unknown: true }
  const by = c - AT_C
  const factor = 1 / (1 + grows.ppm * 1e-6 * by)
  const size = Number(sizeMm) > 0 ? Number(sizeMm) : 0
  const round = (v) => Number(v.toFixed(4))
  const u = grows.ppm * 1e-6 * Math.hypot(grows.spread * by, TYPED_C)
  return { c, material, ppm: grows.ppm, factor, mm: round(size * (factor - 1)), uMm: round(size * u), uPct: Number((100 * u).toFixed(6)) }
}

/** The preparation step, in the log's English. */
export const twentyStep = (r) => ({ step: `brought the scan back to ${AT_C} °C from the part's ${r.c} °C: ×${r.factor.toFixed(6)}, ${r.mm} mm over the part`, note: `${r.material}: ${r.ppm} ppm a degree` })

/** The same for the papers, in the language of t; num writes a length. */
export function twentyWords(r, t, num) {
  if (r.unknown) return t(mark('The part was at {c} °C. How much its material grows is not known, so its sizes are those at that temperature, not at 20 °C.'), { c: r.c })
  return t(mark('Measured at {c} °C and brought back to 20 °C: {material} grows {ppm} ppm a degree, {mm} mm over this part (±{u} mm).'), { c: r.c, material: r.material, ppm: r.ppm, mm: num(Math.abs(r.mm)), u: num(r.uMm) })
}
