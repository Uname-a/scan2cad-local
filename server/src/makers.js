// SPDX-License-Identifier: AGPL-3.0-only
// Which feature made each face of the finished part, so a feature picked in the
// list lights its faces in the 3D view, and a face clicked finds its feature.
//
// Banana Scan knows it of every face (reverse.body.describe's madeBy). It is read
// once the part is made and kept beside it (made.json), and each face of the STEP
// (stepfaces.js) is given its feature by what the face is — its kind, its place, its
// size — not by its number: a part of several bodies has its faces in another order
// in the STEP than in the engine.
//
// A part made before this kept only a sample of its faces, by number
// (provenance.json). Of a part of one body the numbers are the STEP's own; where
// what else was kept of the faces does not bear that out, no feature is named.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { findFace } from './faceedits.js'
import { wholeAnswer } from './spilled.js'

export const MADE_FILE = 'made.json'
/** How many of an older part's faces may be of another kind than the STEP's by the same number. */
const STRAY = 0.02

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Every face of the bodies as they stand, with the feature that made it: [{ index, kind, centroid, area, normal?, by }]. call: (tool, args) → { json }. */
export async function readMakers(call) {
  const json = wholeAnswer((await call('reverse_body_describe', { edges: false }))?.json)
  return (json?.bodies ?? []).flatMap((b) =>
    (b.faceList ?? []).filter((f) => Number.isInteger(f.madeBy?.id)).map(({ index, kind, centroid, area, normal, madeBy }) => ({ index, kind, centroid, area, ...(normal ? { normal } : {}), by: madeBy.id })),
  )
}

/** Read them and keep them beside the finished part: how many, or 0 and no file where they could not be read. */
export async function keepMakers(call, dir) {
  const file = path.join(dir, MADE_FILE)
  const made = await readMakers(call).catch((err) => {
    if (err.code === 'cancelled' || err.code === 'page_lost') throw err
    return []
  })
  if (made.length) writeFileAtomic(file, JSON.stringify(made))
  else fs.rmSync(file, { force: true })
  return made.length
}

/** Each STEP face's feature (its id), null where none of the engine's faces is that face. faces: readStepFaces', in the run's axes. */
export function matchMakers(faces, made) {
  const left = made.map((m, i) => ({ ...m, index: i }))
  const taken = new Set()
  return faces.map((f, i) => {
    // The one at its own number first: of a part of one body it is that one.
    const at = findFace(left.slice(i, i + 1), f, taken) ?? findFace(left, f, taken)
    if (at === null) return null
    taken.add(at)
    return made[at].by
  })
}

/** The same of a part made before made.json was kept: from the sample of its faces, or null where that cannot be relied on. */
export function sampledMakers(faces, { provenance, angles, tree, bodies }) {
  const list = provenance?.list
  if (!list?.length || !tree?.features || bodies !== 1) return null
  const agree = list.filter((f) => faces[f.index]?.kind === f.kind)
  if (new Set(list.map((f) => f.index)).size !== list.length || agree.length < (1 - STRAY) * list.length) return null
  // The flat faces the angle check placed: each on its plane.
  for (const e of angles?.elements ?? [])
    if (e.kind === 'plane')
      for (const { index } of e.faceList ?? []) {
        const f = faces[index]
        if (!f || Math.abs(dot(e.dir, f.way)) < 0.999 || Math.abs(dot(e.dir, f.at) - dot(e.dir, e.at)) > 0.05) return null
      }
  const ids = new Map(tree.features.map((f) => [f.name, f.id]))
  const by = faces.map(() => null)
  for (const f of agree) by[f.index] = ids.get(f.feature) ?? null
  return by
}

/** What there is beside a finished part to say it by: a name and a print for the stamp of faces.bin. */
export function makersStamp(dir) {
  for (const name of [MADE_FILE, 'provenance.json']) {
    const s = fs.statSync(path.join(dir, name), { throwIfNoEntry: false })
    if (s) return `${name} ${s.size} ${s.mtimeMs}`
  }
  return ''
}

/** Each STEP face's feature from what is kept in the part's folder: { by, all }, all false where only a sample of the faces was kept; by null where nothing says. */
export function makersOf(dir, faces) {
  const made = readJson(path.join(dir, MADE_FILE))
  if (Array.isArray(made)) return { by: matchMakers(faces, made), all: true }
  const get = (name) => readJson(path.join(dir, name))
  return { by: sampledMakers(faces, { provenance: get('provenance.json'), angles: get('angles.json'), tree: get('model.json'), bodies: get('result.json')?.bodyCheck?.length }), all: false }
}

/** What a feature is made from, of those that need not have a face of their own on the part: its sketches, the curves that lead it, and the surfaces a split cuts with. */
export function madeFrom(f) {
  const id = (x) => Math.floor(Number(typeof x === 'object' && x ? x.id : x))
  const led = {
    sweep: () => [f.profile, f.path, ...(f.sections ?? []), ...(f.guides ?? [])],
    loft: () => f.guides ?? [],
    pattern: () => (f.mode === 'curve' ? [f.path] : []),
    split: () => f.tools ?? [],
    splitFace: () => [f.sheet],
    curve: () => [f.source?.sketchId, f.source?.curve],
  }
  return [f.sketchId, ...(f.sketches ?? []), ...(led[f.kind]?.() ?? [])].map(id).filter((n) => Number.isInteger(n) && n > 0)
}

/** The tree with each feature's from (madeFrom), where the part was made before the tree kept it: from cad-tree.json. */
export function withFrom(tree, dir) {
  if (!tree?.features || tree.features.some((f) => f.from)) return tree
  const full = new Map((readJson(path.join(dir, 'cad-tree.json'))?.features ?? []).map((f) => [f.id, madeFrom(f)]))
  return { ...tree, features: tree.features.map((f) => (full.get(f.id)?.length ? { ...f, from: full.get(f.id) } : f)) }
}
