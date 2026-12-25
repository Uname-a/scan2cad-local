// SPDX-License-Identifier: AGPL-3.0-only
// The triangles selected on Studio's scan (PARITY.md X3) and its regions
// (X4, X5): what is chosen, which region each triangle is of, what each region
// is, and the edits by hand with their undo. Plain functions of a mesh, run in
// the page's worker (scan.worker.js), so that the view stays free on a scan of
// millions of triangles; regions.js is the page's side.
//
// A region corrected by hand (own) stays as it is when the scan is cut into
// regions again: the slider changes the others.

import { nearestTriangle, pickTriangles } from '../mesh/meshpick.js'
import { ROW, colourOf } from './labels.js'
import { flood, sheetOf } from './meshgraph.js'
import { sideOfLine } from './regionline.js'
import { back, placed, pointed } from './rigid.js'
import { GLANCE, KINDS, atOnce, describe, meetings, ready, readyToGlance, rulesOf, runsOf, segmentMesh } from './segment.js'
import { normalAt } from './surfit.js'

/** Edits by hand kept to be undone. */
const MOST_UNDO = 60
/** Places of a region given for a fit made on the page, at most. */
const MOST_PLACES = 4000
/** A flat face taken out of a selection: its triangles lie so near its direction, degrees, and are so much of the selection's area. */
const FLAT_DEG = 5
const FLAT_SHARE = 0.6
/** A cut is paused this often, ms, to hear whether another is wanted. */
const SLICE_MS = 80
/** The kinds whose surface has a normal to be read off it. */
const SURFACES = new Set(['flat', 'round', 'cone', 'ball', 'ring'])

const PLAIN = [184, 196, 208]
const CHOSEN = [255, 106, 0]

/** Where a place stands in a list of places, x, y, z each: (A, o) → its number for the three floats at o of A, the last of several the same, or −1. The same floats, −0 as 0. */
function placeFinder(cloud) {
  const n = cloud.length / 3
  let size = 16
  while (size < 2 * n) size *= 2
  const table = new Int32Array(size).fill(-1)
  const f = new Float32Array(3)
  const bits = new Uint32Array(f.buffer)
  /** The cell of the table that holds the place, or the empty one it would go to. */
  const cell = (A, o) => {
    const [x, y, z] = [A[o], A[o + 1], A[o + 2]]
    f[0] = x + 0
    f[1] = y + 0
    f[2] = z + 0
    let h = Math.imul(bits[0], 73856093) ^ Math.imul(bits[1], 19349663) ^ Math.imul(bits[2], 83492791)
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
    h = (h ^ (h >>> 13)) & (size - 1)
    for (let v; (v = table[h]) >= 0; h = (h + 1) & (size - 1)) if (cloud[3 * v] === x && cloud[3 * v + 1] === y && cloud[3 * v + 2] === z) break
    return h
  }
  for (let v = 0; v < n; v++) table[cell(cloud, 3 * v)] = v
  return (A, o) => table[cell(A, o)]
}

/** The middles of triangles, x, y, z each, by their corners. */
function middlesOf(P) {
  const out = new Float32Array(P.length / 3)
  for (let i = 0, o = 0; i < P.length; i += 9, o += 3) for (let k = 0; k < 3; k++) out[o + k] = (P[i + k] + P[i + 3 + k] + P[i + 6 + k]) / 3
  return out
}
/** (x, y, z) → which of the places A is nearest within reach, or −1. step: about how far apart they lie. */
function nearestOf(A, step, reach) {
  const size = Math.max(2 * step, reach)
  const cell = (v) => Math.floor(v / size)
  const hash = (i, j, k) => Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)
  const first = new Map()
  const next = new Int32Array(A.length / 3)
  for (let n = 0; n < next.length; n++) {
    const h = hash(cell(A[3 * n]), cell(A[3 * n + 1]), cell(A[3 * n + 2]))
    next[n] = first.get(h) ?? -1
    first.set(h, n)
  }
  return (x, y, z) => {
    let [best, least] = [-1, reach * reach]
    const [i, j, k] = [cell(x), cell(y), cell(z)]
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (let c = k - 1; c <= k + 1; c++) {
      for (let n = first.get(hash(a, b, c)) ?? -1; n >= 0; n = next[n]) {
        const d = (A[3 * n] - x) ** 2 + (A[3 * n + 1] - y) ** 2 + (A[3 * n + 2] - z) ** 2
        if (d <= least) [best, least] = [n, d]
      }
    }
    return best
  }
}

