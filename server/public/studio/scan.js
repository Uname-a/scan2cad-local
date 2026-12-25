// SPDX-License-Identifier: AGPL-3.0-only
// The whole scan in Studio's window (PARITY.md X3, X12): its triangles, fetched
// when a tool first wants them and kept for the session, in a worker that cuts
// and selects them (scan.worker.js). They are held as they lay when they were
// fetched; where the scan was moved since, what goes in and out here is moved
// with it (rigid.js), so that every place given or got is in the part's axes.

import { MeshTriangles } from '../mesh/meshselect.js'
import { api, jobId } from './api.js'
import { back, between, placed, pointed } from './rigid.js'
import { emit, on, session } from './session.js'

/** { n, mesh (MeshTriangles), geometry, pose } once read, or null. */
let whole = null
let coming = null
/** The scan in the state when it was last asked whether it is still the same. */
let asked = null

/** The scan's triangles as last read, or null: what may be used while a hand moves. */
export const scanNow = () => whole
/** Whether this scan has triangles at all. */
export const hasTriangles = () => session.state?.scan?.triangles > 0
/** The move from the scan as it was read to where it lies now, or null where it lies there. */
export const moved = () => (whole ? between(whole.pose, session.state?.scan?.pose ?? null) : null)

/** The scan's triangles, read where they are not yet, and again where the scan itself was changed; null where it has none. 'scan' is told when they are another's. */
export async function scanWhole() {
  if (!hasTriangles()) return null
  const now = JSON.stringify(session.state.scan)
  if (whole && asked === now) return whole
  coming ??= read(now).finally(() => (coming = null))
  return coming
}
async function read(now) {
  const { scan } = await api('studio/scan', { body: {} })
  if (!scan) return null
  if (whole?.n !== scan.n) {
    const mesh = new MeshTriangles(new URL('./scan.worker.js', import.meta.url))
    const geometry = await mesh.load({ stl: `/api/jobs/${jobId}/studio/scan/${scan.n}` })
    if (!geometry) {
      mesh.drop()
      return null
    }
    drop()
    whole = { n: scan.n, mesh, geometry, pose: scan.pose }
    asked = now
    emit('scan', whole)
  }
  asked = now
  return whole
}
function drop() {
  whole?.geometry.dispose()
  whole?.mesh.drop()
  whole = null
  asked = null
}
on('ended', drop)
on('opened', drop)

/** A plane of the part's as the triangles have it. */
const inMesh = (m, { origin, normal }) => (m ? { origin: placed(back(m), origin), normal: pointed(back(m), normal) } : { origin, normal })

/** How far places of the part, flat lists with the ways they look, lie from the scan's surface that looks their way, mm, NaN where there is none near; null where the scan has no triangles. */
export async function offTheScan(P, N) {
  const w = await scanWhole()
  if (!w) return null
  const m = moved()
  if (m) {
    const b = back(m)
    const each = (list, fn) => Array.from({ length: list.length / 3 }, (_, i) => fn(b, list.slice(3 * i, 3 * i + 3))).flat()
    ;[P, N] = [each(P, placed), each(N, pointed)]
  }
  return (await w.mesh.ask('off', { P, N })).d
}

/** Where a plane { origin, normal } cuts the scan: six numbers a piece, in the part's axes. Only once the scan is read (scanNow()). */
export async function cutAt(plane) {
  const m = moved()
  const got = await whole.mesh.ask('cut', { plane: inMesh(m, plane) })
  if (!got) return new Float32Array(0)
  if (m) {
    const E = got.ends
    for (let i = 0; i < E.length; i += 3) {
      const p = placed(m, [E[i], E[i + 1], E[i + 2]])
      E[i] = p[0]
      E[i + 1] = p[1]
      E[i + 2] = p[2]
    }
  }
  return got.ends
}
