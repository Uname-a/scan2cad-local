// SPDX-License-Identifier: AGPL-3.0-only
// What a tool under its engine name put on the part: a feature more, a
// dimension more, or nothing new (a feature fitted or edited again).

/** What the answer says was made and was not there before, { id, failed: why it does not build, or null }; null for nothing new. before: the ids of the features then. */
export function anotherOf(json, before, tool = '') {
  const id = json?.feature?.id ?? json?.id
  if (tool === 'dimension_add' && json?.dimension) return { id: json.dimension.id, failed: null }
  if (id === undefined || before.has(id) || !(json.feature || json.closed !== undefined)) return null
  const broken = json.result?.status === 'failed' || json.feature?.status === 'failed'
  return { id, failed: broken ? (json.result?.message ?? json.feature?.message ?? json.failed?.find((f) => f.id === id)?.message ?? '?') : null }
}
