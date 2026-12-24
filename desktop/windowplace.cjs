// SPDX-License-Identifier: AGPL-3.0-only
// The windows as they were left (STUDIO.md W55): where a window kept in desktop.json opens on the screens there are
// now, and when a change of it is worth writing down. Apart from Electron's own module so it can be tested
// (server/test/windowplace.test.js).

/** What a window's edge may hang over a screen's: Windows counts the unseen border of a window put to a side of the screen, 7 px or so. */
const OVERHANG = 12

const whole = (n) => Number.isFinite(n) && Math.abs(n) < 1e6
/** A place read from the file, whatever is in it: numbers all, and a size, or null. */
const rect = (r) => (r && typeof r === 'object' && ['x', 'y', 'width', 'height'].every((k) => whole(r[k])) && r.width > 0 && r.height > 0 ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null)
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const same = (a, b) => Boolean(a && b) && ['x', 'y', 'width', 'height'].every((k) => a[k] === b[k])

/** The least move that puts a window whole on a screen; one larger than the screen is made to fit it. */
function putOn(r, s) {
  const width = Math.min(r.width, s.width)
  const height = Math.min(r.height, s.height)
  return { x: Math.min(Math.max(r.x, s.x), s.x + s.width - width), y: Math.min(Math.max(r.y, s.y), s.y + s.height - height), width, height }
}

/**
 * Where a window opens: { width, height, maximized }, with x and y unless Electron is to centre it.
 *   saved    what windowState() kept, or whatever the file held
 *   screens  the screens there are now, the main one first, each its area without the taskbar
 *   usual    { width, height }, the size with nothing kept
 * Left where it was while all of it is on the screens (across two of them too). Else moved whole onto the screen it
 * is most on; with none of it on any, its screen is gone: the middle of the main one.
 */
function placeWindow(saved, screens, usual) {
  const at = rect(saved)
  if (!at) return { width: usual.width, height: usual.height, maximized: saved?.maximized === true }
  const maximized = saved.maximized === true
  const list = (screens ?? []).map(rect).filter(Boolean)
  if (!list.length) return { width: at.width, height: at.height, maximized }
  const most = (r) => list.reduce((best, s) => (overlap(r, s) > overlap(r, best) ? s : best), list[0])

  // Maximised, it fills the screen its place is on: the one it filled, though the size to go back to lies on another.
  const filled = maximized ? rect(saved.screen) : null
  if (filled) {
    const s = most(filled)
    if (overlap(filled, s) && most(at) !== s) return { ...putOn(at, s), maximized }
  }
  const seen = { x: at.x + OVERHANG, y: at.y, width: Math.max(1, at.width - 2 * OVERHANG), height: Math.max(1, at.height - OVERHANG) }
  if (list.reduce((sum, s) => sum + overlap(seen, s), 0) >= seen.width * seen.height) return { ...at, maximized }
  const s = most(at)
  if (overlap(at, s)) return { ...putOn(at, s), maximized }
  const { width, height } = putOn(at, s)
  return { x: Math.round(s.x + (s.width - width) / 2), y: Math.round(s.y + (s.height - height) / 2), width, height, maximized }
}

/** A second window that would open right on top of another of its kind: a step down and right, so both are seen. */
function besideOthers(place, others, step = 32) {
  let at = rect(place)
  if (!at || place.maximized) return place
  while (others.some((o) => same(at, o))) at = { ...at, x: at.x + step, y: at.y + step }
  return { ...place, ...at }
}

/** A window as it is now, to be kept; null while it is minimised, which says nothing of how it was left. */
function windowState(win, screenOf) {
  if (win.isDestroyed() || win.isMinimized()) return null
  const maximized = win.isMaximized()
  // Maximised or over the whole screen, the size it goes back to; else as it stands, also when put to a side.
  const state = { ...(maximized || win.isFullScreen() ? win.getNormalBounds() : win.getBounds()), maximized }
  return maximized ? { ...state, screen: screenOf(win.getBounds()) } : state
}

/**
 * Watches a window and calls save(state) once it has stood still for `wait` ms, and as it closes. A window nobody
 * moved is not written: one brought to another screen because its own was unplugged goes back when that is there again.
 * begin() is called once the window is shown in its place; the answer's flush() writes at once what waits.
 */
function keepPlace(win, { save, screenOf, wait = 500 }) {
  let last = null // as last written, or as it opened
  let now = null
  let timer = null
  const flush = () => {
    clearTimeout(timer)
    timer = null
    if (!last || !now || JSON.stringify(now) === JSON.stringify(last)) return
    last = now
    save(now)
  }
  const changed = () => {
    if (!last) return
    now = windowState(win, screenOf) ?? now
    clearTimeout(timer)
    timer = setTimeout(flush, wait)
  }
  for (const e of ['move', 'resize', 'maximize', 'unmaximize']) win.on(e, changed)
  // Destroyed, it can no longer be read: what it last said is written.
  win.on('closed', flush)
  return {
    begin: () => {
      last = windowState(win, screenOf) ?? {}
    },
    flush,
  }
}

module.exports = { placeWindow, besideOthers, windowState, keepPlace }
