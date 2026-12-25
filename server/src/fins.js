// SPDX-License-Identifier: AGPL-3.0-only
// The fin check: places where the part is paper-thin — two of its skins
// facing opposite ways a few tenths of a millimetre apart — and the scan has
// no such wall. A cut whose sketch stops just short of the part's edge
// leaves one: the lock-side scale of 13 Dec, a recess cut to a straight line
// up to 0.12 mm inside the blank's round edge, left a fin 8.6 mm long, 2 mm
// tall and 0 to 0.12 mm thick. The solid is valid and closed, the fit loses
// a cubic millimetre, and the one sign was the wall's angle read 1° off.
//
// Read on the part's own mesh (the STL the engine exports): from points
// spread over every triangle a ray runs into the material, and where it
// leaves within FIN_MM through a skin facing nearly the other way the part
// is thin there. Thin spots that touch are one patch. The part-side
// deviation readings (deviation-reference.ply) say whether the scan is on
// the patch: a thin wall the scan has on both sides is the part's own — a
// blade's edge, a sheet — and no fin.
//
// One thinner than anything is made, a few hundredths, is no part's own
// whatever the scan says: a cut that ends 1.1 µm under the face it goes out
// through leaves a skin over the hole, the bench flange's six on 24 Dec. A
// scan whose holes were closed as it was mended lies on such a skin on both
// its sides, for they are one place to it. So the scan speaks for a wall
// down to FIN_HAIR_MM, and under it none does (hair: true).

/** Thinner than this between two skins, mm, the part is thin: under what a mill leaves standing or a printer lays down. */
export const FIN_MM = 0.3
/** The two skins face opposite ways within this, degrees: a steeper wedge is an edge, thin only at its tip. */
export const FIN_SKIN_DEG = 20
/** A thin patch under this on one skin, mm², is left out: the tip of an edge, a triangle's corner. */
export const FIN_MIN_MM2 = 0.5
/** A thin patch with the scan within T on this share of it or more is the part's own thin wall. */
export const FIN_BACKED = 0.5
/** Two skins side by side nearer than this, mm, are no wall that can be meant, on the scan or not: a cut that stopped a hair short. */
export const FIN_HAIR_MM = 0.05
/** But where the part itself is that thin — a foil, a film's shell — and no cut left it: this much of it, the scan on it (ownWall). */
export const FIN_OWN = 0.1
/** Side by side within this, degrees: what narrows to an edge is that thin along it, and is the part's. */
export const FIN_HAIR_DEG = 2
/** How many fins are kept, the largest first — a plate has a skin over each of its holes — and how many rays each gives for the engine's exact reading. */
export const FINS_MOST = 40
export const FIN_RAYS = 5
/** How far apart the points on a triangle lie, how near two thin spots are one patch, and how near a reading counts as a spot's, mm. */
const SPOT_STEP = 0.6
const SPOT_JOIN = 0.9
const SPOT_READING = 0.4
/** More triangles than this are no CAD part's mesh: not looked at. */
const MESH_MOST = 600000
/** How far outside the skin a ray for the engine starts, mm. */
export const RAY_START = 0.05

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const r3 = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d

/**
 * The part's thin spots: corners is its mesh, nine numbers a triangle, each
 * wound so its normal looks out of the material. Returns [{ p, n, t, area,
 * corners, hair }] — a point on the skin, the skin's outward normal there, how
 * far the material reaches behind it (under limit), the small triangle
 * the point stands for, its area and its corners, and whether the two skins
 * are side by side within FIN_HAIR_MM — or null where the mesh
 * is too large to be a part's.
 */
