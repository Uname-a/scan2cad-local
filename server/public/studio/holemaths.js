// SPDX-License-Identifier: AGPL-3.0-only
// A hole as one thing (PARITY.md X19): its form and its sizes by the screw it
// takes, off the tables the report matches holes against (standardsizes.js); a
// hole read off the scan's regions, its bore, its counterbore or its
// countersink together; and the engine's features it is made of, in order.
// Plain functions: holeform.js asks, and the tests.

import { BORES } from '../mesh/standardsizes.js'
import { dot, unit } from './surfit.js'

const DEG = Math.PI / 180
const r3 = (v) => Math.round(v * 1000) / 1000 + 0

// ---- the screws

/** The metric screws of the tables: { M6: { fine, medium, coarse, tap, bore: the counterbore's diameter } }, as far as each table goes. */
export const SCREWS = {}
for (const { d, label } of BORES) {
  const [, m, what] = /^(M[\d.]+) (clearance, (?:fine|medium|coarse)|tap drill|socket head counterbore)/.exec(label) ?? []
  if (!m) continue
  SCREWS[m] ??= {}
  SCREWS[m][what.startsWith('clearance') ? what.slice(11) : what === 'tap drill' ? 'tap' : 'bore'] = d
}
/** The heads of countersunk socket screws (ISO 10642), measured to a sharp edge: 90°, so many mm across. */
const SUNK = { M3: 6.72, M4: 8.96, M5: 11.2, M6: 13.44, M8: 17.92, M10: 22.4, M12: 26.88 }
for (const [m, d] of Object.entries(SUNK)) SCREWS[m].sink = d
export const FITS = ['fine', 'medium', 'coarse']
export const FORMS = ['plain', 'bored', 'sunk', 'tapped']
/** The screws a form has sizes for. */
export const screwsFor = (form) => Object.keys(SCREWS).filter((m) => ({ plain: 'medium', bored: 'bore', sunk: 'sink', tapped: 'tap' })[form] in SCREWS[m])

/**
 * The sizes a screw gives a hole: { form, screw, fit, d: the hole's diameter, D: its head's, deep: how deep the head sits
 * (a socket head is as high as its screw is thick, ISO 4762), angle: the countersink's }. depth: null, all the way through.
 */
export function sizesFor({ form, screw, fit = 'medium', depth = null }) {
  const s = SCREWS[screw]
  return {
    form,
    screw,
    fit,
    depth,
    d: form === 'tapped' ? s.tap : s[fit],
    ...(form === 'bored' ? { D: s.bore, deep: Number(screw.slice(1)) } : {}),
    ...(form === 'sunk' ? { D: s.sink, angle: 90 } : {}),
  }
}

// ---- off the scan

/** Two round faces belong to one hole where their axes lie this near: degrees, and mm or a share of the smaller's radius. */
const AXIS_DEG = 3
const AXIS_MM = 0.25
/** A hole goes at least so far round, a share of the circle: less is a corner's round or a slot's end. */
const ROUND_SHARE = 0.55
/** A head is wider than its hole by this at least, a share: less is a broken edge. */
const WIDER = 1.2

/** How a round or coned region stands on an axis, off places spread over it: { lo, hi, h, r }: its ends along the axis from `at`, and its middle place's height and radius. */
export function onAxis(P, at, axis) {
  const list = []
  for (let i = 0; i < P.length; i += 3) {
    const w = [P[i] - at[0], P[i + 1] - at[1], P[i + 2] - at[2]]
    const h = dot(w, axis)
    list.push([h, Math.hypot(...w.map((x, k) => x - h * axis[k]))])
  }
  list.sort((a, b) => a[0] - b[0])
  const mean = (part, k) => part.reduce((s, x) => s + x[k], 0) / part.length
  const some = Math.ceil(list.length / 4)
  return { lo: list[0][0], hi: list.at(-1)[0], h: mean(list, 0), r: mean(list, 1), opens: Math.sign(mean(list.slice(-some), 1) - mean(list.slice(0, some), 1)) }
}

