// SPDX-License-Identifier: AGPL-3.0-only
// A selection grown or shrunk again, as the cleanup page writes it down (cloud/select.js, meshpick.js). The page sends
// the whole selection each time: a row of Grows, each holding the one before, would soon be too deep to read, so a row
// alike is one, with how many times.

/** As many times as one may say; the next is one round it. */
export const MOST_TIMES = 1000

/** sel grown or shrunk (kind) once more, each time by how: { by } in mm for points, { rings } for triangles. */
export function resized(sel, kind, how) {
  const again = sel.kind === kind && !sel.invert && !sel.shown && Object.keys(how).every((k) => sel[k] === how[k]) && (sel.times ?? 1) < MOST_TIMES
  return again ? { ...sel, times: (sel.times ?? 1) + 1 } : { kind, of: sel, ...how }
}
