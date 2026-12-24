// SPDX-License-Identifier: AGPL-3.0-only
// What the one click was unsure of, as questions with answers (CLEANUP.md K81):
// which findings of its check of itself (selfcheck.js, K75) are still open, and
// an answer to one, 'keep' or 'take' (findanswers.js says what each means).
//
// An answer is an ordinary change of the cleanup's list: a step added, or the
// step it doubts taken back, one undo, played as any other. It is kept with the
// list (state.answers), so undo and redo take it along, and a run again of the
// same scans finds it. It stands only while the list still has what it did: the
// step it added deleted by hand, the finding is open again; the step in doubt
// switched off by hand, it is answered. So is one that no answer settles
// (its tool: select it, see the step), once the points it is about are nearly
// all gone from the cleaned scan, or back in it, by whatever step (standing).
//
// Nothing here needs the page or a job of the queue's: openFindings reads a
// state (clean.js readState), answerIn changes the cleanup in any folder laid
// out as a cleanup job's.

import fs from 'node:fs'
import { MAX_UNDO, addStep, changeStep, readState, removeStep, resultFile, resultIsFor, snapshot, viewOf as listView, writeState } from './clean.js'
import { foundFile, idOf } from './findanswers.js'
import { keptOf, unsureWords } from './selfcheck.js'
import { readCloud } from './store.js'
import { apart } from './work.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const refused = (status, message) => Object.assign(new Error(message), { status })

/** What stands without a step, of each kind of finding: the answer that leaves the list as it is. */
const AS_IT_IS = { against: 'keep', apart: 'keep', which: 'keep', taken: 'take', clamp: 'take', lost: 'take', unplaced: 'take' }

/** A finding's answers; of a cleanup made before they were worked out (K75), the one that changes nothing. */
const doOf = (u) => u.do ?? { [AS_IT_IS[u.why] ?? 'keep']: { as: 'is' } }

/** The step that left a scan out (cleanjobs.js alignUnattended), of the finding that says so. */
const leftOutBy = (state, u) => state.steps.find((s) => s.op === 'delete' && s.params?.selection?.kind === 'scan' && s.params.selection.scan === u.scan && !s.params.selection.invert)

/** Whether the list has what an answer did, or as good as did: step (the one it added). */
function stands(state, act, step) {
  if (!act) return false
  if (act.as === 'is') return true
  if (act.as === 'step') return state.steps.some((s) => s.id === step && s.enabled)
  const s = state.steps.find((x) => x.id === act.step)
  if (!act.enabled) return !s?.enabled
  // Isolation told to keep a piece: it keeps it while its numbers name it.
  return Boolean(s?.enabled) && ['keep', 'remove'].every((k) => (act.params[k] ?? []).every((p) => (s.params[k] ?? []).some((q) => same(p, q))))
}

/** Of the points a finding is about, the share gone from the cleaned scan, or back in it, that settles it whatever step did it. */
const NEARLY_ALL = 0.9
/** What the cleaned scan is made of, for what was read off it to be known to be of it. */
const madeOf = (state) => JSON.stringify([state.steps.filter((s) => s.enabled).map((s) => [s.id, s.params]), state.scans.map((s) => [s.k, s.pose])])

/**
 * What the cleaned scan itself says of the findings whose points were kept: { of (the list it was read at), is: { id:
 * 'keep' or 'take' } }, those only that stand otherwise than the one click left them. Read after a change is played
 * (cleanjobs.js change, answerIn), kept with the state (state.standing), and worth nothing once the list is another.
 */
export function standing(dir, state) {
  const is = {}
  const asked = movedSince(state) ? [] : askedOf(state).filter((u) => Number.isInteger(u.lit))
  const found = asked.length ? foundPoints(dir) : null
  if (found?.count) {
    const cloud = readCloud(resultFile(dir))
    const reach = Math.max(0.1, 2 * Math.max(...state.scans.map((s) => Number(s.spacing) || 0)))
    for (const u of asked) {
      const own = []
      for (let i = 0; i < found.count; i++) if (found.scan[i] === u.lit) own.push(found.positions[3 * i], found.positions[3 * i + 1], found.positions[3 * i + 2])
      if (!own.length) continue
      const there = keptOf(Float32Array.from(own), cloud, reach).reduce((n, k) => n + k, 0) / (own.length / 3)
      const now = there >= NEARLY_ALL ? 'keep' : there <= 1 - NEARLY_ALL ? 'take' : null
      if (now && now !== (AS_IT_IS[u.why] ?? 'keep')) is[u.id] = now
    }
  }
  return { of: madeOf(state), is }
}

/** What was answered to a finding, as the list stands: 'keep', 'take', or null while it is open. */
function answeredTo(state, u) {
  const act = doOf(u)
  const a = state.answers?.[u.id]
  if (u.why === 'unplaced') {
    // A scan brought back is answered once it is placed.
    if (leftOutBy(state, u)?.enabled) return a?.is ?? null
    return u.pose && !same(u.pose, state.scans.find((s) => s.k === u.scan)?.pose) ? 'keep' : null
  }
  // The step in doubt taken back, by an answer or by hand.
  const back = ['keep', 'take'].find((is) => act[is]?.as === 'change' && stands(state, act[is]))
  if (back) return back
  if (a && stands(state, act[a.is], a.step)) return a.is
  return state.standing?.of === madeOf(state) ? (state.standing.is[u.id] ?? null) : null
}

