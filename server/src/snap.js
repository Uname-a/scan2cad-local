// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Faces snapped to the part's axes and to each other (AUDIT Q1). A face
// fitted to a scan comes out 89.9° to the floor where the designer drew 90°:
// the engineer's bar is ±0.5°, and a face 0.1° off reads as a mistake. Each
// sketch's lines that are nearly level or upright (on the part's axes),
// square or parallel to each other, or at a standard angle (30, 45, 60°) are
// held so, within SNAP_DEG (profile.js snapPicks) — the relations the engine
// reads off the fit (reverse.sketch.candidates), added to the sketch. A snap
// that would move the outline more than T off where the scan put it, or
// leave its pieces further off their points than T, is taken back and said.
// So is one that leaves a fin on the part (fins.js): a cut the model ended
// exactly on a face goes through it while the two lines agree to the
// kernel's tolerance, and a snap's re-solve moves one a micron and leaves
// a wall of no thickness standing (the lock-side scale of 13 Dec).

import { SNAP_DEG, SNAP_SHORT_DEG, compareScore, snapPicks, snapWords } from './profile.js'
import { finSame } from './fins.js'

const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d

/** The edit's answer: the farthest a piece moved, mm, and whether the solve held. */
function editOutcome(json) {
  const moved = Math.max(0, ...(json?.moved?.pieces ?? []).map((p) => Number(p.mm) || 0))
  return { moved, ok: json?.solve?.ok !== false && (json?.feature?.status ?? json?.status ?? 'ok') === 'ok', redundant: Number(json?.solve?.redundant) || 0 }
}

/**
 * A sketch's faces snapped: the snaps tried together, a group that moves the
 * outline past T (or will not solve) taken back and tried again in halves,
 * nearest first, each kept while every piece stays within T of where the fit
 * put it. Each edit re-solves the sketch, seconds on a sketch of a hundred
 * pieces or more (a scanned free-form section, not a drawn profile): the edits
 * a sketch gets are capped by its size (snapEdits), and the snaps not reached
 * are left as fitted and counted. keeps: { before(), after() } — before()
 * ahead of the first edit, after() once a group holds: a reason it is taken
 * back all the same (a fin it leaves on the part, snapPart), or null.
 * Returns { snaps: [{ sketch, kind, words, pieces, offDeg, nominal?,
 * movedMm }], refused: [{ …, why, fin? }], untried }.
 */
export async function snapSketch({ sketch, T, tryCall, maxDeg = SNAP_DEG, short = false, keeps = null }) {
  const read = (await tryCall('reverse_sketch_candidates', { sketch, net: { angleDeg: short ? Math.max(maxDeg, SNAP_SHORT_DEG) : maxDeg, mm: 0.001 }, limit: 400 }, { quiet: true }))?.json
  // The relations it holds already: a snap they imply is not added again.
  if (!snapPicks(read?.candidates, { maxDeg: short ? Math.max(maxDeg, SNAP_SHORT_DEG) : maxDeg }).length) return { snaps: [], refused: [], untried: 0 }
  const listed = (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json?.sketch
  const lengths = new Map((listed?.entities ?? []).filter((e) => e.kind === 'line' && Array.isArray(e.a) && Array.isArray(e.b)).map((e) => [e.id, Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])]))
  const picks = snapPicks(read?.candidates, { maxDeg, held: listed?.constraints, ...(short ? { lengths } : {}) })
  if (!picks.length) return { snaps: [], refused: [], untried: 0 }
  let edits = snapEdits((listed?.entities ?? []).filter((e) => !e.construction).length)
  let untried = 0
  const said = (c, movedMm, why) => ({ sketch, kind: c.kind, words: snapWords(c), pieces: c.pieces, offDeg: round(Math.abs(c.off)), ...(c.kind === 'angle' ? { nominal: c.nominal } : {}), movedMm: round(movedMm), ...(why ? { why } : {}) })
  // Kept while no piece moves further than T from where the fit put it on the scan, and the sketch still solves, defined no twice over.
  const within = (o) => o.ok && o.moved <= T && !(o.redundant > 0)
  // The snaps in groups, halved where a group will not hold — all of them in
  // one edit when they do, as most do — so a sketch of forty snaps with one
  // bad among them takes a dozen edits, not forty. The travel of each piece
  // is added up, so the outline as a whole stays within T.
  const travel = new Map()
  const snaps = []
  const refused = []
  const tryGroup = async (group) => {
    if (edits <= 0) {
      untried += group.length
      return
    }
    edits--
    await keeps?.before()
    const r = await tryCall('reverse_sketch_edit', { sketch, add: { constraints: group.flatMap((c) => c.constraints) }, detail: 'brief' }, { quiet: true })
    const o = r ? editOutcome(r.json) : { ok: false, moved: 0, redundant: 0 }
    const most = Math.max(0, ...(r?.json?.moved?.pieces ?? []).map((p) => (travel.get(p.id) ?? 0) + (Number(p.mm) || 0)))
    const held = Boolean(r) && within({ ...o, moved: most })
    // Within T and solved, and still not kept: what it leaves on the part (a fin).
    const left = held && keeps ? await keeps.after() : null
    if (held && !left) {
      for (const p of r.json?.moved?.pieces ?? []) travel.set(p.id, (travel.get(p.id) ?? 0) + (Number(p.mm) || 0))
      snaps.push(...group.map((c) => said(c, o.moved)))
      return
    }
    if (r) await tryCall('history_undo', {}, { quiet: true })
    if (group.length > 1) {
      const half = Math.ceil(group.length / 2)
      await tryGroup(group.slice(0, half))
      await tryGroup(group.slice(half))
      return
    }
    if (left) refused.push({ ...said(group[0], o.moved, left), fin: true })
    // Refused outright, a solve that failed, or a relation said twice: a conflict with the snaps already in, no news.
    else if (r && o.ok && !(o.redundant > 0)) refused.push(said(group[0], most, `it would move the outline ${round(most, 3)} mm`))
  }
  await tryGroup(picks)
  return { snaps, refused, untried }
}

