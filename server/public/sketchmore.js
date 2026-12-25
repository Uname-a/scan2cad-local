// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor's second row of tools (PARITY.md X13): slots, polygons,
// ellipses and lettering drawn; what is picked mirrored, set off and repeated;
// pieces run on, split, corners bevelled; a stroke along the scan's cut read;
// the part's own edges taken. The editor (sketcher.js) has the sheet, the
// pointer and the steps; here are the buttons, what each tool asks for beside
// them, its clicks and what is shown before it is made. The sums are
// sketchtools.js's and sketchtext.js's.
//
// Made here and put in the header of both windows' editors, so that neither
// page's markup has them.

import { mark, t } from './i18n.js'
import { unitWord } from './lengths.js'
import { anchorsOf, dist, distanceTo, nearestPiece, pathOf } from './sketchmath.js'
import { MAX_TEXT, textPieces } from './sketchtext.js'
import { alongStroke, chamferStep, extendStep, mirrored, mirrorOf, mirrorStep, offsetStep, patternPieces, patternStep, shapeAlong, shapeOf, shapePieces, splitStep, stretchStep } from './sketchtools.js'

/** Each: its name, key and hint; opts, what it asks for; clicks, how many places it takes; picks: it works on what is picked. */
export const MORE = {
  slot: { name: mark('Slot'), key: 'k', clicks: 3, hint: mark('Click the centres of its two ends, then how wide it is.') },
  polygon: { name: mark('Polygon'), key: 'n', clicks: 2, opts: ['sides'], hint: mark('Click its centre, then a corner.') },
  ellipse: { name: mark('Ellipse'), key: 'i', clicks: 3, hint: mark('Click its centre, the end of one axis, then how far it reaches the other way.') },
  text: { name: mark('Text'), key: 'y', clicks: 1, opts: ['text', 'height', 'turned'], hint: mark('Type the text, then click where its first letter stands. Its outlines are drawn, to be extruded or cut.') },
  trace: { name: mark('Trace'), key: 'b', hint: mark('Draw along the scan’s cut: a stretch of it becomes a line, an arc or a curve; all the way round, a rectangle, a slot, a polygon or a circle.') },
  mirror: { name: mark('Mirror'), key: 'm', picks: true, hint: mark('Click the line to mirror about, or an axis of the sheet. The copies stay symmetric.') },
  offset: { name: mark('Offset'), key: 'o', picks: true, opts: ['by'], hint: mark('Click on the side to draw the picked pieces again, at the distance given.') },
  row: { name: mark('Row'), key: 'w', clicks: 2, picks: true, opts: ['count'], hint: mark('Click a place on what is picked, then the same place on the first copy.') },
  round: { name: mark('Round a point'), key: 'q', clicks: 1, picks: true, opts: ['count'], hint: mark('Click the point to repeat it round.') },
  extend: { name: mark('Extend'), key: 'e', hint: mark('Click a line or an arc near the end to run on: it goes to the next piece.') },
  split: { name: mark('Split'), key: 'x', hint: mark('Click a piece where it is to become two.') },
  chamfer: { name: mark('Chamfer'), key: 'h', opts: ['size'], hint: mark('Click the corner of two lines to cut it off.') },
  part: { name: mark('Part’s edges'), key: 'j', hint: mark('Click an edge of the part, or of the part cut at this sheet, to have it in the sketch.') },
}
const ROWS = [['slot', 'polygon', 'ellipse', 'text', 'trace', 'part'], ['mirror', 'offset', 'row', 'round', 'extend', 'split', 'chamfer']]

/** What a tool asks for: a number or a text, kept while the window is open. */
const OPTS = {
  sides: { label: mark('Sides'), value: '6', min: '3', step: '1' },
  text: { label: mark('Text'), value: '', type: 'text' },
  height: { label: mark('Height'), value: '5', mm: true, step: '0.5', title: mark('How high a capital letter is') },
  turned: { label: mark('Turned'), value: '0', unit: '°', step: '5' },
  by: { label: mark('Distance'), value: '1', mm: true, step: '0.5' },
  count: { label: mark('How many'), value: '4', min: '2', step: '1', title: mark('The one picked counted') },
  size: { label: mark('Size'), value: '1', mm: true, step: '0.5', title: mark('How far back along each side') },
}
/** The sheet's axes as a relation names them. */
const AXIS = 'xy'

