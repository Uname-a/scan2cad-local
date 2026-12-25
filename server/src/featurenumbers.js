// SPDX-License-Identifier: AGPL-3.0-only
// The numbers a feature has beside its key number (model.js keyField), for the
// features whose shape hangs on more than one: a thin wall's thickness beside
// its height (PARITY.md X19), a shell's walls of their own (X22), a rib's
// draft. Each is told by its field's path, as the engine names it in an
// expression, and is listed and changed as a sketch's dimensions are.

/** The least and the most a draft may be, degrees: a rib only widens into the part, a wall's sides can lean either way. */
const DRAFT = { rib: [0, 30], extrude: [-45, 45] }

const thin = (f) => f.kind === 'extrude' && f.thin?.thickness > 0

/** [{ id: its path, label, value, unit, expr? }]; none for a feature that has its key number alone. */
export function moreNumbers(f) {
  const exprs = f.exprs ?? {}
  const one = (id, label, value, unit = 'mm') => ({ id, label, value, unit, ...(exprs[id] ? { expr: exprs[id] } : {}) })
  // A draft it does not have is left to Studio's box, but for one an expression has at 0 just now.
  const draft = () => (f.draftDeg || exprs.draftDeg ? [one('draftDeg', 'draft angle', f.draftDeg ?? 0, '°')] : [])
  if (thin(f)) return [one('thin.thickness', 'wall thickness', f.thin.thickness), ...draft()]
  if (f.kind === 'rib') return draft()
  if (f.kind === 'shell') return (f.walls ?? []).map((w, i) => one(`walls.${i}.thickness`, `thickness of wall ${i + 1}`, w.thickness))
  return []
}

/** What is wrong with a value for one of them, of a feature of this kind, in words, or null. */
export function moreRefused(kind, { id }, value) {
  if (id === 'draftDeg') return value >= DRAFT[kind][0] && value <= DRAFT[kind][1] ? null : `an angle between ${DRAFT[kind][0]} and ${DRAFT[kind][1]}°`
  return value > 0 ? null : 'a length above 0'
}

/** The `set` that gives a feature (reverse.feature.list, whole) new values: [{ id, value }]. A shell's walls are handed back whole, for the engine takes the list anew. */
export function moreSet(f, changes) {
  const set = {}
  for (const { id, value } of changes) {
    if (!moreNumbers(f).some((x) => x.id === id)) throw new Error(`${f.name}: its ${id} is gone.`)
    if (id === 'draftDeg') set.draftDeg = value
    else if (id === 'thin.thickness') set.thin = { ...f.thin, thickness: value }
    else {
      set.walls ??= structuredClone(f.walls)
      set.walls[Number(id.split('.')[1])].thickness = value
    }
  }
  return set
}