const turned = (r, dir) => (dot(r.axis, dir) >= 0 ? r : { ...r, axis: r.axis.map((x) => -x), lo: -r.hi, hi: -r.lo, rLo: r.rHi, rHi: r.rLo, openLo: r.openHi, openHi: r.openLo, capLo: r.capHi, capHi: r.capLo })
/** Whether b stands on a's axis (a unit vector up along it). */
function coaxial(a, b, up) {
  if (Math.abs(dot(b.axis, up)) < Math.cos(AXIS_DEG * DEG)) return false
  const w = b.at.map((x, i) => x - a.at[i])
  const h = dot(w, up)
  return Math.hypot(...w.map((x, i) => x - h * up[i])) < Math.max(AXIS_MM, 0.05 * a.r)
}
/**
 * A wall cut into several regions by the scan's noise is one wall: the pieces on one axis, of one size, that meet along it, or whose
 * facing ends no face closes: the middle of a deep hole that the scanner did not see.
 */
function joined(regions) {
  const out = []
  for (const r of [...regions].sort((a, b) => b.area - a.area)) {
    let mine = { ...r, ids: [r.id], seen: r.hi - r.lo }
    for (let i = 0; i < out.length; i++) {
      const o = out[i]
      if (o.kind !== mine.kind || !coaxial(o, mine, o.axis)) continue
      const m = turned(mine, o.axis)
      const gap = Math.max(o.lo, m.lo) - Math.min(o.hi, m.hi)
      if (gap > 1 && (o.lo < m.lo ? o.capHi || m.capLo : m.capHi || o.capLo)) continue
      const off = Math.max(0.1, 0.06 * o.r)
      // A cone's radius goes on along it: the two are compared where one of them ends.
      const slope = (o.rHi - o.rLo) / (o.hi - o.lo || 1)
      if (o.kind === 'round' ? Math.abs(o.r - m.r) > off : Math.abs(o.rLo + slope * ((m.lo + m.hi) / 2 - o.lo) - (m.rLo + m.rHi) / 2) > 2 * off) continue
      const [low, high] = [m.lo < o.lo ? m : o, m.hi > o.hi ? m : o]
      mine = { ...o, ids: [...o.ids, ...m.ids], area: o.area + m.area, seen: o.seen + m.seen + Math.min(0, gap), lo: low.lo, rLo: low.rLo, openLo: low.openLo, capLo: low.capLo, hi: high.hi, rHi: high.rHi, openHi: high.openHi, capHi: high.capHi }
      out.splice(i, 1)
      i = -1
    }
    out.push(mine)
  }
  return out
}

/**
 * The holes among a scan's hollow round and coned regions. Each: { id, kind: 'round' | 'cone', r, area, axis, at, lo, hi (its ends, mm along
 * axis from the part's zero), rLo, rHi (a cone's radius at each), openLo, openHi (nothing closes it there), capLo, capHi (a flat face ends it there) }.
 * Out: [{ ids, at: where it begins, dir: into the part, d, D?, deep?, angle?, depth: null right through, form, sides: how much of the circle was scanned }], the widest first.
 */
