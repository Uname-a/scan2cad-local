// SPDX-License-Identifier: AGPL-3.0-only
// Undo for each thing done by hand (STUDIO.md W50): a small stack a tool, of
// how what it holds stood after each step, and which tool's a key reaches. No
// page is needed here, so the tests read it as it is; app/undotools.js has the
// window's.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** A tool's steps. A state is plain data, never changed once given. */
export function undoStack({ max = 100 } = {}) {
  let past = []
  let next = []
  let at = null
  const step = (from, to) => {
    if (!from.length) return null
    to.push(at)
    return (at = from.pop())
  }
  return {
    /** Begun afresh, with things as they stand: another part, another run. */
    reset(state) {
      past = []
      next = []
      at = state
    },
    /**
     * A step done: how things stand now. Nothing where nothing changed. half(state): the states left behind that were
     * the way to this one (a point clicked of two), so that one undo takes back the whole of it.
     */
    note(state, half = () => false) {
      while (past.length && half(at)) at = past.pop()
      if (same(at, state)) return
      past.push(at)
      if (past.length > max) past.shift()
      at = state
      next = []
    },
    /** The state to go to, or null where there is none. */
    undo: () => step(past, next),
    redo: () => step(next, past),
    get canUndo() {
      return past.length > 0
    },
    get canRedo() {
      return next.length > 0
    },
  }
}

/** The tools over the view with steps of their own to take back. */
export const OWN_UNDO = ['measure', 'hints', 'prepare', 'faces']

/**
 * Which undo (or redo) a key reaches: a tool's name; 'none' for a tool open with nothing to take back; 'part' for the
 * part's versions. tool: the one open over the view; features: the Features tab is open; can(name): it has a step.
 */
export function reachOf({ tool = '', features = false }, can) {
  if (OWN_UNDO.includes(tool)) return can(tool) ? tool : 'none'
  return features && can('features') ? 'features' : 'part'
}

/**
 * A list the service keeps (hints, caliper readings) made as it stood: what is not wanted taken out, what is missing
 * put in again. have: with ids; want: as bare() gives them. Returns the service's last answer, null where all stood.
 */
export async function matchKept(api, url, have, want, bare) {
  const left = want.map((x) => JSON.stringify(x))
  let answer = null
  for (const x of have) {
    const i = left.indexOf(JSON.stringify(bare(x)))
    if (i >= 0) left.splice(i, 1)
    else answer = await api(`${url}/${x.id}`, { method: 'DELETE' })
  }
  for (const body of left) answer = await api(url, { method: 'POST', body })
  return answer
}
