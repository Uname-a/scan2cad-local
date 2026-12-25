// SPDX-License-Identifier: AGPL-3.0-only
// The record behind a report (CAPTURE.md Y107): an inspection report has to
// be something that can be made again. Beside each run's reports, a plain
// JSON file, <part>_record.json, keeps what the report stands on: the job's
// files (the scan, a CAD part) and a fingerprint of each; the scanner and the route the scan came
// by, with its program's version; the calibration in force and its date; the
// scanner's last check and its error (Y89), and any trim (Y87, not built:
// null); the cleanup before modelling as it ran; the preparation; how the
// scan was fitted onto the CAD part; the tolerance; the measuring plan (Y49)
// at its rev, or null; "trial" where the scan's route is one (REQ-42); the
// scanner's temperature where it was read (Y88); the figures the report prints; the app's and the
// engine's versions; who and when; and a fingerprint of the report itself.
//
// Opened later, the record says what has changed behind the report
// (changedSince): a file of the job, a newer calibration of the same scanner or
// the one used gone, another version of the app. Nothing is sent anywhere.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { trialOf } from './capture/capture.js'

/** The record's own layout; a reader refuses a newer one rather than guess. */
export const RECORD_LAYOUT = 1
/** The file beside the reports. */
export const recordName = (base) => `${base}_record.json`

/** A file's fingerprint: the SHA-256 of its bytes, hex; null where it cannot be read. */
export async function fingerprint(file) {
  try {
    const h = crypto.createHash('sha256')
    for await (const chunk of fs.createReadStream(file)) h.update(chunk)
    return h.digest('hex')
  } catch {
    return null
  }
}

/** The job's own files a record names (the scan, a CAD part, a marker list): each with its size and fingerprint. */
export async function filesOf(files) {
  const out = []
  for (const f of files) {
    let bytes = null
    try {
      bytes = fs.statSync(f).size
    } catch {
      /* gone: said as such */
    }
    out.push({ name: path.basename(f), bytes, sha256: bytes === null ? null : await fingerprint(f) })
  }
  return out
}

/** Where the scan came from, in a word: a scanner's program through its add-on, the drop, the inbox, the command line. */
const ROUTES = { scanner: 'scanner add-on', upload: 'dropped', inbox: 'inbox', cli: 'command line', agent: 'AI agent' }

const pick = (o, keys) => (o ? Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) : null)

/**
 * The record of a finished run: job (the job as kept: source, capture, purpose, cleanPreset), result (the run's),
 * files (filesOf the job's own files: the scan, a CAD part), report ({ file, sha256 } of the report written), versions ({ app, engine:
 * { pin, build } }), who (the company the reports carry, or null). Every field from those alone, so the same run gives
 * the same record.
 */
