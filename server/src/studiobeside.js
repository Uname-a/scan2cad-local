// SPDX-License-Identifier: AGPL-3.0-only
// The reference beside a part in Studio (PARITY.md X9), as the engine holds it: opened next to the one the part is read
// against, each time one step of its history, kept in its project (deviation_open_reference { beside: true }). The engine
// knows it as a file of a name that stands somewhere; the window wants its faces, to draw and to click on. Those are kept
// here, a file for each the session opened, for Undo brings an earlier one back: studio-reference-<seq>.bin (studioref.js
// readReference), and what is known of each in studio-references.json, found again by the name the engine has it under,
// which no other of this part's ever gets.
//
// The engine takes no word on where a reference stands. Where one is to stand elsewhere than its file has it (it was
// moved to the scan, not the scan to it), a copy of its triangles is opened, lying as wanted: base, from the kept
// faces' axes to that file's.

import fs from 'node:fs'
import path from 'node:path'
import { after, back, between, placed } from '../public/studio/rigid.js'
import { writeFileAtomic } from './atomic.js'
import { readFaces } from './measured.js'
import { unzip } from './scanfile.js'

const LIST = 'studio-references.json'
/** Before the engine held it (24 December 2026): the one there was, where it stood, and its faces. */
const OLD_NOTE = 'studio-reference.json'
const OLD_FACES = 'studio-reference.bin'
/** The scan lies on it as it did where the two stand to each other as then, to this (of the turn; mm): the engine rounds a pose to its sixth place, each time the two are moved together. */
const SAME = { r: 5e-5, t: 0.01 }

const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4 }
export const isUnit = (u) => typeof u === 'string' && Object.hasOwn(UNITS, u)
const isStep = (name) => /\.(step|stp)$/i.test(name)
/** A STEP and a 3MF say their unit themselves: nobody is asked for it, and the engine reads them by it whatever it is told. */
const saysUnit = (name) => isStep(name) || /\.3mf$/i.test(name)

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
/** { n: how many were opened so far, list } */
const listIn = (dir) => readJson(path.join(dir, LIST)) ?? { n: 0, list: [] }
const keepList = (dir, n, list) => writeFileAtomic(path.join(dir, LIST), JSON.stringify({ n, list }))
const facesOf = (dir, e) => path.join(dir, e.old ? OLD_FACES : `studio-reference-${e.seq}.bin`)

/** The next one opened: its number, and a name none had. ext: other than its file's own. */
function nextOf(dir, name, ext = path.extname(name)) {
  const { n, list } = listIn(dir)
  const as = (k) => `${path.basename(name, path.extname(name))}${k > 1 ? ` (${k})` : ''}${ext}`
  let k = n + 1
  // A file may itself be called "part (2).stl".
  while (list.some((e) => e.file === as(k))) k++
  return { n: n + 1, file: as(k) }
}
const add = (dir, n, e) => (keepList(dir, n, [...listIn(dir).list, e]), e)

/** The engine's pose { rotation, translation } as rigid.js has one; null where it is none at all. */
function poseOf(p) {
  const { rotation: r, translation: t } = p ?? {}
  if (r?.length !== 9 || t?.length !== 3) return null
  return r.every((v, i) => v === (i % 4 === 0 ? 1 : 0)) && t.every((v) => v === 0) ? null : { r, t }
}
/** Where the scan lies seen from the reference: the same however the two are moved together. */
const lieOf = (pose, scan) => after(back(pose), scan)
const samePose = (a, b) => Object.entries(between(a, b) ?? {}).every(([k, list]) => list.every((v, i) => Math.abs(v - (k === 'r' && i % 4 === 0 ? 1 : 0)) < SAME[k]))

/** What is kept of the reference the engine holds (its state's deviation.beside), or null: there is none, or it is not known here. */
export const entryOf = (dir, beside) => (beside ? (listIn(dir).list.find((e) => e.file === beside.fileName) ?? null) : null)

