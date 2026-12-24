// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's mesh read and its triangles selected off the page's thread (STUDIO.md W42), so the view turns and the
// buttons answer while a mesh of millions of triangles is read or searched. meshselect.js is its page's side.

import { fitPlane } from './planefit.js'
import { buildTree } from './meshtree.js'
import { pickMesh, stlTriangles } from './meshpick.js'
import { selectOn, someOf } from './meshfind.js'

let mesh = null
let found = null

/** What a step answers, and what of it is handed over rather than copied. */
const DO = {
  /** The mesh's STL, and a byte a triangle of what is made up (none: null), read: its corners and colours for the view. */
  async load({ stl, madeUp }) {
    const get = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null))
    const [file, marks] = await Promise.all([get(stl), get(madeUp).catch(() => null)])
    if (!file) return [{ missing: true }]
    mesh = pickMesh(stlTriangles(file))
    const flags = marks && marks.byteLength === mesh.count ? new Uint8Array(marks) : null
    // A byte a channel: a quarter of the memory floats take, on a mesh of millions of triangles.
    const colours = flags && new Uint8Array(9 * mesh.count)
    for (let t = 0; flags && t < mesh.count; t++) {
      for (let o = 9 * t; o < 9 * t + 9; o += 3) {
        colours[o] = flags[t] ? 0xf2 : 0xb8
        colours[o + 1] = flags[t] ? 0x9e : 0xc4
        colours[o + 2] = flags[t] ? 0x21 : 0xd0
      }
    }
    const positions = mesh.positions.slice()
    return [{ count: mesh.count, positions, colours, sphere: roundIt(mesh.positions) }, [positions.buffer, ...(colours ? [colours.buffer] : [])]]
  },
  /** The tree, for the page's ray; this worker keeps one too. */
  tree() {
    mesh.tree = buildTree(mesh)
    const order = mesh.tree.order.slice()
    const boxes = mesh.tree.boxes.slice()
    return [{ count: mesh.count, order, boxes }, [order.buffer, boxes.buffer]]
  },
  /** What the first shape and the first Piece need of the mesh, made before they are asked for. */
  warm({ part }) {
    return [{ made: Boolean(mesh[part]) }]
  },
  /** The triangles a selection takes, less what is hidden: { mask, count, size }, the mask in rows of `row`. */
  select({ sel, shown, row }) {
    found = selectOn(mesh, sel, shown, found)
    const mask = new Uint8Array(row * Math.max(1, Math.ceil(mesh.count / row)))
    mask.set(found.shown)
    return [{ mask, count: found.count, size: found.size }, [mask.buffer]]
  },
  /** The plane nearest the triangles last selected (planefit.js). */
  plane() {
    return [{ plane: found ? fitPlane(someOf(mesh, found.shown, found.count)) : null }]
  },
}

/** A ball round the mesh, for the view to know when none of it is in sight. */
function roundIt(P) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) {
    const v = P[i]
    if (v < lo[i % 3]) lo[i % 3] = v
    if (v > hi[i % 3]) hi[i % 3] = v
  }
  return P.length ? { centre: lo.map((v, a) => (v + hi[a]) / 2), radius: Math.hypot(...hi.map((v, a) => v - lo[a])) / 2 } : { centre: [0, 0, 0], radius: 0 }
}

self.onmessage = async (e) => {
  const { id, what, ...args } = e.data
  try {
    const [answer, over = []] = await DO[what](args)
    self.postMessage({ id, answer }, over)
  } catch (err) {
    self.postMessage({ id, error: err.message })
  }
}
