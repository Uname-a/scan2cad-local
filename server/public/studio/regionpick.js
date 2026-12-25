// SPDX-License-Identifier: AGPL-3.0-only
// A region of the scan as a pick, everywhere (PARITY.md X6): what a field of a
// tool takes of one — the element fitted to all of it, its plane, the axis it
// is turned about, the way it is pulled, its points — and what a region picked
// with no tool open offers for its kind. What is made for that is an ordinary
// element of the engine's, a step of undo of its own.

import { t } from '../i18n.js'
import { fail, notify } from '../ui.js'
import { foundIn, foundSaid, guessed, pulledOf, turnedOf } from './found.js'
import { SHAPE, fitThere, kindOf, lying, nameOf, now, pickRegions, pickedRegions, regionCommand, regionOf, verticesOf } from './regions.js'
import { call, joinSteps, session } from './session.js'
import { dot, unit } from './surfit.js'
import { plainly } from './tool-run.js'
import { setPicked } from './view.js'

const r5 = (v) => Math.round(v * 1e5) / 1e5 + 0
const r9 = (v) => Math.round(v * 1e9) / 1e9 + 0

/** An element made with element_construct: the element itself. Throws the engine's refusal in plain words. */
export async function madeOf(args) {
  const was = new Set(session.state.elements.map((e) => e.id))
  const r = await call('element_construct', args, { quiet: true })
  if (!r.ok) throw new Error(plainly(r.error))
  // By its number where the answer has one: what it stands on may be made with it, and before it.
  return session.state.elements.find((e) => e.id === r.json?.element?.id) ?? session.state.elements.find((e) => !was.has(e.id)) ?? null
}
/** A line through a place, that long, its middle there. */
export function lineAt({ at, dir, length, name }) {
  const [px, py, pz] = at.map((v, i) => r5(v - (dir[i] * length) / 2))
  const [dx, dy, dz] = dir.map(r9)
  return madeOf({ kind: 'line', method: 'line-coords', params: { dx, dy, dz, px, py, pz, length: r5(length) }, name })
}
/** How far a region goes, mm. */
const spanOf = (r) => Math.hypot(...r.box.max.map((v, i) => v - r.box.min[i]))
const free = (name) => {
  const names = new Set(session.state.elements.map((e) => e.name))
  if (!names.has(name)) return name
  for (let n = 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`
}

/** The app's own reading of a region's axis and the fit's, further apart than this: one of the two has it wrong, degrees. */
const APART_DEG = 1.5
const apart = (a, b) => (Math.acos(Math.min(1, Math.abs(dot(unit(a), unit(b))))) * 180) / Math.PI

const lines = new Map()
/** A line a region was given, made once: again where the region or the scan is another. */
async function once(r, how, fn) {
  const key = JSON.stringify([how, r.id, r.kind, r.triangles, r.at, session.state.scan?.pose])
  const there = session.state.elements.find((e) => e.id === lines.get(key) && e.fit)
  if (there) return there
  const e = await fn()
  if (e) lines.set(key, e.id)
  return e
}
/** Said as it is made where the line is only a guess. */
export function sayGuess(e) {
  if (foundIn(e)?.guess) notify(`${e.name}: ${foundSaid(e)}`, { bad: true })
  return e
}

/**
 * The axis a region is turned about, or the way it is pulled, as a line; made once. The engine finds it on the region's
 * points; of a round, a cone or a ring it is the axis of that shape fitted, nearer on a short arc of it: 0.00 to 0.07° off
 * where the true axis is known, against 0.05 to 0.47° found.
 */
export function lineOf(r) {
  if (['round', 'cone', 'ring'].includes(r.kind)) return shapeAxis(r)
  const pulled = r.kind === 'pulled'
  const name = pulled ? t('Direction of {name}', { name: nameOf(r) }) : t('Axis of {name}', { name: nameOf(r) })
  return once(r, 'found', async () => sayGuess(await madeOf((pulled ? pulledOf : turnedOf)(await verticesOf([r.id]), free(name)))))
}
/**
 * A shape's own axis. On a sliver of a round, 30° of it and less, the fit can go astray by tens of degrees where the cut
 * into regions, which has the faces beside it, does not: the two are held against each other, and where they are apart the
 * line is the region's, as numbers and called a guess.
 */
function shapeAxis(r) {
  return once(r, 'shape', async () => {
    const l = lying(r)
    const { steps, elements } = session.state
    const e = await fitThere(SHAPE[r.kind], [r.id], { quiet: true }).catch(() => null)
    const way = e?.fit?.axis ?? e?.fit?.normal
    if (way && apart(way, l.axis) <= APART_DEG) return axisOf(e)
    // The shape gone astray, where it was made for this alone.
    if (e && !elements.some((x) => x.id === e.id)) await call('element_remove', { element: e.id }, { quiet: true })
    const own = await axisLine(l)
    if (session.state.steps > steps + 1) joinSteps(steps, session.state.steps)
    notify(t('The axis of {name} is only a guess: the scan shows too little of this face to tell it. Check it before anything is made on it.', { name: nameOf(r) }), { bad: true })
    return own
  })
}
/** The app's own reading, through its region and not off beside it where the axis happens to be given. */
function axisLine(l) {
  const k = l.axis.reduce((s, v, i) => s + v * (l.seed[i] - l.at[i]), 0)
  return lineAt({ at: l.at.map((v, i) => v + k * l.axis[i]), dir: l.axis, length: Math.max(1, spanOf(l)), name: free(guessed(t('Axis of {name}', { name: nameOf(l) }))) })
}

/** The element a region stands for: its shape fitted to all of it, or for a turned or pulled one its line. */
export async function elementOf(r) {
  if (SHAPE[r.kind]) return fitThere(SHAPE[r.kind], [r.id], { quiet: true })
  if (r.kind === 'turned' || r.kind === 'pulled') return lineOf(r)
  throw new Error(t('{name} is a free surface: no plane, axis or ball stands for it.', { name: nameOf(r) }))
}

/** The kinds of field a region can be given to, as formmodel.js names their picks. */
export const TAKEN = new Set(['element', 'plane', 'normal'])
/** What was picked for such a field, its regions made into what the field takes. Throws where a region does not do. */
export async function takeRegions(got, wants) {
  const one = async (p) => {
    const r = p?.region === undefined ? null : regionOf(p.region)
    if (!r) return p
    if (wants === 'element') {
      const e = await elementOf(r)
      return { id: e.id, name: e.name, kind: e.kind }
    }
    if (wants === 'normal' && r.kind !== 'flat') {
      const l = lying(r)
      const normal = l.dir ?? l.axis
      if (!normal) throw new Error(t('{name} is {kind}: it has no direction to take.', { name: nameOf(r), kind: kindOf(r) }))
      return { at: l.at, normal }
    }
    if (r.kind !== 'flat') throw new Error(t('{name} is {kind}: a plane is taken from a flat one.', { name: nameOf(r), kind: kindOf(r) }))
    const e = await fitThere('plane', [r.id], { quiet: true })
    return { at: e.fit.center, normal: e.fit.normal, element: e.id }
  }
  if (!Array.isArray(got)) return one(got)
  const out = []
  for (const p of got) out.push(await one(p))
  return out
}

// ---- the scan inside regions, for a tool that takes its points

/** Regions asked for, as points of the scan: { name, vertices }, or null. */
export async function askPoints() {
  const list = await pickRegions({ multiple: true, hint: t('Click the regions it goes over') })
  if (!list) return null
  return { name: list.map(nameOf).join(', '), vertices: await verticesOf(list.map((r) => r.id)) }
}

// ---- what a region picked offers

const sayNone = () => notify(t('Pick a region first: click one in the view.'), { bad: true })
/** Runs one of the buttons on the regions picked now; what goes wrong is said. */
const on = (fn) => async () => {
  const some = pickedRegions()
  if (!some.length) return sayNone()
  try {
    await fn(some[0], some)
  } catch (err) {
    fail(err)
  }
}
const show = (e) => e && setPicked({ type: 'element', id: e.id, name: e.name, kind: e.kind })
const lastSketch = () => session.state.features.filter((f) => f.kind === 'sketch' && !f.suppressed && !f.rolledBack).at(-1)?.id

/** open(id, preset): a ribbon tool's box (toolbox.js), handed in for toolbox.js itself needs this module. */
function offers(open) {
  const fit = (label, icon) => ({ label, icon, run: on(async (r) => show(await elementOf(r))) })
  const axis = { label: t('Axis'), icon: 'refLine', run: on(async (r) => show(await lineOf(r))) }
  const wizard = (id, label, icon) => ({ label, icon, run: on((r, all) => open(id, { regions: all.map((x) => x.id) })) })
  return {
    flat: [
      fit(t('Plane'), 'refPlane'),
      { label: t('Sketch on it'), icon: 'sketchNew', run: on((r) => open('sketch-from-cut', { region: r.id })) },
      { label: t('Extrude up to it'), icon: 'extrude', run: on(async (r) => open('extrude', { ...(lastSketch() === undefined ? {} : { sketchId: lastSketch() }), extent: { kind: 'toPlane', plane: { kind: 'plane', id: (await elementOf(r)).id } } })) },
      wizard('wizard-extrude', t('Extrude it'), 'wizardExtrude'),
      wizard('wizard-primitive', t('Box'), 'wizardPrimitive'),
      { label: t('Stand the part on it'), icon: 'axes', run: on((r) => open('align', { region: r.id })) },
    ],
    round: [
      fit(t('Cylinder'), 'refCylinder'),
      axis,
      { label: t('Hole'), icon: 'hole', run: on(async (r) => open('hole', { axis: { kind: 'element', id: (await elementOf(r)).id }, radius: Math.round(r.r * 100) / 100 })), off: () => !session.state.bodies.length },
      { label: t('Screw hole'), icon: 'screwHole', run: on((r, all) => open('screw-hole', { regions: all.map((x) => x.id) })), off: () => !session.state.bodies.length },
      wizard('wizard-primitive', t('Boss'), 'wizardPrimitive'),
      wizard('wizard-revolve', t('Revolve'), 'wizardRevolve'),
    ],
    cone: [fit(t('Cone'), 'refCone'), axis, wizard('wizard-revolve', t('Revolve'), 'wizardRevolve'), wizard('wizard-primitive', t('Solid'), 'wizardPrimitive')],
    ball: [fit(t('Sphere'), 'refSphere'), wizard('wizard-primitive', t('Solid'), 'wizardPrimitive')],
    ring: [fit(t('Ring'), 'refTorus'), axis, wizard('wizard-revolve', t('Revolve'), 'wizardRevolve'), wizard('wizard-primitive', t('Solid'), 'wizardPrimitive')],
    turned: [axis, wizard('wizard-revolve', t('Revolve'), 'wizardRevolve')],
    pulled: [{ label: t('Direction'), icon: 'refLine', run: on(async (r) => show(await lineOf(r))) }, wizard('wizard-extrude', t('Extrude'), 'wizardExtrude')],
    free: [{ label: t('Fit a surface'), icon: 'surface', run: on((r, all) => open('surface', { regions: all.map((x) => x.id) })) }],
  }
}
/** The axis of a round element, as a line. */
export async function axisOf(e) {
  const had = session.state.elements.find((x) => x.kind === 'line' && x.source?.method === 'line-axis' && x.source.refs?.[0] === e.id)
  return had ?? madeOf({ kind: 'line', method: 'line-axis', refs: [e.id] })
}

/** The buttons for the regions picked: [{ label, icon, run }]. known(id): whether this window has a tool. */
export function regionOffers(open, known) {
  const some = pickedRegions()
  if (!some.length || !now.list) return []
  const go = (what) => () => regionCommand(what).catch(fail)
  const all = offers(open)
  const kinds = new Set(some.map((r) => r.kind))
  if (some.length === 1) return [...all[some[0].kind].filter((b) => !b.off?.()), { label: t('Rename'), icon: 'rename', run: go('name') }]
  const turned = [...kinds].every((k) => ['round', 'cone', 'ring', 'turned', 'ball'].includes(k))
  return [
    ...(kinds.size === 1 && SHAPE[some[0].kind] ? [{ label: t('One fit to all'), icon: all[some[0].kind][0].icon, run: on(async (r, list) => show(await fitThere(SHAPE[r.kind], list.map((x) => x.id), { quiet: true }))) }] : []),
    ...(known('wizard-extrude') && !turned ? [{ label: t('Extrude'), icon: 'wizardExtrude', run: on((r, list) => open('wizard-extrude', { regions: list.map((x) => x.id) })) }] : []),
    ...(known('wizard-revolve') && turned ? [{ label: t('Revolve'), icon: 'wizardRevolve', run: on((r, list) => open('wizard-revolve', { regions: list.map((x) => x.id) })) }] : []),
    ...(known('as-meant') ? [{ label: t('As meant'), icon: 'asMeant', run: on((r, list) => open('as-meant', { regions: list.map((x) => x.id) })) }] : []),
    { label: t('Merge'), icon: 'regionMerge', run: go('merge') },
  ]
}
