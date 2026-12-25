// SPDX-License-Identifier: AGPL-3.0-only
// A stacked part's pockets with sloped walls (AUDIT Q5): a recess in a
// face whose sides lean — a chamfered or drafted pocket, the M12 charger
// adapter's 1 mm recess in its underside, its walls at 45°. The built-in
// route models a part slab by slab, each slab its outline at its middle
// extruded straight between two levels: a pocket's leaning wall comes out
// upright, half the slab's thickness off at its ends, and the angle check
// reads it 35–45° from the scan. Here each hole of a slab is read from the
// scan's walls in the band: where they lean, the hole is filled and cut again
// as a drafted pocket from its mouth (the face it opens on), at the lean read
// off the scan — 30, 45 or 60° where it is within 1.5° of one. Kept only
// where the part fits the scan as well or better and nothing else fails.

import { snapDraft } from './profile.js'
import { PAST_END } from './through.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const toWorld = (frame, [u, v]) => [0, 1, 2].map((k) => frame.origin[k] + u * frame.basisU[k] + v * frame.basisV[k])
const pieceKey = (k) => String(k).split('@')[0]

/**
 * A slab's holes: its sketch's regions that its extrude leaves out and that
 * lie inside one it keeps, as boxes in the world, the band's thickness wider
 * round. regions: reverse.feature.list's, kept: the extrude's region keys.
 */
export function slabHoles(regions, kept, frame, pad, minArea = 2) {
  const keptSet = new Set((kept ?? []).map(pieceKey))
  const all = regions ?? []
  const solid = all.filter((r) => keptSet.has(pieceKey(r.key)))
  const inside = (r, o) => o.min[0] <= r.min[0] && o.min[1] <= r.min[1] && o.max[0] >= r.max[0] && o.max[1] >= r.max[1]
  return all
    .filter((r) => !keptSet.has(pieceKey(r.key)) && Number(r.area) >= minArea && solid.some((o) => o !== r && inside(r, o)))
    .map((r) => {
      const corners = [
        [r.min[0], r.min[1]],
        [r.min[0], r.max[1]],
        [r.max[0], r.min[1]],
        [r.max[0], r.max[1]],
      ].map((uv) => toWorld(frame, uv))
      const min = [0, 1, 2].map((k) => Math.min(...corners.map((c) => c[k])) - pad)
      const max = [0, 1, 2].map((k) => Math.max(...corners.map((c) => c[k])) + pad)
      return { key: r.key, inside: r.inside, area: r.area, box: { min, max } }
    })
}

/** Whether a band's walls round a hole lean (bandSlope's reading): enough of them, and far more leaning than upright. */
export function leans(s, { minPoints = 30, share = 2 } = {}) {
  return Boolean(s && s.sloped >= minPoints && s.sloped >= share * s.walls && s.deg > 5 && s.deg < 80)
}

/**
 * Where a slab runs from and to along axis i as it is built now: its levels are parameters by then, rounded to 0.01 mm, and
 * a pocket cut to them as they were read stops short of a hole that goes on above it. {} where its extent does not say.
 */
export function slabNow(extent, frame, i) {
  const [o, n] = [frame?.origin?.[i], frame?.normal?.[i]]
  if (extent?.kind !== 'distance' || !Number.isFinite(extent.from) || !Number.isFinite(extent.to) || !Number.isFinite(o) || !(Math.abs(n) > 0.999)) return {}
  const ends = [extent.from, extent.to].map((t) => o + Math.sign(n) * t).sort((p, q) => p - q)
  return { lo: ends[0], hi: ends[1] }
}

/**
 * The kept part's sloped pockets made, on the part open in the engine.
 * slabs: [{ feature, sketch, lo, hi }] along axis i (its letter a); scan:
 * the scan worker (bandSlope); scoreOf(body) its share within ±T. Returns
 * [{ slab, deg, mouth, depth }] for the pockets made.
 */
