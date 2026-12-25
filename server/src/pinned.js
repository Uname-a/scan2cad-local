// SPDX-License-Identifier: AGPL-3.0-only
// The readings pinned in Studio (readings.js, PARITY.md X31) on the finished
// part: read off its own faces and scan as the run ends, for its result and
// its inspection report; and, where nothing but the readings was changed, the
// papers written again without the part being built again.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { toRunMatrix } from './scanframe.js'
import { scannerCheck } from './inspect.js'
import { writeInspection } from './inspection.js'
import { fingerprint, readRecord, recordName, writeRecord } from './record.js'
import { READINGS_FILE, keptIn } from './readings.js'
import { writeReport } from './report.js'
import { readingsApart, stepFacesApart } from './scanwork.js'
import { partFaces } from './stepfaces.js'
import { poseOf } from './studioscan.js'
import { restsFor } from './trust.js'

/** The elements some readings are of, by id. */
export const elementsIn = (list) => list.flatMap((r) => [r.a, r.b]).filter((x) => x?.what === 'element').map((x) => x.id)
/** The scanner's last check over a scan of these bounds, as every ± of Studio's has it. */
export const checkOver = (calibration, box) => scannerCheck(calibration, box ? Math.max(...box.max.map((v, i) => v - box.min[i])) : null)

/** What each thing of a reading is called: a face by the feature that made it, an element by its own name. */
export function named(reading, { features = [], elements = [] }) {
  const name = (x) => x && { ...x, ...(x.by ? { name: features.find((f) => f.id === x.by)?.name } : {}), ...(x.what === 'element' ? { name: elements.find((e) => e.id === x.id)?.name } : {}) }
  return { ...reading, a: name(reading.a), b: name(reading.b) }
}

/**
 * The pinned readings of a finished part, read again on it: [{ id, name, a, b, anchor, values, gone, … }] for its result, or
 * null with none pinned. The engine holds the part; those kept are told again as the part has their things now.
 */
export async function readPinned({ dir, result, tryCall, take = readingsApart, readFaces = stepFacesApart }) {
  const doc = keptIn(dir)
  if (!doc.list.length) return null
  const session = (await tryCall('session_state', {}, { quiet: true }))?.json ?? {}
  const features = (await tryCall('reverse_feature_list', { detail: 'brief' }, { quiet: true }))?.json?.features ?? []
  const elements = session.elements ?? []
  await partFaces(dir, result, { read: readFaces, matrix: result.exportFrame === 'scan' && result.frame ? toRunMatrix(result.frame) : null })
  const rests = await restsFor(elementsIn(doc.list), { state: { elements }, tryCall, kept: new Map() })
  const took = await take({ kept: doc.list, fresh: true, dir, jobDir: dir, pose: poseOf(session.scan), elements, rests, check: checkOver(result.calibration, session.scan?.bounds) })
  writeFileAtomic(path.join(dir, READINGS_FILE), JSON.stringify({ ...doc, list: took.map((x) => x.kept) }))
  return took.map(({ kept, reading }) => ({ id: kept.id, name: kept.name, ...named(reading, { features, elements }) }))
}

/**
 * The papers written again with the readings as pinned now, the part as it is: its result, the inspection report and the
 * Markdown one. Returns the files in out/. printPdf: the page host's; papers: { lang, sizes }.
 */
export async function rewriteReadings({ dir, tryCall, printPdf, papers = {}, log = () => {}, ...steps }) {
  const file = path.join(dir, 'result.json')
  const result = JSON.parse(fs.readFileSync(file, 'utf8'))
  const outDir = path.join(dir, 'out')
  const report = fs.readdirSync(outDir).find((f) => f.endsWith('_REPORT.md'))
  const base = report ? report.slice(0, -'_REPORT.md'.length) : 'part'
  result.readings = await readPinned({ dir, result, tryCall, ...steps })
  let sections = []
  try {
    sections = JSON.parse(fs.readFileSync(path.join(dir, 'sections.json'), 'utf8'))
  } catch {
    /* none were cut */
  }
  // The one there is of what was pinned before.
  for (const kind of ['pdf', 'html']) fs.rmSync(path.join(outDir, `${base}_inspection.${kind}`), { force: true })
  result.inspection = await writeInspection({ ...papers, result, outDir, base, printPdf, log, sections })
  writeFileAtomic(file, JSON.stringify(result, null, 2))
  writeReport(path.join(outDir, `${base}_REPORT.md`), result, papers)
  const record = readRecord(path.join(outDir, recordName(base)))
  if (record?.report) writeRecord(path.join(outDir, recordName(base)), { ...record, report: { ...record.report, sha256: await fingerprint(path.join(outDir, `${base}_REPORT.md`)) } })
  return fs.readdirSync(outDir)
}