export function holesOf(regions) {
  const about = joined(regions).filter((r) => share(r) >= ROUND_SHARE).sort((a, b) => a.r - b.r)
  const left = new Set(about)
  const out = []
  for (const bore of about) {
    if (!left.has(bore) || bore.kind !== 'round') continue
    left.delete(bore)
    // The way round that points most along an axis of the part, for the end it is said to begin at where both are open.
    const k = [0, 1, 2].reduce((m, i) => (Math.abs(bore.axis[i]) > Math.abs(bore.axis[m]) ? i : m), 0)
    const up = bore.axis[k] < 0 ? bore.axis.map((x) => -x) : bore.axis
    const b = turned(bore, up)
    const mine = [...left].filter((r) => {
      if (!coaxial(b, r, up)) return false
      const o = turned(r, up)
      return Math.max(o.lo, b.lo) - Math.min(o.hi, b.hi) < Math.max(1, b.r)
    }).map((r) => turned(r, up))
    const wide = (o) => (o.kind === 'round' ? o.r : Math.max(o.rLo, o.rHi))
    const mid = (o) => (o.lo + o.hi) / 2
    const rounds = mine.filter((o) => o.kind === 'round' && o.r >= WIDER * b.r)
    // The head lies next to the bore: the narrowest of the wider ones.
    const head = rounds[0] ?? mine.filter((o) => o.kind === 'cone' && wide(o) >= WIDER * b.r).sort((x, y) => wide(y) - wide(x))[0] ?? null
    // It begins where its head is, else where it is open.
    const top = head ? mid(head) > mid(b) : b.openHi || !b.openLo
    const s = top ? 1 : -1
    const end = (o, begins) => (begins === top ? o.hi : o.lo)
    const begin = head ? end(head, true) : end(b, true)
    const through = top ? b.openLo : b.openHi
    const line = b.at.map((x, i) => x - dot(b.at, up) * up[i])
    const size = head?.kind === 'cone' ? { D: 2 * wide(head), angle: 2 * head.halfAngle } : head ? { D: 2 * head.r, deep: Math.abs(begin - end(head, false)) } : {}
    const ids = [b, ...(head ? [head] : [])].flatMap((o) => o.ids)
    out.push({ ids, at: line.map((x, i) => x + begin * up[i]), dir: up.map((x) => -s * x + 0), d: 2 * b.r, ...size, form: !head ? 'plain' : head.kind === 'cone' ? 'sunk' : 'bored', depth: through ? null : Math.abs(begin - end(b, false)), sides: share(b) })
    for (const r of about) if (ids.includes(r.ids[0])) left.delete(r)
  }
  return out.sort((a, b) => b.d - a.d)
}
const share = (r) => {
  const mid = r.kind === 'cone' ? ((r.rLo + r.rHi) / 2) * Math.hypot(r.seen, r.rHi - r.rLo) : r.r * r.seen
  return r.area / (2 * Math.PI * mid || 1)
}

/** A reading put at the standard size, else the round one, within what the scan can say (T, mm); else as it was read. */
function near(v, standard, T) {
  if (standard !== undefined && Math.abs(v - standard) <= Math.max(T, 0.1)) return standard
  for (const step of [0.5, 0.1]) if (Math.abs(v - Math.round(v / step) * step) <= T / 2) return r3(Math.round(v / step) * step)
  return r3(v)
}
/** The screw a hole that was read takes, and its sizes by that screw's: a spec as sizesFor gives, screw null where none is near. */
export function specOf(hole, T = 0.1) {
  const wide = Math.max(2 * T, 0.2)
  const clears = (m) => FITS.map((f) => ({ m, f, off: Math.abs(SCREWS[m][f] - hole.d) })).sort((a, b) => a.off - b.off)[0]
  const list = screwsFor(hole.form).map(clears).filter((x) => x.off <= wide && (hole.form !== 'bored' || Math.abs(SCREWS[x.m].bore - hole.D) <= 2 * wide))
  const best = list.sort((a, b) => a.off - b.off)[0] ?? null
  const s = best ? SCREWS[best.m] : {}
  return {
    form: hole.form,
    screw: best?.m ?? null,
    fit: best?.f ?? 'medium',
    d: near(hole.d, best ? s[best.f] : undefined, T),
    ...(hole.form === 'plain' ? {} : { D: near(hole.D, hole.form === 'bored' ? s.bore : s.sink, T) }),
    ...(hole.form === 'bored' ? { deep: near(hole.deep, best ? Number(best.m.slice(1)) : undefined, T) } : {}),
    ...(hole.form === 'sunk' ? { angle: [82, 90, 100, 118, 120].find((a) => Math.abs(a - hole.angle) <= 2) ?? r3(hole.angle) } : {}),
    depth: hole.depth === null ? null : near(hole.depth, undefined, T),
  }
}
/** Holes of one size are one row: [{ spec, places: [{ at, dir, … }] }], the most first. */
export function kindsOf(holes, T) {
  const kinds = new Map()
  for (const h of holes) {
    const spec = specOf(h, T)
    const key = JSON.stringify(spec)
    if (!kinds.has(key)) kinds.set(key, { spec, places: [] })
    kinds.get(key).places.push(h)
  }
  return [...kinds.values()].sort((a, b) => b.places.length - a.places.length)
}

