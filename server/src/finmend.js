// SPDX-License-Identifier: AGPL-3.0-only
// The skins a cut left (fins.js, hair: walls a few hundredths of a millimetre thick, over a hole the cut was to open)
// taken away, at the end of a run and before the part is exported: the cut that stops short of the face is carried on
// past it, by its own extent, so it stays one feature with one number to change. Whoever made it — the built-in route or
// the AI model — the mend is the same: the extrude that cuts, or the tool behind a boolean or a pattern, or a drilled
// hole, whose end lies at the skin.
//
// Kept only where the skins are gone, the solids are as many and as closed, no hollow is sealed in, and no more
// material went than the skins had: a pocket's floor beside the hole is not dug deeper. Else taken back, and the
// skin told of by the check of the finished part (pipeline.js checkFins).

import { FIN_HAIR_MM } from './fins.js'
import { wholeAnswer } from './spilled.js'
import { PAST_END, ROOM } from './through.js'

/** Cuts looked at in one run, and the time for it, ms. */
const CUTS_MOST = 12
const MEND_MS = 90000
/** A cut's end is the skin's within this, mm, and runs square to it within this. */
const NEAR = FIN_HAIR_MM + 0.02
const SQUARE = Math.cos((2 * Math.PI) / 180)

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const r4 = (x) => Math.round(x * 1e4) / 1e4

/** The feature a reference names: by its id (a body of it, id.n, also) or its name. */
const named = (features, ref) => features.find((f) => f.id === ref || f.name === ref || (typeof ref === 'number' && f.id === Math.floor(ref)))

/** The features that do the cutting where a face says it was made by name: an extrude that cuts, a hole, the tools behind a boolean or a pattern. */
export function cuttersOf(features, name) {
  const out = []
  const seen = new Set()
  const add = (f, tool) => {
    if (!f || seen.has(f)) return
    seen.add(f)
    if (f.kind === 'hole' || (f.kind === 'extrude' && (tool || f.op === 'cut'))) out.push(f)
    else if (f.kind === 'pattern') add(named(features, f.body), tool)
    else if (f.kind === 'boolean' && (tool || f.op === 'cut')) for (const t of [f.tool].flat()) add(named(features, t), true)
  }
  const f = features.find((x) => x.name === name)
  // A new body is a cutter where a boolean cuts with it, or with a pattern of it.
  const cutsWith = (x, deep = 0) => deep < 4 && features.some((g) => (g.kind === 'boolean' && g.op === 'cut' && [g.tool].flat().some((t) => named(features, t) === x)) || (g.kind === 'pattern' && named(features, g.body) === x && cutsWith(g, deep + 1)))
  add(f, f ? cutsWith(f) : false)
  return out
}

/**
 * Whether a cut left a wall: one of its two faces (fins.js finProbed) was made by one, or it is not known what made them.
 * features: the tree in full. A foil extruded, or a shell's own thin wall, has neither.
 */
export function leftByCut(features, faces) {
  const by = (faces ?? []).map((x) => features.find((f) => f.name === x.feature))
  return by.length < 2 || by.some((f) => !f || f.op === 'cut' || f.kind === 'hole' || f.kind === 'cutPlane' || cuttersOf(features, f.name).length > 0)
}

/**
 * The end of a cut that lies at a skin: skin { at, dir (its normal), thickMm }, f the feature, frame its sketch's
 * (an extrude's). Returns 'from', 'to' or, for a hole, 'depth'; null where the skin is not at its end.
 */
export function endAt(f, frame, skin) {
  if (f.kind === 'hole') return Number.isFinite(f.depth) ? 'depth' : null
  const n = frame?.normal
  if (!n || !frame.origin || !skin.dir || Math.abs(dot(n, skin.dir)) < SQUARE) return null
  const x = f.extent
  const [from, to] = x?.kind === 'symmetric' ? [-x.total / 2, x.total / 2] : x?.kind === 'distance' ? [x.from ?? 0, x.to] : []
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  const h = dot(skin.at, n) - dot(frame.origin, n)
  const [a, b] = [Math.abs(h - Math.min(from, to)), Math.abs(h - Math.max(from, to))]
  if (Math.min(a, b) > NEAR + skin.thickMm[1]) return null
  return a < b === from <= to ? 'from' : 'to'
}

/** What to set on a cut so that its end runs by mm further on: the number, or, where a parameter drives it, its expression and that much more. */
export function carriedOn(f, end, by) {
  const e = f.exprs ?? {}
  if (f.kind === 'hole') return e.depth ? { exprs: { ...e, depth: `(${e.depth}) + ${r4(by)}` } } : { depth: f.depth + by }
  const x = f.extent
  const both = x.kind === 'symmetric'
  const at = both ? { from: -x.total / 2, to: x.total / 2 } : { from: x.from ?? 0, to: x.to }
  const up = at[end] >= at[end === 'to' ? 'from' : 'to']
  const more = (up ? 1 : -1) * by
  const extent = { ...(both ? {} : x), kind: 'distance', ...at, [end]: at[end] + more }
  const said = both && e['extent.total'] ? { 'extent.from': `-(${e['extent.total']}) / 2`, 'extent.to': `(${e['extent.total']}) / 2` } : { 'extent.from': e['extent.from'], 'extent.to': e['extent.to'] }
  if (said[`extent.${end}`]) said[`extent.${end}`] = `(${said[`extent.${end}`]}) ${more < 0 ? '-' : '+'} ${r4(by)}`
  const { 'extent.total': _, ...rest } = e
  const exprs = Object.fromEntries(Object.entries({ ...rest, ...said }).filter(([, v]) => v))
  return { extent, ...(Object.keys(exprs).length || Object.keys(e).length ? { exprs } : {}) }
}

