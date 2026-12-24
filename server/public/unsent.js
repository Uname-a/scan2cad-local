// SPDX-License-Identifier: AGPL-3.0-only
// The edits not yet sent as they are kept beside the part and taken up again
// (STUDIO.md W54; server unsent.js keeps them, app/keptedits.js writes and
// offers them). No page is needed here, so the tests read it as it is.
//
// A state: { numbers: { [field]: as typed }, names: { [field or feature's id]: what it is called }, asked
// (app/featurestate.js), sketches: [[id, steps]], drawn: the new sketches (app/tree.js), faces: the face edits,
// editor: the sketch open in the editor, { sketch: its id, or null } or { about: a new one }, with its ops, or null,
// live: they were being tried live }.

/** A number's field, as it is named in a state. */
export const fieldKey = ({ type, sketch, id }) => `${type}/${sketch ?? ''}/${id}`

/** The state to keep: null where nothing is unsent. A field emptied is no change (app/tree.js treeEdits). */
export function toKeep({ numbers = {}, names = {}, asked = {}, sketches = [], drawn = [], faces = [], editor = null, live = false }) {
  const typed = Object.fromEntries(Object.entries(numbers).filter(([, v]) => String(v).trim() !== ''))
  const state = { numbers: typed, names: {}, asked, sketches, drawn, faces, editor, live }
  if (!changesIn(state) && !editor) return null
  for (const k of [...Object.keys(typed), ...Object.keys(asked), ...sketches.map(([id]) => id), ...(editor?.sketch ? [editor.sketch] : [])]) if (names[k]) state.names[k] = names[k]
  return state
}

/** How many changes a state holds, the sketch open in the editor apart. */
export const changesIn = (s) => Object.keys(s.numbers).length + Object.keys(s.asked).length + s.sketches.length + s.drawn.length + s.faces.length

/** Whether a state holds steps on one of the part's sketches. */
export const holdsSketch = (s, id) => s.editor?.sketch === id || s.sketches.some(([x]) => x === id)

/** The numbers a part's tree has fields for. */
function fieldsOf(tree) {
  const keys = new Set((tree.parameters ?? []).map((p) => fieldKey({ type: 'parameter', id: p.id })))
  for (const f of tree.features ?? []) {
    if (f.editable && f.value !== undefined) keys.add(fieldKey({ type: 'feature', id: f.id }))
    for (const d of f.dimensions ?? []) if (d.editable) keys.add(fieldKey({ type: 'dimension', sketch: f.id, id: d.id }))
  }
  return keys
}

/**
 * A kept state taken up on the part as shown: { state, editor, left }. now: what is changed on the page already, which
 * stays where both change one thing; left: the names of what the part has no place for any more, left out.
 */
export function takenUp(kept, now, tree) {
  const left = []
  const names = kept.names ?? {}
  const rows = tree.features ?? []
  const has = (id) => rows.some((f) => f.id === Number(id))
  const only = (entries, ok) => Object.fromEntries(entries.filter(([k, v]) => ok(k, v) || !left.push(names[k] ?? k)))
  const fields = fieldsOf(tree)
  const numbers = only(Object.entries(kept.numbers), (k) => fields.has(k))
  // Rolled back to a feature: null for none, which every part has.
  const asked = only(Object.entries(kept.asked), (k, v) => (k === 'roll' ? v === null || has(v) : has(k)))
  const isSketch = (id) => rows.some((f) => f.id === id && f.kind === 'sketch')
  const sketchLeft = (id) => left.push(names[id] ?? String(id))
  const sketches = kept.sketches.filter(([id]) => isSketch(id) || !sketchLeft(id))
  // New sketches are told apart by a number of the page's own: past those it has.
  let next = Math.max(0, ...now.drawn.map((n) => n.id))
  const ids = new Map()
  const fresh = (n) => ({ ...n, id: ids.get(n.id) ?? ids.set(n.id, ++next).get(n.id) })
  const drawn = kept.drawn.map(fresh)
  let editor = kept.editor
  if (editor?.about) editor = { ...editor, about: fresh(editor.about) }
  else if (editor && !isSketch(editor.sketch)) {
    sketchLeft(editor.sketch)
    editor = null
  }
  const mine = new Set(now.sketches.map(([id]) => id))
  return {
    state: {
      numbers: { ...numbers, ...now.numbers },
      asked: { ...asked, ...now.asked },
      sketches: [...sketches.filter(([id]) => !mine.has(id)), ...now.sketches],
      drawn: [...drawn, ...now.drawn],
      faces: [...kept.faces, ...now.faces],
    },
    editor,
    left: [...new Set(left)],
  }
}

/**
 * The part as it stands, told from itself once changed: by when it was made (result.finished, as versions.js tells its
 * states apart), not by when its last run ended (job.finished). A change cancelled, refused or only tried ends a run
 * and leaves the part as it was, and the edits on it stay in their fields.
 */
export const partKey = (job, result) => `${job.id}/${result?.finished ?? job.finished}`
