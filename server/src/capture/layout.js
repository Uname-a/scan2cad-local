// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The marker layout checked (CAPTURE.md Y66): where the dots on a part, a mat or a frame round it will lead the
// tracker astray or leave it short, each with what to do, and each marker by how well it is seen.
//
// - look-alike: the dots a frame saw there are laid out like others elsewhere, as closely as the tracker tells
//   places apart (track.js placesFor and lookAlike: the same test that refuses a place found from nothing), so a
//   frame seeing only those cannot be placed.
// - row: the dots a frame saw there lie in a line, so the turn about it is not pinned down.
// - too-close: two map dots nearer than a marker is wide: one marker in the map twice (or one that moved and
//   was kept in both places) when no frame saw them together; else two stuck too close, read as one at a slant.
// - too-few: frames there saw fewer dots than a place found from nothing needs (FIND_AGREE).
// Each marker: how often it was seen of the frames it faced inside the view, how far its sightings scatter from
// its place, and the steepest angle it was seen at (the scanner's own limit is near 60° on every project read).
//
// With frames (a finished scan, or the tracker's own frames as it goes) the views are what the frames saw. With
// none (a layout planned, a mat measured once), each dot's view is the dots within a view's reach of it.
import { mark } from '../../public/i18n.js'
import { apply, createMarkerMap, invert, lookAlike, placeGap, placesFor, AGREE, FIND_AGREE, NEAR } from './track.js'

const LOOK_APART = 2 // mm: a place further than this from the true one is another place
const ROW_WIDTH = 2 // mm: dots whose spread across their line is under this lie in a row
const ROW_LONG = 20 // mm: and along it over this (three dots close together are no row, only few)
const VIEW_REACH = 100 // mm: a view's reach with no frames (frames see 165 to 305 mm across on the projects read)
const CLUSTER = 40 // mm: findings of one kind this near each other are one
const TOO_FEW_FRAMES = 20 // frames, at least, in a stretch with too few before it is said (fewer: a glimpse, held through;
// over 50 projects, 1,177 stretches of any length, 253 of 20 frames or more)
const ORDER = { 'look-alike': 0, 'too-close': 1, row: 2, 'too-few': 3 }
const FACING = 60 // degrees: a dot further from facing the camera than this is not expected to be seen
const NEIGHBOURS = 2.5 // the layout's usual spacing (nearest dot) times this: the dots beside one, whose being seen
// says it was due too (30 mm at least)
const POOR_SHARE = 0.5 // a dot read in under this share of the frames it was due in, against the scan's usual, is poor
const POOR_SCATTER = 0.1 // mm: or whose sightings scatter more than this and twice the scan's usual
const FAIR_SHARE = 0.8 // under this share, against the usual: fair
const DUE_LEAST = 10 // frames a dot was due in, at least, before it is graded

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const dist = (a, b) => len(sub(a, b))
const mean = (ps) => [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length)
const r1 = (v) => Math.round(v * 10) / 10
const r2 = (v) => Math.round(v * 100) / 100
const quantile = (xs, f) => {
  const s = Float64Array.from(xs).sort()
  return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : NaN
}

/** The line through points ps: its direction, how long they run along it and how widely they spread across it (rms). */
function lineOf(ps) {
  const c = mean(ps)
  const q = ps.map((p) => sub(p, c))
  // The main direction by power iteration on the spread.
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => q.reduce((s, p) => s + p[i] * p[j], 0)))
  let v = [1, 0.7, 0.3]
  for (let k = 0; k < 40; k++) {
    const w = [0, 1, 2].map((i) => dot(m[i], v))
    const l = len(w)
    if (l < 1e-12) break
    v = w.map((x) => x / l)
  }
  const along = q.map((p) => dot(p, v))
  const across = q.map((p, i) => len(sub(p, v.map((x) => x * along[i]))))
  return { c, dir: v, long: Math.max(...along) - Math.min(...along), wide: Math.sqrt(across.reduce((s, x) => s + x * x, 0) / q.length) }
}

/** Of the candidates, the point furthest from every dot: where one more dot does most. */
function emptiest(cands, map) {
  let best = null, bd = -1
  for (const c of cands) {
    let d = Infinity
    for (const e of map.dots) d = Math.min(d, dist(e.p, c))
    if (d > bd) {
      bd = d
      best = c
    }
  }
  return best
}

/** Findings near each other (CLUSTER) of one kind made one: the first kept, with the others' frames and dots added in. */
function gather(found) {
  const out = []
  for (const f of found) {
    const same = out.find((g) => g.kind === f.kind && dist(g.at, f.at) < CLUSTER)
    if (!same) {
      out.push({ ...f, dots: [...f.dots], frames: f.frames ?? 0 })
      continue
    }
    for (const d of f.dots) if (!same.dots.includes(d)) same.dots.push(d)
    same.frames += f.frames ?? 0
    if (f.fewest !== undefined) same.fewest = Math.min(same.fewest, f.fewest)
  }
  return out
}

