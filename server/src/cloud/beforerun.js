// SPDX-License-Identifier: AGPL-3.0-only
// A scan cleaned before a CAD run models it (CLEANUP.md decision 5;
// Settings › Pipeline, cleaning.beforeRuns, off unless chosen): the scan
// checked as "Clean a scan" checks one, and only what is surely not the part
// taken away: the table or turntable it stood on, doubled layers, and in a
// point cloud the specks floating apart from it. Nothing is smoothed or
// thinned: the part is fitted to its points as scanned. A point cloud comes
// out as a cloud, which the run meshes as before; a mesh keeps its own
// triangles where all three corners were kept (kept.js). In a worker
// (work.js): the run's thread stays free.
//
// Marker blocks set round the part (clusters.js markerPieces) go from either,
// by a point on each that the check names, however large: a part scanned
// among them is modelled alone, not with the blocks and the mat joining them.
// Not where the cut runs through a mesh's triangles (CUT_THROUGH): a block is
// a shell of its own, a reduced mesh's far corners are not.
//
// Left to the run's own steps (Settings' "Remove marker dots" and "Remove
// floating specks"), which fill what they cut: marker dots, and a mesh's other
// loose pieces, told there by its triangles. Told here by the gaps between points,
// a reduced mesh's large flat triangles leave their corners apart, and its
// pieces taken cost 3 % of a MetroY bracket and 22 % of a CAD export; a point
// cloud's specks the run does not take before it meshes the cloud, and they
// cost a plate on its table 5 % within ±0.1 mm. Stray points by distance took
// 2 % of a plate's points, all at its edges, that the fit needs. Measured 2
// December 2026 on the reference bench and the real scans in testdata.

import fs from 'node:fs'
import { addStep, importScans, readState, replay, resultFile } from './clean.js'
import { readCloud } from './store.js'
import { checkCloud } from './analyse.js'
import { BUILT_IN, stepsFor } from './cleanpresets.js'
import { keptTrianglesOf } from './kept.js'
import { OPS } from './ops.js'

/** What is taken before modelling: the base, doubled layers and loose pieces, where the check finds them; nothing else. */
export const RUN_PRESET = { ...BUILT_IN[1], name: 'Before modelling', markers: false, strays: 'off', smooth: 0, simplify: 0, mesh: false }

/**
 * A point cloud's loose pieces under this % of the part's points go: specks, not a piece of the part the scan left
 * apart (Clean a scan's own one click takes those under 15 %, which took a deep bore's wall the scan cut off).
 */
export const ISOLATE_RATE = 1

/** Below this share of the points kept, the cleaning is not trusted: the run goes on with the scan as it is. */
export const LEAST_KEPT = 0.01

/**
 * A part stands on its base: what is kept reaches down to within this of the base's plane, mm, or the base is not
 * trusted and the run goes on with the scan as it is, as with the setting off. A flat part with a loose piece 20 mm
 * above it was read as a table under a small part; a plate on its table reached down to 0.2 mm of it. Where two marker
 * blocks or more stand on it (within this too), the base is real though the part does not reach it: fc8168ec's cup
 * stood 14.3 mm over its turntable, on something the scan did not see.
 */
export const BASE_REACH = 5

/**
 * Marker blocks taken from a mesh are trusted where at most this share of the triangles that went had a corner that
 * stayed. Revo's tx22 among its blocks: 0.15 %. Three finished meshes whose corners stand apart read as set among
 * blocks: 31 % (a gear), 58 % (the fulcrum, which lost 41 % of its triangles) and 69 % (a charger's case).
 */
export const CUT_THROUGH = 0.05

/** How near the points come to a plane ({ point, normal }), mm: the least distance along its normal. */
export function nearestTo(cloud, { point, normal }) {
  const P = cloud.positions
  let least = Infinity
  for (let i = 0; i < cloud.count; i++) {
    const d = (P[3 * i] - point[0]) * normal[0] + (P[3 * i + 1] - point[1]) * normal[1] + (P[3 * i + 2] - point[2]) * normal[2]
    if (Math.abs(d) < least) least = Math.abs(d)
  }
  return least
}

/**
 * The scan in file cleaned in workDir (made, and taken away after), written to out: a PLY cloud, or for a mesh
 * (mesh: true) a binary STL of its own triangles; both in mm. Returns { used, why?, points, kept, steps: [{ op,
 * words, removed }], found: [check words], units, unitsFrom, triangles? }. used false: out not written, and why.
 */
