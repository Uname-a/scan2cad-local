// SPDX-License-Identifier: AGPL-3.0-only
// The flat view's camera (public/flatview.js, STUDIO.md W51), on the page's own three.js: no drawing, only the numbers.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../public/vendor/three/three.module.min.js'
import { canBeFlat, movedBy, sizeLabels } from '../public/flatview.js'
import { project, seenPoints } from '../public/marks.js'

const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`)
const H = 600

/** A camera 200 mm before the origin (seen from −Y), as the viewer fits one. */
function camera() {
  const c = new THREE.PerspectiveCamera(35, 1.5, 0.1, 100000)
  const target = new THREE.Vector3()
  canBeFlat(c)
  c.lookAbout = target
  c.up.set(0, 0, 1)
  c.position.set(0, -200, 0)
  c.near = 2
  c.far = 20000
  c.lookAt(target)
  c.updateProjectionMatrix()
  c.updateMatrixWorld()
  return c
}
const onScreen = (c, x, y, z) => {
  const q = new THREE.Vector3(x, y, z).project(c)
  return [q.x, q.y]
}

test('flat: what the view turns about keeps its size, and depth changes nothing', () => {
  const c = camera()
  const before = onScreen(c, 20, 0, 10)
  assert.ok(onScreen(c, 20, -50, 10)[0] > before[0] * 1.2, 'nearer is larger in perspective')
  c.setFlat(true)
  for (const y of [0, -50, 80]) {
    const p = onScreen(c, 20, y, 10)
    near(p[0], before[0])
    near(p[1], before[1])
  }
  c.setFlat(false)
  near(onScreen(c, 20, 0, 10)[0], before[0], 1e-9)
})

test('flat: the camera moved nearer shows more closely, asked for or drawn', () => {
  const c = camera()
  c.setFlat(true)
  const was = onScreen(c, 20, 0, 0)[0]
  c.position.set(0, -100, 0)
  c.updateMatrixWorld()
  near(onScreen(c, 20, 0, 0)[0], 2 * was)
  near(c.mmPerPixel(null, H), (2 * 100 * Math.tan((35 * Math.PI) / 360)) / H, 1e-9)
})

test('mm a pixel: by the depth in perspective, the same everywhere when flat', () => {
  const c = camera()
  const close = new THREE.Vector3(0, -100, 0)
  near(c.mmPerPixel(close, H) * 2, c.mmPerPixel(null, H), 1e-9)
  c.setFlat(true)
  near(c.mmPerPixel(close, H), c.mmPerPixel(null, H), 1e-9)
  // A length that many pixels long covers that many on the screen.
  const px = (onScreen(c, 10, 0, 0)[0] / 2) * H * c.aspect
  near(10 / px, c.mmPerPixel(null, H))
})

test('flat: a ray goes straight in, and meets the near side however close the view is', () => {
  const c = camera()
  c.setFlat(true)
  // 5 mm from what it turns about: the camera stands inside a part 60 mm deep.
  c.position.set(0, -5, 0)
  c.updateMatrixWorld()
  const ray = new THREE.Raycaster()
  const at = new THREE.Vector2(0.5, -0.5)
  ray.setFromCamera(at, c)
  near(ray.ray.direction.y, 1, 1e-6)
  const box = new THREE.Mesh(new THREE.BoxGeometry(60, 60, 60))
  const [hit] = ray.intersectObject(box)
  near(hit.point.y, -30)
  const back = hit.point.clone().project(c)
  near(back.x, 0.5)
  near(back.y, -0.5)
  assert.ok(Math.abs(back.z) < 1, 'and it is drawn')
  near(c.before(new THREE.Vector3(3, 20, 4)), 25, 1e-6)
})

test('OrbitControls sees one camera with perspective, whichever is shown', () => {
  const c = camera()
  const given = c.forControls
  const way = () => new THREE.Vector3(0.5, 0.5, 1).unproject(given).sub(c.position).normalize()
  const before = way()
  // As OrbitControls aims a zoom at the pointer, three.js's own lines.
  const controls = { target: c.lookAbout, zoomToCursor: true, _dollyDirection: new THREE.Vector3(), _updateZoomParameters: () => controls._dollyDirection.copy(way()) }
  movedBy(c, controls)
  c.setFlat(true)
  assert.equal(given.isPerspectiveCamera, true)
  assert.equal(given.isOrthographicCamera, false)
  assert.equal(c.isOrthographicCamera, true)
  assert.equal(given.position, c.position)
  assert.equal(given.fov, 35)
  // Zooming at the pointer moves along this: the place under the pointer stays there in the flat view too.
  near(before.distanceTo(way()), 0, 1e-6)
  controls._updateZoomParameters(0, 0)
  const after = controls._dollyDirection
  const [x, z] = [0.5 * 200 * c.aspect * Math.tan((35 * Math.PI) / 360), 0.5 * 200 * Math.tan((35 * Math.PI) / 360)]
  near(onScreen(c, x, 0, z)[0], 0.5)
  c.position.addScaledVector(after, 40)
  c.lookAbout.copy(c.position).add(new THREE.Vector3(0, 200 - 40, 0))
  c.updateMatrixWorld()
  near(onScreen(c, x, 0, z)[0], 0.5)
  near(onScreen(c, x, 0, z)[1], 0.5)
})

test('labels keep their size on the screen', () => {
  const c = camera()
  const g = new THREE.Group()
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ sizeAttenuation: false }))
  s.scale.set(0.09, 0.045, 1)
  g.add(s)
  sizeLabels(c, [g])
  near(s.scale.y, 0.045, 1e-9)
  c.setFlat(true)
  sizeLabels(c, [g])
  sizeLabels(c, [g])
  near(s.scale.y, 9, 1e-9)
  c.setFlat(false)
  sizeLabels(c, [g])
  near(s.scale.x, 0.09, 1e-9)
})

test('the brush: in the flat view points are placed, and the ones behind hidden, as in perspective', () => {
  const c = camera()
  // Two sheets of points, 30 mm one behind the other.
  const positions = []
  for (const y of [-15, 15]) for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) positions.push(x, y, z)
  const n = positions.length / 6
  for (const flat of [false, true]) {
    c.setFlat(flat)
    const m = new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements
    const projected = project(positions, m, 900, H)
    near(projected.depth[n] - projected.depth[0], 30)
    const i = 41 * 30 + 12
    const q = onScreen(c, positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
    near(projected.x[i], ((q[0] + 1) / 2) * 900, 0.01)
    const seen = seenPoints({ positions, normals: null, spacing: 1, projected, w: 900, h: H, perPixel: () => c.mmPerPixel(null, H), eye: [0, -200, 0] })
    const count = (from) => seen.subarray(from, from + n).reduce((s, v) => s + v, 0)
    assert.equal(count(0), n)
    assert.ok(count(n) < n * 0.15, `${count(n)} of ${n} behind are taken as seen`)
  }
})
