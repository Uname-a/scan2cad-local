// SPDX-License-Identifier: AGPL-3.0-only
// The mesh on the cleanup's view drawn in levels while the view moves (GPU.md GP27), where the card is too slow to turn
// the whole of it: told by how long the pictures take, not by the card's name or the triangles' number, so a fast card
// draws the whole mesh always, as before, and holds nothing more. The levels (meshlevels.js) are made the first time
// the card falls behind. At rest the whole mesh is drawn, now and then only, so the page answers meanwhile. What is
// clicked, selected, measured and saved is the whole mesh, whatever is drawn. Plain WebGL 2, as the page's.

import * as THREE from 'three'
import { Pace, levelFor, partsSeen, runsOf } from './meshlevels.js'

/** The view is at rest this long (ms) after it last moved or was used. */
const REST = 250
/** Where nothing seems to have changed, the whole mesh at rest is drawn again no sooner than this (ms), and than so many times what it takes. */
const AGAIN = 250
const SHARE = 4
/** Fewer triangles than this are never drawn in levels. */
const FROM = 300_000

export class LevelDraw {
  #mesh
  #triangles
  #pace = new Pace()
  #levels = null
  #asked = false
  #stand = null
  #geometries = []
  #corner = new Map()
  #level = -1
  #seen
  #moved = 0
  #at = 0
  #drawn = null
  #rested = -Infinity
  #look = 0
  #dropped = false
  #view = new Float64Array(32)
  #key = ''
  #height = 0
  #whole
  #off = []

