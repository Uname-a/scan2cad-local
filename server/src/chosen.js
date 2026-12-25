// SPDX-License-Identifier: AGPL-3.0-only
// The sizes a sketch was given that were not measured (PARITY.md X14): "Size it
// all" and the numbers beside a dimension put a round or a standard one where
// the scan cannot tell it from its own, and hold level what lies so nearly. The
// windows say which (public/sketchsizes.js), kept beside the part; what the
// report lists is asked of the part itself, so that one undone, let go of or
// given another number since is not in it.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { mark } from '../public/i18n.js'

export const CHOSEN_FILE = 'sketch-chosen.json'
/** So many of one sketch, and so many sketches, are kept. */
const MOST = 500
const SKETCHES = 200
const HOWS = new Set(['round', 'standard', 'relation', 'zero'])

const bad = (message) => Object.assign(new Error(message), { code: 'bad', status: 400 })
const read = (dir) => {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, CHOSEN_FILE), 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** What was chosen in one sketch: { sketch: its id or name, chosen: [{ id, kind, how, was, v?, label? }] }, in place of what was said of it with the same numbers. */
export function noteChosen(dir, { sketch, chosen } = {}) {
  if (!['number', 'string'].includes(typeof sketch) || !Array.isArray(chosen) || chosen.length > MOST) throw bad('What was chosen is { sketch, chosen }.')
  const list = chosen.map((c) => {
    if (!Number.isInteger(c?.id) || !HOWS.has(c.how) || typeof c.kind !== 'string') throw bad('Each choice has its number, its kind and how it was made.')
    const n = (v) => (Number.isFinite(v) ? { v } : {})
    return { id: c.id, kind: c.kind.slice(0, 40), how: c.how, ...n(c.v), ...(Number.isFinite(c.was) ? { was: c.was } : {}), ...(typeof c.label === 'string' ? { label: c.label.slice(0, 200) } : {}) }
  })
  const all = read(dir)
  const had = all.find((x) => x.sketch === sketch)
  const ids = new Set(list.map((c) => c.id))
  const rest = (had?.chosen ?? []).filter((c) => !ids.has(c.id))
  writeFileAtomic(path.join(dir, CHOSEN_FILE), JSON.stringify([...all.filter((x) => x !== had), { sketch, chosen: [...rest, ...list].slice(-MOST) }].slice(-SKETCHES)))
}

/** Of what was chosen, what the part still has: [{ sketch: its name, id, kind, how, was, v, label }]. tryCall: the engine's tools, null where one refuses. */
export async function chosenIn(dir, tryCall) {
  const out = []
  for (const { sketch, chosen } of read(dir)) {
    if (!chosen?.length) continue
    const f = (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json
    if (f?.kind !== 'sketch' || f.suppressed) continue
    const now = new Map((f.sketch?.constraints ?? []).map((c) => [c.id, c]))
    for (const c of chosen) {
      const is = now.get(c.id)
      if (is?.kind === c.kind && (c.v === undefined ? is.value === undefined : Math.abs(is.value - c.v) < 1e-6)) out.push({ sketch: f.name, ...c })
    }
  }
  return out
}

const KINDS = {
  length: mark('a length'),
  distance: mark('a distance'),
  radius: mark('a radius'),
  diameter: mark('a diameter'),
  angle: mark('an angle'),
}
const num = (v) => String(Math.round(v * 1000) / 1000)

/** Them as the report's sentences: a line a size, and one a sketch for what was held level, square or on a plane of the part. t: the report's language. */
export function chosenWords(chosen, t) {
  const out = []
  const held = new Map()
  for (const c of chosen ?? []) {
    if (c.v === undefined) {
      held.set(c.sketch, (held.get(c.sketch) ?? 0) + 1)
      continue
    }
    const unit = c.kind === 'angle' ? '°' : ' mm'
    const a = { sketch: c.sketch, what: t(KINDS[c.kind] ?? mark('a size')), size: `${num(c.v)}${unit}`, was: `${num(c.was ?? c.v)}${unit}`, label: c.label ?? '' }
    out.push(c.how === 'standard' ? t('{sketch}: {what} taken as {size}, {label}; the scan reads {was}.', a) : t('{sketch}: {what} taken as {size}, the round size; the scan reads {was}.', a))
  }
  for (const [sketch, n] of held) out.push(t('{sketch}: held level, upright, square or on a plane of the part where the scan cannot tell it from that, {n} times.', { sketch, n }))
  return out
}
