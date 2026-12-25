// SPDX-License-Identifier: AGPL-3.0-only
// "Make a feature here" (ROADMAP A1): a feature off one of the scan's own faces,
// as the run read them (regions.js, regions.json). A bore is a hole cut along its
// axis, as far as the scan shows its wall; a boss a cylinder joined to the part; a
// flat face a cut of the part by its plane, what lies past it taken off; a cone or
// a sphere turned about its axis, cut where the scan is hollow there; a hexagon (a
// hex socket or boss, SR7) six sides across its flats, square to its axis, cut or joined
// as a bore or a boss is, over the length its strips run; a freeform
// surface fitted through the scan's points on it and the part cut to it, what lies
// past it taken off, within the surface's own outline. A change like any other (model.js planEdits and applyEdits): checked before it is kept.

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
/** And this far on past a face of the part inside its outside, mm: read at each of these past the wall's end, and no nearer what stands behind than the one before. */
const ON = [0.3, 0.5, 0.75, 1]

/** A face as the page sends it, checked: { kind, … } or a reason. */
export function checkFace(f) {
  if (f?.kind === 'plane') return num3(f.normal) && num3(f.point) && Math.hypot(...f.normal) > 0.5 ? { kind: 'plane', normal: unit(f.normal), point: f.point } : 'That flat face has no place.'
  if (f?.kind === 'cylinder') {
    const ok = num3(f.axis) && num3(f.centre) && Math.hypot(...f.axis) > 0.5 && f.radius > 0 && f.radius < 500 && num3(f.box?.min) && num3(f.box?.max) && ['bore', 'boss'].includes(f.side)
    return ok ? { kind: 'cylinder', side: f.side, axis: unit(f.axis), centre: f.centre, radius: f.radius, box: { min: f.box.min, max: f.box.max } } : 'That round face has no place.'
  }
  if (f?.kind === 'hexagon') {
    const ok = num3(f.axis) && num3(f.centre) && num3(f.flatDir) && Math.hypot(...f.axis) > 0.5 && f.across > 0 && f.across < 1000 && num3(f.box?.min) && num3(f.box?.max) && ['bore', 'boss'].includes(f.side)
    const axis = ok ? unit(f.axis) : null
    // A flat's way out, square to the axis.
    const out = ok ? f.flatDir.map((v, k) => v - dot(f.flatDir, axis) * axis[k]) : null
    if (!ok || !(Math.hypot(...out) > 0.5 * Math.hypot(...f.flatDir)) || !(Math.hypot(...f.flatDir) > 0.5)) return 'That hexagon has no place.'
    // Its corners: as read, but never inside its flats nor past sharp ones.
    const sharp = f.across / Math.sqrt(3)
    const corner = f.corner >= f.across / 2 && f.corner <= sharp ? f.corner : sharp
    // Its ends along the axis from its centre, where they were read (regions.js hexagonsOfFlats).
    const own = Array.isArray(f.ends) && f.ends.length === 2 && f.ends.every((v) => Number.isFinite(v) && Math.abs(v) < 2000) && f.ends[1] - f.ends[0] > 0.1
    return { kind: 'hexagon', side: f.side, axis, centre: f.centre, across: f.across, corner, flatDir: unit(out), box: { min: f.box.min, max: f.box.max }, ...(own ? { ends: f.ends } : {}) }
  }
  if (f?.kind === 'cone') {
    const ok = num3(f.axis) && num3(f.centre) && Math.hypot(...f.axis) > 0.5 && f.radius > 0 && f.radius < 500 && f.halfAngle > 0 && f.halfAngle < 89 && num3(f.box?.min) && num3(f.box?.max) && ['bore', 'boss'].includes(f.side)
    return ok ? { kind: 'cone', side: f.side, axis: unit(f.axis), centre: f.centre, radius: f.radius, halfAngle: f.halfAngle, box: { min: f.box.min, max: f.box.max } } : 'That cone has no place.'
  }
  if (f?.kind === 'freeform') {
    const ok = num3(f.normal) && Math.hypot(...f.normal) > 0.5 && num3(f.box?.min) && num3(f.box?.max) && [0, 1, 2].every((k) => f.box.max[k] >= f.box.min[k]) && [0, 1, 2].some((k) => f.box.max[k] - f.box.min[k] > 0.5)
    return ok ? { kind: 'freeform', normal: unit(f.normal), box: { min: f.box.min, max: f.box.max } } : 'That freeform surface has no place.'
  }
  if (f?.kind === 'sphere') return num3(f.centre) && f.radius > 0 && f.radius < 500 && ['bore', 'boss'].includes(f.side) ? { kind: 'sphere', side: f.side, centre: f.centre, radius: f.radius, axis: [0, 0, 1] } : 'That sphere has no place.'
  return 'Pick a flat or a round face.'
}

