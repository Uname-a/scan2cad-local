// SPDX-License-Identifier: AGPL-3.0-only
// Reference geometry the engine makes from its parents (PARITY.md X10): what
// element_construct is asked for a mean plane, a line parallel to another and
// the scan's furthest place. What is made follows what it was made from. No
// page needed: node tests it.

/** The mean of planes, two or more. */
export const meanOf = (planes) => ({ kind: 'plane', method: 'plane-mean', refs: planes.map((e) => e.id) })

/** The line along another, or along a round one's axis, through a point; along a plane's normal where that is what it is given. */
export const alongOf = (way, point) => ({ kind: 'line', method: way.kind === 'plane' ? 'line-plane-point' : 'line-parallel-point', refs: [way.id, point.id] })

/** The plane that stands across each axis: its normal is the axis's own way (the engine's section/frame.ts). */
const ACROSS = { X: 'YZ', Y: 'XZ', Z: 'XY' }
/** The scan's furthest place, or a plane there. along: '+X', '−Z', or { id } of an element; side: 1 the way it points, −1 against it. */
export function furthestOf(along, side, plane) {
  const axis = typeof along === 'string'
  const kind = plane ? 'plane' : 'point'
  return { kind, method: `${kind}-furthest`, refs: [axis ? ACROSS[along[1]] : along.id], params: { side: axis ? (along[0] === '+' ? 1 : -1) : side } }
}