export class RegionWork {
  #sheet = null
  #told = new Map()
  #order = null
  #near = null
  #undo = []
  #redo = []

  constructor(mesh) {
    this.mesh = mesh
    /** 1 where a triangle is selected. */
    this.mask = new Uint8Array(mesh.count)
    /** The region a triangle is of, 0: none. */
    this.label = new Int32Array(mesh.count)
    /** By a region's number: { own: made or corrected by hand, kind: as set by hand or null, was: as it was grown, name }. */
    this.regions = new Map()
    this.how = { fine: 0.5, T: 0.1 }
    this.next = 1
  }

  get sheet() {
    return (this.#sheet ??= sheetOf(this.mesh))
  }

  // ---- what is selected

  /**
   * The selection changed: how 'set', 'add' or 'remove' by what sel takes (meshpick.js), or of its own kinds: 'flood' {
   * point, deg }, 'region' { id }; 'grow' and 'shrink' change what is selected by a ring, 'invert' and 'none' all of it. again: in place of the flood before.
   */
  select({ how = 'set', sel, again = false }) {
    const { mask, mesh } = this
    // The same click with another angle: from what was selected before it.
    if (again && this.before) mask.set(this.before)
    else if (sel.kind === 'flood') this.before = mask.slice()
    if (sel.kind === 'none') mask.fill(0)
    else if (sel.kind === 'invert') for (let t = 0; t < mask.length; t++) mask[t] ^= 1
    else if (sel.kind === 'grow' || sel.kind === 'shrink') this.#ring(mask, sel.kind === 'grow')
    else {
      let took
      if (sel.kind === 'flood') took = flood(this.sheet, nearestTriangle(mesh, sel.point), sel.deg).mask
      else if (sel.kind === 'region') took = this.label.map((l) => (l === sel.id ? 1 : 0))
      else took = pickTriangles(mesh, sel)
      if (how === 'set') mask.fill(0)
      const to = how === 'remove' ? 0 : 1
      for (let t = 0; t < mask.length; t++) if (took[t]) mask[t] = to
    }
    return this.chosen()
  }

  /** A ring of neighbours (edge to edge) more, or less. */
  #ring(mask, more) {
    const { over } = this.sheet
    const flip = []
    for (let t = 0; t < mask.length; t++) {
      if (Boolean(mask[t]) === more) continue
      for (let e = 0; e < 3; e++) {
        const q = over[3 * t + e]
        if (q >= 0 && Boolean(mask[q]) === more) {
          flip.push(t)
          break
        }
      }
    }
    for (const t of flip) mask[t] = more ? 1 : 0
  }

  /** { count, area (mm²) } of what is selected. */
  chosen() {
    let [count, area] = [0, 0]
    const A = this.sheet.area
    for (let t = 0; t < this.mask.length; t++) if (this.mask[t]) (count++, (area += A[t]))
    return { count, area }
  }

  // ---- the regions

  /** The scan cut into regions; those corrected by hand stay. */
  segment(how) {
    this.how = { ...this.how, ...how }
    return this.#cut(atOnce(segmentMesh(this.mesh, this.sheet, this.how)))
  }

  /** The same, given up for null once stale() says that another is wanted. */
  async segmentUnless(stale, how) {
    const asked = { ...this.how, ...how }
    const steps = segmentMesh(this.mesh, this.sheet, asked)
    for (let until = performance.now() + SLICE_MS; ; ) {
      const { value, done } = steps.next()
      if (done) return (this.how = asked), this.#cut(value)
      if (performance.now() < until) continue
      await new Promise((r) => setTimeout(r))
      if (stale()) return null
      until = performance.now() + SLICE_MS
    }
  }

  /** Whether the scan is so large that a first look at its regions is had sooner than they are. */
  get large() {
    return this.mesh.count > 2 * GLANCE
  }

