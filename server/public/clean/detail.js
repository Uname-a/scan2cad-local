// SPDX-License-Identifier: AGPL-3.0-only
// More points where the view looks (CLEANUP.md K3): zoomed in on a cloud larger than the view holds, every point of the
// place looked at is asked for in place of the even sample of the whole.

/**
 * The box to ask for: a box, null for the whole cloud, or undefined where what is there (had: its box, or null for the
 * whole) will do. at: the place looked at; half: how far the view reaches from it, mm; bounds: the cloud's; sampled:
 * whether the view holds only some of the points; split: two scans side by side, of which only one is zoomed in on, so
 * both are shown whole.
 */
export function boxWanted({ at, half, bounds, had, sampled, split }) {
  const near = !split && sampled && 2 * half < Math.max(...bounds.size) * 0.4
  if (!near) return had ? null : undefined
  const box = { min: at.map((v, a) => Math.max(v - half, bounds.min[a])), max: at.map((v, a) => Math.min(v + half, bounds.max[a])) }
  const same = had && ['min', 'max'].every((e) => box[e].every((v, a) => Math.abs(v - had[e][a]) < half * 0.25))
  return same ? undefined : box
}
