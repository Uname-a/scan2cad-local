// SPDX-License-Identifier: AGPL-3.0-only
// What can be answered to each thing the one click was unsure of (CLEANUP.md
// K81), worked out while its check of itself (selfcheck.js, K75) still has the
// clouds at hand. A finding is about some of the scan's points; its two
// answers are about them:
//
// - keep: they are in the cleaned scan. For a piece that was kept, nothing to
//   do; for one a step took, that step taken back: isolation told to keep the
//   piece, a delete or another step switched off.
// - take: they are out of it. For one that was taken, nothing to do; for a
//   piece that was kept, a step that deletes it.
//
// Each is tried here before it is offered: a delete must take what the finding
// is about and leave all else, a step taken back must bring it back and little
// else (the base's step switched off brings the table with it). One that does
// not is not offered; the page's own tool for it is named instead (tool).
//
// The points each finding is about are kept beside the cleanup's state
// (FOUND_FILE), a pick of them, for the view to light: a piece already taken
// is in no cloud the view has.

import crypto from 'node:crypto'
import path from 'node:path'
import { Kept } from './selectkept.js'
import { checkStep } from './ops.js'
import { selectionMask } from './select.js'
import { writeCloud } from './store.js'

/** The points the findings are about, in the job's clean folder: a cloud whose `scan` is the finding's number (lit). */
export const FOUND_FILE = 'found.s2cc'
export const foundFile = (jobDir) => path.join(jobDir, 'clean', FOUND_FILE)
/** Points kept of each, at most. */
const LIT = 3000
/** A delete takes this share at least of what the finding is about; and of all else, the part or another piece, no more than this share of the part. */
const TAKES = 0.7
const SPARES = 0.01
/** A step taken back brings this share of it back at least; and of other points, no more than this many times its own. */
const BRINGS = 0.5
const BESIDES = 1.5
/** The most points a step names (ops.js isolate). */
const MOST_NAMED = 50

/** A finding's name: the same for the same finding on the same scans, so an answer kept is found again. */
export const idOf = (u) => `${u.why}-${crypto.createHash('sha1').update(JSON.stringify([u.why, u.name ?? null, u.at ?? null, u.share ?? null])).digest('hex').slice(0, 8)}`

/** Every so many of a list of points, [x y z …], at most LIT of them. */
function thinned(pts) {
  const n = pts.length / 3
  if (n <= LIT) return pts
  const out = new Float32Array(3 * LIT)
  for (let i = 0; i < LIT; i++) out.set(pts.subarray(3 * Math.floor((i * n) / LIT), 3 * Math.floor((i * n) / LIT) + 3), 3 * i)
  return out
}

/** The points of a cloud a mask marks, at most LIT, evenly. */
function marked(cloud, mask) {
  let n = 0
  for (let i = 0; i < cloud.count; i++) if (mask[i]) n++
  const step = Math.max(1, Math.ceil(n / LIT))
  const out = []
  let seen = 0
  for (let i = 0; i < cloud.count; i++) if (mask[i] && seen++ % step === 0) out.push(cloud.positions[3 * i], cloud.positions[3 * i + 1], cloud.positions[3 * i + 2])
  return Float32Array.from(out)
}

/** A step as it is, to go back to. */
const wasOf = (step) => ({ enabled: step.enabled, params: step.params })

/** How a step gives back what it took round a point, the least change first: [{ enabled, params }]. */
function backs(step, at) {
  const off = { enabled: false, params: step.params }
  if (step.op !== 'isolate') return [off]
  return [{ enabled: true, params: { ...step.params, keep: [...(step.params.keep ?? []), at].slice(-MOST_NAMED) } }, off]
}

/**
 * The findings with their answers: [{ …u, id, lit, do: { keep, take }, tool? }], and their points kept in the job's
 * folder. An answer is { as: 'is' } (it stands as it is), { as: 'step', op, params } (a step added) or { as: 'change',
 * step, enabled, params, was } (one of the list's changed, from was); one not in do is not offered.
 *
 * asks: [{ u (the finding), gone (its points were taken), at (one of its points), pts (its points before the steps,
 * where gone), size (how many of `before` they are), own(after, left) (a mask of its points in the result, where kept),
 * sels (the selections that may take it, the best first), other ({ at, pts }: the piece the part was told from) }].
 * before: the points judged; after: the result's, its first points (result: all); left: its pieces; steps: the list's
 * steps that are on; play(cloud, steps, fn) plays them; keptShare(pts, cloud) the share of points a cloud has.
 */