/**
 * The layout checked. markers: [{ p | position | centre: [x, y, z], n | normal }] or [[x, y, z]], in mm, the world
 * the frames are placed in. frames: [{ pose, seen: [{ p | position, n | normal }] }] (a pose maps the frame's camera
 * into the world; seen in the camera), or null. markerSize: the dots' diameter, mm (6 on the projects read).
 * Returns { markers: [{ i, p, seen, faced, share, scatter, steepest, quality: 'good' | 'fair' | 'poor' | null }],
 * findings: [{ kind, dots, at, add?, frames?, fewest?, apartMm?, together?, rivalAt?, rivalDots? }], views, reach }.
 * A finding's dots are indices into markers; at is where it is on the part, add where one more dot would settle it.
 */
export function checkLayout(markers, { frames = null, markerSize = 6 } = {}) {
  const pts = markers.map((m) => (Array.isArray(m) ? m : m.p ?? m.position ?? m.centre))
  const normals = markers.map((m) => (Array.isArray(m) ? null : m.n ?? m.normal ?? null))
  const map = createMarkerMap(pts.map((p, i) => ({ position: p, normal: normals[i] })))
  const dots = map.dots // in the order given: dot i is markers[i]
  const info = dots.map((d, i) => ({ i, p: d.p, seen: 0, faced: 0, facedSeen: 0, sq: 0, steepest: 0 }))
  const found = []

  // The views: what each frame saw, as map dots; or each dot with those within reach.
  const views = []
  let reach = VIEW_REACH
  if (frames?.length) {
    for (const f of frames) {
      if (!f?.pose) continue
      const ids = []
      for (const s of f.seen ?? []) {
        const c = s.p ?? s.position
        const w = apply(f.pose, c)
        const d = map.nearest(w, NEAR)
        if (!d || ids.includes(d.id)) continue
        ids.push(d.id)
        const m = info[d.id]
        m.seen++
        m.sq += dist(w, d.p) ** 2
        const n = s.n ?? s.normal
        if (n) m.steepest = Math.max(m.steepest, (Math.acos(Math.min(1, Math.abs(dot(c, n)) / len(c))) * 180) / Math.PI)
      }
      const zs = (f.seen ?? []).map((s) => (s.p ?? s.position)[2])
      views.push({ ids, pose: f.pose, centre: apply(f.pose, [0, 0, zs.length ? quantile(zs, 0.5) : 300]), saw: (f.seen ?? []).length })
    }
    const spans = views.filter((v) => v.ids.length >= 2).map((v) => Math.max(...v.ids.flatMap((a) => v.ids.map((b) => dist(dots[a].p, dots[b].p)))))
    if (spans.length) reach = quantile(spans, 0.5) / 2
    // Which frames each dot was due in: inside the view (where nearly every sighting falls, in the camera), facing the
    // camera (Revo Scan's marker normals point out of the part, toward a camera that sees them), and two of the dots
    // beside it seen: the part hiding it, or the view's edge, mostly cancel out. Beside: within NEIGHBOURS times the
    // layout's usual spacing.
    const cams = []
    for (const f of frames) for (const s of f?.seen ?? []) cams.push(s.p ?? s.position)
    const tx = cams.map((c) => c[0] / c[2]), ty = cams.map((c) => c[1] / c[2]), tz = cams.map((c) => c[2])
    const box = { x: [quantile(tx, 0.02), quantile(tx, 0.98)], y: [quantile(ty, 0.02), quantile(ty, 0.98)], z: [quantile(tz, 0.02) - 10, quantile(tz, 0.98) + 10] }
    const spacing = quantile(dots.map((d) => dots.reduce((s, e) => (e === d ? s : Math.min(s, dist(e.p, d.p))), Infinity)), 0.5)
    const by = Math.max(30, NEIGHBOURS * spacing)
    const beside = dots.map((d) => dots.filter((e) => e !== d && dist(e.p, d.p) <= by).map((e) => e.id))
    for (const v of views) {
      const saw = new Set(v.ids)
      const back = invert(v.pose)
      for (const m of info) {
        let n = 0
        for (const e of beside[m.i]) if (saw.has(e) && ++n >= 2) break
        if (n < 2) continue
        const c = apply(back, m.p)
        if (c[2] < box.z[0] || c[2] > box.z[1]) continue
        const x = c[0] / c[2], y = c[1] / c[2]
        if (x < box.x[0] || x > box.x[1] || y < box.y[0] || y > box.y[1]) continue
        const nm = dots[m.i].n
        if (nm) {
          const nc = [back[0] * nm[0] + back[1] * nm[1] + back[2] * nm[2], back[4] * nm[0] + back[5] * nm[1] + back[6] * nm[2], back[8] * nm[0] + back[9] * nm[1] + back[10] * nm[2]]
          if ((Math.acos(Math.max(-1, Math.min(1, -dot(c, nc) / len(c)))) * 180) / Math.PI > FACING) continue
        }
        m.faced++
        if (saw.has(m.i)) m.facedSeen++
      }
    }
  } else {
    for (const d of dots) {
      const ids = map.within(d.p, reach).map((e) => e.id)
      views.push({ ids, pose: null, centre: d.p, saw: ids.length })
    }
  }

  // Too few: views with fewer dots than a place found from nothing needs.
  // Where one more dot goes is chosen once the views are gathered into stretches (below).
  for (const v of views) {
    if (v.ids.length >= FIND_AGREE) continue
    found.push({ kind: 'too-few', dots: v.ids, at: v.centre, frames: frames ? 1 : 0, fewest: v.ids.length })
  }

  // Look-alikes and rows: of the views around each dot (the one nearest a view's middle), the one seeing fewest dots
  // (AGREE at least): the hardest there, since a frame seeing more has more to tell places apart by. One search per
  // dot at most (on a mat of 244 dots, 8,991 frames: 24 s when it was one per 20 mm cell of the views' middles).
  const around = new Map()
  for (const v of views) {
    if (v.ids.length < AGREE) continue
    const mid = v.ids.reduce((b, i) => (dist(dots[i].p, v.centre) < dist(dots[b].p, v.centre) ? i : b), v.ids[0])
    const had = around.get(mid)
    if (!had || v.ids.length < had.ids.length) around.set(mid, v)
  }
  const searched = new Set()
  for (const v of around.values()) {
    const key = [...v.ids].sort((a, b) => a - b).join(',')
    if (searched.has(key)) continue
    searched.add(key)
    const ps = v.ids.map((i) => dots[i].p)
    const line = lineOf(ps)
    if (line.wide < ROW_WIDTH && line.long > ROW_LONG) {
      const n = v.ids.map((i) => dots[i].n).filter(Boolean)
      const across = n.length ? (() => {
        const nm = mean(n)
        const c = [line.dir[1] * nm[2] - line.dir[2] * nm[1], line.dir[2] * nm[0] - line.dir[0] * nm[2], line.dir[0] * nm[1] - line.dir[1] * nm[0]]
        const l = len(c)
        return l > 1e-6 ? c.map((x) => x / l) : null
      })() : null
      const step = Math.max(10, line.long / Math.max(1, v.ids.length - 1))
      const add = across ? emptiest([1, -1].map((s) => line.c.map((x, k) => x + s * step * across[k])), map) : null
      found.push({ kind: 'row', dots: v.ids, at: line.c, add, frames: 1 })
    }
    // Where else these dots fit as well as here: the true place is where they lie (the world as the camera).
    const seen = ps.map((p) => ({ p }))
    const places = placesFor(map, seen)
    const here = places.find((pl) => placeGap(pl.pose, IDENTITY, ps) < LOOK_APART) ?? { agree: ps.length, rms: 0 }
    const rival = places.filter((pl) => placeGap(pl.pose, IDENTITY, ps) >= LOOK_APART && lookAlike(here, pl, AGREE)).sort((a, b) => b.agree - a.agree || a.rms - b.rms)[0]
    if (rival) {
      const rivalPts = ps.map((p) => apply(rival.pose, p))
      const rivalDots = rivalPts.map((p) => map.nearest(p, NEAR)).filter(Boolean).map((d) => d.id)
      const at = mean(ps)
      // One more dot among these, where the others have none: where the nearest dot is furthest.
      const cands = []
      for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) cands.push(mean([ps[a], ps[b]]))
      found.push({ kind: 'look-alike', dots: v.ids, at, add: emptiest(cands, map), frames: 1, rivalAt: mean(rivalPts), rivalDots, apartMm: r1(placeGap(rival.pose, IDENTITY, ps)) })
    }
  }

  // Too close: map dots nearer than a marker is wide; seen together in a frame or not.
  for (const d of dots) for (const e of map.within(d.p, markerSize)) {
    if (e.id <= d.id) continue
    const together = views.filter((v) => v.pose && v.ids.includes(d.id) && v.ids.includes(e.id)).length
    found.push({ kind: 'too-close', dots: [d.id, e.id], at: mean([d.p, e.p]), apartMm: r1(dist(d.p, e.p)), together: frames ? together : null })
  }

  const gathered = gather(found).filter((f) => f.kind !== 'too-few' || !frames || f.frames >= TOO_FEW_FRAMES)
  gathered.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (b.frames ?? 0) - (a.frames ?? 0))
  for (const f of gathered) {
    if (f.kind !== 'too-few') continue
    const near = map.within(f.at, reach).map((e) => e.p)
    f.add = emptiest([f.at, ...near.map((p) => mean([p, f.at]))], map)
  }
  const findings = gathered.map((f) => ({ ...f, at: f.at.map(r1), add: f.add ? f.add.map(r1) : undefined, rivalAt: f.rivalAt ? f.rivalAt.map(r1) : undefined }))
  // Each marker against the others of the same scan: how often a scanner reads markers it faces varies with the part
  // and the light (a median of 0.4 to 0.96 on the projects read), so it is the markers read far less often than the
  // rest, or whose sightings scatter far more, that are poor.
  const shareOf = (m) => (m.faced >= DUE_LEAST ? m.facedSeen / m.faced : null)
  const scatterOf = (m) => (m.seen ? Math.sqrt(m.sq / m.seen) : null)
  const usualShare = quantile(info.map(shareOf).filter((x) => x !== null), 0.5)
  const usualScatter = quantile(info.map(scatterOf).filter((x) => x !== null), 0.5)
  const out = info.map((m) => {
    const share = shareOf(m)
    const scatter = scatterOf(m)
    const quality = !frames || share === null ? null : share < POOR_SHARE * usualShare || (scatter ?? 0) > Math.max(POOR_SCATTER, 2 * usualScatter) ? 'poor' : share < FAIR_SHARE * usualShare ? 'fair' : 'good'
    return { i: m.i, p: m.p.map(r2), seen: m.seen, faced: m.faced, share: share === null ? null : r2(share), scatter: scatter === null ? null : Math.round(scatter * 1000) / 1000, steepest: r1(m.steepest), quality }
  })
  return { markers: out, findings, views: views.length, reach: r1(reach) }
}

