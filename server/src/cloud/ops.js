// SPDX-License-Identifier: AGPL-3.0-only
// The operations a cleanup step can be (CLEANUP.md): each checks its numbers,
// applies itself to the cloud as the steps before it left it, and says what
// it did. Every one is a function of the cloud and its numbers alone, so the
// list of steps can be played again from the scans whenever a step changes;
// and every one keeps the points' order (store.js pick), so the result's
// first N points stay an even sample. Places a step names (a piece to keep, a
// dot to leave) are points in space, never point numbers.

import { checkSelection, countSet, selectionMask } from './select.js'
import { pick } from './store.js'
import { STRAY_SIGMA, overlapMask, simplifyMask, smoothPoints, strayPoints } from './filters.js'
import { baseMask, farMask, findBase, fitPlane, isolationMask } from './clusters.js'
import { DOT_SIZES, dotAt, dotsFromFiles, findDotsOffBase, takeDots } from './dots.js'
import { mergeMask } from './merge.js'

/** A step's note, as the person or the AI model wrote it: at most 200 characters. */
function noteOf(p) {
  return typeof p?.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 200) : null
}

/** A number within [lo, hi], or the default where none is given; throws on anything else. */
function num(v, lo, hi, dflt, what) {
  if (v === undefined || v === null || v === '') return dflt
  const x = Number(v)
  if (!(x >= lo && x <= hi)) throw new Error(`${what}: a number from ${lo} to ${hi}.`)
  return x
}

/** How far across a scan may be made (mm): under a hundredth its points fall together, past 10 km they stand millimetres apart in a 32-bit number. */
const ACROSS = [0.01, 1e7]

const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(Number(x)))

/** Points in space ([[x, y, z] …], at most max). */
function points(list, max, what) {
  if (list === undefined || list === null) return []
  if (!Array.isArray(list) || list.length > max || !list.every(isPoint)) throw new Error(`${what}: at most ${max} points, x y z each.`)
  return list.map((p) => p.map(Number))
}

/** The cloud less the points a mask marks (1: taken away); the order kept. */
function without(cloud, mask) {
  const removed = countSet(mask)
  if (!removed) return { cloud, removed }
  for (let i = 0; i < mask.length; i++) mask[i] ^= 1
  return { cloud: pick(cloud, { mask }), removed }
}

const r3 = (v) => +Number(v).toFixed(3)

/**
 * name → { words (what the list shows), check(params) → params, apply(cloud, params) → { cloud, did } }. did: what
 * it changed, for the list and the report: { removed, … }.
 */
