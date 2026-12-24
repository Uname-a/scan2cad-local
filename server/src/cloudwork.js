// SPDX-License-Identifier: AGPL-3.0-only
// The point cloud's heavy stages in a worker thread: reading it, thinning it
// and estimating its normals (cloudToSplats), closing it round its normals
// (closeCloud) and checking the exported STL (checkStl). Each takes 5 to 25 s
// on a large scan; on the service's own thread — in the desktop app, the
// app's main process — no request was answered meanwhile and the window's
// menus waited. The work and its results are the same as on that thread: the
// points come back as typed arrays handed over, not copied.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { cardWords, openCard } from './cloud/card.js'
import { cardHostNow } from './cloud/cardhost.js'
import { cloudToSplats } from './pointcloud.js'
import { closeCloud, writeMeshStl } from './closecloud.js'
import { checkStl } from './verify.js'
import { scanPoints, stretchScan } from './scanfile.js'
import { measureCalibration } from './calibration.js'

const TASKS = {
  splats: ({ input, outFile, maxPoints }, log) => {
    const r = cloudToSplats(input, outFile, { log, ...(maxPoints ? { maxPoints } : {}) })
    return { result: r, transfer: [r.data.positions.buffer, r.data.normals.buffer, r.data.radii.buffer] }
  },
  // all: every triangle, the side never scanned drawn across too (a cleanup's closed mesh); else the scanned ones.
  close: ({ data, file, all = false, cells }) => {
    const closed = closeCloud(data, cells ? { maxCells: cells } : {})
    writeMeshStl(file, { positions: closed.positions, triangles: all ? closed.triangles : closed.scanned })
    return { result: { triangles: closed.scanned.length / 3, cell: closed.cell, spacing: closed.spacing, inferredArea: closed.inferredArea, openArea: closed.openArea } }
  },
  check: ({ file, toRun }) => ({ result: checkStl(file, toRun) }),
  stretch: ({ src, dst, factors }) => {
    stretchScan(src, dst, factors)
    return { result: true }
  },
  calibrate: ({ file, mmPerUnit, readings }) => ({ result: measureCalibration(scanPoints(file).map((v) => v * mmPerUnit), readings) }),
}

/** One task in a worker of its own; its log lines passed on as they come. Cancelling stops the worker. */
function apart(task, args, { log = () => {}, signal, transfer = [] } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
    // The graphics card's page, where the service has one: closing a large cloud asks it (GPU.md GP17).
    const host = task === 'close' ? cardHostNow() : null
    const w = new Worker(new URL(import.meta.url), { workerData: { cloudTask: task, args, card: Boolean(host) }, transferList: [...new Set(transfer)] })
    let settled = false
    const settle = (fn, v) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      host?.drop(w)
      fn(v)
    }
    const onAbort = () => {
      w.terminate()
      settle(reject, Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    w.on('message', (m) => {
      if (m.card) host?.handle(w, m.card)
      else if (m.log !== undefined) log(m.log)
      else if (m.error !== undefined) settle(reject, Object.assign(new Error(m.error), m.code ? { code: m.code } : {}))
      else settle(resolve, m.result)
    })
    w.once('error', (err) => settle(reject, err))
    w.once('exit', (code) => settle(reject, new Error(`The point-cloud worker stopped before it finished (exit ${code})`)))
  })
}

/** cloudToSplats (pointcloud.js), off the service's thread. */
export const cloudToSplatsApart = (input, outFile, { log, signal, maxPoints } = {}) => apart('splats', { input, outFile, maxPoints }, { log, signal })

/**
 * closeCloud (closecloud.js) written as an STL, off the service's thread:
 * { triangles (a count), cell, spacing, inferredArea }. The cloud's arrays
 * are copied over, so the caller's stay whole.
 */
export const closeCloudApart = (data, file, { log, signal, all = false, cells } = {}) => apart('close', { data, file, all, cells }, { log, signal })

/** checkStl (verify.js), off the service's thread. */
export const checkStlApart = (file, { signal, toRun } = {}) => apart('check', { file, toRun }, { signal })

/** stretchScan (scanfile.js), off the service's thread. */
export const stretchScanApart = (src, dst, factors, { signal } = {}) => apart('stretch', { src, dst, factors }, { signal })

/** The calibration part's scan read (calibration.js measureCalibration), off the service's thread. */
export const calibrateApart = (file, mmPerUnit, readings, { signal } = {}) => apart('calibrate', { file, mmPerUnit, readings }, { signal })

// Run as that worker.
if (!isMainThread && workerData?.cloudTask) {
  if (workerData.card) openCard((card) => parentPort.postMessage({ card }))
  try {
    const { result, transfer } = TASKS[workerData.cloudTask](workerData.args, (line) => parentPort.postMessage({ log: line }))
    const words = cardWords()
    if (words) parentPort.postMessage({ log: words })
    parentPort.postMessage({ result }, [...new Set(transfer ?? [])])
  } catch (err) {
    parentPort.postMessage({ error: err.message, code: err.code })
  }
}