  /**
   * mesh: the THREE.Mesh in the scene; triangles: its MeshTriangles; el: the pane it is seen in. What is pressed, dragged
   * or turned there counts as the view being used, and so does what is set beside it (a slider, a choice): each changes
   * the picture. They are heard on their way in, as the line across the view keeps its own to itself.
   */
  constructor(mesh, triangles, el) {
    this.#mesh = mesh
    this.#triangles = triangles
    this.#whole = triangles.count
    const used = (e) => {
      if (e.type !== 'pointermove' || e.buttons) this.#moved = performance.now()
    }
    // The time out of sight is none that a picture took.
    const hidden = () => (this.#at = 0)
    const hear = (on, what, does) => {
      const how = { capture: true, passive: true }
      on.addEventListener(what, does, how)
      this.#off.push(() => on.removeEventListener(what, does, how))
    }
    for (const what of ['pointerdown', 'pointermove', 'wheel', 'keydown']) hear(el, what, used)
    for (const what of ['input', 'change', 'click']) hear(document, what, used)
    hear(document, 'visibilitychange', hidden)
  }

  /** What was drawn last, for the tests and the measurements: { level, triangles, most }. */
  get now() {
    return { level: this.#level, triangles: this.#drawn, most: this.#pace.most, levels: this.#levels?.levels.map((l) => l.index.length / 3) ?? null }
  }

  /**
   * Before each picture: the mesh made ready for it, whole or a level of it. false where the picture there is still
   * holds and none need be drawn. height: the view's, in the screen's own pixels; now: performance.now().
   */
  ready(camera, height, now) {
    const took = this.#at ? now - this.#at : 0
    this.#at = now
    if (!this.#mesh.visible || this.#whole < FROM) {
      this.#drawn = null
      return true
    }
    // How long the last picture took, by when this one is asked for.
    if (took && this.#drawn !== null && this.#pace.picture(took, this.#drawn) && !this.#asked) this.#make()
    if (!this.#levels || this.#pace.most >= this.#whole) return this.#showWhole()
    // Both as they will be drawn: the picture itself brings them up to date only as it is.
    camera.updateMatrixWorld()
    this.#mesh.updateWorldMatrix(true, false)
    // A canvas of another size is empty until drawn to.
    if (this.#turned(camera) || height !== this.#height) this.#moved = now
    this.#height = height
    if (now - this.#moved < REST) {
      this.#rested = -Infinity
      this.#showLevel(camera, height)
      return true
    }
    // What came by itself (a selection found, dots marked, the points coloured) is shown at once.
    const look = this.#looks()
    if (look === this.#look && now - this.#rested < Math.max(AGAIN, SHARE * this.#pace.takes(this.#whole))) {
      this.#drawn = null
      return false
    }
    this.#look = look
    this.#rested = now
    this.#showWhole()
    // Not to be judged by: the pictures after it are left out.
    this.#drawn = null
    return true
  }

  #make() {
    this.#asked = true
    this.#triangles
      .ask('levels')
      .then((got) => {
        if (!got || this.#dropped) return
        this.#levels = got
        this.#seen = new Uint8Array(got.boxes.length / 6)
        const whole = this.#mesh.geometry
        this.#geometries = got.levels.map(({ index }) => {
          const g = new THREE.BufferGeometry()
          // The whole mesh's own corners, colours and all, as they stand and as they change.
          g.attributes = whole.attributes
          g.boundingSphere = whole.boundingSphere
          g.setIndex(new THREE.BufferAttribute(index, 1))
          return g
        })
        this.#stand = new THREE.Mesh(this.#geometries[0], [this.#mesh.material])
        this.#stand.raycast = () => {}
        this.#stand.visible = false
        this.#mesh.add(this.#stand)
      })
      .catch((err) => console.warn(err.message))
  }

  /** Whether the view turned, moved or changed its size since the last picture. */
  #turned(camera) {
    const v = this.#view
    let same = true
    for (let i = 0; i < 16; i++) {
      if (v[i] !== camera.matrixWorldInverse.elements[i] || v[16 + i] !== camera.projectionMatrix.elements[i]) same = false
      v[i] = camera.matrixWorldInverse.elements[i]
      v[16 + i] = camera.projectionMatrix.elements[i]
    }
    return !same
  }

  /** A number that is another once what the scene shows changed: what is in it and where, its colours, the triangles lit. */
  #looks() {
    let h = this.#triangles.lit
    const and = (v) => (h = (Math.imul(h, 31) + v) | 0)
    const walk = (o) => {
      and(o.visible ? o.id : -o.id)
      if (!o.visible) return
      and(Math.round(1024 * (o.position.x + 3 * o.position.y + 9 * o.position.z)))
      if (o !== this.#stand && o.material?.id) and(o.material.id + o.material.version)
      const colour = o.geometry?.attributes?.color
      if (colour) and(colour.version)
      for (const c of o.children) walk(c)
    }
    let scene = this.#mesh
    while (scene.parent) scene = scene.parent
    // Its own stand is hidden and shown by what is drawn, not by what changed.
    const was = this.#stand.visible
    this.#stand.visible = false
    walk(scene)
    this.#stand.visible = was
    return h
  }

  #showWhole() {
    this.#mesh.layers.enable(0)
    if (this.#stand) this.#stand.visible = false
    this.#level = -1
    this.#drawn = this.#whole
    return true
  }

  #showLevel(camera, height) {
    const m = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, this.#mesh.matrixWorld)
    const eye = new THREE.Vector3().applyMatrix4(m.clone().invert())
    const frustum = new THREE.Frustum().setFromProjectionMatrix(m.clone().premultiply(camera.projectionMatrix))
    const { seen, near } = partsSeen(this.#levels.boxes, frustum.planes.map((p) => [p.normal.x, p.normal.y, p.normal.z, p.constant]), eye.toArray(), this.#seen)
    // One pixel's width, where the mesh comes nearest.
    const across = 2 / (camera.projectionMatrix.elements[5] * height)
    const pixel = across * (camera.isPerspectiveCamera ? Math.max(Math.min(near, 1e9), camera.near) : 1)
    this.#level = levelFor(this.#levels.levels, seen, { pixel, most: this.#pace.most, was: this.#level })
    const { runs, count } = runsOf(this.#levels.levels[this.#level], seen)
    const geometry = this.#geometries[this.#level]
    const key = `${this.#level} ${runs.join(' ')}`
    if (key !== this.#key) {
      geometry.clearGroups()
      for (const [first, many] of runs) geometry.addGroup(3 * first, 3 * many, 0)
      this.#key = key
    }
    this.#stand.geometry = geometry
    this.#stand.material[0] = this.#level ? this.#byCorner(this.#mesh.material) : this.#mesh.material
    this.#stand.visible = true
    this.#mesh.layers.disable(0)
    this.#drawn = count
  }

  /**
   * The material a level is drawn with: the mesh's own, but for a texture. A level's triangle has its corners from three
   * of the mesh's, each with a place of its own in the picture, and between those lies what belongs elsewhere: the
   * picture is read at each corner, and the colours blended between them.
   */
  #byCorner(material) {
    if (!material.map) return material
    let own = this.#corner.get(material)
    if (!own) {
      own = material.clone()
      own.onBeforeCompile = (sh, renderer) => {
        material.onBeforeCompile(sh, renderer)
        sh.uniforms.uAtCorner = { value: material.map }
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform sampler2D uAtCorner;\nvarying vec4 vAtCorner;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAtCorner = textureLod( uAtCorner, vMapUv, 0.0 );')
        // In three's own reading of the picture, or the one the material has in its place (the texture's brightness).
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec4 vAtCorner;')
          .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment)
          .replace('texture2D( map, vMapUv )', 'vAtCorner')
      }
      own.customProgramCacheKey = () => `${material.customProgramCacheKey()} by corner`
      this.#corner.set(material, own)
    }
    if (own.clippingPlanes !== material.clippingPlanes) {
      own.clippingPlanes = material.clippingPlanes
      own.needsUpdate = true
    }
    return own
  }

  drop() {
    this.#dropped = true
    for (const off of this.#off) off()
    this.#stand?.removeFromParent()
    this.#mesh.layers.enable(0)
    for (const g of this.#geometries) g.dispose()
    // Their picture is the mesh's own, let go with it.
    for (const m of this.#corner.values()) m.dispose()
    this.#corner.clear()
    this.#geometries = []
    this.#levels = null
    this.#stand = null
    this.#asked = true
  }
}
