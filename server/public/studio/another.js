// SPDX-License-Identifier: AGPL-3.0-only
// What a tool under its engine name put on the part: a feature more, a
// dimension more, or nothing new (a feature fitted or edited again); and
// whether what it did is taken back (STUDIO.md W74).

/** What the answer says was made and was not there before, { id, failed: why it does not build, or null }; null for nothing new. before: the ids of the features then. */
export function anotherOf(json, before, tool = '') {
  const id = json?.feature?.id ?? json?.id
  if ((tool === 'dimension_add' || tool === 'dimension_caliper') && json?.dimension) return { id: json.dimension.id, failed: null }
  if (id === undefined || before.has(id) || !(json.feature || json.closed !== undefined)) return null
  const broken = json.result?.status === 'failed' || json.feature?.status === 'failed'
  return { id, failed: broken ? (json.result?.message ?? json.feature?.message ?? json.failed?.find((f) => f.id === id)?.message ?? '?') : null }
}

/**
 * What becomes of a tool's step once it answered: { another (as anotherOf, or null), back, held }. back: why the step is to be taken
 * back to the mark, or null: it put features on the part and did not work, so none is left there. held: the feature that does not
 * build stays, the box's own to try again or take back, for there is no going back so.
 * r: the call's answer. tool: its name. before: the ids of the features then; count: how many there are now. mark: the checkpoint to
 * go back to, if any. failure: why what it made does not build, by the answer (toolbox.js failureOf), or null.
 */
export function afterTool(r, { tool, before, count, mark = null, failure = null }) {
  const another = r.ok ? anotherOf(r.json, before, tool) : null
  const why = r.ok ? (another?.failed ?? failure) : r.error
  // Stopped, the person sees what there is; what the reverse tools make is all that a mark takes back whole.
  if (why && !r.stopped && mark && tool.startsWith('reverse_') && count > before.size) return { another: null, back: why, held: false }
  return { another, back: null, held: Boolean(another?.failed) }
}
