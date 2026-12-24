// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's mesh (CLEANUP.md K15, K16, K18–K22): the cloud as its list of
// steps left it, made a mesh one of two ways, then the mesh's own list of
// steps played on it in Banana Scan, then read back (its triangles, whether it
// is closed, its holes each as fill or skip, Mesh Doctor's faults) and
// written out in the formats chosen.
// - closed: the surface the points' normals close (closecloud.js), drawn
//   across what was not scanned, its faults mended by Mesh Doctor: it lies
//   on the points as the open mesh does. Only where it cannot be mended to
//   a closed skin with no faults, each point a small triangle in its tangent
//   plane, wrapped by the engine into one closed skin at the narrowest gap
//   that holds (pipeline.js wrapCloud), as a modelling run meshes a cloud;
//   where that cannot settle either, the surface as it is. The wrap came
//   first until 2 December, but its ball is ten spacings or more across and
//   rounds off and bridges what is narrower: on Merge_05 85 % of the points
//   within ±0.1 mm against 95 % closed by the normals at Fine, on the cup
//   (fc8168ec, 28 % not seen) 79.5 % against 100 %, its inner groove bridged;
//   and on Revo's scans among marker blocks, not seen all round, it did not
//   settle at all, so the normals' surface was the mesh already.
// - open: the surface the points' normals close (closecloud.js), where
//   nothing was scanned left open.
// - half (half-closed, CLEANUP.md K71, as Revo Scan, Creality Scan and
//   Shining's programs offer it): the open mesh with its small holes shut,
//   those round under a perimeter, the large ones and bores' ends left.
// And as those programs offer when meshing (K71): spikes taken off the mesh
// as made (spikes.js), before the engine opens it, and a most triangles.
// - scan (CLEANUP.md K24): a scan that came as a mesh keeps its own
//   triangles, those whose three corners the cloud's steps kept, so a mesh
//   cleaned is that mesh less what was taken away; what was taken leaves
//   holes for the mesh's steps to fill. Every scan must be a mesh, and the
//   steps must not have moved its points (smoothing, scaling).
// The mesh made from the cloud is kept (clean/mesh-raw.stl) with what it was
// made from, so a change to the mesh's steps alone does not make it again; and
// so is each mesh its steps left (meshplayed.js), so that a change plays only
// the steps that are new.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cleanDir, writePly } from './clean.js'
import { readCloud, readHeader } from './store.js'
import { bodiesDir, boresOf, scaledCopies } from './meshfit.js'
import { MESH_OPS, checkMeshStep } from './meshops.js'
import { TEXTURED_FORMATS, stlArea, stlMeasures } from './files.js'
import { madeUpOf } from './madeup.js'
import { closeCloudApart, cloudToSplatsApart } from '../cloudwork.js'
import { isGone, throughFreeze } from '../afresh.js'
import { wrapCloud } from '../pipeline.js'
import { whole } from '../spilled.js'
import { leftOpen } from '../../public/clean/holes.js'
import { apart } from './work.js'
import { takeTrianglesApart } from './triangles.js'
import { mirrorPlanes } from './otherside.js'
import { keepPlayed, playedKeys, playedMesh } from './meshplayed.js'

/** The points a mirror plane is looked for on, at most (CLEANUP.md K91). */
const LOOKED_FOR_ON = 30_000

/**
 * Meshing's quality: how many of the cloud's points it is made from at most, and the closing grid's cells kept near the
 * surface (closecloud.js maxCells, CLEANUP.md K60; its cell is 1.5 spacings where these allow, else grown till the
 * cells kept fit). A cell takes about 12 bytes while the surface is drawn: 180 MB at Quick, 360 MB at Fine. With the
 * grid kept only near the surface (3 December), every Revo scan of the bench closes at 1.5 spacings at Quick: the cap
 * 99.0 % within ±0.1 mm, 63920be9 99.1 %, e529f51d 100 %, Merge_05 96.4 %. Before, over the part's whole box, measured
 * 2 December, closed, the share of the points within ±0.1 mm at 8e6 (Quick until then), 1.5e7 and 3e7 cells, the
 * closing 4–14, 7–21 and 8–29 s:
 * e529f51d 80.1, 87.7, 92.5 %; the cap (12a751e2) 91.1, 96.0, 98.0 %; 63920be9 88.1, 93.1, 96.7 %; Merge_05 90.1 % at
 * 8e6, 95.4 % at 3e7. A coarse cell also fills a thin shell solid: the cap's mesh 29 % over 1 mm from any point at 8e6,
 * 16 % at 1.5e7, 5 % at 3e7.
 */
export const QUALITY = { quick: { points: 600_000, cells: 1.5e7 }, fine: { points: 3_000_000, cells: 3e7 } }
export const METHODS = ['closed', 'half', 'open', 'scan']

/** The holes listed at most, of a mesh. */
const MOST_LISTED = 2000

const RAW = 'mesh-raw.stl'
const rawFile = (dir) => path.join(cleanDir(dir), RAW)
/** Each triangle of the mesh written, 1 where made up rather than scanned (madeup.js, CLEANUP.md K48). */
export const madeUpFile = (dir) => path.join(cleanDir(dir), 'mesh-madeup.bin')
/**
 * The mesh's texture as the page's view takes it (CLEANUP.md K63): the u v of each corner of each triangle of the STL
 * written, in its order (Float32, little-endian, v up from the bottom), and the picture (PNG, at most VIEW_SIDE a
 * side, without the brightness and contrast, which the view sets as they stand).
 */