export function recordOf({ job = {}, result = {}, files = [], report = null, versions = {}, who = null }) {
  const iv = result.inspect?.verdict ?? null
  const capture = job.capture ?? null
  return {
    record: RECORD_LAYOUT,
    kind: result.inspect ? 'inspection' : 'part',
    name: result.name ?? job.name ?? null,
    made: result.finished ?? null,
    who: who || null,
    // The scan's own route, where its accuracy is not yet shown (REQ-42); null where it is, or is another program's.
    trial: trialOf(capture),
    files,
    route: ROUTES[job.source] ?? job.source ?? null,
    scanner: capture ? { ...pick(capture, ['from', 'software', 'version', 'kind', 'mode', 'modeCode', 'spacing', 'edge', 'markerMm', 'calibration', 'fused', 'mended']), firmware: null } : null,
    // The scanner's at the scan and at its calibration, °C (Y88), where it was read.
    temperature: capture?.temperature ?? null,
    // The part's own as it was measured, and what brought it back to 20 °C (parttemp.js).
    part: result.twenty ?? null,
    calibration: result.calibration ? pick(result.calibration, ['id', 'name', 'date', 'apply', 'factors', 'uPct', 'rmsMm', 'calipers']) : null,
    check: result.inspect?.check ?? null,
    trim: null,
    cleanup: { before: result.cleaned ?? null, preset: job.cleanPreset?.name ?? null },
    preparation: (result.prep ?? []).map((p) => (typeof p === 'string' ? p : p?.step ?? null)).filter(Boolean),
    alignment: result.inspect ? { reference: result.inspect.reference ?? null, fit: result.inspect.fit ?? null, ...(result.inspect.datums ? { datums: pick(result.inspect.datums, ['set', 'list', 'movedMm', 'turnedDeg', 'u', 'gone', 'missing']) } : {}) } : result.orientation ? { orientation: result.orientation } : null,
    tolerance: result.tolerance ?? null,
    // own: what is measured was changed by hand since, on this part alone.
    plan: job.plan ? pick(job.plan, ['id', 'name', 'rev', 'sha256', 'own']) : null,
    figures: {
      status: result.status ?? null,
      withinT: result.review?.withinT ?? null,
      verdict: iv ? pick(iv, ['pass', 'untold', 'withinT', 'T', 'passPct', 'errorMm', 'tempMm', 'lowPct', 'highPct']) : null,
      bands: result.bands ? { ideal: result.bands.ideal?.pct ?? null, tolerable: result.bands.tolerable?.pct ?? null, T: result.bands.T?.pct ?? null } : null,
      angles: result.angles ? { off: result.angles.off ?? 0, limitDeg: result.angles.limitDeg ?? null } : null,
      // How sure the scan itself was (CAPTURE.md Y20), where it was fused from a scanner's frames.
      points: result.inspect?.points ? { file: result.inspect.points.file, count: result.inspect.points.points.length, in: result.inspect.points.in, out: result.inspect.points.out, untold: result.inspect.points.untold, none: result.inspect.points.none } : null,
      sureness: result.sureness ? { medianMm: result.sureness.medianMm, p95Mm: result.sureness.p95Mm, onePct: result.sureness.onePct, unsureMm: result.sureness.unsure?.limitMm ?? null, unsurePct: result.sureness.unsure?.pct ?? null } : null,
    },
    versions: { app: versions.app ?? null, engine: versions.engine ?? null },
    report,
  }
}

/** The record as written: pretty, so it reads as a plain file. */
export function writeRecord(file, record) {
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
}

/** A record read back, or null where there is none, it is not one, or its layout is newer than this app reads. */
export function readRecord(file) {
  try {
    const r = JSON.parse(fs.readFileSync(file, 'utf8'))
    return r && typeof r === 'object' && Number(r.record) >= 1 && Number(r.record) <= RECORD_LAYOUT ? r : null
  } catch {
    return null
  }
}

/**
 * What has changed behind a report since its record was made: [{ kind, words }]. now: { calibrations (Settings'
 * list), files: Map name → sha256 now (null: gone), app (this app's version), plans: id → the measuring plan now, or
 * null }. Empty when nothing has.
 */
export function changedSince(record, { calibrations = [], files = new Map(), app = null, plans = null } = {}) {
  const out = []
  for (const f of record?.files ?? []) {
    if (!files.has(f.name)) continue
    const now = files.get(f.name)
    if (now === null) out.push({ kind: 'file', words: `${f.name} is no longer in the job.` })
    else if (f.sha256 && now !== f.sha256) out.push({ kind: 'file', words: `${f.name} has changed since the report was made.` })
  }
  const used = record?.calibration
  if (used?.id) {
    const kept = calibrations.find((c) => c.id === used.id)
    if (!kept) out.push({ kind: 'calibration', words: `The calibration "${used.name}" the scan was corrected by is no longer in Settings.` })
    const date = (c) => String(c.created ?? '').slice(0, 10)
    // A newer one for the same scanner: by its scanner where both name one, else by its name.
    const same = (c) => c.id !== used.id && (kept?.scanner ? c.scanner === kept.scanner : c.name.toLowerCase() === used.name.toLowerCase())
    const newer = calibrations.filter((c) => same(c) && date(c) > String(used.date ?? '')).sort((a, b) => date(b).localeCompare(date(a)))[0]
    if (newer) out.push({ kind: 'calibration', words: `A newer calibration of the scanner, "${newer.name}" of ${date(newer)}, has been made since (this report used "${used.name}" of ${used.date}).` })
  }
  if (record?.plan?.id && plans) {
    const now = plans(record.plan.id)
    if (!now) out.push({ kind: 'plan', words: `The measuring plan “${record.plan.name}” is no longer there.` })
    else if (now.rev !== record.plan.rev) out.push({ kind: 'plan', words: `The measuring plan “${now.name}” has been changed since (this report used its version ${record.plan.rev}; it is now ${now.rev}).` })
  }
  if (app && record?.versions?.app && app !== record.versions.app) out.push({ kind: 'app', words: `Made with Scan2CAD Local ${record.versions.app}; this is ${app}.` })
  return out
}
