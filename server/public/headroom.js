// SPDX-License-Identifier: AGPL-3.0-only
// The room of the lines over the 3D view while a change to a part is tried or
// made (STUDIO.md W47): what to do next goes, the bar comes, and the view with
// the part's box would move with them. No page is needed here, so the tests
// read it as it is; app/holdhead.js measures and sets it.

/** What a place under the head was measured in: another part or width of the window, and it holds no more. */
const same = (a, b) => Boolean(a && b) && a.id === b.id && a.width === b.width

/**
 * The next state { held, idle }: held, the place of the view before the change, kept while it goes on; idle, the head
 * as last drawn stood still. changing: a finished part is being changed; now: { id, width, top }, top as it
 * stood before this drawing.
 */
export function holdOn({ held = null, idle = null }, now, changing) {
  if (!changing) return { held: null, idle: { id: now.id, width: now.width } }
  if (held) return { held: same(held, now) ? held : null, idle: null }
  return { held: same(idle, now) ? now : null, idle: null }
}