/** What the feature is called: "Bore Ø6", "Boss Ø12", "Hex socket 10 AF" (across flats), "Cut by a face". */
export const faceWord = (f) => (f.kind === 'plane' ? 'Cut by a face' : f.kind === 'hexagon' ? `Hex ${f.side === 'bore' ? 'socket' : 'boss'} ${Number(f.across.toFixed(3))} AF` : f.kind === 'freeform' ? 'Cut to a surface' : f.kind === 'cone' ? `${f.side === 'bore' ? 'Conical hole' : 'Cone'} ${Number((2 * f.halfAngle).toFixed(1))}°` : f.kind === 'sphere' ? `${f.side === 'bore' ? 'Hollow sphere' : 'Sphere'} R${Number(f.radius.toFixed(3))}` : `${f.side === 'bore' ? 'Bore' : 'Boss'} Ø${Number((2 * f.radius).toFixed(3))}`)

/** How far a box runs along a direction through a point. */
function reach({ min, max }, p, d) {
  const ts = []
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) ts.push(dot([x - p[0], y - p[1], z - p[2]], d))
  return [Math.min(...ts), Math.max(...ts)]
}
/** The ends of a round face along its axis: its box's, less what its own roundness adds (a hexagon's, out to its corners). */
export function ends(f) {
  if (f.ends) return f.ends
  const [lo, hi] = reach(f.box, f.centre, f.axis)
  const over = (f.kind === 'hexagon' ? f.corner : f.radius) * f.axis.reduce((s, v) => s + Math.abs(v) * Math.sqrt(Math.max(0, 1 - v * v)), 0)
  return hi - lo > 2 * over ? [lo + over, hi - over] : [lo, hi]
}

/**
 * The features a face is made into on a body, in order: [{ kind, … }]. body: { name, bounds }; inside(points): for each,
 * whether it is in the part (reverse.body.probe), or null where that is not known.
 */
export async function faceFeatures(f, { body, bounds, name, inside, frameOf = null, bores = async () => [] }) {
  if (f.kind === 'plane') {
    return [{ kind: 'cutPlane', name, body, plane: { kind: 'oriented', point: f.point.map(r4), normal: f.normal.map((v) => Number(v.toFixed(8)) + 0) }, keep: -1 }]
  }
  if (f.kind === 'cone' || f.kind === 'sphere') return turned(f, { body, bounds, name, inside, frameOf })
  if (f.kind === 'freeform') return surfaceCut(f, { body, name })
  let [lo, hi] = ends(f)
  const part = bounds ? reach(bounds, f.centre, f.axis) : null
  if (f.side === 'bore') {
    // Its mouth: on through the part's outside, so no skin is left over it.
    const [first, last] = [part && part[0] < lo + 1e-9 && lo - part[0] < MOUTH, part && hi - 1e-9 < part[1] && part[1] - hi < MOUTH]
    const on = await pastFaces(f, first ? null : lo, last ? null : hi, inside)
    lo = first ? part[0] - 1 : on[0]
    hi = last ? part[1] + 1 : on[1]
  } else {
    // Its foot: a little into the part, so that the two meet.
    const at = await inside([along(f.centre, f.axis, lo - 0.3), along(f.centre, f.axis, hi + 0.3)])
    if (at?.[0]) lo -= 0.5
    if (at?.[1]) hi += 0.5
  }
  const op = f.side === 'bore' ? 'cut' : 'join'
  const made = f.kind === 'hexagon' ? await hexagon(f, lo, hi, name, op, body, frameOf) : [...cylinder(f.centre, f.axis, f.radius, lo, hi, name, op, body)]
  // A boss's holes lie inside its circle, or inside a hexagon's flats.
  const inner = f.kind === 'hexagon' ? f.across / 2 : f.radius
  // A boss joined over the part's own holes fills them where it stands: each drilled again there, as far as it went.
  if (f.side === 'boss')
    for (const [k, b] of (await bores()).entries()) {
      const [blo, bhi] = [dot(sub(b.center, f.centre), f.axis) - b.length / 2, dot(sub(b.center, f.centre), f.axis) + b.length / 2]
      const off = sub(sub(b.center, f.centre), f.axis.map((v) => v * dot(sub(b.center, f.centre), f.axis)))
      const [from, to] = [Math.max(lo, blo), Math.min(hi, bhi)]
      if (b.side !== 'bore' || Math.abs(dot(b.axis, f.axis)) < 0.999 || Math.hypot(...off) + b.radius > inner + 1e-6 || to - from < 0.01) continue
      made.push(...cylinder(along(f.centre, f.axis, dot(sub(b.center, f.centre), f.axis) * 0).map((v, j) => v + off[j]), f.axis, b.radius, from - 0.01, to + 0.01, `${name} hole ${k + 1}`, 'cut', body))
    }
  return made
}

