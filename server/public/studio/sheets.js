// SPDX-License-Identifier: AGPL-3.0-only
// The part's open surfaces in Studio's view (PARITY.md X24): a surface is in
// no STEP and no STL of the part, so each is asked of the engine by itself,
// drawn as the smooth sheet it is, hidden and dressed as a body, cut by the
// cutaway, coloured by how far the scan lies off it, and picked by a click.
// view.js says which are shown and what is lit; its rim is rims.js.

import * as THREE from 'three'
import { colourOf } from '../deviation.js'
import { PALETTE } from '../facemesh.js'
import { pickMesh } from '../mesh/meshpick.js'
import { buildTree, firstMet } from '../mesh/meshtree.js'
import { STLLoader } from '../vendor/three/STLLoader.js'
import { takesSoup } from './windowmaths.js'

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

let worker = null
const waiting = new Map()
let count = 0
function ask(what, args) {
  if (!worker) {
    worker = new Worker(new URL('./sheet.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, got, error } }) => {
      const w = waiting.get(id)
      waiting.delete(id)
      if (error) w?.no(new Error(error))
      else w?.yes(got)
    }
  }
  return new Promise((yes, no) => {
    waiting.set(++count, { yes, no })
    worker.postMessage({ id: count, what, args })
  })
}

const sameBytes = (a, b) => a?.length === b.length && a.every((v, i) => v === b[i])
const shapeOf = ({ positions, normals }) => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)).setAttribute('normal', new THREE.BufferAttribute(normals, 3))

