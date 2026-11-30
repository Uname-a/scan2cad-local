// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Numbers, money, dates and directions as the page shows them: in the language chosen in Settings (i18n.js), not the
// browser's or Windows', so German reads "37,5 %" and "0,32 mm" (AUDIT-2026-11-30 U13); and a direction the server
// writes as a vector, said as the axis it is nearest in Simple (U12). Needs no browser: tested in Node.

import { language } from './i18n.js'

const formats = new Map()
function numberFormat(opts) {
  const key = `${language()} ${JSON.stringify(opts)}`
  let f = formats.get(key)
  if (!f) {
    f = new Intl.NumberFormat(language(), opts)
    formats.set(key, f)
  }
  return f
}

/**
 * A number in the page's language: with that many digits after the point when digits is given, else as many as it
 * has (up to six). Anything not a number is given back as it is ('?', '—'), so num(x ?? '?') reads as before.
 */
export function num(v, digits) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return String(v ?? '')
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  // Thousands set apart only from five digits up ('min2'): "1234.5 mm" as an engineer writes it, "12,345 tokens".
  return numberFormat(digits === undefined ? { maximumFractionDigits: 6, useGrouping: 'min2' } : { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'min2' }).format(n)
}

/** US dollars as the page's language writes them: "$1.23" in English, "1,23 $" in German. */
export const usd = (v, digits = 2) => numberFormat({ style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(v) || 0)

/** A date, a time, or both, in the page's language (opts as toLocaleDateString takes them); '' for none. */
export const dateText = (d, opts) => (d ? new Date(d).toLocaleDateString(language(), opts) : '')
export const timeText = (d, opts) => (d ? new Date(d).toLocaleTimeString(language(), opts) : '')
export const dateTimeText = (d, opts) => (d ? new Date(d).toLocaleString(language(), opts) : '')

/**
 * The axis a direction is nearest, signed: "+X", "−Z"; "≈ −Z" where it is more than about 10° off it. null for
 * anything that is not a direction (a zero vector, a length far from 1).
 */
export function axisWord(v) {
  const len = Math.hypot(...v)
  if (!(len > 0.9 && len < 1.1)) return null
  const i = [0, 1, 2].reduce((best, k) => (Math.abs(v[k]) > Math.abs(v[best]) ? k : best), 0)
  const word = `${v[i] < 0 ? '−' : '+'}${'XYZ'[i]}`
  return Math.abs(v[i]) / len >= Math.cos((10 * Math.PI) / 180) ? word : `≈ ${word}`
}

// A direction as the engine writes it in a note: "[-0.56, -0.18, 0.81]".
const VECTOR = /\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g

/** A text with each direction in it said as its nearest axis (Simple): "toward [-0.77, -0.23, -0.59]" → "toward ≈ −X". */
export const plainDirections = (text) => String(text ?? '').replace(VECTOR, (m, a, b, c) => axisWord([Number(a), Number(b), Number(c)]) ?? m)