  /** The colours of the regions as a coarser mesh gives them, about what a cut will: nothing is changed by it. look: as picture takes it. */
  glance(how, look) {
    const { label } = this.#numbered(atOnce(segmentMesh(this.mesh, this.sheet, { ...this.how, ...how }, GLANCE)))
    return this.picture(look, label)
  }

  /** A cut's regions numbered from the largest, clear of the numbers of those corrected by hand, which stay: { label, id: its numbers here, own, next }. */
  #numbered(got) {
    const own = new Map([...this.regions].filter(([, r]) => r.own))
    const label = new Int32Array(this.label.length)
    const area = new Map()
    for (let t = 0; t < label.length; t++) if (got.label[t] > 0 && !own.has(this.label[t])) area.set(got.label[t], (area.get(got.label[t]) ?? 0) + this.sheet.area[t])
    const id = new Map()
    let n = 1
    for (const [l] of [...area].sort((a, b) => b[1] - a[1])) {
      while (own.has(n)) n++
      id.set(l, n++)
    }
    for (let t = 0; t < label.length; t++) label[t] = own.has(this.label[t]) ? this.label[t] : (id.get(got.label[t]) ?? 0)
    return { label, id, own, next: Math.max(n, ...[...own.keys()].map((k) => k + 1)) }
  }

  /** A cut taken for the regions, a step of undo. */
  #cut(got) {
    const before = this.#before()
    const { label, id, own, next } = this.#numbered(got)
    this.label = label
    this.regions = new Map([...own, ...[...id].map(([l, k]) => [k, { own: false, kind: null, was: got.kinds.get(l), name: null }])])
    this.next = next
    this.#told.clear()
    this.#near = null
    this.#step(before)
    return this.list()
  }

  /** What the scan needs before the first cut into regions, made while nobody waits for it. */
  warm() {
    ready(this.sheet)
    if (this.large) readyToGlance(this.mesh, this.sheet)
  }

  /** The regions: { regions: [{ id, name, own, given, kind, area, … (segment.js describe), near: [{ id, length, angleDeg }] }], runs, free: the area of none, mm², how, undo, redo }. */
  list() {
    const { sheet, label, regions } = this
    const only = new Set([...regions.keys()].filter((id) => !this.#told.has(id)))
    if (only.size) {
      const kinds = new Map([...regions].flatMap(([id, r]) => (r.kind ? [[id, r.kind]] : [])))
      const was = new Map([...regions].flatMap(([id, r]) => (r.was !== undefined ? [[id, r.was]] : [])))
      for (const r of describe(sheet, label, rulesOf(sheet, this.how), { kinds, was, only })) this.#told.set(r.id, r)
    }
    const meets = (this.#near ??= meetings(sheet, label))
    const near = new Map()
    for (const m of meets) for (const [a, b] of [[m.a, m.b], [m.b, m.a]]) near.set(a, [...(near.get(a) ?? []), { id: b, length: m.length, angleDeg: m.angleDeg }])
    const list = [...regions].flatMap(([id, r]) => {
      const told = this.#told.get(id)
      return told ? [{ ...told, name: r.name, own: r.own, near: (near.get(id) ?? []).sort((a, b) => b.length - a.length) }] : []
    })
    let all = 0
    for (const a of sheet.area) all += a
    return { regions: list.sort((a, b) => a.id - b.id), runs: runsOf(list, meets), all, free: all - list.reduce((s, r) => s + r.area, 0), noise: sheet.noise, how: this.how, undo: this.#undo.length, redo: this.#redo.length }
  }

  /** The region at a place, or 0. */
  at(point) {
    const t = nearestTriangle(this.mesh, point)
    return t < 0 ? 0 : this.label[t]
  }

  /** The regions in a shape on the screen (sel, as pickTriangles takes one, what lies behind left out): those that have a triangle seen in it; whole: and lie in it with all of theirs. */
  within(sel, whole) {
    const { label, mesh } = this
    const count = (mask) => {
      const by = new Map()
      for (let t = 0; t < label.length; t++) if (label[t] && (!mask || mask[t])) by.set(label[t], (by.get(label[t]) ?? 0) + 1)
      return by
    }
    const seen = [...count(pickTriangles(mesh, { ...sel, through: false })).keys()]
    if (!whole || !seen.length) return seen
    const [all, inside] = [count(null), count(pickTriangles(mesh, { ...sel, through: true }))]
    return seen.filter((id) => inside.get(id) === all.get(id))
  }

  // ---- corrected by hand, each one step to undo

  /**
   * One edit: { do: 'new' (the selection a region of its own), 'split' (id: what is selected of it, or with
   * line, a line drawn over the view (regionline.js), its lesser side), 'cut' (id: into its
   * joined pieces), 'merge' (ids), 'add' | 'take' (id: the selection), 'grow' | 'shrink' (id: a ring), 'kind' (id, kind,
   * null: as it looks), 'name' (id, name), 'delete' (ids) }. Answers { id: the region it is about, …list() }, or
   * { why: 'none' | 'all' | 'one' | 'beside' } where there is nothing to do.
   */
  edit({ do: what, id, ids = [], kind = null, name = null, line = null }) {
    const before = this.#before()
    const { label, mask, regions } = this
    const put = (t, l) => {
      this.#touch(label[t])
      this.#touch(l)
      label[t] = l
    }
    const make = (was) => {
      regions.set(this.next, { own: true, kind: null, was, name: null })
      return this.next++
    }
    let to = id
    if (what === 'split' && line) {
      const side = sideOfLine(this.sheet, label, id, line)
      if (!side) return { why: 'beside' }
      to = make(undefined)
      for (const t of side) put(t, to)
      this.#correct(id)
    } else if (what === 'new' || what === 'split') {
      let [n, of] = [0, 0]
      for (let t = 0; t < label.length; t++) {
        if (what === 'split' && label[t] !== id) continue
        of++
        n += mask[t]
      }
      if (!n) return { why: 'none' }
      if (what === 'split' && n === of) return { why: 'all' }
      to = make(undefined)
      for (let t = 0; t < label.length; t++) if (mask[t] && (what === 'new' || label[t] === id)) put(t, to)
      if (what === 'split') this.#correct(id)
      mask.fill(0)
    } else if (what === 'cut') {
      const parts = this.#pieces(id)
      if (parts.length < 2) return { why: 'one' }
      for (const list of parts.slice(1)) {
        const l = make(regions.get(id).was)
        for (const t of list) put(t, l)
      }
      this.#correct(id)
    } else if (what === 'merge') {
      const some = ids.filter((i) => regions.has(i))
      if (some.length < 2) return { why: 'one' }
      // The largest keeps its number and its name.
      const size = new Map(some.map((i) => [i, 0]))
      for (let t = 0; t < label.length; t++) if (size.has(label[t])) size.set(label[t], size.get(label[t]) + this.sheet.area[t])
      to = [...size].sort((a, b) => b[1] - a[1])[0][0]
      for (let t = 0; t < label.length; t++) if (label[t] !== to && size.has(label[t])) put(t, to)
      this.#correct(to)
    } else if (what === 'add' || what === 'take') {
      let n = 0
      for (let t = 0; t < label.length; t++) {
        if (!mask[t] || (label[t] === id) === (what === 'add')) continue
        put(t, what === 'add' ? id : 0)
        n++
      }
      if (!n) return { why: 'none' }
      this.#correct(id)
      mask.fill(0)
    } else if (what === 'grow' || what === 'shrink') {
      const now = label.map((l) => (l === id ? 1 : 0))
      const next = Uint8Array.from(now)
      this.#ring(next, what === 'grow')
      for (let t = 0; t < label.length; t++) if (next[t] !== now[t]) put(t, next[t] ? id : 0)
      this.#correct(id)
    } else if (what === 'kind') {
      if (kind !== null && !KINDS.includes(kind)) throw new Error(`No such kind of region: ${kind}`)
      regions.set(id, { ...regions.get(id), kind, own: true })
      this.#told.delete(id)
    } else if (what === 'name') regions.set(id, { ...regions.get(id), name: name?.trim() || null })
    else if (what === 'delete') {
      const gone = new Set(ids)
      for (let t = 0; t < label.length; t++) if (gone.has(label[t])) put(t, 0)
      to = null
    } else throw new Error(`No such edit of a region: ${what}`)
    this.#sweep()
    this.#step(before)
    return { id: to, ...this.list() }
  }

  /** A region changed by hand: it stays when the scan is cut again, and what it was grown as says nothing of it now. */
  #correct(id) {
    const r = this.regions.get(id)
    if (r) this.regions.set(id, { ...r, own: true, was: undefined })
  }
  #touch(id) {
    this.#told.delete(id)
    this.#near = null
  }
  /** Regions with no triangle left are gone. */
  #sweep() {
    const there = new Set(this.label)
    for (const id of [...this.regions.keys()]) if (!there.has(id)) (this.regions.delete(id), this.#told.delete(id))
  }

  /** The joined pieces of a region, the largest first. */
  #pieces(id) {
    const { over } = this.sheet
    const seen = new Uint8Array(this.label.length)
    const out = []
    for (let from = 0; from < seen.length; from++) {
      if (seen[from] || this.label[from] !== id) continue
      const list = [from]
      seen[from] = 1
      for (const t of list) {
        for (let e = 0; e < 3; e++) {
          const q = over[3 * t + e]
          if (q >= 0 && !seen[q] && this.label[q] === id) (seen[q] = 1), list.push(q)
        }
      }
      out.push(list)
    }
    return out.sort((a, b) => b.length - a.length)
  }

  // ---- undo

  #before() {
    return { label: this.label.slice(), regions: new Map(this.regions), next: this.next, how: this.how }
  }
  #step(was) {
    this.#undo.push(this.#diff(was))
    if (this.#undo.length > MOST_UNDO) this.#undo.shift()
    this.#redo = []
  }
  /** What it takes to go back to `was`: only the triangles whose region is another. */
  #diff(was) {
    const at = []
    for (let t = 0; t < this.label.length; t++) if (this.label[t] !== was.label[t]) at.push(t)
    return { at: Uint32Array.from(at), to: Int32Array.from(at, (t) => was.label[t]), regions: was.regions, next: was.next, how: was.how }
  }
  #go(from, to) {
    const d = from.pop()
    if (!d) return null
    const back = { at: d.at, to: Int32Array.from(d.at, (t) => this.label[t]), regions: this.regions, next: this.next, how: this.how }
    d.at.forEach((t, i) => (this.label[t] = d.to[i]))
    Object.assign(this, { regions: d.regions, next: d.next, how: d.how })
    to.push(back)
    this.#told.clear()
    this.#near = null
    return this.list()
  }
  undo() {
    return this.#go(this.#undo, this.#redo)
  }
  redo() {
    return this.#go(this.#redo, this.#undo)
  }

  // ---- kept, and given to the tools

  /** What tells this mesh from another whatever its pose: triangles, corners and mm² of surface. */
  get key() {
    let all = 0
    for (const a of this.sheet.area) all += a
    return `${this.mesh.count}:${this.mesh.corners.count}:${all.toPrecision(6)}`
  }
  /** What tells the order of its triangles from another, whatever its pose: how they hang together, one after the other. */
  get order() {
    if (this.#order) return this.#order
    let h = 0x811c9dc5
    for (const c of this.mesh.corners.of) h = Math.imul(h ^ c, 0x01000193)
    return (this.#order = (h >>> 0).toString(36))
  }
  /** Each triangle's middle in the axes of the scan's file, in hundredths of a mm. pose: from the file to these triangles. */
  middles(pose) {
    const at = middlesOf(this.mesh.positions)
    const home = pose ? back(pose) : null
    const out = new Int32Array(at.length)
    for (let i = 0; i < at.length; i += 3) placed(home, [at[i], at[i + 1], at[i + 2]]).forEach((v, k) => (out[i + k] = Math.round(100 * v)))
    return out
  }
  /** To be kept with the part: { key, order, how, next, regions }, and the labels beside it. */
  kept() {
    return { key: this.key, order: this.order, how: this.how, next: this.next, regions: [...this.regions].map(([id, r]) => ({ id, own: r.own, kind: r.kind, ...(r.was === undefined ? {} : { was: r.was }), name: r.name })) }
  }
  /**
   * What a run of its own reads of the regions corrected by hand (handfaces.js), in the axes of the scan's file, mm: the
   * surface of each, its area, and places over it with their normals. pose: from the file to these triangles (rigid.js).
   */
  corrected(pose, most = 400) {
    const own = [...this.regions].filter(([, r]) => r.own).map(([id]) => id)
    if (!own.length) return []
    const home = pose ? back(pose) : null
    const near = (p) => p.map((v) => Number(v.toFixed(5)))
    const by = new Map(this.list().regions.map((r) => [r.id, r]))
    return own.flatMap((id) => {
      const r = by.get(id)
      if (!r) return []
      const { P, N } = this.places([id], most)
      const each = (A, of) => Array.from({ length: A.length / 3 }, (_, i) => near(of(home, [A[3 * i], A[3 * i + 1], A[3 * i + 2]])))
      return [{
        id, kind: r.kind, name: r.name, area: Number(r.area.toFixed(2)), rms: r.rms ?? null,
        at: near(placed(home, r.at)),
        ...Object.fromEntries(['normal', 'axis', 'dir'].filter((k) => r[k]).map((k) => [k, near(pointed(home, r[k]))])),
        ...Object.fromEntries(['r', 'R', 'halfAngle', 'out', 'draftDeg'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])),
        points: each(P, placed),
        normals: each(N, pointed),
      }]
    })
  }

  /**
   * The regions of the mesh as it was before an edit, gone over to this one by place, as the engine lays the triangles in
   * another order after an edit and once more when the part is opened. meta, labels: as kept there; P: its corners, or
   * middles: its triangles' middles; move: from there to here (rigid.js). As many triangles, and each takes the region
   * of the nearest that was (smoothed, turned over, opened again); else only one that stands where one stood. False where
   * fewer than half have one.
   */
  carry({ meta, labels, P = null, middles = null }, move = null) {
    if (meta.order !== undefined && meta.order === this.order && labels.length === this.label.length) return this.take({ ...meta, key: this.key }, labels)
    const was = middles ?? middlesOf(P)
    if (move) for (let i = 0; i < was.length; i += 3) was.set(placed(move, [was[i], was[i + 1], was[i + 2]]), i)
    const { step } = this.sheet
    const near = nearestOf(was, step, labels.length === this.label.length ? 2 * step : Math.max(0.02, 0.02 * step))
    const at = middlesOf(this.mesh.positions)
    const label = new Int32Array(this.label.length)
    let found = 0
    for (let t = 0; t < label.length; t++) {
      const from = near(at[3 * t], at[3 * t + 1], at[3 * t + 2])
      if (from < 0) continue
      label[t] = labels[from]
      found++
    }
    return 2 * found >= label.length && this.take({ ...meta, key: this.key, order: this.order }, label)
  }

  /** Taken up as kept: false where they are of another mesh. No step to undo. */
  take({ key, order, how, next, regions }, label) {
    if (key !== this.key || (order !== undefined && order !== this.order) || label.length !== this.label.length) return false
    this.label = Int32Array.from(label)
    this.regions = new Map(regions.map(({ id, own, kind, was, name }) => [id, { own, kind, was, name }]))
    Object.assign(this, { how: { ...this.how, ...how }, next })
    this.#told.clear()
    this.#near = null
    this.#undo = []
    this.#redo = []
    return true
  }

  /** The triangles meant: of some regions (ids), or what is selected. */
  #meant(ids) {
    const some = ids && new Set(ids)
    const out = []
    for (let t = 0; t < this.label.length; t++) if (some ? some.has(this.label[t]) : this.mask[t]) out.push(t)
    return out
  }
  /**
   * Places with their normals and the share of the surface each stands for, for a fit on the page. A normal is its
   * region's own surface's there, where the region has one: a triangle's own is off by degrees on a noisy scan. Answers
   * { P, N, W, box: { min, max }, area }.
   */
  places(ids, most = MOST_PLACES) {
    const { at, N, area } = this.sheet
    const list = this.#meant(ids)
    const m = Math.min(list.length, most)
    const own = new Map(this.list().regions.filter((r) => SURFACES.has(r.kind)).map((r) => [r.id, r]))
    const out = { P: new Float64Array(3 * m), N: new Float64Array(3 * m), W: new Float64Array(m), box: { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, area: 0 }
    for (let i = 0; i < m; i++) {
      const t = list[Math.floor((i * list.length) / m)]
      for (let k = 0; k < 3; k++) {
        out.P[3 * i + k] = at[3 * t + k]
        out.N[3 * i + k] = N[3 * t + k]
      }
      const s = own.get(this.label[t])
      if (s) {
        const n = normalAt(s, at[3 * t], at[3 * t + 1], at[3 * t + 2])
        const way = n[0] * N[3 * t] + n[1] * N[3 * t + 1] + n[2] * N[3 * t + 2] < 0 ? -1 : 1
        for (let k = 0; k < 3; k++) out.N[3 * i + k] = way * n[k]
      }
      out.W[i] = area[t]
    }
    for (const t of list) {
      out.area += area[t]
      for (let o = 9 * t; o < 9 * t + 9; o++) {
        const v = this.mesh.positions[o]
        if (v < out.box.min[o % 3]) out.box.min[o % 3] = v
        if (v > out.box.max[o % 3]) out.box.max[o % 3] = v
      }
    }
    return out
  }

  /**
   * Of these triangles those of the flat face most of them are of, by area: what a flood took of the rounding round it is
   * left out. All of them where no one flat face is so much of it, as on a round wall.
   */
  #flat(some) {
    const { N, area } = this.sheet
    let of = some
    for (const deg of [180, 30, 15, FLAT_DEG]) {
      const n = [0, 1, 2].map((k) => of.reduce((s, t) => s + area[t] * N[3 * t + k], 0))
      const least = Math.cos((deg * Math.PI) / 180) * Math.hypot(...n)
      of = some.filter((t) => N[3 * t] * n[0] + N[3 * t + 1] * n[1] + N[3 * t + 2] * n[2] >= least)
    }
    const all = (list) => list.reduce((s, t) => s + area[t], 0)
    return all(of) > FLAT_SHARE * all(some) ? of : some
  }
  /**
   * The engine's own numbers of the scan's vertices there, an even share of them where there are more than most. cloud: the
   * engine's vertices in its order, x, y, z each, as the triangles lie. flat: of the flat face there alone (#flat).
   */
  vertices(ids, cloud, most = MOST_PLACES, flat = false) {
    const { corners, positions: P } = this.mesh
    if (!this.numbers || this.numbers.of !== cloud) {
      const find = placeFinder(cloud)
      const to = new Int32Array(corners.count)
      for (let c = 0; c < corners.count; c++) to[c] = find(P, 3 * corners.first[c])
      this.numbers = { of: cloud, to }
    }
    const { to } = this.numbers
    const seen = new Uint8Array(cloud.length / 3)
    const list = new Int32Array(seen.length)
    let n = 0
    const meant = this.#meant(ids)
    for (const t of flat ? this.#flat(meant) : meant) {
      for (let k = 0; k < 3; k++) {
        const v = to[corners.of[3 * t + k]]
        if (v >= 0 && !seen[v]) (seen[v] = 1), (list[n++] = v)
      }
    }
    if (n <= most) return [...list.subarray(0, n)]
    return Array.from({ length: most }, (_, i) => list[Math.floor((i * n) / most)])
  }

  /** The colour of every triangle, four bytes each, in rows of ROW. regions: whether they are shown; hot: those picked, lighter than the rest. label: the region of each triangle. */
  picture({ regions = true, hot = [] } = {}, label = this.label) {
    const { mask } = this
    const out = new Uint8Array(4 * ROW * Math.max(1, Math.ceil(label.length / ROW)))
    const lit = new Set(hot)
    const by = new Map([...(label === this.label ? this.regions.keys() : new Set(label).difference(new Set([0])))].map((id) => {
      const c = colourOf(id)
      return [id, lit.size ? c.map((v) => (lit.has(id) ? Math.min(255, v + 40) : Math.round(0.35 * v + 0.65 * 200))) : c]
    }))
    for (let t = 0; t < label.length; t++) {
      const c = mask[t] ? CHOSEN : ((regions && by.get(label[t])) || PLAIN)
      const o = 4 * t
      out[o] = c[0]
      out[o + 1] = c[1]
      out[o + 2] = c[2]
      out[o + 3] = 255
    }
    return out
  }
}
