// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's heavy parts in a worker thread (as cloudwork.js does for the
// modelling run's clouds): reading the scans, playing the steps, a selection
// or a box over every point. On the service's own thread a 20-million-point
// scan held every request for seconds. Results come back as typed arrays
// handed over, not copied.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { beforePoints, importScans, readState, replay, resultFile, samplePoints, pointsInBox, previewSelection, writeResultPly } from './clean.js'
import { markersPlaced } from './markerfile.js'
import { readCloud } from './store.js'
import { MARKER_FORMATS, writeCloudAs, writeMarkersAs } from './files.js'
import { cleanedMarkers } from './markersout.js'
import { analyseDots, analysePieces, analysePlanes, checkCloud } from './analyse.js'
import { alignAuto, alignFine, alignMarkers, alignPairs, alignPicked, alignShape, scanGaps } from './align.js'
import { lookItems, prepareForAi, renderForAi } from './aiclean.js'
import { classifyHoles } from './holeclass.js'
import { snapAt } from './snap.js'
import { cleanForRun } from './beforerun.js'
import { keptTriangles } from './kept.js'
import { despikeStl } from './spikes.js'
import { remeshStl } from './remesh.js'
import { evenFlatStl } from './capflat.js'
import { verticesWithin } from './smoothplaces.js'
import { textureOfJob } from './texture.js'
import { framesTextureOfJob } from '../capture/frametexture.js'
import { selfCheck } from './selfcheck.js'
import { placeAndRead } from './addedread.js'
import { cardWords, openCard } from './card.js'
import { cardHostNow } from './cardhost.js'
import { makePicture } from '../listpicture.js'

const buffersOf = (o) => Object.values(o).filter((v) => ArrayBuffer.isView(v)).map((v) => v.buffer)

