// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part's file dragged out of the window (app/files.js, the system's own drag on the desktop) and let go over the
// window again comes back as a dropped file, as any scan would: it is the part's own file, not a new scan, and is not
// built again as a new part, paid with a cloud model (AUDIT-2026-11-30 U8). The page sees no end to the system's drag,
// so the file is remembered until a click in the window or a few minutes.

/** How long a file dragged out is remembered with no click in the window. */
export const OUT_MS = 5 * 60 * 1000

let out = null // { name, at }

/** A part's file starting its drag out of the window. */
export function draggedOut(name, now = Date.now()) {
  out = { name: String(name), at: now }
}

/** A click in the window: any drag out has ended. */
export function dragOutEnded() {
  out = null
}

/** The files of a drop are the one just dragged out of the window, let go over it again. */
export function cameBack(files, now = Date.now()) {
  if (!out || now - out.at > OUT_MS) return false
  const list = [...(files ?? [])]
  return list.length > 0 && list.every((f) => f?.name === out.name)
}