/** Whether the list's points were moved since the findings were made: their places are elsewhere then. */
const movedSince = (state) => state.steps.some((s) => s.enabled && (s.op === 'place' || s.op === 'scale'))

/** Every finding of the one click, and of scans added since (placescans.js placeAdded), each with its id; none of a scan no longer there. */
const askedOf = (state) => [...(state.preset?.played ? (state.preset.unsure ?? []) : []), ...(state.asked ?? [])].filter((u) => u.scan === undefined || state.scans.some((s) => s.k === u.scan)).map((u) => (u.id ? u : { ...u, id: idOf(u) }))

/**
 * What the one click was unsure of, in its order: [{ id, why, share?, sure?, name?, scan?, at (a place on it, or null),
 * lit (its number among the points of foundPoints, or null), words (English), answers (of 'keep' and 'take', those
 * there are), answered ('keep', 'take', or null: open), tool ({ name: 'align' | 'select' | 'step', … }: what the page
 * has for it where an answer is missing, or null) }].
 */
export function findingsOf(state) {
  const moved = movedSince(state)
  return askedOf(state).map((u) => {
    const { do: _acts, lit, tool, pose: _pose, at, ...rest } = u
    return {
      ...rest,
      at: moved ? null : (at ?? null),
      lit: moved ? null : (lit ?? null),
      words: unsureWords(u),
      answers: ['keep', 'take'].filter((is) => doOf(u)[is]),
      answered: answeredTo(state, u),
      tool: u.why === 'unplaced' ? { name: 'align', scan: u.scan, step: leftOutBy(state, u)?.id ?? null } : (tool ?? null),
    }
  })
}

/** Whether the one click was unsure of anything. */
export const asksOf = (state) => askedOf(state).length > 0

/** Those still to be answered. */
export const openFindings = (state) => findingsOf(state).filter((f) => !f.answered)

/** The cleanup as the page sees it (clean.js viewOf), with what it is unsure of. */
export const viewOf = (state) => ({ ...listView(state), findings: findingsOf(state) })

/** The list as it was before a finding was answered, by an answer or by hand. */
function takenBack(state, u) {
  const a = state.answers?.[u.id]
  let next = state
  for (const [is, act] of Object.entries(doOf(u))) {
    const step = act.as === 'step' ? a?.is === is && a.step : act.step
    if (!step || !next.steps.some((s) => s.id === step)) continue
    if (act.as === 'step') next = removeStep(next, step)
    else if (stands(next, act)) next = changeStep(next, step, (a?.is === is && a.was) || act.was)
  }
  return next
}

/**
 * The state with a finding answered: is 'keep' or 'take', or null to open it again. An answer before it is taken back
 * first; the whole one undo. Throws { status } for a finding or an answer there is not.
 */
export function answer(state, id, is) {
  const u = askedOf(state).find((x) => x.id === id)
  if (!u) throw refused(404, 'No such place among those the cleanup was unsure of.')
  if (is !== null && is !== 'keep' && is !== 'take') throw refused(400, 'An answer: keep, take, or null to ask again.')
  const act = is && doOf(u)[is]
  if (is && !act) throw refused(409, 'That answer cannot be given to this one: change the steps by hand.')
  let next = takenBack(state, u)
  const { [id]: _before, ...answers } = state.answers ?? {}
  if (act?.as === 'step') {
    // Its places are the scan's as it was read: before any step that moved the points since.
    const before = next.steps.find((s) => s.enabled && (s.op === 'place' || s.op === 'scale'))?.id ?? null
    const r = addStep(next, { op: act.op, params: act.params, by: 'person', before })
    next = r.state
    answers[id] = { is, step: r.step.id }
  } else if (act?.as === 'change') {
    const s = next.steps.find((x) => x.id === act.step)
    if (s) next = changeStep(next, act.step, { enabled: act.enabled, params: act.params })
    answers[id] = { is, step: act.step, ...(s ? { was: { enabled: s.enabled, params: s.params } } : {}) }
  } else if (act) answers[id] = { is }
  return { ...next, answers, undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] }
}

/** An answer in words, English, for the log. */
export const answerWords = (f, is) => (is ? `Answered: ${f.words}: ${is === 'keep' ? 'kept' : 'taken away'}` : `Asked again: ${f.words}`)

/**
 * A finding answered in a folder laid out as a cleanup job's (its clean and out), with nothing else at work on it: the
 * list changed, played, kept, its mesh said out of date where the points changed. ply: the cleaned scan's file, written
 * again. Returns the findings as they stand then.
 */
export async function answerIn(dir, id, is, { ply = null, log = () => {}, signal } = {}) {
  const state = readState(dir)
  const next = answer(state, id, is)
  if (!same(next.steps, state.steps) || !resultIsFor(dir, next)) {
    next.current = await apart('replay', { jobDir: dir, state: next, ply }, { log, signal })
    if (asksOf(next)) next.standing = await apart('standing', { jobDir: dir, state: next }, { log, signal })
    if (next.mesh.current) next.mesh = { ...next.mesh, stale: true }
  }
  writeState(dir, next)
  log(answerWords(findingsOf(next).find((f) => f.id === id), is))
  return findingsOf(next)
}

/** The points the findings are about, for the view: a cloud whose `scan` is each point's finding (its lit); empty where none were kept. */
export function foundPoints(dir) {
  if (!fs.existsSync(foundFile(dir))) return { count: 0, total: 0, positions: new Float32Array(0), scan: new Uint8Array(0) }
  const c = readCloud(foundFile(dir))
  return { count: c.count, total: c.count, positions: c.positions, scan: c.scan }
}
