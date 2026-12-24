// SPDX-License-Identifier: AGPL-3.0-only
// Many cleanups in one table (CLEANUP.md K93), a line each, as partsout.js has the parts': the points read and kept,
// what each step took, the holes filled and left, what was made up, the mesh, and what the one click was unsure of.
// The figures are the report's own (cleanreport.js reportOf), its words the CSV's, English in any language.

import { csvOf } from '../csv.js'
import { translatorFor } from '../locale.js'
import { MM_PER_INCH } from '../../public/lengths.js'
import { settledText, unsureText } from '../../public/clean/unsure.js'
import { readState } from './clean.js'
import { reportOf } from './cleanreport.js'

const COLUMNS = ['Name', 'Status', 'Scans', 'Points in', 'Points out', 'What each step took', 'A point moved at most (mm)', 'Points laid where dots were', 'Holes filled', 'Holes left', 'Left open on purpose', 'Triangles', 'Closed', 'Faults left', 'Area (mm²)', 'Made up (mm²)', 'Made up (%)', 'What each step on the mesh did', 'Mesh older than the points', 'Unsure of', 'Id']

const list = (parts) => parts.join('; ') || null
const n = (v) => Number(v).toLocaleString('en')

/** One step on the points: what it took, laid or moved. */
function cloudStep(s, { t }, len) {
  const words = s.note ?? t(s.words)
  if (!s.enabled) return `${words}: off`
  if (s.error) return `${words}: not applied`
  if (s.dots) return `${words}: ${n(s.dots.taken)} dots`
  if (s.moved) return `${words}: moved at most ${len(s.moved.max, 3)}`
  return `${words}: ${s.shifted !== null ? 'every point moved' : `−${n(s.removed ?? 0)}`}`
}

/** One step on the mesh. */
function meshStep(s, { t }) {
  const words = t(s.words)
  if (!s.enabled) return `${words}: off`
  if (s.error) return `${words}: not applied`
  const did = [s.did?.filled ? `${n(s.did.filled)} filled` : null, s.did?.removed ? `−${n(s.did.removed)}` : null].filter(Boolean)
  return did.length ? `${words}: ${did.join(', ')}` : words
}

/** The cleanups' CSV: jobs.dirOf(id) their folders; sizes 'mm' or 'in', named in its head. With a byte order mark, so Excel reads it as UTF-8. */
export function cleanupsCsv(jobs, cleanups, { sizes = 'mm' } = {}) {
  const inches = sizes === 'in'
  const words = translatorFor('en')
  const len = (v, d) => (Number.isFinite(v) ? Number((inches ? v / MM_PER_INCH : v).toFixed(inches ? d + 1 : d)) : null)
  const area = (v) => (Number.isFinite(v) ? (inches ? Number((v / MM_PER_INCH ** 2).toFixed(3)) : Math.round(v)) : null)
  const lines = cleanups.map((j) => {
    let r = null
    try {
      r = reportOf(readState(jobs.dirOf(j.id)), { name: j.name })
    } catch {
      /* not read yet, or its state is not to be read: its name and how it stands */
    }
    const read = Boolean(r?.scans.length)
    const m = r?.mesh
    return [
      j.name,
      j.status,
      read ? r.scans.length : null,
      read ? r.result.of : null,
      r?.result.points,
      read ? list(r.steps.map((s) => cloudStep(s, words, (v, d) => `${len(v, d)} ${inches ? 'in' : 'mm'}`))) : null,
      read && r.result.points !== null ? len(Math.max(r.moved.max ?? 0, r.moved.shifted ?? 0), 3) : null,
      read ? r.inferred.dotPoints : null,
      m ? r.inferred.holesFilled : null,
      m ? Object.values(m.holesLeft).reduce((a, b) => a + b, 0) : null,
      m ? m.leftOnPurpose.length : null,
      m?.triangles,
      m ? (m.closed ? 'closed' : 'open') : null,
      m?.faults,
      area(m?.area),
      area(m?.madeUp?.area),
      m?.madeUp ? Number((100 * m.madeUp.share).toFixed(1)) : null,
      m ? list(m.steps.map((s) => meshStep(s, words))) : null,
      m ? (m.stale ? 'yes' : 'no') : null,
      list((r?.checked?.unsure ?? []).map((u) => `${unsureText(u, words.t)}${u.answered ? `: ${settledText(u, u.answered, words.t)}` : ''}`)),
      j.id,
    ]
  })
  const columns = inches ? COLUMNS.map((c) => c.replace('(mm', '(in')) : COLUMNS
  return `\ufeff${csvOf([columns, ...lines])}`
}
