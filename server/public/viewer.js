// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The results page's 3D view: the model (the exported STL) as a solid you can
// turn round, with the scan's points over it — so whether the whole part was
// modelled, not one side of it, is plain from every side.

import * as THREE from 'three'
import { OrbitControls } from './vendor/three/OrbitControls.js'
import { STLLoader } from './vendor/three/STLLoader.js'

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

export function createViewer(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  el.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100000)
  camera.up.set(0, 0, 1) // Banana Scan's Z is up
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  scene.add(sun)
  const group = new THREE.Group()
  scene.add(group)
  let model = null
  let points = null
  let shown = null
  let frame = 0

  const draw = () => {
    sun.position.copy(camera.position)
    renderer.render(scene, camera)
  }
  const loop = () => {
    frame = requestAnimationFrame(loop)
    if (controls.update()) draw()
  }
  controls.addEventListener('change', draw)
  const resize = () => {
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    draw()
  }
  new ResizeObserver(resize).observe(el)
  loop()

  function fit() {
    const box = new THREE.Box3().setFromObject(group)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const centre = box.getCenter(new THREE.Vector3())
    const r = size.length() / 2
    const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05
    // From front, right and above, as Banana Scan's iso view.
    const dir = new THREE.Vector3(1, -1.4, 0.9).normalize()
    camera.position.copy(centre).addScaledVector(dir, dist)
    camera.near = dist / 100
    camera.far = dist * 100
    camera.updateProjectionMatrix()
    controls.target.copy(centre)
    controls.update()
    draw()
  }

  function clear() {
    for (const o of [model, points]) {
      if (!o) continue
      group.remove(o)
      o.geometry.dispose()
      o.material.dispose()
    }
    model = null
    points = null
  }

  return {
    fit,
    /** Show a job's model and scan; does nothing when that job's files are already shown. */
    async show(jobId, stlName, stamp) {
      const key = `${jobId}/${stlName}/${stamp}`
      if (shown === key) return
      shown = key
      clear()
      const [stl, pts] = await Promise.all([
        fetch(`/api/jobs/${jobId}/out/${encodeURIComponent(stlName)}`).then((r) => (r.ok ? r.arrayBuffer() : null)),
        fetch(`/api/jobs/${jobId}/scan-points`).then((r) => (r.ok ? r.arrayBuffer() : null)),
      ])
      if (shown !== key) return // another job was picked meanwhile
      if (stl) {
        const geometry = new STLLoader().parse(stl)
        geometry.computeVertexNormals()
        model = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: css('--accent', '#1f6feb'), metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide }))
        group.add(model)
      }
      if (pts) {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3))
        points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: css('--scan', '#d4a017'), size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }))
        group.add(points)
      }
      this.setVisible(this.visible ?? { model: true, scan: true })
      fit()
      return { model: Boolean(model), scan: Boolean(points) }
    },
    setVisible(v) {
      this.visible = v
      if (model) model.visible = v.model
      if (points) points.visible = v.scan
      draw()
    },
    dispose() {
      cancelAnimationFrame(frame)
      clear()
      renderer.dispose()
    },
  }
}
