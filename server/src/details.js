// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's finishing details, read off the scan as its rounds are:
// the chamfers on the edges its profiles left sharp, the threads on its round
// faces, and the holes that repeat in a pattern (a bolt circle, a row) —
// named in the report and the AI model's brief.
//
// Chamfers: Banana Scan reads the bevel across each sharp edge
// (reverse.body.fillet_read, shape "chamfer"), and an edge a round fits
// better is left to the rounds. Threads: each round face of the part read for
// a thread along its axis (reverse.thread.read), whose answer carries the
// feature for the standard size it matches. Each is a feature the person can
// change in the tree; one the kernel will not build is taken off.

/** Thread reads on at most this many round faces: each reads thousands of scan points. */
export const THREAD_FACES = 12

/** Round faces a thread is looked for on, by radius, mm: M1.6 to M30 and their bores. */
const THREAD_RADII = [0.6, 16]

const r2 = (v) => Math.round(v * 100) / 100

/**
 * A chamfer's distance as built: the standard size the reading names (to the
 * half millimetre) where the scan agrees with it within its own spread, else
 * the reading to 0.05 mm.
 */
export function chamferSize(e) {
  const d = Number(e.distance ?? e.radius)
  if (!(d > 0)) return null
  const n = Number(e.nominal)
  const sigma = Number(e.sigma) || 0
  if (n > 0 && Math.abs(n - d) <= Math.max(0.05, 2 * sigma)) return n
  return Math.max(0.05, Math.round(d * 20) / 20)
}

/** Chamfers on the body's sharp edges where the scan shows a bevel: [{ distance, edges, feature }]. */
export async function chamferEdges({ tryCall, body, log = () => {} }) {
  const read = await tryCall('reverse_body_fillet_read', { body, edges: [{ sharp: true }], shape: 'chamfer' }, { quiet: true })
  const groups = new Map()
  for (const e of read?.json?.edges ?? []) {
    if (!e.chamfer || !Array.isArray(e.mid)) continue
    const d = chamferSize(e)
    if (!d) continue
    const key = d.toFixed(2)
    if (!groups.has(key)) groups.set(key, [])
    // By a point on the edge: each chamfer renumbers the edges.
    groups.get(key).push({ through: { at: e.mid } })
  }
  const made = []
  for (const [d, edges] of groups) {
    const feature = `Chamfer C${Number(d)}`
    const f = await tryCall('reverse_feature_add', { feature: { kind: 'chamfer', name: feature, body, edges, distance: Number(d), skipFailing: true }, detail: 'none' }, { quiet: true })
    if (!f) continue
    if ((f.json?.status ?? 'ok') !== 'ok') {
      await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
      log(`Chamfer C${Number(d)} would not build on the part: left off`)
      continue
    }
    made.push({ distance: Number(d), edges: edges.length, feature })
  }
  if (made.length) log(`Added ${made.length} chamfer${made.length === 1 ? '' : 's'} read off the scan: ${made.map((c) => `C${c.distance} on ${c.edges} edge${c.edges === 1 ? '' : 's'}`).join(', ')}`)
  return made
}

