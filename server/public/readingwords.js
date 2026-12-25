// SPDX-License-Identifier: AGPL-3.0-only
// What a reading taken in Studio (server readings.js, PARITY.md X31) says of
// itself, in the window and on the inspection report: what each thing measured
// is, and what each value is of. t: the translator of whoever writes it.

/** What was picked: "the hole of Drill 1", "an edge". x: { what, kind?, side?, name? }. */
export function thingWords(x, t) {
  if (!x) return ''
  if (x.what === 'element') return x.name ?? t('Reference element')
  if (x.what === 'scan') return t('Point of the scan')
  if (x.what === 'edge') return t('Edge')
  if (x.what === 'corner') return t('Corner')
  if (x.what === 'place') return t('Place on the part')
  const kind = x.kind === 'cylinder' ? (x.side === 'bore' ? t('Hole') : t('Round')) : x.kind === 'plane' ? t('Flat face') : x.kind === 'cone' ? t('Cone') : x.kind === 'sphere' ? t('Ball') : t('Face')
  return x.name ? t('{kind} of {feature}', { kind, feature: x.name }) : kind
}

/** Both things of a reading. */
export const pairWords = (r, t) => (r.b ? t('{a} to {b}', { a: thingWords(r.a, t), b: thingWords(r.b, t) }) : thingWords(r.a, t))

/** What a value is: { what, of }. two: whether two things were measured, so whose it is has to be said. r: the reading. */
export function valueWords(v, r, t) {
  if (v.what === 'distance') return r.anchor === 'near' ? t('Distance, near sides') : r.anchor === 'far' ? t('Distance, far sides') : t('Distance')
  if (v.what === 'angle') return t('Angle')
  const name = v.what === 'cone' ? t('Cone’s angle') : t('Diameter')
  return r.b ? t('{size}, {thing}', { size: name, thing: thingWords(r[v.of], t) }) : name
}

/** Said of a value of the scan that is no longer under the part. */
export const beforeWords = (t) => t('As the scan was read before the part was moved off it there.')

/** Why the scan's value has no ±, or there is none (trust.js). */
export const whyWords = (why, t) =>
  ({
    point: t('One point of the scan: no ± can be said.'),
    numbers: t('Made of numbers typed in: no ± can be said.'),
    turned: t('Laid along something else, not fitted: no ± can be said.'),
    cut: t('Its worst points were left out: no ± can be said.'),
    few: t('Too few points under it to say a ±.'),
    held: t('The scan does not say this: no ±.'),
  })[why] ?? ''
