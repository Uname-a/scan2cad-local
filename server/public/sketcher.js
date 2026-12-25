// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor (ROADMAP C4): a sketch of a finished part on its sheet,
// over the scan's cut — its lines, arcs and circles dragged, drawn, trimmed
// and taken out, relations and dimensions given — each step solved by the
// engine in the live session (live.js; server sketchedit.js), the features
// above held back meanwhile. Done keeps the steps with the part's other
// changes until "Update the part"; nothing is kept before.
//
// The steps are the edit: undo takes the last off, and the engine is asked for
// what the rest come to. The latest list always wins.
//
// Two windows have it: the main one, and Studio's (studio/sketch-edit.js), each
// with the same markup (#sk-dlg). What differs is the host's (initSketcher):
// how the steps are solved, what Done and Cancel do, how the sheet is shown.

import { mark, t, tn } from './i18n.js'
import { isEraser, onLongPress, takeFingers } from './fingers.js'
import { MM_PER_INCH, inches, len, lenAsIs, saySizes, tu, unitWord } from './lengths.js'
import { liveFit, liveLost, liveOpen } from './live.js'
import { initSketchMore } from './sketchmore.js'
import { initSketchScan } from './sketchscan.js'
import { initSketchSizes } from './sketchsizes.js'
import { chamferStep } from './sketchtools.js'
import { onSheet, panned, sheetMatrix, turned, zoomed } from './sketchview.js'
import { anchorAt, anchorsOf, arcThrough, boundsOf, carried, constructionStep, cutRuns, cutShare, densified, FIT_MM, dimensionStep, dist, drawnOn, fitToCut, joined, labelAt, lastAnswer, measured, movedPiece, nearestAnchor, nearestPiece, pathOf, pieceReadings, readCut, relationPieces, rectangleOn, relationsFor, roundStep, setOf } from './sketchmath.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
/** How near the pointer takes hold of something, px. */
const GRAB = 9
/** And a finger, which is wider. */
const GRAB_FINGER = 20
const DRAG_FROM = 4
const CUT_SETTLE_MS = 350

const TOOLS = {
  select: [mark('Select'), mark('Click a piece or a point of it; Shift adds, and with a drag draws a window. Drag a point or a piece to move it, the empty sheet to move the view.')],
  line: [mark('Line'), mark('Click where it begins and where it ends. An end on another is joined to it.')],
  rectangle: [mark('Rectangle'), mark('Click two opposite corners.')],
  circle: [mark('Circle'), mark('Click its centre, then its rim.')],
  arc: [mark('Arc'), mark('Click where it begins, where it ends, and a point on it.')],
  spline: [mark('Curve'), mark('Click the points it runs through; Enter or a right click ends it, a click on its first point closes it.')],
  trim: [mark('Trim'), mark('Click the stretch of a piece to take away, up to where others cross it.')],
  take: [mark('Take a point'), mark('Click the scan: a construction point is put on the sheet there, to join pieces to or measure from.')],
}
const RELATION_WORDS = {
  coincident: mark('Join'),
  horizontal: mark('Horizontal'),
  vertical: mark('Vertical'),
  parallel: mark('Parallel'),
  perpendicular: mark('Square to'),
  tangent: mark('Tangent'),
  concentric: mark('Concentric'),
  equal: mark('Equal'),
  pointOn: mark('On it'),
  collinear: mark('In line'),
  symmetric: mark('Mirrored'),
  length: mark('Length'),
  distance: mark('Distance'),
  distanceX: mark('Distance across'),
  distanceY: mark('Distance up'),
  radius: mark('Radius'),
  diameter: mark('Diameter'),
  angle: mark('Angle'),
}
const PIECE_WORDS = { line: mark('Line'), arc: mark('Arc'), circle: mark('Circle'), point: mark('Point'), spline: mark('Curve') }

let app = null
/** The scan under the sheet (sketchscan.js). */
let scan = null
/** The second row of tools (sketchmore.js). */
let more = null
/** How the pieces are held, and the sizes that are missing (sketchsizes.js). */
let sizes = null
/** The sheet open: { job, sketch, name, T, ops, redo, sheet, cut, offset, picked, tool, drawing, view, … }, or null. */
let s = null
let seq = 0

/** The main window's way, where the host says no other: the steps solved in the live session, the editor a dialog. */
const MAIN = {
  open: () => liveOpen(),
  solve: ({ job, sketch, about, ops, seq: n, cut }) => app.api(`/api/jobs/${job}/live`, { method: 'POST', body: JSON.stringify({ action: 'sketch', sketch: about ? { new: sketch.new } : sketch, ops, seq: n, ...(cut ? { cut } : {}) }) }).catch((err) => {
    if (err.code === 'stuck') liveLost()
    throw err
  }),
  show: () => $('#sk-dlg').showModal(),
  hide: () => $('#sk-dlg').close(),
  closed: () => {},
}

/**
 * given, the host: { ask(text, { ok, cancel }), closed() }, and past MAIN's:
 *   open(saying)        ready to solve; throws with why not; saying(text): what it is at. Again after a solve that threw with code 'stuck'
 *   solve({ job, sketch, about, ops, seq, cut })   { sheet, refused?: { at, why }, cut?, superseded? } (live.js sketch)
 *   show(), hide()      the editor put up and away
 *   scan                what is shown under the sketch, kept (sketchscan.js)
 *   partPieces()        the part's edges on this sheet, to take into it (sketchmore.js); without it that tool is not there
 *   stepped()           a step made, taken back or answered (sketchNow)
 *   keep(sketch, ops, about), editsWith(…), api   the main window's: Done keeps the steps, "Check the part" tries them
 *   done(ops), cancel(ops)   in their place, where the steps are made already: Done and Cancel wait for them, and the
 *                       editor stays, saying why, where one throws
 */
