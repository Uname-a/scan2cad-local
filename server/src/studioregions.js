// SPDX-License-Identifier: AGPL-3.0-only
// The scan's regions as made and corrected in Studio (PARITY.md X4, X5), kept
// beside the part: which region each triangle is of, and what each region is.
// What is changed in a session is a draft, which "Update the part" makes the
// part's and Discard drops; a session picked up again finds it. The window does
// the work (public/studio/regionwork.js); this only keeps what it says, and
// gives a run those a person corrected (handfaces.js reads them).

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'

export const REGIONS_FILE = 'studio-regions.json'
export const REGIONS_DRAFT = 'studio-regions.draft.json'
/** Regions kept at most, and the labels' size, bytes as sent: some four million triangles. */
const MOST_REGIONS = 20000
export const MOST_BYTES = 40e6

const bad = (message) => Object.assign(new Error(message), { code: 'bad' })
const read = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The regions as they stand: the draft, else the part's own; null where there are none. */
export const readStudioRegions = (dir) => read(path.join(dir, REGIONS_DRAFT)) ?? read(path.join(dir, REGIONS_FILE))
/** The part's own, as last kept. */
export const keptRegions = (dir) => read(path.join(dir, REGIONS_FILE))
export const hasDraft = (dir) => fs.existsSync(path.join(dir, REGIONS_DRAFT))

/**
 * What the window sends, checked: { key (the mesh they are of), how, next, regions: [{ id, own, kind, was, name }],
 * labels (gzip of an Int32 a triangle, base64), and of a mesh edited in Studio order, which tells its triangles' order, and
 * middles, where each lies (packed the same way, hundredths of a mm, the scan file's axes); corrected: what those corrected by hand are, in the scan file's own axes, mm: { mmPerUnit, stretch } as it was read,
 * fit: { withinT, T } of the part they were corrected on }.
 */
export function checkRegions(doc) {
  if (!doc || typeof doc.key !== 'string' || typeof doc.labels !== 'string' || !Array.isArray(doc.regions)) throw bad('The regions are { key, how, next, regions, labels, corrected }.')
  if (doc.regions.length > MOST_REGIONS) throw bad(`More than ${MOST_REGIONS} regions are not kept.`)
  if (doc.regions.some((r) => !Number.isInteger(r?.id) || r.id < 1)) throw bad('Each region has a number of its own, from 1 up.')
  if (doc.corrected !== undefined && !Array.isArray(doc.corrected)) throw bad('"corrected" is a list of regions.')
  if (doc.middles !== undefined && (typeof doc.middles !== 'string' || typeof doc.order !== 'string')) throw bad('"middles" is text, and comes with "order".')
  const { key, order, middles, how = {}, next = 1, regions, labels, corrected = [], mm, fit } = doc
  return { version: 1, key, ...(middles ? { order, middles } : {}), how, next, regions, labels, corrected, ...(mm ? { mm } : {}), ...(fit ? { fit } : {}) }
}

export function writeDraft(dir, doc) {
  writeFileAtomic(path.join(dir, REGIONS_DRAFT), JSON.stringify(checkRegions(doc)))
}
/** The draft made the part's own; whether there was one. */
export function keepDraft(dir) {
  if (!hasDraft(dir)) return false
  fs.renameSync(path.join(dir, REGIONS_DRAFT), path.join(dir, REGIONS_FILE))
  return true
}
export function dropDraft(dir) {
  fs.rmSync(path.join(dir, REGIONS_DRAFT), { force: true })
}
