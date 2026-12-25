// SPDX-License-Identifier: AGPL-3.0-only
// What one view of Studio shows and how (PARITY.md X41), without the view
// itself: the ticks, each object's own look, one thing alone and back, and all
// of it as it is kept with the part. view.js has the one or two views; looks.js
// is the hand's side of it; wear.js draws it.

import { mark } from '../i18n.js'

/** How the scan is drawn. mesh: by its triangles, which a scan that came as points has not. */
export const SCAN_LOOKS = {
  points: { label: mark('Points') },
  smooth: { label: mark('Shaded, smooth'), mesh: true },
  flat: { label: mark('Shaded, each triangle flat'), mesh: true },
  wire: { label: mark('Wire'), mesh: true },
  regions: { label: mark('By region'), mesh: true, own: true },
  curvature: { label: mark('By curvature'), mesh: true, own: true },
  deviation: { label: mark('By deviation'), own: true },
}
/** And a body. own: it has colours of its own, so none is chosen for it. */
export const BODY_LOOKS = { edges: { label: mark('Shaded, with edges') }, shaded: { label: mark('Shaded') }, lines: { label: mark('Edges alone') } }
const KINDS = ['body', 'element', 'sketch']
const HIDDEN = { element: 'hiddenElements', body: 'hiddenBodies' }

/** A view as Studio opens with it. The scan begins hidden: its points over the faces and over the colours hide both. */
export const plainView = () => ({ shown: { scan: false, part: true, elements: true, hiddenElements: new Set(), sketches: new Set(), hiddenBodies: new Set(), style: { scan: null, body: {}, element: {}, sketch: {} } }, look: 'faces', before: null })

/** An object's own look: { as, colour, see } with what was not chosen left out, or null. see: 1 whole, 0.05 all but gone. */
export const styleOf = (view, kind, id) => (kind === 'scan' ? view.shown.style.scan : view.shown.style[kind][id]) ?? null
const colourOk = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null)
/** What of a look can be taken, null where nothing of it differs from the usual. */
export function tidyStyle(kind, s) {
  const as = kind === 'scan' ? SCAN_LOOKS : kind === 'body' ? BODY_LOOKS : {}
  const got = {
    ...(Object.hasOwn(as, s?.as) && s.as !== Object.keys(as)[0] ? { as: s.as } : {}),
    ...(colourOk(s?.colour) ? { colour: s.colour } : {}),
    ...(Number.isFinite(s?.see) && s.see < 1 ? { see: Math.max(0.05, s.see) } : {}),
  }
  return Object.keys(got).length ? got : null
}
export function setStyle(view, kind, id, next) {
  const own = tidyStyle(kind, { ...styleOf(view, kind, id), ...next })
  const { style } = view.shown
  if (kind === 'scan') style.scan = own
  else if (own) style[kind][id] = own
  else delete style[kind][id]
}

const copied = (shown) => ({ ...shown, hiddenElements: new Set(shown.hiddenElements), sketches: new Set(shown.sketches), hiddenBodies: new Set(shown.hiddenBodies), style: structuredClone(shown.style) })
export const copyOf = (view) => ({ shown: copied(view.shown), look: view.look, before: view.before && { shown: copied(view.before.shown), look: view.before.look } })

/** One thing alone: all else hidden, and what was shown kept for back(). of: the ids there are, { body, element }. */
export function alone(view, kind, id, of) {
  const was = view.before ?? { shown: copied(view.shown), look: view.look }
  const s = view.shown
  Object.assign(s, { scan: kind === 'scan', part: kind === 'body', elements: kind === 'element', sketches: new Set(kind === 'sketch' ? [id] : []) })
  if (HIDDEN[kind]) s[HIDDEN[kind]] = new Set(of[kind].filter((x) => x !== id))
  if (view.look === 'scan') view.look = 'faces'
  view.before = was
}
/** All of it back as it was, the looks given meanwhile kept. */
export function back(view) {
  if (!view.before) return
  const { style } = view.shown
  Object.assign(view.shown, view.before.shown, { style })
  view.look = view.before.look
  view.before = null
}