export const textureUvFile = (dir) => path.join(cleanDir(dir), 'mesh-texture-uv.bin')
export const textureViewFile = (dir) => path.join(cleanDir(dir), 'mesh-texture-view.png')

/** The texture laid on (the worker's, texture.js textureOf) kept for the view; none: the last one's taken away. */
export function keepViewTexture(dir, got) {
  if (!got?.view) {
    for (const f of [textureUvFile(dir), textureViewFile(dir)]) fs.rmSync(f, { force: true })
    return
  }
  fs.writeFileSync(textureUvFile(dir), new Uint8Array(got.uv.buffer, got.uv.byteOffset, got.uv.byteLength))
  fs.writeFileSync(textureViewFile(dir), got.view.png)
}

/** What a raw mesh is made from: the result as it stands and the way and quality asked. */
function rawKey(dir, mesh) {
  const h = readHeader(path.join(cleanDir(dir), 'result.s2cc'))
  // Half-closed is made as open: its holes are shut after.
  return crypto.createHash('sha1').update(JSON.stringify([h.count, h.steps, h.bounds, mesh.method === 'half' ? 'open' : mesh.method, mesh.quality, ...(mesh.otherSide ? [mesh.otherSide] : [])])).digest('hex').slice(0, 16)
}

/** Raised when what a step does to the mesh changes: a mesh kept from before is then played again (meshplayed.js). */
const PLAYED = 1
/** The mesh's steps that change it, in turn: one left open changes none, and a copy at another scale is made of the mesh as it ends. */
const playedOf = (steps) => (steps ?? []).filter((s) => s.enabled && !['leave', 'scaled'].includes(s.op))

/** The steps that open the mesh from its file before they begin (take and within, below), whatever was played before them. */
const fromFile = (s) => ['delete', 'keep', 'onto'].includes(s.op) || (s.op === 'smooth' && s.params.spheres?.length > 1)

/** The keys the mesh as made and after each of its steps is kept by (meshplayed.js): of all that decides what it is. */
function keysOf(dir, mesh, { spacing, fillUnder }) {
  const body = (s) => {
    try {
      const st = fs.statSync(path.join(bodiesDir(dir), s.params.file))
      return [st.size, Math.round(st.mtimeMs)]
    } catch {
      return null
    }
  }
  return playedKeys(
    [PLAYED, rawKey(dir, mesh), mesh.method, mesh.holes, mesh.spikes, mesh.even, mesh.size, mesh.detail, mesh.triangles, spacing, fillUnder, leftOpen(mesh.steps).map(({ centre, across, perimeter }) => [centre, across, perimeter])],
    playedOf(mesh.steps).map((s) => [s.op, s.params, s.op === 'body' ? body(s) : null]),
  )
}

/**
 * The cloud made a mesh, into clean/mesh-raw.stl, unless the one there was made from the same: { file, triangles,
 * how (words), drawnAcross (mm² drawn across what was not scanned, for the report; null where not known, as for the
 * wrap's bridges), made (true when made now) }. call/tryCall: the engine's, its page reset.
 */
async function rawMesh({ dir, mesh, raw, call, tryCall, log, signal }) {
  const key = rawKey(dir, mesh)
  const file = rawFile(dir)
  if (raw?.key === key && fs.existsSync(file)) return { ...raw, made: false }
  if (mesh.method === 'scan') {
    // In the worker: a scan's file read on the service's own thread could hold it (K49 F1, F3).
    const kept = await apart('kept', { jobDir: dir }, { signal })
    log(`The mesh as scanned: ${kept.how}`)
    return { key, file: RAW, how: kept.how, drawnAcross: 0, made: true }
  }
  const q = QUALITY[mesh.quality] ?? QUALITY.quick
  // The cloud as a PLY for the cloud readers, then as splats (normals from it, or estimated and turned out).
  const ply = path.join(cleanDir(dir), 'mesh-in.ply')
  const splats = path.join(cleanDir(dir), 'mesh-splats.stl')
  try {
    const read = readCloud(path.join(cleanDir(dir), 'result.s2cc'))
    writePly(ply, read)
    let cloud = await cloudToSplatsApart(ply, splats, { log, signal, maxPoints: q.points })
    const flat = notASurface(cloud)
    if (flat) throw new Error(`No mesh made: ${flat}`)
    // CLEANUP.md K91: where there is no scan, the part's other side, brought across its mirror plane. The plane is looked
    // for on the surface as scanned, open where it was not: what is drawn across would lean it. Of few
    // points: the engine's search takes the longer the more triangles there are, and looks from 4,000 corners however many.
    let otherSide = null
    if (mesh.otherSide) {
      const few = await cloudToSplatsApart(ply, file, { signal, maxPoints: LOOKED_FOR_ON })
      await closeCloudApart(few.data, file, { log, signal, cells: QUALITY.quick.cells })
      await call('scan_open', { path: file, discard: true, units: 'mm' })
      const planes = await mirrorPlanes(call, mesh.otherSide, read, { log, fatal: (err) => signal?.aborted || isGone(err) })
      otherSide = planes[0].error ? { ...planes[0], points: 0 } : await apart('otherSide', { jobDir: dir, planes, file: ply }, { signal })
      if (otherSide.points) cloud = await cloudToSplatsApart(ply, splats, { log, signal, maxPoints: q.points })
      const { points, patches, left, error, rms, from, ends } = otherSide
      log(error ?? `The other side: ${points.toLocaleString('en')} points brought across the mirror plane (${from}${rms === undefined ? '' : `, the two sides ${rms} mm off each other`}${ends ? ', its place told by where the faces end' : ''}) to ${patches} place(s) not scanned; left out: ${left.nothing} where the scan shows there is nothing, ${left.mouths} at a hole's mouth`)
    }
    let how
    let drawnAcross = null
    // The closing grid, where the cloud was closed by its normals: what a large part loses is said from it (K51).
    let grid = null
    if (mesh.method === 'open' || mesh.method === 'half') {
      const closed = await closeCloudApart(cloud.data, file, { log, signal, cells: q.cells })
      grid = closed
      how = `closed by its normals, open where it was not scanned (${closed.openArea.toFixed(0)} mm² open, ${closed.inferredArea.toFixed(0)} mm² drawn across)`
      drawnAcross = closed.inferredArea
    } else {
      // The normals' surface, mended; else the wrap; else that surface as it is (still in file).
      const byNormals = await closedByNormals({ cloud, file, cells: q.cells, call, tryCall, log, signal })
      how = byNormals.how
      drawnAcross = byNormals.how ? byNormals.drawnAcross : null
      grid = byNormals.how ? byNormals.grid : null
      if (!how) {
        await call('scan_open', { path: splats, discard: true, units: 'mm' })
        try {
          const w = await wrapCloud({ cloud, call, tryCall, log })
          await call('export_stl', { path: file })
          how = `one closed skin, gaps under ${w.gap} mm bridged`
        } catch (err) {
          if (signal?.aborted || isGone(err)) throw err
          log(`${err.message.split(':')[0]}. Closed by its normals, as it is`)
          how = `closed by its normals, ${byNormals.words}, not mended`
          drawnAcross = byNormals.drawnAcross
          grid = byNormals.grid
        }
      }
    }
    how += lostWords(cloud, grid)
    log(`The mesh made from the cloud: ${how}`)
    return { key, file: RAW, how, drawnAcross: drawnAcross === null ? null : Math.round(drawnAcross), ...(otherSide ? { otherSide } : {}), made: true }
  } finally {
    for (const f of [ply, splats]) fs.rmSync(f, { force: true })
  }
}

