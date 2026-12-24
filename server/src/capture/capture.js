// SPDX-License-Identifier: AGPL-3.0-only
// What every scanner add-on shares (docs/scanner-addons.md): the record a job
// keeps of the scan it was taken from, the key a scanner is known by, and the
// rule that a file a project names stays inside the project. Nothing here
// knows any one brand: each brand's add-on (brands/<id>/) fills these in from
// what its maker's program writes.

import crypto from 'node:crypto'
import path from 'node:path'

/** How a scanner took its points, in words every brand shares; a brand's own number for its mode goes beside it. */
export const MODES = ['laser', 'full-field']

/** An add-on's id: settings addons.<id> and scanners.<id>, a capture's from, the routes' /api/scanners/<id>/. */
export const BRAND_ID = /^[a-z][a-z0-9-]{1,30}$/

/** rel taken inside dir, or null where it would lead out of it (an absolute path, a "..") or is not text. */
export function inside(dir, rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return null
  const base = path.resolve(dir)
  const full = path.resolve(base, rel)
  return full.startsWith(base + path.sep) ? full : null
}

/**
 * A scanner as a key that cannot be turned back into its serial (CAPTURE.md Y13): the serial itself is never kept,
 * logged or shown by this app. brand: the add-on's id, so two makers' serials never meet. null without a serial.
 */
export function scannerKey(brand, serial) {
  const sn = typeof serial === 'string' ? serial.trim() : ''
  return sn && BRAND_ID.test(brand) ? crypto.createHash('sha256').update(`${brand}-scanner:${sn}`).digest('hex').slice(0, 16) : null
}

/** A small whole number a maker's program wrote, or null. */
export const code = (v) => (Number.isInteger(v) && v >= 0 && v < 1e6 ? v : null)
const mm = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)
const word = (v, n) => (typeof v === 'string' && v.trim() && v.length <= n && !/[\u0000-\u001f<>]/.test(v) ? v.trim() : null)

/** A count of frames, a whole number up to a million, else 0. */
const count = (v) => (Number.isInteger(v) && v >= 0 && v <= 1e6 ? v : 0)

/** A temperature in °C, to a hundredth, or null. */
const degrees = (v) => (typeof v === 'number' && Number.isFinite(v) && v > -40 && v < 150 ? Math.round(v * 100) / 100 : null)
/** The scanner's temperature at the scan and at its calibration (CAPTURE.md Y88): { scanner, calibrated }, or null. */
const temperatureOf = (t) => {
  const scanner = t && typeof t === 'object' ? degrees(t.scanner) : null
  return scanner === null ? null : { scanner, calibrated: degrees(t.calibrated) }
}

/** How far from its calibration's temperature a scanner may be before a scan is marked (CAPTURE.md Y88), °C. */
export const DRIFT_C = 2

/**
 * The routes a scan's points can come by whose accuracy has been shown on objects of known size (REQ-37 to REQ-41 in
 * docs/capture-requirements.md), as trialOf names them: none yet. One is put here when its accuracy check (Y86) passed,
 * and for no other reason.
 */
const PROVEN = new Set([])
/**
 * Whether a scan is a trial (REQ-42): 'own fusion' where its points were made here from the program's saved frames, or
 * null: a scan taken as its maker's program made it is as accurate as that program and its scanner are.
 */
export function trialOf(capture) {
  const route = capture?.fused === true ? 'own fusion' : null
  return route && !PROVEN.has(route) ? route : null
}

/**
 * What a job keeps of the scan it was taken from (CAPTURE.md Y13), every field checked: { from (the add-on's id),
 * software (its maker's program, as named), version, kind ('cloud' | 'mesh'), spacing (a cloud's point distance, mm),
 * edge (a mesh's edge length, mm), mode (MODES), modeCode (the brand's own number for it), halfDepth (depth kept at
 * half size), own ({ name: a number or a short word }: the program's settings the brand names in the report),
 * markers, globalMarkers, markerMm (the stickers' inner diameter), calibration (how the scanner's calibration was
 * chosen: 'kept' for the scanner, 'learnt', 'another' scanner's, or none), fused (made again here from the program's
 * saved frames, CAPTURE.md Y19), mended (its frames mended first, Y71: { left, placed }, how many frames left out and
 * placed again), fine ({ spacing, places }: fused finer in places marked by hand, Y21), layout (its marker layout checked first, K78: { markers, poor, findings }: how many markers, read
 * poorly, and places the layout could be better), temperature (the scanner's at the scan and at its calibration, °C, Y88: { scanner, calibrated }) }.
 * Never a serial. null for anything else.
 */
export function keptCapture(c) {
  if (c === null || typeof c !== 'object' || !BRAND_ID.test(c.from ?? '')) return null
  const own = {}
  if (c.own && typeof c.own === 'object' && !Array.isArray(c.own)) {
    for (const [k, v] of Object.entries(c.own).slice(0, 8)) {
      if (!/^[a-z][\w-]{0,30}$/i.test(k)) continue
      const value = code(v) ?? word(v, 30)
      if (value !== null) own[k] = value
    }
  }
  return {
    from: c.from,
    software: word(c.software, 40),
    version: typeof c.version === 'string' && /^[\w.-]{1,12}$/.test(c.version) ? c.version : null,
    kind: c.kind === 'mesh' ? 'mesh' : 'cloud',
    spacing: mm(c.spacing, 0.005, 20),
    edge: mm(c.edge, 0.005, 20),
    mode: MODES.includes(c.mode) ? c.mode : null,
    modeCode: code(c.modeCode),
    halfDepth: c.halfDepth === true,
    own,
    markers: c.markers === true,
    globalMarkers: c.globalMarkers === true,
    markerMm: mm(c.markerMm, 1, 10),
    calibration: ['kept', 'learnt', 'another'].includes(c.calibration) ? c.calibration : null,
    // The points as scanned, before the program fused them (Y15): named only where they are.
    ...(c.raw === true && c.fused !== true ? { raw: true } : {}),
    fused: c.fused === true,
    mended: c.fused === true && c.mended && typeof c.mended === 'object' ? { left: count(c.mended.left), placed: count(c.mended.placed) } : null,
    // Placed on a marker frame kept by name (Y80).
    ...(c.onFrame && typeof c.onFrame === 'object' && typeof c.onFrame.name === 'string' ? { onFrame: { name: c.onFrame.name.slice(0, 60), markers: count(c.onFrame.markers) } } : {}),
    // Fused finer in places marked by hand (Y21).
    ...(c.fused === true && c.fine && typeof c.fine === 'object' && mm(c.fine.spacing, 0.005, 20) ? { fine: { spacing: mm(c.fine.spacing, 0.005, 20), places: count(c.fine.places) } } : {}),
    layout: c.fused === true && c.layout && typeof c.layout === 'object' ? { markers: count(c.layout.markers), poor: count(c.layout.poor), findings: count(c.layout.findings) } : null,
    temperature: temperatureOf(c.temperature),
  }
}
