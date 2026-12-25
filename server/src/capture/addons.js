// SPDX-License-Identifier: AGPL-3.0-only
// The scanner add-ons: one for each brand of scanner, each off until switched
// on in Settings › Add-ons (settings addons.<id>). Everything a brand shares
// with the others lives in the core beside this file: the watching of its
// program's projects folder (watch.js), the window's list and the taking of a
// scan into a job (bridge.js), the record a job keeps of the scan (capture.js),
// the reports' words for it (words.js), the scanner's own calibration, and
// fusion from saved frames (fuse.js, compute.js). A brand brings only what is
// its own, in brands/<id>/: how its program's projects are read. Adding one is
// written up in docs/scanner-addons.md.

import { BRAND_ID } from './capture.js'
import revopoint from './brands/revopoint/index.js'

/**
 * @typedef {object} Scan  One cloud or mesh in a project.
 * @property {'cloud' | 'mesh'} kind
 * @property {string} name   as the program names it
 * @property {string} rel    its path in the project, with forward slashes (what the window sends back to take it)
 * @property {string} file   its whole path, always inside the project (capture.js inside)
 * @property {number | null} count    points (a cloud) or vertices (a mesh)
 * @property {number | null} faces    a mesh's triangles
 * @property {number | null} spacing  a cloud's point distance, a mesh's edge length, mm
 * @property {number} bytes
 * @property {number} mtime
 *
 * @typedef {object} Project  One project of the program, read.
 * @property {string} id       its folder's name in the projects folder
 * @property {string} dir
 * @property {string} name
 * @property {string} version  the program's own version of the project file, '' where it gives none
 * @property {boolean} known   a version the brand has read before; another is read where it can be, and marked
 * @property {string | null} preview  a PNG picture of it
 * @property {string | null} markers  its marker list, where the brand has one
 * @property {number | null} [framesBytes]  the size of the frames it saved, where the brand reads them (openFrames)
 * @property {string | null} scanner  scannerKey(brand id, serial): never the serial
 * @property {{ mode: string | null, modeCode: number | null, halfDepth: boolean, own: object, globalMarkers: boolean }} settings
 * @property {Scan[]} scans  newest first, only files that are there
 * @property {Scan | null} [raw]  the points as scanned, before the program fused them, where it keeps them: to clean
 *   here instead (CAPTURE.md Y15), its raw true
 * @property {string[]} [lacks]  fields the brand needs and does not find: with a version it has not read, the project
 *   is one this app does not know yet, and is said to be (Y17)
 *
 * @typedef {object} Brand  What a brand's add-on gives the core (brands/<id>/index.js).
 * @property {string} id        BRAND_ID: settings addons.<id> and scanners.<id>, captures' from, /api/scanners/<id>/
 * @property {string} name      the add-on in Settings, marked for translation: "Revopoint scanner"
 * @property {string} software  its maker's program as it names itself, not translated: "Revo Scan"
 * @property {string} about     the add-on's line in Settings, marked for translation
 * @property {string[]} knownVersions  the project versions it has read
 * @property {(env?: object, platform?: string) => string | null} defaultFolder  where the program keeps its projects
 * @property {(dir: string) => string | null} projectStamp  the file in a folder whose change means the project
 *   changed (the watcher reads only its time), or null: the folder is not a project
 * @property {(dir: string) => Project | null} readProject  only reads; null where it is not one
 * @property {(project: Project) => number | null} markerSize  the stickers' inner diameter, mm
 * @property {(project: Project, scan: Scan, purpose: string | null) => [string, string][]} companions  other files
 *   of the project that go into the job with the scan, [from, as]
 * @property {(capture: object, t: Function) => string | null} modeWords  the brand's own name for its mode
 * @property {(capture: object, t: Function) => string[]} ownWords  the program's settings in capture.own, in words
 * @property {(project: Project) => number[][] | null} [markersOf]  the markers its scan saw, [[x, y, z]] mm in the
 *   scan's frame: optional, for a part scanned in pieces (pieces.js, CAPTURE.md Y14)
 * @property {(project: Project) => number[][] | null} [frameOf]  the marker frame it was scanned on (a global-marker
 *   frame), [[x, y, z]] mm: optional, the same
 * @property {(project: Project) => {p: number[], n: number[] | null}[] | null} [markerDotsOf]  the markers its scan
 *   saw with their normals (pointing out of the part), in the frames' world: optional, for the marker layout check
 *   (layout.js, CAPTURE.md Y66)
 * @property {(project: Project) => string | null} [serialOf]  the scanner's serial number as a project has it, read only
 *   where the person asked for it in a fault report (faultreport.js, CAPTURE.md Y97): optional
 * @property {Function} [openFrames]  the frames the program saved, for fusion (fuse.js): optional
 * @property {Program} [program]  the maker's program, for "Scan with …" (program.js, CAPTURE.md Y12): optional
 * @property {Device} [device]  the scanner itself, over its own channel (CAPTURE.md Y88): optional
 * @property {Camera} [camera]  the scanner's camera read live as its program left it (live.js, CAPTURE.md Y108): optional
 *
 * @typedef {object} Device  What the core reads of the scanner itself while its add-on is on.
 * @property {(opts: { running: () => Promise<boolean>, log: Function }) => DeviceLink} open  started when the add-on
 *   is switched on, stopped when it is off; running() says whether the maker's program is open
 *
 * @typedef {object} DeviceLink
 * @property {() => { connected: boolean, denied?: boolean, allow?: string | null, reading: { at: number, scanner: number, chip?: number } | null, calibration: { scanner: number, date: string | null } | null }} state
 *   the scanner's temperature now (°C, read at `at`, ms) and the one it was calibrated at, where known; denied while
 *   the scanner is there but may not be opened by this user, and allow the command that lets them
 * @property {(time: number) => { at: number, scanner: number } | null} at  the reading nearest a time, within ten minutes
 * @property {() => void} stop
 *
 * @typedef {object} Camera  The scanner's camera, read by the camera reader (native/camera-reader) with nothing sent.
 * @property {{ vid: string, pid: string, iface: number }} USB  which camera: hex ids and the USB interface
 * @property {Record<string, { name: string, format: string, size: number[], preview: { at: number, size: number[],
 *   step: number }, periodMs: number }>} MODES  each way the scanner can be left: the picture type that reads it, the
 *   part of a frame the preview shows, the usual time between frames
 * @property {(head: Buffer, mode: string) => { clock: number, lines: string | null } | null} headOf  a frame's first bytes
 * @property {() => (head: Buffer) => string | null} buttonPresses  a follower of frames that names each button pressed
 * @property {(newest: Project | null) => string} likelyMode  the mode the scanner was most likely left in
 *
 * @typedef {object} Program  Where a maker's program is found on Windows (the only system makers' programs run on here).
 * @property {string} name        as its installer lists it: "Revo Scan 6"
 * @property {string} file        its program file's name: "RevoScan6.exe"
 * @property {RegExp} registered  matches its name in Windows' list of installed programs
 * @property {(env: object) => string[]} folders  where it installs by default, tried after the registered ones
 */

