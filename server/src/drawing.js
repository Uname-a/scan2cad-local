// SPDX-License-Identifier: AGPL-3.0-only
// <part>_drawing.pdf and .dxf: a drawing of the part (ROADMAP.md D8) on one
// sheet, A4, or Letter where sizes are in inches. Front, top, right side
// (third angle) and one view at an angle; the box, every round hole and peg
// with how they repeat and the standard size they match, the rounds; a title
// block. Each size once, read off the STEP (drawread.js), so equal to the
// model's; one the scan hardly saw has a * and the sheet says what that is.
//
// What the views show: edges seen, solid; where two faces run into each other
// smoothly, thin; hidden ones dashed, but not in the view at an angle, nor in
// one of over 1500 edges. Where a hole lies in the part is not dimensioned:
// the DXF is at true size, to be measured in.
//
// First laid out as a list of lines and texts in sheet millimetres (sheetOf),
// y upward, each text with the room it takes, so that a test can hold them
// apart; then written as a page (svgOf, printed as the inspection PDF is) and
// as a DXF (dxfOf). What a person typed is escaped in both.

import fs from 'node:fs'
import path from 'node:path'
import { sizesIn } from '../public/lengths.js'
import { VIEWS } from './drawread.js'
import { translatorFor } from './locale.js'
import { fieldLines } from './partfields.js'
import { toRunMatrix } from './scanframe.js'
import { drawReadApart } from './scanwork.js'
import { reportBrand } from './settings.js'
import { nearestStandard } from './standards.js'

const PAPER = { mm: { w: 297, h: 210, css: '297mm 210mm', name: 'A4' }, in: { w: 279.4, h: 215.9, css: '11in 8.5in', name: 'Letter' } }
/** The scales a drawing is made at, largest first (ISO 5455). */
const SCALES = [50, 20, 10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200, 1 / 500, 1 / 1000]
/** Sheet millimetres: the margin, a text's height and a line's, the lane of a dimension, the room between views, a leader's reach. */
const MARGIN = 8
const TEXT = 2.8
const LINE = 4
const LANE = 11
const GAP = 9
const REACH = 7
/** The title block's height, its three columns' shares. */
const TITLE = 27
const COLS = [0.3, 0.4, 0.3]
/** So many sizes at most stand beside one view, those left over among the notes; so many lines of notes. */
const BESIDE = [8, 5, 3, 1, 0]
const NOTES = 4
/** The least room the view at an angle gets, sheet mm. */
const ANGLED = 45
/** Longer than this and a part's STEP is not read for a drawing: the run goes on without one, and says so. */
const LIMIT_MS = 90_000

// ---- texts, and the room they take

