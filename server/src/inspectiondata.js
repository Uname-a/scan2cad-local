// SPDX-License-Identifier: AGPL-3.0-only
// The inspection report as data (CAPTURE.md Y52): beside the PDF,
// <part>_inspection.json for a program and <part>_inspection.csv for a
// spreadsheet, with the project, the part and the inspector at the head of
// both. The same figures as the paper's, unrounded to its page: the verdict
// and its shares, how the scan was set, every characteristic with its own ±,
// the places over tolerance. In English and in millimetres and degrees
// whatever the paper is in, so that one reads as the next does.

import fs from 'node:fs'
import path from 'node:path'
import { placesOf } from '../public/places.js'
import { writeFileAtomic } from './atomic.js'
import { trialOf } from './capture/capture.js'
import { cutName } from './cuts.js'
import { csvOf } from './csv.js'
import { characteristicsOf } from './measureset.js'

/** The layout of the JSON: a reader refuses a newer one. */
export const DATA_LAYOUT = 1
const WORD = { in: 'pass', out: 'fail', untold: 'cannot be told', none: 'not measured' }
const some = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''))

/** The verdict in a word: of the check against a CAD part, else of the part built. */
export const verdictWord = (r) => {
  const iv = r.inspect?.verdict
  return iv ? (iv.pass === true ? 'pass' : iv.pass === false ? 'fail' : 'cannot be told') : (r.status ?? null)
}

/** A run's result (result.json) as the report's data. company: the client's, as the paper's head has it; app: its version. */
export function inspectionData(r, { company = null, app = null } = {}) {
  const f = r.fields ?? {}
  const i = r.inspect ?? null
  const iv = i?.verdict ?? null
  const d = i?.datums ?? null
  return {
    format: 'scan2cad-inspection',
    layout: DATA_LAYOUT,
    project: f.project ?? null,
    part: some({ name: r.name ?? null, number: f.partNumber, revision: f.revision, serial: f.serial, customer: f.customer, material: f.material, process: f.process, description: f.description, note: f.note, cad: i?.reference }),
    inspector: f.inspector ?? null,
    company: company || null,
    made: r.finished ?? null,
    app,
    units: { length: 'mm', angle: 'deg' },
    scan: some({ file: r.scanFile, triangles: r.scan?.triangles, sizeMm: r.scan?.size }),
    calibration: r.calibration ? some({ name: r.calibration.name, date: r.calibration.date, uPct: r.calibration.uPct }) : null,
    scannerCheck: i?.check ?? null,
    // The part's temperature as it was measured, and the scale that brought it back to 20 °C (parttemp.js).
    temperature: r.twenty ? some({ partC: r.twenty.c, broughtTo20: !r.twenty.unknown, ppm: r.twenty.ppm, factor: r.twenty.factor, plusMinusMm: r.twenty.uMm }) : null,
    // The scan's route, where its accuracy is not shown yet: the verdict and every size are a trial (REQ-42).
    trial: trialOf(r.capture),
    verdict: some({ result: verdictWord(r), withinPct: iv?.withinT ?? r.review?.withinT, toleranceMm: iv?.T ?? r.tolerance?.T, passPct: iv?.passPct, lowPct: iv?.lowPct, highPct: iv?.highPct, words: iv?.words }),
    // The colour map's, which stays by best fit where the verdict goes by datums.
    bestFit: some({ rmsMm: r.review?.rms, p95Mm: r.review?.p95 }),
    setBy: d ? { how: 'datums', set: d.set, ...some({ movedMm: d.movedMm, turnedDeg: d.turnedDeg, plusMinusMm: d.u }), datums: d.list.map((x) => some({ letter: x.letter, kind: x.kind, side: x.side, at: x.at ?? x.face, points: x.n, seenPct: x.seenPct })) } : i ? { how: 'best fit', ...some({ rmsMm: i.fit?.rms, points: i.fit?.matched }) } : null,
    characteristics: characteristicsOf(i ?? {}).map(({ verdict, unit, cut, tolMm, u, off, ...x }) => ({ ...x, unit: { '°': 'deg', '%': 'percent' }[unit] ?? unit, toleranceMm: tolMm, plusMinus: u, offNominal: off, cut: cut ? { ...cut, name: cutName(cut) } : null, result: WORD[verdict] })),
    places: placesOf(r.review ?? {}).map((p) => some({ no: p.n, kind: p.kind, deepestMm: p.mm, volumeMm3: p.mm3, areaMm2: p.area, at: p.at, region: p.region })),
  }
}

/** The data as a CSV: the head, a line a field; then the characteristics, a line each; then the places over tolerance. */
export function inspectionCsv(d) {
  const { part: p, verdict: v } = d
  const head = [['project', d.project], ['part', p.name], ['part_number', p.number], ['revision', p.revision], ['serial', p.serial], ['inspector', d.inspector], ['customer', p.customer], ['company', d.company], ['material', p.material], ['process', p.process], ['cad_part', p.cad], ['scan', d.scan.file], ['made', d.made], ['units', 'mm, deg'], ['trial', d.trial], ['result', v.result], ['within_pct', v.withinPct], ['tolerance_mm', v.toleranceMm], ['pass_mark_pct', v.passPct], ['set_by', d.setBy?.how], ['scanner_check', d.scannerCheck?.date], ['part_temperature_c', d.temperature?.partC], ['brought_to_20c', d.temperature ? (d.temperature.broughtTo20 ? 'yes' : 'no') : null]]
  // The three asked for are always there, empty or not; the others where they are known.
  const rows = head.filter(([k, x]) => ['project', 'part', 'inspector'].includes(k) || (x !== null && x !== undefined)).map(([k, x]) => [k, x ?? ''])
  if (d.characteristics.length) {
    rows.push([], ['no', 'characteristic', 'what', 'unit', 'nominal', 'lower', 'upper', 'tolerance_mm', 'measured', 'plus_minus', 'off_nominal', 'seen_pct', 'result', 'cut'])
    for (const c of d.characteristics) rows.push([c.no, c.name, c.what, c.unit, c.nominal, c.lower, c.upper, c.toleranceMm, c.value, c.plusMinus, c.offNominal, c.seenPct, c.result, c.cut?.name ?? ''])
  }
  if (d.places.length) {
    rows.push([], ['place', 'kind', 'deepest_mm', 'volume_mm3', 'area_mm2', 'x', 'y', 'z'])
    for (const x of d.places) rows.push([x.no, x.kind, x.deepestMm, x.volumeMm3, x.areaMm2, ...(x.at ?? ['', '', ''])])
  }
  return csvOf(rows)
}

/** A limit worked out from a size and what it may be off by (73.9 + 0.0001), without the last figures of the sum. */
const tidy = (_, v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)

/** Both files written beside the report. The CSV has a byte order mark, so that Excel reads it as UTF-8. */
export function writeInspectionData(outDir, base, r, about) {
  const data = inspectionData(r, about)
  writeFileAtomic(path.join(outDir, `${base}_inspection.json`), `${JSON.stringify(data, tidy, 2)}\n`)
  fs.writeFileSync(path.join(outDir, `${base}_inspection.csv`), `\uFEFF${inspectionCsv(data)}`)
}