const NEEDS = ['defaultFolder', 'projectStamp', 'readProject', 'markerSize', 'companions', 'modeWords', 'ownWords']

/** A brand's add-on as the core takes it: refused at start with what is missing, so a new brand fails plainly. */
export function checkBrand(b) {
  if (!b || typeof b !== 'object') throw new Error('A scanner add-on must be an object.')
  if (!BRAND_ID.test(b.id ?? '')) throw new Error(`A scanner add-on's id must be lower-case letters, digits and dashes: "${b.id}".`)
  for (const k of ['name', 'software', 'about']) if (typeof b[k] !== 'string' || !b[k]) throw new Error(`The scanner add-on "${b.id}" has no ${k}.`)
  if (!Array.isArray(b.knownVersions)) throw new Error(`The scanner add-on "${b.id}" has no knownVersions.`)
  for (const k of NEEDS) if (typeof b[k] !== 'function') throw new Error(`The scanner add-on "${b.id}" has no ${k}().`)
  for (const k of ['openFrames', 'markersOf', 'frameOf', 'markerDotsOf', 'serialOf']) if (b[k] !== undefined && typeof b[k] !== 'function') throw new Error(`The scanner add-on "${b.id}": ${k} must be a function.`)
  if (b.program !== undefined) {
    const p = b.program
    if (!p || typeof p.name !== 'string' || !/^[\w .()-]+\.exe$/i.test(p.file ?? '') || !(p.registered instanceof RegExp) || typeof p.folders !== 'function') throw new Error(`The scanner add-on "${b.id}": program needs a name, a file (an .exe's name), registered (a pattern) and folders().`)
  }
  if (b.device !== undefined && typeof b.device?.open !== 'function') throw new Error(`The scanner add-on "${b.id}": device needs open().`)
  if (b.camera !== undefined) {
    const c = b.camera
    const modes = c?.MODES && Object.values(c.MODES)
    if (!c?.USB?.vid || !modes?.length || modes.some((m) => !m.format || !m.size || !m.preview || !(m.periodMs > 0)) || typeof c.headOf !== 'function' || typeof c.buttonPresses !== 'function' || typeof c.likelyMode !== 'function') throw new Error(`The scanner add-on "${b.id}": camera needs USB, MODES (format, size, preview, periodMs), headOf(), buttonPresses() and likelyMode().`)
  }
  return b
}

/** Every brand this app has an add-on for, in the order Settings lists them. A new brand is added here. */
export const BRANDS = [revopoint].map(checkBrand)
if (new Set(BRANDS.map((b) => b.id)).size !== BRANDS.length) throw new Error('Two scanner add-ons share an id.')

export const brandOf = (id) => BRANDS.find((b) => b.id === id) ?? null

/**
 * The settings' defaults for them: every add-on off; each brand watched, in its program's own folder, once on; and a
 * scan waited for with "Scan with …" (go) shown to take with a click ('offer'), or taken straight in ('always').
 */
export const addonDefaults = () => Object.fromEntries(BRANDS.map((b) => [b.id, false]))
export const scannerDefaults = () => Object.fromEntries(BRANDS.map((b) => [b.id, { watch: true, folder: '', go: 'offer' }]))
export const GO = ['offer', 'always']
/** Their settings that are one of a few words, as settings.js CHOICES has them. */
export const scannerChoices = () => Object.fromEntries(BRANDS.map((b) => [`scanners.${b.id}.go`, GO]))
