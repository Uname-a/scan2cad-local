// SPDX-License-Identifier: AGPL-3.0-only
// A selection of the cleaned scan kept by itself (CLEANUP.md K88): made a scan
// of its own in the cleanup, or written out as one, in the same coordinates.
//
// The points stay where they are, and as they are: only whose they are changes.
// So nothing is played again, and a mesh made of them is of them still. The new
// scan is what the selection held when it was split off: a step made before,
// changed after, is played on the scan it was made on and not on this one.

import { addStep, removeStep, resultFile, scanFile, withScans, writePly } from './clean.js'
import { spacingOf } from './grid.js'
import { nextK, takeOut } from './scanlist.js'
import { countSet, checkSelection, selectionMask } from './select.js'
import { pick, readCloud, writeCloud } from './store.js'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const nothing = () => Object.assign(new Error('Nothing is selected.'), { status: 400 })

/**
 * The state with a selection split off as a scan: its steps held to the scans they were made on, one more that takes
 * the selection from those, one undo. Returns { state, scan (its entry, its points still to be written: writeSplit) }.
 */
export function withSplit(state, { selection, name = '', note = '' }) {
  const k = nextK(state)
  if (k > 255) throw Object.assign(new Error('This cleanup has had as many scans as it can.'), { status: 409 })
  const had = state.scans.map((s) => s.k)
  // made: read from no file; name: what a kept list knows it by (clean.js saveList).
  const scan = { k, name: `split-off-${k}`, label: String(name).replace(/\s+/g, ' ').trim().slice(0, 80) || `Split off ${k}`, made: true, format: 'split off a scan', units: 'mm', unitsFrom: 'the cleanup', pose: [...IDENTITY], visible: true, locked: false }
  const next = withScans(state, (s) => {
    const { state: added, step } = addStep(s, { op: 'delete', params: { selection, note }, by: 'person' })
    return { ...added, steps: added.steps.map((x) => (x.id === step.id ? { ...x, scans: had, split: k } : x.scans ? x : { ...x, scans: had })), scans: [...s.scans, scan] }
  })
  return { state: next, scan }
}

/** A step taken out of the list: with the one that split a scan off, that scan, one undo for both. */
export function withoutStep(state, id) {
  const { split } = state.steps.find((s) => s.id === id) ?? {}
  if (split === undefined || state.scans.length < 2 || !state.scans.some((s) => s.k === split)) return removeStep(state, id)
  return withScans(state, (s) => takeOut(removeStep(s, id), split))
}

/**
 * The points of a split written: the scan's own file, and the result with them as that scan's (header: { steps, scans }
 * as the state has them). Returns what the scan's entry lacks, and how many points it took: { entry, removed, count }.
 */
export function writeSplit(jobDir, { selection, k, header }) {
  checkSelection(selection)
  const cloud = readCloud(resultFile(jobDir))
  const mask = selectionMask(selection, cloud)
  const removed = countSet(mask)
  if (!removed) throw nothing()
  if (removed === cloud.count) throw Object.assign(new Error('That is all of the scan: select a part of it.'), { status: 400 })
  const part = pick(cloud, { mask })
  delete part.scan
  const spacing = spacingOf(part.positions, part.count)
  const { bounds } = writeCloud(scanFile(jobDir, k), part, { source: 'split off', shuffled: true })
  if (!cloud.scan) cloud.scan = new Uint8Array(cloud.count)
  for (let i = 0; i < mask.length; i++) if (mask[i]) cloud.scan[i] = k
  writeCloud(resultFile(jobDir), cloud, header)
  return { entry: { count: part.count, bounds, spacing: Number(spacing.toPrecision(4)), colors: Boolean(part.colors), intensity: Boolean(part.intensity), sureness: Boolean(part.scatter), normals: Boolean(part.normals) }, removed, count: cloud.count }
}

/** The selected points of the cleaned scan as a PLY, where they lie. Returns how many. */
export function writeSelected(jobDir, selection, file) {
  checkSelection(selection)
  const cloud = readCloud(resultFile(jobDir))
  const mask = selectionMask(selection, cloud)
  if (!countSet(mask)) throw nothing()
  return writePly(file, pick(cloud, { mask }))
}
