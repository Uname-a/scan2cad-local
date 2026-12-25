// SPDX-License-Identifier: AGPL-3.0-only
// Studio's scene as each view has it (PARITY.md X41): objects in looks of their
// own, and a second view beside the first. The stage (shell-stage.js) keeps its
// own part, scan, elements and sketches, which every pick goes by and which are
// the chosen view's; what a view wants drawn otherwise stands in for them here,
// for the moment of its drawing. The second view is the same scene drawn by the
// same card, and copied beside the first.

import * as THREE from 'three'
import { colourOf, readingGrid } from '../deviation.js'
import { outline } from '../facemesh.js'

/** The scan's triangles where no colour was chosen: a light clay, on which shading reads. */
const CLAY = '#c8bda6'
/** The edges on a shaded body, as the stage draws them. */
const EDGE = '#1b1f24'

/** Some faces of the part as one piece: { index, of: each triangle's face, ends: their rims, six numbers a segment }. */
export function facePiece(read, list) {
  const index = []
  const of = []
  for (const i of list) {
    const [from, n] = read.faces[i].tris
    for (let k = 3 * from; k < 3 * (from + n); k++) index.push(read.indices[k])
    for (let k = 0; k < n; k++) of.push(i)
  }
  // The file's edges are not said face by face: drawn from the faces' own rims.
  const rims = list.map((i) => outline(read, [i]))
  const ends = new Float32Array(rims.reduce((n, l) => n + l.length, 0))
  let at = 0
  for (const l of rims) {
    ends.set(l, at)
    at += l.length
  }
  return { index: Uint32Array.from(index), of, ends }
}

/**
 * css: a colour of the theme by its name; nearer: a material a hair nearer the eye; own(): the stage's { part, scan, dev, surface, native: { part, scan,
 * elements, sketches }, each a list of what stands in the scene, open(view's or null): its open surfaces as a view has them, or as the chosen one }; coloured(): the part in its deviation's colours made, where it is not;
 * draws: { elements(group, list), sketches(group, list) }.
 */
