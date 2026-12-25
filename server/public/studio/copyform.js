// SPDX-License-Identifier: AGPL-3.0-only
// The box that copies features with their sketch to another flat face
// (PARITY.md X32; featurecopy.js does the work): what goes along is ticked, the
// place clicked, and the copy stands on the part as it is turned; OK keeps it,
// one step of undo, Cancel takes it back.

import { t } from '../i18n.js'
import { line, quietly, trying } from './closeform.js'
import { copiedSaid, copyFeatures, familyOf, goesOver, takenFrom, withChildren } from './featurecopy.js'
import { pickResolver } from './formmodel.js'
import { session } from './session.js'
import { kindIcon, make, picture } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { pick, picked } from './view.js'

/** Every feature whole, by id. */
export async function wholeFeatures() {
  const r = await quietly('reverse_feature_list', { detail: 'full' })
  if (!r.ok) throw new Error(plainly(r.error))
  return new Map((r.json?.features ?? []).map((f) => [f.id, f]))
}
export const call = async (tool, args, by = quietly) => {
  const r = await by(tool, args)
  return r.ok ? r : { ...r, error: plainly(r.error) }
}

/**
 * The features that go along, ticked: { el, ids() }. ids: those asked for; their sketches and what is made on them stand
 * in the list too. onChange(): a tick changed. only: those ticked at first, all with none given.
 */
export function alongList(ids, rows, family, onChange, only = null) {
  const sketches = new Set()
  const up = (id) => {
    for (const p of family.get(id)?.on ?? []) if (rows.find((f) => f.id === p)?.kind === 'sketch') sketches.add(p)
  }
  const all = withChildren(ids, rows, family)
  all.forEach(up)
  const list = rows.filter((f) => all.includes(f.id) || sketches.has(f.id)).filter((f) => !f.suppressed && !f.rolledBack)
  const ticks = new Map()
  const el = make('div', { class: 'cp-along' }, ...list.map((f) => {
    const tick = make('input', { type: 'checkbox', 'data-along': f.id })
    tick.checked = !only || only.has(f.id) || sketches.has(f.id)
    tick.onchange = () => {
      // What is made on one left out cannot go without it, nor one without what it is made on.
      const others = tick.checked ? list.filter((x) => family.get(f.id)?.on.includes(x.id)).map((x) => x.id) : withChildren([f.id], rows, family)
      for (const id of others) if (ticks.has(id)) ticks.get(id).checked = tick.checked
      onChange()
    }
    ticks.set(f.id, tick)
    return make('label', { class: 'cut-tick' }, tick, picture(kindIcon(f.kind), 14), make('span', { text: f.name }))
  }))
  return { el, ids: () => list.filter((f) => ticks.get(f.id).checked).map((f) => f.id) }
}

/** What is picked in the History or the view, as features; asked: the menu's own. */
export function askedFeatures(asked) {
  if (asked?.length) return asked
  const p = picked()
  const id = p?.type === 'feature' || p?.type === 'sketch' ? p.id : p?.type === 'face' ? p.by : null
  return id ? [id] : []
}

/** toolbox.js OWN. */
export function copyForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  const tried = trying(host, said)
  const asked = askedFeatures(host.preset?.features)
  const rows = session.state.features
  let along = null
  let at = null
  const deg = make('input', { type: 'number', id: 'cp-deg', step: '15', value: '0' })
  const over = make('input', { type: 'checkbox', id: 'cp-over' })
  const start = make('button', { class: 'small', id: 'cp-go', text: t('Click where it goes'), title: t('A flat face of the part: the middle of the sketch goes to the place clicked'), click: () => go() })
  deg.onchange = over.onchange = () => at && lay()
  const holder = make('div')
  if (asked.length) el.append(make('div', { class: 'cut-form cl-form' }, holder, line(start), line(make('label', { for: deg.id, text: t('Turned by') }), deg, make('span', { class: 'dim', text: '°' })), make('label', { class: 'cut-tick' }, over, make('span', { text: t('The other way round') })), said))
  else host.say(t('Pick a feature in the History first: a sketch, or what is made from one.'), { bad: true })

  let fulls = null
  const ready = asked.length
    ? wholeFeatures().then((all) => {
        if (tried.now.gone) return
        fulls = all
        along = alongList(asked, rows, familyOf(rows, all), () => (settle(), at && lay()))
        holder.append(along.el)
        settle()
      }).catch((err) => host.say(err.message, { bad: true }))
    : null
  const chosen = () => along.ids().map((id) => fulls.get(id)).filter(Boolean)
  function settle() {
    const from = takenFrom(chosen())
    host.say(from.why ?? '', { bad: Boolean(from.why) })
    if (!at) over.checked = goesOver(chosen())
  }

  async function go() {
    await ready
    if (!along || tried.now.gone) return
    const p = await pick('face', { hint: t('Click a flat face, where the middle of the sketch is to go') })
    host.picked()
    if (!p?.at || tried.now.gone) return
    at = p.at
    await lay()
  }
  const lay = () =>
    tried.run(async (by) => {
      const face = await pickResolver(by, { fingerprint: true })('face', { at })
      if (!face || face.value.kind !== 'plane') return { stands: false, text: t('That is no flat face of the part as it stands without the copy.') }
      const frame = (await by('reverse_plane_describe', { plane: { kind: 'bodyFace', body: face.body, face: face.value } })).json
      if (!frame?.basisU) return { stands: false, text: t('The engine does not answer.') }
      const r = await copyFeatures(chosen(), { body: face.body, face: face.value, frame, at, deg: Number(deg.value) || 0, over: over.checked }, { call: (tool, args) => call(tool, args, by), names: new Set(rows.map((f) => f.name)) })
      return { stands: true, text: copiedSaid(r) }
    }, { last: true })
  return { ...tried.form, enter: () => asked.length && go(), focus: () => (asked.length ? start : el).focus() }
}
