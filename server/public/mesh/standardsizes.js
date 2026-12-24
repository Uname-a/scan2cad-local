// SPDX-License-Identifier: AGPL-3.0-only
// The standard sizes a round feature is read against (ISO and ANSI clearance
// holes and tap drills, socket-head counterbores, radial bearings, thread
// blanks, round millimetres), for the report (src/standards.js) and for Studio's
// fits held to an intent (studio/asmeantmaths.js).

const IN = 25.4
const r2 = (x) => Number(x.toFixed(2))

/** Bores: [{ d, label, kind }] — what a round hole of that size is for. */
export const BORES = [
  // ISO 273 clearance holes: fine, medium, coarse.
  ...[
    ['M1.6', 1.7, 1.8, 2.0], ['M2', 2.2, 2.4, 2.6], ['M2.5', 2.7, 2.9, 3.1], ['M3', 3.2, 3.4, 3.6], ['M4', 4.3, 4.5, 4.8], ['M5', 5.3, 5.5, 5.8],
    ['M6', 6.4, 6.6, 7.0], ['M8', 8.4, 9.0, 10.0], ['M10', 10.5, 11.0, 12.0], ['M12', 13.0, 13.5, 14.5], ['M16', 17.0, 17.5, 18.5], ['M20', 21.0, 22.0, 24.0], ['M24', 25.0, 26.0, 28.0],
  ].flatMap(([m, f, md, c]) => [
    { d: f, label: `${m} clearance, fine (ISO 273)`, kind: 'clearance' },
    { d: md, label: `${m} clearance, medium (ISO 273)`, kind: 'clearance' },
    { d: c, label: `${m} clearance, coarse (ISO 273)`, kind: 'clearance' },
  ]),
  // Tap drills for coarse metric threads.
  ...[['M1.6', 1.25], ['M2', 1.6], ['M2.5', 2.05], ['M3', 2.5], ['M4', 3.3], ['M5', 4.2], ['M6', 5.0], ['M8', 6.8], ['M10', 8.5], ['M12', 10.2], ['M16', 14.0], ['M20', 17.5], ['M24', 21.0]].map(([m, d]) => ({ d, label: `${m} tap drill`, kind: 'tap' })),
  // Counterbores for ISO 4762 socket head cap screws.
  ...[['M3', 6.5], ['M4', 8.0], ['M5', 10.0], ['M6', 11.0], ['M8', 15.0], ['M10', 18.0], ['M12', 20.0]].map(([m, d]) => ({ d, label: `${m} socket head counterbore`, kind: 'counterbore' })),
  // ASME B18.2.8 clearance holes, close, normal and loose fit: each the hole's smallest diameter, its nominal drill, in
  // inches, as Machinery's Handbook 31st ed., Table 1a, gives them from ANSI/ASME B18.2.8-1999 (R2017). The normal
  // column held the close values from 1/4" to 1/2", and #6 to #10 matched neither (AUDIT-2026-11-30 V13).
  ...[
    ['#2', 0.094, 0.102, 0.116], ['#4', 0.12, 0.128, 0.144], ['#6', 0.154, 0.17, 0.185], ['#8', 0.18, 0.196, 0.213], ['#10', 0.206, 0.221, 0.238],
    ['1/4"', 0.266, 0.281, 0.297], ['5/16"', 0.328, 0.344, 0.359], ['3/8"', 0.391, 0.406, 0.422], ['1/2"', 0.531, 0.562, 0.609],
    ['5/8"', 0.656, 0.688, 0.734], ['3/4"', 0.781, 0.812, 0.906], ['7/8"', 0.906, 0.938, 1.031], ['1"', 1.031, 1.094, 1.156],
  ].flatMap(([s, c, n, l]) => [
    { d: r2(c * IN), label: `${s} clearance, close (ASME)`, kind: 'clearance' },
    { d: r2(n * IN), label: `${s} clearance, normal (ASME)`, kind: 'clearance' },
    { d: r2(l * IN), label: `${s} clearance, loose (ASME)`, kind: 'clearance' },
  ]),
  // UNC tap drills.
  ...[['#4-40', 0.089], ['#6-32', 0.1065], ['#8-32', 0.136], ['#10-24', 0.1495], ['1/4"-20', 0.201], ['5/16"-18', 0.257], ['3/8"-16', 0.3125], ['1/2"-13', 0.4219]].map(([s, d]) => ({ d: r2(d * IN), label: `${s} UNC tap drill`, kind: 'tap' })),
]