/** The two views as they begin: the scan alone at left, at right what was shown. */
export function splitOf(view, { mesh = false } = {}) {
  const left = copyOf(view)
  Object.assign(left.shown, { scan: true, part: false, elements: false, sketches: new Set() })
  if (mesh && !left.shown.style.scan) left.shown.style.scan = { as: 'smooth' }
  Object.assign(left, { look: 'faces', before: null })
  return [left, copyOf(view)]
}

// ---- kept with the part

/** The views as plain data, and back from it: what does not make sense is left as Studio opens with it. */
export const written = (view) => ({ look: view.look, scan: view.shown.scan, part: view.shown.part, elements: view.shown.elements, hiddenElements: [...view.shown.hiddenElements], sketches: [...view.shown.sketches], hiddenBodies: [...view.shown.hiddenBodies], style: view.shown.style })
export function read(doc) {
  const view = plainView()
  const ids = (list) => new Set((Array.isArray(list) ? list : []).filter(Number.isInteger))
  if (['faces', 'deviation', 'scan'].includes(doc?.look)) view.look = doc.look
  for (const k of ['scan', 'part', 'elements']) if (typeof doc?.[k] === 'boolean') view.shown[k] = doc[k]
  for (const k of ['hiddenElements', 'sketches', 'hiddenBodies']) view.shown[k] = ids(doc?.[k])
  view.shown.style.scan = tidyStyle('scan', doc?.style?.scan)
  for (const kind of KINDS)
    for (const [id, s] of Object.entries(doc?.style?.[kind] ?? {})) {
      const own = tidyStyle(kind, s)
      if (own && /^\d+$/.test(id)) view.shown.style[kind][id] = own
    }
  return view
}

/**
 * What the drawing is told of a view (wear.js): part, null where hidden, else its bodies by their looks, [{ faces: numbers, or null
 * for all; as, colour, see }]; open, its open surfaces shown, { ids, look, style }; scan, null where hidden; elements and sketches, those shown, each with its style.
 * bodies: [{ id }]; faces(): a body's face numbers by its id; there: how many faces there are.
 */
export function described({ shown, look }, { bodies, faces, there, elements, sketches }) {
  const { style } = shown
  const seen = bodies.filter((b) => !shown.hiddenBodies.has(b.id))
  const plain = (s) => ({ as: 'edges', colour: null, see: 1, ...s })
  let part = null
  if (shown.part && look !== 'scan' && (seen.length || !bodies.length)) {
    if (!there || (seen.length === bodies.length && !seen.some((b) => style.body[b.id]))) part = [{ faces: null, ...plain() }]
    else {
      const by = new Map()
      const of = faces()
      for (const b of seen) {
        const s = plain(style.body[b.id])
        const key = JSON.stringify(s)
        if (!by.has(key)) by.set(key, { faces: [], ...s })
        by.get(key).faces.push(...(of.get(b.id) ?? []))
      }
      part = [...by.values()]
    }
  }
  return {
    look,
    part,
    scan: shown.scan || look === 'scan' ? { as: 'points', colour: null, see: 1, whole: look === 'scan' || !shown.part, ...style.scan } : null,
    styled: { part: Boolean(part?.some((g) => g.as !== 'edges' || g.colour || g.see < 1)), scan: Boolean(style.scan) },
    // Its open surfaces, no part of its faces (sheets.js).
    open: { ids: shown.part && look !== 'scan' ? seen.filter((b) => b.solid === false && b.visible !== false).map((b) => b.id) : [], look, style: style.body },
    elements: (shown.elements ? elements.filter((e) => !shown.hiddenElements.has(e.id)) : []).map((e) => dressed(e, style.element)),
    sketches: sketches.filter((f) => f && shown.sketches.has(f.id)).map((f) => dressed(f, style.sketch)),
  }
}
export const dressed = (x, style) => (style[x.id] ? { ...x, style: style[x.id] } : x)