/**
 * host: { now() (the editor's state, sketcher.js s), step(op), say(text), draw(), pick(tool), reach(e) (mm), construction() (what a piece drawn has besides), partPieces?() }.
 * partPieces: the part's edges on this sheet, [{ pieces, add }], where the window can say (studio/sketch-edit.js).
 */
export function initSketchMore(host) {
  const fields = new Map()
  let row = null
  let opts = null
  /** The part's edges on this sheet: a list, or null while asked for. */
  let part = null

  function build() {
    const head = document.querySelector('.sk-head')
    if (!head?.append) return
    row = document.createElement('div')
    row.className = 'sk-tools sk-more'
    row.setAttribute('role', 'toolbar')
    row.setAttribute('aria-label', t('More drawing tools'))
    for (const [i, names] of ROWS.entries()) {
      if (i) row.append(Object.assign(document.createElement('i'), { className: 'sk-gap' }))
      for (const name of names) {
        if (name === 'part' && !host.partPieces) continue
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'small'
        b.dataset.skTool = name
        b.setAttribute('aria-pressed', 'false')
        b.title = `${t(MORE[name].name)} (${MORE[name].key.toUpperCase()})`
        b.textContent = t(MORE[name].name)
        row.append(b)
      }
    }
    opts = document.createElement('span')
    opts.className = 'sk-opts'
    opts.hidden = true
    for (const [key, o] of Object.entries(OPTS)) {
      const label = document.createElement('label')
      label.className = 'row small'
      label.dataset.opt = key
      if (o.title) label.title = t(o.title)
      const input = document.createElement('input')
      Object.assign(input, { type: o.type ?? 'number', value: o.value, id: `sk-opt-${key}` })
      if (o.type) Object.assign(input, { maxLength: MAX_TEXT, spellcheck: false, className: 'sk-text' })
      else {
        input.className = 'num'
        input.step = o.step
        if (o.min) input.min = o.min
        if (o.mm) input.dataset.mm = ''
      }
      input.oninput = () => host.draw()
      label.append(`${t(o.label)} `, input, o.mm ? ` ${unitWord()}` : (o.unit ?? ''))
      fields.set(key, input)
      opts.append(label)
    }
    row.append(opts)
    head.append(row)
  }
  const number = (key) => Number(fields.get(key)?.value ?? OPTS[key].value)
  const text = () => String(fields.get('text')?.value ?? '')

  /** What is picked, whole pieces, each once. */
  const chosen = () => [...new Set(host.now().picked.map((x) => x.piece))]
  const sheet = () => host.now().sheet
  /** A step of these sums made, or why not said. After one that worked on what is picked the pieces are left picked, the tool put down. */
  function make(op, { down = false } = {}) {
    if (!op) return
    if (op.why) return host.say(t(op.why))
    const { what: _, ...rest } = op
    if (down) host.pick('select')
    host.step(rest)
  }

  /** The mirror line under a place: a line of the sketch, or an axis of the sheet. */
  function mirrorAt(p, reach) {
    const lines = sheet().pieces.filter((e) => e.kind === 'line' && !chosen().includes(e.id))
    const id = nearestPiece(lines, p, reach)
    if (id !== null) return id
    const k = Math.abs(p[1]) <= Math.abs(p[0]) ? 1 : 0
    return Math.abs(p[k]) <= reach ? AXIS[1 - k] : null
  }

  /** The two lines whose corner lies nearest a place. */
  function cornerAt(p, reach) {
    const ends = sheet().pieces.filter((e) => e.kind === 'line' && !e.projected && !e.fixed).flatMap((e) => anchorsOf(e).map((a) => ({ id: e.id, d: dist(a.p, p) })))
    const [a, b] = ends.filter((x) => x.d <= reach * 1.5).sort((x, y) => x.d - y.d)
    return a && b && a.id !== b.id ? [a.id, b.id] : null
  }

  async function askPart() {
    const s = host.now()
    if (s.partEdges) return void (part = s.partEdges)
    part = null
    host.say(t('Reading the part’s edges…'), true)
    try {
      const list = await host.partPieces()
      if (host.now() !== s) return
      s.partEdges = part = list
      host.say(list.length ? null : t('There is no part under this sketch yet, or none of its edges lies along the sheet.'))
    } catch (err) {
      if (host.now() === s) host.say(err.message)
    }
    host.draw()
  }
  /** The part's edge under a place, not yet in the sketch. */
  function partAt(p, reach) {
    let best = null
    for (const x of part ?? []) for (const e of x.pieces) {
      const d = distanceTo(e, p)
      if (d <= reach && (!best || d < best.d)) best = { d, x }
    }
    return best?.x ?? null
  }

  build()
  return {
    /** Whether a tool is one of these. */
    has: (tool) => Object.hasOwn(MORE, tool),
    words: (tool) => MORE[tool].hint,
    /** The tool a key takes, or null. */
    byKey: (k) => Object.keys(MORE).find((x) => MORE[x].key === k && (x !== 'part' || host.partPieces)) ?? null,
    strokes: (tool) => tool === 'trace',
    chamferSize: () => number('size'),

    /** A tool about to be taken: false, with why said, where there is nothing for it to work on. */
    ready(tool) {
      if (!MORE[tool]?.picks || chosen().length) return true
      host.say(t('Pick the pieces first (Shift adds, Shift and a drag draws a window, Ctrl + A takes all), then {tool}.', { tool: t(MORE[tool].name) }))
      return false
    },
    taken(tool) {
      const asks = MORE[tool]?.opts ?? []
      if (opts) {
        opts.hidden = !asks.length
        for (const label of opts.children ?? []) label.hidden = !asks.includes(label.dataset.opt)
      }
      if (tool === 'text') fields.get('text')?.focus?.()
      if (tool === 'part') askPart()
    },

    /** A click with one of these tools. at: { p, on? } as the editor snaps it; raw: the pointer's own place. */
    place(at, raw, e) {
      const s = host.now()
      const reach = host.reach(e)
      const [ops, waiting] = [s.ops, s.busy]
      if (s.tool === 'mirror') {
        const about = mirrorAt(raw, reach)
        return about === null ? host.say(t('Click a line to mirror about.')) : make(mirrorStep(chosen(), about, sheet(), ops, waiting), { down: true })
      }
      if (s.tool === 'offset') {
        const near = nearestPiece(sheet().pieces.filter((x) => chosen().includes(x.id)), raw, Infinity)
        return make(offsetStep(chosen(), number('by'), { near, side: raw }, sheet(), ops, waiting), { down: true })
      }
      if (s.tool === 'extend' || s.tool === 'split') {
        const id = nearestPiece(sheet().pieces.filter((x) => x.kind !== 'point'), raw, reach)
        if (id === null) return
        return make(s.tool === 'extend' ? extendStep(id, raw, sheet()) : splitStep(id, raw, sheet(), ops, waiting))
      }
      if (s.tool === 'chamfer') {
        const pair = cornerAt(raw, reach)
        return pair ? make(chamferStep(...pair, number('size'), sheet(), ops, waiting)) : host.say(t('Click the corner of two lines to cut it off.'))
      }
      if (s.tool === 'part') {
        const x = partAt(raw, reach)
        return x && make({ add: { ...x.add, infer: false } })
      }
      if (s.tool === 'text') {
        const made = lettering(at.p)
        if (!made.length) return host.say(t('Type the text first.'))
        return make({ add: { entities: made.map((x) => ({ ...x, fixed: true })), infer: false } })
      }
      s.drawing.push(at)
      const d = s.drawing.map((x) => x.p)
      if (d.length < MORE[s.tool].clicks) return host.draw()
      s.drawing = []
      if (s.tool === 'row' || s.tool === 'round') return make(patternStep(s.tool, chosen(), d, number('count')), { down: true })
      const shape = shapeOf(s.tool, d, { sides: number('sides') })
      if (shape) make({ add: { shapes: [{ ...shape, ...host.construction() }] } })
      host.draw()
    },

    /** A stroke let go of: what of the cut it lies along, made. */
    stroke(points, reach) {
      const s = host.now()
      const on = alongStroke(points, s.pts, reach)
      if (!on || points.length < 3) return
      const T = Math.max(s.T, 0.02)
      if (!on.closed) return on.chain === null ? host.say(t('Draw along the scan’s cut: there is none there.')) : make(stretchStep(on.points, T, s.cut?.offset ?? 0))
      // By hand with no cut under it, it is as crooked as a hand is.
      let size = 0
      for (const p of on.points) size = Math.max(size, dist(p, on.points[0]))
      const shape = on.chain === null ? shapeAlong(on.points, size * 0.06, 8) : shapeAlong(on.points, Math.max(2 * T, size * 0.004))
      if (!shape) return host.say(t('That is no rectangle, slot, polygon or circle: draw along it stretch by stretch instead.'))
      const { rms: _, ...made } = shape
      make({ add: { shapes: [{ ...made, ...host.construction() }] } })
    },

    /** What the tool in hand would make, up to the pointer: the sheet's drawing, as svg. */
    drawing(px) {
      const s = host.now()
      const p = s.at
      if (!sheet() || !Object.hasOwn(MORE, s.tool)) return ''
      const ghost = (list, cls = 'sk-new') => list.map((e) => `<path class="${cls}" d="${pathOf(e)}"/>`).join('')
      const dots = s.drawing.map((x) => `<circle class="sk-anchor sk-picked" cx="${x.p[0]}" cy="${-x.p[1]}" r="${px(4)}"/>`).join('')
      const mine = () => sheet().pieces.filter((e) => chosen().includes(e.id))
      if (s.tool === 'trace') {
        const d = s.drag?.stroke
        return d?.length > 1 ? `<path class="sk-new" d="M${d.map(([u, v]) => `${u} ${-v}`).join('L')}"/>` : ''
      }
      if (s.tool === 'part') return (part ?? []).map((x) => ghost(x.pieces, 'sk-part')).join('') + (p ? ghost(partAt(p, px(9))?.pieces ?? []) : '')
      if (!p) return dots
      if (s.tool === 'mirror') {
        const about = mirrorAt(p, px(9))
        if (about === null) return ''
        const m = mirrorOf(typeof about === 'number' ? sheet().pieces.find((e) => e.id === about) : about)
        return ghost(mine().map((e) => mirrored(e, m)))
      }
      if (s.tool === 'offset') {
        const near = nearestPiece(mine(), p, Infinity)
        return near === null ? '' : ghost(offsetStep(chosen(), number('by'), { near, side: p }, sheet()).add?.entities ?? [])
      }
      if (s.tool === 'text') return ghost(lettering(p))
      if (s.tool === 'row' && s.drawing.length) return ghost(patternPieces('row', mine(), [s.drawing[0].p, p], number('count'))) + dots
      if (s.tool === 'round') return ghost(patternPieces('round', mine(), [p], number('count')))
      if (s.tool === 'chamfer') {
        const pair = cornerAt(p, px(9))
        return pair ? ghost(chamferStep(...pair, number('size'), sheet()).add?.entities ?? []) : ''
      }
      if (s.tool === 'extend') {
        const id = nearestPiece(sheet().pieces, p, px(9))
        const to = id === null ? null : extendStep(id, p, sheet())
        return to?.set ? ghost([{ ...sheet().pieces.find((e) => e.id === id), ...to.set[id] }]) : ''
      }
      if (!s.drawing.length) return ''
      const d = [...s.drawing.map((x) => x.p), p]
      const shape = shapeOf(s.tool, d, { sides: number('sides') })
      return (shape ? ghost(shapePieces(shape)) : ghost([{ kind: 'line', a: d[0], b: p }])) + dots
    },
    /** Whether what is shown follows the pointer with nothing begun yet. */
    follows: (tool) => ['mirror', 'offset', 'text', 'round', 'chamfer', 'extend', 'part'].includes(tool),
  }

  /** The letters at a place; drawn once for each text, height and turn, and moved from there. */
  function lettering(at) {
    const key = JSON.stringify([text(), number('height'), number('turned')])
    if (lettering.key !== key) Object.assign(lettering, { key, pieces: textPieces(text(), { height: number('height'), at: [0, 0], angleDeg: number('turned') }) })
    const move = (p) => [Math.round((p[0] + at[0]) * 1e4) / 1e4, Math.round((p[1] + at[1]) * 1e4) / 1e4]
    return lettering.pieces.map((e) => (e.kind === 'line' ? { ...e, a: move(e.a), b: move(e.b) } : { ...e, pts: e.pts.map(move) }))
  }
}