export const OPS = {
  delete: {
    words: 'Delete the selection',
    // fixture: the selection is a clamp against the part the check found (fixture.js, K75), said so on the list.
    check: (p) => ({ selection: checkSelection(p?.selection), note: noteOf(p), ...(p?.fixture === true ? { fixture: true } : {}) }),
    apply(cloud, { selection }) {
      const { cloud: out, removed } = without(cloud, selectionMask(selection, cloud))
      return { cloud: out, did: { removed } }
    },
  },
  keep: {
    words: 'Keep only the selection',
    check: (p) => ({ selection: checkSelection(p?.selection), note: noteOf(p) }),
    apply(cloud, { selection }) {
      const mask = selectionMask(selection, cloud)
      const kept = countSet(mask)
      return { cloud: kept < cloud.count ? pick(cloud, { mask }) : cloud, did: { removed: cloud.count - kept } }
    },
  },

  // K6: points far from their neighbours.
  strays: {
    words: 'Remove stray points',
    check(p) {
      const strength = p?.strength === undefined ? (p?.sigma === undefined ? 'light' : null) : String(p.strength)
      if (strength !== null && !(strength in STRAY_SIGMA)) throw new Error(`Strength: ${Object.keys(STRAY_SIGMA).join(', ')}.`)
      return {
        strength,
        sigma: strength ? STRAY_SIGMA[strength] : num(p.sigma, 0.5, 6, 2.2, 'How far past the mean'),
        k: Math.round(num(p?.k, 4, 32, 8, 'Neighbours')),
        radius: num(p?.radius, 0, 50, null, 'Radius'),
        minNeighbours: Math.round(num(p?.minNeighbours, 0, 100, 0, 'Fewest neighbours')),
        // The strands off a surface's open edges too (hair, CLEANUP.md K6): a choice of its own, off unless asked.
        hair: p?.hair === true,
        note: noteOf(p),
      }
    },
    apply(cloud, p) {
      const r = strayPoints(cloud, p)
      const { cloud: out, removed } = without(cloud, r.mask)
      return { cloud: out, did: { removed, spacing: r3(r.spacing), ...(p.hair ? { strands: r.strands } : {}) } }
    },
  },

  // K7: pieces apart from the rest.
  isolate: {
    words: 'Remove loose pieces',
    check: (p) => ({
      gap: num(p?.gap, 0.01, 50, null, 'Gap'),
      rate: num(p?.rate, 0, 100, 15, 'Isolation rate'),
      keep: points(p?.keep, 50, 'Pieces to keep'),
      remove: points(p?.remove, 50, 'Pieces to remove'),
      note: noteOf(p),
    }),
    apply(cloud, p) {
      const r = isolationMask(cloud, p)
      const { cloud: out, removed } = without(cloud, r.mask)
      return { cloud: out, did: { removed, pieces: r.pieces, piecesRemoved: r.removed.length, gap: r3(r.gap) } }
    },
  },

  // K8: the table or turntable it stood on.
  base: {
    words: 'Remove the base',
    check(p) {
      let plane = null
      if (p?.plane) {
        if (!isPoint(p.plane.point) || !isPoint(p.plane.normal) || !(Math.hypot(...p.plane.normal.map(Number)) > 0)) throw new Error('A base plane needs a point and a normal toward the part.')
        const n = p.plane.normal.map(Number)
        const l = Math.hypot(...n)
        plane = { point: p.plane.point.map(Number), normal: n.map((x) => x / l) }
      } else if (p?.points) {
        // Three points picked on the base, and which side the part is: a fourth point on it, or the plane's normal side.
        const [a, b, c] = points(p.points, 3, 'Three points on the base')
        if (!c) throw new Error('Three points on the base.')
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        const l = Math.hypot(...n)
        if (!(l > 1e-6)) throw new Error('The three points lie on a line: pick them apart.')
        let normal = n.map((x) => x / l)
        if (p.towards && isPoint(p.towards)) {
          const t = p.towards.map(Number)
          if ((t[0] - a[0]) * normal[0] + (t[1] - a[1]) * normal[1] + (t[2] - a[2]) * normal[2] < 0) normal = normal.map((x) => -x)
        }
        plane = { point: a, normal }
      }
      return { plane, tolerance: num(p?.tolerance, 0.01, 10, null, 'Tolerance'), above: num(p?.above, 0, 20, 0, 'Above it'), note: noteOf(p) }
    },
    apply(cloud, p) {
      let plane = p.plane ? { ...p.plane, tolerance: p.tolerance ?? 0.2 } : findBase(cloud, { tolerance: p.tolerance })
      if (!plane) return { cloud, did: { removed: 0, found: false } }
      if (p.tolerance) plane = { ...plane, tolerance: p.tolerance }
      const { cloud: out, removed } = without(cloud, baseMask(cloud, { ...plane, above: p.above }))
      return { cloud: out, did: { removed, found: true, plane: { point: plane.point.map(r3), normal: plane.normal.map((x) => +x.toFixed(5)), tolerance: r3(plane.tolerance) } } }
    },
  },

  // K8: walls and background, far from the part.
  far: {
    words: 'Remove what is far from the part',
    check: (p) => ({
      distance: num(p?.distance, 0.5, 1000, 10, 'Farther than'),
      gap: num(p?.gap, 0.01, 50, null, 'Gap'),
      keep: points(p?.keep, 10, 'The part'),
      note: noteOf(p),
    }),
    apply(cloud, p) {
      const r = farMask(cloud, p)
      const { cloud: out, removed } = without(cloud, r.mask)
      return { cloud: out, did: { removed, part: r.part, gap: r3(r.gap) } }
    },
  },

  // K21: the scan made larger or smaller, by one factor or one an axis, about its middle or the origin.
  scale: {
    words: 'Scale',
    check(p) {
      const axes = p?.factors === undefined || p?.factors === null ? null : p.factors
      if (axes !== null && (!Array.isArray(axes) || axes.length !== 3 || !axes.every((f) => Number(f) >= 0.001 && Number(f) <= 1000))) throw new Error('Factors: three, one an axis, 0.001 to 1000 each.')
      const factor = axes ? null : num(p?.factor, 0.001, 1000, 1, 'Factor')
      const about = p?.about === 'origin' ? 'origin' : 'centre'
      return { factor, factors: axes ? axes.map(Number) : null, about, note: noteOf(p) }
    },
    apply(cloud, p) {
      const f = p.factors ?? [p.factor, p.factor, p.factor]
      const P = cloud.positions
      const n = cloud.count
      // About the middle of its box, or the origin.
      const c = [0, 0, 0]
      let across = 0
      let furthest = 0
      for (let a = 0; a < 3 && n; a++) {
        let lo = Infinity
        let hi = -Infinity
        for (let i = 0; i < n; i++) {
          lo = Math.min(lo, P[3 * i + a])
          hi = Math.max(hi, P[3 * i + a])
        }
        if (p.about === 'centre') c[a] = (lo + hi) / 2
        across = Math.max(across, (hi - lo) * f[a])
        furthest = Math.max(furthest, Math.abs(c[a] + (lo - c[a]) * f[a]), Math.abs(c[a] + (hi - c[a]) * f[a]))
      }
      // Two scales of 0.001 on one another laid every point in one place, and the steps after took hours (AUDIT-2026-11-30 C1).
      if (n > 1 && across > 0 && (across < ACROSS[0] || Math.max(across, furthest) > ACROSS[1])) throw new Error(`Scaled so, the scan would be ${Number(across.toPrecision(3))} mm across: a cleanup works on scans from ${ACROSS[0]} mm to 10 km.`)
      const out = new Float32Array(P.length)
      // How far the furthest point went (CAPTURE.md Y89: every step that moves points says by how much).
      let shifted = 0
      for (let i = 0; i < n; i++) {
        for (let a = 0; a < 3; a++) out[3 * i + a] = c[a] + (P[3 * i + a] - c[a]) * f[a]
        const d = Math.hypot(out[3 * i] - P[3 * i], out[3 * i + 1] - P[3 * i + 1], out[3 * i + 2] - P[3 * i + 2])
        if (d > shifted) shifted = d
      }
      // Normals: unchanged by one factor; by factors an axis, turned as the surface is (by the inverse) and made unit again.
      let normals = cloud.normals
      if (normals && !(f[0] === f[1] && f[1] === f[2])) {
        normals = new Float32Array(normals.length)
        for (let i = 0; i < n; i++) {
          const v = [cloud.normals[3 * i] / f[0], cloud.normals[3 * i + 1] / f[1], cloud.normals[3 * i + 2] / f[2]]
          const l = Math.hypot(...v) || 1
          for (let a = 0; a < 3; a++) normals[3 * i + a] = v[a] / l
        }
      }
      return { cloud: { ...cloud, positions: out, normals }, did: { removed: 0, scaled: f.map(r3), about: c.map(r3), shifted: r3(shifted) } }
    },
  },

  // K28, K68: the part's axes the 3-2-1 way (Shining's order): a flat of it made the base (XY, the part on +Z),
  // a line the X axis (where a side face meets the flat, or two points along an edge), a point of it the origin.
  place: {
    words: 'Set the axes',
    check(p) {
      if (!isPoint(p?.flat)) throw new Error('The axes: a point on the flat to lie on XY.')
      let line = null
      if (p?.line != null) {
        if (isPoint(p.line.flat)) line = { flat: p.line.flat.map(Number) }
        else if (isPoint(p.line.from) && isPoint(p.line.to)) line = { from: p.line.from.map(Number), to: p.line.to.map(Number) }
        else throw new Error('The line: a point on a side face (line.flat), or two points along an edge (line.from, line.to).')
      }
      return { flat: p.flat.map(Number), line, origin: isPoint(p?.origin) ? p.origin.map(Number) : null, reach: num(p?.reach, 0.5, 50, 4, 'Flat round it, mm'), note: noteOf(p) }
    },
    apply(cloud, p) {
      const P = cloud.positions
      const n = cloud.count
      const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
      const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]]
      const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const unit = (u) => {
        const l = Math.hypot(...u)
        return u.map((x) => x / l)
      }
      const every = Math.max(1, Math.floor(n / 50000))
      // A plane fitted to the points round a place, fitted again without those far off it (another face near an
      // edge), its normal turned to the part's side (where most points lie).
      const flatAt = (at, what) => {
        let near = []
        const r2 = p.reach * p.reach
        for (let i = 0; i < n; i++) if ((P[3 * i] - at[0]) ** 2 + (P[3 * i + 1] - at[1]) ** 2 + (P[3 * i + 2] - at[2]) ** 2 <= r2) near.push(i)
        if (near.length < 6) throw new Error(`Too few points round the place given for ${what}: pick it on the face.`)
        let plane = fitPlane(P, near)
        const off = (i) => Math.abs((P[3 * i] - plane.point[0]) * plane.normal[0] + (P[3 * i + 1] - plane.point[1]) * plane.normal[1] + (P[3 * i + 2] - plane.point[2]) * plane.normal[2])
        const rms = Math.sqrt(near.reduce((t, i) => t + off(i) ** 2, 0) / near.length)
        const kept = near.filter((i) => off(i) <= 2.5 * rms)
        if (kept.length >= 6 && kept.length < near.length) {
          near = kept
          plane = fitPlane(P, near)
        }
        let above = 0
        for (let i = 0; i < n; i += every) above += Math.sign(dot(sub([P[3 * i], P[3 * i + 1], P[3 * i + 2]], plane.point), plane.normal))
        return { point: plane.point, normal: above < 0 ? plane.normal.map((x) => -x) : plane.normal }
      }
      const plane = flatAt(p.flat, 'a flat')
      const z = plane.normal
      // The X axis and a point the line goes through, both in the scan as it is.
      let x = null
      let through = null
      let between = null
      if (p.line?.flat) {
        // A side face: Y along its normal (the part's side), squared to Z; X = Y × Z; the line where the faces meet.
        const side = flatAt(p.line.flat, 'the side face')
        const ny = sub(side.normal, z.map((v) => v * dot(side.normal, z)))
        if (Math.hypot(...ny) < Math.sin((20 * Math.PI) / 180)) throw new Error('The side face is nearly parallel to the flat: pick a face that meets it.')
        const y = unit(ny)
        x = cross(y, z)
        between = +((Math.acos(Math.max(-1, Math.min(1, -dot(side.normal, z)))) * 180) / Math.PI).toFixed(2)
        // The point of both planes nearest the side face's pick: along y from the pick's foot on the flat.
        const foot = sub(p.line.flat, z.map((v) => v * dot(sub(p.line.flat, plane.point), z)))
        const t = dot(sub(side.point, foot), side.normal) / dot(y, side.normal)
        through = foot.map((v, a) => v + y[a] * t)
      } else if (p.line) {
        const d = sub(p.line.to, p.line.from)
        const along = sub(d, z.map((v) => v * dot(d, z)))
        if (Math.hypot(...along) < 1) throw new Error('The line’s two points are too close, seen from above the flat: pick them further apart along the edge.')
        x = unit(along)
        through = p.line.from
      }
      // The turn: rows are the new axes. Without a line, the least turn taking the flat's normal to +Z (Rodrigues).
      let R
      if (x) {
        const y = cross(z, x)
        R = [...x, ...y, ...z]
      } else {
        const [ax, ay, az] = z
        const c = az
        R = c < -0.999999 ? [1, 0, 0, 0, -1, 0, 0, 0, -1] : (() => {
          const k = 1 / (1 + c)
          // v = n × z = (ay, -ax, 0); R = I + [v]× + [v]×² / (1 + c): rows.
          const vx = ay
          const vy = -ax
          return [1 - k * vy * vy, k * vx * vy, vy, k * vx * vy, 1 - k * vx * vx, -vx, -vy, vx, c]
        })()
      }
      const turn = (px, py, pz) => [R[0] * px + R[1] * py + R[2] * pz, R[3] * px + R[4] * py + R[5] * pz, R[6] * px + R[7] * py + R[8] * pz]
      // The origin: z from the flat; with a line, y from the line and x from the point given (the line's own
      // point without one); without a line, x and y from the point given, else the flat's own.
      const base = turn(...plane.point)
      let shift
      if (through) {
        const on = turn(...through)
        const o = p.origin ? turn(...p.origin) : on
        shift = [-o[0], -on[1], -base[2]]
      } else {
        const o = turn(...(p.origin ?? p.flat))
        shift = [-o[0], -o[1], -base[2]]
      }
      const out = new Float32Array(P.length)
      for (let i = 0; i < n; i++) {
        const q = turn(P[3 * i], P[3 * i + 1], P[3 * i + 2])
        out[3 * i] = q[0] + shift[0]
        out[3 * i + 1] = q[1] + shift[1]
        out[3 * i + 2] = q[2] + shift[2]
      }
      let normals = cloud.normals
      if (normals) {
        normals = new Float32Array(normals.length)
        for (let i = 0; i < n; i++) normals.set(turn(cloud.normals[3 * i], cloud.normals[3 * i + 1], cloud.normals[3 * i + 2]), 3 * i)
      }
      const turned = +((Math.acos(Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2))) * 180) / Math.PI).toFixed(2)
      const did = { removed: 0, normal: z.map((v) => +v.toFixed(5)), turned, shift: shift.map(r3) }
      if (x) {
        did.x = x.map((v) => +v.toFixed(5))
        did.line = p.line.flat ? 'face' : 'points'
      }
      if (between != null) did.between = between
      return { cloud: { ...cloud, positions: out, normals }, did }
    },
  },

  // K10: a surface seen twice, a little apart.
  overlap: {
    words: 'Remove overlapping layers',
    check: (p) => ({ distance: num(p?.distance, 0.01, 10, null, 'Vertical distance'), note: noteOf(p) }),
    apply(cloud, p) {
      const r = overlapMask(cloud, p)
      const { cloud: out, removed } = without(cloud, r.mask)
      return { cloud: out, did: { removed, doubled: r.layered, regions: r.regions, noise: r3(r.noise) } }
    },
  },

  // K11: the scatter evened out, no point moved further than the limit.
  smooth: {
    words: 'Smooth the points',
    // Only where a selection holds, when one is given (CLEANUP.md K34: "smooth only the flat face").
    check: (p) => ({ strength: num(p?.strength, 0, 1, 0.5, 'Strength'), limit: num(p?.limit, 0.001, 1, 0.05, 'Moved at most'), keepEdges: p?.keepEdges !== false, selection: p?.selection ? checkSelection(p.selection) : null, note: noteOf(p) }),
    apply(cloud, p) {
      const r = smoothPoints(cloud, { ...p, only: p.selection ? selectionMask(p.selection, cloud) : null })
      return { cloud: { ...cloud, positions: r.positions }, did: { removed: 0, moved: { max: r3(r.maxMove), median: +r.medianMove.toFixed(4) } } }
    },
  },

  // K12: fewer points, evenly or keeping detail.
  simplify: {
    words: 'Simplify',
    check(p) {
      const method = p?.method === 'geometric' ? 'geometric' : 'uniform'
      const spacing = num(p?.spacing, 0.01, 50, null, 'Point distance')
      // A count of points to keep (CLEANUP.md K12), when no distance is given.
      const count = spacing ? null : num(p?.count, 100, 1e9, null, 'Points to keep')
      return { method, spacing, count: count === null ? null : Math.round(count), ratio: spacing || count ? null : num(p?.ratio, 0, 0.99, 0.4, 'Share removed'), note: noteOf(p) }
    },
    apply(cloud, p) {
      const r = simplifyMask(cloud, p)
      const kept = countSet(r.mask)
      return { cloud: kept < cloud.count ? pick(cloud, { mask: r.mask }) : cloud, did: { removed: cloud.count - kept, spacing: r3(r.spacing) } }
    },
  },

  // K13: the scanner's tracking stickers.
  markers: {
    words: 'Remove marker dots',
    check(p) {
      const sizes = p?.sizes === undefined ? DOT_SIZES : p.sizes
      if (!Array.isArray(sizes) || !sizes.length || sizes.length > 8 || !sizes.every((d) => Number(d) >= 1 && Number(d) <= 10)) throw new Error('Marker sizes: 1 to 8 inner diameters, 1 to 10 mm each.')
      const find = p?.find === undefined ? ['shape', 'colour', 'holes'] : p.find
      if (!Array.isArray(find) || !find.every((f) => ['shape', 'colour', 'holes'].includes(f))) throw new Error('Find them by: shape, colour, holes.')
      const add = Array.isArray(p?.add) ? p.add : []
      if (add.length > 200 || !add.every((a) => isPoint(a?.centre) && Number(a?.d) >= 1 && Number(a?.d) <= 10)) throw new Error('Dots to add: at most 200, each a centre and a diameter.')
      return {
        sizes: [...new Set(sizes.map(Number))],
        find,
        offset: num(p?.offset, 0, 3, 0.5, 'Removal offset'),
        fill: p?.fill !== false,
        reject: points(p?.reject, 200, 'Dots to leave'),
        add: add.map((a) => ({ centre: a.centre.map(Number), d: Number(a.d) })),
        files: p?.files !== false,
        note: noteOf(p),
      }
    },
    // ctx.markers: the scans' own marker files' markers, placed (markerfile.js markersPlaced; clean.js replay).
    apply(cloud, p, ctx = {}) {
      const found = findDotsOffBase(cloud, { sizes: p.sizes, find: p.find })
      const { spacing } = found
      // The markers the scans' files list (K52): Revo Scan leaves nothing of them to find. Each in place of a dot found
      // on the same spot.
      const listed = p.files !== false ? dotsFromFiles(cloud, ctx.markers, spacing) : []
      const dots = [...listed, ...found.dots.filter((d) => !listed.some((l) => Math.hypot(l.centre[0] - d.centre[0], l.centre[1] - d.centre[1], l.centre[2] - d.centre[2]) < 0.6 * Math.max(l.d, d.d)))]
      // Those the person left alone (a dot within half its size of a place they rejected), and those they added.
      const taken = dots.filter((d) => !p.reject.some((r) => Math.hypot(r[0] - d.centre[0], r[1] - d.centre[1], r[2] - d.centre[2]) < 0.6 * d.d))
      for (const a of p.add) {
        if (taken.some((d) => Math.hypot(a.centre[0] - d.centre[0], a.centre[1] - d.centre[1], a.centre[2] - d.centre[2]) < 0.6 * d.d)) continue
        const dot = dotAt(cloud, a.centre, a.d, spacing)
        if (dot) taken.push(dot)
      }
      const r = takeDots(cloud, taken, { offset: p.offset, fill: p.fill, spacing })
      return {
        cloud: r.cloud,
        did: { removed: r.removed, filled: r.filled, found: dots.length, fromFiles: listed.length, taken: r.done.length, dots: taken.map((d) => ({ centre: d.centre, d: d.d, how: d.how, doubtful: Boolean(d.doubtful) })) },
      }
    },
  },
}

// K30: scans placed on one another, the better seen kept where they overlap.
OPS.merge = {
  words: 'Merge the scans',
  check: (p) => ({ cell: num(p?.cell, 0.05, 20, null, 'Cell size'), note: noteOf(p) }),
  apply(cloud, p) {
    const r = mergeMask(cloud, p)
    const { cloud: out, removed } = without(cloud, r.mask)
    return { cloud: out, did: { removed, overlapped: r.overlapped, cells: r.cells } }
  },
}

/** The operations as the page lists them: [{ op, words }]. */
export const catalogue = () => Object.entries(OPS).map(([op, o]) => ({ op, words: o.words }))

/** A step's numbers checked for its operation; throws where they are not. */
export function checkStep(op, params) {
  const o = OPS[op]
  if (!o) throw new Error(`Not an operation a cleanup step can be: ${op}`)
  return o.check(params ?? {})
}
