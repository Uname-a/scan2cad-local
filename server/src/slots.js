// SPDX-License-Identifier: AGPL-3.0-only
// A slot of the CAD part, or a key of that shape: two flat walls side by side
// and a round end between them at each side, the four faces found together
// (CAPTURE.md Y50, Y46) and read off the scan by the fits of all four
// (featurefit.js): its width between the walls, its length over the ends, as
// the engine's own slot has it, and how far its middle is off.

import { along, axisAt, moveRow, planeAt, planeHit, sizeOf } from './featurefit.js'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How nearly the walls touch the ends' rounds, mm, and run along their axes. */
const TOUCH = 0.01
const ALONG = 1e-4

/** The length of a slot over its two ends' rounds: { kind: 'length', nominal }, or { why } where two faces are not such ends. */
export function lengthOf(a, b) {
  if (a?.kind !== 'cylinder' || b?.kind !== 'cylinder' || a.side !== b.side || a.cut || b.cut) return { why: 'ends' }
  const s = sizeOf(a, b)
  return s.why ? s : { kind: 'length', nominal: s.nominal + a.radius + b.radius }
}

/** The way from one end's axis to the other's, square to them, and how far. */
function run(a, b) {
  const d = sub(b.at, a.at)
  const flat = sub(d, scale(a.axis, dot(d, a.axis)))
  const l = Math.hypot(...flat)
  return { l, dir: l > TOUCH ? scale(flat, 1 / l) : null }
}

/**
 * The slots among a part's faces: groups, its round and flat ones, [{ which, element, meets: Set of face numbers }].
 * [{ ends: [group, group], walls: [group, group], at (its middle), side: 'bore' | 'boss', width, length }].
 */
export function slotsIn(groups) {
  const rounds = groups.filter((g) => g.element.kind === 'cylinder')
  const flats = groups.filter((g) => g.element.kind === 'plane')
  const touch = (g, h) => h.which.some((i) => g.meets.has(i))
  // The flat faces that run into a round one: its axis one radius off them, on the side a slot's or a key's has it.
  const walls = new Map(
    rounds.map((r) => {
      const E = r.element
      const s = E.side === 'bore' ? 1 : -1
      return [r, flats.filter((f) => touch(r, f) && Math.abs(dot(f.element.n, E.axis)) < ALONG && Math.abs(dot(sub(E.at, f.element.at), f.element.n) - s * E.radius) <= TOUCH)]
    }),
  )
  const out = []
  rounds.forEach((a, i) => {
    for (const b of rounds.slice(i + 1)) {
      const size = lengthOf(a.element, b.element)
      if (size.why || Math.abs(a.element.radius - b.element.radius) > TOUCH) continue
      const both = walls.get(a).filter((w) => walls.get(b).includes(w))
      const pair = both.length === 2 && dot(both[0].element.n, both[1].element.n) < -1 + ALONG ? both : null
      if (!pair) continue
      const mid = scale(add(a.element.at, b.element.at), 0.5)
      out.push({ ends: [a, b], walls: pair, at: mid, side: a.element.side, width: 2 * a.element.radius, length: size.nominal })
    }
  })
  return out
}

/**
 * How far a slot's middle is off, by the fits of its ends and walls: { off, ways }, ways the two it can go, along the slot
 * and across it, each { on, move } for its ± as a size's (featurefit.js spread): on, how it moves with each fit's
 * unknowns; move, with the scan as a whole. It can go both at once, so the two ± together are its own.
 */
export function middleOff({ ends: [fa, fb], walls: [wa, wb], at }) {
  const { dir } = run(fa.nominal, fb.nominal)
  const across = wa.nominal.n
  const end = (f) => {
    const z = along(f.element, f.nominal.at)
    return { off: dot(sub(add(f.element.at, scale(f.element.axis, z)), f.nominal.at), dir), g: axisAt(f, dir, z) }
  }
  const [ea, eb] = [end(fa), end(fb)]
  // Midway between the two ends' farthest points, and between the two walls.
  const du = (eb.off + fb.element.radius - fb.nominal.radius + ea.off - fa.element.radius + fa.nominal.radius) / 2
  const dw = (planeHit(wa.element, wa.nominal.at, across) + planeHit(wb.element, wb.nominal.at, across)) / 2
  const part = (g, r) => [r, ...g.slice(1)].map((v) => v / 2)
  const wall = (f) => planeAt(f, f.nominal.at).map((v) => (v * Math.sign(dot(f.nominal.n, across))) / 2)
  return {
    off: Math.hypot(du, dw),
    ways: [
      { on: [[fb, part(eb.g, 1)], [fa, part(ea.g, -1)]], move: moveRow(dir, at) },
      { on: [[wa, wall(wa)], [wb, wall(wb)]], move: moveRow(across, at) },
    ],
  }
}
