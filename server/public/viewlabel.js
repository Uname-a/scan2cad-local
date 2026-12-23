// SPDX-License-Identifier: AGPL-3.0-only
// A number on a dot, for a place on the part: in the main window's view
// (viewer.js) and Studio's (studio/shell-stage.js).

import * as THREE from 'three'

/** A number that faces the camera and stays the same size on screen. */
export function label(text, colour) {
  const c = document.createElement('canvas')
  const font = 'bold 34px system-ui, sans-serif'
  let g = c.getContext('2d')
  g.font = font
  // A dot, as wide as its text needs: "1, 2, 3" is no more cut than "1".
  const wide = Math.max(64, Math.ceil(g.measureText(text).width) + 36)
  c.width = wide
  c.height = 64
  g = c.getContext('2d')
  g.fillStyle = colour
  g.beginPath()
  g.roundRect(4, 4, wide - 8, 56, 28)
  g.fill()
  g.fillStyle = '#fff'
  g.font = font
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, wide / 2, 34)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }))
  s.scale.set((0.035 * wide) / 64, 0.035, 1)
  s.renderOrder = 4
  return s
}