/**
 * The kept part's short sides squared (profile.js snapPicks, lengths): a 3 mm edge fitted a degree off is as likely the
 * scan's rounded corner as the part's. Taken back where the part fits the scan less well for it, or its mesh, closed
 * before, is not after: moved slab by slab, outlines that met leave slivers the mesher cannot close. score(): % within
 * ±T; closed(): whether the part's STL is. Returns { snaps } or null with nothing to square or it taken back.
 */
export async function squareShort({ sketches, T, tryCall, score, closed, log = () => {} }) {
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return null
  const was = await score()
  const snaps = []
  for (const sketch of sketches) snaps.push(...(await snapSketch({ sketch, T, tryCall, short: true })).snaps)
  if (!snaps.length) return null
  const now = await score()
  const why = now < was - SHORT_SLACK ? `the part would fit the scan less well (${now}% against ${was}%)` : (await closed()) ? null : 'the part’s mesh would not close'
  if (!why) return { snaps, withinT: now }
  await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
  log(`${snaps.length} short side${snaps.length === 1 ? '' : 's'} left as fitted: squared, ${why}`)
  return null
}

/** What the short sides squared may cost the fit, points. */
const SHORT_SLACK = 0.2

/** Sketch pieces times edits a sketch's snaps may take: about two seconds' solving. */
export const SNAP_EDIT_PIECES = 480

/**
 * How many edits a sketch of this many pieces gets: 12 for a drawn profile,
 * down to 2 for a scanned free-form section. per: pieces times edits (each
 * edit a re-solve of the sketch and a rebuild of the part after it).
 */
export function snapEdits(pieces, per = SNAP_EDIT_PIECES) {
  if (!(pieces > 0)) return 12
  return Math.max(2, Math.min(12, Math.floor(per / pieces)))
}

/** A sketch's snaps said in the job's log, or nothing. */
export function snapLog(sketch, { snaps, refused, untried = 0 }, T, summary) {
  const lines = []
  if (snaps.length) lines.push(`${sketch}: ${summary(snaps)}`)
  if (untried) lines.push(`${sketch}: ${untried} face${untried === 1 ? '' : 's'} within ±0.5° of square, parallel or a standard angle left as fitted, not tried: a sketch this large takes seconds an edit`)
  for (const r of refused) lines.push(`${sketch}: a face ${r.offDeg}° off ${r.words} left as fitted: ${r.why}${r.fin ? '' : `, past ±${T} mm`}`)
  return lines
}

/**
 * What an AI model built, snapped the same way after it finishes: every
 * sketch in the feature tree, the part rebuilt on them. The part is read
 * against the scan before and after; where the snaps cost it more than
 * slack points of the share within ±T, or leave a feature failed, every snap
 * is taken back (history.restore) and that is said. fins(known): the part's
 * fins as they stand (pipeline.js partFins; those known before passed, not
 * measured again), or null where they cannot be read — a snap that leaves
 * one not there before is taken back by itself, the others kept. Returns
 * { snaps, refused, before, after, undone } or null when there is no sketch.
 */
export async function snapPart({ T, tryCall, slack = 0.5, fins = null }) {
  const features = (await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []
  // A feature that stood failed or unbuilt before is not the snaps' doing.
  const down = (fs) => fs.filter((f) => !f.rolledBack && !['ok', 'suppressed', 'rolled back'].includes(f.status ?? 'ok')).map((f) => f.name)
  const downBefore = new Set(down(features))
  const sketches = features.filter((f) => f.kind === 'sketch' && !f.rolledBack).map((f) => f.name)
  if (!sketches.length) return null
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return null
  const score = async () => compareScore((await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json)
  const before = await score()
  const snaps = []
  const refused = []
  // The fins the part has before the first snap, read once and only where a sketch has a snap to try; after each
  // group that holds, the fins again: one not among them is the snap's doing.
  let known
  const keeps = fins && {
    before: async () => {
      if (known === undefined) known = (await fins([])) ?? null
    },
    after: async () => {
      if (!known) return null
      const now = await fins(known)
      if (!now) return null
      const fresh = now.find((f) => !known.some((k) => finSame(k, f)))
      if (fresh) return `it would leave a fin on the part (${fresh.sizeMm.join(' × ')} mm, ${fresh.thickMm[1] - fresh.thickMm[0] < 0.005 ? fresh.thickMm[1] : fresh.thickMm.join('–')} mm thick, at ${fresh.at.join(', ')})`
      known = now
      return null
    },
  }
  for (const sketch of sketches) {
    const r = await snapSketch({ sketch, T, tryCall, keeps: keeps || null })
    snaps.push(...r.snaps)
    refused.push(...r.refused)
  }
  if (!snaps.length) return { snaps, refused, before, after: before, undone: false }
  const after = await score()
  const failed = down((await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []).filter((n) => !downBefore.has(n))
  const worse = before && after ? after.withinT < before.withinT - slack : !after
  if (worse || failed.length) {
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    return { snaps: [], refused, before, after, undone: { snaps: snaps.length, why: failed.length ? `${failed[0]} would not build on them` : `the part would fit the scan less well: ${after?.withinT ?? '?'} % within ±${T} mm against ${before?.withinT} %` } }
  }
  return { snaps, refused, before, after, undone: false }
}