export function thinSpots(corners, { limit = FIN_MM, skinDeg = FIN_SKIN_DEG } = {}) {
  const count = Math.floor((corners?.length ?? 0) / 9)
  if (!count) return []
  if (count > MESH_MOST) return null
  const C = corners
  const N = new Float64Array(3 * count)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < count; i++) {
    const o = 9 * i
    const [ux, uy, uz, vx, vy, vz] = [C[o + 3] - C[o], C[o + 4] - C[o + 1], C[o + 5] - C[o + 2], C[o + 6] - C[o], C[o + 7] - C[o + 1], C[o + 8] - C[o + 2]]
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const l = Math.hypot(nx, ny, nz)
    if (l > 1e-12) [N[3 * i], N[3 * i + 1], N[3 * i + 2]] = [nx / l, ny / l, nz / l]
    for (let k = 0; k < 9; k++) [lo[k % 3], hi[k % 3]] = [Math.min(lo[k % 3], C[o + k]), Math.max(hi[k % 3], C[o + k])]
  }
  // The triangles by the cells of a grid they reach into, so a ray looks only at those near it.
  const cell = Math.max(1, Math.cbrt(((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1)) / 1e6))
  const dims = [0, 1, 2].map((k) => Math.floor((hi[k] - lo[k]) / cell) + 1)
  const at = (x, k) => Math.min(dims[k] - 1, Math.max(0, Math.floor((x - lo[k]) / cell)))
  const starts = new Uint32Array(dims[0] * dims[1] * dims[2] + 1)
  const reach = (i, each) => {
    const o = 9 * i
    const [a, b] = [[0, 0, 0], [0, 0, 0]]
    for (let k = 0; k < 3; k++) [a[k], b[k]] = [at(Math.min(C[o + k], C[o + 3 + k], C[o + 6 + k]), k), at(Math.max(C[o + k], C[o + 3 + k], C[o + 6 + k]), k)]
    for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) each((z * dims[1] + y) * dims[0] + x)
  }
  for (let i = 0; i < count; i++) reach(i, (c) => starts[c + 1]++)
  for (let c = 0; c < starts.length - 1; c++) starts[c + 1] += starts[c]
  const items = new Uint32Array(starts[starts.length - 1])
  const fill = Uint32Array.from(starts.subarray(0, starts.length - 1))
  for (let i = 0; i < count; i++) reach(i, (c) => (items[fill[c]++] = i))
  const near = Math.cos(skinDeg * (Math.PI / 180))
  const flat = Math.cos(FIN_HAIR_DEG * (Math.PI / 180))
  let along = 0
  // How far behind p, along d, the material ends at a skin looking along d: the nearest within limit, or 0.
  const behind = (px, py, pz, dx, dy, dz, own) => {
    let best = 0
    const [x0, x1] = [at(Math.min(px, px + dx * limit), 0), at(Math.max(px, px + dx * limit), 0)]
    const [y0, y1] = [at(Math.min(py, py + dy * limit), 1), at(Math.max(py, py + dy * limit), 1)]
    const [z0, z1] = [at(Math.min(pz, pz + dz * limit), 2), at(Math.max(pz, pz + dz * limit), 2)]
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          const c = (z * dims[1] + y) * dims[0] + x
          for (let m = starts[c]; m < starts[c + 1]; m++) {
            const i = items[m]
            if (i === own) continue
            const [nx, ny, nz] = [N[3 * i], N[3 * i + 1], N[3 * i + 2]]
            const dn = dx * nx + dy * ny + dz * nz
            if (dn < near) continue
            const o = 9 * i
            const t = ((C[o] - px) * nx + (C[o + 1] - py) * ny + (C[o + 2] - pz) * nz) / dn
            if (!(t >= 0 && t <= limit) || (best && t >= best)) continue
            const [hx, hy, hz] = [px + dx * t, py + dy * t, pz + dz * t]
            let inside = true
            for (let e = 0; e < 3 && inside; e++) {
              const [a, b] = [o + 3 * e, o + 3 * ((e + 1) % 3)]
              const [ex, ey, ez, wx, wy, wz] = [C[b] - C[a], C[b + 1] - C[a + 1], C[b + 2] - C[a + 2], hx - C[a], hy - C[a + 1], hz - C[a + 2]]
              inside = (ey * wz - ez * wy) * nx + (ez * wx - ex * wz) * ny + (ex * wy - ey * wx) * nz >= -1e-9
            }
            // Two skins in one place, back to back, are a wall of no thickness: kept, and told as 0.
            if (inside) [best, along] = [Math.max(t, 1e-9), dn]
          }
        }
      }
    }
    return best
  }
  const out = []
  for (let i = 0; i < count; i++) {
    const n = [N[3 * i], N[3 * i + 1], N[3 * i + 2]]
    if (!n[0] && !n[1] && !n[2]) continue
    const o = 9 * i
    const [a, b, c] = [[C[o], C[o + 1], C[o + 2]], [C[o + 3], C[o + 4], C[o + 5]], [C[o + 6], C[o + 7], C[o + 8]]]
    const [ab, ac] = [sub(b, a), sub(c, a)]
    const longest = Math.max(Math.hypot(...ab), Math.hypot(...ac), Math.hypot(...sub(c, b)))
    // The triangle cut k by k into small ones alike, a point at the middle of each.
    const k = Math.max(1, Math.ceil(longest / SPOT_STEP))
    const area = Math.hypot(...cross(ab, ac)) / 2 / (k * k)
    for (let u = 0; u < k; u++) {
      for (let v = 0; v < k - u; v++) {
        // The small triangle standing on (u, v), and the one hanging between it and the next row's.
        const small = [[[u, v], [u + 1, v], [u, v + 1]], ...(v < k - u - 1 ? [[[u + 1, v], [u + 1, v + 1], [u, v + 1]]] : [])]
        for (const tri of small) {
          const at = ([s, w]) => [a[0] + (ab[0] * s + ac[0] * w) / k, a[1] + (ab[1] * s + ac[1] * w) / k, a[2] + (ab[2] * s + ac[2] * w) / k]
          const p = at([(tri[0][0] + tri[1][0] + tri[2][0]) / 3, (tri[0][1] + tri[1][1] + tri[2][1]) / 3])
          const t = behind(p[0], p[1], p[2], -n[0], -n[1], -n[2], i)
          if (t) out.push({ p, n, t: t <= 1e-9 ? 0 : t, area, corners: tri.map(at), hair: t <= FIN_HAIR_MM && along >= flat })
        }
      }
    }
  }
  return out
}