/** Where it stands: whole, from the kept faces' axes to the part's (null as its file has it), and own, from its file's as the engine has that. */
export function standsAt(e, beside) {
  const own = poseOf(beside.pose)
  return { own, whole: own || e.base ? after(own, e.base) : null }
}
/**
 * The reference as the window is told it, or null: { name, seq (another number, other faces), faces, flat (whether it has
 * faces to pick), triangles, size, units (a mesh's; null for a STEP or a 3MF, which says so itself), pose (where it stands: whole
 * above), laid (whether the scan, lying at scan, was laid on it) }.
 */
export function besideTold(dir, beside, scan) {
  const e = entryOf(dir, beside)
  if (!e) return null
  const { whole } = standsAt(e, beside)
  return { name: e.name, seq: e.seq, faces: e.faces, flat: e.flat, triangles: e.triangles, size: e.size, units: e.units ?? null, pose: whole, laid: e.lies.some((l) => samePose(l, lieOf(whole, scan))) }
}
/** The faces' file of the reference numbered so, or null. */
export function besideFaces(dir, seq) {
  const e = listIn(dir).list.find((x) => x.seq === seq)
  const file = e && facesOf(dir, e)
  return file && fs.existsSync(file) ? file : null
}
/** That the scan, lying at scan, was laid on it, which stands at pose. */
export function besideLaid(dir, seq, pose, scan) {
  const { n, list } = listIn(dir)
  keepList(dir, n, list.map((e) => (e.seq === seq ? { ...e, lies: [...e.lies, lieOf(pose, scan)] } : e)))
}

/** A reference's triangles (its faces' file) as a binary STL, each corner moved by base. */
export function writeCopy({ faces, base = null, file }) {
  const { soup } = readFaces(faces)
  const n = soup.length / 9
  const b = Buffer.alloc(84 + 50 * n)
  b.writeUInt32LE(n, 80)
  for (let i = 0; i < 3 * n; i++) placed(base, [soup[3 * i], soup[3 * i + 1], soup[3 * i + 2]]).forEach((v, a) => b.writeFloatLE(v, 96 + 50 * Math.floor(i / 3) + 12 * (i % 3) + 4 * a))
  fs.writeFileSync(file, b)
}

/** A file given to the engine as the reference beside the part, and let go of. Hidden there: the window draws its own, and a picture for the report or the model shows the part alone. */
async function give(call, file, args) {
  try {
    await call('deviation_open_reference', { path: file, beside: true, ...args })
  } finally {
    fs.rmSync(file, { force: true })
  }
  await call('view_set', { show: { beside: false } })
}

/** What is compared with it is counted by the part's own tolerance, tol: a step of the history where the engine counts by another. */
export async function countBesideBy(tol, call) {
  const { deviation } = (await call('session_state'))?.json ?? {}
  if (tol > 0 && deviation?.beside && deviation.settings && Math.abs(deviation.settings.tolerance - tol) > 1e-9) await call('deviation_settings', { tolerance: tol })
}

/** A file opened beside the part: from (used up), under its name; units, a mesh's; read, studioref.js readReference. One step of the history. */
export async function openBeside({ dir, tmp, from, name, units = 'mm', call, read }) {
  const own = saysUnit(name)
  const { n, file } = nextOf(dir, name)
  const e = { seq: n, name, file, units: own ? null : units, base: null, lies: [] }
  const faces = facesOf(dir, e)
  try {
    Object.assign(e, await read({ from, file: faces, scale: own ? 1 : UNITS[units] }))
    const at = path.join(tmp, file)
    fs.renameSync(from, at)
    await give(call, at, own ? {} : { units })
    return add(dir, n, e)
  } catch (err) {
    fs.rmSync(faces, { force: true })
    throw err
  }
}

/** The same reference in another place: its triangles opened where base puts them, instead of it. One step. */
export async function openCopy({ dir, tmp, e, base = null, call }) {
  const { n, file } = nextOf(dir, e.name, '.stl')
  const at = path.join(tmp, file)
  fs.mkdirSync(tmp, { recursive: true })
  writeCopy({ faces: facesOf(dir, e), base, file: at })
  await give(call, at, { units: 'mm' })
  // The same faces, under the number they have: the window need not fetch them again.
  return add(dir, n, { ...e, file, base })
}

