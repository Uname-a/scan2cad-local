// SPDX-License-Identifier: AGPL-3.0-only
// The mesh on the cleanup's view, its triangles selected (STUDIO.md W11, W42): the page's side of meshwork.js,
// which reads the mesh and finds the triangles; the ray through the tree of them; and the selection as a colour on each
// triangle of the one mesh, a byte a triangle in a picture the mesh's own material looks its triangle up in.

import * as THREE from 'three'
import { firstMet } from './meshtree.js'

/** Triangles a row of the picture the selection is laid in: any card takes one this wide, and 16,384 rows of it. */
const ROW = 4096
/** The orange of the shapes drawn, away from the amber of what is made up. */
const ORANGE = new THREE.Color(0xff6a00)

/** A mesh in a worker of its own. load() first; drop() when another takes its place. */
export class MeshTriangles {
  #worker
  #waiting = new Map()
  #id = 0
  #tree = null
  #finding = false
  #next = null
  #picked = { value: null }
  #lit = { value: 0 }
  /** Another number each time other triangles are lit. */
  lit = 0
  count = 0
  positions = null

  /** worker: its address, where its steps are more than meshpick.worker.js has. */
  constructor(worker = new URL('./meshpick.worker.js', import.meta.url)) {
    this.#worker = new Worker(worker, { type: 'module' })
    this.#worker.onmessage = ({ data }) => {
      const w = this.#waiting.get(data.id)
      this.#waiting.delete(data.id)
      if (data.error === undefined) w?.resolve(data.answer)
      else w?.reject(new Error(data.error))
    }
    this.#worker.onerror = (e) => {
      for (const w of this.#waiting.values()) w.reject(new Error(e.message || 'The mesh’s worker stopped.'))
      this.#waiting.clear()
    }
  }

  #ask(what, args = {}) {
    return new Promise((resolve, reject) => {
      this.#waiting.set(++this.#id, { resolve, reject })
      this.#worker.postMessage({ id: this.#id, what, ...args })
    })
  }

  /** One of the worker's other steps, by its name. */
  ask(what, args) {
    return this.#ask(what, args)
  }

  /** The mesh read, as a geometry with its corners and (with madeUp) its colours; null where its file is not there. */
  async load({ stl, madeUp }) {
    const got = await this.#ask('load', { stl, madeUp })
    if (got.missing) return null
    this.count = got.count
    this.positions = got.positions
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(got.positions, 3))
    if (got.colours) geometry.setAttribute('color', new THREE.BufferAttribute(got.colours, 3, true))
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...got.sphere.centre), got.sphere.radius)
    // While it is being looked at: the tree for the ray, then what the first shape and the first Piece need.
    this.#ask('tree')
      .then((tree) => {
        this.#tree = tree
        return this.#ask('warm', { part: 'corners' })
      })
      .then(() => this.#ask('warm', { part: 'pieces' }))
      .catch((err) => console.warn(err.message))
    return geometry
  }

  drop() {
    this.#worker.terminate()
    // What was still asked of it is answered with nothing.
    for (const w of this.#waiting.values()) w.resolve(null)
    this.#waiting.clear()
    this.#picked.value?.dispose()
    this.#picked.value = null
    this.positions = null
  }

  /**
   * The triangles a selection takes, less what the plane hides (shown): { mask, count, size }. One is looked for at a
   * time: of those asked for meanwhile only the last is, and the others answer null.
   */
  select(sel, shown) {
    return new Promise((resolve, reject) => {
      this.#next?.resolve(null)
      this.#next = { sel, shown, resolve, reject }
      this.#find()
    })
  }

  async #find() {
    if (this.#finding || !this.#next) return
    const { sel, shown, resolve, reject } = this.#next
    this.#next = null
    this.#finding = true
    try {
      resolve(await this.#ask('select', { sel, shown, row: ROW }))
    } catch (err) {
      reject(err)
    }
    this.#finding = false
    this.#find()
  }

  /** The plane nearest the triangles last selected, or null (planefit.js). */
  async plane() {
    return (await this.#ask('plane'))?.plane ?? null
  }

  /** The first triangle a ray { from, dir } meets, both in the mesh's own axes: { triangle, distance, point }, or null; undefined while the tree is not made yet. */
  hit({ from, dir }, ok) {
    return this.#tree ? firstMet(this.#tree, this.positions, from, dir, ok) : undefined
  }

  /** The first place a ray meets the mesh where ok(point) says it counts, [x, y, z], or null. mesh: as it is in the scene. */
  met(ray, mesh, ok) {
    if (!this.#tree) return ray.intersectObject(mesh).find((h) => ok(h.point))?.point.toArray() ?? null
    const p = new THREE.Vector3()
    return firstMet(this.#tree, this.positions, ray.ray.origin.toArray(), ray.ray.direction.toArray(), (x, y, z) => ok(p.set(x, y, z)))?.point ?? null
  }

  /** The triangles of a mask (select's) lit; none of them with null. */
  light(mask) {
    this.lit++
    this.#lit.value = mask ? 1 : 0
    if (!mask) return
    let map = this.#picked.value
    if (!map) {
      map = this.#picked.value = new THREE.DataTexture(mask, ROW, mask.length / ROW, THREE.RedFormat, THREE.UnsignedByteType)
      map.unpackAlignment = 1
    }
    map.image.data = mask
    map.needsUpdate = true
  }

  /**
   * A material of the mesh made to show what is selected. Each triangle looks itself up by its corners' number: they lie
   * three a triangle. The orange is lit from itself in part, or a face turned from the light would show it dark brown.
   */
  shows(material) {
    const before = material.onBeforeCompile
    const key = material.customProgramCacheKey()
    material.onBeforeCompile = (sh, renderer) => {
      before.call(material, sh, renderer)
      Object.assign(sh.uniforms, { uPicked: this.#picked, uLit: this.#lit, uOrange: { value: ORANGE } })
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uPicked;\nuniform float uLit;\nvarying float vLit;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vLit = 0.0;
  if ( uLit > 0.5 ) {
    int triangle = gl_VertexID / 3;
    vLit = step( 0.001, texelFetch( uPicked, ivec2( triangle % ${ROW}, triangle / ${ROW} ), 0 ).r );
  }`,
        )
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uOrange;\nvarying float vLit;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix( diffuseColor.rgb, uOrange, vLit );')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += 0.45 * vLit * uOrange;')
    }
    material.customProgramCacheKey = () => `${key} lit`
    return material
  }
}
