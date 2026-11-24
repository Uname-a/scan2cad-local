// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// How the 3D view is moved: the mouse and the keys as in the CAD programs
// people know, each with that program's own defaults. Plain functions of the
// buttons and keys held, so they can be checked without a browser; viewer.js
// and app/view.js carry them out. Chosen in Settings, 3D view (settings.js
// ui.mouseStyle); Fusion unless chosen.
//
// - Fusion: the middle button pans, Shift + middle turns, Ctrl + Shift +
//   middle zooms, the wheel zooms where the pointer is; a double-click of the
//   wheel fits. Its Design workspace has no keys for the view (1–3 pick the
//   selection mode, F is Fillet; Autodesk's "Fusion keyboard shortcuts
//   reference"): F6, its Zoom to Fit, fits, and 0–6 give the standard views as
//   the app's own, said so beside them.
// - SolidWorks: the middle button turns, Ctrl + middle pans, Shift + middle
//   zooms, the wheel zooms where the pointer is, rolled away from you zooming
//   out; a double-click of the wheel fits. Ctrl + 1–7 the standard views, F
//   fits, Z zooms out and Shift + Z in, the arrows turn the part 15° (90° with
//   Shift), Alt + left and right roll it 15°, Ctrl + the arrows pan.
// - FreeCAD ("CAD" navigation, its default): the middle button pans, the
//   middle and the left (or right) held together turn, the wheel zooms where
//   the pointer is. Its keys (src/Gui/CommandView.cpp, NavigationStyle.cpp):
//   0–6 the standard views, Home its home view, V then F fits, Ctrl + + and
//   Ctrl + − zoom, as do Page Up and Page Down, Shift + left and right roll
//   the view 90°.
// - Scan2CAD, the app's own: the middle button turns, the right pans (and
//   Ctrl + middle), the wheel zooms; 0–6 the standard views, F fits.

import { mark } from './i18n.js'

/** The buttons in MouseEvent.buttons. */
const LEFT = 1
const RIGHT = 2
const MIDDLE = 4

/** The standard views by 0–6: FreeCAD's keys, and the app's own. */
const VIEWS_0_6 = mark('standard views: 0 iso, 1 front, 2 top, 3 right, 4 rear, 5 bottom, 6 left')

/**
 * Each style: its mouse (help, said in Settings), and its keys as that
 * program has them, shown in Settings as [keys, what they do], the keys' names
 * marked to translate where a keyboard says them otherwise (Strg, Umschalt);
 * keyAction below carries them out. Fusion first: the default.
 */
export const MOUSE_STYLES = {
  fusion: {
    label: 'Fusion',
    help: mark('middle-drag pans, Shift + middle-drag turns, Ctrl + Shift + middle-drag zooms, the wheel zooms at the pointer; double-click the wheel to fit'),
    keys: [
      ['F6', mark('fit')],
      ['0–6', VIEWS_0_6],
    ],
    note: mark("Fusion has no keys for the standard views: 0–6 are this app's own."),
    zoomAtPointer: true,
    wheelAwayZoomsOut: false,
    wheelDoubleClickFits: true,
  },
  solidworks: {
    label: 'SolidWorks',
    help: mark('middle-drag turns, Ctrl + middle-drag pans, Shift + middle-drag zooms, the wheel zooms at the pointer (rolled away, out); double-click the wheel to fit'),
    keys: [
      [mark('Ctrl + 1–7'), mark('standard views: 1 front, 2 back, 3 left, 4 right, 5 top, 6 bottom, 7 isometric')],
      ['F', mark('fit')],
      [mark('Z / Shift + Z'), mark('zoom out / in')],
      ['← → ↑ ↓', mark('turn the part 15°')],
      [mark('Shift + ← → ↑ ↓'), mark('turn the part 90°')],
      [mark('Alt + ← →'), mark('roll the part 15° on the screen')],
      [mark('Ctrl + ← → ↑ ↓'), mark('pan')],
    ],
    zoomAtPointer: true,
    wheelAwayZoomsOut: true,
    wheelDoubleClickFits: true,
  },
  freecad: {
    label: 'FreeCAD',
    help: mark('middle-drag pans, middle + left (or right) held turns, the wheel zooms at the pointer'),
    keys: [
      ['0–6', VIEWS_0_6],
      ['V, F', mark('fit')],
      [mark('Home'), mark('home view (isometric)')],
      [mark('Ctrl + + / Ctrl + −'), mark('zoom in / out')],
      [mark('Page Up / Page Down'), mark('zoom in / out')],
      [mark('Shift + ← →'), mark('roll the part 90° on the screen')],
    ],
    zoomAtPointer: true,
    wheelAwayZoomsOut: false,
    wheelDoubleClickFits: false,
  },
  scan2cad: {
    label: 'Scan2CAD',
    help: mark('middle-drag turns, right-drag or Ctrl + middle-drag pans, the wheel zooms'),
    keys: [
      ['0–6', VIEWS_0_6],
      ['F', mark('fit')],
    ],
    zoomAtPointer: false,
    wheelAwayZoomsOut: false,
    wheelDoubleClickFits: false,
  },
}