export function initSketcher(given) {
  app = { ...MAIN, ...given }
  const svg = $('#sk-sheet')
  scan = initSketchScan({ svg, host: () => app, redraw: () => draw(), say, switched: scanSwitched })
  more = initSketchMore({ now: () => s, step, say, draw, pick: pickTool, reach: reachOf, construction: () => ($('#sk-con').checked ? { construction: true } : {}), ...(app.partPieces ? { partPieces: () => app.partPieces() } : {}) })
  sizes = initSketchSizes({ now: () => s, step, say, num: (c, v) => (c.kind === 'angle' ? `${num(v)}°` : lenNum(v)) })
  // Before the sheet's own: two fingers pan and zoom it, whatever is in hand (W64).
  takeFingers(svg, { move: byFingers })
  // A finger held still is the right click, its release sets no place: Windows' browsers send theirs only once the finger is up.
  onLongPress(svg, endDrawing, () => Boolean(s?.sheet) && s.tool !== 'select')
  svg.addEventListener('pointerdown', down)
  svg.addEventListener('pointermove', move)
  svg.addEventListener('pointerup', up)
  svg.addEventListener('pointercancel', () => s && ((s.drag = null), (s.touch = false), draw()))
  svg.addEventListener('wheel', wheel, { passive: false })
  svg.addEventListener('contextmenu', (e) => (e.preventDefault(), noPlace(e), endDrawing()))
  for (const b of document.querySelectorAll('[data-sk-tool]')) b.onclick = () => pickTool(b.dataset.skTool)
  $('#sk-undo').onclick = undo
  $('#sk-redo').onclick = redo
  $('#sk-fit').onclick = () => (fitView(), draw())
  if ($('#sk-check')) $('#sk-check').onclick = check
  $('#sk-done').onclick = done
  $('#sk-cancel').onclick = leave
  $('#sk-offset').oninput = () => {
    clearTimeout(s?.cutTimer)
    if (!s) return
    // Said at once: a large scan takes seconds to cut, with the last cut's line and its share standing meanwhile.
    if (s.sheet && !s.ended) (sayCutting(Number($('#sk-offset').value) || 0), show())
    s.cutTimer = setTimeout(() => askFor({ offset: Number($('#sk-offset').value) || 0 }), CUT_SETTLE_MS)
  }
  $('#sk-side').addEventListener('click', sideClick)
  $('#sk-side').addEventListener('change', sideChange)
  $('#sk-side').addEventListener('keydown', nextOffer)
  // One stepped to and left takes it, as one typed does: the browser tells no change of a value set for it.
  $('#sk-side').addEventListener('focusout', (e) => e.target.dataset?.offered && sideChange(e))
  // Esc steps back: the drawing, then the pieces picked, then the sheet left (asked first when changed). Taken from the
  // key itself: the browser's own Esc lets a dialog refuse it only once without a click between, so a second Esc closed
  // the editor whatever "Leave the sketch…?" was answered (AUDIT-2026-11-30 U8). The cancel event stays for any other way.
  $('#sk-dlg').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !s || e.defaultPrevented) return
    e.preventDefault()
    stepBack()
  })
  $('#sk-dlg').addEventListener('cancel', (e) => {
    e.preventDefault()
    stepBack()
  })
  $('#sk-dlg').addEventListener('keydown', keys)
  new ResizeObserver(() => s && draw()).observe(svg)
}

function stepBack() {
  if (s?.ending) return
  if (s?.drawing?.length || s?.tool !== 'select') pickTool('select')
  else if (s?.picked.length) ((s.picked = []), show())
  else leave()
}

/** A key pressed while the editor is open but nothing in it has the keyboard, for a host whose editor is no dialog. */
export function sketchKey(e) {
  if (!s) return
  if (e.key !== 'Escape') return keys(e)
  e.preventDefault()
  stepBack()
}

/** The sketch open and its steps, changed: from those it was opened with; null for none. */
export const sketchNow = () => s && { sketch: s.about ? null : s.sketch, about: s.about, ops: [...s.ops], changed: JSON.stringify(s.ops) !== s.had }

/** The editor away as it is, nothing kept or taken back: what it worked in is gone. */
export const dropSketch = () => s && close()

/** Open a sketch of the part, with the steps it has been changed by already. fresh: made just now, and gone again with Cancel. had: the steps Cancel goes back to, where ops are others, kept from before (app/keptedits.js). */
export async function openSketch({ job, sketch, name, T, ops = [], first = [], about = null, fresh = false, had = ops }) {
  s = { job, sketch, name, T, about, fresh, ending: false, asked: null, ops: [...ops, ...first], had: JSON.stringify(had), replay: had !== ops, redo: [], sheet: null, cut: null, pts: [], read: [], readings: new Map(), picked: [], tool: 'select', drawing: [], drag: null, at: null, view: null, busy: true, ended: false }
  const mine = s
  $('#sk-name').textContent = name
  $('#sk-offset').value = '0'
  $('#sk-round').value = ''
  $('#sk-con').checked = false
  $('#sk-side').innerHTML = ''
  say(t('Opening the sketch…'), true)
  pickTool('select')
  app.show()
  scan.open(job)
  draw()
  try {
    await app.open((text) => s === mine && say(text, true))
    if (s !== mine) return
    // Its pieces first, then the scan's cut under them: seconds on a large scan. Steps kept from before are played with the cut, so that what is said of them stands.
    if (!s.ops.length) {
      await askFor()
      if (s !== mine || !s.sheet || s.ended) return
      s.cutting = true
      fitView()
      show()
    }
    const { view } = s
    await askFor({ offset: null })
    if (s !== mine || !s.sheet) return
    // Moved meanwhile, it stays where it was put.
    if (s.view === view) fitView()
    show()
  } catch (err) {
    if (s === mine) fail(err.message)
  }
}

/** The engine's answer to the steps as they stand; cut: the scan's with it. The latest asked for is the one shown. */
function askFor(cut = null) {
  if (!s || s.ending) return
  return (s.asked = solve(cut))
}
/** The scan is being cut, at a height or where the sketch opens: said until the cut is there. */
function sayCutting(offset) {
  s.cutting = true
  say(offset === null ? t('Cutting the scan along the sketch’s plane…') : tu('Cutting the scan at {n} mm…', { n: lenNum(offset) }), true)
}
async function solve(cut) {
  const mine = s
  const n = ++seq
  s.busy = true
  if (cut) s.wantCut = cut
  const again = s.stuck
  s.stuck = false
  if (again || s.reopening) say(t('Opening the part…'), true)
  else if (s.wantCut) sayCutting(s.wantCut.offset)
  else say(s.sheet ? null : t('Opening the sketch…'), true)
  buttons()
  let r
  try {
    // After a step that was given up, the part is opened again first; steps made meanwhile wait for the same opening.
    if (again) s.reopening = app.open()
    if (s.reopening) {
      await s.reopening.catch((err) => {
        throw Object.assign(new Error(err.message), { code: 'stuck', why: err.message })
      })
      if (s !== mine) return
      s.reopening = null
      if (n !== seq) return
    }
    const wanted = () => s === mine && n === seq
    r = await lastAnswer(() => app.solve({ job: s.job, sketch: s.sketch, about: s.about, ops: [...s.ops], seq: n, cut: s.wantCut ?? null }), wanted)
    if (!r) return stuck(t('This sketch is worked on in another window too, and your last step was passed over. Your steps are kept: try again.'))
  } catch (err) {
    if (s !== mine) return
    if (err.code === 'stuck') stuck(err.why)
    else if (n === seq) fail(err.message)
    return
  }
  if (s !== mine || n !== seq) return
  s.busy = false
  s.sheet = r.sheet
  scan.place(r.sheet.frame)
  if (r.cut) {
    s.cut = r.cut
    s.wantCut = null
    s.cutting = false
    $('#sk-offset').value = String(r.cut.offset)
    const b = boundsOf(r.sheet.pieces, r.cut.chains)
    const size = b ? Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) : 10
    s.pts = densified(r.cut.chains, Math.max(0.1, size / 600))
  }
  const kept = s.replay
  s.replay = false
  s.fight = null
  if (r.refused) {
    sizes.refused(s.ops[r.refused.at], r.refused.why)
    const out = s.ops.length - r.refused.at
    s.ops = s.ops.slice(0, r.refused.at)
    say(kept ? tn(out, 'Step {at} of those kept cannot be made any more, and is left out: {why}', 'Step {at} of those kept cannot be made any more, and the last {n} are left out: {why}', { at: r.refused.at + 1, why: r.refused.why }) : t('This cannot be done: {why}', { why: r.refused.why }))
  } else say(r.sheet.short ? t('A relation or a dimension holds it: it did not go all the way. Let go of that first.') : (s.after ?? null))
  s.after = null
  reread()
  s.picked = s.picked.filter((x) => piece(x.piece))
  show()
}