/** Things by the cells of a grid of the given size, for those within one cell of a point. */
function cellsOf(size, pointOf, n) {
  const cells = new Map()
  const key = (x, y, z) => `${x},${y},${z}`
  for (let i = 0; i < n; i++) {
    const p = pointOf(i)
    const k = key(Math.floor(p[0] / size), Math.floor(p[1] / size), Math.floor(p[2] / size))
    const list = cells.get(k)
    if (list) list.push(i)
    else cells.set(k, [i])
  }
  return (p, each) => {
    const [cx, cy, cz] = [Math.floor(p[0] / size), Math.floor(p[1] / size), Math.floor(p[2] / size)]
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) for (const i of cells.get(key(x, y, z)) ?? []) each(i)
  }
}

/** Spots within SPOT_JOIN of each other, one patch: [[spot, …], …]. */
function patchesOf(spots) {
  const around = cellsOf(SPOT_JOIN, (i) => spots[i].p, spots.length)
  const seen = new Uint8Array(spots.length)
  const patches = []
  for (let i = 0; i < spots.length; i++) {
    if (seen[i]) continue
    const patch = []
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()
      patch.push(spots[j])
      around(spots[j].p, (m) => {
        if (seen[m] || Math.hypot(spots[m].p[0] - spots[j].p[0], spots[m].p[1] - spots[j].p[1], spots[m].p[2] - spots[j].p[2]) > SPOT_JOIN) return
        seen[m] = 1
        stack.push(m)
      })
    }
    patches.push(patch)
  }
  return patches
}

// Both skins of a wall are found, each from the other: one skin's area is half the spots'.
const skinArea = (patch) => patch.reduce((s, x) => s + x.area, 0) / 2

/**
 * The part's fins: its thin patches (thinSpots, those within SPOT_JOIN of
 * each other one patch, FIN_MIN_MM2 or more on one skin) that the scan does
 * not have. readings is the part-side deviation readings ({ count,
 * positions, values }, deviation.js readDeviationPly) or null: a patch with
 * the scan within T of FIN_BACKED of it or more is the part's own thin wall
 * and left out, but for one too thin to be any (hair); with no readings
 * every thin patch is listed.
 *
 * Returns the largest FINS_MOST, each { at, sizeMm: [long, across],
 * areaMm2 (one skin), thickMm: [least, most], spots, scan: { read, within,
 * none } (shares of the spots with a reading near: the scan within T, and
 * no scan within reach), hair: true where no wall can be meant, with share, how much of the part's own half of a skin it
 * is, and dir, the skin's normal there, rays: [{ from, dir }] } — rays for the engine's
 * exact reading of it (reverse_body_probe), from RAY_START outside the skin
 * straight through. null where the mesh is no part's (thinSpots).
 */
