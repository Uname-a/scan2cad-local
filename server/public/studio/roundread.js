// SPDX-License-Identifier: AGPL-3.0-only
// What the engine read of the rounds along some edges of the scan
// (reverse_body_fillet_read), as one radius to take: roundaids.js shows it.

/** A round value lies so many of the reading's own scatters from it at most to be offered first. */
const SURE = 3

/** What is offered of the edges read: { mm, spread, n, of, nominal: the round value the reading cannot be told from, or null }; null where no edge had a round. */
export function roundRead(json) {
  const read = (json?.edges ?? []).filter((e) => e.round === true && e.radius > 0)
  if (!read.length) return null
  const sizes = read.map((e) => e.radius).sort((a, b) => a - b)
  const mm = json.median ?? sizes[sizes.length >> 1]
  const spread = Math.max(sizes.at(-1) - sizes[0], ...read.map((e) => e.sigma ?? 0))
  // One edge's own nominal, or the one they all have.
  const names = new Set(read.map((e) => e.nominal))
  const nominal = names.size === 1 && read.every((e) => Math.abs(e.radius - e.nominal) <= Math.max(SURE * (e.sigma ?? 0), 0.01)) ? read[0].nominal : null
  return { mm, spread, n: read.length, of: (json.edges ?? []).length + (json.sharp?.edges?.length ?? 0), nominal: nominal ?? null }
}
