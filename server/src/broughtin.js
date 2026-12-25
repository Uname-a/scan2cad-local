// SPDX-License-Identifier: AGPL-3.0-only
// What a CAD script cannot build, brought in as its body (PARITY.md X38). The
// steps up to a feature no script makes (a thread, a sweep, a patch network, a
// fitted surface) are built natively; the body as it stands after it comes in
// from a STEP at that point of the tree, and the steps after it work on that.
//
// The bodies are read off the engine as the part is finished (bringbodies.js)
// and kept in the part's tree: tree.brought, one entry per feature,
//   { feature: id, bodies: [{ id, name, step }], there: [numbers of the bodies the part had just after it] }
// step the STEP packed (packStep). bodies [] where nothing of it need stand by itself: a sheet, which is no solid, or
// a body replaced by a later one before anything works on it.

import zlib from 'node:zlib'

/** The most one body's STEP may take in a script, packed, bytes: a plan of more than 64 MB is refused by the Fusion add-in (client.py MAX_BYTES). */
export const MOST_PACKED = 12 * 1024 * 1024

/** A STEP as it goes into a script: deflated, base64. Its day is taken out, so that the same body is the same text. */
export function packStep(text) {
  const same = Buffer.from(text, 'latin1').toString('latin1').replace(/(FILE_NAME\s*\([^;]*?)'\d{4}-\d\d-\d\dT[^']*'/, "$1'1970-01-01T00:00:00'")
  return zlib.deflateSync(Buffer.from(same, 'latin1'), { level: 9 }).toString('base64')
}
export const unpackStep = (step) => zlib.inflateSync(Buffer.from(step, 'base64')).toString('latin1')

const square = (n) => Array.isArray(n) && n.some((v) => Math.abs(Math.abs(v) - 1) < 1e-6)
const drawn = (steps, name) => steps.find((s) => s.kind === 'sketch' && s.name === name)

/** What one program alone cannot build of the steps, known before it is run: why, or null. */
export const CANNOT = {
  freecad: (s) => (s.kind === 'extrude' && s.upTo && !(Number.isFinite(s.from) && Number.isFinite(s.to)) ? `${s.upTo.kind === 'toBody' ? 'up to' : 'from'} a body — ${s.upTo.why}` : null),
  // Fusion's parametric designs take a plane square to an axis alone (runner.py plane_for), and a hole on a face.
  fusion: (s, steps) => {
    if ((s.kind === 'extrude' || s.kind === 'revolve') && !square(drawn(steps, s.sketch)?.frame?.normal)) return 'its sketch leans to the axes'
    if ((s.kind === 'draft' || s.kind === 'mirror') && !square(s.normal)) return 'its plane leans to the axes'
    // A spur gear is a sketch of its teeth and an extrude (cadscript.js gearsAsSketches); a helical one no sketch makes.
    if (s.kind === 'gear') return s.helical ? 'a helical gear' : square(s.frame.normal) ? null : 'its outline leans to the axes'
    return s.kind === 'hole' && s.from === 'axis' ? 'a hole along a leaning axis' : null
  },
}

/** The steps less the sketches Fusion cannot draw (leaning to the axes) that only a body brought in was made from. */
export const drawable = (steps, program) => (program === 'fusion' ? steps.filter((s) => s.kind !== 'sketch' || square(s.frame.normal) || steps.some((t) => t.sketch === s.name) || !steps.some((t) => t.kind === 'body')) : steps)

/** A body's number in its key ("b12.01"): the feature it is numbered by, or null. */
export const familyOf = (key) => {
  const n = Number(String(key ?? '').replace(/^b/, ''))
  return String(key ?? '') !== '' && Number.isFinite(n) ? Math.floor(n) : null
}

/** The bodies a step works on, by the features they are numbered by. */
function worksOn(s) {
  const keys = s.kind === 'sketch' ? [s.stand?.face] : [s.body, s.target, s.upTo?.body, ...(s.tools ?? [])]
  return new Set(keys.map(familyOf).filter((n) => n !== null))
}

/**
 * The steps less each body that a later one replaces before anything works on it: a thread and the round after it are
 * one body, not two. The one that stays has the others' names (also).
 */
export function settle(steps) {
  const out = [...steps]
  for (let i = out.length - 1; i >= 0; i--) {
    const s = out[i]
    if (s.kind !== 'body') continue
    const mine = s.bodies.map((b) => familyOf(b.key))
    const j = out.findIndex((t, k) => {
      if (k <= i) return false
      if (t.kind !== 'body') return mine.some((n) => worksOn(t).has(n))
      const now = new Set(t.bodies.map((b) => familyOf(b.key)))
      return mine.some((n) => now.has(n))
    })
    const t = j > i ? out[j] : null
    if (t?.kind !== 'body') continue
    const now = new Set(t.bodies.map((b) => familyOf(b.key)))
    if (!mine.every((n) => now.has(n) || (t.there && !t.there.includes(n)))) continue
    out[j] = { ...t, also: [...(s.also ?? []), { name: s.name, why: s.why }, ...(t.also ?? [])] }
    out.splice(i, 1)
  }
  return out
}

/** The bodies a feature leaves changed or makes, by number, before the engine is asked: numberOf(ref) a body's number. */
export function touchedBy(f, numberOf) {
  const made = f.result?.bodies
  if (Array.isArray(made) && made.length) return made.map(Math.floor)
  const refs = f.op === 'new' || f.join === false ? [] : [f.body, f.target].filter((r) => r != null).map(numberOf).filter((n) => n !== null)
  return refs.length ? refs : [f.id]
}

/** What was brought in, in words: "Thread M10: a thread". */
export const broughtWords = (steps) => steps.filter((s) => s.kind === 'body').flatMap((s) => [...(s.also ?? []), s]).map((s) => `${s.name}: ${s.why}`)
