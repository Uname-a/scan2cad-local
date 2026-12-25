// SPDX-License-Identifier: AGPL-3.0-only
// Thin walls whose ends no longer reach the part (PARITY.md X19). A wall's ends
// are carried on to the part by pieces of its sketch, as long as the part was
// far away then: made longer or moved since, the part leaves a gap there, and
// made shorter, the wall comes out of it. The engine builds either without a
// word, so the lists of features say it. Only of walls whose ends were
// carried on: one drawn to end in the air is meant so.

import { endRays, freeEnds, tailsOf } from '../public/studio/thinmaths.js'

/** { [feature's id]: how many of its ends stand free }; {} where all is well. features: the engine's, whole; call: (tool, args) → { json }. */
export async function looseEnds(call, features = []) {
  const walls = features.flatMap((f) => {
    if (f.kind !== 'extrude' || !f.thin || f.op !== 'join' || f.suppressed || (f.result?.status ?? 'ok') !== 'ok') return []
    const s = features.find((x) => x.id === f.sketchId)
    const tails = s?.frame ? tailsOf(s.sketch).map((x) => x.id) : []
    if (!tails.length) return []
    // Those carried on alone are looked at: an end that met nothing was said then.
    return [{ id: f.id, ...endRays(f, { frame: s.frame, entities: s.sketch.entities }, tails) }]
  })
  const out = {}
  for (const { id, rays, ends } of walls) {
    if (!ends) continue
    const met = (await call('reverse_body_probe', { rays }))?.json?.rays?.map((r) => r.hits ?? []) ?? []
    const free = freeEnds(met, ends)
    if (free) out[id] = free
  }
  return out
}