export function cleanForRun({ file, workDir, out, units = null, mesh = false, blocks = true }, log = () => {}) {
  fs.rmSync(workDir, { recursive: true, force: true })
  try {
    const scans = importScans(workDir, [file], { units })
    let state = { ...readState(workDir), scans }
    const total = scans[0].count
    const told = { points: total, units: scans[0].units, unitsFrom: scans[0].unitsFrom }
    // The check reads the scan as it stands: the result, here every point.
    replay(workDir, state)
    const check = checkCloud(workDir)
    // Loose pieces only in a point cloud, and only specks: a mesh's are the run's, told by its triangles. Marker blocks
    // the check named (by a point on each) go from either, and nothing else does by size from a mesh.
    // The check names the marker pieces first, then the other pieces standing apart (analyse.js, K75): a mesh loses
    // only the first.
    for (const { op, params: found } of stepsFor(check, RUN_PRESET)) {
      const params = op === 'isolate' && mesh ? { ...found, remove: (found.remove ?? []).slice(0, check.markerPieces ?? 0) } : found
      if (op === 'isolate' && mesh && !(blocks && params.remove.length)) continue
      state = addStep(state, { op, params: op === 'isolate' ? { ...params, rate: mesh ? 0 : ISOLATE_RATE } : params, by: 'app' }).state
    }
    // A cloud written out as cleaned, in mm, read by the run as any PLY cloud; taken back below where not used.
    const cur = replay(workDir, state, { ply: mesh ? null : out, log })
    const steps = cur.steps.map((st) => {
      const { op, params } = state.steps.find((x) => x.id === st.id) ?? {}
      const words = op === 'isolate' && params?.remove?.length ? (mesh ? 'Remove marker blocks' : 'Remove marker blocks and loose pieces') : (OPS[op]?.words ?? op)
      return { op, words, removed: st.before - st.after, ...(st.error ? { error: st.error } : {}), ...(op === 'base' && st.did?.plane ? { plane: st.did.plane } : {}) }
    })
    const base = { ...told, kept: cur.count, steps, found: check.words }
    const unused = (why) => {
      fs.rmSync(out, { force: true })
      return { ...base, used: false, why }
    }
    if (cur.count === total) return unused('nothing to take away')
    if (cur.count < LEAST_KEPT * total) return unused(`it would keep only ${cur.count.toLocaleString('en')} of ${total.toLocaleString('en')} points`)
    const result = readCloud(resultFile(workDir))
    const plane = steps.find((s) => s.plane)?.plane
    if (plane) {
      const gap = nearestTo(result, plane)
      const blocksStand = check.blocks >= 2 && check.blocksOnBase !== null && check.blocksOnBase <= BASE_REACH
      if (gap > BASE_REACH && !blocksStand) return unused(`what it took for a base is ${gap.toFixed(1)} mm from the rest, which does not stand on it: maybe a flat part`)
      if (gap > BASE_REACH) log(`The part stands ${gap.toFixed(1)} mm off the base, but the marker blocks stand on it: the base taken`)
    }
    if (!mesh) return { ...base, used: true }
    const t = keptTrianglesOf({ scans, result, fileOf: () => file, out })
    if (t.cut > CUT_THROUGH * (t.of - t.kept) && steps.some((s) => s.op === 'isolate' && s.removed > 0)) {
      log('What reads as marker blocks round the part is joined to it by the mesh’s own triangles: left')
      fs.rmSync(out, { force: true })
      return cleanForRun({ file, workDir, out, units, mesh, blocks: false }, log)
    }
    return { ...base, used: true, triangles: { kept: t.kept, of: t.of } }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}

/** A run's preparation line for what was taken (report.js prep): { step, note }. name: a piece's, for a part in pieces. */
export function describeCleaned(r, name = null) {
  const what = (w) => w.replace(/^Remove /, '').replace(/^./, (c) => c.toLowerCase())
  const taken = r.steps.filter((s) => s.removed > 0).map((s) => `${what(s.words)} (${s.removed.toLocaleString('en')})`)
  const share = r.points ? ((100 * (r.points - r.kept)) / r.points).toFixed(1) : '0'
  return {
    step: `cleaned ${name ?? 'the scan'} first (Settings: clean the scan before modelling): ${(r.points - r.kept).toLocaleString('en')} of ${r.points.toLocaleString('en')} points taken away, ${share} %${taken.length ? `: ${taken.join(', ')}` : ''}`,
    note: r.triangles ? `the scan's own triangles kept where all three corners were: ${r.triangles.kept.toLocaleString('en')} of ${r.triangles.of.toLocaleString('en')}` : undefined,
  }
}