export function finsOf(corners, readings, { T = 0.1, limit = FIN_MM } = {}) {
  const spots = thinSpots(corners, { limit })
  if (!spots) return null
  if (!spots.length) return []
  const P = readings?.positions
  const nearReading = readings?.count ? cellsOf(SPOT_READING, (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]], readings.count) : null
  const fins = []
  let whole = 0
  for (let i = 0; i < corners.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => corners.slice(i + k, i + k + 3))
    whole += Math.hypot(...cross(sub(b, a), sub(c, a))) / 4
  }
  const patches = patchesOf(spots)
  // A patch the scan speaks for has its skins, thinner than any wall, read by themselves: added to the end as they are met.
  for (const patch of patches) {
    const area = skinArea(patch)
    if (area < FIN_MIN_MM2) continue
    const hairs = patch.filter((x) => x.hair)
    const hair = skinArea(hairs) >= FIN_BACKED * area
    let [read, within, none] = [0, 0, 0]
    if (nearReading) {
      for (const s of patch) {
        let [best, value] = [SPOT_READING, undefined]
        nearReading(s.p, (i) => {
          const d = Math.hypot(P[3 * i] - s.p[0], P[3 * i + 1] - s.p[1], P[3 * i + 2] - s.p[2])
          if (d < best) [best, value] = [d, readings.values[i]]
        })
        if (value === undefined) continue
        read++
        if (Number.isNaN(value)) none++
        else if (Math.abs(value) <= T) within++
      }
      if (!hair && read && within / read >= FIN_BACKED) {
        if (hairs.length) patches.push(...patchesOf(hairs))
        continue
      }
    }
    // Its length and breadth: along the patch's own longest way across its skin, and square to that.
    const first = patch[0].n
    const mean = patch.reduce((s, x) => (dot(x.n, first) < 0 ? sub(s, x.n) : [s[0] + x.n[0], s[1] + x.n[1], s[2] + x.n[2]]), [0, 0, 0])
    const l = Math.hypot(...mean) || 1
    const n = [mean[0] / l, mean[1] / l, mean[2] / l]
    const seed = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    const u = cross(n, seed)
    const ul = Math.hypot(...u)
    const e1 = [u[0] / ul, u[1] / ul, u[2] / ul]
    const e2 = cross(n, e1)
    const mid = [0, 1, 2].map((k) => patch.reduce((s, x) => s + x.p[k], 0) / patch.length)
    const onSkin = (p) => [dot(sub(p, mid), e1), dot(sub(p, mid), e2)]
    const flat = patch.map((x) => onSkin(x.p))
    const [sxx, syy, sxy] = flat.reduce((s, [x, y]) => [s[0] + x * x, s[1] + y * y, s[2] + x * y], [0, 0, 0])
    const turn = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    const [ct, st] = [Math.cos(turn), Math.sin(turn)]
    const along = flat.map(([x, y]) => x * ct + y * st)
    // Measured to the corners of the small triangles the spots stand for: the patch's own edge.
    const edge = patch.flatMap((x) => x.corners.map(onSkin))
    const span = (list) => list.reduce((m, x) => Math.max(m, x), -Infinity) - list.reduce((m, x) => Math.min(m, x), Infinity)
    const [long, wide] = [span(edge.map(([x, y]) => x * ct + y * st)), span(edge.map(([x, y]) => -x * st + y * ct))]
    // Where to read it exactly: its thinnest and thickest spots, and three along its length.
    const byLength = patch.map((x, i) => [along[i], x]).sort((a, b) => a[0] - b[0]).map((x) => x[1])
    const byThick = [...patch].sort((a, b) => a.t - b.t)
    const picks = [...new Set([byThick[0], byThick[byThick.length - 1], ...[1 / 6, 1 / 2, 5 / 6].map((f) => byLength[Math.floor(f * byLength.length)])])].slice(0, FIN_RAYS)
    fins.push({
      at: mid.map((x) => r3(x, 2)),
      sizeMm: [r3(long, 1), r3(wide, 1)],
      areaMm2: r3(area, 1),
      thickMm: [r3(byThick[0].t), r3(byThick[byThick.length - 1].t)],
      spots: patch.length,
      ...(hair ? { hair: true, share: r3(area / whole, 2), dir: n.map((x) => r3(x, 6)) } : {}),
      ...(nearReading ? { scan: { read: r3(read / patch.length, 2), within: read ? r3(within / read, 2) : 0, none: read ? r3(none / read, 2) : 0 } } : {}),
      rays: picks.map((s) => ({ from: [0, 1, 2].map((k) => s.p[k] + RAY_START * s.n[k]), dir: s.n.map((x) => -x) })),
    })
  }
  return fins.sort((a, b) => b.areaMm2 - a.areaMm2).slice(0, FINS_MOST)
}

/**
 * The engine's exact reading of a fin's rays (reverse_body_probe's answer,
 * its rays — each with hits [{ t, way, body, face }] — in the order finsOf
 * gave them) taken into the fin: thickMm as the
 * engine has it, least and most, and the two faces it stands between —
 * faces: [{ index, kind, feature }], the skin the rays enter by first. A ray
 * that does not enter the part within reach and leave it again within
 * 2 × FIN_MM is left out; with none read the fin stays as the mesh has it.
 */