function reread() {
  // What of the cut is this sketch's: what lay by it as it was opened.
  s.opened ??= s.sheet.pieces
  if (s.minePts !== s.pts) {
    s.minePts = s.pts
    s.mine = readCut(s.pts, s.opened)
  }
  s.read = readCut(s.pts, s.sheet.pieces)
  s.readings = pieceReadings(s.read)
  s.runs = cutRuns(s.pts, s.read, s.T, s.mine)
  sizes.read()
}

/** A step on the sketch. */
function step(op) {
  if (!s || s.ended || s.ending) return
  s.ops.push(op)
  s.redo = []
  askFor()
}

function undo() {
  if (!s?.ops.length || s.ended || s.ending) return
  s.redo.push(s.ops.pop())
  askFor()
}

function redo() {
  if (!s?.redo.length || s.ended || s.ending) return
  s.ops.push(s.redo.pop())
  askFor()
}

const piece = (id) => s?.sheet?.pieces.find((e) => e.id === id)

// ---- The view ---------------------------------------------------------------

const box = () => $('#sk-sheet').getBoundingClientRect()

function fitView() {
  const r = box()
  const b = boundsOf(s.sheet?.pieces ?? [], s.cut?.chains ?? [])
  if (!b || !r.width) return
  const w = Math.max(b.max[0] - b.min[0], 1)
  const h = Math.max(b.max[1] - b.min[1], 1)
  s.view = { c: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2], k: Math.min(r.width / (w * 1.15), r.height / (h * 1.15)) }
}

/** Where the pointer is, px from the sheet's middle. */
function fromMiddle(e) {
  const r = box()
  return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]
}

/** A pointer's place on the sheet, mm; null where the sheet is turned too flat for one. */
const toSheet = (e) => onSheet(s.view, ...fromMiddle(e))

/** The scan shown under the sheet, or no more: the sheet is turned only over it. */
function scanSwitched(on) {
  if (!s) return
  if (!on && s.view?.turn) fitView()
  if (!on && s.tool === 'take') pickTool('select')
  else hint()
}

function wheel(e) {
  if (!s?.view) return
  e.preventDefault()
  const k = Math.min(2000, Math.max(0.05, s.view.k * Math.exp(-e.deltaY * 0.0015)))
  s.view = zoomed(s.view, k, ...fromMiddle(e))
  draw()
}

/** Two fingers: the sheet panned with them, and zoomed about the place between; over the scan three turn it, as the view's (navmouse.js). */
function byFingers({ by, zoom, at, count }) {
  if (!s?.view) return
  if (count > 2) {
    if (scan.on()) s.view = turned(s.view, ...by)
  } else {
    s.view = panned(s.view, ...by)
    if (zoom !== 1) s.view = zoomed(s.view, Math.min(2000, Math.max(0.05, s.view.k * zoom)), ...fromMiddle({ clientX: at[0], clientY: at[1] }))
  }
  draw()
}

/** A finger held still is the right click: its release sets no place. */
function noPlace(e) {
  // Asked for as the finger is up already, there is nothing to keep from it.
  if (s?.touch) s.drag = { pan: true, x: e.clientX, y: e.clientY, last: [e.clientX, e.clientY] }
}

// ---- The pointer --------------------------------------------------------------

/** How near counts as on it, mm on the sheet. */
const reachOf = (e) => (e.pointerType === 'touch' ? GRAB_FINGER : GRAB) / s.view.k

/** What lies under a place: an anchor first, then a piece; only what can be held. */
function under(p, e) {
  const reach = reachOf(e)
  const a = nearestAnchor(s.sheet.pieces, p, reach)
  if (a) return { piece: a.piece, at: piece(a.piece).kind === 'point' ? undefined : a.at }
  const id = nearestPiece(s.sheet.pieces, p, reach)
  return id === null ? null : { piece: id }
}

/** A place drawn at or dragged to: on an anchor near it, unless Alt is held. */
function snapped(p, e, skip) {
  if (e.altKey) return { p }
  const a = nearestAnchor(s.sheet.pieces, p, GRAB / s.view.k, skip)
  return a ? { p: [...a.p], on: { entity: a.piece, at: a.at } } : { p }
}

function down(e) {
  if (!s?.sheet || !s.view) return
  $('#sk-sheet').setPointerCapture(e.pointerId)
  s.touch = e.pointerType === 'touch'
  const p = toSheet(e)
  // A finger sends no move before it touches: what it draws is shown from here on.
  if (p) s.at = p
  if (e.button === 1 || e.button === 2 || s.ended || !p) {
    s.drag = { pan: true, look: scan.on(), x: e.clientX, y: e.clientY, last: [e.clientX, e.clientY] }
    return
  }
  // A pen's eraser end: Trim, whatever is in hand.
  if (isEraser(e)) return void (s.drag = { erase: true })
  if (more.strokes(s.tool)) return void (s.drag = { stroke: [p] })
  if (s.tool !== 'select') return
  const hit = under(p, e)
  if (!hit && e.shiftKey) return void (s.drag = { window: p, from: p, x: e.clientX, y: e.clientY })
  s.drag = { hit, from: p, x: e.clientX, y: e.clientY, last: [e.clientX, e.clientY], pan: !hit, moved: false, shift: e.shiftKey }
}

