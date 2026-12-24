// SPDX-License-Identifier: AGPL-3.0-only
// Deviation at named points (CAPTURE.md Y48): a list of points on the CAD
// part, each with a name, its nominal place and, where given, the surface's
// normal there and a tolerance of its own, read off the scan once it lies in
// the part's coordinates (inspect.js). For each point the scan's vertices
// round it, facing its way, are fitted with a small plane; where the line
// through the nominal point along its normal meets that plane is the actual
// point, and how far along the normal is the deviation (outward +, as the
// deviation map has it). How far those vertices scatter about their plane is
// how sure the reading is.
//
// The list comes as a CSV dropped with the scan and the STEP: a header row
// naming the columns (name, x, y, z; nx, ny, nz and tol optional), commas,
// semicolons or tabs between them. A CSV without a name column is a point
// cloud, as before.
//
// Each point is judged as the whole part is (inspect.js inspectVerdict), with
// the scanner's error e: within its tolerance less e, in; beyond its tolerance
// plus e, out; between, cannot be told.

import fs from 'node:fs'
import { mark } from '../public/i18n.js'

/** Points read from a list, at most. */
export const MAX_POINTS = 500
/** A points list is a small file. */
const MAX_BYTES = 1024 * 1024
/** The ball the vertices round a point are taken from, mm, widened up to WIDEST where too few lie in it. */
export const RADIUS = 1
export const WIDEST = 4
/** The fewest vertices a point is read from. */
export const FEWEST = 6
/** Vertices facing more than this far from the point's normal are another side of the part. */
const FACING_DEG = 60

const NAME = /^(name|label|id|point|point ?name)$/i
const TOL = /^(tol|tolerance|±|\+\/-)$/i

/** The header and separator of a CSV's first line, or null. */
function headerOf(line) {
  const sep = [';', '\t', ','].find((c) => line.includes(c))
  if (!sep) return null
  const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase())
  const at = (re) => cols.findIndex((c) => re.test(c))
  const name = at(NAME)
  const x = cols.indexOf('x')
  const y = cols.indexOf('y')
  const z = cols.indexOf('z')
  if (name < 0 || x < 0 || y < 0 || z < 0) return null
  return { sep, name, x, y, z, nx: cols.indexOf('nx'), ny: cols.indexOf('ny'), nz: cols.indexOf('nz'), tol: at(TOL) }
}

/** Whether a file is a list of named points rather than a scan: a small CSV or TXT whose header names a point and x, y, z. */
export function isPointsList(file) {
  if (!/\.(csv|txt)$/i.test(file)) return false
  try {
    const st = fs.statSync(file)
    if (!st.isFile() || st.size > MAX_BYTES) return false
    const fd = fs.openSync(file, 'r')
    try {
      const b = Buffer.alloc(Math.min(st.size, 4096))
      fs.readSync(fd, b, 0, b.length, 0)
      const first = b.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0]
      return headerOf(first) !== null
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
}

/**
 * A list's points: { points: [{ name, at: [x, y, z], normal: [unit] | null, tolMm | null }], skipped: [{ line, why }] }.
 * Decimal commas are read where the separator is not a comma. Throws when there is no header to read it by.
 */
export function readPointsList(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/)
  const h = headerOf(lines[0] ?? '')
  if (!h) throw Object.assign(new Error('A points list needs a header row naming its columns: name, x, y, z (nx, ny, nz and tol if wanted).'), { code: 'points-unreadable' })
  const num = (s) => {
    if (s == null) return NaN
    const v = s.trim().replace(/^"|"$/g, '')
    return v === '' ? NaN : Number(h.sep === ',' ? v : v.replace(',', '.'))
  }
  const points = []
  const skipped = []
  const names = new Set()
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    const c = lines[i].split(h.sep)
    const name = (c[h.name] ?? '').trim().replace(/^"|"$/g, '').slice(0, 40)
    const at = [num(c[h.x]), num(c[h.y]), num(c[h.z])]
    if (!name || !at.every(Number.isFinite)) {
      skipped.push({ line: i + 1, why: !name ? 'no name' : 'x, y and z are not all numbers' })
      continue
    }
    if (names.has(name)) {
      skipped.push({ line: i + 1, why: `${name} is named twice` })
      continue
    }
    if (points.length >= MAX_POINTS) {
      skipped.push({ line: i + 1, why: `more than ${MAX_POINTS} points` })
      continue
    }
    let normal = h.nx >= 0 && h.ny >= 0 && h.nz >= 0 ? [num(c[h.nx]), num(c[h.ny]), num(c[h.nz])] : null
    const len = normal && normal.every(Number.isFinite) ? Math.hypot(...normal) : 0
    normal = len > 1e-9 ? normal.map((v) => v / len) : null
    const tol = h.tol >= 0 ? num(c[h.tol]) : NaN
    names.add(name)
    points.push({ name, at, normal, tolMm: tol > 0 && tol < 100 ? tol : null })
  }
  return { points, skipped }
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const round = (v, d = 4) => Number(v.toFixed(d)) + 0

