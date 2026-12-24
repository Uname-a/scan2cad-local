// SPDX-License-Identifier: AGPL-3.0-only
// A body to cut out of a cleanup's mesh or join to it (CLEANUP.md K90), as the
// engine's boolean takes one: a STEP. A STEP file is moved to its place and
// written again; an STL is sewn into a solid of flat faces, which takes 2 KB a
// triangle, so only a light one is taken.

import fs from 'node:fs'
import { indexedMesh } from './files.js'

/** The most triangles an STL may have to be sewn into a solid: a STEP of 9 MB, which the engine takes 23 s to read. */
export const MOST_FACETS = 4000

let kernel = null
const theKernel = () => (kernel ??= import('occt-wasm').then(({ OcctKernel }) => OcctKernel.init()))

/**
 * An STL as text, for the kernel, which reads some small binary ones for text. Refused where it is too heavy to sew or
 * an edge has not a triangle on each side.
 */
function stlText(file) {
  const { positions, triangles } = indexedMesh(file)
  const n = triangles.length / 3
  if (!n) throw new Error('No triangles in this STL.')
  if (n > MOST_FACETS) throw new Error(`An STL of ${n.toLocaleString('en')} triangles is too heavy to cut away or join: at most ${MOST_FACETS.toLocaleString('en')}, or a STEP file.`)
  const open = new Set()
  const lines = ['solid body']
  for (let i = 0; i < n; i++) {
    const c = [...triangles.subarray(3 * i, 3 * i + 3)]
    c.forEach((a, k) => {
      const b = c[(k + 1) % 3]
      if (!open.delete(`${b} ${a}`)) open.add(`${a} ${b}`)
    })
    lines.push('facet normal 0 0 0', 'outer loop', ...c.map((v) => `vertex ${positions[3 * v]} ${positions[3 * v + 1]} ${positions[3 * v + 2]}`), 'endloop', 'endfacet')
  }
  if (open.size) throw new Error('This STL is not closed: it is no body.')
  return `${lines.join('\n')}\nendsolid body\n`
}

/** from: the body's file; to: the STEP written; shift: where it goes from where its file has it, mm. Returns { solids, volume }. */
export async function bodyStep(from, to, shift = [0, 0, 0]) {
  const isStl = /\.stl$/i.test(from)
  const text = isStl ? stlText(from) : fs.readFileSync(from, 'utf8')
  const k = await theKernel()
  const held = []
  const keep = (h) => (held.push(h), h)
  try {
    const read = keep(isStl ? k.importStl(text) : k.importStep(text))
    let solids = k.getSubShapes(read, 'solid').map(keep)
    if (!solids.length && isStl) {
      const whole = keep(k.sewAndSolidify(k.getSubShapes(read, 'face').map(keep), 1e-4))
      solids = k.isSolid(whole) ? [whole] : k.getSubShapes(whole, 'solid').map(keep)
    }
    if (!solids.length) throw new Error(isStl ? 'This STL is not closed: it is no body.' : 'No solid body in this STEP file.')
    const volume = solids.reduce((n, s) => n + Math.abs(k.getVolume(s)), 0)
    if (!(volume > 0)) throw new Error('This body has no volume.')
    const moved = solids.map((s) => (shift.some(Boolean) ? keep(k.translate(s, ...shift)) : s))
    fs.writeFileSync(to, k.exportStep(moved.length === 1 ? moved[0] : keep(k.makeCompound(moved))))
    return { solids: solids.length, volume }
  } finally {
    for (const h of held) {
      try {
        k.release(h)
      } catch {
        /* released with another */
      }
    }
  }
}