const sub = (a, b) => a.map((v, k) => v - b[k])

/**
 * The ends of a cut along a face's axis, each on past the face it opens on where that is lower than the part's outside — a
 * flange's, under its boss: the part itself says, nothing of it a little way on. One that ends in the part, its floor thicker than the first of ON, is as it was; null: not asked.
 */
async function pastFaces(f, lo, hi, inside) {
  const asked = [[lo, -1], [hi, 1]].filter(([t]) => t !== null)
  const at = asked.length ? await inside(asked.flatMap(([t, way]) => ON.map((h) => along(f.centre, f.axis, t + way * h)))) : null
  const clear = (k) => {
    const read = ON.map((_, j) => at?.[k * ON.length + j] === false)
    const n = read.indexOf(false)
    return n < 0 ? ON.at(-1) : n > 0 ? ON[n - 1] : 0
  }
  const on = new Map(asked.map(([t, way], k) => [way, t + way * clear(k)]))
  return [on.get(-1) ?? null, on.get(1) ?? null]
}

/** The scan's points read this far round a freeform surface's box, mm: its strips' boxes stop short of its edge by their scatter. */
const SURFACE_PAD = 0.5
/** Its points face within this of its mean normal, °: a surface bent further round is no one height field. */
const SURFACE_FACING = 70
/** The part cut within this of the surface's box, mm: what was fitted cuts, not its margin carried on to the part's sides. */
const SURFACE_WITHIN = 1
/** What stands past the surface is cut off this far past the box's depth along it, mm. */
const SURFACE_PAST = 2

/**
 * A freeform surface (regions.js freeform, its mean normal): a surface fitted through the scan's points in its box facing
 * its way, the points standing off it left out, and what stands past it cut off within its box. Not a split of the part
 * by the surface: on a part of many faces the kernel takes minutes over that. The surface is thickened outward into a
 * slab, the slab trimmed to a prism round the box (the surface carries on past its points), and the part cut by what
 * is left; the prism and the slab go into the cut, and the sheet is put out of view.
 */
