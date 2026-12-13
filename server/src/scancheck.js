// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Scan check warnings, before anything is modelled: what in the scan itself
// would lead the model wrong.
// - Two skins facing the same way: two passes not aligned to each other, or
//   the part moved while it was scanned. A solid part cannot have two of its
//   surfaces facing the same way a fraction of a millimetre apart, one over
//   the other, so a share of the surface with such a twin is a doubled scan.
// - Faces that should be parallel leaning apart (scan_qa's thickness tilt):
//   tracking drift along a long part, a merge error — or a real taper.
// - A large face bowed (scan_heightmap's warp): tracking warp, or a part
//   that is itself warped.

import fs from 'node:fs'
import { doubledSkinsApart } from './scanwork.js'
import { mark } from '../public/i18n.js'

/** A point cloud PLY with normals (export_cloud): positions and normals, Float32Array each. */
export function readCloudPly(file) {
  const buf = fs.readFileSync(file)
  const end = buf.indexOf('end_header\n')
  if (end < 0) throw new Error('Not a PLY: no end_header.')
  const header = buf.subarray(0, end).toString('latin1').split(/\r?\n/)
  if (!header.includes('format binary_little_endian 1.0')) throw new Error('Not a binary little-endian PLY.')
  const count = Number(header.find((l) => l.startsWith('element vertex '))?.split(' ')[2])
  const props = []
  let inVertex = false
  for (const l of header) {
    if (l.startsWith('element ')) inVertex = l.startsWith('element vertex ')
    else if (inVertex && l.startsWith('property ')) props.push(l.split(' '))
  }
  const width = { float: 4, float32: 4, double: 8, uchar: 1, uint8: 1, char: 1, int: 4, uint: 4, int32: 4, short: 2, ushort: 2 }
  const at = {}
  let stride = 0
  for (const [, type, name] of props) {
    if (!width[type]) throw new Error(`Unexpected PLY property type ${type}.`)
    at[name] = { o: stride, type }
    stride += width[type]
  }
  if (!['x', 'y', 'z', 'nx', 'ny', 'nz'].every((k) => at[k]?.type?.startsWith('float'))) throw new Error('The PLY has no float x, y, z and normals.')
  const body = end + 'end_header\n'.length
  const view = new DataView(buf.buffer, buf.byteOffset + body, Math.min(count * stride, buf.length - body))
  const n = Math.floor(view.byteLength / stride)
  const positions = new Float32Array(n * 3)
  const normals = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const o = i * stride
    positions[3 * i] = view.getFloat32(o + at.x.o, true)
    positions[3 * i + 1] = view.getFloat32(o + at.y.o, true)
    positions[3 * i + 2] = view.getFloat32(o + at.z.o, true)
    normals[3 * i] = view.getFloat32(o + at.nx.o, true)
    normals[3 * i + 1] = view.getFloat32(o + at.ny.o, true)
    normals[3 * i + 2] = view.getFloat32(o + at.nz.o, true)
  }
  return { count: n, positions, normals }
}

const MAX_GAP = 1.5 // mm: two passes further apart than this read as two surfaces, not one doubled

/**
 * Two skins facing the same way: for an even sample of the points, another
 * point near it whose normal agrees (within about 25°), standing off it
 * along that normal by more than the scan's scatter (min) and at most
 * MAX_GAP, and nearly square above it. Returns { share (of the sample),
 * offsetMm (the median gap), box (of the doubled points), sample } — share
 * 0 when none.
 */
