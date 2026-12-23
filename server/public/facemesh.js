// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The faces of the part's STEP file as the service gives them (server
// stepfaces.js), read for the 3D view: each face's own triangles, and a colour
// that no face beside it has.

/** Quiet colours, told apart on a light view and a dark one; none near the picked face's blue. */
export const PALETTE = ['#dfe4e9', '#f6d3ae', '#bfe6c8', '#f5c6ca', '#ece2a6', '#d6c9ef', '#abe2e0', '#efc39b', '#cfdfae', '#e9c0e0']

/**
 * The service's bytes read: { faces, positions, normals, indices, edges, faceOf (each triangle's face), all (whether
 * every face's feature was asked for) }. Throws on anything else.
 */
export function parseFaces(buffer) {
  const head = new DataView(buffer)
  if (buffer.byteLength < 8 || head.getUint32(0, false) !== 0x53324631) throw new Error('Not the faces of a part.') // "S2F1"
  const length = head.getUint32(4, true)
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)))
  let at = 8 + length
  const take = (Type, n) => {
    const a = new Type(buffer, at, n)
    at += a.byteLength
    return a
  }
  const positions = take(Float32Array, 3 * h.corners)
  const normals = take(Float32Array, 3 * h.corners)
  const indices = take(Uint32Array, 3 * h.triangles)
  const edges = take(Float32Array, 6 * h.segments)
  const faceOf = new Int32Array(h.triangles).fill(-1)
  h.faces.forEach((f, i) => faceOf.fill(i, f.tris[0], f.tris[0] + f.tris[1]))
  return { faces: h.faces, positions, normals, indices, edges, faceOf, all: h.all === true }
}

/**
 * A colour for each face, its number in the palette: the least used one no face it meets has; of a face that meets
 * more than the palette has, the least used of all. The largest faces choose first, so the same part is coloured the same.
 */
export function faceColours(faces, colours = PALETTE.length) {
  const of = new Array(faces.length).fill(-1)
  const used = new Array(colours).fill(0)
  const order = faces.map((_, i) => i).sort((a, b) => faces[b].area - faces[a].area || a - b)
  for (const i of order) {
    const beside = new Set(faces[i].meets.map((j) => of[j]))
    const free = used.map((_, c) => c).filter((c) => !beside.has(c))
    const c = (free.length ? free : used.map((_, k) => k)).reduce((a, b) => (used[b] < used[a] ? b : a))
    of[i] = c
    used[c]++
  }
  return of
}

/**
 * The line round some of the faces, as pairs of ends: the sides of their triangles that no other of those triangles
 * shares. A side is known by where its ends lie, so neither the line two of the faces share nor a round face's seam is drawn.
 */
export function outline({ faces, positions, indices }, which) {
  const sides = new Map()
  const at = (i) => `${Math.round(positions[3 * i] * 1e3)},${Math.round(positions[3 * i + 1] * 1e3)},${Math.round(positions[3 * i + 2] * 1e3)}`
  for (const f of which) {
    const [from, count] = faces[f].tris
    for (let t = from; t < from + count; t++)
      for (let k = 0; k < 3; k++) {
        const [a, b] = [indices[3 * t + k], indices[3 * t + ((k + 1) % 3)]]
        const [p, q] = [at(a), at(b)]
        if (p === q) continue
        const key = p < q ? `${p} ${q}` : `${q} ${p}`
        const had = sides.get(key)
        if (had) had.n++
        else sides.set(key, { n: 1, a, b })
      }
  }
  const ends = []
  for (const { n, a, b } of sides.values()) if (n === 1) ends.push(...positions.subarray(3 * a, 3 * a + 3), ...positions.subarray(3 * b, 3 * b + 3))
  return Float32Array.from(ends)
}

/**
 * What is lit for a feature picked in the list: itself where faces of the part are its own, else the features made from it
 * that have some. list: the tree's features, each with what it is made from; by: the features that made the part's faces.
 */
export function lights(id, list, by) {
  const seen = new Set()
  let ids = [id]
  while (ids.length) {
    const own = ids.filter((i) => by.has(i))
    if (own.length) return own
    for (const i of ids) seen.add(i)
    ids = list.filter((f) => !seen.has(f.id) && f.from?.some((i) => ids.includes(i))).map((f) => f.id)
  }
  return []
}

/** Whether the faces picked hang together, each beside another of them. */
export function touching(faces, picked) {
  const want = new Set(picked)
  const seen = new Set(picked.slice(0, 1))
  const queue = [...seen]
  while (queue.length)
    for (const j of faces[queue.pop()].meets)
      if (want.has(j) && !seen.has(j)) {
        seen.add(j)
        queue.push(j)
      }
  return seen.size === want.size
}
