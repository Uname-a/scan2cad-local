// SPDX-License-Identifier: AGPL-3.0-only
// A window drawn over Studio's view (PARITY.md X40): which faces, edges and
// elements lie in it. Drawn to the right it takes what lies in it whole, to the
// left what it touches too, as CAD does; of the part only what is seen from
// here. What is seen is read off a picture of the part with each face in a
// colour that is its number, made once a window.

import * as THREE from 'three'
import { clipped, holds } from './windowmaths.js'

/** Round an edge its own faces are looked for so near, px: its line lies between them. */
const BESIDE = 3
/** Places looked at along a stretch of an edge for whether it is seen, at most so far apart, px. */
const APART = 12

/** of(): what the scene has now: { mesh (the part's faces drawn), of (each drawn triangle's face), read, clip (the cutaway's planes), camera, width, height }. */
export function createWindowPick(renderer) {
  const scene = new THREE.Scene()
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    clipping: true,
    vertexShader: 'attribute vec3 number;\nvarying vec3 vNumber;\n#include <clipping_planes_pars_vertex>\nvoid main() {\n  #include <begin_vertex>\n  #include <project_vertex>\n  #include <clipping_planes_vertex>\n  vNumber = number;\n}',
    fragmentShader: 'varying vec3 vNumber;\n#include <clipping_planes_pars_fragment>\nvoid main() {\n  #include <clipping_planes_fragment>\n  gl_FragColor = vec4( vNumber, 1.0 );\n}',
  })
  /** Which face is seen at each place of the view: at(x, y) → its number, or -1. */
  function seen({ mesh, read, clip, camera, width, height }) {
    const g = mesh.geometry
    if (!g.getAttribute('number')) {
      const of = new Uint8Array(read.positions.length)
      read.faces.forEach((f, i) => {
        const n = i + 1
        for (let k = 3 * f.tris[0]; k < 3 * (f.tris[0] + f.tris[1]); k++) of.set([n & 255, (n >> 8) & 255, n >> 16], 3 * read.indices[k])
      })
      g.setAttribute('number', new THREE.BufferAttribute(of, 3, true))
    }
    const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: true })
    const own = new THREE.Mesh(g, material)
    material.clippingPlanes = clip
    scene.add(own)
    const back = renderer.getClearColor(new THREE.Color())
    const alpha = renderer.getClearAlpha()
    renderer.setRenderTarget(target)
    renderer.setClearColor(0, 0)
    renderer.clear()
    renderer.render(scene, camera)
    const px = new Uint8Array(4 * width * height)
    renderer.readRenderTargetPixels(target, 0, 0, width, height, px)
    renderer.setRenderTarget(null)
    renderer.setClearColor(back, alpha)
    scene.remove(own)
    target.dispose()
    return (x, y) => {
      const [i, j] = [Math.floor(x), height - 1 - Math.floor(y)]
      if (i < 0 || j < 0 || i >= width || j >= height) return -1
      const o = 4 * (width * j + i)
      return px[o] + 256 * px[o + 1] + 65536 * px[o + 2] - 1
    }
  }

  const v = new THREE.Vector3()
  /** Places of the part's on the view, px; null behind the eye. */
  const onto = ({ camera, width, height }) => (P, i) => {
    v.set(P[i], P[i + 1], P[i + 2]).project(camera)
    return v.z > 1 ? null : [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height]
  }

  return {
    /** The faces in the window w, by their numbers. */
    faces(w, now) {
      const { read, of } = now
      const at = seen(now)
      const on = onto(now)
      const got = new Set()
      for (let y = Math.max(0, Math.floor(w.y0)); y <= Math.min(now.height - 1, w.y1); y++) for (let x = Math.max(0, Math.floor(w.x0)); x <= Math.min(now.width - 1, w.x1); x++) got.add(at(x, y))
      got.delete(-1)
      const drawn = new Set(of)
      return [...got].filter((i) => {
        if (!drawn.has(i)) return false
        if (w.touch) return true
        const [from, n] = read.faces[i].tris
        for (let k = 3 * from; k < 3 * (from + n); k++) {
          const p = on(read.positions, 3 * read.indices[k])
          if (!p || !holds(w, p)) return false
        }
        return true
      })
    },
    /** The edges ({ faces, ends }) in the window, of a list of them. */
    edges(w, now, list) {
      const at = seen(now)
      const on = onto(now)
      const beside = ([x, y], faces) => {
        for (let dy = -BESIDE; dy <= BESIDE; dy++) for (let dx = -BESIDE; dx <= BESIDE; dx++) if (faces.includes(at(x + dx, y + dy))) return true
        return false
      }
      return list.filter(({ faces, ends }) => {
        let shown = false
        for (let i = 0; i < ends.length; i += 6) {
          const [a, b] = [on(ends, i), on(ends, i + 3)]
          const part = a && b && clipped(w, a, b)
          if (!w.touch && (!part || part[0] > 0 || part[1] < 1)) return false
          if (!part || shown) continue
          const n = Math.max(1, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) * (part[1] - part[0])) / APART))
          for (let k = 0; k <= n && !shown; k++) {
            const s = part[0] + ((part[1] - part[0]) * k) / n
            shown = beside([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], faces)
          }
          if (shown && w.touch) return true
        }
        return shown
      })
    },
    /** The drawn things (groups of lines and shapes) in the window, seen through the part as they are. */
    things(w, now, list) {
      return list.filter((o) => {
        let [any, all] = [false, true]
        o.updateWorldMatrix(true, true)
        o.traverse((x) => {
          const P = x.geometry?.getAttribute('position')
          if (!P || (any && !all)) return
          for (let i = 0; i < P.count; i++) {
            v.fromBufferAttribute(P, i).applyMatrix4(x.matrixWorld)
            v.project(now.camera)
            if (v.z <= 1 && holds(w, [((v.x + 1) / 2) * now.width, ((1 - v.y) / 2) * now.height])) any = true
            else all = false
          }
        })
        return w.touch ? any : any && all
      })
    },
    dispose: () => material.dispose(),
  }
}
