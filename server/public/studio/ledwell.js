// SPDX-License-Identifier: AGPL-3.0-only
// What the engine builds without a word and hardly anyone means: a loft whose
// sections were picked out of the order they lie in, which comes out as a
// solid running through itself, and a sweep led by a guide its section does
// not touch, which grows with the guide and never reaches it (PARITY.md X17).
// Said once it is built, by a preview and by OK. No page needed: node tests it.

import { t } from '../i18n.js'
import { lenText } from '../lengths.js'
import { piecePoints } from './handlemath.js'

const sub = (a, b) => a.map((x, i) => x - b[i])
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
/** So far round from one section to the next is back the way it came; a U turns by less from section to section. */
const BACK = Math.cos((150 * Math.PI) / 180)

/** A sketch's outline as runs of places in space. */
export const outlineOf = ({ frame, sketch }) => sketch.entities.filter((e) => !e.construction && e.kind !== 'point').map((e) => piecePoints(e).map(([a, b]) => frame.origin.map((x, i) => x + a * frame.basisU[i] + b * frame.basisV[i])))
/** The middle of the box round an outline. */
function middleOf(runs) {
  const all = runs.flat()
  return [0, 1, 2].map((i) => all.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [Infinity, -Infinity]).reduce((a, b) => (a + b) / 2))
}

/** The first section that lies back from the one before it: { name, before }, or null. sections: [{ name, runs }] in the order picked. */
export function outOfOrder(sections) {
  const at = sections.map((s) => middleOf(s.runs))
  for (let i = 2; i < at.length; i++) {
    const [a, b] = [sub(at[i - 1], at[i - 2]), sub(at[i], at[i - 1])]
    const l = Math.hypot(...a) * Math.hypot(...b)
    if (l > 1e-9 && dot(a, b) < BACK * l) return { name: sections[i].name, before: sections[i - 1].name }
  }
  return null
}

/** How far a line passes a section's outline by where it crosses its plane, mm; 0 where that is as good as touching, null where it does not cross it. */
export function passesBy(line, { frame, runs }) {
  const height = (p) => dot(sub(p, frame.origin), frame.normal)
  let best = null
  for (let i = 0; i < line.length; i++) {
    const h = height(line[i])
    if (i && Math.sign(h) !== Math.sign(height(line[i - 1]))) {
      const was = height(line[i - 1])
      const at = line[i - 1].map((x, k) => x + (was / (was - h)) * (line[i][k] - x))
      best = { h: 0, at }
      break
    }
    if (!best || Math.abs(h) < best.h) best = { h: Math.abs(h), at: line[i] }
  }
  const size = Math.max(...[0, 1, 2].map((i) => Math.max(...runs.flat().map((p) => p[i])) - Math.min(...runs.flat().map((p) => p[i]))))
  // It may begin a little beside the section; one that begins further along is not judged.
  if (!best || best.h > 0.5 * size) return null
  let off = Infinity
  for (const run of runs) {
    for (let i = 1; i < run.length; i++) {
      const d = sub(run[i], run[i - 1])
      const u = Math.max(0, Math.min(1, dot(sub(best.at, run[i - 1]), d) / (dot(d, d) || 1)))
      off = Math.min(off, Math.hypot(...sub(best.at, run[i - 1].map((x, k) => x + u * d[k]))))
    }
  }
  return off > 0.2 + 0.05 * size ? off : 0
}

const ids = (list) => (list ?? []).filter(Number.isInteger)

/** The words for a loft or a sweep as it was sent (value: its fields), none for any other kind or where it cannot be read. featureFull, runOf: a feature whole, and a line as places along it (session.js, curveline.js). */
export async function badlyLed(kind, value, { featureFull, runOf }) {
  const whole = async (id) => {
    const f = await featureFull(id)
    return { name: f.name, frame: f.frame, runs: outlineOf(f) }
  }
  try {
    if (kind === 'loft' && !value.closed && ids(value.sketches).length > 2) {
      const got = outOfOrder(await Promise.all(ids(value.sketches).map(whole)))
      return got ? [t('“{name}” lies back from “{before}”, the way the loft came: the body runs through itself. Put the sections in the order they lie in, from one end to the other.', got)] : []
    }
    if (kind === 'sweep' && ids(value.guides).length && Number.isInteger(value.profile)) {
      const section = await whole(value.profile)
      const said = []
      for (const id of ids(value.guides)) {
        const f = await featureFull(id)
        const line = await runOf(id, undefined, f.kind)
        const off = line && passesBy(line, section)
        if (off) said.push(t('“{name}” runs {far} beside the section, not on its edge: the section grows as the guide goes away from the path, and does not reach it.', { name: f.name, far: lenText(off, 1) }))
      }
      return said
    }
  } catch {
    /* read for these words alone */
  }
  return []
}
