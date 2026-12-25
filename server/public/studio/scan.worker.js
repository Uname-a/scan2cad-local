// SPDX-License-Identifier: AGPL-3.0-only
// Studio's scan read, cut and selected off the page's thread: the steps of the
// cleanup's worker (../mesh/meshwork.js) and those of Studio's own: a plane's
// cut, and what is selected and the regions (regionwork.js). scan.js and
// regions.js are its page's side.

import { buildTree } from '../mesh/meshtree.js'
import { meshWork, serve } from '../mesh/meshwork.js'
import { acrossAt, looksOf, wallAcross } from './acrossmaths.js'
import { packed, unpacked } from './labels.js'
import { cutOf } from './meshcut.js'
import { lookOf } from './meshlook.js'
import { mirrorPlane } from './mirrorplane.js'
import { vertexPast } from './patchmaths.js'
import { RegionWork } from './regionwork.js'
import { offScan } from './repeatmaths.js'
import { rangeOf, thicknesses, wallsOf } from './wallmaths.js'

const { steps, mesh } = meshWork()
let work = null
const region = () => (work ??= new RegionWork(mesh()))
/** What is shown of it: whether the regions have their colours, and those picked. */
let look = { regions: true, hot: [] }
/** The number of the last cut asked for. */
let newest = 0
/** The engine's vertices, by the address they were read from. */
let cloud = { at: null, points: null }
async function cloudOf(at) {
  if (cloud.at !== at) {
    const r = await fetch(at)
    if (!r.ok) throw new Error('The scan’s points are not there.')
    cloud = { at, points: new Float32Array(await r.arrayBuffer()) }
  }
  return cloud.points
}

/** An answer with the colours as they now are, and with labels the region of each triangle. */
function seen(answer, labels = false) {
  const picture = region().picture(look)
  const own = labels ? region().label.slice() : null
  return [{ ...answer, picture, ...(own ? { labels: own, meta: region().kept() } : {}) }, [picture.buffer, ...(own ? [own.buffer] : [])]]
}

serve({
  ...steps,
  /** Where a plane cuts it (meshcut.js). */
  cut({ plane }) {
    const ends = cutOf(mesh().positions, plane)
    return [{ ends }, [ends.buffer]]
  },
  /** Its corners' normals, shaded smooth, and their colours by how it bends (meshlook.js). */
  look() {
    const got = lookOf(mesh().positions, mesh().corners)
    return [got, [got.normals.buffer, got.colours.buffer]]
  },
  /** How far places lie from it, looking their way (repeatmaths.js). */
  off({ P, N }) {
    const d = offScan(mesh().positions, P, N)
    return [{ d }, [d.buffer]]
  },
  /** The plane it mirrors itself about (mirrorplane.js), or null. dirs: ways its faces look. */
  mirror: ({ dirs }) => [{ plane: mirrorPlane(region().sheet, dirs) }],
  /** Its walls, read where both skins were scanned (wallmaths.js); near: only beside those places. */
  walls({ near, under }) {
    const m = mesh()
    m.tree ??= buildTree(m)
    const all = thicknesses({ P: m.positions, tree: m.tree }, { near })
    return [{ walls: wallsOf(all, { under }), range: rangeOf(all, { under }) }]
  },
  /** Its wall along a sketch's line, to the one side of it and to the other (acrossmaths.js): [as wallAcross gives it, or null, …]. */
  across({ sketch, how, reach, under }) {
    const m = mesh()
    m.tree ??= buildTree(m)
    const scan = { P: m.positions, tree: m.tree }
    return [[1, -1].map((way) => {
      const { from, along, d } = looksOf(sketch, { how, way, reach })
      return wallAcross(d, acrossAt(scan, from, along), { under })
    })]
  },
  /** What the first cut into regions needs, made while nobody waits for it. */
  ready() {
    region().warm()
    return [{}]
  },
  pick: (args) => seen(region().select(args)),
  /** The regions in a window drawn over the view. */
  within: ({ sel, whole }) => [{ ids: region().within(sel, whole) }],
  show(next) {
    look = { ...look, ...next }
    return seen({})
  },
  /** Another cut is wanted, turn its number: those before it are given up. */
  newer({ turn }) {
    newest = Math.max(newest, turn)
    return [{}]
  },
  /** The colours a cut will give, about, on a scan so large that they are had sooner. */
  glance({ how, turn }) {
    if (turn < newest || !region().large) return [null]
    const picture = region().glance(how, look)
    return [{ picture }, [picture.buffer]]
  },
  async segment({ how, turn }) {
    const got = turn < newest ? null : await region().segmentUnless(() => turn < newest, how)
    return got ? seen(got, true) : [null]
  },
  edit({ edit }) {
    const got = region().edit(edit)
    return got.why ? [got] : seen({ ...got, chosen: region().chosen() }, true)
  },
  back() {
    const got = region().undo()
    return got ? seen(got, true) : [null]
  },
  forth() {
    const got = region().redo()
    return got ? seen(got, true) : [null]
  },
  /** The regions kept with the part (studioregions.js) taken up; fits: false where they are of another mesh. */
  async take({ doc, pose }) {
    const labels = await unpacked(doc.labels)
    // Of a mesh that was edited: its triangles come in another order each time it is opened (regionwork.js carry()).
    if (!region().take(doc, labels) && !(doc.middles && region().carry({ meta: doc, labels, middles: Float32Array.from(await unpacked(doc.middles), (v) => v / 100) }, pose))) return [{ fits: false }]
    return seen({ fits: true, ...region().list() }, true)
  },
  /** After an edit of the mesh (meshform.js): the regions as they were on this very mesh before (had: { meta, labels } each), else those of the mesh before it, last (or null), by the triangles that still stand; fits: false where most are gone. */
  carry({ had, last, move }) {
    if (!had.some((h) => region().take(h.meta, h.labels)) && !(last && region().carry(last, move))) return [{ fits: false }]
    return seen({ fits: true, ...region().list() }, true)
  },
  /** The regions as they are kept, their labels packed. pose: from the scan's file to these triangles; edited: of a mesh that was, with where each triangle lies. */
  async kept({ pose, edited }) {
    return [{ ...region().kept(), corrected: region().corrected(pose), labels: await packed(region().label), ...(edited ? { middles: await packed(region().middles(pose)) } : {}) }]
  },
  places({ ids, most }) {
    return [region().places(ids, most)]
  },
  /** The engine's numbers of the scan's vertices there, points: where its vertices are read. */
  async vertices({ ids, points, most, flat }) {
    return [{ vertices: region().vertices(ids, await cloudOf(points), most, flat) }]
  },
  /** The vertex that carries a region past an edge of its patch (patchmaths.js vertexPast), a list of edges: { place, by, reach }. */
  async past({ edges, points }) {
    const all = await cloudOf(points)
    return [{ vertices: edges.map(({ place, by, reach }) => vertexPast(all, place, by, reach)) }]
  },
})
