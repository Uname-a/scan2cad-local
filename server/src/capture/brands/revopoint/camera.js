// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The Revopoint scanner's depth camera, read as Revo Scan left it (CAPTURE.md
// Y108, Y109; docs/capture-usb.md, "Byte 18, mode by mode" and "Full-field's
// type, found"). Nothing is sent to the scanner: it keeps the last mode Revo
// Scan set, and its camera gives that mode's frames to any program that opens
// it in that mode's picture type. Opened in any other type, the scanner goes
// back to its start-up state after about 12 s (a plain cross). That is never
// harmful, and is told to the person (reset).
//
// The core's live reading (live.js) runs the camera reader with what is here,
// and asks headOf() what each frame's first bytes say.

import { mark } from '../../../../public/i18n.js'
import { buttonOf } from './buttons.js'

export { buttonPresses } from './buttons.js'

/** The depth camera: USB interface 0 of the scanner (VID 2207, Rockchip's; PID 110C). */
export const USB = { vid: '2207', pid: '110c', iface: 0 }

/**
 * Each way the scanner can be left, with the picture type that reads it and the part of a frame the preview shows.
 * The three laser kinds of line share one type and can be switched in the middle of a scan: each frame says which.
 */
export const MODES = {
  laser: {
    name: mark('Laser lines'),
    format: 'YUY2',
    size: [1600, 1200],
    // A frame is the left camera's picture, 1600 × 1200 in 8 bits, above the right one's.
    preview: { at: 0, size: [1600, 1200], step: 4 },
    // 89 frames a second (3 December 2026).
    periodMs: 11.24,
  },
  'full-field': {
    name: mark('Full-field'),
    format: 'Y16',
    size: [800, 1800],
    // The scanner's depth map (800 × 600 in 16 bits), then four 8-bit 800 × 600 pictures: the first of them is shown.
    preview: { at: 960000, size: [800, 600], step: 2 },
    // 7.8 frames a second.
    periodMs: 129,
  },
}

/** Byte 18 in the laser modes: the line family the frame was lit with. */
export const LINES = { 0: 'cross', 1: 'cross', 2: 'single', 4: 'parallel' }

const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0

/**
 * What a frame's first bytes say: { clock (the scanner's, ms), lines ('cross', 'parallel', 'single', or null in
 * full-field or when unknown), family (byte 18), button: { button, code, held, at } | null }, or null when too short.
 */
export function headOf(head, mode) {
  if (!head || head.length < 24) return null
  const family = head[18]
  return {
    clock: u32(head, 20),
    family,
    lines: mode === 'laser' ? (LINES[family] ?? null) : null,
    button: buttonOf(head),
  }
}

/**
 * Which way the scanner was most likely left (Y109): the mode of the newest Revo Scan project, as the bridge reads it
 * (settings.mode, 'laser' or 'full-field'), or 'laser', the scanner's own start-up mode, when nothing says. A full-field
 * project whose depth is not half size was made in a way not yet seen on this scanner: laser is opened, and the
 * person told if the scanner went back to its start-up mode.
 */
export function likelyMode(newest) {
  const s = newest?.settings
  if (s?.mode === 'full-field' && s.halfDepth) return 'full-field'
  return 'laser'
}
