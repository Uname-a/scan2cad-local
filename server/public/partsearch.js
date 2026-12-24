// SPDX-License-Identifier: AGPL-3.0-only
// What the list's search finds a part by (app/parts.js; STUDIO.md W53): its
// name, its description, and its own fields (server partfields.js).

/** Whether a part (a job's summary) has these words in its name, its description or one of its fields, case aside. */
export function foundBy(job, words) {
  const q = String(words ?? '').trim().toLowerCase()
  return !q || [job.name, job.description, ...Object.values(job.fields ?? {})].some((s) => String(s ?? '').toLowerCase().includes(q))
}
