// SPDX-License-Identifier: AGPL-3.0-only
// The places of a brush's stroke (STUDIO.md W8, W42): spheres along the surface, as many as the stroke needs and no
// more; and how long smoothing one takes, said before it is painted. The service holds a step to the same most.

import { aboutTime } from '../abouttime.js'
import { t } from '../i18n.js'

/** Places a stroke has at most. */
export const MOST_PLACES = 3600
/** Of the brush's radius: how far a place is from the last one, and from any other of the stroke, at least. */
const NEXT = 0.7
const APART = 0.35
/** A change to the mesh that takes this long is said beforehand, ms. */
const LONG = 20_000

/**
 * A place painted, added to the stroke's centres where it adds something: 'added'; 'near' where the stroke has been;
 * 'full' where the stroke has all the places it can have.
 */
export function addPlace(centres, at, radius) {
  const from = (c) => Math.hypot(at[0] - c[0], at[1] - c[1], at[2] - c[2])
  if (centres.length && from(centres.at(-1)) < radius * NEXT) return 'near'
  if (centres.some((c) => from(c) < radius * APART)) return 'near'
  if (centres.length >= MOST_PLACES) return 'full'
  centres.push(at)
  return 'added'
}

/** The Smooth brush's keys; with how long a stroke takes, about, where that is long: as the last change to the mesh did (ms). */
export const smoothKeys = (took) =>
  took >= LONG
    ? t('Drag smooths the mesh, {time} a stroke on this one · [ and ] change the size · Ctrl + drag turns · Shift + drag moves', { time: aboutTime(took / 1000) })
    : t('Drag smooths the mesh · [ and ] change the size · Ctrl + drag turns · Shift + drag moves')