const TASKS = {
  forRun: (args, log) => ({ result: cleanForRun(args, log) }),
  before: ({ jobDir, scans, max }) => {
    const r = beforePoints(jobDir, scans, max)
    return { result: r, transfer: buffersOf(r) }
  },
  snap: ({ jobDir, point }) => ({ result: snapAt(readCloud(resultFile(jobDir)), point, { listed: markersPlaced(jobDir, readState(jobDir).scans).map((m) => m.centre) }) }),
  kept: ({ jobDir }) => ({ result: keptTriangles(jobDir) }),
  despike: ({ from, to }) => ({ result: despikeStl(from, to) }),
  // The flat face a cut is closed with, without triangles of no area (STUDIO.md W69).
  evenFlat: ({ from, to, plane }) => ({ result: evenFlatStl(from, to, plane) }),
  // The vertices a stroke of the Smooth brush covers (CLEANUP.md K18).
  within: ({ file, spheres }) => {
    const vertices = verticesWithin(file, spheres)
    return { result: vertices, transfer: [vertices.buffer] }
  },
  remesh: ({ from, to, size }) => ({ result: remeshStl(from, to, { size }) }),
  // The scans' texture onto the mesh written (CLEANUP.md K63): its UVs and its picture, or null where none has one;
  // else one made from the colour pictures of the project the scan was taken from.
  texture: async ({ jobDir, stl, brightness, contrast }, log) => {
    const r = textureOfJob(jobDir, stl, { brightness, contrast, log }) ?? (await framesTextureOfJob(jobDir, stl, { brightness, contrast, log }))
    return { result: r, transfer: r ? [r.uv.buffer, r.png.buffer, r.view.png.buffer] : [] }
  },
  holeClasses: ({ jobDir, holes, fillUnder }) => ({ result: classifyHoles(readCloud(resultFile(jobDir)), holes, { fillUnder }) }),
  import: ({ jobDir, files, units }, log) => ({ result: importScans(jobDir, files, { units, log }) }),
  replay: ({ jobDir, state, from, ply }, log) => ({ result: replay(jobDir, state, { log, from, ply }) }),
  sample: ({ jobDir, max }) => {
    const r = samplePoints(jobDir, max)
    delete r.header
    return { result: r, transfer: buffersOf(r) }
  },
  box: ({ jobDir, box, max }) => {
    const r = pointsInBox(jobDir, box, max)
    return { result: r, transfer: buffersOf(r) }
  },
  select: ({ jobDir, selection, first, box }) => {
    const r = previewSelection(jobDir, selection, first, box)
    return { result: r, transfer: [r.first.buffer] }
  },
  ply: ({ jobDir, file }) => ({ result: writeResultPly(jobDir, file) }),
  // The cloud in another format; or its markers, as a P3 or an .mkf (CLEANUP.md K62): how many, none written for none.
  cloudAs: ({ jobDir, file, format }) => {
    if (MARKER_FORMATS.includes(format)) {
      const markers = cleanedMarkers(jobDir)
      return { result: markers.length ? writeMarkersAs(file, markers, format) : 0 }
    }
    writeCloudAs(file, readCloud(resultFile(jobDir)), format)
    return { result: true }
  },
  pieces: ({ jobDir, first, box }) => {
    const r = analysePieces(jobDir, { first, box })
    return { result: r, transfer: [r.first.buffer] }
  },
  dots: ({ jobDir, sizes, find, listed }) => ({ result: analyseDots(jobDir, { sizes, find, listed }) }),
  planes: ({ jobDir }) => ({ result: analysePlanes(jobDir) }),
  check: ({ jobDir }) => ({ result: checkCloud(jobDir) }),
  selfCheck: ({ jobDir, state }, log) => ({ result: selfCheck(jobDir, state, { log }) }),
  alignAuto: ({ jobDir, state, which }, log) => ({ result: alignAuto(jobDir, state, { which, log }) }),
  alignPairs: ({ jobDir, state, move, pairs, fine }) => ({ result: alignPairs(jobDir, state, { move, pairs, fine }) }),
  alignPicked: ({ jobDir, state, move, onto, from, to, fine }) => ({ result: alignPicked(jobDir, state, { move, onto, from, to, fine }) }),
  alignMarkers: ({ jobDir, state, sizes, which }, log) => ({ result: alignMarkers(jobDir, state, { sizes, which, log }) }),
  alignFine: ({ jobDir, state, move, onto }) => ({ result: alignFine(jobDir, state, { move, onto }) }),
  // A scan added to a part already built (ROADMAP.md B8).
  addScan: (args, log) => ({ result: placeAndRead(args, log) }),
  alignShape: ({ jobDir, state, move, onto }) => ({ result: alignShape(jobDir, state, { move, onto }) }),
  aiPrepare: ({ jobDir, closeups }) => ({ result: prepareForAi(jobDir, { closeups }) }),
  aiRender: ({ jobDir, focus }) => ({ result: renderForAi(jobDir, focus) }),
  listPicture: ({ jobDir }) => ({ result: makePicture(jobDir) }),
  aiLook: ({ jobDir, state }) => ({ result: lookItems(jobDir, state) }),
  gaps: ({ jobDir, state, first, box }) => {
    const r = scanGaps(jobDir, state, { first, box })
    return { result: r, transfer: [r.values.buffer] }
  },
}

/** One task in a worker of its own; its log lines passed on as they come. Cancelling stops the worker. */
export function apart(task, args, { log = () => {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
    // The graphics card's page, where the service has one: the task's worker asks it for its searches.
    const host = cardHostNow()
    const w = new Worker(new URL(import.meta.url), { workerData: { cleanTask: task, args, card: Boolean(host) } })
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
    w.once('exit', (code) => settle(reject, new Error(`The cleanup worker stopped before it finished (exit ${code})`)))
  })
}

if (!isMainThread && workerData?.cleanTask) {
  if (workerData.card) openCard((card) => parentPort.postMessage({ card }))
  const log = (line) => parentPort.postMessage({ log: line })
  // A task answers at once, or (reading a project's frames, K63) when its promise settles.
  Promise.resolve()
    .then(() => TASKS[workerData.cleanTask](workerData.args, log))
    .then(({ result, transfer }) => {
      const words = cardWords()
      if (words) log(words)
      parentPort.postMessage({ result }, [...new Set(transfer ?? [])])
    })
    .catch((err) => parentPort.postMessage({ error: err.message, code: err.code }))
}
