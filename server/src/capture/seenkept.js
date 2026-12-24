// SPDX-License-Identifier: AGPL-3.0-only
// What each landed scan still lacks, kept by the bridge (CAPTURE.md Y42,
// Y78; the reading is seen.js, in a worker): one scan read at a time, read
// again only when its file or the CAD part is another. The CAD part is the
// one given for the part on the table: its STEP is read into faces once, and
// every scan laid on it since adds to the faces seen, until it is taken away
// or another is given. It is kept in the system's temporary folder, and goes
// with the app.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readFaces } from '../measured.js'
import { FACE_PARTLY, facesSeen, holeSay, lackSay, partPoints, stretches } from './seen.js'
import { applyTo, invert } from '../cloud/register.js'

/** The largest STEP taken. */
export const MAX_STEP = 256 * 1024 * 1024
/** The most points drawn of what is not seen. */
const DRAW = 4000
/** Scans whose reading is kept. */
const KEEP = 40

const refuse = (message, status = 400) => Object.assign(new Error(message), { status })

/**
 * A STEP sent (body, a stream) read into its faces in a temporary folder of its own: { name, dir, faces (the file) };
 * the folder is the caller's to delete, and gone where the STEP is refused.
 */
export async function takeStep(name, body, readStep) {
  const base = path.basename(String(name ?? ''))
  if (!/\.(step|stp)$/i.test(base)) throw refuse('That is not a STEP file.')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-cad-'))
  try {
    const step = path.join(dir, 'part.step')
    let size = 0
    const out = fs.createWriteStream(step)
    try {
      for await (const chunk of body) {
        size += chunk.length
        if (size > MAX_STEP) throw refuse('File too large', 413)
        if (!out.write(chunk)) await new Promise((ok, no) => out.once('drain', ok).once('error', no))
      }
    } finally {
      await new Promise((ok) => out.end(ok))
    }
    const faces = path.join(dir, 'faces.bin')
    try {
      await readStep({ step, file: faces })
    } catch (err) {
      throw refuse(`${base} could not be read as a STEP: ${err.message}`)
    }
    return { name: base, dir, faces }
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true })
    throw err
  }
}

/**
 * look(task, args, opts): work.js apart; readStep({ step, file }): scanwork.js stepFacesApart. Returns { of, setCad,
 * clearCad, cadOf, stop }.
 */
export function makeSeen({ look, readStep, log = () => {} }) {
  /** Each scan's own reading: key → { stamp, lacks }. */
  const read = new Map()
  /** Each brand's CAD part: id → { name, dir, faces (its file), n, on, scans: Map(key → { stamp, laid }) }. */
  const cads = new Map()
  let line = Promise.resolve()

  function clearCad(id) {
    const c = cads.get(id)
    cads.delete(id)
    if (c) fs.rmSync(c.dir, { recursive: true, force: true })
  }

  /** The CAD part of a brand's scans set: name, its STEP as a stream. { name, faces }. */
  async function setCad(brand, name, body) {
    const got = await takeStep(name, body, readStep)
    const on = partPoints(readFaces(got.faces))
    clearCad(brand.id)
    cads.set(brand.id, { ...got, on, scans: new Map() })
    log(`${brand.software}: each scan is laid on ${got.name} (${on.faces} faces) as it lands`)
    return { name: got.name, faces: on.faces }
  }

  /** What the scans laid on a brand's CAD part saw of it together, as the window is given it; key: the scan asked about. */
  function cadView(c, key) {
    const own = c.scans.get(key)?.laid
    const base = { name: c.name, faces: c.on.faces }
    if (!own?.fits) return { ...base, fits: false }
    const all = new Uint8Array(c.on.n)
    let scans = 0
    for (const { laid } of c.scans.values()) {
      if (!laid.fits) continue
      scans++
      for (let i = 0; i < all.length; i++) if (laid.seen[i]) all[i] = 1
    }
    const s = facesSeen(c.on, all)
    // What is not seen, where it lies on this scan: points of those faces, thinned, to draw.
    const wanting = new Set([...s.unseen, ...s.partly])
    const at = []
    for (let i = 0; i < c.on.n; i++) if (!all[i] && wanting.has(c.on.face[i] + 1)) at.push(i)
    const back = invert(own.T)
    const step = Math.max(1, at.length / DRAW)
    const dots = []
    for (let k = 0; Math.floor(k * step) < at.length; k++) {
      const i = at[Math.floor(k * step)]
      dots.push([...applyTo(back, c.on.P[3 * i], c.on.P[3 * i + 1], c.on.P[3 * i + 2]).map((v) => Math.round(v * 100) / 100), c.on.face[i] + 1])
    }
    return { ...base, fits: true, alike: own.alike, scans, share: s.share, unseen: s.unseen, partly: s.partly, unseenList: stretches(s.unseen), partlyList: stretches(s.partly), dots }
  }

  async function readOne(brand, project, scan) {
    const key = `${brand.id}/${project.id}/${scan.rel}`
    const stamp = `${scan.mtime}/${scan.bytes}`
    const cad = cads.get(brand.id)
    const had = read.get(key)
    const fresh = had?.stamp === stamp
    if (!fresh || (cad && cad.scans.get(key)?.stamp !== stamp)) {
      const r = await look('scanSeen', { file: scan.file, kind: scan.kind, faces: cad?.faces ?? null }, { log })
      read.delete(key)
      read.set(key, { stamp, lacks: r.lacks })
      while (read.size > KEEP) read.delete(read.keys().next().value)
      if (cad) cad.scans.set(key, { stamp, laid: r.cad })
      if (!fresh) for (const f of r.lacks) log(`${brand.software}: ${project.name} · ${scan.name}: ${fill(lackSay(f, { laser: project.settings?.mode === 'laser' }))}`)
      if (cad && cads.get(brand.id) === cad) {
        const v = cadView(cad, key)
        log(`${brand.software}: ${project.name} · ${scan.name}: ${v.fits ? `laid on ${cad.name}, ${Math.round(100 * v.share)} % of it seen by ${v.scans} scan${v.scans === 1 ? '' : 's'}${v.unseen.length ? `; faces not seen: ${v.unseenList}` : ''}${v.partly.length ? `; seen in part, under ${100 * FACE_PARTLY} %: ${v.partlyList}` : ''}` : `does not lie on ${cad.name}`}`)
      }
    }
    const how = { laser: project.settings?.mode === 'laser' }
    // The CAD part changed or taken away while this was read: said of the scan alone.
    const now = cads.get(brand.id)
    return {
      project: project.id,
      rel: scan.rel,
      lacks: (read.get(key)?.lacks ?? []).map((f) => ({ ...f, ...(f.holes ? { holes: f.holes.map((h) => ({ ...h, say: holeSay(h, how) })) } : {}), say: lackSay(f, how) })),
      cad: now?.scans.has(key) ? cadView(now, key) : null,
    }
  }

  return {
    setCad,
    clearCad,
    cadOf: (id) => (cads.has(id) ? { name: cads.get(id).name, faces: cads.get(id).on.faces } : null),
    /** A scan read in its turn: { project, rel, lacks, cad }. */
    of(brand, project, scan) {
      const next = line.then(() => readOne(brand, project, scan))
      line = next.catch(() => {})
      return next
    },
    stop: () => [...cads.keys()].forEach(clearCad),
  }
}

/** A text's names filled in, in English, for the log. */
const fill = ({ key, vars }) => key.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m)
