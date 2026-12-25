// SPDX-License-Identifier: AGPL-3.0-only
// What a worker does for a mesh whose triangles are selected (STUDIO.md W42), so the view turns and the buttons answer
// while a mesh of millions of triangles is read or searched: the cleanup's (meshpick.worker.js), and Studio's scan
// (../studio/scan.worker.js), which adds steps of its own. meshselect.js is their page's side.

import { fitPlane } from './planefit.js'
import { makeLevels } from './meshlevels.js'
import { buildTree } from './meshtree.js'
import { pickMesh, stlTriangles } from './meshpick.js'
import { selectOn, someOf } from './meshfind.js'

/** The steps, by name, each answering [its answer, what of it is handed over rather than copied]; mesh() and found(): the mesh read and the triangles last selected. */
export function meshWork() {
  let mesh = null
  let found = null
  const steps = {
    /** The mesh's STL, and a byte a triangle of what is made up (none: null), read: its corners and colours for the view. */
    async load({ stl, madeUp }) {
      const get = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null))
      const [file, marks] = await Promise.all([get(stl), madeUp ? get(madeUp).catch(() => null) : null])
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
    /** The mesh in fewer triangles, for a card too slow to turn the whole of it (GPU.md GP27). */
    levels() {
      const got = makeLevels(mesh)
      return [got, [got.boxes.buffer, ...got.levels.flatMap((l) => [l.index.buffer, l.starts.buffer])]]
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
  return { steps, mesh: () => mesh, found: () => found }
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

/** The steps answered to the page that made this worker. */
export function serve(steps) {
  self.onmessage = async (e) => {
    const { id, what, ...args } = e.data
    try {
      const [answer, over = []] = await steps[what](args)
      self.postMessage({ id, answer }, over)
    } catch (err) {
      self.postMessage({ id, error: err.message })
    }
  }
}
