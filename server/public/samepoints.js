// SPDX-License-Identifier: AGPL-3.0-only
// The same places picked on two scans of one part (app/addbyhand.js): whether
// they can be. Nothing of the page in here.

/** The most the distance between two places differs from the same distance on the other (mm); 0 for fewer than two. */
export function apartness(a, b) {
  let most = 0
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) {
      const d = (p) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1], p[i][2] - p[j][2])
      most = Math.max(most, Math.abs(d(a) - d(b)))
    }
  }
  return most
}