function surfaceCut(f, { body, name }) {
  const sheet = `${name} surface`
  const dir = f.normal.map((v) => Number(v.toFixed(8)) + 0)
  const box = { min: f.box.min.map((v) => r4(v - SURFACE_PAD)), max: f.box.max.map((v) => r4(v + SURFACE_PAD)) }
  // The slab as deep as the box runs along the surface's normal, and a little more.
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [0, 1, 2].map((i) => ((k >> i) & 1 ? box.max[i] : box.min[i])))
  const along = corners.map((p) => dot(p, dir))
  const thickness = r4(Math.max(...along) - Math.min(...along) + SURFACE_PAST)
  // The prism stands along the axis nearest the normal, over the box grown by SURFACE_WITHIN, through the slab's depth.
  const ax = [0, 1, 2].reduce((a, k) => (Math.abs(dir[k]) > Math.abs(dir[a]) ? k : a), 0)
  const lo = box.min.map((v) => r4(v - SURFACE_WITHIN))
  const hi = box.max.map((v) => r4(v + SURFACE_WITHIN))
  lo[ax] = hi[ax] = r4(box.min[ax] - thickness)
  const depth = r4(box.max[ax] - box.min[ax] + 2 * thickness)
  const [slab, outline, prism] = [`${name} slab`, `${name} outline`, `${name} prism`]
  return [
    { kind: 'surface', name: sheet, region: { box, normal: { dir, withinDeg: SURFACE_FACING } }, fit: { robust: true, normal: dir }, shape: 'freeform' },
    { kind: 'thicken', name: slab, sheet, thickness, side: 'out', op: 'new' },
    { kind: 'sketch', name: outline, plane: { kind: 'world', axis: 'xyz'[ax], offset: lo[ax] }, sketch: { shapes: [{ kind: 'rectangle', from: lo, to: hi, world: true }] } },
    { kind: 'extrude', name: prism, sketchId: outline, regions: 'all', extent: { kind: 'distance', from: 0, to: depth }, op: 'new' },
    { kind: 'boolean', name: `${slab} trimmed`, op: 'intersect', body: slab, tool: prism },
    { kind: 'boolean', name, op: 'cut', body, tool: slab },
  ]
}

/** A cylinder along an axis from lo to hi along it, as a circle and an extrude both ways from its middle. */
function cylinder(centre, axis, radius, lo, hi, name, op, body) {
  const sketch = `${name} circle`
  const mid = along(centre, axis, (lo + hi) / 2).map(r4)
  return [
    { kind: 'sketch', name: sketch, plane: { kind: 'oriented', point: mid, normal: axis.map((v) => Number(v.toFixed(8)) + 0) }, sketch: { shapes: [{ kind: 'circle', center: mid, world: true, radius: r4(radius) }] } },
    { kind: 'extrude', name, sketchId: sketch, regions: 'all', extent: { kind: 'symmetric', total: r4(hi - lo) }, op, target: body },
  ]
}

/**
 * A hexagon along its axis from lo to hi along it: six sides across its flats on the plane square to the axis through
 * their middle, one flat facing flatDir, and an extrude both ways from there. Drawn as the sketch's own polygon, sized
 * across its flats (circumscribed), turned on the plane's frame (frameOf, reverse.plane.describe); with no frame, its six
 * corners as world points joined.
 */
async function hexagon(f, lo, hi, name, op, body, frameOf) {
  const sketch = `${name} hexagon`
  const normal = f.axis.map((v) => Number(v.toFixed(8)) + 0)
  const mid = along(f.centre, f.axis, (lo + hi) / 2).map(r4)
  const plane = { kind: 'oriented', point: mid, normal }
  const frame = frameOf ? await frameOf(plane) : null
  let shape
  if (num3(frame?.basisU) && num3(frame?.basisV)) {
    const angleDeg = (Math.atan2(dot(f.flatDir, frame.basisV), dot(f.flatDir, frame.basisU)) * 180) / Math.PI
    shape = { kind: 'polygon', center: mid, world: true, sides: 6, fit: 'circumscribed', radius: r4(f.across / 2), angleDeg: r4(angleDeg) }
  } else {
    const w = [f.axis[1] * f.flatDir[2] - f.axis[2] * f.flatDir[1], f.axis[2] * f.flatDir[0] - f.axis[0] * f.flatDir[2], f.axis[0] * f.flatDir[1] - f.axis[1] * f.flatDir[0]]
    const r = f.across / Math.sqrt(3)
    const points = [0, 1, 2, 3, 4, 5].map((k) => {
      const t = ((2 * k + 1) * Math.PI) / 6
      return mid.map((v, j) => r4(v + r * (Math.cos(t) * f.flatDir[j] + Math.sin(t) * w[j])))
    })
    shape = { kind: 'polyline', points, closed: true, world: true }
  }
  return [
    { kind: 'sketch', name: sketch, plane, sketch: { shapes: [shape] } },
    { kind: 'extrude', name, sketchId: sketch, regions: 'all', extent: { kind: 'symmetric', total: r4(hi - lo) }, op, target: body },
  ]
}

