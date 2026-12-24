// SPDX-License-Identifier: AGPL-3.0-only
// The parts' list in rows (STUDIO.md W58): the pinned parts at its top, the
// parts of a group together under the group's name, the others where the order
// chosen puts them. No page is needed here, so the tests read it as it is.

/** A group as it is told from others: its name, small letters. */
export const groupKey = (name) => String(name ?? '').trim().toLowerCase()

/**
 * The rows of a list already filtered and in order: { kind: 'part', job, group } (group: the name it is shown under, or
 * null), { kind: 'pinned', jobs } over the pinned parts, and { kind: 'group', name, jobs, folded } over a group's. A
 * group stands where its first part would. folded: the groups folded, by groupKey; open: all shown whatever is folded
 * (a search finds what is in them).
 */
export function rowsOf(list, { folded = new Set(), open = false } = {}) {
  const rows = []
  const pinned = list.filter((j) => j.pinned)
  if (pinned.length) rows.push({ kind: 'pinned', jobs: pinned }, ...pinned.map((job) => ({ kind: 'part', job, group: null })))
  const groups = new Map()
  const rest = list.filter((j) => !j.pinned)
  for (const j of rest) if (j.group) groups.set(groupKey(j.group), [...(groups.get(groupKey(j.group)) ?? []), j])
  const said = new Set()
  for (const job of rest) {
    const key = groupKey(job.group)
    if (!key) {
      rows.push({ kind: 'part', job, group: null })
      continue
    }
    if (said.has(key)) continue
    said.add(key)
    const jobs = groups.get(key)
    const shut = !open && folded.has(key)
    rows.push({ kind: 'group', name: job.group, jobs, folded: shut })
    if (!shut) rows.push(...jobs.map((j) => ({ kind: 'part', job: j, group: job.group })))
  }
  return rows
}

/** The groups there are, by name. */
export function groupNames(jobs) {
  const names = new Map(jobs.filter((j) => j.group).map((j) => [groupKey(j.group), j.group]))
  return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}

/** A name for parts dropped together: the words their files' names all begin with, or '' where they share none. */
export function commonName(files) {
  const names = files.map((f) => String(f).replace(/\.[^.]+$/, ''))
  if (names.length < 2) return ''
  let n = 0
  while (n < names[0].length && names.every((x) => x[n]?.toLowerCase() === names[0][n].toLowerCase())) n++
  let head = names[0].slice(0, n)
  // Whole words alone: "bracket le|ft" and "bracket le|g" share "bracket".
  const word = /[\p{L}\p{N}]/u
  if (names.some((x) => word.test(x[n] ?? '')) && word.test(head.at(-1) ?? '')) head = head.replace(/[\p{L}\p{N}]+$/u, '')
  head = head.replace(/[^\p{L}\p{N})]+$/u, '').trim()
  return head.length < 2 ? '' : head.slice(0, 60)
}
