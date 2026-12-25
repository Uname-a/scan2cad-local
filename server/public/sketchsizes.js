// SPDX-License-Identifier: AGPL-3.0-only
// A sketch's state seen, and sized in one go (PARITY.md X14): each piece in the
// colour of how it is held, the count of those that are free in the bar, the
// relations the pieces nearly have as faint marks on the sheet to click, "Size
// it all", and what a dimension could be beside its number. The sums are
// sketchheld.js's; the editor (sketcher.js) has the sheet and the steps.

import { mark, t, tn } from './i18n.js'
import { inches, len, tu } from './lengths.js'
import { anchorsOf, dimensionStep, fitToCut, FIT_MM, measured, nextId, readCut, relationPieces } from './sketchmath.js'
import { heldOf, isDimension, nearOnes, offersOf, sizesFor, slackOf } from './sketchheld.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
/** Beside this many marks the sheet is not to be read: the nearest are drawn. */
const MARKS = 60
const SIGNS = { horizontal: 'H', vertical: 'V', parallel: '∥', perpendicular: '⟂', tangent: 'T', equal: '=', concentric: '◎', collinear: '—', symmetric: '⇄', angle: '∠', onDatum: '⌖', pointOn: '⌖', coincident: '•' }
const NEAR_WORDS = {
  horizontal: mark('Nearly horizontal'),
  vertical: mark('Nearly vertical'),
  parallel: mark('Nearly parallel'),
  perpendicular: mark('Nearly square to each other'),
  tangent: mark('Nearly tangent'),
  equal: mark('Nearly equal'),
  concentric: mark('Nearly concentric'),
  collinear: mark('Nearly in line'),
  symmetric: mark('Nearly mirrored about a plane of the part'),
  angle: mark('Nearly at a round angle'),
  onDatum: mark('Nearly on a plane of the part'),
}
const HOW_WORDS = { measured: mark('as measured'), round: mark('round'), standard: mark('standard') }