/**
 * Why a cleaned cloud has no surface to mesh, in words, or null where it has one: too few points, or all of them along
 * a line (its box's second side under a thousandth of its first). A line of points closed by its normals ran on
 * until cancelled, every cell near it (CLEANUP.md K77). A flat sheet is a surface, and is meshed.
 */
export function notASurface({ points, bounds }) {
  if (!(points >= 3)) return `${points ?? 0} point${points === 1 ? '' : 's'} left after cleaning, too few to make a surface of`
  const sides = (bounds?.size ?? [0, 0, 0]).map((s) => (Number.isFinite(s) ? s : 0)).sort((a, b) => b - a)
  if (!(sides[0] > 0)) return 'the points left after cleaning are all at one place'
  if (sides[1] <= sides[0] * 1e-3) return `the points left after cleaning lie along a line ${sides[0].toFixed(1)} mm long, with no surface to make a mesh of`
  return null
}

/**
 * What a large part loses (CLEANUP.md K51), for the mesh's note: the points it was made from where thinned to the
 * quality's count, and the closing grid's cell where wider than its 1.5 spacings (the cells kept ran short). '' where
 * neither. 14.6 million points of a part 300 mm long closed at Fine from 2.1 million, on a 0.34 mm grid.
 */
export function lostWords({ points, read }, grid = null) {
  const said = []
  if (read > points) said.push(`made from ${points.toLocaleString('en')} of its ${read.toLocaleString('en')} points`)
  if (grid && grid.cell > 1.6 * grid.spacing) said.push(`on a ${grid.cell.toFixed(2)} mm grid for points ${grid.spacing.toFixed(2)} mm apart`)
  return said.length ? `; ${said.join(', ')}` : ''
}

/** Mesh Doctor's faults in all, from its answer: its own count, else its kinds' counts added. */
const faultsOf = (d) => (d ? d.faults ?? Object.values(d).reduce((n, k) => n + (Number.isFinite(k?.count) ? k.count : 0), 0) : null)

/**
 * The cloud closed by its points' normals (closecloud.js), into file, every triangle kept (drawn across what was not
 * scanned too), then opened in the engine and its faults mended by Mesh Doctor, kept if it comes out closed with none
 * left. Returns { how (its words, or null where it is not kept), words (how much was drawn across), drawnAcross (mm²)
 * }; file holds the
 * surface as made where it is not kept.
 */