const IDENTITY = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/**
 * A saved scan's layout checked: its frames read through open (a brand's openFrames: { info: { ids }, pose(id) or
 * frame(id) → { pose }, markers(id) → [{ position, normal }], close() }) from a copy in workDir, then checkLayout on markers (the
 * markers its scan saw, in the frames' world). onProgress({ done, total }) while the frames are read. Returns
 * checkLayout's result with frames, the frames placed.
 */
export async function layoutOfFrames(dir, { open, markers, markerSize = 6, workDir, onProgress = () => {} }) {
  const r = await open(dir, { workDir })
  const frames = []
  try {
    const ids = r.info.ids
    for (let k = 0; k < ids.length; k++) {
      const pose = r.pose ? r.pose(ids[k]) : r.frame(ids[k])?.pose
      if (pose) frames.push({ pose, seen: r.markers(ids[k]) ?? [] })
      if (k % 500 === 0) onProgress({ done: k, total: ids.length })
    }
  } finally {
    r.close()
  }
  return { ...checkLayout(markers, { frames, markerSize }), frames: frames.length }
}

const xyz = (p) => (p ? p.map((x) => x.toFixed(0)).join(', ') : '')

/** A finding in words, for the window: { key, vars }, the key marked for translation (as mend.js stepSay). */
export function findingSay(f) {
  const vars = { n: f.dots.length, at: xyz(f.at), add: xyz(f.add), mm: f.apartMm, other: xyz(f.rivalAt), frames: f.frames, fewest: f.fewest }
  if (f.kind === 'look-alike') return { key: mark('{n} dots around {at} mm are laid out like others {mm} mm away, around {other}: one more dot near {add} tells them apart.'), vars }
  if (f.kind === 'row') return { key: mark('{n} dots around {at} mm lie in a row, which leaves the turn about it loose: one more dot off the line, near {add}.'), vars }
  if (f.kind === 'too-close' && f.together === 0) return { key: mark('Two markers {mm} mm apart around {at} mm, closer than a marker is wide, never seen together: one marker listed twice, or one that moved.'), vars }
  if (f.kind === 'too-close' && f.together) return { key: mark('Two markers {mm} mm apart around {at} mm, closer than a marker is wide: at a slant they read as one. Take one off.'), vars }
  if (f.kind === 'too-close') return { key: mark('Two markers {mm} mm apart around {at} mm, closer than a marker is wide.'), vars }
  if (f.frames) return { key: mark('{frames} frames around {at} mm saw {fewest} dots at the fewest, short of the five a place found from nothing needs: more dots near {add}.'), vars }
  return { key: mark('Around {at} mm a view holds {fewest} dots, short of the five a place found from nothing needs: more dots near {add}.'), vars }
}
