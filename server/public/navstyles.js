// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// How the 3D view is moved: the mouse and the keys as in the CAD programs
// people know, each with that program's own defaults. Plain functions of the
// buttons and keys held, so they can be checked without a browser; viewer.js
// and app.js carry them out.
//
// - Fusion: the middle button pans, Shift + middle turns, Ctrl + Shift +
//   middle zooms, the wheel zooms where the pointer is; a double-click of the
//   wheel fits.
// - SolidWorks: the middle button turns, Ctrl + middle pans, Shift + middle
//   zooms, the wheel zooms where the pointer is, rolled away from you zooming
//   out; a double-click of the wheel fits. Ctrl + 1–7 the standard views, F
//   fits, Z zooms out and Shift + Z in, the arrows turn the part 15° (90° with
//   Shift) and pan it with Ctrl.
// - FreeCAD ("CAD" navigation, its default): the middle button pans, the
//   middle and the left (or right) held together turn, the wheel zooms where
//   the pointer is; 0–6 the standard views, V then F fits.
// - Scan2CAD, the app's own: the middle button turns, the right pans (and
//   Ctrl + middle), the wheel zooms.
//
// Kept in every style, as the app's own: 0–6 the standard views and F to fit.

import { mark } from './i18n.js'

/** The buttons in MouseEvent.buttons. */
const LEFT = 1
const RIGHT = 2
const MIDDLE = 4

export const MOUSE_STYLES = {
  scan2cad: {
    label: 'Scan2CAD',
    help: mark('middle-drag turns, right-drag or Ctrl + middle-drag pans, the wheel zooms'),
    zoomAtPointer: false,
    wheelAwayZoomsOut: false,
    wheelDoubleClickFits: false,
  },
  fusion: {
    label: 'Fusion',
    help: mark('middle-drag pans, Shift + middle-drag turns, Ctrl + Shift + middle-drag zooms, the wheel zooms at the pointer; double-click the wheel to fit'),
    zoomAtPointer: true,
    wheelAwayZoomsOut: false,
    wheelDoubleClickFits: true,
  },
  solidworks: {
    label: 'SolidWorks',
    help: mark('middle-drag turns, Ctrl + middle-drag pans, Shift + middle-drag zooms, the wheel zooms at the pointer (rolled away, out); double-click the wheel to fit; Ctrl + 1–7 the standard views, Z / Shift + Z zoom, the arrows turn (Shift 90°, Ctrl pans)'),
    zoomAtPointer: true,
    wheelAwayZoomsOut: true,
    wheelDoubleClickFits: true,
  },
  freecad: {
    label: 'FreeCAD',
    help: mark('middle-drag pans, middle + left (or right) held turns, the wheel zooms at the pointer; V then F fits'),
    zoomAtPointer: true,
    wheelAwayZoomsOut: false,
    wheelDoubleClickFits: false,
  },
}

export const styleOf = (name) => MOUSE_STYLES[name] ?? MOUSE_STYLES.scan2cad

/**
 * What a drag does with these buttons and keys held: 'turn', 'pan', 'zoom' or
 * null. buttons as MouseEvent.buttons (1 left, 2 right, 4 middle); asked again
 * as buttons are pressed and let go during the drag, so a chord (FreeCAD's
 * middle + left) or a key pressed mid-drag changes what it does.
 */
export function dragAction(name, { buttons = 0, ctrlKey = false, shiftKey = false, metaKey = false } = {}) {
  const ctrl = ctrlKey || metaKey
  switch (MOUSE_STYLES[name] ? name : 'scan2cad') {
    case 'fusion':
      if (buttons !== MIDDLE) return null
      if (ctrl && shiftKey) return 'zoom'
      return shiftKey ? 'turn' : 'pan'
    case 'solidworks':
      if (buttons !== MIDDLE) return null
      if (shiftKey) return 'zoom'
      return ctrl ? 'pan' : 'turn'
    case 'freecad':
      if (!(buttons & MIDDLE)) return null
      return buttons & (LEFT | RIGHT) ? 'turn' : 'pan'
    default:
      if (buttons === MIDDLE) return ctrl || shiftKey ? 'pan' : 'turn'
      if (buttons === RIGHT) return ctrl || shiftKey ? 'turn' : 'pan'
      return null
  }
}

/**
 * The standard views: where the camera looks from, Z up (front from −Y, as
 * Banana Scan's).
 */
export const VIEWS = {
  iso: [1, -1.4, 0.9],
  front: [0, -1, 0],
  rear: [0, 1, 0],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  // Straight down or up, a hair off the pole: the camera's up stays Z.
  top: [0, -1e-4, 1],
  bottom: [0, -1e-4, -1],
}
/** FreeCAD's keys, kept in every style. */
export const VIEW_KEYS = { 0: 'iso', 1: 'front', 2: 'top', 3: 'right', 4: 'rear', 5: 'bottom', 6: 'left' }
/** SolidWorks' Ctrl + 1–7. */
export const VIEW_KEYS_SOLIDWORKS = { 1: 'front', 2: 'rear', 3: 'left', 4: 'right', 5: 'top', 6: 'bottom', 7: 'iso' }

/** What the keys turn by in SolidWorks, in degrees, and pan by, in pixels. */
export const ARROW_TURN = 15
export const ARROW_PAN = 40

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/**
 * What a key does to the view: { view }, { fit }, { zoom: 'in' | 'out' },
 * { turn: [degrees right, degrees down] } or { pan: [pixels right, pixels
 * down] }; null for a key the view leaves alone. e as a KeyboardEvent.
 */
export function keyAction(name, { key = '', ctrlKey = false, shiftKey = false, metaKey = false, altKey = false } = {}) {
  if (altKey) return null
  const ctrl = ctrlKey || metaKey
  const sw = name === 'solidworks'
  if (ctrl) {
    if (sw && VIEW_KEYS_SOLIDWORKS[key]) return { view: VIEW_KEYS_SOLIDWORKS[key] }
    if (sw && ARROWS[key]) return { pan: ARROWS[key].map((k) => k * ARROW_PAN) }
    return null
  }
  if (VIEW_KEYS[key]) return { view: VIEW_KEYS[key] }
  // F fits in every style; FreeCAD's V then F comes to the same.
  if (key === 'f' || key === 'F') return { fit: true }
  if (sw && (key === 'z' || key === 'Z')) return { zoom: shiftKey ? 'in' : 'out' }
  if (sw && ARROWS[key]) return { turn: ARROWS[key].map((k) => k * (shiftKey ? 90 : ARROW_TURN)) }
  return null
}
