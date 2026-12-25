// SPDX-License-Identifier: AGPL-3.0-only
// "Fit the sketch again" (PARITY.md X34): a sketch traced to the scan's cut,
// traced anew where it lies, as after a dent there was smoothed out of the mesh
// (meshform.js). Its number and its name stay, and with them what is built on
// it; its pieces are the scan's again, so what was drawn or sized in it by hand
// goes, and the box says how much that is.

import { t, tn } from '../i18n.js'
import { unitWord } from '../lengths.js'
import { line, quietly } from './closeform.js'
import { makeCalls, ownWork } from './cutmaths.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { picked } from './view.js'

/** toolbox.js OWN. */
export function sketchRefitForm(el, host) {
  const its = { full: null, gone: false, turn: 0 }
  const some = session.state.features.filter((f) => f.kind === 'sketch')
  const which = make('select', { id: 'sr-which' }, ...some.map((f) => make('option', { value: String(f.id), text: f.name })))
  const now = picked()
  if (now?.type === 'sketch' && some.some((f) => f.id === now.id)) which.value = String(now.id)
  const T = make('input', { type: 'number', id: 'sr-T', 'data-mm': '', step: '0.01', min: '0', value: String(session.T ?? 0.1) })
  const said = make('p', { class: 'cut-said small', role: 'status' })
  const row = (label, input, unit = '') => line(make('label', { for: input.id, text: label }), input, unit ? make('span', { class: 'dim', text: unit }) : null)
  if (some.length) el.append(make('div', { class: 'cut-form' }, row(t('Sketch'), which), row(t('Tolerance'), T, unitWord()), said))
  else host.say(t('There is no sketch yet.'), { bad: true })

  async function read() {
    const mine = ++its.turn
    its.full = null
    host.sync()
    const full = (await quietly('reverse_feature_list', { feature: Number(which.value), detail: 'full' })).json
    if (its.gone || mine !== its.turn) return
    const { fitted, drawn, sized } = ownWork(full ?? {})
    const why = !fitted ? t('Nothing in this sketch was traced to the scan.') : full.plane?.kind !== 'world' ? t('Only a sketch on a plane square to X, Y or Z is fitted again here: make another with “Sketch from the scan’s cut”.') : ''
    its.full = why ? null : full
    said.textContent = why || [tn(fitted, '{n} piece is traced to the scan anew.', '{n} pieces are traced to the scan anew.'), drawn ? tn(drawn, '{n} drawn by hand goes.', '{n} drawn by hand go.') : '', sized ? tn(sized, '{n} relation or dimension goes.', '{n} relations and dimensions go.') : ''].filter(Boolean).join(' ')
    host.sync()
  }
  which.onchange = () => read()
  T.oninput = () => host.sync()
  if (some.length) read().catch((err) => host.say(err.message, { bad: true }))

  return {
    ready: () => Boolean(its.full) && Number(T.value) > 0,
    enter: () => {},
    async make() {
      const { id, sketch } = its.full
      const { fit } = makeCalls({ plane: {}, offsets: [0], tolerance: Number(T.value) })[0].args.feature.sketch
      // One step: its pieces out, the cut's in, the sketch itself as it was to what is built on it.
      const r = await call('reverse_sketch_edit', { sketch: id, remove: { pieces: sketch.entities.map((e) => e.id) }, add: { fit }, detail: 'brief' })
      if (!r.ok) return r
      const { fitted } = ownWork((await quietly('reverse_feature_list', { feature: id, detail: 'full' })).json ?? {})
      return { ...r, said: tn(fitted, 'Traced again: {n} piece.', 'Traced again: {n} pieces.') }
    },
    focus: () => (some.length ? which : el).focus(),
    dispose: () => (its.gone = true),
  }
}
