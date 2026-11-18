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

import { SNAP_DEG, compareScore, snapPicks, snapWords } from './profile.js'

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
 * put it. Returns { snaps: [{ sketch, kind, words, pieces, offDeg, nominal?,
 * movedMm }], refused: [{ …, why }] }.
 */
export async function snapSketch({ sketch, T, tryCall, maxDeg = SNAP_DEG }) {
  const read = (await tryCall('reverse_sketch_candidates', { sketch, net: { angleDeg: maxDeg, mm: 0.001 }, limit: 400 }, { quiet: true }))?.json
  // The relations it holds already: a snap they imply is not added again.
  if (!snapPicks(read?.candidates, { maxDeg }).length) return { snaps: [], refused: [] }
  const held = (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json?.sketch?.constraints
  const picks = snapPicks(read?.candidates, { maxDeg, held })
  if (!picks.length) return { snaps: [], refused: [] }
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
    const r = await tryCall('reverse_sketch_edit', { sketch, add: { constraints: group.flatMap((c) => c.constraints) }, detail: 'brief' }, { quiet: true })
    const o = r ? editOutcome(r.json) : { ok: false, moved: 0, redundant: 0 }
    const most = Math.max(0, ...(r?.json?.moved?.pieces ?? []).map((p) => (travel.get(p.id) ?? 0) + (Number(p.mm) || 0)))
    if (r && within({ ...o, moved: most })) {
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
    // Refused outright, a solve that failed, or a relation said twice: a conflict with the snaps already in, no news.
    if (r && o.ok && !(o.redundant > 0)) refused.push(said(group[0], most, `it would move the outline ${round(most, 3)} mm`))
  }
  await tryGroup(picks)
  return { snaps, refused }
}

/** A sketch's snaps said in the job's log, or nothing. */
export function snapLog(sketch, { snaps, refused }, T, summary) {
  const lines = []
  if (snaps.length) lines.push(`${sketch}: ${summary(snaps)}`)
  for (const r of refused) lines.push(`${sketch}: a face ${r.offDeg}° off ${r.words} left as fitted: ${r.why}, past ±${T} mm`)
  return lines
}

/**
 * What an AI model built, snapped the same way after it finishes: every
 * sketch in the feature tree, the part rebuilt on them. The part is read
 * against the scan before and after; where the snaps cost it more than
 * slack points of the share within ±T, or leave a feature failed, every snap
 * is taken back (history.restore) and that is said. Returns { snaps,
 * refused, before, after, undone } or null when there is no sketch.
 */
export async function snapPart({ T, tryCall, slack = 0.5 }) {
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
  for (const sketch of sketches) {
    const r = await snapSketch({ sketch, T, tryCall })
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
