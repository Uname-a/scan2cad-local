// SPDX-License-Identifier: AGPL-3.0-only
// The room of the lines over the 3D view while a change to a part is tried or
// made, or the part is built again (STUDIO.md W47, W73): what to do next goes,
// the bar comes, and the view with the part's box would move with them. No page
// is needed here, so the tests read it as it is; app/holdhead.js measures and sets it.

/** What a place under the head was measured in: another part, size of the window or level, and it holds no more. */
const same = (a, b) => Boolean(a && b) && ['id', 'width', 'tall', 'level'].every((k) => a[k] === b[k])

/**
 * The next state { held, idle }: held, the place of the view before the change, kept while it goes on; idle, the head
 * as last drawn stood still. changing: a finished part is being changed or built again; now: { id, built, width, tall,
 * level, top, height }, built: it is a finished part, top and height as they stood before this drawing.
 */
export function holdOn({ held = null, idle = null }, now, changing) {
  if (!changing) return { held: null, idle: { id: now.id, built: now.built, width: now.width, tall: now.tall, level: now.level } }
  if (held) return { held: same(held, now) ? held : null, idle: null }
  return { held: same(idle, now) ? now : null, idle: null }
}

/**
 * The margin over the view, px, that keeps it at held (undefined: no place is held) where it would stand at top. gap:
 * what the run's bar takes, which stands in the gap there is. stacked: nothing but the bar is ever drawn over, so a
 * line that comes and is taller than those that went still pushes; on the workbench the view stays.
 */
export function marginFor({ held, top, gap = 0, stacked = false }) {
  if (held === undefined) return stacked ? -gap : 0
  const off = Math.round((held - top) * 100) / 100
  return stacked ? Math.max(off, -gap) : off
}
