// SPDX-License-Identifier: AGPL-3.0-only
// What is read of the part as it stood before one of its features (PARITY.md
// X18, X19): the round the scan has where two sets of faces meet, when the
// round between them stands already and the edge is gone; and what lies ahead
// of a thin wall's ends, when the wall itself is in the way. The rollback bar
// goes to just above the feature, the reading is made, and the engine is put
// back to where it was (studio.js before).

const num3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const MOST_RAYS = 2000

/** What is asked for, checked: { round: { body, between } } or { rays }, or a reason. */
export function checkBefore({ round, rays }) {
  if (round) {
    const { body, between } = round
    if (!['number', 'string'].includes(typeof body) || !Array.isArray(between) || between.length !== 2 || !between.every((x) => Array.isArray(x) && x.length)) return 'Pick faces in both sets first.'
    return { round: { body, between } }
  }
  if (!Array.isArray(rays) || !rays.length || rays.length > MOST_RAYS || !rays.every((r) => num3(r?.from) && num3(r?.dir))) return 'Say what to read: a round, or rays.'
  return { rays: rays.map(({ from, dir }) => ({ from, dir })) }
}

/** The face of a body's list that the engine's own telling of one ({ kind, centroid, dir }) or its number there names: its index, or null. */
export function faceToldBy(list, told) {
  if (Number.isInteger(told)) return list.some((f) => f.index === told) ? told : null
  if (!num3(told?.centroid)) return null
  let best = null
  for (const f of list) {
    if (f.kind !== told.kind || !num3(f.centroid)) continue
    if (f.kind === 'plane' && num3(told.dir) && num3(f.normal) && dot(f.normal, told.dir) < 0.999) continue
    const off = Math.hypot(...f.centroid.map((x, k) => x - told.centroid[k]))
    if (!best || off < best.off) best = { index: f.index, off }
  }
  return best?.index ?? null
}

/** The reading itself, on the part as it is just then. call: (tool, args) → { json }. */
export async function readBefore(call, { round, rays }) {
  if (rays) {
    const hits = []
    for (let i = 0; i < rays.length; i += 200) hits.push(...((await call('reverse_body_probe', { rays: rays.slice(i, i + 200) }))?.json?.rays ?? []).map((x) => x.hits ?? []))
    return { hits }
  }
  const list = (await call('reverse_body_describe', { body: round.body, edges: false }))?.json?.bodies?.[0]?.faceList ?? []
  const [a, b] = round.between.map((set) => [...new Set(set.map((x) => faceToldBy(list, x)).filter((i) => i !== null))])
  if (!a.length || !b.length) return { read: null }
  const edges = a.flatMap((i) => b.filter((j) => j !== i).map((j) => ({ faces: [i, j], optional: true })))
  return { read: (await call('reverse_body_fillet_read', { body: round.body, edges }))?.json ?? null }
}
