// SPDX-License-Identifier: AGPL-3.0-only
// Writes the synthetic reference parts' scans and their reference sizes:
//   node bench/make.mjs [--out <folder>] [part ...]
// Each part gets a folder: its scan (an STL mesh, or a PLY point cloud as
// Revo Scan exports one) and reference.json — the sizes it truly has, placed
// in the scan's coordinates, for bench/run.mjs to score a model against.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { drawPart, pngOf } from './photo.js'
import { PARTS, NOISE_MM, makeScan, makeSecond, posedDim, truthVolume } from './parts.js'

export const DEFAULT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../testdata/reference')

export function writeStl(file, { positions: P, triangles: T }) {
  const n = T.length / 3
  const buf = Buffer.alloc(84 + n * 50)
  buf.write('Scan2CAD Local reference part', 0, 'latin1')
  buf.writeUInt32LE(n, 80)
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50
    const v = [T[3 * t], T[3 * t + 1], T[3 * t + 2]].map((i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]])
    const e1 = [0, 1, 2].map((k) => v[1][k] - v[0][k])
    const e2 = [0, 1, 2].map((k) => v[2][k] - v[0][k])
    const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...nn) || 1
    nn.forEach((c, k) => buf.writeFloatLE(c / l, o + 4 * k))
    v.flat().forEach((c, k) => buf.writeFloatLE(c, o + 12 + 4 * k))
  }
  fs.writeFileSync(file, buf)
}

/** The scan's points with their normals, as Revo Scan writes a point cloud: binary PLY, no faces. */
export function writePly(file, { positions: P, normals: N }) {
  const n = P.length / 3
  const head = `ply\nformat binary_little_endian 1.0\ncomment Scan2CAD Local reference part\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nend_header\n`
  const body = Buffer.alloc(n * 24)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    body.writeFloatLE(P[3 * i + k], i * 24 + 4 * k)
    body.writeFloatLE(N[3 * i + k], i * 24 + 12 + 4 * k)
  }
  fs.writeFileSync(file, Buffer.concat([Buffer.from(head, 'latin1'), body]))
}

/** Makes one part's folder; returns its reference.json path. */
export function makePart(id, dir = DEFAULT_DIR) {
  const def = PARTS[id]
  if (!def) throw new Error(`No reference part "${id}" (there are: ${Object.keys(PARTS).join(', ')})`)
  const folder = path.join(dir, id)
  fs.mkdirSync(folder, { recursive: true })
  const scan = makeScan(def)
  const file = `${id}.${def.format ?? 'stl'}`
  if ((def.format ?? 'stl') === 'ply') writePly(path.join(folder, file), scan)
  else writeStl(path.join(folder, file), scan)
  // A second scan of it, of what the first did not see (run.mjs --second, ROADMAP.md B8).
  const second = def.second ? `${id}-second.stl` : null
  if (second) writeStl(path.join(folder, second), makeSecond(def))
  // Photos of the true part, for what its scan does not show (ROADMAP.md A10).
  const photos = (def.photos ?? []).map(({ shows, note, ...view }, k) => {
    const name = `${id}-photo${k + 1}.png`
    fs.writeFileSync(path.join(folder, name), pngOf(drawPart(def, view)))
    return { file: name, shows, note }
  })
  const ref = {
    title: def.title,
    why: def.why,
    synthetic: id,
    scan: file,
    ...(second ? { second } : {}),
    ...(photos.length ? { photos } : {}),
    units: 'mm',
    noiseMm: NOISE_MM,
    job: def.job ?? {},
    truth: { volume: Number(truthVolume(def).toFixed(2)) },
    dims: def.dims.map((d) => posedDim(d, def.pose)),
  }
  const out = path.join(folder, 'reference.json')
  fs.writeFileSync(out, JSON.stringify(ref, null, 2) + '\n')
  return out
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const o = args.indexOf('--out')
  const dir = o >= 0 ? path.resolve(args.splice(o, 2)[1]) : DEFAULT_DIR
  const ids = args.length ? args : Object.keys(PARTS)
  for (const id of ids) {
    const t0 = Date.now()
    console.log(`${id}: ${path.relative(process.cwd(), makePart(id, dir))} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  }
}