/** host: { now() (the editor's state, sketcher.js s), step(op), say(text), num(c, v) (a dimension's number as it reads) }. */
export function initSketchSizes(host) {
  const now = () => host.now()
  let bar = null
  const foot = document.querySelector('.sk-foot')
  if (foot?.prepend) {
    bar = document.createElement('span')
    bar.id = 'sk-state'
    bar.className = 'small sk-state'
    bar.setAttribute('role', 'status')
    foot.prepend(bar)
  }

  /** What the engine answered, read. */
  function read() {
    const s = now()
    s.held = heldOf(s.sheet)
    s.near = nearOnes(s.sheet, s.sheet.near).slice(0, MARKS)
    s.asRead = null
    s.offers = new Map()
    if (bar) bar.innerHTML = barWords(s.held)
  }
  function barWords(h) {
    if (!h) return ''
    const part = (n, cls, words) => (n ? `<span><i class="${cls}"></i> ${esc(words)}</span>` : '')
    const list = [part(h.free, 'sk-k-free', tn(h.free, '{n} free', '{n} free')), part(h.scan, 'sk-k-scan', tn(h.scan, '{n} held by the scan alone', '{n} held by the scan alone')), part(h.over, 'sk-k-over', tn(h.over, '{n} held too much', '{n} held too much'))].filter(Boolean).join(' ')
    return list || (h.of.size ? `<span><i class="sk-k-held"></i> ${esc(t('Fully held'))}</span>` : '')
  }

  /** The pieces of the relations that a step was refused over, by the engine's words ("50 (length) off by 5.00"): red until the next step. */
  function refused(op, why) {
    const s = now()
    const all = [...s.sheet.relations, ...(op?.add?.constraints ?? [])]
    s.fight = [...String(why).matchAll(/(\d+) \([a-zA-Z ]+\) off by/g)].flatMap(([, id]) => relationPieces(all.find((c) => c.id === Number(id)) ?? {}))
  }

  /** A piece's colour, as a class; null where it is not known here. */
  function colour(e) {
    const h = now().held
    if (now().fight?.includes(e.id)) return 'sk-over'
    if (!h || e.projected) return null
    return { over: 'sk-over', scan: 'sk-fitted', free: 'sk-loose', held: '' }[h.of.get(e.id)] ?? null
  }

  // ---- the relations they nearly have

  /** Where a relation's mark stands: by the piece named first, away from the letters of those it has. */
  function markAt(x, pieces, off, taken) {
    const e = pieces.find((p) => p.id === (x.pieces?.[0] ?? relationPieces(x.constraints[0])[0]))
    if (!e) return null
    const ends = anchorsOf(e)
    const at = e.r !== undefined ? [e.c[0] + e.r * Math.cos((e.start ?? 0) + (e.sweep ?? 5) * 0.7), e.c[1] + e.r * Math.sin((e.start ?? 0) + (e.sweep ?? 5) * 0.7)] : e.kind === 'line' ? [e.a[0] + 0.7 * (e.b[0] - e.a[0]), e.a[1] + 0.7 * (e.b[1] - e.a[1])] : ends[0]?.p
    if (!at) return null
    const n = taken.get(e.id) ?? 0
    taken.set(e.id, n + 1)
    return [at[0] + off * (0.8 + 1.4 * n), at[1] + off * 0.8]
  }
  /** The marks as svg; where each stands is kept for the click. */
  function marks(pieces, px) {
    const s = now()
    const taken = new Map()
    s.nearAt = []
    return (s.near ?? []).flatMap((x, i) => {
      const at = markAt(x, pieces, px(12), taken)
      if (!at) return []
      s.nearAt.push({ i, at })
      return [`<g class="sk-near"><circle cx="${at[0]}" cy="${-at[1]}" r="${px(8)}"/><text x="${at[0]}" y="${-at[1] + px(4)}" font-size="${px(11)}">${SIGNS[x.kind] ?? '≈'}</text><title>${esc(nearWords(x))}</title></g>`]
    })
  }
  const nearWords = (x) => {
    const off = x.unit === 'deg' ? `${Math.round(x.off * 100) / 100}°` : tu('{n} mm', { n: len(x.off) })
    return t('{relation}, {off} off: click to hold it so', { relation: t(NEAR_WORDS[x.kind] ?? mark('Nearly so')), off })
  }
  /** The mark under a place on the sheet taken: whether there was one. */
  function clicked(p, reach) {
    const s = now()
    const hit = (s.nearAt ?? []).find((m) => Math.hypot(m.at[0] - p[0], m.at[1] - p[1]) <= reach)
    if (!hit || !s.near[hit.i]) return false
    host.step({ add: { constraints: s.near[hit.i].constraints, infer: false } })
    return true
  }

  // ---- sized in one go

  function sizeAll() {
    const s = now()
    const next = nextId(s.sheet.pieces, s.sheet.relations, s.ops, s.busy)
    const { add, chosen, curves } = sizesFor(s.sheet, { readings: s.readings, T: s.T, inch: inches(), next })
    if (!add.length) return host.say(curves.length ? t('What is free is a curve’s own points: they are held by nothing but being drawn there.') : t('Nothing is missing: every piece is held.'))
    s.chosen = [...(s.chosen ?? []), ...chosen]
    host.step({ add: { constraints: add, infer: false } })
    const assumed = chosen.filter((c) => c.how !== 'measured').length
    // Said after the engine's own word on the step.
    s.after = assumed ? tn(assumed, 'Sized: {n} was assumed, and is marked ≈.', 'Sized: {n} were assumed, and are marked ≈.') : t('Sized, each as measured.')
  }

  /** What a dimension was chosen to be, where it stands so still: { how, was, label? }, or null. */
  function chosenOf(c) {
    const x = (now()?.chosen ?? []).findLast((q) => q.id === c.id && (q.v === undefined ? !isDimension(c) : Math.abs(q.v - c.value) < 1e-6))
    return x ?? null
  }
  /** All that was chosen and stands: what the report is told (server src/chosen.js). */
  function chosenNow() {
    const s = now()
    return (s?.sheet?.relations ?? []).flatMap((c) => {
      const x = chosenOf(c)
      return x && x.how !== 'measured' ? [{ id: c.id, kind: c.kind, how: x.how, was: x.was, ...(x.v !== undefined ? { v: x.v } : {}), ...(x.label ? { label: x.label } : {}), pieces: relationPieces(c).length }] : []
    })
  }

  // ---- a dimension's number: as measured, round, standard

  /** The pieces as the scan's cut has them, where it lies by them; the others as they are. */
  function asRead(ids) {
    const s = now()
    s.asRead ??= readCut(s.pts, s.sheet.pieces, FIT_MM)
    return s.sheet.pieces.map((e) => {
      if (!ids.includes(e.id) || !['line', 'arc', 'circle'].includes(e.kind) || !(s.readings.get(e.id)?.n > 3)) return e
      const set = fitToCut(e, s.pts, s.asRead)
      return set ? { ...e, ...set } : e
    })
  }
  function offers(c) {
    const s = now()
    if (!isDimension(c) || c.expr || s.busy) return s.offers?.get(c.id) ?? []
    if (!s.offers.has(c.id)) {
      const was = chosenOf(c)?.was
      const ids = relationPieces(c)
      const seen = ids.some((id) => s.readings.get(id)?.n > 3) && !c.q?.datum ? measured(c, asRead(ids)) : (was ?? c.value)
      s.offers.set(c.id, seen === null ? [] : offersOf(c, seen, slackOf(c, s.sheet.pieces, s.readings, s.T), { inch: inches() }))
    }
    return s.offers.get(c.id)
  }
  const isNow = (o, c) => Math.abs(o.v - c.value) < 5e-4
  /** The numbers a dimension could have, as buttons under its own. */
  function offerRow(c) {
    const list = offers(c)
    if (!list.some((o) => !isNow(o, c))) return ''
    return `<span class="sk-offers">${list.map((o, i) => `<button type="button" class="link small" data-sk-offer="${c.id}/${i}" aria-pressed="${isNow(o, c)}"${o.label ? ` title="${esc(o.label)}"` : ''}>${esc(t(HOW_WORDS[o.how]))} ${esc(host.num(c, o.v))}</button>`).join(' · ')}</span>`
  }
  function take(c, o) {
    const s = now()
    const seen = offers(c).find((x) => x.how === 'measured')?.v
    s.chosen = [...(s.chosen ?? []).filter((x) => x.id !== c.id), { id: c.id, kind: c.kind, how: o.how, v: o.v, was: seen, ...(o.label ? { label: o.label } : {}) }]
    host.step(dimensionStep(c, o.v))
  }
  /** Tab in a dimension's field: the number after the one in it, round to the first; null once round to what it was, or where there is no other: Tab is Tab then. */
  function next(c, value) {
    const list = offers(c)
    const o = list[(list.findIndex((x) => Math.abs(x.v - value) < 5e-4) + 1) % (list.length || 1)]
    return !o || isNow(o, c) ? null : o
  }

  /** The panel's lines: the two buttons, and what is held too much. */
  function panel() {
    const s = now()
    const h = s.held
    if (!h) return ''
    const missing = h.free + h.scan
    const again = h.again.length ? `<p class="small sk-warn">${esc(tn(h.again.length, '{n} dimension says what the others say already, shown red: let go of it.', '{n} dimensions say what the others say already, shown red: let go of them.'))}</p>` : ''
    const buttons = [
      s.near.length ? `<button type="button" class="small" data-sk-act="near" title="${esc(t('The faint marks on the sheet, all of them: how the pieces nearly lie, within the scan’s own scatter'))}">${esc(tn(s.near.length, 'Hold the {n} they nearly keep', 'Hold the {n} they nearly keep'))}</button>` : '',
      missing ? `<button type="button" class="small" data-sk-act="sizes" title="${esc(t('Puts on every size that is missing: the round one where the scan cannot tell it from that, else the measured one. The assumed ones are marked and listed in the report.'))}">${esc(t('Size it all'))}</button>` : '',
    ].join('')
    return `${again}${buttons ? `<div class="sk-acts">${buttons}</div>` : ''}`
  }
  /** One of its buttons pressed: whether it was. */
  function press(b) {
    const s = now()
    if (b.dataset.skAct === 'sizes') return sizeAll(), true
    if (b.dataset.skAct === 'near') {
      if (s.near.length) host.step({ add: { constraints: s.near.flatMap((x) => x.constraints), infer: false } })
      return true
    }
    if (b.dataset.skOffer === undefined) return false
    const [id, i] = b.dataset.skOffer.split('/').map(Number)
    const c = s.sheet.relations.find((x) => x.id === id)
    const o = c && offers(c)[i]
    if (o && !isNow(o, c)) take(c, o)
    return true
  }
  return { read, refused, colour, marks, clicked, panel, press, offerRow, next, take, offers, chosenOf, chosenNow }
}
