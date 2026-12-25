// SPDX-License-Identifier: AGPL-3.0-only
// How a part's state is said: its status, stage, grade and badge, a failure in
// plain words, sizes and times.

import { FINISHED, level, state } from './core.js'
import { num } from '../format.js'
import { mark, t } from '../i18n.js'
import { uploads } from './upload.js'

const STATUS = { draft: mark('draft'), queued: mark('queued'), running: mark('running'), waiting: mark('check the axes'), byhand: mark('model it in Studio'), interrupted: mark('cut short'), paused: mark('paused'), done: mark('met'), target_reached: mark('target reached'), changed: mark('changed'), not_done: mark('not done'), failed: mark('failed'), cancelled: mark('cancelled') }
export const statusWord = (s) => (STATUS[s] ? t(STATUS[s]) : s)
// Under a part's verdict, where there is room: a target reached is said with what it leaves open, as the report says
// it, so that it does not read against "Not met yet" on the line above.
const STATUS_LONG = { target_reached: mark('target reached, verdict open') }
export const statusLine = (s) => (STATUS_LONG[s] ? t(STATUS_LONG[s]) : statusWord(s))
// The steps of a run (pipeline.js stage()), as the job's line says them.
const STAGES = { engine: mark('starting the engine'), ingest: mark('reading the files'), cleanfirst: mark('cleaning the scan'), merge: mark('merging the scans'), open: mark('opening the scan'), wrap: mark('closing the point cloud'), inspect: mark('checking the scan'), repair: mark('repairing the scan'), align: mark('aligning'), model: mark('modelling'), review: mark('second opinion'), export: mark('exporting'), verify: mark('measuring against the scan'), report: mark('writing the report'), edit: mark('making the change'), try: mark('trying the change'), revert: mark('going back'), add: mark('adding the scan'), place: mark('placing it on the first scan'), instruction: mark('making the change'), clean: mark('starting'), scans: mark('reading the scans'), steps: mark('playing the steps'), mesh: mark('making the mesh'), mend: mark('mending the mesh'), meshread: mark('reading the mesh') }
export const stageWord = (s) => (STAGES[s] ? t(STAGES[s]) : (s ?? ''))
// The way a part was made (pipeline.js result.route), in the page's language rather than its code (AUDIT-2026-11-30 U13).
const ROUTES = { agent: mark('AI model'), profile: mark('built-in route'), 'agent+profile': mark('AI model, then the built-in route'), inspect: mark('checked against a CAD part'), hand: mark('by hand, in Studio') }
export const routeWord = (r) => (ROUTES[r] ? t(ROUTES[r]) : (r ?? ''))

/**
 * How well a finished part matches its scan, in one of three plain grades: the plan's own verdict first, else its
 * share within tolerance. open: something keeps the verdict open whatever the share (angles off, walls too thin to be any, hollows sealed in,
 * an open STL): then never a good match, nor is a part whose target was reached with its verdict still open
 * (AUDIT-2026-11-30 V2, R1).
 */
export function grade(status, withinT, open = false) {
  if (status === 'done') return 'good'
  const w = withinT === null || withinT === undefined ? NaN : Number(withinT)
  // As good as the scan can show, where nothing else is open (its exact status is the engineer's).
  if (!open && status !== 'target_reached' && (w >= 99 || (status === 'changed' && w >= 95))) return 'good'
  return Number.isFinite(w) && w >= 85 ? 'close' : 'look'
}
/** Whether a job's summary (jobs.js) holds something that keeps its verdict open. */
export const openIn = (r) => Boolean(r && (r.manifold === false || r.anglesOff > 0 || r.skins > 0 || r.hollows > 0))
/** Whether what is open counts against a part of this status: not once the person changed it, whose changes outrank the scan. The list's badge and the part's own sentence both ask here. */
export const opensCount = (status) => status !== 'changed' && status !== 'done'
/** A cleanup nothing was done in yet: its scans read, no step made. clean: the job's result.clean. */
export const notCleaned = (c) => c.steps === 0 && c.kept === c.points && !c.mesh
const PLAIN = { good: mark('Good match'), close: mark('Close match'), look: mark('Needs a look'), busy: mark('Building'), queued: mark('In line'), turn: mark('Your turn'), failed: mark('Failed'), cancelled: mark('Cancelled'), stopped: mark('Stopped'), paused: mark('Paused'), draft: mark('Not started'), apart: mark('In parts') }
/** A waiting part's place among those that will be built by themselves, 0 for the next: past the ones that wait for an OK (askpaid.js); -1 for none. */
export const placeOf = (id) => (state?.queue?.order ?? []).filter((x) => !state.queue.asks?.includes(x)).indexOf(id)
/** A job's badge: the plain grade or state (its colour in both levels), the exact status word in Engineer. */
export function badgeOf(j) {
  const s = j.status
  const cls = j.asks ? 'turn' : FINISHED.includes(s) ? grade(s, j.result?.withinT, opensCount(s) && openIn(j.result)) : s === 'running' ? 'busy' : s === 'queued' ? 'queued' : s === 'waiting' || s === 'byhand' ? 'turn' : s === 'failed' ? 'failed' : s === 'cancelled' ? 'cancelled' : s === 'interrupted' ? 'stopped' : s === 'paused' ? 'paused' : s === 'draft' && j.look && !uploads.has(j.id) ? 'turn' : 'draft'
  const css = { queued: 'busy', stopped: 'turn', paused: 'turn', cancelled: '', draft: '' }[cls] ?? cls
  // A scan whose parts are modelled each by itself (severalparts.js): nothing waits for the person here.
  if (s === 'draft' && j.splitInto) return { cls: '', text: t(PLAIN.apart) }
  // A part waiting: its place in line, "Next" for the first.
  if (cls === 'queued') {
    const at = placeOf(j.id)
    if (at === 0) return { cls: css, text: t('Next') }
    if (at > 0) return { cls: css, text: t('#{n} in line', { n: at + 1 }) }
  }
  // A cleanup (CLEANUP.md K1): cleaned, no fit to judge.
  if (FINISHED.includes(s) && j.result?.clean) return notCleaned(j.result.clean) ? { cls: '', text: t('Not cleaned yet') } : { cls: 'good', text: t('Cleaned') }
  // Checked against a CAD part (server inspect.js): pass or fail, in both levels.
  if (FINISHED.includes(s) && typeof j.result?.inspect?.pass === 'boolean') return j.result.inspect.pass ? { cls: 'good', text: t('Pass') } : { cls: 'look', text: t('Fail') }
  if (FINISHED.includes(s) && j.result?.inspect && j.result.withinT != null) return { cls: 'close', text: t('Cannot be told') }
  return { cls: css, text: level() === 'engineer' ? (j.asks ? t('needs your OK') : j.waitFor === 'cleaned' ? t('check the cleanup') : statusWord(s)) : t(PLAIN[cls]) }
}