export function withAnswers(jobDir, asks, { before, result, after, left, partCount, steps, play, keptShare }) {
  const lit = []
  // What each step took of each thing gone, on the points judged.
  const back = asks.filter((a) => a.gone || a.other)
  const now = back.map(() => 1)
  const took = back.map(() => ({ step: null, by: 0 }))
  let standing = before
  if (back.length) {
    standing = play(before, steps, (s, c) => {
      back.forEach((a, j) => {
        const share = keptShare(a.pts, c)
        if (now[j] - share > took[j].by) took[j] = { step: s, by: now[j] - share }
        now[j] = share
      })
    })
  }
  /** The list played with one step as `change` has it. */
  const tried = (step, change) => play(before, steps.map((s) => (s.id === step.id ? { ...s, ...change } : s)))
  const checked = (step, change) => ({ enabled: change.enabled, params: checkStep(step.op, change.params) })

  // Shared by the selections tried on the result: its pieces are told apart once.
  let kept = null
  const takes = (sel, own) => {
    kept ??= new Kept(result)
    const mask = selectionMask(sel, result, kept)
    const n = { own: 0, ownIn: 0, part: 0, elseIn: 0 }
    for (let i = 0; i < after.count; i++) {
      if (own[i]) {
        n.own++
        n.ownIn += mask[i]
      } else {
        if (left.labels[i] === 0) n.part++
        n.elseIn += mask[i]
      }
    }
    return n.ownIn >= TAKES * Math.max(1, n.own) && n.elseIn <= SPARES * n.part
  }

  const answersOf = (a) => {
    if (a.other) {
      // This piece is the part, or the other is: isolation told so, where it is in the list; else a step of its own.
      const is = { keep: { as: 'is' } }
      const step = steps.find((s) => s.op === 'isolate')
      const params = checkStep('isolate', { ...(step?.params ?? {}), keep: [a.other.at], remove: [...(step?.params.remove ?? []), a.at].slice(-MOST_NAMED) })
      const c = step ? tried(step, { enabled: true, params }) : play(before, [...steps, { id: '', op: 'isolate', enabled: true, params }])
      if (keptShare(a.other.pts, c) < BRINGS || keptShare(a.pts, c) >= 1 - BRINGS) return { do: is, tool: { name: 'select', selection: { kind: 'piece', point: a.at } } }
      return { do: { ...is, take: step ? { as: 'change', step: step.id, enabled: true, params, was: wasOf(step) } : { as: 'step', op: 'isolate', params } } }
    }
    if (a.gone) {
      const is = { take: { as: 'is' } }
      const { step } = took[back.indexOf(a)]
      if (!step) return { do: is }
      for (const way of backs(step, a.at)) {
        const change = checked(step, way)
        const c = tried(step, change)
        if (keptShare(a.pts, c) >= BRINGS && c.count - standing.count <= BESIDES * a.size + 0.002 * partCount) return { do: { keep: { as: 'change', step: step.id, ...change, was: wasOf(step) }, ...is } }
      }
      return { do: is, tool: { name: 'step', step: step.id } }
    }
    const is = { keep: { as: 'is' } }
    const own = a.own(after, left)
    a.lit = marked(after, own)
    for (const x of a.sels) if (takes(x.selection, own)) return { do: { ...is, take: { as: 'step', op: 'delete', params: checkStep('delete', x) } } }
    return { do: is, tool: { name: 'select', selection: a.sels[0].selection } }
  }

  const out = asks.map((a) => {
    const said = answersOf(a)
    const pts = thinned(a.lit ?? a.pts)
    if (pts.length) lit.push(pts)
    return { ...a.u, id: idOf(a.u), ...(pts.length ? { lit: lit.length - 1 } : {}), ...said }
  })
  const count = lit.reduce((n, p) => n + p.length / 3, 0)
  const positions = new Float32Array(3 * count)
  const scan = new Uint8Array(count)
  let at = 0
  lit.forEach((p, k) => {
    positions.set(p, 3 * at)
    scan.fill(k, at, at + p.length / 3)
    at += p.length / 3
  })
  writeCloud(foundFile(jobDir), { count, positions, scan })
  return out
}