export function doubledSkins({ count, positions, normals }, { noiseMm = 0.01, sample = 6000 } = {}) {
  if (count < 50) return { share: 0, offsetMm: null, box: null, sample: 0 }
  // A grid of cells MAX_GAP across: the twins of a point lie in its cell or the 26 round it.
  const cell = MAX_GAP
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`
  // At most 200 000 points in it: a doubled layer is everywhere along its stretch, so every few points still find it.
  const grid = new Map()
  const gstep = Math.max(1, Math.ceil(count / 200000))
  for (let i = 0; i < count; i += gstep) {
    const k = key(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(i)
  }
  // The points' spacing: how far over to look for one square above another.
  const step = Math.max(1, Math.floor(count / sample))
  const picks = []
  for (let i = 0; i < count && picks.length < sample; i += step) picks.push(i)
  const nearest = []
  for (const i of picks.slice(0, 300)) {
    const [px, py, pz] = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]
    let best = Infinity
    for (const j of grid.get(key(px, py, pz)) ?? []) {
      if (j === i) continue
      const d = Math.hypot(positions[3 * j] - px, positions[3 * j + 1] - py, positions[3 * j + 2] - pz)
      if (d > 0 && d < best) best = d
    }
    if (Number.isFinite(best)) nearest.push(best)
  }
  nearest.sort((a, b) => a - b)
  const spacing = nearest.length ? nearest[nearest.length >> 1] : 0.3
  const lateral = Math.max(0.15, 0.75 * spacing)
  const minGap = Math.max(0.08, 6 * noiseMm, 0.5 * spacing)
  const offsets = []
  const where = [[], [], []]
  // A second layer has only air between it and the first. Any surface between them — the next
  // flank of a thread, the far face of a rib — means solid between: two faces of the part, not two
  // passes of the scan.
  const between = (p, nu, a, cx, cy, cz) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const k of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
        const v = [positions[3 * k] - p[0], positions[3 * k + 1] - p[1], positions[3 * k + 2] - p[2]]
        const along = v[0] * nu[0] + v[1] * nu[1] + v[2] * nu[2]
        if (along * a <= 0 || Math.abs(along) <= minGap || Math.abs(along) >= Math.abs(a) - minGap) continue
        if (Math.hypot(v[0] - along * nu[0], v[1] - along * nu[1], v[2] - along * nu[2]) <= 2 * lateral) return true
      }
    }
    return false
  }
  for (const i of picks) {
    const p = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]
    const n = [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]]
    const nl = Math.hypot(...n)
    if (!(nl > 0.5)) continue
    const nu = n.map((x) => x / nl)
    const [cx, cy, cz] = p.map((x) => Math.floor(x / cell))
    let found = null
    for (let dx = -1; dx <= 1 && found === null; dx++) {
      for (let dy = -1; dy <= 1 && found === null; dy++) {
        for (let dz = -1; dz <= 1 && found === null; dz++) {
          for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
            if (j === i) continue
            const m = [normals[3 * j], normals[3 * j + 1], normals[3 * j + 2]]
            const ml = Math.hypot(...m)
            if (!(ml > 0.5) || (m[0] * nu[0] + m[1] * nu[1] + m[2] * nu[2]) / ml < 0.9) continue
            const v = [positions[3 * j] - p[0], positions[3 * j + 1] - p[1], positions[3 * j + 2] - p[2]]
            const along = v[0] * nu[0] + v[1] * nu[1] + v[2] * nu[2]
            if (Math.abs(along) <= minGap || Math.abs(along) > MAX_GAP) continue
            const side = Math.hypot(v[0] - along * nu[0], v[1] - along * nu[1], v[2] - along * nu[2])
            if (side <= lateral && !between(p, nu, along, cx, cy, cz)) {
              found = Math.abs(along)
              break
            }
          }
        }
      }
    }
    if (found !== null) {
      offsets.push(found)
      for (let k = 0; k < 3; k++) where[k].push(p[k])
    }
  }
  offsets.sort((a, b) => a - b)
  const share = picks.length ? offsets.length / picks.length : 0
  // Where: the middle 90 % of the doubled points each way, so a few stray twins elsewhere do not stretch it.
  const pct = (v, q) => v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))]
  for (const v of where) v.sort((a, b) => a - b)
  const lo = where.map((v) => pct(v, 0.05))
  const hi = where.map((v) => pct(v, 0.95))
  return {
    share: Number(share.toFixed(4)),
    offsetMm: offsets.length ? Number(offsets[offsets.length >> 1].toFixed(2)) : null,
    box: offsets.length ? { min: lo.map((x) => Number(x.toFixed(1))), max: hi.map((x) => Number(x.toFixed(1))) } : null,
    sample: picks.length,
  }
}

const SHARE_DOUBLED = 0.03

/** A warning in a language: as it was worded in English, else by its text there (say). */
export const checkWords = (c, { t, lang }) => (lang !== 'en' && c.say?.key ? t(c.say.key, c.say.vars) : c.text)

/**
 * The warnings, in plain words: [{ kind, text, say: { key, vars } for other languages }]. doubled from
 * doubledSkins, qa from scan_qa, warp from scan_heightmap { levels }.warp,
 * T the tolerance.
 */
export function scanWarnings({ doubled, qa, warp, T = 0.1 }) {
  const out = []
  if (doubled && doubled.share >= SHARE_DOUBLED) {
    const where = doubled.box ? ` between (${doubled.box.min.join(', ')}) and (${doubled.box.max.join(', ')}) mm` : ''
    out.push({
      kind: 'doubled',
      say: { key: mark('Two layers of scan facing the same way, about {mm} mm apart, over {pct} % of the surface{where}: two scans not aligned to each other, or the part moved while it was scanned. The model may read the wrong layer — align or rescan those passes in Revo Scan first.'), vars: { mm: doubled.offsetMm, pct: (100 * doubled.share).toFixed(0), where: doubled.box ? ` [(${doubled.box.min.join(', ')}) – (${doubled.box.max.join(', ')}) mm]` : '' } },
      text: `Two layers of scan facing the same way, about ${doubled.offsetMm} mm apart, over ${(100 * doubled.share).toFixed(0)} % of the surface${where}: two scans not aligned to each other, or the part moved while it was scanned. The model may read the wrong layer — align or rescan those passes in Revo Scan first.`,
    })
  }
  const t = qa?.thickness
  if (t && Number.isFinite(t.tiltDeg)) {
    const drift = Array.isArray(t.run) ? Math.abs(t.run[1] - t.run[0]) : 0
    if (Math.abs(t.tiltDeg) >= 0.5 || drift > T / 2) {
      const note = (qa.notes ?? []).find((s) => /should be parallel/.test(s))
      out.push({
        kind: 'tilt',
        say: { key: mark('Faces that should be parallel are {deg}° apart: the scanner’s tracking may have drifted along the part, or it is tapered.'), vars: { deg: t.tiltDeg } },
        text: note ?? `Faces that should be parallel are ${t.tiltDeg}° apart: the scanner's tracking may have drifted along the part, or it is tapered.`,
      })
    }
  }
  if (warp && (Number(warp.bow) > Math.max(T, 0.1) || Number(warp.rise) > Math.max(T, 0.1))) {
    out.push({
      kind: 'warp',
      say: { key: mark('The largest face is not flat: it bows {bow} mm. The scanner’s tracking may have bent a long part, or the part itself is warped.'), vars: { bow: warp.bow ?? '?' } },
      text: `The largest face is not flat: it bows ${warp.bow ?? '?'} mm${warp.rise !== undefined ? ` (rises ${warp.rise} mm)` : ''}. The scanner's tracking may have bent a long part, or the part itself is warped${warp.note ? ` — ${warp.note}` : ''}.`,
    })
  }
  return out
}

/**
 * The checks on the scan open in the engine, in the part's axes: its points
 * written (scan-points.ply, which the 3D view shows too) and read for a
 * doubled skin, scan_qa's tilt, and the heightmap's warp looking down Z.
 * Returns the warnings; a check that cannot be read is left out.
 */
export async function checkScan({ dir, qa, T, tryCall, log = () => {} }) {
  const file = `${dir}/scan-points.ply`
  await tryCall('export_cloud', { format: 'ply', path: file }, { quiet: true })
  let doubled = null
  try {
    // In a worker (scanwork.js): on a large scan this is seconds the service would not answer.
    doubled = await doubledSkinsApart(file, { noiseMm: qa?.noise?.median ?? 0.01 })
  } catch {
    /* no points to read */
  }
  const warp = (await tryCall('scan_heightmap', { axis: '-z', levels: true, grid: false }, { quiet: true }))?.json?.warp ?? null
  const out = scanWarnings({ doubled, qa, warp, T })
  for (const w of out) log(`Scan check: ${w.text}`)
  return out
}
