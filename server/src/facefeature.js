// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// "Make a feature here" (ROADMAP A1): a feature off one of the scan's own faces,
// as the run read them (regions.js, regions.json). A bore is a hole cut along its
// axis, as far as the scan shows its wall; a boss a cylinder joined to the part; a
// flat face a cut of the part by its plane, what lies past it taken off. A change
// like any other (model.js planEdits and applyEdits): checked before it is kept.

const num3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const along = (p, d, t) => p.map((v, k) => v + t * d[k])
const r4 = (v) => Number(v.toFixed(4)) + 0
const unit = (v) => {
  const l = Math.hypot(...v)
  return v.map((x) => x / l)
}
/** A bore's wall stops short of its mouth by its edge's scatter, mm: cut on past the part's outside where it is this near it. */
const MOUTH = 1

/** A face as the page sends it, checked: { kind, … } or a reason. */
export function checkFace(f) {
  if (f?.kind === 'plane') return num3(f.normal) && num3(f.point) && Math.hypot(...f.normal) > 0.5 ? { kind: 'plane', normal: unit(f.normal), point: f.point } : 'That flat face has no place.'
  if (f?.kind === 'cylinder') {
    const ok = num3(f.axis) && num3(f.centre) && Math.hypot(...f.axis) > 0.5 && f.radius > 0 && f.radius < 500 && num3(f.box?.min) && num3(f.box?.max) && ['bore', 'boss'].includes(f.side)
    return ok ? { kind: 'cylinder', side: f.side, axis: unit(f.axis), centre: f.centre, radius: f.radius, box: { min: f.box.min, max: f.box.max } } : 'That round face has no place.'
  }
  return 'Pick a flat face, a bore or a boss.'
}

/** What the feature is called: "Bore Ø6", "Boss Ø12", "Cut by a face". */
export const faceWord = (f) => (f.kind === 'plane' ? 'Cut by a face' : `${f.side === 'bore' ? 'Bore' : 'Boss'} Ø${Number((2 * f.radius).toFixed(3))}`)

/** How far a box runs along a direction through a point. */
function reach({ min, max }, p, d) {
  const ts = []
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) ts.push(dot([x - p[0], y - p[1], z - p[2]], d))
  return [Math.min(...ts), Math.max(...ts)]
}
/** The ends of a round face along its axis: its box's, less what its own roundness adds. */
export function ends(f) {
  const [lo, hi] = reach(f.box, f.centre, f.axis)
  const over = f.radius * f.axis.reduce((s, v) => s + Math.abs(v) * Math.sqrt(Math.max(0, 1 - v * v)), 0)
  return hi - lo > 2 * over ? [lo + over, hi - over] : [lo, hi]
}

/**
 * The features a face is made into on a body, in order: [{ kind, … }]. body: { name, bounds }; inside(points): for each,
 * whether it is in the part (reverse.body.probe), or null where that is not known.
 */
export async function faceFeatures(f, { body, bounds, name, inside }) {
  if (f.kind === 'plane') {
    return [{ kind: 'cutPlane', name, body, plane: { kind: 'oriented', point: f.point.map(r4), normal: f.normal.map((v) => Number(v.toFixed(8)) + 0) }, keep: -1 }]
  }
  let [lo, hi] = ends(f)
  const part = bounds ? reach(bounds, f.centre, f.axis) : null
  if (f.side === 'bore') {
    // Its mouth: on through the part's outside, so no skin is left over it.
    if (part && part[0] < lo + 1e-9 && lo - part[0] < MOUTH) lo = part[0] - 1
    if (part && hi - 1e-9 < part[1] && part[1] - hi < MOUTH) hi = part[1] + 1
  } else {
    // Its foot: a little into the part, so that the two meet.
    const at = await inside([along(f.centre, f.axis, lo - 0.3), along(f.centre, f.axis, hi + 0.3)])
    if (at?.[0]) lo -= 0.5
    if (at?.[1]) hi += 0.5
  }
  const sketch = `${name} circle`
  const mid = along(f.centre, f.axis, (lo + hi) / 2).map(r4)
  return [
    { kind: 'sketch', name: sketch, plane: { kind: 'oriented', point: mid, normal: f.axis.map((v) => Number(v.toFixed(8)) + 0) }, sketch: { shapes: [{ kind: 'circle', center: mid, world: true, radius: r4(f.radius) }] } },
    { kind: 'extrude', name, sketchId: sketch, regions: 'all', extent: { kind: 'symmetric', total: r4(hi - lo) }, op: f.side === 'bore' ? 'cut' : 'join', target: body },
  ]
}
