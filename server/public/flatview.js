// SPDX-License-Identifier: AGPL-3.0-only
// The flat view (STUDIO.md W51): a 3D view without perspective, so that
// parallel edges look parallel and the cube's six views are a drawing's.
//
// The view keeps its one camera. Flat, only what it sees by changes: as much
// is in view as the perspective shows where the view turns about, so going
// from one to the other leaves the part its size, and how far the camera
// stands still says how near the view is. OrbitControls therefore goes on
// moving it as the camera with perspective it is made for (forControls):
// turning, panning, zooming, at the pointer too, are the same in both.
//
// What asks how large something is on the screen asks the camera
// (mmPerPixel): in the flat view that is the same at every depth.

/**
 * A three.js PerspectiveCamera taught to be flat. Returns what OrbitControls is given in its place; the
 * controls made are then handed to movedBy. The camera has, from here on: flat; setFlat(on);
 * mmPerPixel(at, height), the mm a pixel covers at a place (a Vector3; where the view turns about, where none is given)
 * in a view so many pixels high; and before(at), how far before the eye a place lies.
 */
export function canBeFlat(camera) {
  const plain = { project: camera.updateProjectionMatrix, world: camera.updateMatrixWorld }
  // The perspective's own way back from the screen, which zooming at the pointer goes by in the flat view too.
  const lens = camera.projectionMatrixInverse.clone()
  let laid = 0
  const slope = () => Math.tan((camera.fov * Math.PI) / 360)
  const away = () => camera.position.distanceTo(camera.lookAbout) || 1

  function lay() {
    laid = away()
    const h = laid * slope()
    const w = h * camera.aspect
    // As far behind the camera as before it: zoomed in close, the near side of the part is not cut off.
    const deep = camera.far / 10
    camera.projectionMatrix.makeOrthographic(-w, w, h, -h, -deep, deep, camera.coordinateSystem)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  camera.lookAbout = camera.position.clone().set(0, 0, 0)
  camera.flat = false
  camera.updateProjectionMatrix = () => {
    plain.project.call(camera)
    lens.copy(camera.projectionMatrixInverse)
    if (camera.flat) lay()
  }
  // Asked for before every drawing and every reading of the screen: how much is in view follows how far the camera stands.
  camera.updateMatrixWorld = (force) => {
    if (camera.flat && away() !== laid) lay()
    plain.world.call(camera, force)
  }
  camera.setFlat = (on) => {
    camera.flat = Boolean(on)
    // By these three.js knows how to cast a ray and to light what it draws. A ray of the flat view starts behind the
    // near side of what is in view (Raycaster takes its start from near and far).
    camera.isPerspectiveCamera = !camera.flat
    camera.isOrthographicCamera = camera.flat
    camera.updateProjectionMatrix()
  }
  camera.before = (at) => {
    camera.updateMatrixWorld()
    const e = camera.matrixWorldInverse.elements
    return -(e[2] * at.x + e[6] * at.y + e[10] * at.z + e[14])
  }
  camera.mmPerPixel = (at, height) => (2 * (camera.flat || !at ? away() : at.distanceTo(camera.position)) * slope()) / (height || 1)

  camera.forControls = Object.create(camera, {
    isPerspectiveCamera: { value: true },
    isOrthographicCamera: { value: false },
    projectionMatrixInverse: { value: lens },
  })
  return camera.forControls
}

/** The camera and the OrbitControls made on it: the view turns about their target. */
export function movedBy(camera, controls) {
  camera.lookAbout = controls.target
  // Zooming at the pointer moves the camera along the pointer's ray, as far as the view comes nearer: a little short of
  // the way, the ray being aslant. With perspective nobody sees it; flat, the place under the pointer would drift from it.
  const aim = controls._updateZoomParameters
  controls._updateZoomParameters = (x, y) => {
    aim.call(controls, x, y)
    if (camera.flat && controls.zoomToCursor) controls._dollyDirection.divideScalar(controls._dollyDirection.dot(camera.getWorldDirection(sight)))
  }
  const sight = controls.target.clone()
}

/**
 * The labels that keep their size on the screen (three.js sprites without sizeAttenuation) sized for the view as it is:
 * three.js keeps it for them in a view with perspective only. groups: where they hang. Called before each drawing.
 */
export function sizeLabels(camera, groups) {
  const by = camera.flat ? camera.position.distanceTo(camera.lookAbout) : 1
  for (const g of groups)
    for (const o of g.children) {
      if (!o.isSprite || o.material.sizeAttenuation) continue
      o.userData.size ??= o.scale.clone()
      o.scale.copy(o.userData.size).multiplyScalar(by)
    }
}