export function finProbed(fin, rays) {
  const thick = []
  const sides = [new Map(), new Map()]
  const note = (side, c) => {
    const f = c?.face
    if (!f || !Number.isInteger(f.index)) return
    const key = `${c.body?.id ?? ''}:${f.index}`
    const had = sides[side].get(key)
    if (had) had.rays++
    else sides[side].set(key, { index: f.index, kind: f.kind ?? null, feature: f.madeBy?.name ?? null, rays: 1 })
  }
  for (const ray of rays ?? []) {
    const crossings = ray?.hits ?? []
    const i = crossings.findIndex((c) => c.way === 'enter' && c.t <= 4 * RAY_START)
    const out = i >= 0 ? crossings.slice(i + 1).find((c) => c.way === 'leave') : null
    if (!out || !(out.t - crossings[i].t <= 2 * FIN_MM)) continue
    thick.push(out.t - crossings[i].t)
    note(0, crossings[i])
    note(1, out)
  }
  if (!thick.length) return fin
  const most = (m) => [...m.values()].sort((a, b) => b.rays - a.rays).map(({ rays: _, ...f }) => f)[0]
  const faces = sides.map(most).filter(Boolean)
  // The thinnest spot the mesh found may lie where the engine's ray slips past the fin's end: the least is the lesser of the two.
  return { ...fin, thickMm: [r3(Math.min(fin.thickMm[0], ...thick)), r3(Math.max(...thick))], probed: thick.length, ...(faces.length ? { faces } : {}) }
}

/**
 * A fin in words, for the log, the report and the model: "8.6 × 2 mm,
 * 0–0.12 mm thick, at 61.5, 2.26, 4 between a cylinder of Scale blank
 * (face 34) and a plane of Tip recess (face 73); the scan within ±0.1 mm on
 * 5 % of it, none in reach on 73 %". bare: without the scan's part.
 */
export function finWords(f, { T = 0.1, bare = false } = {}) {
  const pct = (x) => `${Math.round(100 * x)} %`
  const face = (x) => `a ${x.kind ?? 'face'}${x.feature ? ` of ${x.feature}` : ''} (face ${x.index})`
  const between = f.faces?.length === 2 ? ` between ${face(f.faces[0])} and ${face(f.faces[1])}` : f.faces?.length === 1 ? ` on ${face(f.faces[0])}` : ''
  const thick = f.thickMm[1] - f.thickMm[0] < 0.005 ? `${f.thickMm[1]}` : `${f.thickMm[0]}–${f.thickMm[1]}`
  const scan = f.scan && !bare ? (f.scan.read ? `; the scan within ±${T} mm on ${pct(f.scan.within)} of it${f.scan.none >= 0.05 ? `, none in reach on ${pct(f.scan.none)}` : ''}` : '; no reading of the scan on it') : ''
  return `${f.sizeMm[0]} × ${f.sizeMm[1]} mm, ${thick} mm thick, at ${f.at.join(', ')}${between}${scan}`
}

/**
 * The feature whose cut left a fin, where its two skins say: the one made
 * later of the two (features: the tree's names in build order) — a cut that
 * stops short of a face an earlier feature made. null where the skins are
 * one feature's, or not known.
 */
export function finCause(f, features) {
  const [a, b] = (f.faces ?? []).map((x) => x.feature)
  if (!a || !b || a === b) return null
  const [ia, ib] = [features.indexOf(a), features.indexOf(b)]
  if (ia < 0 || ib < 0) return null
  return ia > ib ? { cut: a, short: b } : { cut: b, short: a }
}

/** Two readings of a fin count as one fin with their middles this near, mm. */
export const FIN_SAME_MM = 2

/** Whether two fins, read at two times, are one: in the same place. */
export const finSame = (a, b) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]) <= FIN_SAME_MM

/**
 * Whether a wall too thin to be any is the part's own after all: much of the part is as thin (FIN_OWN), no cut left it
 * (cut: whether one of its two faces is a cut's, finmend.js leftByCut), and the scan, where it was read, is on it.
 */
export const ownWall = (f, { cut }) => Boolean(f.hair) && !cut && f.share >= FIN_OWN && !(f.scan && !(f.scan.within >= FIN_BACKED))

/** A fin's cause in words: the cut stops short of the earlier face, or — a wall of no thickness — ends exactly on it. */
export function finCauseWords(f) {
  if (!f.cause) return ''
  return `${f.cause.cut} ${f.thickMm[1] === 0 ? 'ends exactly on' : 'stops short of'} the face ${f.cause.short} made there`
}
