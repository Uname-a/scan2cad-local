// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Which of a part's versions stood before its last change (STUDIO.md W36). No
// page is needed here, so the tests read it as it is.

/** An edit as a version says it came to be (server versions.js howMade): its words cut as there, so the two compare. */
const same = (edit, how) => {
  const changes = (edit.changes ?? []).map(String).slice(0, 20)
  return (edit.instruction ? String(edit.instruction).slice(0, 500) : undefined) === how.instruction && JSON.stringify(changes) === JSON.stringify(how.changes ?? [])
}

/**
 * The version before the last change, or null. now: the part as it stands; versions: those kept, newest first (GET
 * …/versions); edits: the part's changes since it was built (result.edits).
 *
 * Not always the newest kept: gone back to version 1 and changed again, the part's version before is 1, whatever came
 * after it. So it is the newest that ends in the change before the last, or as built where there was only one. A part
 * gone back to and not changed since is itself one of the versions: then only those before it.
 */
export function versionBefore({ now, versions }, edits = []) {
  if (!now) return null
  const at = versions.find((v) => v.finished === now.finished)?.n ?? Infinity
  const earlier = versions.filter((v) => v.n < at).sort((a, b) => b.n - a.n)
  // Built, or built again: what stood before it, whatever it was.
  if (!edits.length) return earlier[0] ?? null
  const last = edits.at(-2)
  return earlier.find((v) => (last ? v.how.kind !== 'built' && same(last, v.how) : v.how.kind === 'built')) ?? null
}
