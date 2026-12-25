// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's heavy parts in a worker thread (as cloudwork.js does for the
// modelling run's clouds): reading the scans, playing the steps, a selection
// or a box over every point. On the service's own thread a 20-million-point
// scan held every request for seconds. Results come back as typed arrays
// handed over, not copied.

import fs from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { pickMesh } from '../../public/mesh/meshpick.js'
import { stlPositions } from './triangles.js'
import { beforePoints, importScans, playedPoints, readState, replay, resultFile, samplePoints, pointsInBox, previewSelection, writePly, writeResultPly } from './clean.js'
import { markersListed, markersPlaced } from './markerfile.js'
import { readCloud } from './store.js'
import { MARKER_FORMATS, writeCloudAs, writeMarkersAs, writeMeshAs } from './files.js'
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
import { dropFoldsStl } from './folds.js'
import { ontoShapeStl } from './ontoshape.js'
import { withOtherSide } from './otherside.js'
import { bodyStep } from './bodystep.js'
import { verticesWithin } from './smoothplaces.js'
import { textureOfJob } from './texture.js'
import { framesTextureOfJob } from '../capture/frametexture.js'
import { selfCheck } from './selfcheck.js'
import { standing } from './findings.js'
import { onlyScanned } from './onlyscanned.js'
import { meshMoved, pointsMoved } from './moved.js'
import { sliceOf } from './slice.js'
import { writeSelected, writeSplit } from './splitoff.js'
import { placeAndRead } from './addedread.js'
import { scanAgainFrom } from '../scanagain.js'
import { seenFrom } from '../capture/seen.js'
import { planMarkers } from '../capture/planmarkers.js'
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
  // What a kept list of steps leaves of the scans (CLEANUP.md K94).
  keptList: ({ jobDir, state, max }) => {
    const r = playedPoints(jobDir, state, max)
    return { result: r, transfer: buffersOf(r) }
  },
  snap: ({ jobDir, point }) => ({ result: snapAt(readCloud(resultFile(jobDir)), point, { listed: markersPlaced(jobDir, readState(jobDir).scans).map((m) => m.centre) }) }),
  kept: ({ jobDir }) => ({ result: keptTriangles(jobDir) }),
  despike: ({ from, to }) => ({ result: despikeStl(from, to) }),
  // The flat face a cut is closed with, without triangles of no area (STUDIO.md W69).
  evenFlat: ({ from, to, plane }) => ({ result: evenFlatStl(from, to, plane) }),
  // A hollow without the pairs of triangles that lie on each other (CLEANUP.md K90).
  dropFolds: ({ from, to }) => ({ result: dropFoldsStl(from, to) }),
  // The cleaned scan with its other side brought across a mirror plane where it has none (CLEANUP.md K91).
  otherSide: ({ jobDir, planes, file }) => ({ result: withOtherSide(readCloud(resultFile(jobDir)), planes, file, writePly) }),
  // Triangles laid onto the plane or the cylinder that fits them (CLEANUP.md K92).
  onto: ({ from, to, selection, shape }) => ({ result: ontoShapeStl(from, to, selection, shape) }),
  // A body to cut away or join, as the engine takes one (CLEANUP.md K90).
  bodyStep: async ({ from, to, shift }) => ({ result: await bodyStep(from, to, shift) }),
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
  holeClasses: ({ jobDir, holes, fillUnder }) => ({ result: classifyHoles(readCloud(resultFile(jobDir)), holes, { fillUnder, listed: markersListed(jobDir, readState(jobDir).scans) }) }),
  import: ({ jobDir, files, ks, units }, log) => ({ result: importScans(jobDir, files, { units, ks, log }) }),
  replay: ({ jobDir, state, from, ply }, log, tell) => ({ result: replay(jobDir, state, { log, from, ply, ...tell }) }),
  // The mesh without what was made up, for the part modelled from it (CLEANUP.md K48).
  onlyScanned: (args) => ({ result: onlyScanned(args) }),
  // What the cleaned scan says of the places the one click was unsure of (CLEANUP.md K81).
  standing: ({ jobDir, state }) => ({ result: standing(jobDir, state) }),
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
  // How many corners an STL has, those at one place joined (meshing.js, STUDIO.md W76).
  corners: ({ stl }) => ({ result: pickMesh(stlPositions(fs.readFileSync(stl))).corners.count }),
  // The mesh written in a format that has a place for its colours (files.js writeMeshAs, CLEANUP.md K48, K53, K63).
  meshAs: ({ jobDir, stl, file, format, madeUp, reach, texture }) => ({ result: writeMeshAs(stl, file, format, { madeUp, colours: { cloud: readCloud(resultFile(jobDir), { only: ['positions', 'colors'] }), reach }, texture }) }),
  pieces: ({ jobDir, first, box }) => {
    const r = analysePieces(jobDir, { first, box })
    return { result: r, transfer: [r.first.buffer] }
  },
  dots: ({ jobDir, sizes, find, listed }) => ({ result: analyseDots(jobDir, { sizes, find, listed }) }),
  planes: ({ jobDir }) => ({ result: analysePlanes(jobDir) }),
  check: ({ jobDir }) => ({ result: checkCloud(jobDir) }),
  splitOff: ({ jobDir, ...split }) => ({ result: writeSplit(jobDir, split) }),
  writeSelected: ({ jobDir, selection, file }) => ({ result: writeSelected(jobDir, selection, file) }),
  checkScan: ({ jobDir, scan }) => ({ result: checkCloud(jobDir, scan) }),
  selfCheck: ({ jobDir, state }, log) => ({ result: selfCheck(jobDir, state, { log }) }),
  alignAuto: ({ jobDir, state, which }, log) => ({ result: alignAuto(jobDir, state, { which, log }) }),
  alignPairs: ({ jobDir, state, move, pairs, fine }) => ({ result: alignPairs(jobDir, state, { move, pairs, fine }) }),
  alignPicked: ({ jobDir, state, move, onto, from, to, fine }) => ({ result: alignPicked(jobDir, state, { move, onto, from, to, fine }) }),
  alignMarkers: ({ jobDir, state, sizes, which }, log) => ({ result: alignMarkers(jobDir, state, { sizes, which, log }) }),
  alignFine: ({ jobDir, state, move, onto }) => ({ result: alignFine(jobDir, state, { move, onto }) }),
  // A scan added to a part already built (ROADMAP.md B8).
  addScan: (args, log) => ({ result: placeAndRead(args, log) }),
  // Where a part and its scan part company for want of scan (CAPTURE.md Y91).
  scanAgain: (args) => ({ result: scanAgainFrom(args) }),
  // What a scan a scanner's program just made still lacks, and the faces of its CAD part it saw (CAPTURE.md Y42, Y78).
  scanSeen: (args) => ({ result: seenFrom(args) }),
  // Where the markers go on a part to be scanned (CAPTURE.md Y95).
  planMarkers: (args) => ({ result: planMarkers(args) }),
  alignShape: ({ jobDir, state, move, onto }) => ({ result: alignShape(jobDir, state, { move, onto }) }),
  aiPrepare: ({ jobDir, closeups }) => ({ result: prepareForAi(jobDir, { closeups }) }),
  aiRender: ({ jobDir, focus }) => ({ result: renderForAi(jobDir, focus) }),
  listPicture: ({ jobDir }) => ({ result: makePicture(jobDir) }),
  aiLook: ({ jobDir, state }) => ({ result: lookItems(jobDir, state) }),
  // How far the points, or the mesh's triangles, moved (moved.js, K84).
  moved: ({ jobDir, state, stl, first, box }) => {
    const r = stl ? meshMoved(jobDir, state, stl) : pointsMoved(jobDir, state, { first, box })
    return { result: r, transfer: [r.values.buffer] }
  },
  // The slab at the cutting plane, laid flat (slice.js, K87).
  slice: ({ jobDir, ...at }) => {
    const r = sliceOf(jobDir, at)
    return { result: r, transfer: [r.flat.buffer, r.scan.buffer] }
  },
  gaps: ({ jobDir, state, first, box }) => {
    const r = scanGaps(jobDir, state, { first, box })
    return { result: r, transfer: [r.values.buffer] }
  },
}

