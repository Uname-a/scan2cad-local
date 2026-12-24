// SPDX-License-Identifier: AGPL-3.0-only
// The first look round (STUDIO.md W72): which notes each path has at each
// level, when they may be shown, and where a note stands beside what it names.
// Nothing here needs a page; tour.js shows them.

/**
 * The notes of each path: { at: [topic, how its sentence begins (English)] (guidetopics.js), on, level? }.
 * on: what it names, each a list of selectors of which the first one shown is pointed at; it stands beside the first.
 * level: at that one only.
 */
export const NOTES = {
  cad: [
    { at: ['match', 'The sentence with'], on: [['#d-verdict'], ['#v-look']] },
    { at: ['cad', 'The Save button'], on: [['#d-save'], ['#d-more']] },
    { at: ['changing', '“Ask for a change” is'], on: [['[data-dpane="ask"] .ask']], level: 'simple' },
    { at: ['changing', 'In Engineer, the tools'], on: [['.vgroup:has(#v-studio)'], ['[data-dtab="ask"]']], level: 'engineer' },
  ],
  clean: [
    { at: ['cleaning', 'The panel beside'], on: [['.clean-tabs']] },
    { at: ['selecting', 'Select what is not'], on: [['#cl-strip'], ['#cl-delete']] },
    { at: ['cleaning', 'What comes of a cleanup'], on: [['#cl-model', '#cl-tab-files']] },
  ],
}

export const notesFor = (path, level) => (NOTES[path] ?? []).filter((n) => !n.level || n.level === level)

/** The path a job shown is on, once it has something to show: 'cad', 'clean', or null (under way, failed, or the person's own CAD part checked). */
export function pathOf(job, finished) {
  if (!job || !finished.includes(job.status)) return null
  if (job.purpose === 'clean' || job.result?.clean) return 'clean'
  return job.result?.inspect ? null : 'cad'
}

/** Whether the notes come by themselves now: 'yes', 'later' (something else has the window), or 'no'. */
export function comesNow({ path, seen = {}, setup = false, dialog = false, typing = false, ready = true }) {
  if (!path || seen[path]) return 'no'
  return setup || dialog || typing || !ready ? 'later' : 'yes'
}

const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

/**
 * Where a note of size { width, height } stands in a window of size view: beside the first of the boxes it names
 * ({ left, top, right, bottom }), under it or over it, else under or over another, else to the side of one, whole in the
 * window and over none of them; where there is no such place, where it covers the least of them. top: the window's head,
 * kept clear.
 */
export function placeNote(size, boxes, view, { gap = 12, edge = 8, top: head = 0 } = {}) {
  const clamp = (v, least, most) => Math.max(least, Math.min(v, most - edge))
  const at = (left, top) => ({ left: clamp(left, edge, view.width - size.width), top: clamp(top, head + edge, view.height - size.height) })
  const mid = (a, b, long) => (a + b - long) / 2
  const upright = (b) => [b.bottom + gap, b.top - gap - size.height].map((y) => at(mid(b.left, b.right, size.width), y))
  const aside = (b) => [b.right + gap, b.left - gap - size.width].map((x) => at(x, mid(b.top, b.bottom, size.height)))
  const corners = [at(edge, edge), at(view.width, edge), at(edge, view.height), at(view.width, view.height)]
  let best = null
  for (const p of [...boxes.flatMap(upright), ...boxes.flatMap(aside), ...corners]) {
    const own = { ...p, right: p.left + size.width, bottom: p.top + size.height }
    const covered = boxes.reduce((n, b) => n + over(own, b), 0)
    if (!covered) return p
    if (!best || covered < best.covered) best = { p, covered }
  }
  return best.p
}
