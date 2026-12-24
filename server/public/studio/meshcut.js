// SPDX-License-Identifier: AGPL-3.0-only
// Where a plane cuts a mesh, in the window itself (PARITY.md X12), so that the
// cut follows the hand on a scan of millions of triangles. Only to look at:
// what is fitted to the cut is the engine's own cut there.

/**
 * The pieces of the cut, six numbers each (its two ends), triangle by triangle in no order. P: nine numbers a triangle;
 * plane: { origin, normal }.
 */
export function cutOf(P, { origin, normal }) {
  const [a, b, c] = normal
  const d = a * origin[0] + b * origin[1] + c * origin[2]
  let out = new Float32Array(6 * 4096)
  let n = 0
  const end = (o, p, h, q, k) => {
    const f = h / (h - k)
    out[n++] = P[o + p] + (P[o + q] - P[o + p]) * f
    out[n++] = P[o + p + 1] + (P[o + q + 1] - P[o + p + 1]) * f
    out[n++] = P[o + p + 2] + (P[o + q + 2] - P[o + p + 2]) * f
  }
  for (let o = 0; o + 8 < P.length; o += 9) {
    const h0 = a * P[o] + b * P[o + 1] + c * P[o + 2] - d
    const h1 = a * P[o + 3] + b * P[o + 4] + c * P[o + 5] - d
    const h2 = a * P[o + 6] + b * P[o + 7] + c * P[o + 8] - d
    // One in the plane counts as above it: no triangle is cut twice at a corner.
    const s0 = h0 >= 0
    const s1 = h1 >= 0
    const s2 = h2 >= 0
    if (s0 === s1 && s1 === s2) continue
    if (n + 6 > out.length) {
      const more = new Float32Array(2 * out.length)
      more.set(out)
      out = more
    }
    if (s0 !== s1) end(o, 0, h0, 3, h1)
    if (s1 !== s2) end(o, 3, h1, 6, h2)
    if (s2 !== s0) end(o, 6, h2, 0, h0)
  }
  return out.slice(0, n)
}