/** A cone's or a sphere's half profile turned about its axis: cut, or joined. frameOf(plane): the plane's frame (reverse.plane.describe). */
async function turned(f, { body, bounds, name, inside, frameOf }) {
  const n = Math.abs(f.axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  // A plane through the axis: square to it and to another way.
  const c = [f.axis[1] * n[2] - f.axis[2] * n[1], f.axis[2] * n[0] - f.axis[0] * n[2], f.axis[0] * n[1] - f.axis[1] * n[0]]
  const normal = unit(c).map((v) => Number(v.toFixed(8)) + 0)
  const plane = { kind: 'oriented', point: f.centre.map(r4), normal }
  const frame = await frameOf(plane)
  const out = unit([normal[1] * f.axis[2] - normal[2] * f.axis[1], normal[2] * f.axis[0] - normal[0] * f.axis[2], normal[0] * f.axis[1] - normal[1] * f.axis[0]])
  const uv = (h, r) => {
    const p = along(along(f.centre, f.axis, h), out, r)
    return [frame.basisU, frame.basisV].map((b) => r4(dot(b, p.map((v, k) => v - frame.origin[k]))))
  }
  const line = (a, b, more = {}) => ({ kind: 'line', a: uv(...a), b: uv(...b), ...more })
  let entities
  if (f.kind === 'sphere') {
    const [top, side, bottom] = [uv(f.radius, 0), uv(0, f.radius), uv(-f.radius, 0)]
    const mid = uv(0, 0)
    const angle = (p) => Math.atan2(p[1] - mid[1], p[0] - mid[0])
    let sweep = angle(top) - angle(bottom)
    while (sweep <= 0) sweep += 2 * Math.PI
    // Counter-clockwise from the bottom through the side, or from the top: the half the side is on.
    const through = (angle(side) - angle(bottom) + 4 * Math.PI) % (2 * Math.PI) < sweep
    entities = [line([-f.radius - 1, 0], [f.radius + 1, 0], { construction: true, id: 1 }), { kind: 'line', a: bottom, b: top, id: 2 }, { kind: 'arc', c: mid, r: r4(f.radius), start: angle(through ? bottom : top), sweep: through ? sweep : 2 * Math.PI - sweep, id: 3 }]
  } else {
    const over = reach(f.box, f.centre, f.axis)
    let [lo, hi] = over
    const tan = Math.tan((f.halfAngle * Math.PI) / 180)
    // Its box is wider than its axis by its own slant: no further than its tip.
    hi = Math.min(hi, f.radius / tan - 1e-3)
    // Its wide mouth, on through the part's outside, or through the face inside it where it opens (pastFaces).
    const part = bounds ? reach(bounds, f.centre, f.axis) : null
    if (f.side === 'bore' && part && lo - part[0] < MOUTH) lo = part[0] - 1
    else if (f.side === 'bore') [lo] = await pastFaces(f, lo, null, inside)
    const r = (h) => Math.max(0.01, f.radius - h * tan)
    entities = [line([lo - 1, 0], [hi + 1, 0], { construction: true, id: 1 }), line([lo, 0], [lo, r(lo)], { id: 2 }), line([lo, r(lo)], [hi, r(hi)], { id: 3 }), line([hi, r(hi)], [hi, 0], { id: 4 }), line([hi, 0], [lo, 0], { id: 5 })]
  }
  const sketch = `${name} profile`
  return [
    { kind: 'sketch', name: sketch, plane, sketch: { entities } },
    { kind: 'revolve', name, sketchId: sketch, regions: 'all', axis: { kind: 'sketchLine', entity: 1 }, op: f.side === 'bore' ? 'cut' : 'join', target: body },
  ]
}
