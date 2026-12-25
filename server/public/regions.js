// SPDX-License-Identifier: AGPL-3.0-only
// The scan's faces in the 3D view (ROADMAP A1; server regions.js): each scan
// point given the face it lies on — within the face's tolerance of its plane
// cylinder, cone, sphere or hexagon, inside its box — the larger faces first, and a colour a face.
// Plain maths, no three.js, so the server's tests check it.

const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#2f8fce', '#8cd17d', '#d37295', '#86bcb6', '#f1ce63', '#a0cbe8', '#ffbe7d']
/** Points on no face: grey. */
export const NONE = '#9aa1ab'

/** The faces in the order points are given to them, largest first, each with its colour. */
export function regionList(r) {
  // A freeform surface after the flat and round ones: what they take is theirs.
  // A hexagon's six flats are the hexagon.
  const flats = new Set((r?.rounds ?? []).flatMap((f) => f.flats ?? []))
  const all = [...[...(r?.faces ?? []).filter((f) => !flats.has(f.id)), ...(r?.rounds ?? [])].sort((a, b) => b.area - a.area), ...(r?.freeform ?? []).filter((f) => f.box && f.strips?.length).sort((a, b) => b.area - a.area)]
  return all.map((f, i) => ({ ...f, colour: PALETTE[i % PALETTE.length] }))
}

/** Within a box made larger by pad. */
const inBox = (b, x, y, z, pad) => x >= b.min[0] - pad && x <= b.max[0] + pad && y >= b.min[1] - pad && y <= b.max[1] + pad && z >= b.min[2] - pad && z <= b.max[2] + pad

/**
 * The face of each point (xyz, x y z after one another): its index in list, or -1 on none. A point on two is the larger's.
 */
export function regionLabels(xyz, list, pad = 0.5) {
  const n = Math.floor(xyz.length / 3)
  const out = new Int16Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const x = xyz[3 * i]
    const y = xyz[3 * i + 1]
    const z = xyz[3 * i + 2]
    for (let k = 0; k < list.length; k++) {
      const f = list[k]
      if (!inBox(f.box, x, y, z, Math.max(pad, f.tol))) continue
      if (f.kind === 'freeform') {
        // On one of its strips: inside its box, near its plane.
        const on = f.strips.some((s) => inBox(s.box, x, y, z, pad) && Math.abs((x - s.point[0]) * s.normal[0] + (y - s.point[1]) * s.normal[1] + (z - s.point[2]) * s.normal[2]) <= s.tol)
        if (!on) continue
      } else if (f.kind === 'plane') {
        const d = (x - f.point[0]) * f.normal[0] + (y - f.point[1]) * f.normal[1] + (z - f.point[2]) * f.normal[2]
        if (Math.abs(d) > f.tol) continue
      } else if (f.kind === 'sphere') {
        if (Math.abs(Math.hypot(x - f.centre[0], y - f.centre[1], z - f.centre[2]) - f.radius) > f.tol) continue
      } else if (f.kind === 'hexagon') {
        // Off the flat it stands furthest out from: its six flats' normals, flatDir turned round the axis.
        const d = [x - f.centre[0], y - f.centre[1], z - f.centre[2]]
        const t = d[0] * f.axis[0] + d[1] * f.axis[1] + d[2] * f.axis[2]
        const r = [d[0] - t * f.axis[0], d[1] - t * f.axis[1], d[2] - t * f.axis[2]]
        const u = f.flatDir
        const w = [f.axis[1] * u[2] - f.axis[2] * u[1], f.axis[2] * u[0] - f.axis[0] * u[2], f.axis[0] * u[1] - f.axis[1] * u[0]]
        const [ru, rw] = [r[0] * u[0] + r[1] * u[1] + r[2] * u[2], r[0] * w[0] + r[1] * w[1] + r[2] * w[2]]
        let off = -Infinity
        for (let k = 0; k < 6; k++) off = Math.max(off, ru * Math.cos((k * Math.PI) / 3) + rw * Math.sin((k * Math.PI) / 3) - f.across / 2)
        if (Math.abs(off) > f.tol) continue
      } else if (f.kind === 'cone') {
        const d = [x - f.centre[0], y - f.centre[1], z - f.centre[2]]
        const t = d[0] * f.axis[0] + d[1] * f.axis[1] + d[2] * f.axis[2]
        const a = (f.halfAngle * Math.PI) / 180
        const radial = Math.hypot(d[0] - t * f.axis[0], d[1] - t * f.axis[1], d[2] - t * f.axis[2])
        if (Math.abs((radial - (f.radius - t * Math.tan(a))) * Math.cos(a)) > f.tol) continue
      } else {
        const dx = x - f.centre[0]
        const dy = y - f.centre[1]
        const dz = z - f.centre[2]
        const t = dx * f.axis[0] + dy * f.axis[1] + dz * f.axis[2]
        const radial = Math.hypot(dx - t * f.axis[0], dy - t * f.axis[1], dz - t * f.axis[2])
        if (Math.abs(radial - f.radius) > f.tol) continue
      }
      out[i] = k
      break
    }
  }
  return out
}

/** How many points each face took, and the share of the scan on a face at all. */
export function labelCounts(labels, size) {
  const counts = new Array(size).fill(0)
  let on = 0
  for (const l of labels) {
    if (l < 0) continue
    counts[l]++
    on++
  }
  return { counts, sharePct: labels.length ? Math.round((1000 * on) / labels.length) / 10 : 0 }
}

/** Whose faces are listed: 'now', the job's as it stands; 'old', from before it was built again or changed, to be read again before one is made; 'other', another job's. listed: { job: its id, at: its finished }. */
export const listedOf = (listed, job) => (!job || listed?.job !== job.id ? 'other' : listed.at === job.finished ? 'now' : 'old')