/** Widths of Arial's letters, thousandths of the height, rounded up; any other is taken for a wide one. */
const NARROW = { i: 230, j: 230, l: 230, "'": 200, '|': 270, '.': 280, ',': 280, ':': 280, ';': 280, '!': 290, f: 290, t: 290, I: 290, ' ': 290, '/': 290, '·': 340, '-': 340, r: 340, '(': 340, ')': 340, '*': 400, m: 850, M: 850, W: 960, w: 740, '%': 900, '@': 1020, '—': 1000, '…': 1000, '&': 680 }
export function widthOf(text, size) {
  let w = 0
  for (const c of text) w += NARROW[c] ?? (/[a-z0-9]/.test(c) ? 565 : /[A-ZØ×±°#$+=<>~?_"]/.test(c) ? 790 : c.codePointAt(0) < 0x250 ? 790 : 1050)
  return (w * size) / 1000
}
/** A text cut to a width, … at its end. */
function cut(text, size, width) {
  if (widthOf(text, size) <= width) return text
  const all = [...text]
  while (all.length && widthOf(all.join('') + '…', size) > width) all.pop()
  return all.join('').trimEnd() + '…'
}

/** The sheet being drawn: what is on it, in sheet mm. */
function paper(size) {
  const items = []
  return {
    ...size,
    items,
    line: (layer, ...p) => items.push({ layer, line: p }),
    /** at: 'start' | 'middle' | 'end'; up: read from the right, its line running upward. box: the room it takes. */
    text(x, y, text, { size: s = TEXT, at = 'start', up = false, bold = false, layer = 'SIZES' } = {}) {
      const w = widthOf(text, s) * (bold ? 1.08 : 1)
      const from = at === 'middle' ? -w / 2 : at === 'end' ? -w : 0
      const box = up ? [x - 0.75 * s, y + from, x + 0.25 * s, y + from + w] : [x + from, y - 0.25 * s, x + from + w, y + 0.75 * s]
      items.push({ layer, text, x, y, size: s, at, up, bold, box })
    },
    /** An arrow's head at (x, y), pointing along (dx, dy), of length one. */
    head: (x, y, dx, dy) => items.push({ layer: 'SIZES', head: [x, y, dx, dy] }),
  }
}

// ---- what is said

/** A number as a drawing writes it: no zeros at its end but in inches, where the places say how close it is. */
const plain = (sz) => (mm) => {
  const s = sz.num(mm, 2)
  return sz.inches ? s : s.replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '')
}

/** The standard size a hole or peg is, as the report names it (standards.js), only where the model is within T of it: its label, or null. */
function standardOf(h, standards, T) {
  const side = h.bore ? 'bore' : 'boss'
  const own = (standards ?? []).find((s) => s.side === side && Math.abs(s.built - h.d) < 0.02)
  const s = own ? own.standard : nearestStandard(h.d, side)
  // A hole straight through is no counterbore, though it has the diameter of one.
  if (h.through && s?.kind === 'counterbore') return null
  // Its own size in brackets goes: the sheet has the one beside it, in its own unit.
  return s && s.kind !== 'round' && Math.abs(s.d - h.d) <= T ? s.label.replace(/ \([^()]*Ø[^()]*\)$/, '') : null
}

/** A hole or peg in words (whole: whether it is as long as the part, which the box says), in lines: ["6 × Ø6.6 on Ø80", "through", "M6 clearance …"]. */
function holeWords(h, { t, n, standards, T, whole }) {
  const p = h.pattern
  const size = `${h.at.length > 1 ? `${h.at.length} × ` : ''}Ø${n(h.d)}`
  const how = !p ? size : p.kind === 'circular' ? t('{size} on Ø{d}', { size, d: n(p.pcd) }) : p.kind === 'grid' ? t('{size}, {a} × {b} apart', { size, a: n(p.pitch), b: n(p.pitch2) }) : t('{size}, {a} apart', { size, a: n(p.pitch) })
  const deep = h.bore ? (h.through ? t('through') : t('{d} deep', { d: n(h.depth) })) : t('{d} long', { d: n(h.depth) })
  const std = standardOf(h, standards, T)
  return [`${how}${h.inferred ? ' *' : ''}`, ...(h.along === null ? [`${deep}, ${t('at an angle')}`] : whole(h) ? [] : [deep]), ...(std ? [std] : [])]
}

/** A date as the paper's language writes it. */
function dateOf(when, lang) {
  const d = new Date(when ?? Date.now())
  if (Number.isNaN(d.getTime())) return ''
  try {
    return d.toLocaleDateString(lang === 'en' ? 'en-GB' : lang, { dateStyle: 'medium' })
  } catch {
    return d.toISOString().slice(0, 10)
  }
}
export const scaleWords = (s) => (s >= 1 ? `${Math.round(s)}:1` : `1:${Math.round(1 / s)}`)

// ---- the layout

/** One edge as the reader gives it, moved and scaled onto the sheet. */
function put(e, s, x, y) {
  if (e.line) return { line: [x + s * e.line[0], y + s * e.line[1], x + s * e.line[2], y + s * e.line[3]] }
  if (e.circle) return { circle: [x + s * e.circle[0], y + s * e.circle[1], s * e.circle[2]] }
  if (e.arc) return { arc: [x + s * e.arc[0], y + s * e.arc[1], s * e.arc[2], e.arc[3], e.arc[4]] }
  return { points: e.points.map((p) => [x + s * p[0], y + s * p[1]]) }
}
/** The room some edges take, in their own axes. */
function reachOf(edges) {
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  const add = (x, y) => {
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], y)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], y)
  }
  for (const e of edges) {
    if (e.line) add(e.line[0], e.line[1]), add(e.line[2], e.line[3])
    else if (e.points) for (const p of e.points) add(...p)
    else {
      const [x, y, r, from, to] = e.circle ?? e.arc
      if (e.circle) add(x - r, y - r), add(x + r, y + r)
      else {
        const sweep = (((to - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
        for (let i = 0; i <= 24; i++) add(x + r * Math.cos(from + (sweep * i) / 24), y + r * Math.sin(from + (sweep * i) / 24))
      }
    }
  }
  return b[0] <= b[2] ? b : null
}

/** Whether the line from a to b crosses the one from c to d. */
function cross(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

const DOT = ' · '
/** Words in lines no wider than width, by whole items; what does not fit in so many lines is counted. */
function wrap(items, width, lines, more) {
  const out = []
  let at = 0
  while (at < items.length && out.length < lines) {
    let line = cut(items[at++], TEXT, width)
    while (at < items.length && widthOf(`${line}${DOT}${items[at]}`, TEXT) <= width) line += `${DOT}${items[at++]}`
    if (out.length === lines - 1 && at < items.length) {
      const own = line.split(DOT)
      const said = () => [...own, more(items.length - at)].join(DOT)
      while (own.length && widthOf(said(), TEXT) > width) own.pop(), at--
      line = said()
      at = items.length
    }
    out.push(line)
  }
  return out
}

/**
 * The sheet: { w, h, css, scale, items }. read: drawread.js readDrawing; r: the job's result (name, fields, tolerance,
 * standards, status, finished); sizes 'mm' | 'in'; lang the paper's; company: the client's own name, or null.
 */
export function sheetOf(read, r, { sizes = 'mm', lang = 'en', company = null } = {}) {
  const own = translatorFor(lang)
  const { t, tn } = own
  const num = (x, d = 3) => (sizes === 'in' ? x.toFixed(d) : new Intl.NumberFormat(lang, { maximumFractionDigits: d, minimumFractionDigits: d, useGrouping: false }).format(x))
  const sz = sizesIn(sizes, { num })
  const n = plain(sz)
  const T = r.tolerance?.T ?? 0.1
  const p = paper(PAPER[sz.unit])
  // A round part has its diameter once, at the circle: not as the box's two sides too, nor its length again.
  const ext = [0, 1, 2].map((a) => read.box.max[a] - read.box.min[a])
  const near = (a, b) => Math.abs(a - b) < 0.02
  const disc = read.holes.find((h) => !h.bore && h.along !== null && h.at.length === 1 && [0, 1, 2].every((a) => a === h.along || near(ext[a], h.d)))
  const words = { t, n, standards: r.standards, T, whole: (h) => !h.bore && near(h.depth, ext[h.along]) }
  const sided = (a) => !disc || a === disc.along
  const inferred = read.box.inferred.some(Boolean) || read.holes.some((h) => h.inferred) || read.rounds.some((x) => x.inferred)

  // Each size where it is seen round: { view, lines, at: its place in the view's axes, r }. The rest are notes.
  const NAMES = ['front', 'top', 'side']
  const sized = { front: [], top: [], side: [] }
  const notes = []
  const roundWords = (x) => `${x.count > 1 ? `${x.count} × ` : ''}R${n(x.r)}${x.inferred ? ' *' : ''}`
  for (const h of read.holes) {
    const view = NAMES.find((v) => VIEWS[v].along === h.along)
    const lines = holeWords(h, words)
    if (view) sized[view].push({ lines, all: h.at.map((q) => [q[VIEWS[view].u], q[VIEWS[view].v]]), r: h.d / 2 })
    else notes.push(lines.join(', '))
  }
  for (const x of read.rounds) {
    const view = x.end && NAMES.find((v) => VIEWS[v].along === x.end.along)
    if (view) sized[view].push({ lines: [roundWords(x)], all: x.end.at.map((q) => [q[VIEWS[view].u], q[VIEWS[view].v]]), r: 0 })
    else notes.push(roundWords(x))
  }

  // The largest scale at which the views, their sizes and the notes go on the sheet.
  const box = read.box
  const [X, Y, Z] = [0, 1, 2].map((a) => Math.max(box.max[a] - box.min[a], 1e-3))
  const [left, right, top] = [MARGIN + 2, p.w - MARGIN - 2, p.h - MARGIN - 2]
  const always = [
    `${sz.inches ? t('Sizes in inches, read off the model.') : t('Sizes in millimetres, read off the model.')} ${t('Hidden edges are dashed.')}`,
    ...(inferred ? [t('* the scan hardly saw this: inferred, not measured.')] : []),
    ...(read.solids > 1 ? [tn(read.solids, '{n} body', '{n} bodies')] : []),
  ]
  const tall = (list) => list.reduce((s, x) => s + LINE * x.lines.length + 1.5, 0)
  const wide = (list) => (list.length ? REACH + 1 + Math.max(...list.flatMap((x) => x.lines.map((l) => widthOf(l, TEXT)))) + 2 : 0)
  let plan = null
  for (const most of BESIDE) {
    const kept = Object.fromEntries(NAMES.map((v) => [v, sized[v].slice(0, most)]))
    const spare = NAMES.flatMap((v) => sized[v].slice(most).map((x) => x.lines.join(', ')))
    const said = [...wrap([...notes, ...spare], right - left, NOTES - 1, (k) => tn(k, 'and {n} size more', 'and {n} sizes more')), ...wrap(always, right - left, 1, () => '…')]
    const floor = MARGIN + TITLE + 3 + LINE * said.length + 2
    const [colA, colB] = [Math.max(wide(kept.front), wide(kept.top)), wide(kept.side)]
    for (const s of SCALES) {
      const low = Math.max(s * Z, tall(kept.front), tall(kept.side))
      const high = Math.max(s * Y, tall(kept.top))
      const x0 = left + LANE
      const across = LANE + s * X + colA + GAP + s * Y + colB
      if (across > right - left || LANE + low + GAP + high > top - floor) continue
      const y0 = floor + LANE
      const xSide = x0 + s * X + colA + GAP
      const yTop = y0 + low + GAP
      // The view at an angle: above the side view, or beside it; whichever has the more room.
      const rooms = [[xSide, yTop, right, top], [xSide + s * Y + colB + GAP, floor, right, top]]
      const room = rooms.sort((a, b) => Math.min(b[2] - b[0], b[3] - b[1]) - Math.min(a[2] - a[0], a[3] - a[1]))[0]
      const least = Math.min(room[2] - room[0], room[3] - room[1])
      const at = { s, kept, said, floor, low, high, x0, y0, xSide, yTop, room, least }
      if (!plan || (plan.least < ANGLED && least > 1.3 * plan.least)) plan = at
      if (least >= ANGLED) break
    }
    if (plan) break
  }
  if (!plan) throw new Error('The part does not go on one sheet.')
  const { s } = plan

  // The views.
  const origin = {
    front: [plan.x0 - s * box.min[0], plan.y0 - s * box.min[2]],
    top: [plan.x0 - s * box.min[0], plan.yTop - s * box.min[1]],
    side: [plan.xSide - s * box.min[1], plan.y0 - s * box.min[2]],
  }
  const draw = (name, scale, x, y) => {
    const v = read.views[name]
    for (const [layer, list] of [['HIDDEN', v.hidden], ['SMOOTH', v.smooth], ['OUTLINE', v.seen]]) for (const e of list) p.items.push({ layer, ...put(e, scale, x, y) })
  }
  for (const v of NAMES) draw(v, s, ...origin[v])
  const iso = read.views.iso
  const reach = reachOf([...iso.seen, ...iso.smooth])
  if (reach) {
    const [w, h] = [Math.max(reach[2] - reach[0], 1e-3), Math.max(reach[3] - reach[1], 1e-3)]
    const [rw, rh] = [plan.room[2] - plan.room[0] - 4, plan.room[3] - plan.room[1] - 4]
    const k = Math.min(s, rw / w, rh / h)
    draw('iso', k, (plan.room[0] + plan.room[2]) / 2 - (k * (reach[0] + reach[2])) / 2, (plan.room[1] + plan.room[3]) / 2 - (k * (reach[1] + reach[3])) / 2)
  }

  // The box: its width under the front view, its height left of it, its depth left of the top one.
  const star = (a) => (box.inferred[a] ? ' *' : '')
  const span = (from, to, at, base, up, text) => {
    const P = (along, off) => (up ? [off, along] : [along, off])
    // Words longer than what they measure stand clear of its two end lines: beside them, or, read upward, past where they stop.
    const longer = widthOf(text, TEXT) > to - from - 1
    const past = longer && up ? 0 : 1.5
    for (const e of [from, to]) p.line('SIZES', ...P(e, base - 1), ...P(e, at - past))
    const inside = to - from > 7
    if (inside) p.line('SIZES', ...P(from, at), ...P(to, at))
    else p.line('SIZES', ...P(from - 5, at), ...P(from, at)), p.line('SIZES', ...P(to, at), ...P(to + 5, at))
    const [i, o] = inside ? [-1, 1] : [1, -1]
    p.head(...P(from, at), ...P(i, 0))
    p.head(...P(to, at), ...P(o, 0))
    if (longer && !up) p.text(to + 6, at - 0.25 * TEXT, text)
    else p.text(...P((from + to) / 2, at + (up ? -0.25 * TEXT - 0.6 : 0.25 * TEXT + 0.6)), text, { at: 'middle', up })
  }
  if (sided(0)) span(plan.x0, plan.x0 + s * X, plan.y0 - LANE + 3, plan.y0, false, n(X) + star(0))
  if (sided(2)) span(plan.y0, plan.y0 + s * Z, plan.x0 - LANE + 4.5, plan.x0, true, n(Z) + star(2))
  if (sided(1)) span(plan.yTop, plan.yTop + s * Y, plan.x0 - LANE + 4.5, plan.x0, true, n(Y) + star(1))

  // Each hole, peg and round: its words beside its view, a leader to the nearest of them.
  for (const v of NAMES) {
    const list = plan.kept[v]
    if (!list.length) continue
    const [ox, oy] = origin[v]
    const x = ox + s * box.max[VIEWS[v].u] + REACH
    const [y0, room] = v === 'top' ? [plan.yTop, plan.high] : [plan.y0, plan.low]
    for (const l of list) {
      const all = l.all.map(([a, b]) => [ox + s * a, oy + s * b])
      l.to = all.reduce((m, q) => (q[0] > m[0] + 0.01 || (Math.abs(q[0] - m[0]) <= 0.01 && q[1] > m[1]) ? q : m))
      l.h = LINE * l.lines.length + 1.5
      if (l.r) for (const q of all) {
        const c = s * l.r + Math.min(2, Math.max(0.4, s * l.r * 0.25))
        p.line('CENTRE', q[0] - c, q[1], q[0] + c, q[1])
        p.line('CENTRE', q[0], q[1] - c, q[0], q[1] + c)
      }
    }
    // Top to bottom as their holes lie, each as near its own as the others let it; two whose leaders cross change places.
    list.sort((a, b) => b.to[1] - a.to[1] || a.to[0] - b.to[0])
    const place = () => {
      let y = y0 + room
      let rest = tall(list)
      for (const l of list) {
        l.top = Math.min(y, Math.max(y0 + rest, l.to[1] + LINE / 2 + 0.5))
        l.elbow = [x - 2, l.top - LINE + 1 + 0.25 * TEXT]
        y = l.top - l.h
        rest -= l.h
      }
    }
    place()
    for (let n1 = 0; n1 < 60; n1++) {
      const pair = list.flatMap((a, i) => list.slice(i + 1).map((b, j) => [i, i + 1 + j, a, b])).find(([, , a, b]) => cross(a.to, a.elbow, b.to, b.elbow))
      if (!pair) break
      ;[list[pair[0]], list[pair[1]]] = [pair[3], pair[2]]
      place()
    }
    for (const l of list) {
      const { elbow } = l
      l.lines.forEach((line, i) => p.text(x + 1, elbow[1] - 0.25 * TEXT - i * LINE, line))
      const d = [elbow[0] - l.to[0], elbow[1] - l.to[1]]
      const len = Math.hypot(...d) || 1
      const tip = [l.to[0] + (d[0] / len) * s * l.r, l.to[1] + (d[1] / len) * s * l.r]
      p.line('SIZES', x, elbow[1], ...elbow)
      p.line('SIZES', ...elbow, ...tip)
      p.head(...tip, -d[0] / len, -d[1] / len)
    }
  }
  // The circle a pattern lies on.
  for (const h of read.holes) {
    const view = NAMES.find((v) => VIEWS[v].along === h.along)
    if (view && h.pattern?.kind === 'circular') p.items.push({ layer: 'CENTRE', circle: [origin[view][0] + s * h.pattern.center[0], origin[view][1] + s * h.pattern.center[1], (s * h.pattern.pcd) / 2] })
  }

  // The notes, the frame, the title block.
  plan.said.forEach((line, i) => p.text(left, plan.floor - 2 - LINE * (i + 1) + 1, line, { layer: 'TEXT' }))
  const [fx, fy, fw, fh] = [MARGIN, MARGIN, p.w - 2 * MARGIN, p.h - 2 * MARGIN]
  const rect = (x, y, w, h) => [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]].forEach((l) => p.line('SHEET', ...l))
  rect(fx, fy, fw, fh)
  p.line('SHEET', fx, fy + TITLE, fx + fw, fy + TITLE)
  const cols = COLS.reduce((a, c) => [...a, a.at(-1) + c * fw], [fx])
  for (const c of cols.slice(1, -1)) p.line('SHEET', c, fy, c, fy + TITLE)
  const cell = (x, y, width, label, value) => {
    const head = cut(label, 2, 0.45 * width)
    p.text(x, y, head, { size: 2, layer: 'TEXT' })
    const from = Math.max(16, widthOf(head, 2) + 2)
    p.text(x + from, y, cut(value, 2.6, width - from), { size: 2.6, layer: 'TEXT' })
  }
  const inner = (i) => cols[i + 1] - cols[i] - 6
  const typed = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
  p.text(cols[0] + 3, fy + TITLE - 8, cut(typed(r.name), 4.6, inner(0) / 1.08), { size: 4.6, bold: true, layer: 'TEXT' })
  if (company) p.text(cols[0] + 3, fy + TITLE - 14, cut(typed(company), 3, inner(0)), { size: 3, layer: 'TEXT' })
  p.text(cols[0] + 3, fy + 3, cut(t('Drawn from the model by Scan2CAD Local'), 2.2, inner(0)), { size: 2.2, layer: 'TEXT' })
  // The fields filled in, up to ten, in two columns: the short ones first, the description and the note as far as the line goes.
  const fields = fieldLines(r.fields, t)
  const half = (inner(1) - 4) / 2
  const long = fields.filter((f) => ['description', 'note'].includes(f.key))
  const short = fields.filter((f) => !long.includes(f))
  const pitch = Math.min(5, (TITLE - 7) / Math.max(1, Math.ceil(short.length / 2) + long.length - 1))
  short.forEach((f, i) => cell(cols[1] + 3 + (i % 2) * (half + 4), fy + TITLE - 5 - pitch * Math.floor(i / 2), half, f.label, typed(f.value)))
  long.forEach((f, i) => cell(cols[1] + 3, fy + TITLE - 5 - pitch * (Math.ceil(short.length / 2) + i), inner(1), f.label, typed(f.value)))
  const rows = [
    [t('Tolerance'), `±${n(T)} ${sz.unit}${r.status === 'not_done' && r.agent ? ` — ${t('not met')}` : ''}`],
    [t('Scale'), `${scaleWords(s)} (${p.name})`],
    [t('Units'), sz.unit],
    [t('Projection'), t('third angle')],
    [t('Date'), dateOf(r.finished, lang)],
  ]
  rows.forEach(([a, b], i) => cell(cols[2] + 3, fy + TITLE - 5 - 5 * i + (i === 4 ? 0.5 : 0), inner(2), a, b))
  return { w: p.w, h: p.h, css: p.css, scale: s, unit: sz.unit, lang, title: t('{name} — drawing', { name: typed(r.name) }), items: p.items }
}

// ---- written as a page

const html = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const f3 = (v) => String(+v.toFixed(3))
const HEAD = [2.4, 0.42]
/** Each layer's line on paper (mm) and in a DXF (its colour and line type). */
const LAYERS = {
  OUTLINE: { width: 0.35, colour: 7 },
  SMOOTH: { width: 0.13, colour: 8 },
  HIDDEN: { width: 0.18, dash: '1.6 0.9', colour: 8, type: 'DASHED' },
  CENTRE: { width: 0.13, dash: '3 0.8 0.6 0.8', colour: 1, type: 'CENTER' },
  SIZES: { width: 0.13, colour: 5 },
  TEXT: { width: 0.13, colour: 7 },
  SHEET: { width: 0.25, colour: 7 },
}

/** The sheet as an SVG, its size the paper's. */
export function svgOf(sheet) {
  const Y = (y) => f3(sheet.h - y)
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.w}mm" height="${sheet.h}mm" viewBox="0 0 ${sheet.w} ${sheet.h}" font-family="Arial, Helvetica, 'Liberation Sans', sans-serif">`]
  for (const [name, l] of Object.entries(LAYERS)) {
    const d = []
    const more = []
    for (const i of sheet.items) {
      if (i.layer !== name) continue
      if (i.line) d.push(`M${f3(i.line[0])} ${Y(i.line[1])}L${f3(i.line[2])} ${Y(i.line[3])}`)
      else if (i.points) d.push(`M${i.points.map(([x, y]) => `${f3(x)} ${Y(y)}`).join('L')}`)
      else if (i.circle) more.push(`<circle cx="${f3(i.circle[0])}" cy="${Y(i.circle[1])}" r="${f3(i.circle[2])}"/>`)
      else if (i.arc) {
        const [x, y, r, a, b] = i.arc
        const sweep = (((b - a) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
        d.push(`M${f3(x + r * Math.cos(a))} ${Y(y + r * Math.sin(a))}A${f3(r)} ${f3(r)} 0 ${sweep > Math.PI ? 1 : 0} 0 ${f3(x + r * Math.cos(b))} ${Y(y + r * Math.sin(b))}`)
      } else if (i.head) {
        const [x, y, dx, dy] = i.head
        const [bx, by] = [x - HEAD[0] * dx, y - HEAD[0] * dy]
        more.push(`<path fill="#000" stroke="none" d="M${f3(x)} ${Y(y)}L${f3(bx - HEAD[1] * dy)} ${Y(by + HEAD[1] * dx)}L${f3(bx + HEAD[1] * dy)} ${Y(by - HEAD[1] * dx)}Z"/>`)
      } else if (i.text) {
        const turn = i.up ? ` transform="rotate(-90 ${f3(i.x)} ${Y(i.y)})"` : ''
        more.push(`<text x="${f3(i.x)}" y="${Y(i.y)}" font-size="${i.size}"${i.bold ? ' font-weight="700"' : ''} fill="#000" stroke="none"${i.at === 'start' ? '' : ` text-anchor="${i.at}"`}${turn}>${html(i.text)}</text>`)
      }
    }
    if (d.length || more.length) out.push(`<g id="${name}" fill="none" stroke="#000" stroke-width="${l.width}" stroke-linecap="round"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}>${d.length ? `<path d="${d.join('')}"/>` : ''}${more.join('')}</g>`)
  }
  out.push('</svg>')
  return out.join('\n')
}

/** The page the PDF is printed from: the sheet alone, edge to edge. */
export const pageOf = (sheet) =>
  `<!doctype html><html lang="${html(sheet.lang)}"><head><meta charset="utf-8"><title>${html(sheet.title)}</title><style>@page { size: ${sheet.css}; margin: 0; } html, body { margin: 0; background: #fff; } svg { display: block; }</style></head><body>${svgOf(sheet)}</body></html>`

// ---- written as a DXF

/**
 * A text for a DXF (R12): on one line whatever was typed, so nothing of it is read as the file's own; Ø, ± and ° by
 * AutoCAD's codes (%%c), another letter past ASCII by its number, and never two % together from what was typed.
 */
export function dxfText(s) {
  let out = ''
  const code = { Ø: '%%c', '±': '%%p', '°': '%%d' }
  for (const c of String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')) {
    if (out.endsWith('%') && (c === '%' || code[c])) out += ' '
    if (code[c]) out += code[c]
    else if (c === '×') out += 'x'
    else if (c < '\u007f') out += c
    else for (let i = 0; i < c.length; i++) out += `\\U+${c.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}`
  }
  return out
}

/**
 * The sheet as a DXF (R12), in the units shown, at the part's true size: the sheet drawn larger or smaller about it,
 * so a line of the front, top or side view measures what the part does (the view at an angle does not).
 */
export function dxfOf(sheet) {
  const k = 1 / sheet.scale / (sheet.unit === 'in' ? 25.4 : 1)
  const L = []
  const g = (...pairs) => {
    for (let i = 0; i < pairs.length; i += 2) L.push(String(pairs[i]), String(pairs[i + 1]))
  }
  const n = (v) => (v * k).toFixed(6)
  const deg = (a) => ((((a * 180) / Math.PI) % 360) + 360) % 360
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, sheet.unit === 'in' ? 1 : 4, 9, '$LTSCALE', 40, k.toFixed(6), 9, '$EXTMIN', 10, 0, 20, 0, 30, 0, 9, '$EXTMAX', 10, n(sheet.w), 20, n(sheet.h), 30, 0, 0, 'ENDSEC')
  g(0, 'SECTION', 2, 'TABLES')
  g(0, 'TABLE', 2, 'LTYPE', 70, 3)
  g(0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid', 72, 65, 73, 0, 40, 0)
  g(0, 'LTYPE', 2, 'DASHED', 70, 0, 3, 'Hidden', 72, 65, 73, 2, 40, 2.5, 49, 1.6, 49, -0.9)
  g(0, 'LTYPE', 2, 'CENTER', 70, 0, 3, 'Centre', 72, 65, 73, 4, 40, 5.2, 49, 3, 49, -0.8, 49, 0.6, 49, -0.8)
  g(0, 'ENDTAB')
  g(0, 'TABLE', 2, 'LAYER', 70, Object.keys(LAYERS).length)
  for (const [name, l] of Object.entries(LAYERS)) g(0, 'LAYER', 2, name, 70, 0, 62, l.colour, 6, l.type ?? 'CONTINUOUS')
  g(0, 'ENDTAB', 0, 'ENDSEC')
  g(0, 'SECTION', 2, 'ENTITIES')
  for (const i of sheet.items) {
    if (i.line) g(0, 'LINE', 8, i.layer, 10, n(i.line[0]), 20, n(i.line[1]), 30, 0, 11, n(i.line[2]), 21, n(i.line[3]), 31, 0)
    else if (i.circle) g(0, 'CIRCLE', 8, i.layer, 10, n(i.circle[0]), 20, n(i.circle[1]), 30, 0, 40, n(i.circle[2]))
    else if (i.arc) g(0, 'ARC', 8, i.layer, 10, n(i.arc[0]), 20, n(i.arc[1]), 30, 0, 40, n(i.arc[2]), 50, deg(i.arc[3]).toFixed(6), 51, deg(i.arc[4]).toFixed(6))
    else if (i.points) {
      g(0, 'POLYLINE', 8, i.layer, 66, 1, 70, 0, 10, 0, 20, 0, 30, 0)
      for (const [x, y] of i.points) g(0, 'VERTEX', 8, i.layer, 10, n(x), 20, n(y), 30, 0)
      g(0, 'SEQEND', 8, i.layer)
    } else if (i.head) {
      const [x, y, dx, dy] = i.head
      const [bx, by] = [x - HEAD[0] * dx, y - HEAD[0] * dy]
      const [a, b] = [[bx - HEAD[1] * dy, by + HEAD[1] * dx], [bx + HEAD[1] * dy, by - HEAD[1] * dx]]
      g(0, 'SOLID', 8, i.layer, 10, n(x), 20, n(y), 30, 0, 11, n(a[0]), 21, n(a[1]), 31, 0, 12, n(b[0]), 22, n(b[1]), 32, 0, 13, n(b[0]), 23, n(b[1]), 33, 0)
    } else if (i.text) {
      g(0, 'TEXT', 8, i.layer, 10, n(i.x), 20, n(i.y), 30, 0, 40, n(0.72 * i.size), 1, dxfText(i.text), 50, i.up ? 90 : 0)
      if (i.at !== 'start') g(72, i.at === 'middle' ? 1 : 2, 11, n(i.x), 21, n(i.y), 31, 0)
    }
  }
  g(0, 'ENDSEC', 0, 'EOF')
  return L.join('\r\n') + '\r\n'
}

// ---- the run's step

/**
 * The drawing written beside the part: { file, pdf, dxf, scale }, or null with a line in the log where there is none (a check of a
 * CAD part, no STEP, one that cannot be read in time). Of a broken part, the whole one is drawn.
 */
export async function writeDrawing({ result, dir, outDir, base, printPdf, log = () => {}, lang = 'en', sizes = 'mm', brand = reportBrand(), read = drawReadApart, limitMs = LIMIT_MS }) {
  const files = ['pdf', 'html', 'dxf'].map((e) => path.join(outDir, `${base}_drawing.${e}`))
  for (const f of files) fs.rmSync(f, { force: true })
  const name = result.broken?.files?.step ?? result.step?.file
  if (result.inspect || !name || !fs.existsSync(path.join(outDir, name))) return null
  const [pdfFile, htmlFile, dxfFile] = files
  try {
    const got = await read(
      { step: path.join(outDir, name), matrix: result.exportFrame === 'scan' && result.frame ? toRunMatrix(result.frame) : null, readings: path.join(dir, 'deviation-reference.ply') },
      { signal: AbortSignal.timeout(limitMs) },
    )
    const sheet = sheetOf(got, result, { sizes, lang, company: brand?.company ?? null })
    fs.writeFileSync(dxfFile, dxfOf(sheet))
    fs.writeFileSync(htmlFile, pageOf(sheet))
    const out = { file: path.basename(htmlFile), pdf: false, dxf: path.basename(dxfFile), scale: scaleWords(sheet.scale) }
    if (!printPdf) return out
    const pdf = await printPdf(htmlFile).catch((err) => log(`The drawing was not printed to PDF (${err.message}): it is kept as HTML`))
    if (!pdf?.length) return out
    fs.writeFileSync(pdfFile, pdf)
    fs.rmSync(htmlFile, { force: true })
    return { ...out, file: path.basename(pdfFile), pdf: true }
  } catch (err) {
    log(`No drawing of the part: ${err.message}`)
    return null
  }
}