/**
 * One point read off the scan's vertices round it (positions and their normals, [[x, y, z]]): the plane through them,
 * met along the point's normal (or theirs, where it has none). { actual, deviationMm, normal, n, scatterMm } or null
 * where too few lie round it or the plane runs along the normal.
 */
export function readPoint(p, positions, normals) {
  const n = positions.length
  if (n < FEWEST) return null
  const c = [0, 1, 2].map((i) => positions.reduce((s, q) => s + q[i], 0) / n)
  // Their own plane: the mean of their normals, which for a few vertices round one place is the surface's.
  const m = [0, 1, 2].map((i) => normals.reduce((s, q) => s + q[i], 0))
  const ml = Math.hypot(...m)
  if (ml < 1e-9) return null
  const mu = m.map((v) => v / ml)
  const along = p.normal ?? mu
  const cos = dot(along, mu)
  if (Math.abs(cos) < 0.3) return null
  const t = dot([c[0] - p.at[0], c[1] - p.at[1], c[2] - p.at[2]], mu) / cos
  const off = positions.map((q) => dot([q[0] - c[0], q[1] - c[1], q[2] - c[2]], mu))
  const scatter = Math.sqrt(off.reduce((s, v) => s + v * v, 0) / n)
  return { actual: p.at.map((v, i) => round(v + t * along[i])), deviationMm: round(t), normal: along.map((v) => round(v, 5)), n, scatterMm: round(scatter) }
}

/**
 * A point's verdict at its tolerance T and the scanner's error e (as inspectVerdict judges the part): 'in', 'out',
 * 'untold' (e could take it either way), or 'none' (not read).
 */
export function pointVerdict(deviationMm, T, e = 0) {
  if (deviationMm == null) return 'none'
  const d = Math.abs(deviationMm)
  if (d <= Math.max(0, T - e)) return 'in'
  if (d > T + e) return 'out'
  return 'untold'
}

/**
 * Every point of a list read off the scan, through the engine (call: scan_query). T: the part's tolerance, for points
 * without their own; e: the scanner's error. { points: [{ name, nominal, normal, actual?, deviationMm?, tolMm, n?,
 * scatterMm?, verdict }], in, out, untold, none }.
 */
export async function measurePoints(list, { call, T, e = 0 }) {
  const out = []
  for (const p of list) {
    let read = null
    for (let r = RADIUS; r <= WIDEST && !read; r *= 2) {
      const q = (await call('scan_query', { near: { at: p.at, radius: r }, fields: 'all', limit: 400, ...(p.normal ? { normal: { dir: p.normal, withinDeg: FACING_DEG } } : {}) })).json
      read = readPoint(p, q?.points ?? [], q?.normals ?? [])
    }
    const tolMm = p.tolMm ?? T
    out.push({ name: p.name, nominal: p.at, normal: read?.normal ?? p.normal, ...(read ? { actual: read.actual, deviationMm: read.deviationMm, n: read.n, scatterMm: read.scatterMm } : {}), tolMm, verdict: pointVerdict(read?.deviationMm ?? null, tolMm, e) })
  }
  const count = (v) => out.filter((x) => x.verdict === v).length
  return { points: out, in: count('in'), out: count('out'), untold: count('untold'), none: count('none') }
}

/** The points' line, in the report's language (t), or null: how many in, out, cannot be told, not read. */
export function pointsWords(r, t) {
  if (!r?.points?.length) return null
  const parts = [t(mark('{n} named points: {in} within their tolerance'), { n: r.points.length, in: r.in })]
  if (r.out) parts.push(t(mark('{n} outside it ({names})'), { n: r.out, names: r.points.filter((x) => x.verdict === 'out').slice(0, 6).map((x) => x.name).join(', ') }))
  if (r.untold) parts.push(t(mark('{n} that cannot be told'), { n: r.untold }))
  if (r.none) parts.push(t(mark('{n} with no scan there to read'), { n: r.none }))
  return parts.join('; ')
}

/** The points read, as a CSV beside the report: name, nominal, normal, actual, deviation and its ±, tolerance, verdict, how it was named. */
export function pointsCsv(points) {
  const f = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
  const rows = ['name,x,y,z,nx,ny,nz,actual_x,actual_y,actual_z,deviation_mm,plus_minus_mm,tolerance_mm,verdict,points_read,scatter_mm,from']
  for (const p of points) {
    const name = /[",\n]/.test(p.name) ? `"${p.name.replace(/"/g, '""')}"` : p.name
    rows.push([name, ...p.nominal.map(f), ...(p.normal ?? [null, null, null]).map(f), ...(p.actual ?? [null, null, null]).map(f), f(p.deviationMm), f(p.u), f(p.tolMm), p.verdict, f(p.n), f(p.scatterMm), p.from ?? ''].join(','))
  }
  return `${rows.join('\r\n')}\r\n`
}
