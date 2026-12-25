// SPDX-License-Identifier: AGPL-3.0-only
// The surface a solid was closed from, put out of sight (PARITY.md X24). The
// engine's "trim" makes a solid of surfaces and leaves them standing; one
// closed all round then goes into the STEP and the STL beside the solid, the
// same part twice. Whether a body is seen is no step of the engine's history,
// so it is held to the features each time: what a solid stands on is out of
// sight, and comes back once that solid is undone, suppressed or taken away.

const BUILT = new Set(['ok', undefined, null])

/** The surfaces that solids were closed from, by their ids: the full feature list of the engine. */
export const closedFrom = (features) => new Set((features ?? []).filter((f) => f.kind === 'trim' && BUILT.has(f.status)).flatMap((f) => (f.tools ?? []).filter((x) => x.kind === 'body').map((x) => x.id)))

/**
 * Out of sight what a solid was closed from, and in sight again what this put away and no solid stands on now.
 * bodies: the engine's, with id, closed and visible; put: the ids put away so far, kept up. set(id, visible).
 */
export async function putBehind({ from, bodies, put, set }) {
  for (const b of bodies ?? []) {
    if (from.has(b.id)) {
      if (b.closed || b.visible === false) continue
      if (await set(b.id, false)) put.add(b.id)
    } else if (put.has(b.id) && (b.visible !== false || (await set(b.id, true)))) put.delete(b.id)
  }
}