/** Threads on the body's round faces where the scan shows one at a standard size: [{ size, standard, face, internal, feature }]. */
export async function cutThreads({ tryCall, body, log = () => {}, max = THREAD_FACES }) {
  const roundFaces = async () =>
    ((await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies ?? [])
      .flatMap((b) => b.faceList ?? [])
      .filter((f) => f.kind === 'cylinder' && f.radius >= THREAD_RADII[0] && f.radius <= THREAD_RADII[1] && Number.isInteger(f.index ?? f.face))
  // Every round face read first, while the faces are numbered as they stand: one thread per axis and size,
  // however many faces the part has along it (a bolt's shank cut into several by its sections).
  const found = []
  for (const f of (await roundFaces()).slice(0, max)) {
    if (found.some((x) => sameAxis(x.at, f))) continue
    const read = (await tryCall('reverse_thread_read', { axis: { kind: 'face', body, face: f.index ?? f.face }, standard: 'any' }, { quiet: true }))?.json
    // The form for printing is a choice for a part to print, never what a scanned thread is.
    if (!read?.feature || read.feature.standard === 'print45') continue
    found.push({ at: f, read })
  }
  const made = []
  for (const { at, read } of found) {
    // Each thread added renumbers the faces: the face found again by its axis and radius.
    const f = (await roundFaces()).find((x) => sameAxis(at, x))
    if (!f) continue
    const face = f.index ?? f.face
    const feature = { ...read.feature, face }
    const name = `Thread ${feature.size}${made.some((m) => m.size === feature.size) ? ` (${made.filter((m) => m.size === feature.size).length + 1})` : ''}`
    const f2 = await tryCall('reverse_feature_add', { feature: { ...feature, name, body }, detail: 'none' }, { quiet: true })
    if (!f2) continue
    if ((f2.json?.status ?? 'ok') !== 'ok') {
      await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
      log(`${name} would not build on the part: left off`)
      continue
    }
    made.push({ size: feature.size, standard: feature.standard, face, internal: read.internal === true, feature: name })
  }
  if (made.length) log(`Added ${made.length} thread${made.length === 1 ? '' : 's'} read off the scan: ${made.map((t) => `${t.size}${t.internal ? ' (bore)' : ''}`).join(', ')}`)
  return made
}

/**
 * A freeform part's surfaces: Banana Scan's patch network laid out by itself
 * over the whole scan (reverse.network.auto — its creases as crease curves,
 * the regions between cut into cells, a surface fitted to each and sewn).
 * Kept only where the cells close into a solid; else taken off. Returns {
 * body, feature, withinT, rms, cells } or { closed: false, why }.
 */
export async function surfaceBody({ tryCall, scoreOf, log = () => {}, name = 'Surfaces' }) {
  const bodiesNow = async () => (await tryCall('reverse_body_check', {}, { quiet: true }))?.json?.bodies ?? []
  const before = new Set((await bodiesNow()).map((b) => b.name))
  const made = await tryCall('reverse_network_auto', { name, detail: 'none' }, { quiet: true })
  if (!made) return { closed: false, why: 'no region of the scan came out a cell' }
  const body = (await bodiesNow()).find((b) => !before.has(b.name) && b.closed && (Number(b.solids) || 1) >= 1)
  const cells = made.json?.layout?.cells ?? null
  if (made.json?.closed === false || !body) {
    await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
    const why = `its ${cells ?? 'few'} cells did not close into a solid`
    log(`Surfaces laid out over the scan: ${why}; left off`)
    return { closed: false, why }
  }
  const { withinT, rms } = await scoreOf(body.name, { quiet: true })
  log(`Surfaces laid out over the scan${cells ? ` in ${cells} cells` : ''}, sewn into a solid: ${withinT}% of the scan within tolerance`)
  return { body: body.name, feature: name, withinT, rms, cells }
}

/**
 * The ways one skin of a sheet part may face: the six axis directions and the
 * twelve halfway between two of them — a bent sheet's outer skin faces, round
 * a bend, between the faces of its two legs.
 */
export const FLAT_FACINGS = (() => {
  const out = []
  const axes = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]
  out.push(...axes)
  // Two axes square to each other (not one and its opposite): the way halfway between them.
  for (let i = 0; i < axes.length; i++) for (let j = i + 1; j < axes.length; j++) if (axes[i].every((v, k) => v * axes[j][k] === 0)) out.push(axes[i].map((v, k) => Math.round(((v + axes[j][k]) / Math.SQRT2) * 1e4) / 1e4))
  return out
})()

/**
 * A sheet part's flat pattern, from the scan (Banana Scan's mesh.flatten: one
 * skin of the sheet laid out flat as rigidly as it goes): one skin tried per
 * way it may face, the largest pattern whose lengths stretch under maxStretch
 * % kept, exported as a DXF in mm. Returns { file, width, height, area,
 * holes, stretch } or null, the workspace back on the reverse tools.
 */
export async function flatPattern({ tryCall, bounds, file, log = () => {}, maxStretch = 2, facings = FLAT_FACINGS }) {
  if (!bounds?.min || !bounds?.max) return null
  const box = { min: bounds.min.map((v) => v - 1), max: bounds.max.map((v) => v + 1) }
  const flatten = async (facing) => (await tryCall('mesh_flatten', { region: { box, facing, angleDeg: 60 } }, { quiet: true }))?.json ?? null
  let best = null
  // The workspace the run was in, put back after: flatten turns the page to its mesh tools.
  const was = (await tryCall('session_state', {}, { quiet: true }))?.json?.workspace
  try {
    for (const facing of facings) {
      const r = await flatten(facing)
      const stretch = Math.abs(Number(r?.distortion?.lengthPercent ?? Infinity))
      if (!(r?.pattern?.area > 0) || stretch > maxStretch || Number(r.distortion?.flipped) > 0) continue
      if (!best || r.pattern.area > best.r.pattern.area) best = { facing, r, stretch }
    }
    if (!best) {
      log('Flat pattern: no skin of the sheet laid out flat without stretching it')
      return null
    }
    // The best made again, the last made being the one exported.
    if (best.facing !== facings.at(-1) && !(await flatten(best.facing))) return null
    if (!(await tryCall('mesh_export_pattern', { format: 'dxf', path: file }, { quiet: true }))) return null
    const p = best.r.pattern
    const out = { width: Math.round(p.width * 100) / 100, height: Math.round(p.height * 100) / 100, area: Math.round(p.area), holes: p.holes?.length ?? 0, stretch: Math.round(best.stretch * 100) / 100 }
    log(`Flat pattern: ${out.width} × ${out.height} mm, ${out.holes} hole${out.holes === 1 ? '' : 's'}, lengths within ${out.stretch} % of the scan's`)
    return out
  } finally {
    await tryCall('workspace_set', { workspace: was && was !== 'mesh' ? was : 'reverse' }, { quiet: true })
  }
}