/**
 * The part's skins mended. read: () → { list } the part's skins now (pipeline.js partFins, hairs). Returns { found, left,
 * mended: [{ cut, by, skins }], seconds } or null where there is none, or none could be read.
 */
export async function mendSkins({ tryCall, read, log = () => {}, clock = Date.now }) {
  const t0 = clock()
  const quiet = { quiet: true }
  let skins = (await read())?.list ?? []
  if (!skins.length) return null
  const found = skins.length
  const check = async () => {
    const bodies = (await tryCall('reverse_body_check', {}, quiet))?.json?.bodies
    if (!Array.isArray(bodies)) return null
    const sum = (k) => bodies.reduce((n, b) => n + (Number(b[k]) || 0), 0)
    return { solids: JSON.stringify(bodies.map((b) => [b.name, b.solids, b.closed, b.valid !== false])), voids: sum('voids'), volume: sum('volume') }
  }
  const features = async () => wholeAnswer((await tryCall('reverse_feature_list', { detail: 'full' }, quiet))?.json)?.features ?? []
  /** How far off the nearest thing stands from the skins, either way square to them, mm: a second wall there is not to be dug into. */
  const clear = async (list) => {
    const rays = list.slice(0, 40).flatMap((s) => [1, -1].map((way) => ({ from: s.at.map((v, k) => v + way * (s.thickMm[1] + 0.01) * s.dir[k]), dir: s.dir.map((v) => way * v) })))
    const read = wholeAnswer((await tryCall('reverse_body_probe', { rays }, quiet))?.json)?.rays ?? []
    return Math.min(Infinity, ...read.map((r) => (r?.startsInside ? 0 : (r?.hits?.[0]?.t ?? Infinity))))
  }
  const mended = []
  const tried = new Set()
  const done = () => ({ found, left: skins.length, mended, seconds: Math.round((clock() - t0) / 100) / 10 })
  let list = await features()
  let was = await check()
  if (!was || !list.length) return done()
  /** The next cut to carry on, with the skins at its end: the later of the two features a skin lies between first. */
  const next = () => {
    for (const skin of skins) {
      const by = [...new Set((skin.faces ?? []).map((f) => f.feature).filter(Boolean))].sort((a, b) => list.findIndex((f) => f.name === b) - list.findIndex((f) => f.name === a))
      for (const name of by) {
        for (const f of cuttersOf(list, name)) {
          const frame = f.kind === 'extrude' ? named(list, f.sketchId)?.frame : null
          const end = endAt(f, frame, skin)
          if (!end || tried.has(`${f.id ?? f.name} ${end}`)) continue
          const cuts = (s) => (s.faces ?? []).some((x) => cuttersOf(list, x.feature).includes(f))
          return { f, end, at: skins.filter((s) => cuts(s) && endAt(f, frame, s) === end) }
        }
      }
    }
    return null
  }
  while (skins.length && mended.length < CUTS_MOST && clock() - t0 < MEND_MS) {
    const cut = next()
    if (!cut) break
    tried.add(`${cut.f.id ?? cut.f.name} ${cut.end}`)
    const thick = Math.max(...cut.at.map((s) => s.thickMm[1]))
    const theirs = cut.at.reduce((v, s) => v + s.areaMm2 * s.thickMm[1], 0)
    let kept = null
    // With room to spare, half way at most to what stands behind; and where that digs into the part, as far as the skin is thick.
    for (const room of new Set([Math.max(PAST_END, Math.min(ROOM, (await clear(cut.at)) / 2)), PAST_END])) {
      const mark = (await tryCall('history_checkpoint', {}, quiet))?.json?.checkpoint
      if (mark === undefined) return done()
      const by = thick + room
      const r = await tryCall('reverse_feature_update', { feature: cut.f.name, set: carriedOn(cut.f, cut.end, by), detail: 'none' }, quiet)
      const now = r && (r.json?.status ?? 'ok') === 'ok' ? await check() : null
      // The engine writes a volume in six figures.
      const went = now ? was.volume - now.volume : Infinity
      const after = now && now.solids === was.solids && now.voids <= was.voids && went <= 3 * theirs + 0.1 + 4e-6 * was.volume ? (await read())?.list : null
      if (after && after.length < skins.length) {
        kept = { cut: cut.f.name, by: r4(by), skins: skins.length - after.length }
        ;[skins, was] = [after, now]
        break
      }
      // Not put back, it is not known what the part is now: no more is tried on it, and the finished part's check has the word.
      if (!(await tryCall('history_restore', { checkpoint: mark }, quiet))) {
        log(`Skins: ${cut.f.name} carried on, and the engine would not put it back`)
        return done()
      }
    }
    if (!kept) continue
    mended.push(kept)
    log(`Skins: ${kept.cut} ended ${r4(thick)} mm short of a face and left ${kept.skins === 1 ? 'a skin' : `${kept.skins} skins`} there: carried on ${kept.by} mm`)
    list = await features()
  }
  if (skins.length) log(`Skins: ${skins.length} wall${skins.length === 1 ? '' : 's'} under ${FIN_HAIR_MM} mm thick left, at no cut's end that could be carried on`)
  return done()
}