const MINUTE = 60_000

/**
 * How long one step, or one look at the cloud, may take without a word of having got further, ms: ten minutes, and three
 * more for each million points. On a Revo scan of 2.2 million, the computer busy with other work, the longest steps took
 * about three minutes (marker dots 189 s, smoothing 166 s): this gives them sixteen, and 20 million points seventy.
 */
export const limitFor = (points) => Math.round((10 + (3 * Math.max(0, Number(points) || 0)) / 1e6) * MINUTE)

/** Why something was given up: 'stopped' (the person stopped it), 'slow' (past its time) or 'cancelled' (no longer wanted). */
export function givenUp(why, limit = 0) {
  const m = Math.max(1, Math.round(limit / MINUTE))
  const words = {
    stopped: 'Stopped. The cleanup is as it was before.',
    slow: `Stopped: it had run ${m === 1 ? 'a minute' : `${m} minutes`} without getting further. The cleanup is as it was before. Thin the points first (Simplify), or ask for a smaller distance.`,
  }
  return Object.assign(new Error(words[why] ?? 'Cancelled'), { code: words[why] ? why : 'cancelled', ...(words[why] ? { status: 409 } : {}) })
}

/** What a worker and its asker agree on where its files are written whole or not at all (apart's whole). */
const [OPEN, WRITING, GIVEN_UP] = [0, 1, 2]

