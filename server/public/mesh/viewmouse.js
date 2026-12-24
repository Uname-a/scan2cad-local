// SPDX-License-Identifier: AGPL-3.0-only
// The left button on the cleanup's view (STUDIO.md W5), Revo Scan's way: Turn turns with it (Shift + drag moves), and
// under a selection tool, where it draws, Ctrl + drag still turns and Shift + drag still moves. The wheel and the
// other buttons are the CAD program's chosen in Settings (navmouse.js), under every tool.

import { isEraser } from '../fingers.js'
import { driveByMouse } from '../navmouse.js'

/** OrbitControls' own states, as navmouse.js sets them. */
const STATES = { turn: 0, pan: 2 }

/** What a left press is under a tool: 'draw' (the tool has it), 'turn' or 'pan'. draws: whether the tool draws with the left button. */
export function leftDoes(e, draws) {
  const ctrl = e.ctrlKey || e.metaKey
  // Ctrl + Shift and Alt are a shape that takes away.
  if (draws && (e.altKey || (ctrl && e.shiftKey) || (!ctrl && !e.shiftKey))) return 'draw'
  return e.shiftKey && !ctrl ? 'pan' : 'turn'
}

/** How a shape or a click counts, by the keys held: it adds; with Ctrl + Shift, or Alt, it takes away, as it does with the strip's Take away on and with a pen's eraser end (W64). */
export const howOf = (e, away = false) => (away || isEraser(e) || e.altKey || ((e.ctrlKey || e.metaKey) && e.shiftKey) ? 'remove' : 'add')

/**
 * A pane's view moved by the mouse. left(e): what a left press on the view does there, 'turn', 'pan' or null (a handle or
 * a picked point has it). Returns navmouse.js's { setStyle(name) }.
 */
export function moveView({ controls, canvas, el, fit, left }) {
  const mouse = driveByMouse(controls, canvas, el, { fit })
  leftMoves(controls, canvas, left)
  return mouse
}
/** The left button of a view that navmouse.js moves already, given left as moveView is. */
export function leftMoves(controls, canvas, left) {
  // After navmouse.js's own listener, which leaves the left button alone in every style.
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.button !== 0 || !controls.enabled) return
    const what = left(e)
    if (what === 'turn') controls._handleMouseDownRotate(e)
    else if (what === 'pan') controls._handleMouseDownPan(e)
    else return
    controls.state = STATES[what]
  })
}
