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
    // In a grid (pattern2d, below): on the plane square to their direction, two even pitches across.
    const gu = unit(flat.find((p) => len(p) > 1e-6) ?? [1, 0, 0])
    if (gu) {
      const gv = cross(da, gu)
      const g = pattern2d(flat.map((p) => [dot(p, gu), dot(p, gv)]), tol)
      if (g?.kind === 'grid') {
        for (const k of group) used.add(k)
        out.push({ kind: 'grid', count: group.length, diameter: dia, cols: g.cols, rows: g.rows, pitch: r2(g.pitch), pitch2: r2(g.pitch2), dir: da.map(r2) })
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
  if (p.kind === 'grid') return `${p.count} × Ø${p.diameter} in a ${p.cols} × ${p.rows} grid, ${p.pitch} × ${p.pitch2} mm`
  return p.kind === 'circular' ? `${p.count} × Ø${p.diameter} on a Ø${p.pcd} bolt circle` : `${p.count} × Ø${p.diameter} in a row, ${p.pitch} mm apart`
}

// ---- Patterns made exact (ROADMAP A2): circles of a kept sketch that repeat — on a bolt circle, in a row, in
// a grid — moved onto the exact pattern their mean describes, all one size; kept only where the part fits the
// scan as well after. A pattern measured as one is drawn as one: its pitch and circle are numbers that mean something.

const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]]
const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1]
const len2 = (a) => Math.hypot(a[0], a[1])
const r4 = (v) => Number(v.toFixed(4)) + 0

/**
 * The pattern points on a sheet make, within tol mm, or null: { kind: circular | linear | grid, ideal: [[u, v]]
 * in the points' order, and its numbers — circular: centre, radius, count; linear: pitch, count; grid: pitch,
 * pitch2, cols, rows }. Three points at least; a grid two by two at least.
 */
export function pattern2d(pts, tol = 0.2) {
  const n = pts.length
  if (n < 3) return null
  const o = pts.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0])
  // On a circle about their mean, at even angles.
  const radii = pts.map((p) => len2(sub2(p, o)))
  const R = radii.reduce((s, v) => s + v, 0) / n
  if (R > tol && radii.every((r) => Math.abs(r - R) <= tol)) {
    const ang = pts.map((p) => Math.atan2(p[1] - o[1], p[0] - o[0]))
    const order = ang.map((a, i) => i).sort((i, j) => ang[i] - ang[j])
    const even = (2 * Math.PI) / n
    const steps = order.map((i, k) => (k ? ang[i] - ang[order[k - 1]] : ang[i] + 2 * Math.PI - ang[order[n - 1]]))
    if (steps.every((s) => Math.abs(s - even) * R <= tol)) {
      // The turn that best fits them all: the mean of each one's angle less its place in the round.
      const phase = Math.atan2(...order.reduce((s, i, k) => [s[0] + Math.sin(ang[i] - k * even), s[1] + Math.cos(ang[i] - k * even)], [0, 0]))
      const ideal = new Array(n)
      order.forEach((i, k) => (ideal[i] = [o[0] + R * Math.cos(phase + k * even), o[1] + R * Math.sin(phase + k * even)]))
      return { kind: 'circular', count: n, center: o.map(r4), radius: r4(R), ideal: ideal.map((p) => p.map(r4)) }
    }
  }
  // Two directions: the points' principal one, and square to it.
  const sxx = pts.reduce((s, p) => s + (p[0] - o[0]) ** 2, 0)
  const syy = pts.reduce((s, p) => s + (p[1] - o[1]) ** 2, 0)
  const sxy = pts.reduce((s, p) => s + (p[0] - o[0]) * (p[1] - o[1]), 0)
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const e1 = [Math.cos(th), Math.sin(th)]
  const e2 = [-e1[1], e1[0]]
  const t1 = pts.map((p) => dot2(sub2(p, o), e1))
  const t2 = pts.map((p) => dot2(sub2(p, o), e2))
  // Values within tol of each other taken as one, evenly stepped.
  const levels = (ts) => {
    const s = [...ts].sort((a, b) => a - b)
    const out = [[s[0]]]
    for (const t of s.slice(1)) (t - out[out.length - 1][0] <= tol ? out[out.length - 1] : (out.push([]), out[out.length - 1])).push(t)
    return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length)
  }
  const evenly = (ls) => {
    if (ls.length < 2) return { pitch: 0, start: ls[0] ?? 0 }
    const pitch = (ls[ls.length - 1] - ls[0]) / (ls.length - 1)
    return pitch > tol && ls.every((l, k) => Math.abs(l - (ls[0] + k * pitch)) <= tol) ? { pitch, start: ls[0] } : null
  }
  const L1 = levels(t1)
  const L2 = levels(t2)
  const a = evenly(L1)
  const b = evenly(L2)
  if (!a || !b) return null
  const snap = (t, e) => (e.pitch ? e.start + Math.round((t - e.start) / e.pitch) * e.pitch : e.start)
  // Every point on a level of each, and no two on one spot: a row (one level across) or a full grid.
  const cells = new Set(pts.map((p, i) => `${Math.round((t1[i] - a.start) / (a.pitch || 1))},${Math.round((t2[i] - b.start) / (b.pitch || 1))}`))
  if (cells.size !== n || !pts.every((p, i) => Math.abs(snap(t1[i], a) - t1[i]) <= tol && Math.abs(snap(t2[i], b) - t2[i]) <= tol)) return null
  const ideal = pts.map((p, i) => {
    const u = snap(t1[i], a)
    const v = snap(t2[i], b)
    return [o[0] + u * e1[0] + v * e2[0], o[1] + u * e1[1] + v * e2[1]].map(r4)
  })
  if (L2.length === 1) return n >= 3 ? { kind: 'linear', count: n, pitch: r4(a.pitch), ideal } : null
  if (L1.length * L2.length !== n || L1.length < 2) return null
  return { kind: 'grid', count: n, cols: L1.length, rows: L2.length, pitch: r4(a.pitch), pitch2: r4(b.pitch), ideal }
}

