// SPDX-License-Identifier: AGPL-3.0-only
// The worker of a cleanup's selections (selectsession.js): the cloud's places and scans in memory, and from the first
// Item on its normals, with what the last selections on it came to (selectkept.js), read again when the cloud's file has
// changed.

import fs from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import { needsNormals, previewOn, resultFile } from './clean.js'
import { readCloud } from './store.js'
import { KEEP_BYTES, Kept } from './selectkept.js'

const file = resultFile(workerData.jobDir)
let stamp = null
let cloud = null
let kept = null

function look() {
  const s = fs.statSync(file, { bigint: true })
  const now = `${s.ino} ${s.size} ${s.mtimeNs}`
  if (now === stamp) return
  // The old one let go before the new one is read.
  cloud = kept = stamp = null
  cloud = readCloud(file, { only: ['positions', 'scan'] })
  kept = new Kept(cloud)
  stamp = now
}

/** The normals beside them, 12 bytes a point, where the selection is found by them. */
function lookCloser() {
  if (cloud.normals || !cloud.header.sections.some((s) => s.name === 'normals')) return
  cloud.normals = readCloud(file, { only: ['normals'] }).normals
  kept.bytes += cloud.normals.byteLength
}

parentPort.on('message', ({ prepare, by, selection, first, box }) => {
  try {
    look()
    if (needsNormals(selection)) lookCloser()
    if (prepare) kept.prepare(by)
    const result = prepare ? true : previewOn(cloud, selection, first, box, kept)
    parentPort.postMessage({ result, over: kept.bytes > KEEP_BYTES }, prepare ? [] : [result.first.buffer])
  } catch (err) {
    parentPort.postMessage({ error: err.message, code: err.code })
  }
})