export async function draftPockets({ tryCall, scan, i, a, slabs, body, T, scoreOf, log = () => {} }) {
  const plans = []
  for (const read of slabs) {
    const sk = (await tryCall('reverse_feature_list', { feature: read.sketch, detail: 'full' }, { quiet: true }))?.json
    const ex = (await tryCall('reverse_feature_list', { feature: read.feature, detail: 'full' }, { quiet: true }))?.json
    const slab = { ...read, ...slabNow(ex?.feature?.extent, sk?.frame, i) }
    const t = slab.hi - slab.lo
    if (!(t > 0)) continue
    const kept = ex?.feature?.regions ?? ex?.regions
    if (!sk?.frame || !Array.isArray(kept)) continue
    for (const hole of slabHoles(sk.regions, kept, sk.frame, t + 0.5)) {
      const s = await scan.bandSlope(i, slab.lo, slab.hi, { box: hole.box })
      if (!leans(s)) continue
      plans.push({ slab, hole, kept, t, deg: snapDraft(s.deg), mouth: s.facing < 0 ? 'lo' : 'hi' })
    }
  }
  if (!plans.length) return []
  const before = new Set(((await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []).filter((f) => f.status && !['ok', 'suppressed', 'rolled back'].includes(f.status)).map((f) => f.name))
  const fresh = (r) => (r?.json?.failed ?? []).filter((x) => !before.has(x.name))
  const was = (await scoreOf(body, { quiet: true })).withinT
  // The solids and their hollows: a pocket that leaves either more is no pocket.
  const shape = async () => {
    const bodies = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json?.bodies ?? []
    return { solids: bodies.length, voids: bodies.reduce((v, b) => v + (Number(b.voids) || 0), 0) }
  }
  const was2 = await shape()
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return []
  const made = []
  const filled = new Map()
  for (const [k, p] of plans.entries()) {
    const n = k + 1
    const { slab, hole, t, deg } = p
    const at = p.mouth === 'lo' ? slab.lo : slab.hi
    // The hole filled in its slab; then cut again from its mouth, the sides leaning in at deg going in.
    const keep = [...(filled.get(slab.feature) ?? p.kept), hole.key]
    filled.set(slab.feature, keep)
    const u = await tryCall('reverse_feature_update', { features: [{ feature: slab.feature, set: { regions: keep } }], detail: 'none' }, { quiet: true })
    if (!u || fresh(u).length) break
    const box = { min: [...hole.box.min], max: [...hole.box.max] }
    box.min[i] = slab.lo - 0.5
    box.max[i] = slab.hi + 0.5
    const sketch = `Pocket ${n}`
    const sk = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: sketch, plane: { kind: 'world', axis: a, offset: at }, sketch: { fit: { chains: 'all', closeGaps: 0.5, level: p.mouth === 'lo' ? t / 2 : -t / 2, draftDeg: deg, within: { world: box } } } }, detail: 'none' }, { quiet: true })
    const listed = sk ? (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json : null
    const region = (listed?.regions ?? []).filter((r) => Array.isArray(r.inside)).sort((x, y) => y.area - x.area)[0]
    if (!region) break
    // Along the plane's normal from the mouth into the part: the slab's way from its foot or its top.
    const into = p.mouth === 'lo' ? 1 : -1
    const sign = Math.sign(dot(listed.frame?.normal ?? [0, 0, 0], [0, 1, 2].map((q) => (q === i ? 1 : 0)))) || 1
    // From a hair outside the mouth: started on it, the cut leaves a skin there and the pocket a hollow.
    const out = Math.max(0.05, 0.05 * t)
    // And a hair past the slab, whose other face another slab's hole may open on.
    const deep = t + PAST_END
    const extent = into * sign > 0 ? { kind: 'distance', from: -out, to: deep } : { kind: 'distance', from: -deep, to: out }
    const cut = await tryCall('reverse_feature_add', { feature: { kind: 'extrude', name: `${sketch} cut`, sketchId: sketch, regions: [{ at: region.inside }], extent, draftDeg: deg, op: 'cut' }, detail: 'none' }, { quiet: true })
    if (!cut || (cut.json?.status ?? 'ok') !== 'ok' || fresh(cut).length) break
    made.push({ slab: slab.feature, deg, mouth: Math.round(at * 1000) / 1000, depth: Math.round(t * 1000) / 1000 })
  }
  const now = made.length === plans.length ? (await scoreOf(body, { quiet: true })).withinT : -1
  const after = made.length === plans.length ? await shape() : was2
  const sealed = after.solids > was2.solids || after.voids > was2.voids
  if (made.length < plans.length || sealed || now < was - 0.2) {
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    log(made.length < plans.length ? `A pocket with leaning walls was read off the scan but would not build: left as the slabs model it` : sealed ? `The pockets with leaning walls taken back: they would leave the part ${after.solids > was2.solids ? 'in pieces' : 'with a hollow inside'}` : `The pockets with leaning walls taken back: the part would fit the scan less well, ${now}% within ±${T} mm against ${was}%`)
    return []
  }
  for (const m of made) log(`A pocket's walls lean ${m.deg}° in the scan: cut from its mouth at ${m.mouth} mm, ${m.depth} mm deep, in place of ${m.slab}'s upright walls`)
  log(`The part with its pockets drafted: ${now}% within ±${T} mm, ${was}% before`)
  return made
}
