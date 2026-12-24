// SPDX-License-Identifier: AGPL-3.0-only
// The part last shown, kept for the next start (STUDIO.md W55).

const KEY = 'lastPart'

export function keepLastPart(id) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    /* the first in the list, next time */
  }
}
export function lastPart() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** The part a start shows: the one asked for, else one the app's stopping cut short, to pick up; else the one last shown, if it is still there; else the first in the list. */
export const firstShown = (jobs, asked, last) => asked ?? (jobs.find((j) => j.interrupted) ?? jobs.find((j) => j.id === last) ?? jobs[0])?.id ?? null