function move(e) {
  if (!s?.view) return
  const p = toSheet(e)
  if (p) s.at = p
  if (!s.drag) {
    if (s.drawing.length || more.follows(s.tool)) draw()
    return
  }
  const d = s.drag
  if (d.erase) return
  if (d.stroke) {
    if (p && dist(p, d.stroke.at(-1)) > 2 / s.view.k) d.stroke.push(p)
    return draw()
  }
  if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_FROM) return
  d.moved = true
  if (d.window) {
    if (p) d.window = p
  } else if (d.pan) moveView(d, e)
  else if (p) drag(d, p, e)
  draw()
}

/** The view moved by a drag; over the scan it is turned or zoomed too, by the mouse style chosen. */
function moveView(d, e) {
  const [dx, dy] = [e.clientX - d.last[0], e.clientY - d.last[1]]
  d.last = [e.clientX, e.clientY]
  const what = (d.look && scan.on() && scan.action(e)) || 'pan'
  if (what === 'turn') s.view = turned(s.view, dx, dy)
  else if (what === 'zoom') s.view = zoomed(s.view, Math.min(2000, Math.max(0.05, s.view.k * Math.exp(-dy * 0.005))))
  else s.view = panned(s.view, dx, dy)
}

/** The pieces as a drag leaves them, roughly: the engine solves when it is let go. */
function drag(d, p, e) {
  const held = piece(d.hit.piece)
  if (!held || held.projected || held.fixed) return
  d.shown = new Map()
  if (d.hit.at || held.kind === 'point') {
    const at = d.hit.at ?? 'center'
    const with_ = joined(s.sheet.relations, held.id, at)
    d.to = snapped(p, e, (id, a) => with_.some((x) => x.entity === id && x.at === a) || id === held.id)
    for (const x of with_) {
      const of = d.shown.get(x.entity) ?? piece(x.entity)
      if (of) d.shown.set(x.entity, movedPiece(of, x.at, d.to.p))
    }
    d.set = movedPiece(held, at, d.to.p)
    return
  }
  if (held.kind === 'circle' || held.kind === 'arc') {
    if (held.kind === 'circle') d.set = { ...held, r: Math.max(0.01, dist(held.c, p)) }
    else d.set = carried(held, [p[0] - d.from[0], p[1] - d.from[1]])
    d.shown.set(held.id, d.set)
    return
  }
  const by = [p[0] - d.from[0], p[1] - d.from[1]]
  d.set = carried(held, by)
  for (const a of anchorsOf(held))
    for (const x of joined(s.sheet.relations, held.id, a.at)) {
      if (x.entity === held.id) continue
      const of = d.shown.get(x.entity) ?? piece(x.entity)
      if (of) d.shown.set(x.entity, movedPiece(of, x.at, [a.p[0] + by[0], a.p[1] + by[1]]))
    }
  d.shown.set(held.id, d.set)
}

function up(e) {
  if (!s?.view) return
  const d = s.drag
  s.drag = null
  s.touch = false
  const p = toSheet(e)
  if (d?.erase) return p && trimAt(p, e)
  if (d?.stroke) return more.stroke(d.stroke, reachOf(e)), draw()
  if (d?.window) return d.moved ? pickWindow(d.from, d.window) : draw()
  if (s.tool !== 'select' && !d?.pan) return p && place(p, e)
  if (!d) return
  if (!d.moved) {
    if (d.pan && d.hit === undefined) return
    if (!d.hit?.at && p && sizes.clicked(p, reachOf(e))) return
    pick(d.hit, d.shift)
    return
  }
  if (d.pan || !d.set) return draw()
  const held = piece(d.hit.piece)
  const at = d.hit.at
  // One end only, its piece's other where it is; a centre carries the piece.
  const set = at && held.kind !== 'point' && held.kind !== 'circle' && at !== 'center' ? { [at]: d.to.p } : held.kind === 'arc' ? { c: d.set.c } : setOf(d.set)
  const op = { set: { [held.id]: set } }
  if (d.to?.on) op.add = { constraints: [{ kind: 'coincident', p: { entity: held.id, at: at ?? 'center' }, q: d.to.on }], infer: false }
  // Drawn where it was let go until the engine says where it came to.
  for (const [id, shown] of d.shown) Object.assign(piece(id), shown)
  step(op)
  draw()
}

function pick(hit, also) {
  if (!hit) s.picked = also ? s.picked : []
  else {
    const same = (x) => x.piece === hit.piece && x.at === hit.at
    s.picked = also ? (s.picked.some(same) ? s.picked.filter((x) => !same(x)) : [...s.picked, hit]) : [hit]
  }
  show()
}

/** Every piece that lies whole in a window drawn, picked besides what is. */
function pickWindow(a, b) {
  const [lo, hi] = [0, 1].map((i) => [0, 1].map((k) => (i ? Math.max : Math.min)(a[k], b[k])))
  const inside = s.sheet.pieces.filter((e) => {
    const at = boundsOf([e])
    return at && [0, 1].every((k) => at.min[k] >= lo[k] && at.max[k] <= hi[k])
  })
  pickAlso(inside)
}
function pickAlso(pieces) {
  s.picked = [...s.picked, ...pieces.filter((e) => !s.picked.some((x) => x.piece === e.id && !x.at)).map((e) => ({ piece: e.id }))]
  show()
}

function stopDrawing() {
  if (!s) return
  s.drawing = []
  draw()
}

/** The right click: a curve is ended there, anything else begun is let go. */
const endDrawing = () => (s?.tool === 'spline' ? endCurve() : stopDrawing())

function pickTool(tool) {
  if (!s || (s.sheet && !more.ready(tool))) return
  s.tool = tool
  s.drawing = []
  for (const b of document.querySelectorAll('[data-sk-tool]')) b.setAttribute('aria-pressed', String(b.dataset.skTool === tool))
  hint()
  more.taken(tool)
  $('#sk-sheet').classList.toggle('sk-drawing', tool !== 'select')
  draw()
}

/** What the tool in hand does, and over the scan how the sheet is turned. */
function hint() {
  const words = [t(TOOLS[s.tool]?.[1] ?? more.words(s.tool)), ...(scan.on() ? [scan.turnWords()] : [])].join(' ')
  $('#sk-hint').textContent = words
  // The line is cut where it is too long.
  $('#sk-hint').title = scan.on() ? words : ''
}

/** What is drawn, as construction where that is ticked: part of no outline, an axis or a line to mirror about. */
function asDrawn(a) {
  if (!$('#sk-con').checked) return a
  return Object.fromEntries(Object.entries(a).map(([k, list]) => [k, k === 'constraints' ? list : list.map((x) => ({ ...x, construction: true }))]))
}

/** The stretch of a piece there taken away, up to where others cross it. */
function trimAt(p, e) {
  const id = s.sheet ? nearestPiece(s.sheet.pieces, p, reachOf(e)) : null
  if (id !== null) step({ trim: [{ piece: id, at: p }] })
}

