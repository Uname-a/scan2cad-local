// SPDX-License-Identifier: AGPL-3.0-only
// Which of a part's versions stood before its last change (STUDIO.md W36), and
// which one a part taken back goes forward to again (W50). No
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
  // So too with a scan added since (addscan.js), whatever was changed before.
  if (!edits.length || now.how?.kind === 'scan') return earlier[0] ?? null
  const last = edits.at(-2)
  return earlier.find((v) => (last ? v.how.kind !== 'built' && same(last, v.how) : v.how.kind === 'built')) ?? null
}

/**
 * What is ahead of a part gone back to an earlier version, for "Forward again": { at, ahead }, each a state told by when
 * its run finished (an ISO time, so they compare as text). was: the same from before, or null; now: the state left; to:
 * the one gone to. Null where nothing later is left ahead.
 */
export function wentBack(was, now, to) {
  const ahead = [...(was?.at === now ? was.ahead : []), now].filter((x) => x > to)
  return ahead.length ? { at: to, ahead: [...new Set(ahead)].sort() } : null
}
/** The version to go forward to, the nearest ahead: null where the part was changed since, or it is not kept any more. */
export function versionAfter({ now, versions }, trail) {
  if (!now || trail?.at !== now.finished) return null
  return versions.find((v) => v.finished === trail.ahead[0]) ?? null
}