export function createWear({ scene, css, nearer, own, coloured, draws }) {
  /** [{ view: described (wearing.js), group, key }] and which is chosen. */
  let views = []
  let chosen = 0
  /** The scan's triangles: { geometry, columns: where they lie, or null, look: { normals, colours } (meshlook.js) or null, regions: the regions' material }. */
  let soup = null
  let soupNo = 0

  /** What shares its places with the stage's own is let go without them: theirs stay on the card. */
  function drop(o) {
    o.removeFromParent()
    o.traverse((x) => {
      if (!x.geometry) return
      for (const name of x.userData.shares ?? []) x.geometry.deleteAttribute(name)
      if (!x.userData.whole) x.geometry.dispose()
      if (!x.userData.whole && !x.userData.keeps) x.material?.dispose()
    })
  }
  const empty = (g) => [...g.children].forEach(drop)
  const seenThrough = (see) => (see < 1 ? { transparent: true, opacity: see, depthWrite: false } : {})

  function partInto(g, view) {
    const { part } = own()
    if (!part || !view.part) return
    if (view.look === 'deviation' || !part.read) {
      const o = new THREE.Mesh(coloured().geometry, coloured().material)
      o.userData.whole = true
      g.add(o)
      return
    }
    const all = part.mesh.geometry
    for (const { faces, as, colour, see } of view.part) {
      const piece = faces ? facePiece(part.read, faces) : { index: part.read.indices, ends: part.read.edges }
      const tint = colour ?? null
      if (as !== 'lines') {
        const shape = new THREE.BufferGeometry()
        for (const k of ['position', 'normal', 'color']) shape.setAttribute(k, all.getAttribute(k))
        shape.setIndex(new THREE.BufferAttribute(piece.index, 1))
        const o = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ vertexColors: !tint, ...(tint ? { color: tint } : {}), metalness: 0.05, roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...seenThrough(see) }))
        o.userData.shares = ['position', 'normal', 'color']
        o.renderOrder = see < 1 ? 1 : 0
        g.add(o)
      }
      if (as !== 'shaded') {
        const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(piece.ends, 3)), new THREE.LineBasicMaterial({ color: as !== 'lines' ? EDGE : (tint ?? css('--ink')), ...(see < 1 ? { transparent: true, opacity: as === 'lines' ? see : Math.max(see, 0.35) } : {}) }))
        l.renderOrder = see < 1 ? 1 : 0
        g.add(l)
      }
    }
  }

  function pointsInto(g, { colour, see, whole }, byDeviation) {
    const { scan, dev } = own()
    if (!scan) return
    const shape = new THREE.BufferGeometry().setAttribute('position', scan.points.geometry.getAttribute('position'))
    const coloured = byDeviation && scan.d && dev
    if (coloured) {
      const col = new Float32Array(3 * scan.d.length)
      scan.d.forEach((d, i) => col.set(colourOf(d, dev.T, dev.R), 3 * i))
      shape.setAttribute('color', new THREE.BufferAttribute(col, 3))
    }
    const full = whole || coloured
    const opacity = (full ? 1 : 0.35) * see
    const o = new THREE.Points(shape, nearer(new THREE.PointsMaterial({ size: full ? 2 : 1.5, sizeAttenuation: false, vertexColors: Boolean(coloured), color: coloured ? '#ffffff' : (colour ?? css('--scan')), transparent: opacity < 1, opacity, depthWrite: opacity === 1 })))
    o.userData.shares = ['position']
    g.add(o)
  }
  /** The deviation read off the scan's points at each corner of its triangles. */
  function offsAt(P) {
    const { scan, dev } = own()
    if (!scan?.d || !dev) return null
    const xyz = scan.points.geometry.getAttribute('position').array
    const packed = new Float32Array(4 * scan.d.length)
    for (let i = 0; i < scan.d.length; i++) packed.set([xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2], scan.d[i]], 4 * i)
    const box = scan.box.getSize(new THREE.Vector3())
    // As far as the points lie apart, on a surface about as large as its box's.
    const reach = 3 * Math.sqrt((2 * (box.x * box.y + box.y * box.z + box.x * box.z)) / scan.d.length)
    const grid = readingGrid(packed, reach)
    const col = new Uint8Array(P.length)
    const m = soup.columns ? new THREE.Matrix4().fromArray(soup.columns) : null
    const v = new THREE.Vector3()
    const known = new Map()
    for (let c = 0; c < P.length; c += 3) {
      // Each place once: a corner is six triangles' or so.
      const key = `${P[c]} ${P[c + 1]} ${P[c + 2]}`
      let rgb = known.get(key)
      if (!rgb) {
        v.set(P[c], P[c + 1], P[c + 2])
        if (m) v.applyMatrix4(m)
        rgb = colourOf(grid.at(v.x, v.y, v.z, reach), dev.T, dev.R).map((x) => Math.round(255 * x))
        known.set(key, rgb)
      }
      col.set(rgb, c)
    }
    return col
  }
  function scanInto(g, view) {
    const s = view.scan
    if (!s) return
    const { as, colour, see } = s
    // Until its triangles are there, its points.
    const waits = !soup || (['smooth', 'curvature'].includes(as) && !soup.look) || (as === 'regions' && !soup.regions)
    if (as === 'points' || waits || (as === 'deviation' && soup.many)) return pointsInto(g, s, as === 'deviation' || view.look === 'deviation')
    const offs = as === 'deviation' ? offsAt(soup.geometry.getAttribute('position').array) : null
    if (as === 'deviation' && !offs) return pointsInto(g, s, false)
    const shape = new THREE.BufferGeometry().setAttribute('position', soup.geometry.getAttribute('position'))
    const colours = as === 'curvature' ? soup.look.colours : offs
    if (soup.look && as !== 'flat') shape.setAttribute('normal', new THREE.BufferAttribute(soup.look.normals, 3, true))
    if (colours) shape.setAttribute('color', new THREE.BufferAttribute(colours, 3, true))
    const byRegion = as === 'regions'
    const material = byRegion
      ? soup.regions
      : as === 'wire'
        ? new THREE.MeshBasicMaterial({ wireframe: true, color: colour ?? css('--scan'), ...seenThrough(see) })
        : new THREE.MeshStandardMaterial({ flatShading: as === 'flat' || !soup.look, vertexColors: Boolean(colours), ...(colours ? {} : { color: colour ?? CLAY }), metalness: 0, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, ...seenThrough(see) })
    const o = new THREE.Mesh(shape, material)
    o.userData = { shares: ['position'], keeps: byRegion }
    o.frustumCulled = false
    o.renderOrder = see < 1 ? 2 : 0
    o.matrixAutoUpdate = false
    if (soup.columns) o.matrix.fromArray(soup.columns)
    g.add(o)
  }

  /** What stands in for the stage's own in a view: of the chosen one only what it wants otherwise. */
  function build(i) {
    const { view, group } = views[i]
    empty(group)
    const mine = i === chosen
    const { part, scan, analysed } = own()
    const has = { part: false, scan: false }
    const put = (what, into) => {
      const n = group.children.length
      into(group, view)
      for (const o of group.children.slice(n)) o.userData.of = what
      has[what] = true
    }
    // The Shape panel's colours lie on the stage's own faces: while they do, those are what is seen.
    if (part && (!mine || (view.styled.part && view.look !== 'deviation' && part.read && !analysed))) put('part', partInto)
    if (scan && (!mine || view.styled.scan)) put('scan', scanInto)
    if (!mine) {
      const [e, k] = [new THREE.Group(), new THREE.Group()]
      draws.elements(e, view.elements)
      draws.sketches(k, view.sketches)
      group.add(e, k)
    }
    views[i].has = has
  }
  const keyOf = (i) => {
    const { part, scan, dev, analysed } = own()
    const { view } = views[i]
    const { elements, sketches, ...rest } = view
    return JSON.stringify([i === chosen, analysed, css('--scan'), css('--ink'), rest, part?.no, part?.coloured?.id, scan?.no, soupNo, view.look === 'deviation' || view.scan?.as === 'deviation' ? dev : null, i === chosen ? null : [elements, sketches.map((f) => [f.id, f.style, f.sketch?.entities?.length])]])
  }
  let stale = true
  function fresh() {
    if (!stale) return
    stale = false
    views.forEach((v, i) => {
      const key = keyOf(i)
      if (v.key === key) return
      build(i)
      // Making the part's colours changes what the key is of.
      v.key = keyOf(i)
    })
  }

  let was = null
  /** Whether the open surfaces are as the other view has them. */
  let opened = false
  const hide = (o) => {
    if (!o) return
    was.push([o, o.visible])
    o.visible = false
  }
  return {
    /** The views' descriptions (wearing.js described), one or two, and the chosen one's number. */
    set(list, which) {
      while (views.length > list.length) drop(views.pop().group)
      list.forEach((view, i) => {
        if (views[i]) views[i].view = view
        else {
          const group = new THREE.Group()
          group.visible = false
          scene.add(group)
          views.push({ view, group, key: null, has: {} })
        }
      })
      chosen = which
      stale = true
    },
    /** The stage's own was changed: what stands in for it is looked at again. */
    stale: () => (stale = true),
    soup(next) {
      soup = next
      soupNo++
      stale = true
    },
    count: () => views.length,
    /** What stands in the scene as the view has it, until undress(). */
    dress(i) {
      fresh()
      const v = views[i]
      if (!v) return
      const { native, shows, look, surface, open } = own()
      was = [[v.group, v.group.visible]]
      const mine = i === chosen
      v.group.visible = true
      if (!mine || v.has.part) native.part.forEach(hide)
      if (!mine || v.has.scan) native.scan.forEach(hide)
      if (!mine) for (const g of [...native.elements, ...native.sketches, surface]) hide(g)
      if (!mine) (open?.(v.view.open), (opened = true))
      // The scan's triangles stand there in place of all (the Regions tab), or it is hidden for the moment.
      if (mine && v.has.scan && !(shows.scan || look === 'scan')) for (const o of v.group.children) if (o.userData.of === 'scan') hide(o)
      if (mine && v.has.part && !shows.part) for (const o of v.group.children) if (o.userData.of === 'part') hide(o)
    },
    undress() {
      for (const [o, seen] of was ?? []) o.visible = seen
      was = null
      if (opened) own().open?.(null)
      opened = false
    },
    /** Everything drawn here that a cutaway cuts. */
    cut: () => views.flatMap((v) => v.group.children.filter((o) => o.material)),
    dots: () => views.flatMap((v) => v.group.children.filter((o) => o.isGroup).flatMap((g) => g.children)),
  }
}
