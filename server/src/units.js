// SPDX-License-Identifier: AGPL-3.0-only
// The units a scan file is in. Banana Scan reads everything in millimetres
// and scales a file on opening by the units it is told (scan_open units); a
// 3MF says its own unit and is scaled by it whatever it is told. STL, PLY and
// OBJ carry no units, only what a header or comment may say — so the order
// is: the person's choice, then a header that names a unit, then
// millimetres, as Revo Scan writes them. Size alone never changes the units:
// a MetroY scans parts a few millimetres across. A part that small with no
// unit stated gets a hint instead, with what it would be in inches.

import fs from 'node:fs'
import path from 'node:path'

export const UNITS = ['mm', 'cm', 'm', 'in', 'ft']
export const MM_PER = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }
/** The units Banana Scan opens a file in. One in feet is opened as a copy in inches (pipeline.js), the foot being twelve of them. */
export const ENGINE_UNITS = ['mm', 'cm', 'm', 'in']

/** A unit named in a piece of text (a header, a comment), or null. */
export function unitInText(text) {
  const t = String(text || '')
  // "units" and the unit it names first, so "units in mm" is millimetres (AUDIT-2026-11-30 V4): the word "in" after
  // "units" is the preposition, and stands for inches only after ":" or "=" ("units: in").
  const named = t.match(/\bunits?\s*(?:[:=]|\s+in\b)?\s*(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|m|met(?:er|re)s?|inch(?:es)?|ft|foot|feet)\b/i)
  if (named) {
    const u = named[1].toLowerCase()
    return u.startsWith('inch') ? 'in' : u.startsWith('f') ? 'ft' : u === 'mm' || u.startsWith('milli') ? 'mm' : u === 'cm' || u.startsWith('centi') ? 'cm' : 'm'
  }
  if (/\bunits?\s*[:=]\s*in\b/i.test(t)) return 'in'
  if (/\b(millimet(er|re)s?)\b/i.test(t)) return 'mm'
  if (/\b(centimet(er|re)s?)\b/i.test(t)) return 'cm'
  if (/\b(inch|inches)\b/i.test(t)) return 'in'
  return null
}

/**
 * What a file's own text says of its units: a binary STL's 80-byte header or
 * an ASCII STL's first line, a PLY header's comments, an OBJ's leading
 * comments. Returns 'mm', 'cm', 'm', 'in', 'ft' or null; a 3MF is left to Banana
 * Scan, which reads its unit itself.
 */
export function unitsFromHeader(file) {
  const ext = path.extname(file).toLowerCase()
  let head
  try {
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(4096)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    fs.closeSync(fd)
    head = buf.subarray(0, n)
  } catch {
    return null
  }
  if (ext === '.stl') {
    const ascii = head.subarray(0, 5).toString('latin1').toLowerCase() === 'solid' && /facet|endsolid/.test(head.toString('latin1'))
    return unitInText(ascii ? head.toString('latin1').split(/\r?\n/)[0] : head.subarray(0, 80).toString('latin1').replace(/\0/g, ' '))
  }
  if (ext === '.ply') {
    const text = head.toString('latin1')
    const end = text.indexOf('end_header')
    const lines = (end > 0 ? text.slice(0, end) : text).split(/\r?\n/).filter((l) => /^(comment|obj_info)\b/.test(l))
    return unitInText(lines.join('\n'))
  }
  if (ext === '.obj') {
    const lines = head.toString('latin1').split(/\r?\n/).slice(0, 60).filter((l) => l.startsWith('#'))
    return unitInText(lines.join('\n'))
  }
  return null
}

/**
 * The units to open a scan in, and why: the person's choice (job.units, not
 * "auto"), else the file's header, else millimetres. A 3MF is always opened
 * as millimetres here, since it scales itself by the unit it declares; a PTX
 * in metres, which the format is written in.
 */
export function chooseUnits(file, chosen) {
  if (path.extname(file).toLowerCase() === '.3mf') return { units: 'mm', from: 'the 3MF file declares its own unit' }
  if (path.extname(file).toLowerCase() === '.ptx') return { units: 'm', from: 'a PTX file is in metres' }
  // Read into metres by their readers (las.js turns feet to metres; E57 is metres by its standard).
  if (/^\.(las|laz)$/i.test(path.extname(file))) return { units: 'm', from: 'a LAS file is in metres, or feet its coordinate system names (turned to metres)' }
  if (path.extname(file).toLowerCase() === '.e57') return { units: 'm', from: 'an E57 file is in metres' }
  // An FBX says its unit (its UnitScaleFactor), and is read into mm by its reader (cloud/meshread.js).
  if (path.extname(file).toLowerCase() === '.fbx') return { units: 'mm', from: 'the FBX file states its unit' }
  if (UNITS.includes(chosen)) return { units: chosen, from: 'as chosen' }
  // glTF is in metres by its standard; one written in other units is opened as chosen, above (CLEANUP.md K61).
  if (/^.(gltf|glb)$/i.test(path.extname(file))) return { units: 'm', from: 'a glTF file is in metres' }
  const said = unitsFromHeader(file)
  if (said) return { units: said, from: "the file's header" }
  return { units: 'mm', from: 'assumed: the file does not say (Revo Scan writes millimetres)' }
}

/**
 * A hint when the units were only assumed and the part is so small it may
 * be in inches: its size in mm and what it would be in inches. Null when
 * there is nothing to say.
 */
export function unitsHint(extentsMm, chosen) {
  if (!chosen?.from?.startsWith('assumed') || !extentsMm) return null
  const largest = Math.max(...extentsMm)
  if (!(largest > 0) || largest >= 8) return null
  const r = (v) => Math.round(v * 100) / 100
  return { sizeMm: extentsMm.map(r), ifInches: extentsMm.map((v) => r(v * MM_PER.in)) }
}
