// SPDX-License-Identifier: AGPL-3.0-only
// How much the cleanup's view shows, for the line under it: the points, or, while the tools act on the mesh, its
// triangles (STUDIO.md W75).

import { t, tn } from '../i18n.js'

const fmt = (n) => Number(n).toLocaleString()

/** The count in words. mesh: its triangles, while the tools act on it; else sample: { count, total } of the points; place: loaded for the place looked at. '' with neither. */
export function countWords({ mesh = null, sample = null, place = false }) {
  if (mesh !== null) return tn(mesh, '{n} triangle', '{n} triangles', { n: fmt(mesh) })
  if (!sample) return ''
  if (place) return t('{n} of the {total} points here', { n: fmt(sample.count), total: fmt(sample.total) })
  if (sample.count < sample.total) return t('{n} of {total} points shown', { n: fmt(sample.count), total: fmt(sample.total) })
  return tn(sample.total, '{n} point', '{n} points', { n: fmt(sample.total) })
}