/** Two round faces on one axis and of one radius (within 2 %, 0.05 mm at least): one thread's faces. */
export function sameAxis(a, b) {
  const ca = a.center ?? a.centroid
  const cb = b.center ?? b.centroid
  if (!Array.isArray(a.axis) || !Array.isArray(b.axis) || !Array.isArray(ca) || !Array.isArray(cb)) return a.index === b.index
  if (Math.abs(a.radius - b.radius) > Math.max(0.05, 0.02 * a.radius)) return false
  const da = unit(a.axis)
  const db = unit(b.axis)
  if (!da || !db || Math.abs(dot(da, db)) < 0.999) return false
  const d = sub(cb, ca)
  const t = dot(d, da)
  return len(d.map((v, k) => v - t * da[k])) <= Math.max(0.05, 0.02 * a.radius)
}

const sub = (a, b) => a.map((v, i) => v - b[i])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const unit = (a) => {
  const l = len(a)
  return l > 0 ? a.map((v) => v / l) : null
}
const mid = (h) => h.start.map((v, k) => (v + h.end[k]) / 2)

/**
 * Holes that repeat (scanholes.js holes: { dir, start, end, radius }): those
 * of one size along one direction, three or more, on a circle at even angles
 * (a bolt circle) or in a row at an even pitch, within tol mm. Returns
 * [{ kind: 'circular', count, diameter, pcd, center, dir } | { kind:
 * 'linear', count, diameter, pitch, dir, along }].
 */
export function holePatterns(holes, { tol = 0.2 } = {}) {
  const out = []
  const used = new Set()
  for (let i = 0; i < holes.length; i++) {
    if (used.has(i)) continue
    const a = holes[i]
    const da = unit(a.dir)
    if (!da) continue
    const group = [i]
    for (let j = i + 1; j < holes.length; j++) {
      const b = holes[j]
      const db = unit(b.dir)
      if (!used.has(j) && db && Math.abs(b.radius - a.radius) <= Math.max(0.05, 0.03 * a.radius) && Math.abs(dot(da, db)) > 0.995) group.push(j)
    }
    if (group.length < 3) continue
    // The holes' middles projected on the plane square to their direction.
    const pts = group.map((k) => mid(holes[k]))
    const o = pts.reduce((s, p) => s.map((v, k) => v + p[k] / pts.length), [0, 0, 0])
    const flat = pts.map((p) => {
      const d = sub(p, o)
      const t = dot(d, da)
      return d.map((v, k) => v - t * da[k])
    })
    const dia = r2(2 * group.reduce((s, k) => s + holes[k].radius, 0) / group.length)
    // On a circle about their mean, at even angles.
    const radii = flat.map(len)
    const rMean = radii.reduce((s, v) => s + v, 0) / radii.length
    if (rMean > tol && radii.every((r) => Math.abs(r - rMean) <= tol)) {
      const u = unit(flat[0])
      const v = cross(da, u)
      const ang = flat.map((p) => Math.atan2(dot(p, v), dot(p, u))).sort((x, y) => x - y)
      const steps = ang.map((x, k) => (k ? x - ang[k - 1] : x + 2 * Math.PI - ang[ang.length - 1]))
      const even = (2 * Math.PI) / ang.length
      if (steps.every((s) => Math.abs(s - even) * rMean <= tol)) {
        for (const k of group) used.add(k)
        out.push({ kind: 'circular', count: group.length, diameter: dia, pcd: r2(2 * rMean), center: o.map(r2), dir: da.map(r2) })
        continue
      }
    }
    // In a row at an even pitch.
    const along = unit(sub(flat[flat.length - 1], flat[0])) ?? unit(sub(flat[1], flat[0]))
    if (!along) continue
    const off = flat.map((p) => len(sub(p, along.map((c) => c * dot(p, along)))))
    if (!off.every((d) => d <= tol)) continue
    const ts = flat.map((p) => dot(p, along)).sort((x, y) => x - y)
    const gaps = ts.slice(1).map((t, k) => t - ts[k])
    const pitch = gaps.reduce((s, g) => s + g, 0) / gaps.length
    if (pitch > tol && gaps.every((g) => Math.abs(g - pitch) <= tol)) {
      for (const k of group) used.add(k)
      out.push({ kind: 'linear', count: group.length, diameter: dia, pitch: r2(pitch), dir: da.map(r2), along: along.map(r2) })
    }
  }
  return out
}

/** A pattern in words: "4 × Ø6.6 on a Ø40 bolt circle", "3 × Ø5 in a row, 12 mm apart". */
export function patternWords(p) {
  return p.kind === 'circular' ? `${p.count} × Ø${p.diameter} on a Ø${p.pcd} bolt circle` : `${p.count} × Ø${p.diameter} in a row, ${p.pitch} mm apart`
}
