// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A sparse CAD tessellation (an STL exported from CAD: vertices only on its
// edges and rims, triangles running right across its faces) densified before
// anything is measured on it. A section through it has a point only where it
// crosses an edge, too few for the sketch fit to read a line between two
// corners, so the profile route's sketches come out unclosed and one
// profile is left to stand for the whole part. Cutting the triangles until
// no edge is longer than scan_qa's densifyTo leaves the surface where it was
// and gives every face points to fit.

/**
 * The edge length to densify to: scan_qa's own suggestion, made longer if
 * that would exceed the triangle limit. Triangles grow about with
 * 1 / edge², so the edge is scaled by the square root of the overshoot,
 * with a margin. null when the scan needs none.
 * @param {object} qa - scan_qa's answer
 * @param {number} [maxTriangles]
 * @param {number} [triangles] - the triangles one densify at qa.densifyTo gave
 */
export function densifyEdge(qa, maxTriangles, triangles) {
  const t = qa?.tessellation
  if (!t?.sparse) return null
  const want = Number(t.densifyTo)
  if (!(want > 0)) return null
  if (!(triangles > 0) || !(maxTriangles > 0) || triangles <= maxTriangles) return want
  return Math.round(want * Math.sqrt(triangles / maxTriangles) * 1.1 * 100) / 100
}

/**
 * Densify the scan when scan_qa found a sparse CAD tessellation, and take the
 * result into use. Returns the prep step to record, or null when nothing was
 * done.
 */
export async function densifySparse({ qa, maxTriangles, tryCall, log }) {
  let edge = densifyEdge(qa)
  if (!edge) return null
  let r = await tryCall('mesh_densify', { maxEdge: edge })
  if (!r) return null
  let triangles = r.json?.report?.triangles ?? r.json?.mesh?.triangles
  if (maxTriangles > 0 && triangles > maxTriangles) {
    // Too fine for the limit: the copy discarded, densified again coarser.
    edge = densifyEdge(qa, maxTriangles, triangles)
    await tryCall('mesh_discard_edited', {}, { quiet: true })
    r = await tryCall('mesh_densify', { maxEdge: edge })
    if (!r) return null
    triangles = r.json?.report?.triangles ?? r.json?.mesh?.triangles
  }
  if (!(await tryCall('mesh_use_edited', {}))) return null
  const spacing = qa.tessellation.spacing
  log(`Densified the CAD mesh: edges under ${edge} mm${triangles ? `, ${triangles.toLocaleString('en')} triangles` : ''}`)
  return {
    step: `densified the CAD mesh to edges under ${edge} mm${triangles ? ` (${triangles.toLocaleString('en')} triangles)` : ''}`,
    note: `a CAD export, not a scan: its vertices lay ${spacing ?? '?'} mm apart, on its edges only; the surface unchanged, points added inside its faces for the fits`,
  }
}
