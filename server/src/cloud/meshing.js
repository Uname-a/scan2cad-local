// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A cleanup's mesh (CLEANUP.md K15, K16, K18–K22): the cloud as its list of
// steps left it, made a mesh one of two ways, then the mesh's own list of
// steps played on it in Banana Scan, then read back (its triangles, whether it
// is closed, its holes each as fill or skip, Mesh Doctor's faults) and
// written out in the formats chosen.
// - closed: each point a small triangle in its tangent plane, wrapped by the
//   engine into one closed skin at the narrowest gap that holds (pipeline.js
//   wrapCloud), as a modelling run meshes a cloud; where the wrap cannot
//   settle (a side never scanned lets its ball inside), the surface the
//   normals close, drawn across that side (closecloud.js), as the run does.
// - open: the surface the points' normals close (closecloud.js), where
//   nothing was scanned left open.
// The mesh made from the cloud is kept (clean/mesh-raw.stl) with what it was
// made from, so a change to the mesh's steps alone does not make it again.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cleanDir, writePly } from './clean.js'
import { readCloud, readHeader } from './store.js'
import { MESH_OPS } from './meshops.js'
import { writeMeshAs } from './files.js'
import { closeCloudApart, cloudToSplatsApart } from '../cloudwork.js'
import { wrapCloud } from '../pipeline.js'
import { whole } from '../spilled.js'

/** Meshing's quality: how many of the cloud's points it is made from at most, and the closing grid's cells. */
export const QUALITY = { quick: { points: 600_000, cells: 2e6 }, fine: { points: 3_000_000, cells: 8e6 } }
export const METHODS = ['closed', 'open']

const RAW = 'mesh-raw.stl'
const rawFile = (dir) => path.join(cleanDir(dir), RAW)

/** What a raw mesh is made from: the result as it stands and the way and quality asked. */
function rawKey(dir, mesh) {
  const h = readHeader(path.join(cleanDir(dir), 'result.s2cc'))
  return crypto.createHash('sha1').update(JSON.stringify([h.count, h.steps, h.bounds, mesh.method, mesh.quality])).digest('hex').slice(0, 16)
}

/**
 * The cloud made a mesh, into clean/mesh-raw.stl, unless the one there was made from the same: { file, triangles,
 * how (words), made (true when made now) }. call/tryCall: the engine's, its page reset.
 */
async function rawMesh({ dir, mesh, raw, call, tryCall, log, signal }) {
  const key = rawKey(dir, mesh)
  const file = rawFile(dir)
  if (raw?.key === key && fs.existsSync(file)) return { ...raw, made: false }
  const q = QUALITY[mesh.quality] ?? QUALITY.quick
  // The cloud as a PLY for the cloud readers, then as splats (normals from it, or estimated and turned out).
  const ply = path.join(cleanDir(dir), 'mesh-in.ply')
  const splats = path.join(cleanDir(dir), 'mesh-splats.stl')
  try {
    writePly(ply, readCloud(path.join(cleanDir(dir), 'result.s2cc')))
    const cloud = await cloudToSplatsApart(ply, splats, { log, signal, maxPoints: q.points })
    let how
    if (mesh.method === 'open') {
      const closed = await closeCloudApart(cloud.data, file, { signal })
      how = `closed by its normals, open where it was not scanned (${closed.openArea.toFixed(0)} mm² open, ${closed.inferredArea.toFixed(0)} mm² drawn across)`
    } else {
      await call('scan_open', { path: splats, discard: true, units: 'mm' })
      try {
        const w = await wrapCloud({ cloud, call, tryCall, log })
        await call('export_stl', { path: file })
        how = `one closed skin, gaps under ${w.gap} mm bridged`
      } catch (err) {
        if (signal?.aborted || err.code === 'cancelled') throw err
        log(`${err.message.split(':')[0]}. Closing it by its normals instead`)
        const closed = await closeCloudApart(cloud.data, file, { signal, all: true })
        how = `closed by its normals, ${closed.inferredArea.toFixed(0)} mm² drawn across where it was not scanned`
      }
    }
    log(`The mesh made from the cloud: ${how}`)
    return { key, file: RAW, how, made: true }
  } finally {
    for (const f of [ply, splats]) fs.rmSync(f, { force: true })
  }
}

