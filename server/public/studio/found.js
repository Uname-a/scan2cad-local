// SPDX-License-Identifier: AGPL-3.0-only
// Lines and planes the engine finds on the scan's own points (PARITY.md X10):
// what it is asked for the axis some surface is turned about, the way some
// walls are pulled and a plane across the view, and how sure what it found is.
// Where the scan tells a line only weakly it is a guess, said on the line and
// on whatever is made on it. No page needed: node tests it.

import { t } from '../i18n.js'
import { num } from '../format.js'
import { lenText } from '../lengths.js'
import { cross, dot, unit } from './surfit.js'

const r5 = (v) => Math.round(v * 1e5) / 1e5 + 0
const r9 = (v) => Math.round(v * 1e9) / 1e9 + 0

/** The axis these points of the scan are turned about, or the way they are pulled, as a line kept to them: it goes along when the scan is aligned again. */
export const turnedOf = (vertices, name) => ({ kind: 'line', method: 'line-turned-axis', vertices: [...vertices], name })
export const pulledOf = (vertices, name) => ({ kind: 'line', method: 'line-pull-direction', vertices: [...vertices], name })
/** The one axis or pull of elements fitted already: found again when one of them is. */
export const ofElements = (method, list, name) => ({ kind: 'line', method, refs: list.map((e) => e.id), name })

/** The plane through a line drawn over the view, seen edge on: at, a place on it; normal, its way; view, the way it was looked along; size, how long the line is taken to be. */
export function viewLineOf({ at, normal, view, size, name }) {
  const n = unit(normal)
  const seen = unit(view.map((v, i) => v - dot(view, n) * n[i]))
  const along = unit(cross(seen, n))
  const [a, b] = [-1, 1].map((s) => at.map((v, i) => r5(v + (s * size * along[i]) / 2)))
  return { kind: 'plane', method: 'plane-view-line', params: { x1: a[0], y1: a[1], z1: a[2], x2: b[0], y2: b[1], z2: b[2], vx: r9(seen[0]), vy: r9(seen[1]), vz: r9(seen[2]) }, name }
}

/** How sure an element found on the scan is, as the engine has it, or null for any other. */
export const foundIn = (e) => (e?.source?.type === 'constructed' ? (e.source.found ?? null) : null)

/** The mark in its name of a line the app read itself where nothing better was to be had: elements of numbers carry nothing else. */
const OWN_GUESS = /\((?:a guess)\)(?: \d+)?$/
export const guessed = (name) => `${name} (a guess)`

/** The element among this one and all it is made of that is only a guess, or null. */
export function guessUnder(e, elements, seen = new Set()) {
  if (!e || seen.has(e.id)) return null
  seen.add(e.id)
  if (foundIn(e)?.guess || (e.source?.method === 'line-coords' && OWN_GUESS.test(e.name))) return e
  for (const id of e.source?.refs ?? []) {
    const under = guessUnder(elements.find((x) => x.id === id), elements, seen)
    if (under) return under
  }
  return null
}

/** The elements a feature names, by their ids: { kind: 'element' | 'plane', id } anywhere in it. Of a sketch its plane alone, on which it was drawn. */
export function elementsOf(feature) {
  const out = new Set()
  const look = (v) => {
    if (!v || typeof v !== 'object') return
    if (Array.isArray(v)) return void (typeof v[0] === 'object' && v.forEach(look))
    if (['element', 'plane'].includes(v.kind) && typeof v.id === 'number') out.add(v.id)
    Object.values(v).forEach(look)
  }
  if (feature?.kind === 'sketch') look(feature.plane)
  else Object.values(feature ?? {}).forEach(look)
  if (feature?.kind === 'extract' && typeof feature.element === 'number') out.add(feature.element)
  return [...out]
}
/** The guesses a feature stands on. */
export const guessesUnder = (feature, elements) => [...new Set(elementsOf(feature).map((id) => guessUnder(elements.find((e) => e.id === id), elements)).filter(Boolean))]

const deg = (v) => `${num(v, v < 0.1 ? 3 : 2)}°`
const AXES = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }
/** An axis of the part a guess may well have meant: within what the guess may be off by, a degree at most. */
function meant({ fit }, errorDeg) {
  const dir = unit(fit?.dir ?? fit?.direction ?? [0, 0, 0])
  if (!dir) return null
  const near = Object.entries(AXES).map(([axis, a]) => ({ axis, off: (Math.acos(Math.min(1, Math.abs(dot(a, dir)))) * 180) / Math.PI })).sort((a, b) => a.off - b.off)[0]
  return near.off <= Math.min(1, 2 * errorDeg) ? near : null
}

/** How sure a found line is, in sentences; '' for what was not found. */
export function foundSaid(e) {
  const f = foundIn(e)
  if (!f || f.errorDeg === undefined) return ''
  const turned = f.turnDeg !== undefined
  const good = turned ? t('good to about {deg} and {mm}', { deg: deg(f.errorDeg), mm: lenText(f.errorMm, 3) }) : t('good to about {deg}', { deg: deg(f.errorDeg) })
  if (!f.guess) return [t('Read off the scan, {good}.', { good }), f.parts === 'unchecked' ? t('Too little of the scan to check it one part against another.') : ''].filter(Boolean).join(' ')
  const why = f.parts === 'apart' ? (turned ? t('Parts of this surface have other axes: choose one turned shape alone.') : t('Parts of these walls are pulled other ways: leave out what does not belong.')) : f.assumed ? t('The walls were taken to have no draft, which these few cannot show.') : turned ? t('Too little of the turn is there: add more of the same turned shape.') : t('Too little of the walls is there: add walls that face other ways.')
  const near = meant(e, f.errorDeg)
  return [t('A guess: {good}.', { good }), why, near ? t('The {axis} axis is {off} off it: use that if it was meant.', { axis: near.axis, off: deg(near.off) }) : ''].filter(Boolean).join(' ')
}

/** What an element's row says of it: nothing, or that it is a guess, or stands on one. */
export function guessNote(e, elements) {
  const under = guessUnder(e, elements)
  if (!under) return null
  if (under.id !== e.id) return { note: t('on a guess'), title: t('It is made on {name}, which is a guess.', { name: under.name }) }
  return { note: t('a guess'), title: foundSaid(e) || t('A guess: the scan shows too little of this face to tell its axis. Check it before anything is made on it.') }
}