/**
 * One task in a worker of its own; its log lines passed on as they come. Cancelling stops the worker: the error is the
 * signal's reason where that is one of the app's (it has a code). limit: ms without a word from it (a log line, a step
 * played) past which it is stopped too, code 'slow'. whole: once it writes its result it is no longer stopped, for the
 * files to be all of one playing (a cleanup's points and its list of steps).
 */
export function apart(task, args, { log = () => {}, signal, limit = 0, whole = false } = {}) {
  return new Promise((resolve, reject) => {
    const why = () => (signal.reason?.code && typeof signal.reason.code === 'string' ? signal.reason : givenUp())
    if (signal?.aborted) return reject(why())
    const gate = whole ? new Int32Array(new SharedArrayBuffer(4)) : null
    // The graphics card's page, where the service has one: the task's worker asks it for its searches.
    const host = cardHostNow()
    const w = new Worker(new URL(import.meta.url), { workerData: { cleanTask: task, args, card: Boolean(host), gate } })
    let settled = false
    let timer = null
    const settle = (fn, v) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      host?.drop(w)
      fn(v)
    }
    const giveUp = (err) => {
      // Its result being written: a moment more, and it is done.
      if (gate && Atomics.compareExchange(gate, 0, OPEN, GIVEN_UP) === WRITING) return
      w.terminate()
      settle(reject, err)
    }
    const onAbort = () => giveUp(why())
    signal?.addEventListener('abort', onAbort, { once: true })
    const further = () => {
      if (!limit || settled) return
      clearTimeout(timer)
      timer = setTimeout(() => giveUp(givenUp('slow', limit)), limit)
    }
    further()
    w.on('message', (m) => {
      further()
      if (m.further) return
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
  const { gate } = workerData
  const tell = {
    // A step played: the time it may take begins again.
    further: () => parentPort.postMessage({ further: true }),
    // Its files are written from here on: given up already, it writes none.
    writing: () => {
      if (gate && Atomics.compareExchange(gate, 0, OPEN, WRITING) === GIVEN_UP) throw givenUp()
    },
  }
  // A task answers at once, or (reading a project's frames, K63) when its promise settles.
  Promise.resolve()
    .then(() => TASKS[workerData.cleanTask](workerData.args, log, tell))
    .then(({ result, transfer }) => {
      const words = cardWords()
      if (words) log(words)
      parentPort.postMessage({ result }, [...new Set(transfer ?? [])])
    })
    .catch((err) => parentPort.postMessage({ error: err.message, code: err.code }))
}
