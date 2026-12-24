// SPDX-License-Identifier: AGPL-3.0-only
// What the list's search and the search of commands find a part by
// (app/parts.js, app/palette.js; STUDIO.md W53): its name, its description, its
// own fields (server partfields.js) and the group it is in.

/** Whether a part (a job's summary) has these words in its name, its description, its group or one of its fields, case aside. */
export function foundBy(job, words) {
  const q = String(words ?? '').trim().toLowerCase()
  return !q || [job.name, job.description, job.group, ...Object.values(job.fields ?? {})].some((s) => String(s ?? '').toLowerCase().includes(q))
}
