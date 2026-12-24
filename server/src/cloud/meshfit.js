// SPDX-License-Identifier: AGPL-3.0-only
// The mesh made to fit, for a copy that is printed (CLEANUP.md K90): a
// clearance, a wall, a length, a repeating part longer, a bore to size, a
// body cut away or joined; and a copy at another scale (SCANRULER-0.15.md
// SR9), which is a file of its own: the mesh stays the part's true size. Mesh
// steps like the others (meshops.js), each number given to the engine.

import fs from 'node:fs'
import path from 'node:path'
import { scaledName, markScaled } from '../scaledcopy.js'
import { stlMeasures } from './files.js'

const ALONG = ['X', 'Y', 'Z']
const oneOf = (v, all, dflt, what) => {
  if (v === undefined || v === null || v === '') return dflt
  if (!all.includes(v)) throw new Error(`${what}: ${all.join(', ')}.`)
  return v
}
const need = (v, what) => {
  if (v === null || v === undefined) throw new Error(`${what}: a number.`)
  return v
}
const r3 = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null)

/** A body's file as a step names it: a STEP or an STL kept with the cleanup, no path. */
export function bodyFile(name) {
  const n = path.basename(String(name ?? '').replaceAll('\\', '/'))
  if (!/^[^<>:"|?*\x00-\x1f]+\.(step|stp|stl)$/i.test(n)) throw new Error('A body: a STEP or an STL file.')
  return n
}
export const bodiesDir = (jobDir) => path.join(jobDir, 'clean', 'bodies')

/** The steps, made with meshops.js's own readers of a number, a point and a note. */
export const fitOps = ({ num, point, noteOf }) => ({
  clearance: {
    words: 'Give it clearance',
    check: (p) => ({ distance: num(p?.distance, 0.01, 10, 0.2, 'Clearance, mm'), direction: oneOf(p?.direction, ['shrink', 'expand'], 'shrink', 'Which way'), note: noteOf(p) }),
    async apply({ call }, p) {
      await call('mesh_offset', { direction: p.direction, distance: p.distance })
      return { moved: p.distance }
    },
  },
  hollow: {
    words: 'Hollow it to a wall',
    check: (p) => ({ thickness: num(p?.thickness, 0.1, 100, 1.2, 'Wall, mm'), mode: oneOf(p?.mode, ['hollow', 'thicken'], 'hollow', 'How'), side: oneOf(p?.side, ['in', 'out', 'both'], 'in', 'Side'), note: noteOf(p) }),
    async apply({ call, unfold }, p) {
      const e = (await call('mesh_shell', { thickness: p.thickness, mode: p.mode, ...(p.mode === 'thicken' ? { side: p.side } : {}) }))?.json?.edit ?? null
      if (p.mode === 'hollow') await unfold?.()
      return { wall: p.thickness, volume: r3(e?.volume) }
    },
  },
  stretch: {
    words: 'Stretch it at a cut',
    check(p) {
      const amount = need(num(p?.amount, -10000, 10000, null, 'By, mm'), 'By, mm')
      if (!amount) throw new Error('By, mm: more or less than 0.')
      return { along: oneOf(p?.along, ALONG, 'X', 'Along'), at: num(p?.at, -1e6, 1e6, null, 'Cut at, mm'), amount, note: noteOf(p) }
    },
    async apply({ call }, p) {
      await call('mesh_stretch', { along: p.along, amount: p.amount, ...(p.at !== null ? { at: p.at } : {}) })
      return {}
    },
  },
  repeat: {
    words: 'Lengthen a repeating part',
    check(p) {
      const count = need(num(p?.count, -1000, 1000, 1, 'Units'), 'Units')
      if (!count || !Number.isInteger(count)) throw new Error('Units: a whole number to put in, or below 0 to take out.')
      return { along: oneOf(p?.along, ALONG, null, 'Along'), count, note: noteOf(p) }
    },
    async apply({ call }, p) {
      await call('mesh_magic_extend', { count: p.count, ...(p.along ? { along: p.along } : {}) })
      return {}
    },
  },
  // SR14: a round hole or boss the engine found on the mesh, to another diameter.
  bore: {
    words: 'Resize a hole or boss',
    check: (p) => ({ at: point(p?.at, 'A hole or boss'), current: num(p?.current, 0.01, 10000, null, 'Its diameter now, mm'), diameter: need(num(p?.diameter, 0.01, 10000, null, 'New diameter, mm'), 'New diameter, mm'), mode: oneOf(p?.mode, ['move', 'boolean'], 'move', 'How'), note: noteOf(p) }),
    async apply({ call }, p) {
      await call('mesh_resize_bore', { at: p.at, diameter: p.diameter, mode: p.mode, ...(p.current ? { current: p.current } : {}) })
      return { from: p.current, to: p.diameter }
    },
  },
  // Another body, a STEP or a light STL kept with the cleanup, moved by `shift` from where its file has it.
  body: {
    words: 'Cut away or join a body',
    check: (p) => ({ file: bodyFile(p?.file), how: oneOf(p?.how, ['subtract', 'add', 'intersect'], 'subtract', 'How'), shift: p?.shift ? point(p.shift, 'Moved by') : [0, 0, 0], note: noteOf(p) }),
    async apply({ call, body }, p) {
      const step = await body(p)
      const keys = async () => ((await call('mesh_parts', {}))?.json?.solids ?? []).map((s) => s.key)
      const before = new Set(await keys())
      await call('reverse_import_step', { path: step })
      const solids = (await keys()).filter((k) => !before.has(k))
      if (!solids.length) throw new Error(`No body in ${p.file}.`)
      const e = (await call('mesh_boolean', { op: p.how, solids }))?.json?.edit ?? null
      return { bodies: solids.length, volume: r3(e?.volume) }
    },
  },
  // SR9: no change to the mesh; made of it once every other step is done (scaledCopies).
  scaled: {
    words: 'A copy at another scale',
    check(p) {
      const factor = need(num(p?.factor, 0.01, 100, 0.5, 'Scale'), 'Scale')
      if (Math.abs(factor - 1) < 1e-4) throw new Error('Scale: another than 100 %.')
      return { factor, minWall: num(p?.minWall, 0, 20, 0.8, 'Walls at least, mm'), minTopBottom: num(p?.minTopBottom, 0, 20, 0.6, 'Tops and bottoms at least, mm'), grow: oneOf(p?.grow, ['hidden', 'both'], 'hidden', 'Which face'), note: noteOf(p) }
    },
  },
})

/**
 * Walls are thickened face by face, each measured against the others: over this many triangles the mesh is first made
 * lighter, within this of itself, mm on the copy. A printer lays 0.05 mm at its finest.
 */
const LIGHTEN_OVER = 5000
const LIGHTEN_BY = 0.01

/**
 * The copies asked for, each made of the mesh as written (stl), a file beside it that says its scale: { made: [{ id,
 * did, error, ms }], files }. call: a tool on the engine; formats: the mesh's. The engine is left with the last copy.
 */
export async function scaledCopies({ steps, stl, out, base, formats = [], call, log = () => {}, fatal = () => false }) {
  const made = []
  const files = []
  // Those of a run before, whatever their scale: a step taken out takes its copy too.
  for (const f of fs.readdirSync(out)) if (f.startsWith(`${base}_scaled_`) && /pct\.(stl|3mf)$/i.test(f)) fs.rmSync(path.join(out, f), { force: true })
  for (const { id, params: p } of steps) {
    const t = Date.now()
    try {
      await call('scan_open', { path: stl, discard: true, units: 'mm' })
      const from = (await call('mesh_inspect', { pieceSize: 3, holeSize: 8 }))?.json?.triangles ?? 0
      let lighter = null
      if (p.factor < 1 && from > LIGHTEN_OVER) {
        const l = (await call('mesh_reduce', { tolerance: +(LIGHTEN_BY / p.factor).toPrecision(3), maxTriangles: from }))?.json?.reduced
        if (l && l.triangles < from) {
          await call('mesh_apply_reduced', {})
          lighter = { from, to: l.triangles, strays: r3(l.p999 * p.factor) }
        }
      }
      const e = (await call('mesh_smart_scale', { factor: p.factor, minWall: p.minWall, minTopBottom: p.minTopBottom, grow: p.grow }))?.json ?? {}
      const file = path.join(out, `${scaledName(base, p.factor)}.stl`)
      await call('mesh_export', { part: 'edited', path: file, format: 'stl' })
      markScaled(file, p.factor)
      const its = [file]
      if (formats.includes('3mf')) {
        const as3mf = file.replace(/stl$/, '3mf')
        await call('mesh_export', { part: 'edited', path: as3mf, format: '3mf' })
        its.push(as3mf)
      }
      const now = (await call('mesh_inspect', { pieceSize: 3, holeSize: 8 }))?.json ?? {}
      const { min, max } = stlMeasures(file).box
      const r = e.report ?? {}
      const did = {
        files: its.map((f) => path.basename(f)),
        factor: p.factor,
        size: max.map((v, a) => r3(v - min[a])),
        closed: now.open === 0,
        triangles: r.triangles ?? null,
        // What thickening did, as the engine has it: triangles whose wall grew, the thinnest wall the scale left and the
        // furthest a face moved; those a narrow gap, or being thin already, kept under the limits.
        thickened: r.thickened ?? null,
        thinnestScaled: r3(r.thinnestScaled ?? NaN),
        maxMove: r3(r.maxMove ?? NaN),
        short: r.short ?? null,
        thinnest: r3(r.thinnest ?? NaN),
        keptThin: r.keptThin ?? null,
        lighter,
      }
      files.push(...did.files.filter((f) => !files.includes(f)))
      made.push({ id, did, ms: Date.now() - t })
      log(`A copy at ${+(100 * p.factor).toFixed(2)} %: ${did.files[0]}, ${did.size.join(' × ')} mm, ${did.closed ? 'closed' : 'open'}${did.thickened ? `, ${did.thickened.toLocaleString('en')} triangles of its walls thickened` : ''}`)
    } catch (err) {
      if (fatal(err)) throw err
      made.push({ id, error: err.message, ms: Date.now() - t })
      log(`Mesh step scaled not applied: ${err.message}`)
    }
  }
  return { made, files }
}

/** The mesh's round holes and bosses for the list, the widest wall first, as the engine finds them; [] where it cannot. */
export const boresOf = (answer) =>
  (answer?.json?.bores ?? []).slice(0, 200).map((b) => ({ kind: b.kind, at: b.at.map(r3), axis: b.axis.map(r3), diameter: r3(b.diameter), length: r3(b.length), sweep: b.sweep }))
