// SPDX-License-Identifier: AGPL-3.0-only
// What the list's search and the search of commands find a part by
// (app/parts.js, app/palette.js; STUDIO.md W53): its name, its description, its
// own fields (server partfields.js) and the group it is in. And where it was
// found, for a row whose name does not have the words.

import { mark, t } from './i18n.js'

/** Whether a part (a job's summary) has these words in its name, its description, its group or one of its fields, case aside. */
export function foundBy(job, words) {
  const q = String(words ?? '').trim().toLowerCase()
  return !q || [job.name, job.description, job.group, ...Object.values(job.fields ?? {})].some((s) => String(s ?? '').toLowerCase().includes(q))
}

/** As a part's own fields are called where they are typed in, the closest to a name first. */
const CALLED = { partNumber: mark('Part number'), serial: mark('Serial number'), revision: mark('Revision'), project: mark('Project'), customer: mark('Customer'), inspector: mark('Inspector'), group: mark('Group'), material: mark('Material'), process: mark('Process'), note: mark('Note'), description: mark('Description') }
/** Letters shown before the words found, and of the text in all. */
const BEFORE = 16
const LONG = 70

/** Where a part was found that its name does not say: { key, text }, the text a line of it round the words; null where the name has them, or nothing is searched. */
export function foundIn(job, words) {
  const q = String(words ?? '').trim().toLowerCase()
  if (!q || String(job.name ?? '').toLowerCase().includes(q)) return null
  const all = { ...job.fields, group: job.group, description: job.description }
  for (const key of Object.keys(CALLED)) {
    const text = String(all[key] ?? '').replace(/\s/g, ' ')
    const at = text.toLowerCase().indexOf(q)
    if (at < 0) continue
    // From the start of a word.
    const from = at <= BEFORE ? 0 : text.indexOf(' ', at - BEFORE) + 1 || at
    const start = Math.min(from, at)
    const end = Math.max(at + q.length, start + LONG)
    return { key, text: `${start ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}` }
  }
  return null
}

/** The same in words: "Description: …"; '' where there is nothing to say. */
export function foundWords(job, words) {
  const f = foundIn(job, words)
  return f ? `${t(CALLED[f.key])}: ${f.text}` : ''
}
