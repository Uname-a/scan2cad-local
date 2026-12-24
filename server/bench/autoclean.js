// SPDX-License-Identifier: AGPL-3.0-only
// The one click measured (CLEANUP.md K74): a scan cleaned as an unattended
// cleanup is (runClean with a preset, nothing asked), then each of its
// points scored kept or gone against what should have been kept: the labels
// of a made-up scene (rawclouds.js), or a hand-cleaned copy of a real scan
// (the mesh a scanner's program made after its owner cleaned it).
// - kept: a point of the cleaned cloud lies within half a spacing of it.
//   Points the steps make up (a marker dot's place filled) are not counted
//   as kept or gone of anything but the dots, so the dots are not scored.
// - the pass marks (proposed in K74): the item kept whole, 99.5 % of its
//   points; of what is not the item, 98 % gone.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runClean } from '../src/cloud/cleanjobs.js'
import { resultFile } from '../src/cloud/clean.js'
import { readCloud } from '../src/cloud/store.js'
import { BUILT_IN } from '../src/cloud/cleanpresets.js'
import { writeCloudPly, rawCloud, blockScene, LABEL } from './rawclouds.js'
import { box, cyl, diff, union } from './shapes.js'

export const PASS = { kept: 0.995, gone: 0.98 }

/** A grid of points for nearest-within lookups. */
export function gridOf(P, count, cell) {
  const map = new Map()
  const k = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`
  for (let i = 0; i < count; i++) {
    const key = k(P[3 * i], P[3 * i + 1], P[3 * i + 2])
    let a = map.get(key)
    if (!a) map.set(key, (a = []))
    a.push(i)
  }
  /** The distance to the nearest point within `reach` cells, or Infinity. */
  const nearest = (x, y, z, reach = 1) => {
    const gx = Math.floor(x / cell)
    const gy = Math.floor(y / cell)
    const gz = Math.floor(z / cell)
    let best = Infinity
    for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) for (let dz = -reach; dz <= reach; dz++) {
      const a = map.get(`${gx + dx},${gy + dy},${gz + dz}`)
      if (a) for (const j of a) {
        const d = (P[3 * j] - x) ** 2 + (P[3 * j + 1] - y) ** 2 + (P[3 * j + 2] - z) ** 2
        if (d < best) best = d
      }
    }
    return Math.sqrt(best)
  }
  return { nearest }
}

/** Of each original point, whether the cleaned cloud kept it: a Uint8Array. */
export function keptOf(raw, cleaned, spacing) {
  const g = gridOf(cleaned.positions, cleaned.count, spacing)
  const kept = new Uint8Array(raw.count)
  const P = raw.positions
  for (let i = 0; i < raw.count; i++) kept[i] = g.nearest(P[3 * i], P[3 * i + 1], P[3 * i + 2]) <= spacing / 2 ? 1 : 0
  return kept
}

/**
 * A scan cleaned as the one click does, unattended, in a folder of its own: { cleaned (the cloud), log, ms }. preset:
 * a built-in preset's id (standard by default).
 */
export async function oneClick(file, { preset = 'standard', keep = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-auto-'))
  try {
    fs.mkdirSync(path.join(dir, 'input'))
    fs.mkdirSync(path.join(dir, 'out'))
    fs.copyFileSync(file, path.join(dir, 'input', path.basename(file)))
    const log = []
    const t = Date.now()
    // A built-in preset's id, or a preset itself (a trial of one setting changed).
    const p = typeof preset === 'string' ? BUILT_IN.find((b) => b.id === preset) : preset
    if (!p) throw new Error(`No built-in preset ${preset}`)
    // The cloud's side: the mesh, made on the engine, is measured by bench/revo.mjs (K46).
    await runClean({ dir, name: 'auto', cleanPreset: { ...p, mesh: false } }, { log: (l) => log.push(l), stage: () => {} })
    return { cleaned: readCloud(resultFile(dir)), log, ms: Date.now() - t, dir: keep ? dir : null }
  } finally {
    if (!keep) fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Of a labelled scene, each label's points and the share kept: { label: { n, kept } }. */
export function sharesByLabel(raw, kept) {
  const names = Object.fromEntries(Object.entries(LABEL).map(([k, v]) => [v, k]))
  const by = {}
  for (let i = 0; i < raw.count; i++) {
    const l = names[raw.labels[i]]
    by[l] ??= { n: 0, kept: 0 }
    by[l].n++
    by[l].kept += kept[i]
  }
  for (const v of Object.values(by)) v.kept = v.n ? +(v.kept / v.n).toFixed(4) : null
  return by
}

/**
 * A scene's two figures from its labels: the part kept, the rest gone. Marker dots are not scored, nor the part within a
 * millimetre of a dot's ring: the dots step takes a ring past the dot and fills the place with points of its own
 * (CLEANUP.md K3), which a point of the original need not lie within half a spacing of.
 */
export function sceneScore(raw, kept) {
  const dots = raw.truth?.markers ?? []
  const nearDot = (i) => dots.some((m) => {
    const p = [raw.positions[3 * i] - m.centre[0], raw.positions[3 * i + 1] - m.centre[1], raw.positions[3 * i + 2] - m.centre[2]]
    const along = p[0] * m.normal[0] + p[1] * m.normal[1] + p[2] * m.normal[2]
    return Math.abs(along) < 1 && Math.hypot(p[0] - along * m.normal[0], p[1] - along * m.normal[1], p[2] - along * m.normal[2]) <= m.outer / 2 + 1
  })
  let part = 0
  let partKept = 0
  let junk = 0
  let junkGone = 0
  for (let i = 0; i < raw.count; i++) {
    const l = raw.labels[i]
    if (l === LABEL.marker) continue
    if (l === LABEL.part) {
      if (dots.length && nearDot(i)) continue
      part++
      partKept += kept[i]
    } else {
      junk++
      junkGone += 1 - kept[i]
    }
  }
  return { kept: part ? +(partKept / part).toFixed(4) : null, gone: junk ? +(junkGone / junk).toFixed(4) : null }
}

/**
 * A real scan against its hand-cleaned copy (a mesh's vertices): the points within `near` mm of it are the item's, those
 * past `far` mm what was cleaned away; between, not scored. { kept, gone, item, away }.
 */
export function referenceScore(raw, kept, reference, { near = 1, far = 3 } = {}) {
  const g = gridOf(reference.positions, reference.count, 1)
  const reach = Math.ceil(far)
  let item = 0
  let itemKept = 0
  let away = 0
  let awayGone = 0
  const P = raw.positions
  for (let i = 0; i < raw.count; i++) {
    const d = g.nearest(P[3 * i], P[3 * i + 1], P[3 * i + 2], reach)
    if (d <= near) {
      item++
      itemKept += kept[i]
    } else if (d > far) {
      away++
      awayGone += 1 - kept[i]
    }
  }
  return { kept: item ? +(itemKept / item).toFixed(4) : null, gone: away ? +(awayGone / away).toFixed(4) : null, item, away }
}

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9), cyl('z', [45, 15, 0], 3, -1, 9))
const bracket = union(box([0, 0, 0], [40, 30, 4]), box([0, 0, 0], [4, 30, 30]))
const boss = union(box([-20, -15, 0], [20, 15, 6]), cyl('z', [0, 0, 0], 8, 0, 20))

/** The made-up scenes, each a raw cloud as a scanner leaves it, every point labelled. */
export const SCENES = {
  'plate on a table, specks, dots, a doubled patch': () => rawCloud(plate, { spacing: 0.5, seed: 11, table: 'table', specks: 8, markers: [{ d: 6, n: 3 }], doubled: { share: 0.05, offset: 0.3 } }),
  'bracket on a turntable, a clamp against it': () => rawCloud(bracket, { spacing: 0.5, seed: 12, table: 'turntable', clamp: true, specks: 4 }),
  'boss on a table, nothing else': () => rawCloud(boss, { spacing: 0.5, seed: 13, table: 'table' }),
  'plate among marker blocks': () => blockScene(plate, { spacing: 0.5, seed: 14 }),
}

/** The part in each scene, by the scene's name: its true shape. */
export const SCENE_PARTS = Object.fromEntries(Object.keys(SCENES).map((n) => [n, n.startsWith('plate') ? plate : n.startsWith('bracket') ? bracket : boss]))

/** A scene written as a PLY with normals and colours, for the one click to read as a scanner's file. */
export function writeScene(file, cloud) {
  writeCloudPly(file, cloud, { withNormals: true })
}
