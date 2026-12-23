// SPDX-License-Identifier: AGPL-3.0-only
// Which of a part's features are to be suppressed, brought back, deleted or
// rolled back (STUDIO.md W48), asked for under Features and not made yet. No
// page is needed here, so the tests read it as it is.
//
// asked: { [id]: 'suppressed' | 'ok' | 'deleted', roll: a feature's id, or null for none rolled back }, holding only
// what differs from the part as saved. rows: the tree's features, each with the status it was saved with. Each of
// these gives the list anew; none changes the one given.

const without = (asked, key) => Object.fromEntries(Object.entries(asked).filter(([k]) => k !== String(key)))

/** How many features stand above the bar, as saved. */
const savedBar = (rows) => {
  const i = rows.findIndex((f) => f.status === 'rolled back')
  return i < 0 ? rows.length : i
}
const barOf = (asked, rows) => (asked.roll === undefined ? savedBar(rows) : asked.roll === null ? rows.length : rows.findIndex((f) => f.id === asked.roll) + 1)
const setBar = (asked, rows, n) => {
  const rest = without(asked, 'roll')
  if (n === savedBar(rows)) return rest
  return { ...rest, roll: n >= rows.length ? null : rows[n - 1].id }
}

/** A feature suppressed (on), or brought back. */
export function suppressOne(asked, f, on) {
  const rest = without(asked, f.id)
  return (f.status === 'suppressed') === on ? rest : { ...rest, [f.id]: on ? 'suppressed' : 'ok' }
}
export const deleteOne = (asked, f) => ({ ...asked, [f.id]: 'deleted' })
/** What was asked of one feature let go; the bar stays. */
export const undoOne = (asked, f) => without(asked, f.id)
/** The part as it stood after a feature; after the last, all of it. */
export const rollTo = (asked, rows, f) => setBar(asked, rows, rows.findIndex((x) => x.id === f.id) + 1)
export const bringAllBack = (asked, rows) => setBar(asked, rows, rows.length)
/** Whether rolling back to a feature would change anything. */
export const canRollTo = (asked, rows, f) => barOf(asked, rows) !== rows.findIndex((x) => x.id === f.id) + 1
export const anyRolledBack = (asked, rows) => barOf(asked, rows) < rows.length

/** How a feature will stand: 'deleted', 'rolled back', 'suppressed', or its status as saved ('ok' for one brought back). */
export function stateOf(asked, rows, f) {
  if (asked[f.id] === 'deleted') return 'deleted'
  if (rows.findIndex((x) => x.id === f.id) >= barOf(asked, rows)) return 'rolled back'
  if (asked[f.id]) return asked[f.id]
  return f.status === 'rolled back' ? 'ok' : f.status
}

/** The edits that make it so (server treestate.js), in the tree's order; those of features no longer there left out. */
export function asEdits(asked, rows) {
  const edits = rows.filter((f) => asked[f.id]).map((f) => (asked[f.id] === 'deleted' ? { type: 'remove', id: f.id } : { type: 'suppress', id: f.id, on: asked[f.id] === 'suppressed' }))
  if (asked.roll === undefined) return edits
  if (asked.roll === null) return [...edits, { type: 'rollback', after: null }]
  // Rolled back to one that is deleted: to the one before it that is not.
  const stay = rows.slice(0, barOf(asked, rows)).findLast((f) => asked[f.id] !== 'deleted')
  return stay ? [...edits, { type: 'rollback', after: stay.id }] : edits
}