/** A click with a drawing tool. */
function place(p, e) {
  if (!s.sheet) return
  if (s.tool === 'trim') return trimAt(p, e)
  if (s.tool === 'take') {
    const on = scan.under(s.view, fromMiddle(e))
    if (on) step({ add: { entities: [{ kind: 'point', p: on, construction: true }], infer: false } })
    else say(t('There is no scan there.'))
    return
  }
  const at = snapped(p, e)
  if (more.has(s.tool)) return more.place(at, p, e)
  s.drawing.push(at)
  const d = s.drawing.map((x) => x.p)
  const add = (a) => step({ add: asDrawn(a) })
  // What an end was put on: joined to it, by name, whatever else the engine infers.
  const draw1 = (e1) => add(drawnOn(e1, s.drawing, s.sheet, s.ops, s.busy))
  if (s.tool === 'line' && d.length === 2) {
    if (dist(d[0], d[1]) > 1e-6) draw1({ kind: 'line', a: d[0], b: d[1] })
    // The next one goes on from here, until Esc.
    s.drawing = [{ p: d[1] }]
  } else if (s.tool === 'rectangle' && d.length === 2) {
    if (Math.abs(d[0][0] - d[1][0]) > 1e-6 && Math.abs(d[0][1] - d[1][1]) > 1e-6) add(rectangleOn(s.drawing, s.sheet, s.ops, s.busy))
    s.drawing = []
  } else if (s.tool === 'circle' && d.length === 2) {
    if (dist(d[0], d[1]) > 1e-6) draw1({ kind: 'circle', c: d[0], r: dist(d[0], d[1]) })
    s.drawing = []
  } else if (s.tool === 'arc' && d.length === 3) {
    const a = arcThrough(d[0], d[1], d[2])
    if (a) draw1({ kind: 'arc', ...a })
    else say(t('Those three points lie along a line.'))
    s.drawing = []
  } else if (s.tool === 'spline' && d.length > 3 && dist(d[0], d.at(-1)) < GRAB / s.view.k) return endCurve(true)
  draw()
}

/** A curve drawn point by point, ended: closed where its first point was clicked again. Points on each other are one. */
function endCurve(closed = false) {
  if (!s) return
  const clicked = s.drawing
  const pts = clicked.map((x) => x.p).filter((p, i, all) => !i || dist(p, all[i - 1]) > 1e-6)
  if (closed) pts.pop()
  s.drawing = []
  if (pts.length > 2) step({ add: asDrawn(drawnOn({ kind: 'spline', pts, ...(closed ? { closed: true } : {}) }, clicked, s.sheet, s.ops, s.busy)) })
  else if (pts.length) say(t('A curve runs through three points or more.'))
  draw()
}