/** The same mesh said to be in other units: its faces made again at that size, and opened where its file has them. One step. */
export async function rescaleBeside({ dir, tmp, e, units, call, read }) {
  const seq = listIn(dir).n + 1
  const from = path.join(tmp, `rescaled-${seq}.stl`)
  fs.mkdirSync(tmp, { recursive: true })
  writeCopy({ faces: facesOf(dir, e), file: from })
  const { old: _old, ...of } = e
  const now = { ...of, seq, units, lies: [] }
  try {
    Object.assign(now, await read({ from, file: facesOf(dir, now), scale: UNITS[units] / UNITS[e.units ?? 'mm'] }))
    return await openCopy({ dir, tmp, e: now, call })
  } catch (err) {
    fs.rmSync(facesOf(dir, now), { force: true })
    throw err
  } finally {
    fs.rmSync(from, { force: true })
  }
}

/** So many the part was once kept with stay known beside the one it has: a version gone back to (versions.js) brings its own. */
const KEPT = 3
/** What no session goes back to is let go of: all but the one the engine holds, and the last few the part was kept with. */
export function pruneBeside(dir, beside) {
  const { n, list } = listIn(dir)
  if (!list.length) return
  const now = entryOf(dir, beside)
  const before = list.filter((e) => e.kept && e.file !== now?.file).slice(-KEPT)
  const stays = [...before, ...(now ? [now] : [])]
  for (const e of list) if (!e.old && !stays.some((x) => x.seq === e.seq)) fs.rmSync(facesOf(dir, e), { force: true })
  keepList(dir, n, stays)
}
/** The part is kept as the engine has it: what is left of the time before the engine held one goes too. */
export function keepBeside(dir, beside) {
  const now = entryOf(dir, beside)
  if (now && !now.old) {
    const { n, list } = listIn(dir)
    keepList(dir, n, list.map((e) => (e.file === now.file ? { ...e, kept: true } : e)))
  }
  pruneBeside(dir, beside)
  fs.rmSync(path.join(dir, OLD_NOTE), { force: true })
  if (!entryOf(dir, beside)?.old) fs.rmSync(path.join(dir, OLD_FACES), { force: true })
}

/**
 * A part opened in the engine: beside, what it holds then; scan, where the scan lies; project, its file; saved: a session
 * is picked up, not the part as kept; tol: the part's, ± mm. A reference of before the engine held one is opened in it as it stood; one the
 * project brought and nobody here knows (a copy of the part, a version gone back to) is read out of the project.
 */
export async function takeUpBeside({ dir, tmp, project, beside, scan = null, saved = false, tol = null, call, read }) {
  const known = fs.existsSync(path.join(dir, LIST))
  if (!saved) pruneBeside(dir, beside)
  if (!beside) {
    const old = readJson(path.join(dir, OLD_NOTE))
    // A session of the engine's own without one: it was taken away there.
    if (!old?.name || !fs.existsSync(path.join(dir, OLD_FACES)) || (saved && known)) return
    const { name, faces, flat, triangles, size, pose = null, laid = pose !== null } = old
    await openCopy({ dir, tmp, e: { old: true, seq: listIn(dir).n + 1, name, faces, flat, triangles, size, units: null, lies: laid ? [lieOf(pose, scan)] : [] }, base: pose, call })
    await countBesideBy(tol, call)
    return
  }
  if (entryOf(dir, beside)) return
  const files = unzip(fs.readFileSync(project), { only: (n) => n === 'project.json' || /^beside(\.|$)/.test(n) })
  const said = JSON.parse(files.find((f) => f.name === 'project.json')?.data.toString('utf8') ?? '{}').beside
  const member = files.find((f) => f.name === said?.member)
  if (!member) throw new Error('its file is not in the project')
  const e = { seq: listIn(dir).n + 1, name: said.fileName, file: said.fileName, units: saysUnit(said.fileName) ? null : (said.units ?? 'mm'), base: null, lies: said.fit ? [lieOf(poseOf(beside.pose), scan)] : [] }
  fs.mkdirSync(tmp, { recursive: true })
  const from = path.join(tmp, member.name)
  fs.writeFileSync(from, member.data)
  try {
    add(dir, e.seq, { ...e, ...(await read({ from, file: facesOf(dir, e), scale: UNITS[e.units ?? 'mm'] ?? 1 })) })
  } finally {
    fs.rmSync(from, { force: true })
  }
}