// Failures in plain words: what happened and what to try, the raw message kept under Details.
const FAILURES = [
  // First: its words hold a point's number, which may read as another failure's code.
  { test: /\bLAZ (?:file|point format)\b/, title: mark('This LAZ file could not be read.'), next: mark('The details below say why. Copy it again from where it came, or save it as LAS, PLY or E57 in another point-cloud program, and drop that.'), file: true },
  { test: /did not answer within|\btimed? ?out\b/i, title: mark('The scan engine stopped answering.'), next: mark('Large scans can keep it busy for a long time. Try again; if it happens twice, restart the engine first.'), engine: true },
  { test: /point cloud \(no triangles\)/i, title: mark('This file is a point cloud, not a mesh.'), next: mark('Export a mesh from Revo Scan (Mesh → Export as STL, PLY or OBJ) and drop that.'), file: true },
  { test: /^no key is set for|key store could not open it/i, title: mark('No key is set for the AI model.'), next: mark('Set one in Settings → AI model, or switch the AI model off to build with the built-in route.'), settings: true, agent: true },
  { test: /\b40[13]\b|api key|unauthori[sz]ed|invalid.{0,20}key|no key/i, title: mark('The AI provider refused the key.'), next: mark('Check the key in Settings → AI model, then try again.'), settings: true, agent: true },
  { test: /ENOSPC|no space left/i, title: mark('The disk is full.'), next: mark('Make room on the disk the jobs are kept on, then try again.') },
  // The network's own failures, not any "network" in the words: the engine's freeform tools are reverse_network_*, and
  // their errors read as "The AI provider could not be reached" (AUDIT-2026-11-30 U12).
  { test: /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|getaddrinfo|socket hang up|\bnetwork (?:error|request failed|is unreachable)\b/i, title: mark('The AI provider could not be reached.'), next: mark('Check the internet connection, then try again.') },
  { test: /engine|banana scan|browser|chrome|edge|page/i, title: mark('The scan engine could not do this step.'), next: mark('Restart the engine, then try again.'), engine: true },
  { test: /not a scan|could not read|unsupported|parse|no scan/i, title: mark('The file could not be read as a scan.'), next: mark('Export it again from Revo Scan as STL, PLY, OBJ or 3MF and drop that.'), file: true },
]
export function failureOf(job) {
  const f = FAILURES.find((x) => x.test.test(job.error ?? ''))
  // agent: a model that cannot be called, which the person's own AI app can stand in for (ROADMAP D10).
  // file: the file itself is the trouble, so trying again is not the first thing to do.
  if (f) return { title: t(f.title), next: t(f.next), engine: f.engine, settings: f.settings, file: f.file, agent: f.agent }
  return { title: t('Something went wrong while {stage}.', { stage: stageWord(job.stage) || t('building') }), next: t('Try again. If it happens again, the details below say what went wrong.') }
}

export function fmtSize(n) {
  return n > 1e6 ? `${num(n / 1e6, 1)} MB` : `${num(Math.max(1, Math.round(n / 1e3)))} kB`
}
export const fmtDur = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? t('{s} s', { s }) : t('{m} min {s} s', { m: Math.floor(s / 60), s: s % 60 })
}
