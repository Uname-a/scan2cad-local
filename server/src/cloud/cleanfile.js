// SPDX-License-Identifier: AGPL-3.0-only
// clean.json as it is written (AUDIT-2026-11-30 C2). In memory every list a
// cleanup keeps (the cloud's, the mesh's, up to 50 undone or to be done again,
// five kept by name) holds its steps; written so, each step was there once for
// every list, and 60 lassos made 191 MB. In the file each step is written
// once, in table, and a list is its steps' numbers there; the scans' poses
// likewise. A step switched off or changed is another in the table: the lists
// before the change still name the one they had.
//
// A file of the form before this (no table) is read as it is, and written in
// this one at the next change.

/** Things told apart by what they hold: put(x) → its number in list, the same for the same again. */
class Table {
  constructor() {
    this.list = []
    this.numbers = new Map()
    this.known = new Map()
  }
  /** as: what x is known by, where its text is long to make: the same as before, the same number. */
  put(x, as = null, more = '') {
    const seen = as && this.known.get(as)?.get(more)
    if (Number.isInteger(seen)) return seen
    const text = JSON.stringify(x)
    let n = this.numbers.get(text)
    if (n === undefined) {
      n = this.list.push(x) - 1
      this.numbers.set(text, n)
    }
    if (as) {
      if (!this.known.has(as)) this.known.set(as, new Map())
      this.known.get(as).set(more, n)
    }
    return n
  }
}

/** A cleanup's state (clean.js readState) as clean.json holds it. */
export function packState(state) {
  const steps = new Table()
  const poses = new Table()
  // A step copied from list to list keeps its params object: its numbers, long for a lasso, are written out once.
  const refs = (list) => (list ?? []).map((s) => {
    const { params, ...rest } = s
    return steps.put(s, params && typeof params === 'object' ? params : null, JSON.stringify(rest))
  })
  const entry = (e) => {
    // One undo kept before the mesh had steps held the cloud's list alone.
    if (Array.isArray(e)) return refs(e)
    return { ...e, steps: refs(e.steps), ...(e.meshSteps ? { meshSteps: refs(e.meshSteps) } : {}), ...(Array.isArray(e.poses) ? { poses: e.poses.map((p) => poses.put(p)) } : {}) }
  }
  const out = { ...state, steps: refs(state.steps), mesh: { ...state.mesh, steps: refs(state.mesh?.steps) }, undo: (state.undo ?? []).map(entry), redo: (state.redo ?? []).map(entry), saved: (state.saved ?? []).map(entry) }
  return { ...out, table: steps.list, poses: poses.list }
}

/** What packState made, as it was; a file of the form before it, as it is. */
export function unpackState(file) {
  if (!Array.isArray(file?.table)) return file
  const { table, poses = [], ...s } = file
  const steps = (list) => (list ?? []).map((n) => table[n]).filter(Boolean)
  const entry = (e) => {
    if (Array.isArray(e)) return steps(e)
    return { ...e, steps: steps(e.steps), ...(e.meshSteps ? { meshSteps: steps(e.meshSteps) } : {}), ...(Array.isArray(e.poses) ? { poses: e.poses.map((n) => poses[n]).filter(Boolean) } : {}) }
  }
  return { ...s, steps: steps(s.steps), mesh: { ...s.mesh, steps: steps(s.mesh?.steps) }, undo: (s.undo ?? []).map(entry), redo: (s.redo ?? []).map(entry), saved: (s.saved ?? []).map(entry) }
}