// ---- how it is made

/** What is wrong with a spec: 'd', 'D', 'deep', 'angle' or 'depth', the number at fault; null where nothing is. */
export function wrongIn({ form, d, D, deep, angle, depth }) {
  if (!(d > 0)) return 'd'
  if ((form === 'bored' || form === 'sunk') && !(D > d)) return 'D'
  if (form === 'bored' && !(deep > 0)) return 'deep'
  if (form === 'sunk' && !(angle > 10 && angle < 170)) return 'angle'
  if (depth !== null && !(depth > (form === 'bored' ? deep : 0))) return 'depth'
  return null
}
/** How deep a countersink goes. */
export const sinkDepth = ({ d, D, angle }) => (D - d) / 2 / Math.tan((angle / 2) * DEG)

/**
 * The features of one hole, in order: at (where it begins, on a flat face of the body: face), dir (into it). words: their names, by part.
 * A counterbore first, then the bore from its floor; a countersink as a chamfer of the bore's edge. turned: the chamfer counted from its other face.
 * Faces and edges a feature here makes are asked for by where they must lie.
 */
export function featuresOf(spec, { at, dir, face }, { body, words, thread = false, turned = false }) {
  const p3 = (p) => p.map((x) => Math.round(x * 1e4) / 1e4 + 0)
  const down = (h) => at.map((x, i) => x + h * dir[i])
  const out = []
  const from = spec.form === 'bored' ? spec.deep : 0
  if (from) out.push({ kind: 'hole', name: words.head, body, axis: { kind: 'point', face, at: p3(at) }, radius: r3(spec.D / 2), depth: r3(spec.deep) })
  const floor = p3(down(from))
  out.push({ kind: 'hole', name: words.bore, body, axis: { kind: 'point', face: from ? { near: { at: floor, radius: 0.1 }, kind: 'plane' } : face, at: floor }, radius: r3(spec.d / 2), depth: spec.depth === null ? null : r3(spec.depth - from) })
  const side = unit(Math.abs(dir[2]) < 0.9 ? [dir[1], -dir[0], 0] : [0, dir[2], -dir[1]])
  const onEdge = at.map((x, i) => x + (spec.d / 2) * side[i])
  if (spec.form === 'sunk') {
    const [out1, in1] = [r3((spec.D - spec.d) / 2), r3(sinkDepth(spec))]
    out.push({ kind: 'chamfer', name: words.head, body, edges: [{ through: { at: p3(onEdge), within: 0.05 }, kind: 'circle' }], ...(Math.abs(out1 - in1) < 1e-3 ? { distance: out1 } : { mode: 'twoDistances', distance: turned ? in1 : out1, distance2: turned ? out1 : in1 }) })
  }
  if (spec.form === 'tapped' && thread) out.push({ kind: 'thread', name: words.thread, body, face: { coaxial: { at: p3(at), dir }, kind: 'cylinder', diameter: spec.d }, standard: 'metric', size: spec.screw })
  return out
}
/** What a countersink of these legs takes out of the part, mm³: out along the face, in along the hole. */
export const sinkVolume = ({ d, D, angle }) => {
  const [a, b, r] = [(D - d) / 2, sinkDepth({ d, D, angle }), d / 2]
  return Math.PI * a * b * (r + a / 3)
}