/** For anyone who has not chosen. */
export const DEFAULT_STYLE = 'fusion'
/** A style's name as given, or the default's for one not known. */
export const styleName = (name) => (typeof name === 'string' && Object.hasOwn(MOUSE_STYLES, name) ? name : DEFAULT_STYLE)
export const styleOf = (name) => MOUSE_STYLES[styleName(name)]

/**
 * What a drag does with these buttons and keys held: 'turn', 'pan', 'zoom' or
 * null. buttons as MouseEvent.buttons (1 left, 2 right, 4 middle); asked again
 * as buttons are pressed and let go during the drag, so a chord (FreeCAD's
 * middle + left) or a key pressed mid-drag changes what it does.
 */
export function dragAction(name, { buttons = 0, ctrlKey = false, shiftKey = false, metaKey = false } = {}) {
  const ctrl = ctrlKey || metaKey
  switch (styleName(name)) {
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
/** FreeCAD's 0–6, and the app's own. */
export const VIEW_KEYS = { 0: 'iso', 1: 'front', 2: 'top', 3: 'right', 4: 'rear', 5: 'bottom', 6: 'left' }
/** SolidWorks' Ctrl + 1–7. */
export const VIEW_KEYS_SOLIDWORKS = { 1: 'front', 2: 'rear', 3: 'left', 4: 'right', 5: 'top', 6: 'bottom', 7: 'iso' }

/** What the keys turn by in SolidWorks, in degrees, and pan by, in pixels. */
export const ARROW_TURN = 15
export const ARROW_PAN = 40

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
/** Left rolls the part counter-clockwise on the screen, right clockwise. */
const ROLL = { ArrowLeft: 1, ArrowRight: -1 }

/**
 * What a key does to the view in this style: { view }, { fit }, { zoom: 'in' |
 * 'out' }, { turn: [degrees right, degrees down] }, { pan: [pixels right,
 * pixels down] }, { roll: degrees counter-clockwise }, or { chord } for the
 * first of two keys (FreeCAD's V then F: pass it back as chord with the next
 * key); null for a key the view leaves alone. e as a KeyboardEvent.
 */
export function keyAction(name, { key = '', ctrlKey = false, shiftKey = false, metaKey = false, altKey = false } = {}, chord = '') {
  const ctrl = ctrlKey || metaKey
  // Ctrl + Alt is AltGr on many keyboards: a character, not a view key.
  if (ctrl && altKey) return null
  const lower = key.length === 1 ? key.toLowerCase() : key
  switch (styleName(name)) {
    case 'solidworks':
      if (altKey) return ROLL[key] && !shiftKey ? { roll: ROLL[key] * ARROW_TURN } : null
      if (ctrl) {
        if (VIEW_KEYS_SOLIDWORKS[key]) return { view: VIEW_KEYS_SOLIDWORKS[key] }
        if (ARROWS[key]) return { pan: ARROWS[key].map((k) => k * ARROW_PAN) }
        return null
      }
      if (lower === 'f') return { fit: true }
      if (lower === 'z') return { zoom: shiftKey ? 'in' : 'out' }
      if (ARROWS[key]) return { turn: ARROWS[key].map((k) => k * (shiftKey ? 90 : ARROW_TURN)) }
      return null
    case 'freecad':
      if (altKey) return null
      if (ctrl) {
        if (key === '+' || key === '=') return { zoom: 'in' }
        if (key === '-' || key === '_') return { zoom: 'out' }
        return null
      }
      if (chord === 'v') return lower === 'f' ? { fit: true } : null
      if (lower === 'v') return { chord: 'v' }
      if (VIEW_KEYS[key]) return { view: VIEW_KEYS[key] }
      if (key === 'Home') return { view: 'iso' }
      if (key === 'PageUp') return { zoom: 'in' }
      if (key === 'PageDown') return { zoom: 'out' }
      if (shiftKey && ROLL[key]) return { roll: ROLL[key] * 90 }
      return null
    case 'fusion':
      if (altKey || ctrl) return null
      if (key === 'F6') return { fit: true }
      if (VIEW_KEYS[key]) return { view: VIEW_KEYS[key] }
      return null
    default:
      if (altKey || ctrl) return null
      if (VIEW_KEYS[key]) return { view: VIEW_KEYS[key] }
      if (lower === 'f') return { fit: true }
      return null
  }
}