/** A sketch's patterns of equal circles: [{ ids, r (their mean), ...pattern2d }]. */
export function sketchPatterns(entities, tol = 0.2) {
  const circles = (entities ?? []).filter((e) => e.kind === 'circle' && !e.construction && Array.isArray(e.c) && e.r > 0)
  const out = []
  const used = new Set()
  for (const a of circles) {
    if (used.has(a.id)) continue
    const group = circles.filter((b) => !used.has(b.id) && Math.abs(b.r - a.r) <= Math.max(0.05, 0.03 * a.r))
    if (group.length < 3) continue
    const p = pattern2d(group.map((c) => c.c), tol)
    if (!p) continue
    for (const c of group) used.add(c.id)
    out.push({ ids: group.map((c) => c.id), r: r4(group.reduce((s, c) => s + c.r, 0) / group.length), was: group.map((c) => ({ id: c.id, c: c.c, r: c.r })), ...p })
  }
  return out
}

/** A sketch's pattern in words: "4 × Ø6.6 on a Ø40 circle", "3 × Ø5 in a row, 12 mm apart", "4 × Ø6.6 in a 2 × 2 grid, 64 × 34 mm". */
export function sketchPatternWords(p) {
  const d = `${p.count} × Ø${r2(2 * p.r)}`
  if (p.kind === 'circular') return `${d} on a Ø${r2(2 * p.radius)} circle`
  if (p.kind === 'linear') return `${d} in a row, ${r2(p.pitch)} mm apart`
  return `${d} in a ${p.cols} × ${p.rows} grid, ${r2(p.pitch)} × ${r2(p.pitch2)} mm`
}

/**
 * The kept sketches' patterns of circles made exact (see above): each sketch read from the feature list, its
 * patterns' circles set to their exact places and one size, the part measured again and the change taken back
 * where it fits the scan worse than withinT less a tenth of a point. Returns [{ sketch, words, ...pattern }] kept.
 */
export async function exactPatterns({ tryCall, sketches, body, T, withinT, score, log = () => {} }) {
  if (!sketches?.length) return []
  const list = (await tryCall('reverse_feature_list', { detail: 'full' }, { quiet: true }))?.json?.features ?? []
  const made = []
  for (const name of sketches) {
    const f = list.find((x) => x.kind === 'sketch' && x.name === name)
    const pats = sketchPatterns(f?.sketch?.entities, Math.max(0.05, 2 * T))
    for (const p of pats) {
      const set = Object.fromEntries(p.ids.map((id, k) => [id, { c: p.ideal[k], r: p.r }]))
      const r = await tryCall('reverse_sketch_edit', { sketch: name, set, detail: 'none' }, { quiet: true })
      if (!r) continue
      const after = await score()
      if (after >= withinT - 0.1) {
        withinT = Math.max(withinT, after)
        made.push({ sketch: name, words: sketchPatternWords(p), withinT: after, ...p, was: undefined })
        log(`Made exact in ${name}: ${sketchPatternWords(p)} (${after}% within ±${T} mm)`)
      } else {
        await tryCall('reverse_sketch_edit', { sketch: name, set: Object.fromEntries(p.was.map((w) => [w.id, { c: w.c, r: w.r }])), detail: 'none' }, { quiet: true })
        log(`Left as fitted in ${name}: ${sketchPatternWords(p)} — exact, the part came out further from the scan (${after}% against ${withinT}%)`)
      }
    }
  }
  return made
}
