// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The Revopoint scanner's four buttons, as its depth camera carries them in
// the header over the first pixels of every frame (docs/capture-usb.md, "The
// buttons ride in the depth camera's frame header"; CAPTURE.md Y34). Nothing
// is sent to read them: they come with the pictures. Used once this app
// streams the depth camera itself (route 3); while Revo Scan runs, it has the
// camera, and acts on the buttons itself.
//
// Byte 8 is the last button pressed, as the scanner's Linux key code; byte 9
// is 1 while it is held; bytes 12–15 the time of its last press or release, in
// milliseconds (little-endian), which steps at every press and release.

/** The buttons by their key codes: start (on the back), plus, M (the mode) and minus. */
export const BUTTONS = { 0x72: 'start', 0x73: 'plus', 0x9e: 'mode', 0x8b: 'minus' }

/** A frame's first bytes as the button they say: { button (BUTTONS' name, or null), code, held, at }, or null. */
export function buttonOf(head) {
  if (!head || head.length < 16) return null
  const code = head[8]
  const at = (head[12] | (head[13] << 8) | (head[14] << 16) | (head[15] << 24)) >>> 0
  return { button: BUTTONS[code] ?? null, code, held: head[9] === 1, at }
}

/**
 * Follows the frames: press(head) → the button pressed since the frame before ('start', 'plus', 'mode', 'minus'), or
 * null. A press is the time in bytes 12–15 stepping with byte 9 at 1, or a step with byte 9 at 0 that the frame before
 * had not seen held (a tap shorter than a frame). The first frame only sets where it starts: a press made before the
 * stream is never reported.
 */
export function buttonPresses() {
  let last = null
  return function press(head) {
    const b = buttonOf(head)
    if (!b || !b.code) return null
    const before = last
    last = b
    if (!before || b.at === before.at) return null
    if (b.held) return b.button
    // A release: a press only where its press was not seen.
    return before.held ? null : b.button
  }
}
