// SPDX-License-Identifier: AGPL-3.0-only
// "How far it moved" as a colour (CLEANUP.md K84): each point from where it was
// read, or each triangle of the mesh off the cleaned points, blue where not at
// all, red at half the spec's ±0.1 mm or more, so what smoothing and meshing
// did is seen and not only their limits. The service works it out (cloud/moved.js).

import { t } from '../i18n.js'

/** Red from here on, mm: the spec's limit (±0.1 mm). */
export const RED = 0.1

/** The service's answer: { values (Float32Array), most, p95 }. */
export function readMoved(r) {
  const bytes = Uint8Array.from(atob(r.values), (c) => c.charCodeAt(0))
  return { values: new Float32Array(bytes.buffer), most: r.most, p95: r.p95 }
}

/** The colours of the points: rgb 0 … 1, grey where none was near. ramp(x, out, o) is the view's scale. */
export function pointColours({ values }, ramp, grey) {
  const out = new Float32Array(3 * values.length)
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) ramp(values[i] / RED, out, 3 * i)
    else out.set(grey, 3 * i)
  }
  return out
}

/** The colours of the mesh, a byte each of a triangle's three corners' rgb; amber where made up, as elsewhere. */
export function meshColours({ values }, ramp) {
  const out = new Uint8Array(9 * values.length)
  const c = [0, 0, 0]
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) ramp(values[i] / RED, c, 0)
    else [c[0], c[1], c[2]] = [0.95, 0.62, 0.13]
    for (let k = 0; k < 9; k++) out[9 * i + k] = Math.round(255 * c[k % 3])
  }
  return out
}

/** What the colours say. mm(v): a length in words. */
export const movedWords = ({ most, p95 }, mm, mesh) =>
  mesh
    ? t('How far the mesh lies off the cleaned points: blue on them, red {red} or more; amber made up, no points there. 95 % within {p95}, at most {most}.', { red: mm(RED), p95: mm(p95), most: mm(most) })
    : most
      ? t('How far each point is from where it was scanned: blue not moved, red {red} or more; grey made up. 95 % within {p95}, at most {most}.', { red: mm(RED), p95: mm(p95), most: mm(most) })
      : t('No point was moved: each lies where it was scanned.')