/** Radial ball bearings: designation, bore, outside diameter, width (mm). */
export const BEARINGS = [
  ['MR63', 3, 6, 2.5], ['623', 3, 10, 4], ['624', 4, 13, 5], ['MR105', 5, 10, 4], ['625', 5, 16, 5], ['626', 6, 19, 6], ['688', 8, 16, 5], ['698', 8, 19, 6], ['608', 8, 22, 7], ['609', 9, 24, 7],
  ['6800', 10, 19, 5], ['6900', 10, 22, 6], ['6000', 10, 26, 8], ['6200', 10, 30, 9], ['6001', 12, 28, 8], ['6201', 12, 32, 10], ['6202', 15, 35, 11], ['6203', 17, 40, 12], ['6204', 20, 47, 14],
]

const BEARING_SEATS = BEARINGS.map(([b, , od, w]) => ({ d: od, label: `${b} bearing seat (Ø${od} × ${w})`, kind: 'bearing' }))
// One shaft size for every bearing of that bore: "a 688, 698 or 608 bearing".
const SHAFTS = [...new Set(BEARINGS.map(([, bore]) => bore))].map((bore) => {
  const names = BEARINGS.filter(([, b]) => b === bore).map(([n]) => n)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]
  return { d: bore, label: `shaft for a ${list} bearing (bore Ø${bore})`, kind: 'bearing' }
})
const BLANKS = [1.6, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24].map((m) => ({ d: m, label: `M${m} thread, major diameter`, kind: 'thread' }))

/** Bosses: what a round peg or shaft of that size is. */
export const BOSSES = [...BLANKS, ...SHAFTS]

/** Round millimetres, whole and half: the weakest match, a designer's round number. */
const roundMm = (d) => {
  const n = Math.round(d * 2) / 2
  return n > 0 ? { d: n, label: `Ø${n} mm, a round size`, kind: 'round' } : null
}

// Which kind wins a tie: what the part's own evidence most likely means.
const ORDER = { clearance: 0, tap: 1, counterbore: 2, bearing: 3, thread: 4, round: 5 }

/**
 * The nearest standard to a diameter, for a bore or a boss: { d, label,
 * kind, off } (off = d − the size given). Ties go to the likelier kind.
 * round false: a round size is no standard.
 */
export function nearestStandard(d, side, { round: too = true } = {}) {
  const list = side === 'boss' ? [...BOSSES] : [...BORES, ...BEARING_SEATS]
  const round = too && roundMm(d)
  if (round) list.push(round)
  let best = null
  for (const s of list) {
    const off = Math.abs(s.d - d)
    if (!best || off < best.off - 1e-9 || (Math.abs(off - best.off) < 1e-9 && ORDER[s.kind] < ORDER[best.kind])) best = { ...s, off }
  }
  if (!best) return null
  // What else is just as near — a Ø22 bore is an M20 clearance and a 608 bearing seat: said, not picked silently. Round sizes left out.
  const also = list.filter((s) => s.label !== best.label && s.kind !== 'round' && Math.abs(Math.abs(s.d - d) - best.off) <= 0.005).map((s) => s.label)
  return { d: best.d, label: best.label, kind: best.kind, off: r2(best.d - d), ...(also.length ? { also: also.slice(0, 3) } : {}) }
}

/** A standard named with what is just as near: "M20 clearance … (or 608 bearing seat …)". */
export function nameOf(s) {
  return s ? `${s.label}${s.also?.length ? ` (or ${s.also.join(', ')})` : ''}` : ''
}