async function closedByNormals({ cloud, file, cells, call, tryCall, log, signal }) {
  const t0 = Date.now()
  const closed = await closeCloudApart(cloud.data, file, { log, signal, all: true, cells })
  const t1 = Date.now()
  const area = stlArea(file)
  const drawn = area > 0 ? closed.inferredArea / area : 1
  const words = `${closed.inferredArea.toFixed(0)} mm² (${(100 * drawn).toFixed(1)} %) drawn across where it was not scanned`
  await call('scan_open', { path: file, discard: true, units: 'mm' })
  const before = (await tryCall('mesh_doctor', { holePerimeter: 10, pieceSize: 3, limit: 0 }))?.json ?? null
  const had = faultsOf(before)
  const t2 = Date.now()
  if (had) await tryCall('mesh_repair', { holePerimeter: 10, pieceSize: 3 })
  const t3 = Date.now()
  // Nothing found, nothing changed: the first check stands (CLEANUP.md K45).
  const after = had ? ((await tryCall('mesh_doctor', { holePerimeter: 10, pieceSize: 3, limit: 0 }))?.json ?? null) : before
  const ins = (await call('mesh_inspect', { pieceSize: 3, holeSize: 8 }))?.json ?? {}
  // Where the time goes, and what Mesh Doctor found (CLEANUP.md K45).
  const kindsOf = (d) => Object.entries(d ?? {}).filter(([, k]) => k?.count > 0).map(([n, k]) => `${k.count} ${n}`).join(', ')
  log(`Closed in ${((t1 - t0) / 1000).toFixed(1)} s; opened and checked in ${((t2 - t1) / 1000).toFixed(1)} s${had ? ` (${kindsOf(before)})` : ', no faults'}${had ? `; mended in ${((t3 - t2) / 1000).toFixed(1)} s` : ''}; checked again in ${((Date.now() - t3) / 1000).toFixed(1)} s`)
  const left = faultsOf(after)
  if (left === null || left > 0 || ins.open !== 0) {
    log(`Closed by its normals, but ${after ? `${left} fault(s) and ${ins.open ?? '?'} open edge(s)` : 'not checked'} left after mending: wrapped instead`)
    return { how: null, words, drawnAcross: closed.inferredArea, grid: closed }
  }
  if (had) {
    await call('mesh_use_edited', {})
    await call('export_stl', { path: file })
  }
  return { how: `closed by its normals, ${words}${had ? `, ${had} fault(s) mended` : ''}`, words, drawnAcross: closed.inferredArea, grid: closed }
}


/**
 * The engine's page, started a second time when the first start fails: a cleanup run unattended (the inbox, the
 * command line, several dropped at once) otherwise ends failed with its points cleaned, as one did when the browser
 * never answered on its pipe. The browser that did not answer is closed first, as it holds the profile the next one
 * needs. Not tried again: the engine waiting for consent, or the run cancelled.
 */
export async function startEngine(engine, { log = () => {}, signal } = {}) {
  try {
    return await engine.ensurePage()
  } catch (err) {
    if (err?.code === 'consent' || err?.code === 'cancelled' || signal?.aborted) throw err
    log(`The engine did not start (${err.message}): trying once more`)
    await Promise.resolve(engine.browser?.stop?.()).catch(() => {})
    return engine.ensurePage()
  }
}

/** Half-closed's holes shut, those round under this, mm, where none is given: a marker dot's hole (Ø 6–8 mm) and less. */
export const HALF_PERIMETER = 30

/** The detail levels (CLEANUP.md K15, Revo's Low, Medium, High): the smoothing a level gives the mesh, in spacings. */
export const DETAIL = { high: null, medium: { size: 1.5, limit: 0.03 }, low: { size: 3, limit: 0.05 } }

/** A box to keep: { min, max, size }, to the micron. */
export const boxOf = (b) => (b ? { min: b.min.map(r3), max: b.max.map(r3), size: b.size.map(r3) } : null)
const r3 = (v) => +Number(v).toFixed(3)

/** A triangle's average edge for a mesh of this area and count: an equilateral one's, mm. */
export const edgeOf = (area, triangles) => (triangles > 0 ? Math.sqrt((4 * area) / (Math.sqrt(3) * triangles)) : null)

/**
 * The mesh as made shaped as asked (CLEANUP.md K15): below High detail, the scanner's noise smoothed off it (edges
 * kept); with a triangle size, reduced to as many triangles as that size makes of its area — coarser only: a mesh
 * already coarser is said so; with a most triangles (K71), reduced to that where it has more. Returns { detail, size,
 * most, from, to, edge, said } or null where nothing was asked.
 */
async function shapeMesh({ ctx, mesh, area, log }) {
  const level = DETAIL[mesh.detail ?? 'high']
  const size = mesh.size > 0 && !mesh.even ? mesh.size : null
  const most = mesh.triangles > 0 ? mesh.triangles : null
  if (!level && !size && !most) return null
  // limit: how far its smoothing may move the mesh, said in the report (CAPTURE.md Y89).
  const out = { detail: mesh.detail ?? 'high', size, most, from: ctx.mesh.triangles, to: ctx.mesh.triangles, said: null, limit: level ? level.limit : null }
  if (level) {
    const sp = ctx.mesh.spacing || 0.3
    await MESH_OPS.smooth.apply(ctx, checkMeshStep('smooth', { size: +(level.size * sp).toFixed(3), limit: level.limit, keepEdges: true }))
    log(`Detail ${mesh.detail}: the mesh smoothed over ${(level.size * sp).toFixed(2)} mm, ${level.limit} mm at most`)
  }
  if (size || most) {
    const bySize = size ? Math.max(4, Math.round(area / ((Math.sqrt(3) / 4) * size * size))) : Infinity
    const want = Math.min(bySize, most ?? Infinity)
    if (want < 0.95 * ctx.mesh.triangles || (most && ctx.mesh.triangles > most)) {
      // A most triangles alone: the count decides, the least tolerance asked, so it is not reduced past the most for
      // want of error (asked for 300,000 with half of ±0.1 mm, the engine went to 119,864 of 459,710).
      const tolerance = want === most && want < bySize ? 0.001 : undefined
      const did = await MESH_OPS.simplify.apply(ctx, checkMeshStep('simplify', { triangles: want, tolerance }))
      out.to = did.to ?? want
      out.deviation = did.deviation
      log(`${want === most ? `At most ${most.toLocaleString('en')} triangles` : `Triangles about ${size} mm`}: ${ctx.mesh.triangles.toLocaleString('en')} → ${out.to.toLocaleString('en')}`)
    } else if (size) {
      out.said = 'coarser already'
      log(`Triangles about ${size} mm asked, but the mesh is coarser already (about ${edgeOf(area, ctx.mesh.triangles).toFixed(2)} mm): Fine quality makes it finer`)
    }
  }
  return out
}