/**
 * The mesh made and its steps played: returns what the job keeps as state.mesh.current — { triangles, closed, open,
 * volume, holes: { count, list: [{ number, across, perimeter, centre, fill }] }, doctor: { faults, kinds }, steps:
 * [{ id, did, error, ms }], files, how, at } — and the raw mesh's record (state.mesh.raw).
 */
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

export async function buildMesh({ dir, name, mesh, engine, settings, signal, log = () => {}, stage = () => {} }) {
  const call = async (tool, args) => whole(await engine.call(tool, args, { signal }))
  const tryCall = async (tool, args) => {
    try {
      return await call(tool, args)
    } catch (err) {
      if (err.code === 'cancelled') throw err
      log(`${tool} refused: ${err.message}`)
      return null
    }
  }
  await startEngine(engine, { log, signal })
  await call('session_reset', { discard: true })
  stage('mesh', 70)
  const raw = await rawMesh({ dir, mesh, raw: mesh.raw, call, tryCall, log, signal })
  await call('scan_open', { path: rawFile(dir), discard: true, units: 'mm' })
  const inspect = async (holeSize) => whole(await call('mesh_inspect', { pieceSize: 3, holeSize }))?.json ?? {}
  let now = await inspect(settings?.holeSize ?? 8)
  // The cloud's spacing, as its scans were read: what a smoothing's default size is reckoned from.
  const spacing = settings?.spacing ?? 0.3
  stage('mend', 80)
  const steps = []
  let edited = false
  for (const step of mesh.steps ?? []) {
    if (!step.enabled) continue
    const t = Date.now()
    try {
      const did = await MESH_OPS[step.op].apply({ call, mesh: { spacing, triangles: now.triangles ?? 0 } }, step.params)
      edited = true
      now = await inspect(settings?.holeSize ?? 8)
      steps.push({ id: step.id, did, triangles: now.triangles ?? null, ms: Date.now() - t })
    } catch (err) {
      if (err.code === 'cancelled') throw err
      steps.push({ id: step.id, error: err.message, ms: Date.now() - t })
      log(`Mesh step ${step.op} not applied: ${err.message}`)
    }
  }
  // Read back: the holes (each to fill at the size given, or to skip), Mesh Doctor's faults.
  stage('meshread', 90)
  const preview = (await tryCall('mesh_fill_holes_preview', { size: settings?.holeSize ?? 8 }))?.json ?? null
  const rims = Array.isArray(preview?.list) ? preview.list : []
  const doctor = (await tryCall('mesh_doctor', { holePerimeter: 10, pieceSize: 3, limit: 20 }))?.json ?? null
  const kinds = {}
  for (const k of ['nonManifoldEdges', 'nonManifoldVertices', 'duplicateTriangles', 'degenerateTriangles', 'flippedTriangles', 'smallHoles', 'smallPieces']) if (doctor?.[k]) kinds[k] = doctor[k].count ?? 0
  // Written: the engine's STL (and 3MF), then the others from it.
  const out = path.join(dir, 'out')
  const base = String(name || 'scan').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)
  const files = []
  const stl = path.join(out, `${base}_clean_mesh.stl`)
  if (edited) await call('mesh_export', { part: 'edited', path: stl, format: 'stl' })
  else fs.copyFileSync(rawFile(dir), stl)
  files.push(path.basename(stl))
  for (const format of mesh.formats ?? []) {
    if (format === 'stl') continue
    const f = path.join(out, `${base}_clean_mesh.${format}`)
    if (format === '3mf') {
      if (edited) await tryCall('mesh_export', { part: 'edited', path: f, format: '3mf' })
      else {
        await tryCall('export_stl', { path: f, format: '3mf' })
      }
    } else writeMeshAs(stl, f, format)
    if (fs.existsSync(f)) files.push(path.basename(f))
  }
  return {
    raw,
    current: {
      triangles: now.triangles ?? null,
      vertices: now.vertices ?? null,
      closed: now.open === 0,
      open: now.open ?? null,
      volume: now.volume ?? null,
      holes: { count: rims.length, list: rims.slice(0, 200).map((r) => ({ number: r.number, across: r.across, perimeter: r.perimeter, centre: r.centre, fill: r.fill })) },
      doctor: doctor ? { faults: doctor.faults ?? Object.values(kinds).reduce((a, b) => a + b, 0), kinds } : null,
      steps,
      files,
      how: raw.how,
      at: new Date().toISOString(),
    },
  }
}
