// SPDX-License-Identifier: AGPL-3.0-only
// A cylinder, a cone or a ball of typed numbers (PARITY.md X11), as a plane
// and an axis can be typed: its size, where its middle lies and which way it
// goes, drawn in the view as they are typed. What is picked, a fitted element or
// a round region of the scan, gives the numbers to begin with, to be made even.
// What it makes is the engine's own element, to be built on and cut with.

import { mark, t } from '../i18n.js'
import { unitWord } from '../lengths.js'
import { line } from './closeform.js'
import { showHandle } from './handle.js'
import { madeOf } from './regionpick.js'
import { lying, pickedRegions } from './regions.js'
import { WAYS, givenOf, outlineOf, paramsOf, whyNotOf } from './roundmaths.js'
import { session } from './session.js'
import { make } from './shell-ui.js'
import { picked, viewer } from './view.js'

const KINDS = { cylinder: mark('Cylinder'), cone: mark('Cone'), sphere: mark('Ball') }
const free = (name) => {
  const names = new Set(session.state.elements.map((e) => e.name))
  for (let n = 1; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`
}

const AS = { round: 'cylinder', cone: 'cone', ball: 'sphere' }
/** A round region of the scan as a fit has it, about as long as its box along its axis. */
function fitOf(r) {
  if (!AS[r?.kind]) return null
  const { at, axis } = lying(r)
  return { kind: AS[r.kind], center: at, axis, radius: r.r, halfAngle: r.halfAngle, length: r.axis?.reduce((n, v, i) => n + Math.abs(v) * (r.box.max[i] - r.box.min[i]), 0) }
}

/** toolbox.js OWN. host.preset: { kind }. */
export function roundForm(el, host) {
  const p = picked()
  const from = p?.type === 'element' ? session.state.elements.find((e) => e.id === p.id)?.fit : fitOf(pickedRegions()[0])
  const now = { ...givenOf(from, session.state.scan?.bounds), ...(host.preset?.kind ? { kind: host.preset.kind } : {}) }
  const kind = make('select', { id: 'rn-kind' }, ...Object.entries(KINDS).map(([value, text]) => make('option', { value, text: t(text) })))
  kind.value = now.kind
  const number = (id, value, props = {}) => make('input', { type: 'number', id, value: String(value), ...props })
  const mm = { 'data-mm': '', step: '0.1' }
  const d = number('rn-d', now.d, { ...mm, min: '0' })
  const half = number('rn-half', now.halfAngle, { min: '0', max: '89', step: '0.5' })
  const length = number('rn-length', now.length, { ...mm, min: '0', step: '1' })
  const [at, dir] = [now.at, now.dir].map((v, k) => v.map((x, i) => number(`rn-${k ? 'n' : 'c'}${'xyz'[i]}`, x, { ...(k ? { step: '0.1' } : mm), 'aria-label': k ? t('Direction, {axis}', { axis: 'XYZ'[i] }) : t('Middle, {axis}', { axis: 'XYZ'[i] }) })))
  const way = make('select', { id: 'rn-way' }, ...Object.keys(WAYS).map((value) => make('option', { value, text: t('Along {axis}', { axis: value.toUpperCase() }) })), make('option', { value: 'typed', text: t('By numbers') }))
  way.value = Object.keys(WAYS).find((k) => WAYS[k].every((x, i) => x === now.dir[i])) ?? 'typed'
  const said = make('p', { class: 'cut-said', role: 'status' })
  const label = (id, text) => make('label', { for: id, text })
  const unit = () => make('span', { class: 'dim', text: unitWord() })
  const rows = {
    half: line(label(half.id, t('Half its angle')), half, make('span', { class: 'dim', text: '°' })),
    length: line(label(length.id, t('Length')), length, unit()),
    way: line(label(way.id, t('It goes')), way),
    dir: line(make('span', { text: t('Direction') }), ...dir),
  }
  const across = label(d.id, t('Diameter'))
  el.append(make('div', { class: 'cut-form' }, line(label(kind.id, t('Shape')), kind), line(across, d, unit()), rows.half, rows.length, line(make('span', { text: t('Middle') }), ...at, unit()), rows.way, rows.dir, said))

  function read() {
    const n = (input) => (input.value === '' ? NaN : Number(input.value))
    Object.assign(now, { kind: kind.value, d: n(d), halfAngle: n(half), length: n(length), at: at.map(n), dir: way.value === 'typed' ? dir.map(n) : WAYS[way.value] })
  }
  function lay() {
    read()
    const ball = now.kind === 'sphere'
    rows.half.hidden = now.kind !== 'cone'
    rows.length.hidden = rows.way.hidden = ball
    rows.dir.hidden = ball || way.value !== 'typed'
    across.textContent = now.kind === 'cone' ? t('Diameter, halfway') : t('Diameter')
    const why = whyNotOf(now)
    said.textContent = why ? t(why) : now.kind === 'cone' ? t('It widens the way it goes.') : ''
    viewer()?.setDrawn(why ? [] : outlineOf(now).map((points) => ({ points, colour: '--accent' })))
    host.sync()
  }
  for (const x of [kind, d, half, length, way, ...at, ...dir]) x.addEventListener('input', lay)
  lay()
  return {
    ready: () => !whyNotOf(now),
    enter: () => {},
    make: async () => {
      const from = session.state.steps
      const made = await madeOf({ kind: now.kind, method: `${now.kind}-coords`, params: paramsOf(now), name: free(t(KINDS[now.kind])) })
      return { ok: true, json: null, from, made }
    },
    focus: () => d.focus(),
    handle: () => showHandle(null),
    dispose: () => viewer()?.setDrawn([]),
  }
}