/**
 * The mesh made and its steps played: returns what the job keeps as state.mesh.current — { triangles, closed, open,
 * volume, edge (a triangle's average edge, mm), holes: { count, list: [{ number, across, perimeter, centre, fill }] },
 * doctor: { faults, kinds }, shaped, steps: [{ id, did, error, ms }], files, how, drawnAcross (mm², or null), at } —
 * and the raw mesh's record
 * (state.mesh.raw). The engine's page frozen under it (pagewatch.js): again on a fresh one, up to three times, the raw mesh
 * not made again where it had come that far; the next freeze ends it.
 */
export async function buildMesh({ mesh, signal, log = () => {}, ...rest }) {
  let raw = mesh.raw
  const attempt = () => meshOnce({ ...rest, mesh: { ...mesh, raw }, signal, log, onRaw: (r) => (raw = r) })
  return throughFreeze({}, { log, signal }, attempt, { read: () => null }, 'mesh')
}

async function meshOnce({ dir, name, mesh, engine, settings, signal, log, stage = () => {}, onRaw }) {
  const call = async (tool, args) => whole(await engine.call(tool, args, { signal }))
  const tryCall = async (tool, args) => {
    try {
      return await call(tool, args)
    } catch (err) {
      if (isGone(err)) throw err
      log(`${tool} refused: ${err.message}`)
      return null
    }
  }
  // The cloud's spacing, as its scans were read: what a smoothing's default size is reckoned from.
  const spacing = settings?.spacing ?? 0.3
  const fillUnder = settings?.holeSize ?? 8
  // STUDIO.md W76: the mesh as the list's steps left it before, as far along it as one is kept.
  const keys = keysOf(dir, mesh, { spacing, fillUnder })
  // Gone on from only where that gives the mesh all the steps would. A file joins corners at one place that the engine
  // may hold apart (two rims that touch): of a mesh where it does, a step not from the file is played after the others.
  const list = playedOf(mesh.steps)
  const kept = mesh.raw?.key === rawKey(dir, mesh) && fs.existsSync(rawFile(dir)) ? playedMesh(cleanDir(dir), keys, (at, { same }) => at === list.length || same || fromFile(list[at])) : null
  // All of it, as an Undo finds it: nothing to play, and nothing to ask the engine but a copy at another scale.
  const asBefore = kept?.at === keys.length - 1 ? kept.record.read : null
  if (!asBefore || (mesh.steps ?? []).some((s) => s.enabled && s.op === 'scaled')) {
    await startEngine(engine, { log, signal })
    await call('session_reset', { discard: true })
  }
  stage('mesh', 70)
  const raw = await rawMesh({ dir, mesh, raw: mesh.raw, call, tryCall, log, signal })
  onRaw(raw)
  // How long a change to the mesh takes, all of it but the mesh made from the points: said before the next one.
  const began = Date.now()
  // CLEANUP.md K71: spikes taken off the mesh as made, in a worker, before the engine opens it.
  let made = kept?.file ?? rawFile(dir)
  let spikes = kept?.record.spikes ?? null
  if (mesh.spikes && !kept) {
    const to = path.join(cleanDir(dir), 'mesh-despiked.stl')
    spikes = await apart('despike', { from: made, to }, { signal })
    made = to
    log(`Spikes taken off: ${spikes.moved.toLocaleString('en')} vertices put back among their neighbours${spikes.moved ? `, the furthest ${spikes.largest} mm` : ''}`)
  }
  // CLEANUP.md K72: made again of even triangles, smaller where it turns, at the size asked (else the mesh's own
  // average edge), each new vertex on the mesh as made; in a worker, before the engine opens it.
  let even = kept?.record.even ?? null
  if (mesh.even && !kept) {
    const to = path.join(cleanDir(dir), 'mesh-even.stl')
    even = await apart('remesh', { from: made, to, size: mesh.size > 0 ? mesh.size : null }, { signal })
    made = to
    log(`Even triangles about ${even.size} mm, smaller where it turns: ${even.from.toLocaleString('en')} → ${even.to.toLocaleString('en')}, the old surface ${even.deviation.max} mm off at most (${(even.ms / 1000).toFixed(1)} s)`)
  }
  if (!asBefore) await call('scan_open', { path: made, discard: true, units: 'mm' })
  const inspect = async (holeSize) => whole(await call('mesh_inspect', { pieceSize: 3, holeSize }))?.json ?? {}
  let now = asBefore?.now ?? (await inspect(fillUnder))
  stage('mend', 80)
  const steps = []
  let edited = false
  // The mesh's holes as it stands, each classed (CLEANUP.md K16): bore, marker, gap or unscanned.
  // Those asked to be left open (K83): no fill by size or kind takes one.
  const leave = leftOpen(mesh.steps)
  leave.forEach((h, i) => kept?.record.held[i] && (h.held = true))
  const classed = async () => {
    const all = (await tryCall('mesh_fill_holes_preview', { size: 1000 }))?.json?.list
    if (!Array.isArray(all) || !all.length) return []
    return apart('holeClasses', { jobDir: dir, holes: all.map((r) => ({ number: r.number, across: r.across, perimeter: r.perimeter, centre: r.centre })), fillUnder }, { signal })
  }
  // Half-closed (K71): the small holes shut, those round under the perimeter, bores' ends left open; before the
  // mesh is smoothed or reduced, so the patches are too.
  let half = kept?.record.half ?? null
  if (mesh.method === 'half' && !kept) {
    const perimeter = mesh.holes > 0 ? mesh.holes : HALF_PERIMETER
    const did = await MESH_OPS.fillHoles.apply({ call, holes: classed, leave, mesh: { spacing, triangles: now.triangles ?? 0 } }, checkMeshStep('fillHoles', { perimeter, patch: 'tangent' }))
    half = { perimeter, filled: did.filled ?? null, keptOpen: did.keptOpen?.length ?? 0, ...(did.holes ? { holes: did.holes } : {}) }
    if (did.filled !== 0) {
      edited = true
      now = await inspect(settings?.holeSize ?? 8)
    }
    log(`Half-closed: holes round under ${perimeter} mm shut (${did.filled ?? '?'}), the larger left open`)
  }
  const shaped = kept ? kept.record.shaped : await shapeMesh({ ctx: { call, mesh: { spacing, triangles: now.triangles ?? 0 } }, mesh, area: stlArea(made), log })
  if (!kept && shaped && (shaped.detail !== 'high' || shaped.to !== shaped.from)) {
    edited = true
    now = await inspect(settings?.holeSize ?? 8)
  }
  // The engine's edited copy written to a file; false where it has none (a step that found nothing to do made none).
  const writeEdited = async (to) => {
    try {
      await call('mesh_export', { part: 'edited', path: to, format: 'stl' })
      return true
    } catch (err) {
      if (isGone(err) || !/no edited copy/i.test(err.message)) throw err
      return false
    }
  }
  // STUDIO.md W11: triangles taken off the mesh's own file (triangles.js), and the engine given what is left as the mesh.
  const [stepIn, stepOut] = ['mesh-step-in.stl', 'mesh-step.stl'].map((f) => path.join(cleanDir(dir), f))
  const take = async (selection, { keep = false, rims = false } = {}) => {
    const from = edited && (await writeEdited(stepIn)) ? stepIn : made
    const did = await takeTrianglesApart({ from, to: stepOut, selection, keep, rims }, { signal })
    if (!did.removed) return did
    await call('scan_open', { path: stepOut, discard: true, units: 'mm' })
    made = stepOut
    edited = false
    return did
  }
  // CLEANUP.md K92: triangles laid onto the shape that fits them, on the mesh's own file, opened again as the mesh.
  const onto = async (selection, shape) => {
    const from = edited && (await writeEdited(stepIn)) ? stepIn : made
    const did = await apart('onto', { from, to: stepOut, selection, shape }, { signal })
    await call('scan_open', { path: stepOut, discard: true, units: 'mm' })
    made = stepOut
    edited = false
    return did
  }
  // STUDIO.md W69: the flat face a cut was closed with, drawn over without triangles of no area, and opened as the mesh.
  const flatten = async (plane) => {
    if (!(await writeEdited(stepIn))) return
    const { changed } = await apart('evenFlat', { from: stepIn, to: stepOut, plane }, { signal })
    if (!changed) return
    await call('scan_open', { path: stepOut, discard: true, units: 'mm' })
    made = stepOut
  }
  // CLEANUP.md K90: a hollow without the pairs of triangles that lie on each other, opened as the mesh. Opened again even
  // where there are none: the engine counts edges as open along a wall it has just drawn that its own file has closed.
  const unfold = async () => {
    if (!(await writeEdited(stepIn))) return 0
    const { changed } = await apart('dropFolds', { from: stepIn, to: stepOut }, { signal })
    if (!changed) fs.copyFileSync(stepIn, stepOut)
    await call('scan_open', { path: stepOut, discard: true, units: 'mm' })
    made = stepOut
    edited = false
    return changed
  }
  // CLEANUP.md K18: the vertices a brush's stroke covers, numbered as the engine has them: the mesh so far opened as the
  // scan, and written out as its points.
  const within = async (spheres) => {
    if (edited && (await writeEdited(stepOut))) {
      await call('scan_open', { path: stepOut, discard: true, units: 'mm' })
      made = stepOut
    }
    edited = false
    const file = path.join(cleanDir(dir), 'mesh-points.ply')
    try {
      if (!(await tryCall('export_cloud', { format: 'ply', path: file })) || !fs.existsSync(file)) return null
      return await apart('within', { file, spheres }, { signal })
    } finally {
      fs.rmSync(file, { force: true })
    }
  }
  // CLEANUP.md K90: a body's file as a STEP in its place, for the engine to cut away or join.
  const bodyAt = path.join(cleanDir(dir), 'mesh-body.step')
  const body = async ({ file, shift }) => {
    const from = path.join(bodiesDir(dir), file)
    if (!fs.existsSync(from)) throw new Error(`${file} is not with this cleanup: choose it again.`)
    await apart('bodyStep', { from, to: bodyAt, shift }, { signal })
    return bodyAt
  }
  const copies = []
  let played = 0
  if (kept?.at) log(`The mesh as its ${asBefore ? '' : 'first '}${kept.at} step${kept.at === 1 ? '' : 's'} left it before: not played again`)
  for (const step of mesh.steps ?? []) {
    if (!step.enabled) continue
    // A copy at another scale is made of the mesh as it ends, wherever the step stands.
    if (step.op === 'scaled') {
      copies.push(step)
      continue
    }
    if (step.op === 'leave') {
      steps.push({ id: step.id, did: leave.find((h) => h.id === step.id), ms: 0 })
      continue
    }
    if (played < (kept?.at ?? 0)) {
      steps.push({ ...kept.record.steps[played++], id: step.id })
      continue
    }
    const t = Date.now()
    try {
      const taken = ['delete', 'keep', 'onto'].includes(step.op)
      const did = await MESH_OPS[step.op].apply({ call, take, onto, flatten, unfold, within, body, holes: classed, leave, mesh: { spacing, triangles: now.triangles ?? 0 } }, step.params)
      // Triangles taken off, or laid on a shape, leave a file of their own, no edited copy, unless their holes were filled after.
      if (!taken || did.filled) edited = true
      now = await inspect(settings?.holeSize ?? 8)
      steps.push({ id: step.id, did, triangles: now.triangles ?? null, ms: Date.now() - t })
    } catch (err) {
      if (isGone(err)) throw err
      steps.push({ id: step.id, error: err.message, ms: Date.now() - t })
      log(`Mesh step ${step.op} not applied: ${err.message}`)
    }
  }
  fs.rmSync(bodyAt, { force: true })
  // What was played of them, before each is told what it held.
  const held = leave.map((h) => Boolean(h.held))
  const changed = steps.filter((s) => !leave.includes(s.did)).map(({ id: _id, ...s }) => s)
  // What each opening left open did: whether a fill would have taken it (cleanjobs.js stepsAsAsked).
  for (const s of steps) if (s.did && leave.includes(s.did)) s.did = s.did.held ? { held: true } : {}
  // Read back: the holes (each to fill at the size given, or to skip), Mesh Doctor's faults.
  stage('meshread', 90)
  const preview = asBefore ? null : ((await tryCall('mesh_fill_holes_preview', { size: fillUnder }))?.json ?? null)
  const rims = Array.isArray(preview?.list) ? preview.list : []
  // Every one (K83), the widest where there are more than a list can be walked of.
  const listed = rims.length > MOST_LISTED ? [...rims].sort((a, b) => b.across - a.across).slice(0, MOST_LISTED) : rims
  // Each classed, with the way its rim faces, for the list and the view's colours; a bore's end is never a fill.
  let holeKinds = new Map()
  if (rims.length) {
    try {
      const c = await apart('holeClasses', { jobDir: dir, holes: listed.map((r) => ({ number: r.number, across: r.across, perimeter: r.perimeter, centre: r.centre })), fillUnder }, { signal })
      holeKinds = new Map(c.map((h) => [h.number, h]))
    } catch (err) {
      if (err.code === 'cancelled' || signal?.aborted) throw err
      log(`The holes could not be told apart: ${err.message}`)
    }
  }
  const doctor = asBefore ? null : ((await tryCall('mesh_doctor', { holePerimeter: 10, pieceSize: 3, limit: 20 }))?.json ?? null)
  // Its round holes and bosses, to choose one to resize (SCANRULER-0.15.md SR14): only where the engine finds them.
  const bores = !asBefore && engine.hasTool?.('mesh_find_bores') ? boresOf(await tryCall('mesh_find_bores', {})) : null
  const kinds = {}
  for (const k of ['nonManifoldEdges', 'nonManifoldVertices', 'duplicateTriangles', 'degenerateTriangles', 'flippedTriangles', 'smallHoles', 'smallPieces']) if (doctor?.[k]) kinds[k] = doctor[k].count ?? 0
  // Written: the engine's STL, then the others from it.
  const out = path.join(dir, 'out')
  const base = String(name || 'scan').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)
  const files = []
  const stl = path.join(out, `${base}_clean_mesh.stl`)
  // The one before may be a mesh kept, under its second name (meshplayed.js): not written over.
  fs.rmSync(stl, { force: true })
  // A step that found nothing to do (a repair with no faults, holes none) made no edited copy: then the mesh as made.
  if (edited) edited = await writeEdited(stl)
  if (!edited) fs.copyFileSync(made, stl)
  for (const f of [stepIn, stepOut]) fs.rmSync(f, { force: true })
  files.push(path.basename(stl))
  // Its area, volume and box, as the file has them (CLEANUP.md K73): a volume only where it is closed.
  const measured = asBefore?.measured ?? stlMeasures(stl)
  const closed = now.open === 0
  // What of it is made up rather than scanned (CLEANUP.md K48): kept for the view, and coloured in the files that
  // carry colour.
  const madeUp = asBefore ? { ...asBefore.madeUp, flags: kept.marks } : madeUpOf(stl, readCloud(path.join(cleanDir(dir), 'result.s2cc'), { only: ['positions'] }), { spacing })
  fs.writeFileSync(madeUpFile(dir), madeUp.flags)
  const holes = asBefore?.holes ?? {
    count: rims.length,
    list: listed.map((r) => {
      const k = holeKinds.get(r.number)
      return { number: r.number, across: r.across, perimeter: r.perimeter, centre: r.centre, fill: Boolean(r.fill) && k?.kind !== 'bore', kind: k?.kind ?? null, normal: k?.normal ?? null }
    }),
  }
  const doctored = asBefore ? asBefore.doctor : doctor ? { faults: doctor.faults ?? Object.values(kinds).reduce((a, b) => a + b, 0), kinds } : null
  // STUDIO.md W76: kept as it is, for the next change to go on from. Not one with a step the engine refused, which
  // might do it the next time.
  if (!steps.some((s) => s.error))
    try {
      // Whether the file has as many corners as the engine: then it is that mesh, opened again.
      const same = kept && asBefore ? kept.record.same : !edited || (await apart('corners', { stl }, { signal })) === now.vertices
      const { area, volume, box } = measured
      const read = { now, measured: { area, volume, box }, holes, doctor: doctored, bores: asBefore ? asBefore.bores : bores, madeUp: { area: madeUp.area, share: madeUp.share, reach: madeUp.reach } }
      keepPlayed(cleanDir(dir), { key: keys.at(-1), stl, marks: madeUp.flags, record: { same, steps: changed, held, spikes, even, half, shaped, read } })
    } catch (err) {
      if (err.code === 'cancelled' || signal?.aborted) throw err
      // No room, or a folder that cannot be written: the next change plays its steps from the first, as without it.
      log(`The mesh was not kept for the next change: ${err.message}`)
    }
  // CLEANUP.md K63: the scans' texture, where one has a picture, onto the mesh for the formats that carry one: its own
  // UVs where a triangle is the scan's, laid on again where not; one picture beside the files.
  let texture = null
  let viewTexture = null
  if (mesh.texture !== false && (mesh.formats ?? []).some((f) => TEXTURED_FORMATS.includes(f))) {
    try {
      const t = Date.now()
      const got = await apart('texture', { jobDir: dir, stl, brightness: mesh.brightness ?? 0, contrast: mesh.contrast ?? 0 }, { signal, log })
      if (got) {
        const picture = `${base}_clean_mesh_texture.png`
        fs.writeFileSync(path.join(out, picture), got.png)
        files.push(picture)
        viewTexture = got
        texture = { uv: got.uv, png: got.png, picture, kept: got.kept, baked: got.baked, width: got.width, height: got.height, ...(got.from === 'frames' ? { from: 'frames', frames: got.frames, seen: got.seen, unseen: got.unseen } : {}) }
        if (got.from === 'frames') log(`The texture from ${got.frames} colour pictures of the scan's project: ${got.seen.toLocaleString('en')} triangles coloured, ${got.unseen.toLocaleString('en')} seen in none left grey; a picture ${got.width} × ${got.height} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
        else log(`The texture: ${got.kept.toLocaleString('en')} triangles keep the scan's own, ${got.baked.toLocaleString('en')} laid on again; a picture ${got.width} × ${got.height} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
      }
    } catch (err) {
      if (err.code === 'cancelled' || signal?.aborted) throw err
      log(`The texture was not laid on: ${err.message}`)
    }
  }
  keepViewTexture(dir, viewTexture)
  for (const format of mesh.formats ?? []) {
    if (format === 'stl') continue
    const f = path.join(out, `${base}_clean_mesh.${format}`)
    try {
      const w = await apart('meshAs', { jobDir: dir, stl, file: f, format, madeUp: madeUp.flags, reach: madeUp.reach, texture }, { signal })
      files.push(...(w.extra ?? []).filter((x) => !files.includes(x)), path.basename(f))
    } catch (err) {
      if (err.code === 'cancelled' || signal?.aborted) throw err
      fs.rmSync(f, { force: true })
      log(`No ${format.toUpperCase()} written: ${err.message}`)
    }
  }
  // Last, as each is made of the mesh as written and opened in its place: the mesh itself stays the part's true size.
  const scaled = await scaledCopies({ steps: copies, stl, out, base: `${base}_clean_mesh`, formats: mesh.formats ?? [], call, log, fatal: (err) => isGone(err) || err.code === 'cancelled' || signal?.aborted })
  steps.push(...scaled.made)
  files.push(...scaled.files)
  return {
    raw,
    current: {
      triangles: now.triangles ?? null,
      vertices: now.vertices ?? null,
      closed,
      open: now.open ?? null,
      area: +measured.area.toFixed(1),
      volume: closed ? +Math.abs(measured.volume).toFixed(1) : null,
      box: boxOf(measured.box),
      // Of the mesh as written: its steps may have taken much of it away.
      edge: edgeOf(measured.area, now.triangles) === null ? null : +edgeOf(measured.area, now.triangles).toFixed(3),
      shaped,
      spikes,
      even: even ? { from: even.from, to: even.to, size: even.size, adaptive: even.adaptive, deviation: even.deviation, ms: even.ms } : null,
      half,
      holes,
      doctor: doctored,
      steps,
      bores: asBefore ? asBefore.bores : bores,
      files,
      how: raw.how,
      drawnAcross: raw.drawnAcross ?? null,
      otherSide: raw.otherSide ?? null,
      madeUp: { area: Math.round(madeUp.area), share: +madeUp.share.toFixed(4), reach: +madeUp.reach.toFixed(3) },
      texture: texture ? { kept: texture.kept, baked: texture.baked, width: texture.width, height: texture.height, picture: texture.picture, ...(texture.from ? { from: texture.from, frames: texture.frames, seen: texture.seen, unseen: texture.unseen } : {}) } : null,
      ms: Date.now() - began,
      at: new Date().toISOString(),
    },
  }
}
