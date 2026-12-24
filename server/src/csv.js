// SPDX-License-Identifier: AGPL-3.0-only
// Every CSV the app writes (RFC 4180), one way: what a person typed cannot
// break a line or run in a spreadsheet.

/** What a spreadsheet takes for the start of a formula, as typed on a full-width keyboard too. */
const FORMULA = /^[=+\-@\t\r＝＋－＠]/

/** A cell of a CSV; text a spreadsheet would run as a formula is kept as text. A number is a number. */
export function cell(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number(v.toFixed(6))) : ''
  const s = FORMULA.test(v) ? `'${v}` : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The rows as a CSV's text. */
export const csvOf = (rows) => `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
