// SPDX-License-Identifier: AGPL-3.0-only
// The service's own readings of the scan, off its thread (AUDIT O11). The
// built-in route reads the scan's points (scan-points.ply) for the part's
// ends, a turned axis, its profile's best angle, the points on each sketch
// and the holes (profile.js, scanholes.js); the scan checks look for a
// doubled skin (scancheck.js); verify measures the sections' points against
// the part's outline (sections.js) and samples the deviation readings
// (provenance.js). Each took from a few hundred milliseconds to seconds on
// the service's own thread — in the desktop app, the app's main process — and
// no request was answered meanwhile. Here they run in a worker thread, on the
// same code, so the results are the same (cloudwork.js does this for the
// point cloud's own stages).
//
// The worker loads those modules itself, when first asked: the service's
// thread never imports them through here, so scancheck.js can call in
// without a cycle.

import fs from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

const cancelled = () => Object.assign(new Error('Cancelled'), { code: 'cancelled' })

/** A worker of its own, answering calls in turn. Kept alive only while a call is out. */
class Apart {
  constructor({ signal } = {}) {
    this.pending = new Map()
    this.next = 0
    this.dead = null
    this.signal = signal
    this.worker = new Worker(new URL(import.meta.url), { workerData: { scanWork: true } })
    this.worker.unref()
    this.worker.on('message', ({ id, result, error }) => {
      const p = this.pending.get(id)
      if (!p) return
      this.pending.delete(id)
      if (!this.pending.size) this.worker.unref()
      if (error !== undefined) p.reject(new Error(error))
      else p.resolve(result)
    })
    this.worker.once('error', (err) => this.#fail(err))
    this.worker.once('exit', (code) => this.#fail(new Error(`The scan worker stopped before it finished (exit ${code})`)))
    this.onAbort = () => this.#fail(cancelled())
    signal?.addEventListener('abort', this.onAbort, { once: true })
  }

  #fail(err) {
    if (this.dead) return
    this.dead = err
    this.signal?.removeEventListener('abort', this.onAbort)
    this.worker.terminate()
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
  }

  /** fn(args) in the worker. */
  call(fn, args = {}) {
    if (this.signal?.aborted) return Promise.reject(cancelled())
    if (this.dead) return Promise.reject(this.dead)
    return new Promise((resolve, reject) => {
      const id = this.next++
      this.pending.set(id, { resolve, reject })
      this.worker.ref()
      this.worker.postMessage({ id, fn, args })
    })
  }

  close() {
    if (this.dead) return
    this.dead = new Error('The scan worker was closed')
    this.signal?.removeEventListener('abort', this.onAbort)
    this.worker.terminate()
    for (const p of this.pending.values()) p.reject(this.dead)
    this.pending.clear()
  }
}

/** One call in a worker of its own, closed after. */
async function once(fn, args, { signal } = {}) {
  const w = new Apart({ signal })
  try {
    return await w.call(fn, args)
  } finally {
    w.close()
  }
}

/**
 * The run's scan points, read once in a worker and kept there for the
 * built-in route's readings (profile.js, scanholes.js), each as there.
 * file: scan-points.ply, or null. Resolves to { read (whether the file was
 * read), count, faceExtents, turnedAxis, profileAngle, axisLevels, overhangs, leanBins, bandSlope, sketchSamples,
 * scanHoles, standing, roundWalls, wallLeans, outlineLeans, thread, close }; cancelling stops the worker and its calls.
 * Close it when done.
 */
export async function openScanApart(file, { signal } = {}) {
  const w = new Apart({ signal })
  try {
    const { read, count } = await w.call('open', { file })
    return {
      read,
      count,
      faceExtents: (bounds, opts) => w.call('faceExtents', { bounds, opts }),
      turnedAxis: (opts) => w.call('turnedAxis', { opts }),
      profileAngle: (turn, lo, hi, opts) => w.call('profileAngle', { turn, lo, hi, opts }),
      axisLevels: (axis, lo, hi, opts, stand) => w.call('axisLevels', { axis, lo, hi, opts, stand }),
      overhangs: (axis, lo, opts) => w.call('overhangs', { axis, lo, opts }),
      leanBins: (axis, lo, hi, opts, stand) => w.call('leanBins', { axis, lo, hi, opts, stand }),
      bandSlope: (axis, lo, hi, opts) => w.call('bandSlope', { axis, lo, hi, opts }),
      sketchSamples: (frame, opts) => w.call('sketchSamples', { frame, opts }),
      scanHoles: (opts) => w.call('scanHoles', { opts }),
      standing: (args) => w.call('standing', args),
      roundWalls: (ends) => w.call('roundWalls', { ends }),
      wallLeans: (axis, walls, opts) => w.call('wallLeans', { axis, walls, opts }),
      outlineLeans: (axis, outlines) => w.call('outlineLeans', { axis, outlines }),
      /** The worker's thread id: not the service's. */
      thread: () => w.call('thread'),
      close: () => w.close(),
    }
  } catch (err) {
    w.close()
    throw err
  }
}

/** Whether a file is a PLY whose points keep how sure each is (a cloud fused from a scanner's frames): its header alone read. */
export function keepsSureness(file) {
  if (!file || !/\.ply$/i.test(file)) return false
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(4096)
    const got = fs.readSync(fd, head, 0, head.length, 0)
    const text = head.subarray(0, got).toString('latin1')
    const end = text.indexOf('end_header')
    const props = text.slice(0, end)
    return end > 0 && /\nproperty \w+ scatter\r?\n/.test(props) && /\nproperty \w+ frames\r?\n/.test(props)
  } catch {
    return false
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/**
 * A fused cloud's sureness (sureness.js, CAPTURE.md Y20), read once in a worker: null where the file keeps none, else
 * surenessOf's { points, onePct, checked, medianMm, p95Mm } with places(limitMm) (unsurePlaces) and close. Close it
 * when done.
 */
export async function openSurenessApart(file, { signal } = {}) {
  if (!keepsSureness(file)) return null
  const w = new Apart({ signal })
  try {
    const sum = await w.call('sureOpen', { file })
    if (!sum) {
      w.close()
      return null
    }
    return { ...sum, places: (limitMm) => w.call('surePlaces', { limitMm }), close: () => w.close() }
  } catch (err) {
    w.close()
    throw err
  }
}

/** doubledSkins(readCloudPly(file), opts) (scancheck.js), off the service's thread; refused when the file cannot be read. */
export const doubledSkinsApart = (file, opts, { signal } = {}) => once('doubledSkins', { file, opts }, { signal })

/** The scan's own scatter inside each box (scanadvice.js localScatter), the points read once off the service's thread: [mm | null]. */
export const localScatterApart = (file, boxes, opts, { signal } = {}) => (boxes.length ? once('localScatter', { file, boxes, opts }, { signal }) : Promise.resolve([]))

/** The loose sheets of scan over the part's surface in an STL (strays.js strayPieces), read off the service's thread. */
export const strayPiecesApart = (file, { signal } = {}) => once('strayPieces', { file }, { signal })

/**
 * Each section's scan points against the part's outline (sections.js
 * signedDistances on chainPolygons), off the service's thread, in one
 * worker for them all: cuts [{ points, part }] → [distances].
 */
export const signedDistancesApart = (cuts, { signal } = {}) => (cuts.length ? once('signedDistances', { cuts }, { signal }) : Promise.resolve([]))

/**
 * The part-side deviation readings (deviation.js readDeviationPly), read off
 * the service's thread and sampled evenly (provenance.js evenSample, up to
 * max): { count (of all the readings), positions, values } of the readings
 * sampled, in order, as read (float32).
 */
export const deviationSampleApart = (file, max, { signal } = {}) => once('deviationSample', { file, max }, { signal })

/**
 * The angle check (angles.js angleCheck) off the service's thread: the
 * elements read against the part-side deviation readings in file (or the
 * pairs alone, file null). opts.scanStl: the scan's own triangles, for the
 * round walls on facets too coarse to read and the flat faces read by their
 * facets' corners (angles.js facetsUnder, cornersUnder).
 */
export const angleCheckApart = (file, elements, opts, { signal } = {}) => once('angleCheck', { file, elements, opts }, { signal })

/**
 * The fin check (fins.js finsOf) off the service's thread: the part's own
 * mesh (stl, as the engine exports it) read for thin patches, against the
 * part-side deviation readings in file (null: none to ask). null where
 * either cannot be read.
 */
export const finsApart = (stl, file, opts, { signal } = {}) => once('fins', { stl, file, opts }, { signal })

/**
 * The points of the scan just opened (ply, as the engine wrote it) worked over for marking (marks.js): kept for the
 * page, and those the marks leave out found: { count, vertices (by number) or null for none }.
 */
export const markPointsApart = (args, { signal } = {}) => once('markPoints', args, { signal })

/** A part tried live measured against the scan (livemeasure.js measureLive), off the service's thread. */
export const measureLiveApart = (args, { signal } = {}) => once('measureLive', args, { signal })

/** One scan of a project put in place of another (studiomesh.js): the edited mesh taken out of it, and put in. */
export const partMeshApart = (args, { signal } = {}) => once('partMesh', args, { signal })
export const joinMeshApart = (args, { signal } = {}) => once('joinMesh', args, { signal })

/** The prepared scan's triangles for the sketch editor (scanmesh.js writeScanMesh), off the service's thread. */
export const scanMeshApart = (args, { signal } = {}) => once('scanMesh', args, { signal })

/** Which of a STEP's faces each point lies on (facesunder.js facesUnder), off the service's thread: { list, face, off }. */
export const facesUnderApart = (points, file, { signal } = {}) => once('facesUnder', { points, file }, { signal })

/** A STEP file's faces read into a file (stepfaces.js writeStepFaces), off the service's thread. */
export const stepFacesApart = (args, { signal } = {}) => once('stepFaces', args, { signal })

/** A STEP written again with what was chosen in it (stepchosen.js writeChosenStep), off the service's thread. */
export const stepChosenApart = (args, { signal } = {}) => once('stepChosen', args, { signal })
/** A part's own shape read off its STEP, or with rays its thickness along them (bodyshape.js bodyShapeOf), off the service's thread. */
export const bodyShapeApart = (args, { signal } = {}) => once('bodyShape', args, { signal })

/** A part's STEP read for its drawing (drawread.js readDrawing), off the service's thread. */
export const drawReadApart = (args, { signal } = {}) => once('drawRead', args, { signal })

/** A sliced job's picture (jobpicture.js pictureOf), off the service's thread: null where it cannot be drawn. */
export const jobPictureApart = (gcode, out, bed, { signal } = {}) => once('jobPicture', { gcode, out, bed }, { signal })

/** A part and its readings packed for the copy to send (copymesh.js copyMesh), off the service's thread. */
export const copyMeshApart = (args, { signal } = {}) => once('copyMesh', args, { signal })

/** What the page is given to mark (marks.js markView), off the service's thread: bytes, or null. */
export const markViewApart = (dir, frame, { signal } = {}) => once('markView', { dir, frame }, { signal })

/** A scan not yet run read for a look (look.js readLook), off the service's thread: its facts, its shape kept beside them. */
export const lookApart = (args, { signal } = {}) => once('look', args, { signal })

/** The parts a scan holds (partsplit.js readParts), and those wanted written out each by itself (splitScan), off the service's thread. */
export const partsApart = (args, { signal } = {}) => once('parts', args, { signal })
export const splitApart = (args, { signal } = {}) => once('split', args, { signal })

/**
 * What the page is given to mark on a scan not yet run (look.js): the points of the file itself, kept as a run keeps
 * its own (marks.js writeMarkPoints), then as markView gives them in the look's frame. Bytes, or null.
 */
export const lookMarkViewApart = (dir, file, frame, { signal } = {}) => once('lookMarkView', { dir, file, frame }, { signal })

/**
 * The share of the scan within each band, from the scan-side deviation
 * readings (deviation-scan.ply): { measured, within: { [band]: percent } }.
 */
export const bandSharesApart = (file, bands, { signal } = {}) => once('bandShares', { file, bands }, { signal })

/** What was asked to be measured on a finished check, read off its scan (measured.js measureItems): { points, faces, sizes }. */
export const measureItemsApart = (args, { signal } = {}) => once('measureItems', args, { signal })
/** What faces picked are, for an item made of them (measured.js pickedFaces); the CAD part under a click (pointUnder); a list on another STEP of the part (itemsOn). */
export const pickedFacesApart = (args, { signal } = {}) => once('pickedFaces', args, { signal })
export const pointUnderApart = (args, { signal } = {}) => once('pointUnder', args, { signal })
export const itemsOnApart = (args, { signal } = {}) => once('itemsOn', args, { signal })

/** A cut through the part with the scan beside it, to pick a size on (measured.js cutSheet). */
export const cutSheetApart = (args, { signal } = {}) => once('cutSheet', args, { signal })

/** Readings between any two things of a part and its scan (readings.js takeReadings), off the service's thread. */
export const readingsApart = (args, { signal } = {}) => once('readings', args, { signal })

/** A CAD part or another scan read as Studio's reference (studioref.js readReference), the scan laid on it (layOnReference), and how it lies there (lieOnReference), off the service's thread. */
export const readReferenceApart = (args, { signal } = {}) => once('readReference', args, { signal })
export const layOnReferenceApart = (args, { signal } = {}) => once('layOnReference', args, { signal })
export const lieOnReferenceApart = (args, { signal } = {}) => once('lieOnReference', args, { signal })

/** The share within ±T of the scan outside the boxes given (pastbreak.js shareOutside), from the same file. */
export const shareOutsideApart = (file, boxes, T, { signal } = {}) => once('shareOutside', { file, boxes, T }, { signal })

/** bandShares on readings already read: values NaN where a reading does not count. */
export function bandShares(values, bands) {
  const hits = bands.map(() => 0)
  let measured = 0
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    measured++
    const a = Math.abs(v)
    bands.forEach((b, i) => {
      if (a <= b) hits[i]++
    })
  }
  const within = {}
  bands.forEach((b, i) => {
    within[b] = measured ? Number(((100 * hits[i]) / measured).toFixed(1)) : null
  })
  return { measured, within }
}

// The work, in the worker: each takes the worker's state and the call's arguments.
const WORK = {
  async open(st, { file }) {
    const { readCloudPly } = await import('./scancheck.js')
    try {
      st.cloud = file ? readCloudPly(file) : null
    } catch {
      st.cloud = null
    }
    return { read: Boolean(st.cloud), count: st.cloud?.count ?? 0 }
  },
  async faceExtents(st, { bounds, opts }) {
    return (await import('./profile.js')).faceExtents(st.cloud, bounds, opts)
  },
  async turnedAxis(st, { opts }) {
    return (await import('./profile.js')).turnedAxis(st.cloud, opts)
  },
  async profileAngle(st, { turn, lo, hi, opts }) {
    return (await import('./profile.js')).profileAngle(st.cloud, turn, lo, hi, opts)
  },
  async axisLevels(st, { axis, lo, hi, opts, stand }) {
    const cloud = stand ? (await import('./freeform.js')).withoutPieces(st.cloud, stand) : st.cloud
    return (await import('./profile.js')).axisLevels(cloud, axis, lo, hi, opts)
  },
  async overhangs(st, { axis, lo, opts }) {
    return (await import('./profile.js')).overhangs(st.cloud, axis, lo, opts)
  },
  async leanBins(st, { axis, lo, hi, opts, stand }) {
    const cloud = stand ? (await import('./freeform.js')).withoutPieces(st.cloud, stand) : st.cloud
    return (await import('./profile.js')).leanBins(cloud, axis, lo, hi, opts)
  },
  async bandSlope(st, { axis, lo, hi, opts }) {
    return (await import('./profile.js')).bandSlope(st.cloud, axis, lo, hi, opts)
  },
  async sketchSamples(st, { frame, opts }) {
    return (await import('./profile.js')).sketchSamples(st.cloud, frame, opts)
  },
  async scanHoles(st, { opts }) {
    return (await import('./scanholes.js')).scanHoles(st.cloud, opts)
  },
  /** A round wall's outside and inside, along each axis (moulded.js). */
  async roundWalls(st, { ends }) {
    const { roundWalls } = await import('./moulded.js')
    return [0, 1, 2].flatMap((i) => roundWalls(st.cloud, i, ends))
  },
  /** How a body's walls, and a cut's outlines, lean in the scan (leaningsolid.js). */
  async wallLeans(st, { axis, walls, opts }) {
    return (await import('./leaningsolid.js')).wallLeans(st.cloud, axis, walls, opts)
  },
  async outlineLeans(st, { axis, outlines }) {
    return (await import('./leaningsolid.js')).outlineLeans(st.cloud, axis, outlines)
  },
  /** The pieces standing on a flat face that a part (its STL) misses (freeform.js). */
  async standing(st, { stl, faces, T, bars = [] }) {
    if (!st.cloud) return null
    const [{ measureScan }, { stlCorners }, { standingPieces }, fs] = await Promise.all([import('./livemeasure.js'), import('./verify.js'), import('./freeform.js'), import('node:fs')])
    const { values } = measureScan(st.cloud.positions, st.cloud.normals, stlCorners(fs.readFileSync(stl)))
    return standingPieces(st.cloud, values, faces, { T, bars })
  },
  async stepFaces(st, args) {
    return (await import('./stepfaces.js')).writeStepFaces(args)
  },
  async stepChosen(st, args) {
    return (await import('./stepchosen.js')).writeChosenStep(args)
  },
  async bodyShape(st, args) {
    return (await import('./bodyshape.js')).bodyShapeOf(args)
  },
  async facesUnder(st, { points, file }) {
    return (await import('./facesunder.js')).facesUnder(points, file)
  },
  async readReference(st, args) {
    return (await import('./studioref.js')).readReference(args)
  },
  async layOnReference(st, args) {
    return (await import('./studioref.js')).layOnReference(args)
  },
  async lieOnReference(st, args) {
    return (await import('./studioref.js')).lieOnReference(args)
  },
  async drawRead(st, args) {
    return (await import('./drawread.js')).readDrawing(args)
  },
  async jobPicture(st, { gcode, out, bed }) {
    return (await import('./jobpicture.js')).pictureOf(gcode, out, bed)
  },
  async copyMesh(st, args) {
    return (await import('./copymesh.js')).copyMesh(args)
  },
  async thread() {
    return (await import('node:worker_threads')).threadId
  },
  async sureOpen(st, { file }) {
    const [{ readPointCloud }, { surenessOf }] = await Promise.all([import('./pointcloud.js'), import('./sureness.js')])
    const c = readPointCloud(file)
    st.sure = c.scatter && c.frames ? { count: c.count, positions: c.positions, frames: c.frames, scatter: c.scatter } : null
    return surenessOf(st.sure)
  },
  async surePlaces(st, { limitMm }) {
    return st.sure ? (await import('./sureness.js')).unsurePlaces(st.sure, limitMm) : null
  },
  async doubledSkins(st, { file, opts }) {
    const { doubledSkins, readCloudPly } = await import('./scancheck.js')
    return doubledSkins(readCloudPly(file), opts)
  },
  async strayPieces(st, { file }) {
    const fs = await import('node:fs')
    const { stlCorners } = await import('./verify.js')
    const { strayPieces } = await import('./strays.js')
    return strayPieces(stlCorners(fs.readFileSync(file)))
  },
  async localScatter(st, { file, boxes, opts }) {
    const { readCloudPly } = await import('./scancheck.js')
    const { localScatter } = await import('./scanadvice.js')
    const cloud = readCloudPly(file)
    return boxes.map((b) => localScatter(cloud, b, opts))
  },
  async signedDistances(st, { cuts }) {
    const { chainPolygons, signedDistances } = await import('./sections.js')
    return cuts.map(({ points, part }) => signedDistances(points, chainPolygons(part)))
  },
  async angleCheck(st, { file, elements, opts }) {
    const { angleCheck } = await import('./angles.js')
    const readings = file ? (await import('./deviation.js')).readDeviationPly(file) : null
    // The scan's own triangles (opts.scanStl, as the engine exports it): read here, never passed between threads.
    const { scanStl, ...rest } = opts ?? {}
    let scan = null
    if (scanStl && readings) {
      try {
        scan = (await import('./verify.js')).stlCorners((await import('node:fs')).readFileSync(scanStl))
      } catch {
        scan = null
      }
    }
    return angleCheck(elements, readings, { ...rest, scan })
  },
  async fins(st, { stl, file, opts }) {
    const [{ finsOf }, { stlCorners }, { readDeviationPly }, fs] = await Promise.all([import('./fins.js'), import('./verify.js'), import('./deviation.js'), import('node:fs')])
    try {
      return finsOf(stlCorners(fs.readFileSync(stl)), file ? readDeviationPly(file) : null, opts ?? {})
    } catch {
      return null
    }
  },
  async markPoints(st, { ply, dir, scan, mmPer, stretch }) {
    const [{ readCloudPly }, { MARK_POINTS, markedOf, writeMarkPoints }, path] = await Promise.all([import('./scancheck.js'), import('./marks.js'), import('node:path')])
    const cloud = readCloudPly(ply)
    writeMarkPoints(path.join(dir, MARK_POINTS), cloud, { scan, mmPer, stretch })
    return { count: cloud.count, vertices: markedOf(dir, cloud, { mmPer, stretch }) }
  },
  async markView(st, { dir, frame }) {
    const [{ MARK_POINTS, makeMarkPoints, markView }, { readCloudPly }, fs, path] = await Promise.all([import('./marks.js'), import('./scancheck.js'), import('node:fs'), import('node:path')])
    if (!fs.existsSync(path.join(dir, MARK_POINTS))) makeMarkPoints(dir, readCloudPly)
    return markView(dir, frame)
  },
  async scanMesh(st, args) {
    return (await import('./scanmesh.js')).writeScanMesh(args)
  },
  async look(st, args) {
    return (await import('./look.js')).readLook(args)
  },
  async parts(st, args) {
    return (await import('./partsplit.js')).readParts(args)
  },
  async split(st, args) {
    return (await import('./partsplit.js')).splitScan(args)
  },
  async lookMarkView(st, { dir, file, frame }) {
    const [{ MARK_POINTS, markView, scanPrint, writeMarkPoints }, { scanPoints }, { MAX_MARK_POINTS }, fs, path] = await Promise.all([import('./marks.js'), import('./scanfile.js'), import('../public/marks.js'), import('node:fs'), import('node:path')])
    const scan = scanPrint([file])
    const kept = path.join(dir, MARK_POINTS)
    if (!fs.existsSync(kept)) {
      // In the file's own units, as the run's points are kept: a millimetre a unit here, the frame says the rest.
      const P = scanPoints(file, MAX_MARK_POINTS)
      const count = Math.floor(P.length / 3)
      if (!count) return null
      writeMarkPoints(kept, { positions: P, normals: null, count }, { scan, mmPer: 1 })
    }
    return markView(dir, frame)
  },
  async measureItems(st, args) {
    return (await import('./measured.js')).measureItems(args)
  },
  async cutSheet(st, args) {
    return (await import('./measured.js')).cutSheet(args)
  },
  async readings(st, args) {
    return (await import('./readings.js')).takeReadings(args)
  },
  async pickedFaces(st, args) {
    return (await import('./measured.js')).pickedFaces(args)
  },
  async pointUnder(st, args) {
    return (await import('./measured.js')).pointUnder(args)
  },
  async itemsOn(st, args) {
    return (await import('./measured.js')).itemsOn(args)
  },
  async partMesh(st, args) {
    return (await import('./studiomesh.js')).partMesh(args)
  },
  async joinMesh(st, args) {
    return (await import('./studiomesh.js')).joinMesh(args)
  },
  async measureLive(st, args) {
    return (await import('./livemeasure.js')).measureLive(args)
  },
  async bandShares(st, { file, bands }) {
    const { readDeviationPly } = await import('./deviation.js')
    return bandShares(readDeviationPly(file).values, bands)
  },
  async shareOutside(st, { file, boxes, T }) {
    const { readDeviationPly } = await import('./deviation.js')
    return (await import('./pastbreak.js')).shareOutside(readDeviationPly(file), boxes, T)
  },
  async deviationSample(st, { file, max }) {
    const { readDeviationPly } = await import('./deviation.js')
    const { evenSample } = await import('./provenance.js')
    const r = readDeviationPly(file)
    const picks = evenSample(r.count, max)
    const positions = new Float32Array(3 * picks.length)
    const values = new Float32Array(picks.length)
    picks.forEach((k, j) => {
      positions.set(r.positions.subarray(3 * k, 3 * k + 3), 3 * j)
      values[j] = r.values[k]
    })
    return { count: r.count, positions, values }
  },
}

// Run as that worker: calls answered one at a time, in the order they came.
if (!isMainThread && workerData?.scanWork) {
  const st = { cloud: null }
  let chain = Promise.resolve()
  parentPort.on('message', ({ id, fn, args }) => {
    chain = chain.then(async () => {
      try {
        if (!WORK[fn]) throw new Error(`No such scan work: ${fn}`)
        parentPort.postMessage({ id, result: await WORK[fn](st, args) })
      } catch (err) {
        parentPort.postMessage({ id, error: err.message })
      }
    })
  })
}