function keys(e) {
  if (!s || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  if (ctrl && k === 'z') e.shiftKey ? redo() : undo()
  else if (ctrl && k === 'y') redo()
  else if (ctrl && k === 'a' && s.sheet) pickAlso(s.sheet.pieces)
  else if (ctrl || e.altKey) return
  else if (k === 'delete' || k === 'backspace') takeOut()
  else if (k === 'enter' && s.tool === 'spline' && s.drawing.length) endCurve()
  else if ('lrcaut'.includes(k) && k.length === 1) pickTool({ l: 'line', r: 'rectangle', c: 'circle', a: 'arc', u: 'spline', t: 'trim' }[k])
  else if (k === 's' || k === 'v') pickTool('select')
  else if (k === 'p' && scan.on()) pickTool('take')
  else if (k === 'f') (fitView(), draw())
  else if (s.sheet && !s.ended && more.byKey(k)) pickTool(more.byKey(k))
  else return
  e.preventDefault()
  // The app's own keys and the 3D view's are not for what is typed here.
  e.stopPropagation()
}

function takeOut() {
  const ids = [...new Set(s.picked.map((x) => x.piece))]
  if (!ids.length) return
  s.picked = []
  step({ remove: { pieces: ids } })
}

// ---- Drawing --------------------------------------------------------------------

function draw() {
  if (!s) return
  const svg = $('#sk-sheet')
  const r = box()
  if (!s.view || !r.width) return void (svg.innerHTML = '')
  scan.draw(s.view, r)
  const { c, k } = s.view
  svg.setAttribute('viewBox', `${c[0] - r.width / 2 / k} ${-c[1] - r.height / 2 / k} ${r.width / k} ${r.height / k}`)
  const px = (n) => n / k
  const poly = (runs) => runs.filter((x) => x.length > 1).map((x) => `M${x.map(([u, v]) => `${u} ${-v}`).join('L')}`).join('')
  const picked = new Set(s.picked.filter((x) => !x.at).map((x) => x.piece))
  const loose = new Set(s.sheet?.loose ?? [])
  const shown = (e) => s.drag?.shown?.get(e.id) ?? e
  const pieces = (s.sheet?.pieces ?? []).map(shown)
  const cls = (e) => ['sk-piece', e.construction ? 'sk-con' : '', e.projected ? 'sk-proj' : (sizes.colour(e) ?? (e.fitted ? 'sk-fitted' : loose.has(e.id) ? 'sk-loose' : '')), picked.has(e.id) ? 'sk-picked' : ''].join(' ')
  const grid = gridPath(c, k, r)
  const anchors = pieces.flatMap((e) => anchorsOf(e).map((a) => ({ ...a, id: e.id, kind: e.kind })))
  const isPicked = (a) => s.picked.some((x) => x.piece === a.id && (x.at === a.at || (a.kind === 'point' && !x.at)))
  const labels = (s.sheet?.relations ?? []).flatMap((rel) => {
    const value = rel.value
    if (value === undefined) return []
    const at = labelAt(rel, pieces)
    return at ? [`<text x="${at[0]}" y="${-at[1] - px(5)}" font-size="${px(12)}" class="sk-dim${rel.expr ? ' sk-driven' : ''}">${assumedSign(rel)}${esc(dimWords(rel))}</text>`] : []
  })
  const marks = relationMarks(pieces, px)
  const turn = sheetMatrix(s.view)
  svg.innerHTML = [
    turn ? `<g transform="${turn}"><rect class="sk-leaf" x="${c[0] - r.width / 2 / k}" y="${-c[1] - r.height / 2 / k}" width="${r.width / k}" height="${r.height / k}"/>` : '',
    `<path class="sk-grid" d="${grid}"/>`,
    `<path class="sk-axis" d="M${-px(14)} 0H${px(14)}M0 ${-px(14)}V${px(14)}"/>`,
    s.runs ? `<path class="sk-far" d="${poly(s.runs.far)}"/><path class="sk-off" d="${poly(s.runs.off)}"/><path class="sk-within" d="${poly(s.runs.within)}"/>` : '',
    ...pieces.map((e) => `<path class="${cls(e)}" d="${pathOf(e)}"/>`),
    ...anchors.map((a) => `<circle class="sk-anchor${isPicked(a) ? ' sk-picked' : ''}${a.at === 'center' ? ' sk-centre' : ''}" cx="${a.p[0]}" cy="${-a.p[1]}" r="${px(isPicked(a) ? 5 : 3.2)}"/>`),
    ...marks,
    ...labels,
    ...(s.drag || s.tool !== 'select' ? [] : sizes.marks(pieces, px)),
    drawingPath(px),
    turn ? '</g>' : '',
  ].join('')
}

const DIM_SIGN = { radius: 'R', diameter: 'Ø' }
const num = (v) => String(Math.round(v * 1000) / 1000)
/** A length on the sheet as it reads, in the unit chosen (lengths.js). */
const lenNum = (v) => (inches() ? len(v) : num(v))
const dimWords = (c) => `${DIM_SIGN[c.kind] ?? ''}${c.kind === 'angle' ? num(c.value) : lenNum(c.value)}${c.kind === 'angle' ? '°' : ''}`

/** ≈ before a number that was chosen rather than measured (sketchsizes.js). */
const assumedSign = (c) => (['round', 'standard'].includes(sizes.chosenOf(c)?.how) ? '≈ ' : '')

/** The relations that are drawn: a letter beside the piece, as CAD marks them. */
function relationMarks(pieces, px) {
  const SIGN = { horizontal: 'H', vertical: 'V', parallel: '∥', perpendicular: '⟂', tangent: 'T', equal: '=', concentric: '◎', collinear: '—', symmetric: '⇄' }
  const on = new Map()
  for (const c of s.sheet?.relations ?? []) {
    if (!SIGN[c.kind]) continue
    for (const id of new Set(relationPieces(c))) on.set(id, `${on.get(id) ?? ''}${SIGN[c.kind]}`)
  }
  return [...on].flatMap(([id, signs]) => {
    const e = pieces.find((x) => x.id === id)
    const a = e && anchorsOf(e)
    if (!a?.length) return []
    const m = e.kind === 'arc' || e.kind === 'circle' ? [e.c[0] + e.r * Math.cos((e.start ?? 0) + (e.sweep ?? 1.2) / 2), e.c[1] + e.r * Math.sin((e.start ?? 0) + (e.sweep ?? 1.2) / 2)] : [(a[0].p[0] + a.at(-1).p[0]) / 2, (a[0].p[1] + a.at(-1).p[1]) / 2]
    return [`<text class="sk-rel" x="${m[0] + px(4)}" y="${-m[1] + px(13)}" font-size="${px(10)}">${[...new Set(signs)].join('')}</text>`]
  })
}

function gridPath(c, k, r) {
  // A line every 1, 2 or 5 × 10ⁿ mm (or in), 40 px apart or so.
  const one = inches() ? MM_PER_INCH : 1
  const raw = 40 / k / one
  const p = 10 ** Math.floor(Math.log10(raw))
  const each = [1, 2, 5, 10].map((x) => x * p).find((x) => x >= raw)
  const g = each * one
  const [x0, x1] = [c[0] - r.width / 2 / k, c[0] + r.width / 2 / k]
  const [y0, y1] = [-c[1] - r.height / 2 / k, -c[1] + r.height / 2 / k]
  let d = ''
  for (let x = Math.ceil(x0 / g) * g; x <= x1; x += g) d += `M${x} ${y0}V${y1}`
  for (let y = Math.ceil(y0 / g) * g; y <= y1; y += g) d += `M${x0} ${y}H${x1}`
  $('#sk-grid').textContent = tu('Grid {n} mm', { n: num(each) })
  return d
}

/** What is being drawn, up to the pointer. */
function drawingPath(px) {
  if (s.drag?.window && s.drag.moved) {
    const [a, b] = [s.drag.from, s.drag.window]
    return `<path class="sk-new" d="M${a[0]} ${-a[1]}H${b[0]}V${-b[1]}H${a[0]}Z"/>`
  }
  if (more.has(s.tool)) return more.drawing(px)
  if (!s.drawing.length || !s.at) return ''
  const d = s.drawing.map((x) => x.p)
  const at = s.at
  const e = (x) => `<path class="sk-new" d="${pathOf(x)}"/>`
  const dots = d.map((p) => `<circle class="sk-anchor sk-picked" cx="${p[0]}" cy="${-p[1]}" r="${px(4)}"/>`).join('')
  if (s.tool === 'line') return e({ kind: 'line', a: d[0], b: at }) + dots
  if (s.tool === 'circle') return e({ kind: 'circle', c: d[0], r: dist(d[0], at) }) + dots
  if (s.tool === 'rectangle') return `<path class="sk-new" d="M${d[0][0]} ${-d[0][1]}H${at[0]}V${-at[1]}H${d[0][0]}Z"/>${dots}`
  if (s.tool === 'spline') return e({ kind: 'spline', pts: [...d, at] }) + dots
  if (s.tool === 'arc') {
    const a = d.length === 2 ? arcThrough(d[0], d[1], at) : null
    return (a ? e({ kind: 'arc', ...a }) : e({ kind: 'line', a: d[0], b: at })) + dots
  }
  return dots
}

// ---- Beside the sheet -------------------------------------------------------------

function buttons() {
  if (!s) return
  app.stepped?.()
  const over = s.ended || s.ending
  $('#sk-undo').disabled = !s.ops.length || over
  $('#sk-redo').disabled = !s.redo.length || over
  if ($('#sk-check')) $('#sk-check').disabled = s.busy || over || Boolean(s.stuck)
  // Where Done is made of steps in the engine, there have to be some answers first.
  $('#sk-done').disabled = s.ending || Boolean(app.done && (!s.sheet || s.ended))
  $('#sk-cancel').disabled = s.ending
  for (const b of document.querySelectorAll('[data-sk-tool]')) b.disabled = over || !s.sheet
}

const pieceWords = (e) => {
  if (!e) return ''
  if (e.kind === 'line') return tu('Line, {l} mm', { l: lenNum(dist(e.a, e.b)) })
  if (e.kind === 'arc') return tu('Arc, R{r} mm', { r: lenNum(e.r) })
  if (e.kind === 'circle') return tu('Circle, Ø{d} mm', { d: lenNum(2 * e.r) })
  return t(PIECE_WORDS[e.kind])
}
const AT_WORDS = { a: mark('start'), b: mark('end'), center: mark('centre') }

function show() {
  if (!s) return
  buttons()
  draw()
  if (!s.sheet) return
  const sheet = s.sheet
  const only = new Set(s.picked.map((x) => x.piece))
  const { n, within } = cutShare(s.read, s.mine, s.T)
  const facts = [
    s.cutting ? t('The scan is being cut here…') : n ? tu('{pct} % of the scan’s cut here is within ±{T} mm of the sketch.', { pct: num(Math.round((1000 * within) / n) / 10), T: lenAsIs(s.T) }) : (s.about || s.fresh) && s.cut?.chains?.length ? '' : t('The scan is not cut here: change the height of the cut.'),
    tn(sheet.regions, '{n} closed region.', '{n} closed regions.'),
    sheet.open ? tn(sheet.open, 'The outline is open at {n} place.', 'The outline is open at {n} places.') : '',
    !s.held && sheet.loose?.length ? tn(sheet.loose.length, '{n} piece can still move.', '{n} pieces can still move.') : '',
  ].filter(Boolean)
  const pickedRows = s.picked.map((x) => {
    const e = piece(x.piece)
    const r = s.readings.get(x.piece)
    const where = x.at ? ` · ${AT_WORDS[x.at] ? t(AT_WORDS[x.at]) : x.at}` : ''
    const p = x.at ? anchorAt(e, x.at) : null
    return `<li><b>${esc(pieceWords(e))}</b>${esc(where)}${p ? ` <span class="dim">(${lenNum(p[0])}, ${lenNum(p[1])})</span>` : ''}<div class="dim small">${esc([e.projected ? t('taken from the part') : e.fitted ? t('fitted to {n} points of the scan', { n: e.fitted }) : t('drawn'), r ? tu('cut {rms} mm off, {max} at most', { rms: lenNum(r.rms), max: lenNum(r.max) }) : ''].filter(Boolean).join(' · '))}</div></li>`
  })
  const can = relationsFor(s.picked, sheet.pieces, sheet.relations)
  const one = s.picked.length === 1 && !s.picked[0].at ? piece(s.picked[0].piece) : null
  const twoLines = s.picked.length === 2 && s.picked.every((x) => !x.at && ['line', 'arc'].includes(piece(x.piece)?.kind))
  const free = [...only].map(piece).filter((x) => x && !x.projected && x.kind !== 'point')
  const acts = [
    ...can.map((c, i) => `<button type="button" class="small" data-sk-rel="${i}">${esc(t(RELATION_WORDS[c.kind]))}</button>`),
    ...(twoLines ? [`<button type="button" class="small" data-sk-act="round">${esc(t('Round the corner'))}</button>`] : []),
    ...(twoLines && s.picked.every((x) => piece(x.piece).kind === 'line') ? [`<button type="button" class="small" data-sk-act="chamfer">${esc(t('Chamfer the corner'))}</button>`] : []),
    ...(one && ['line', 'arc', 'circle'].includes(one.kind) && !one.projected ? [`<button type="button" class="small" data-sk-act="fit" title="${esc(t('Put it where the scan’s cut lies'))}">${esc(t('Fit to the scan'))}</button>`] : []),
    ...(free.length ? [`<button type="button" class="small" data-sk-act="construction" title="${esc(t('A construction piece is part of no outline: an axis, a line to mirror about'))}">${esc(free.every((x) => x.construction) ? t('Make it an outline') : t('Make it construction'))}</button>`] : []),
    ...(only.size ? [`<button type="button" class="small danger" data-sk-act="remove">${esc(t('Take out'))}</button>`] : []),
  ]
  // Joined ends are the outline: listed where a piece is picked only.
  const rels = sheet.relations.filter((c) => (only.size ? relationPieces(c).some((id) => only.has(id)) : c.kind !== 'coincident')).sort((a, b) => (b.value !== undefined) - (a.value !== undefined))
  const joins = only.size ? 0 : sheet.relations.length - rels.length
  const relRow = (c) => {
    const words = t(RELATION_WORDS[c.kind === 'distance' && c.axis ? `distance${c.axis.toUpperCase()}` : c.kind] ?? c.kind)
    const val = c.value === undefined ? '' : c.expr ? `<span class="dim">= ${esc(c.expr)}</span> ${c.kind === 'angle' ? num(c.value) : lenNum(c.value)}` : `<input type="number" step="any" class="num" ${c.kind === 'angle' ? '' : 'data-mm '}data-sk-dim="${c.id}" value="${num(c.value)}" aria-label="${esc(words)}"> ${c.kind === 'angle' ? '°' : unitWord()}`
    const was = sizes.chosenOf(c)
    const assumed = was && was.how !== 'measured' ? ` <span class="dim small" title="${esc(c.value === undefined ? t('Taken to be so: the scan cannot tell it from that') : t('Assumed: the scan reads {n}', { n: c.kind === 'angle' ? `${num(was.was)}°` : lenNum(was.was) }))}">≈</span>` : ''
    return `<li><button type="button" class="link" data-sk-on="${c.id}" title="${esc(t('Show what it holds'))}">${esc(words)}</button>${assumed}<span class="fval">${val}<button type="button" class="link" data-sk-gone="${c.id}" aria-label="${esc(t('Let go'))}" title="${esc(t('Let go'))}">✕</button></span>${sizes.offerRow(c)}</li>`
  }
  $('#sk-side').innerHTML = `<p class="small">${facts.map(esc).join(' ')}</p>
    ${sizes.panel()}
    ${pickedRows.length ? `<ul class="sk-sel">${pickedRows.join('')}</ul>` : `<p class="dim small">${esc(t('Pick a piece, or two, to see what they can be held by.'))}</p>`}
    ${acts.length ? `<div class="sk-acts">${acts.join('')}</div>` : ''}
    <h3>${esc(only.size ? t('Held by') : t('Relations and dimensions'))}</h3>
    ${rels.length ? `<ul class="sk-rels">${rels.map(relRow).join('')}</ul>` : `<p class="dim small">${esc(t('Nothing.'))}</p>`}
    ${joins ? `<p class="dim small">${esc(tn(joins, 'And {n} joined end.', 'And {n} joined ends.'))}</p>` : ''}`
  s.can = can
}

function sideClick(e) {
  const b = e.target.closest('button')
  if (!b || !s || s.ended) return
  if (sizes.press(b)) return
  if (b.dataset.skOn !== undefined) {
    const c = s.sheet.relations.find((x) => x.id === Number(b.dataset.skOn))
    if (c) s.picked = [...new Set(relationPieces(c))].map((id) => ({ piece: id }))
    show()
  } else if (b.dataset.skRel !== undefined) {
    const c = s.can[Number(b.dataset.skRel)]
    if (!c) return
    if (c.dimension) c.constraints = c.constraints.map((x) => ({ ...x, value: round3(measured(x, s.sheet.pieces)) })).filter((x) => x.value !== null)
    if (c.constraints.length) step({ add: { constraints: c.constraints, infer: false } })
  } else if (b.dataset.skGone !== undefined) step({ remove: { constraints: [Number(b.dataset.skGone)] } })
  else if (b.dataset.skAct === 'remove') takeOut()
  else if (b.dataset.skAct === 'construction') {
    const op = constructionStep([...new Set(s.picked.map((x) => x.piece))].map(piece))
    s.picked = []
    if (op) step(op)
  } else if (b.dataset.skAct === 'fit') {
    const e1 = piece(s.picked[0].piece)
    const set = fitToCut(e1, s.pts, readCut(s.pts, s.sheet.pieces, FIT_MM))
    if (set) step({ set: { [e1.id]: set } })
    else say(t('Too little of the scan’s cut lies by it.'))
  } else if (b.dataset.skAct === 'chamfer') {
    const [a, c] = s.picked.map((x) => x.piece)
    const op = chamferStep(a, c, more.chamferSize(), s.sheet, s.ops, s.busy)
    if (op.why) say(t(op.why))
    else step(op)
  } else if (b.dataset.skAct === 'round') {
    const [a, c] = s.picked.map((x) => x.piece)
    step(roundStep(a, c, { pieces: s.sheet.pieces, relations: s.sheet.relations, radius: roundSize() }))
  }
}

const round3 = (v) => (v === null ? null : Math.round(v * 1000) / 1000)
/** The size of a round drawn: typed beside the tools; without one the scan's. */
const roundSize = () => {
  const v = Number($('#sk-round').value)
  return v > 0 ? v : null
}

/** Tab in a dimension's field steps through what it could be: as measured, round, standard; once round it is Tab again. */
function nextOffer(e) {
  const id = e.target.dataset?.skDim
  if (e.key === 'Enter' && e.target.dataset?.offered) return void (e.preventDefault(), sideChange(e))
  if (e.key !== 'Tab' || e.shiftKey || id === undefined || !s || s.ended) return
  const c = s.sheet.relations.find((x) => x.id === Number(id))
  const o = c && sizes.next(c, Number(e.target.value))
  if (!o) {
    // Round once: it is as it was, and Tab goes on.
    if (c && e.target.dataset.offered) e.target.value = num(c.value)
    return
  }
  e.preventDefault()
  e.target.value = num(o.v)
  e.target.dataset.offered = '1'
  e.target.select?.()
  say(o.how === 'standard' ? t('Standard: {what}', { what: o.label }) : o.how === 'round' ? t('Round. Enter takes it.') : t('As measured. Enter takes it.'))
}

function sideChange(e) {
  const id = e.target.dataset?.skDim
  if (id === undefined || !s || s.ended) return
  delete e.target.dataset.offered
  const c = s.sheet.relations.find((x) => x.id === Number(id))
  if (c && Math.abs(Number(e.target.value) - c.value) < 5e-4) return
  const v = Number(e.target.value)
  if (!c || !(v > 0) || (c.kind === 'angle' && v >= 180)) return void show()
  const o = sizes.offers(c).find((x) => Math.abs(x.v - v) < 5e-4)
  if (o) sizes.take(c, o)
  else step(dimensionStep(c, v))
}

// ---- The end --------------------------------------------------------------------------

function say(text, busy = false) {
  $('#sk-say').textContent = saySizes(text)
  $('#sk-busy').hidden = !busy
  if ($('#sk-again')) $('#sk-again').hidden = !s?.stuck
}

/** A step the engine never answered (server steplimit.js), or an engine that did not come back after one: the steps stay, to be tried again. */
function stuck(why = null) {
  s.stuck = true
  s.reopening = null
  s.busy = false
  let again = $('#sk-again')
  if (!again) {
    again = document.createElement('button')
    again.type = 'button'
    again.id = 'sk-again'
    again.className = 'link'
    again.style.whiteSpace = 'nowrap'
    again.onclick = async () => {
      await askFor()
      if (s?.sheet && !s.view) (fitView(), show())
    }
    $('#sk-say').after(' ', again)
  }
  again.textContent = t('Try again')
  say(why ?? t('The engine stopped answering, so this step was given up. Your steps are kept: try again, and the engine starts afresh.'))
  buttons()
}

/** The live view gone (another part took the engine): the steps stay, to be kept or left. */
function fail(why) {
  s.ended = true
  s.busy = false
  say(why)
  buttons()
}

/** The whole part with the sketch as it stands, against the scan. */
async function check() {
  const mine = s
  s.busy = true
  buttons()
  say(t('Rebuilding…'), true)
  try {
    const r = await liveFit(app.editsWith(s.sketch, s.ops, s.about))
    if (s !== mine) return
    s.busy = false
    const pct = (x) => (x?.withinT == null ? '?' : x.withinT)
    say(
      r.error
        ? t('This change cannot be made: {why}', { why: r.error })
        : !r.solid
          ? t('After this change the part is no closed solid.')
          : tu('{before} % → {after} % of the scan within ±{T} mm.', { before: pct(r.before), after: pct(r.after), T: lenAsIs(s.T) }),
    )
    buttons()
  } catch (err) {
    if (s === mine) fail(err.message)
  }
}

async function done() {
  if (!s || s.ending) return
  app.chosen?.(s.sketch, sizes.chosenNow())
  if (!app.done) {
    app.keep(s.sketch, s.ops, s.about)
    return close()
  }
  // The last step may be refused yet: said, and the editor stays.
  const mine = s
  const n = s.ops.length
  // Given up, they are made first.
  if (s.stuck) askFor()
  await s.asked
  if (s === mine && !s.ended && !s.stuck && s.ops.length === n) await end(app.done, t('Rebuilding…'))
}

async function leave() {
  if (!s || s.ending) return
  const mine = s
  // One fitted to the scan's cut just now is work too, though no step was made on it.
  const changed = JSON.stringify(s.ops) !== s.had || (s.fresh && s.sheet?.pieces.some((x) => !x.construction))
  if (changed && !(await app.ask(s.fresh ? t('Leave without the new sketch?') : t('Leave the sketch without its changes?'), { ok: t('Leave'), cancel: t('Go on editing') }))) return
  if (s !== mine) return
  if (!app.cancel) return close()
  await end(app.cancel, t('Taking the changes back…'))
}

/** What the host does at the end, waited for; the editor stays where it cannot. */
async function end(fn, words) {
  const mine = s
  s.ending = true
  seq++
  buttons()
  say(words, true)
  try {
    await fn([...s.ops])
  } catch (err) {
    if (s !== mine) return
    s.ending = s.busy = false
    say(err.message)
    return buttons()
  }
  if (s === mine) close()
}

function close() {
  s = null
  scan.close()
  seq++
  app.hide()
  app.closed()
}
