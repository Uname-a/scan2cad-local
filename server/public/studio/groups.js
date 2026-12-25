// SPDX-License-Identifier: AGPL-3.0-only
// The groups of Studio's History (PARITY.md X32), as lists of features that
// stand one after the other: [{ id, name, features: [ids], folded }]. The
// engine has folders for bodies alone, so these are the app's own, kept beside
// the part, and change nothing of it. Nothing here draws.

/** The groups as they still hold: each its longest run of features that stand together in the list; one of fewer than two is none any more. order: the features' ids as they stand. */
export function tidied(groups, order) {
  const at = new Map(order.map((id, i) => [id, i]))
  const seen = new Set()
  return groups.flatMap((g) => {
    const places = g.features.filter((id) => at.has(id) && !seen.has(id)).map((id) => at.get(id)).sort((a, b) => a - b)
    let best = []
    let run = []
    for (const p of places) {
      run = run.length && p === run.at(-1) + 1 ? [...run, p] : [p]
      if (run.length > best.length) best = run
    }
    const features = best.map((p) => order[p])
    features.forEach((id) => seen.add(id))
    return features.length > 1 ? [{ ...g, features }] : []
  })
}

/** A new group of features that stand together, taken out of the groups they were in; null where they do not. */
export function grouped(groups, ids, name, order) {
  const places = ids.map((id) => order.indexOf(id)).sort((a, b) => a - b)
  if (ids.length < 2 || places[0] < 0 || places.some((p, i) => i && p !== places[i - 1] + 1)) return null
  const mine = new Set(ids)
  const rest = groups.map((g) => ({ ...g, features: g.features.filter((id) => !mine.has(id)) }))
  return tidied([...rest, { id: Math.max(0, ...groups.map((g) => g.id)) + 1, name, features: places.map((p) => order[p]), folded: false }], order)
}

/** After features were moved to stand after another (null: at the top): put into the group they landed in the middle of, out of the one they left. order: as it is now. */
export function afterMove(groups, moved, order) {
  const mine = new Set(moved)
  const first = order.findIndex((id) => mine.has(id))
  const last = order.findLastIndex((id) => mine.has(id))
  const whole = (g) => g.features.every((id) => mine.has(id))
  const into = groups.find((g) => !whole(g) && g.features.includes(order[first - 1]) && g.features.includes(order[last + 1]))
  return tidied(groups.map((g) => (whole(g) ? g : { ...g, features: [...g.features.filter((id) => !mine.has(id)), ...(g === into ? moved : [])] })), order)
}

/** Where features dropped on a row go: the id they stand after, null for the top; undefined where they stand there already. below: on its lower half. */
export function dropAfter(order, moved, on, below) {
  const mine = new Set(moved)
  let i = order.indexOf(on) + (below ? 0 : -1)
  while (i >= 0 && mine.has(order[i])) i--
  const after = i < 0 ? null : order[i]
  const rest = order.filter((id) => !mine.has(id))
  const at = after === null ? 0 : rest.indexOf(after) + 1
  const now = [...rest.slice(0, at), ...order.filter((id) => mine.has(id)), ...rest.slice(at)]
  return now.every((id, k) => id === order[k]) ? undefined : after
}

// ---- changes that wait (waiting.js)

/** The list with one more: updates of one feature are one, a parameter's last value counts, a feature suppressed and brought back is neither. */
export function added(had, { tool, args }) {
  const same = (c) => c.tool === tool && (tool === 'reverse_parameter_set' ? c.args.parameter === args.parameter : c.args.feature === args.feature)
  if (tool === 'reverse_feature_update') {
    const was = had.find(same)
    return was ? had.map((c) => (c === was ? { tool, args: { ...args, set: { ...was.args.set, ...args.set } } } : c)) : [...had, { tool, args }]
  }
  if (tool === 'reverse_parameter_set') return [...had.filter((c) => !same(c)), { tool, args }]
  if (tool === 'reverse_feature_suppress') {
    const back = had.find((c) => c.tool === tool && c.args.on !== args.on && String(c.args.features) === String(args.features))
    if (back) return had.filter((c) => c !== back)
  }
  return [...had, { tool, args }]
}