/** stage: the scene (shell-stage.js); load(id): a surface's STL, or null; changed(): what is drawn is another. */
export function createSheets(stage, { load, changed }) {
  const group = new THREE.Group()
  stage.scene.add(group)
  /** By the body's id: { soup, mesh, plain, coloured: its geometries, d, of: which readings its colours are of, tree }. */
  const own = new Map()
  let look = { ids: new Set(), look: 'faces', style: {} }
  let lit = { on: new Set(), hot: null }
  let held = false
  let turn = 0

  function drop(id) {
    const x = own.get(id)
    if (!x) return
    own.delete(id)
    stage.clipped.delete(x.mesh)
    x.mesh.removeFromParent()
    for (const g of [x.plain, x.coloured]) g?.dispose()
    x.mesh.material.dispose()
  }
  const seen = (id, as = look) => !held && as.look !== 'scan' && as.ids.has(id)

  /** Each as a view has it: { ids, look, style }. */
  function wearAs(as) {
    for (const [id, x] of own) {
      const style = as.style[id] ?? {}
      const by = as.look === 'deviation' && x.coloured
      const see = by ? 1 : (style.see ?? 1)
      x.mesh.visible = seen(id, as) && (by || style.as !== 'lines')
      x.mesh.geometry = by ? x.coloured : x.plain
      const m = x.mesh.material
      if (m.vertexColors !== Boolean(by) || m.transparent !== see < 1) m.needsUpdate = true
      Object.assign(m, { vertexColors: Boolean(by), transparent: see < 1, opacity: see, depthWrite: see === 1 })
      m.color.set(by ? '#ffffff' : (style.colour ?? PALETTE[1 + (id % (PALETTE.length - 1))]))
      const on = lit.on.has(id)
      m.emissive.set(on || lit.hot === id ? css('--accent') : '#000000')
      m.emissiveIntensity = on ? 0.55 : 0.2
    }
  }
  function dress() {
    wearAs(look)
    stage.draw()
  }
  // Two views side by side: the other's own, for the moment it is drawn (wear.js).
  stage.setOpenAs((other) => own.size && wearAs(other ? { ...other, ids: new Set(other.ids) } : look))
  function paint() {
    const dev = stage.deviation()
    if (!dev) return
    for (const x of own.values()) {
      if (!x.coloured) continue
      const col = new Float32Array(3 * x.d.length)
      x.d.forEach((d, i) => col.set(colourOf(d, dev.T, dev.R), 3 * i))
      x.coloured.setAttribute('color', new THREE.BufferAttribute(col, 3))
    }
    stage.draw()
  }
  /** Those shown read against the scan where its colours are looked at, and the scan or they are others since. */
  async function colour() {
    const scan = look.look === 'deviation' && !held ? stage.readings() : null
    if (!scan) return
    for (const [id, x] of [...own]) {
      if (!seen(id) || x.of === scan.no) continue
      x.of = scan.no
      const got = await ask('coloured', { soup: x.soup, P: scan.P }).catch(() => null)
      if (own.get(id) !== x || x.of !== scan.no || !got) continue
      x.coloured?.dispose()
      x.coloured = shapeOf(got)
      x.d = got.d
      paint()
      dress()
      changed()
    }
  }

  return {
    /** The surfaces there are now, by their bodies' ids: those that changed asked for again. */
    async read(ids) {
      const mine = ++turn
      for (const id of own.keys()) if (!ids.includes(id)) drop(id)
      for (const id of ids) {
        const stl = await load(id).catch(() => null)
        if (mine !== turn) return
        if (!stl) {
          drop(id)
          continue
        }
        const soup = new STLLoader().parse(stl).getAttribute('position').array
        if (sameBytes(own.get(id)?.soup, soup)) continue
        const got = await ask('smooth', { soup }).catch(() => null)
        if (mine !== turn) return
        drop(id)
        if (!got) continue
        const plain = shapeOf(got)
        // Pushed a hair back, as the part's faces are, so its rim is drawn whole.
        const mesh = new THREE.Mesh(plain, new THREE.MeshStandardMaterial({ metalness: 0.05, roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
        own.set(id, { soup, mesh, plain, coloured: null, d: null, of: null, tree: null })
        stage.clipped.add(mesh)
        group.add(mesh)
        dress()
      }
      dress()
      changed()
      await colour()
    },
    /** Which are shown, in what look of the view and what styles of their own (wearing.js). */
    show(next) {
      look = next
      dress()
      colour()
    },
    /** on: the ids of those picked, hot: the one under the pointer. */
    light(on, hot) {
      if (hot === lit.hot && on.size === lit.on.size && [...on].every((id) => lit.on.has(id))) return
      lit = { on, hot }
      dress()
    },
    /** Away while something else is drawn in their place (pieces.js), and back. */
    hold(yes) {
      held = yes
      dress()
      colour()
    },
    paint,
    /** Whether the colours of any are known. */
    measured: () => [...own].some(([id, x]) => seen(id) && x.coloured),
    /** The triangles of those shown. */
    soups: () => [...own].filter(([id]) => seen(id)).map(([, x]) => x.soup),
    /** The ids of those a window takes (windowmaths.js windowOf). */
    within: (w) => [...own].filter(([, x]) => x.mesh.visible && takesSoup(w, x.soup, stage.onCanvas())).map(([id]) => id),
    /** The one under the pointer: { id, at, normal, far }, or null. */
    at(e) {
      if (![...own.keys()].some((id) => seen(id))) return null
      const { from, dir } = stage.rayAt(e)
      let best = null
      for (const [id, x] of own) {
        if (!x.mesh.visible) continue
        x.tree ??= buildTree(pickMesh(x.soup))
        const hit = firstMet(x.tree, x.soup, from, dir, (...p) => stage.uncut(p))
        if (!hit) continue
        const far = Math.hypot(...hit.point.map((v, k) => v - from[k]))
        if (!best || far < best.far) best = { id, at: [...hit.point], far, triangle: hit.triangle, soup: x.soup }
      }
      if (!best) return null
      const [a, b, c] = [0, 3, 6].map((k) => new THREE.Vector3().fromArray(best.soup, 9 * best.triangle + k))
      return { id: best.id, at: best.at, far: best.far, normal: b.sub(a).cross(c.sub(a)).normalize().toArray() }
    },
  }
}
