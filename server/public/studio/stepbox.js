// SPDX-License-Identifier: AGPL-3.0-only
// "Write a STEP" in Studio (PARITY.md X39): the part as it stands, saved with
// what is chosen of it (stepform.js). Nothing of the part changes, and it need
// not be kept first.

import { t } from '../i18n.js'
import { saveStep, stepForm, writable } from '../stepform.js'
import { notify } from '../ui.js'
import { api, jobId } from './api.js'
import { session } from './session.js'
import { make } from './shell-ui.js'

/** The box's form (toolbox.js OWN). */
export function stepBox(el, host) {
  const { taken, left } = writable(session.state)
  const form = stepForm({ bodies: taken.map((b) => ({ key: b.id, name: b.name, colour: b.color, off: b.visible === false })), systems: [...session.state.systems.map((s) => s.name), ...(session.state.scan?.pose ? ['scanner'] : [])], system: host.preset?.system ?? '', changed: () => host.sync() })
  api('/api/state').then((s) => form.setSchema(s.settings?.pipeline?.stepSchema)).catch(() => {})
  if (taken.length) el.append(form.root)
  else host.say(t('There is no solid to write yet.'), { bad: true })
  if (left.length) el.append(make('p', { class: 'dim', text: t('Not in the file, for the engine writes solids: {names}.', { names: left.map((b) => b.name).join(', ') }) }))
  return {
    ready: () => taken.length > 0 && form.ready(),
    enter() {},
    async make() {
      const choice = form.value()
      // The engine alone writes those in sight: where there are others, each by its number.
      notify(t('Saved: {name}', { name: await saveStep(`/api/jobs/${jobId}/studio/step`, { ...choice, bodies: choice.bodies ?? (left.length || taken.some((b) => b.visible === false) ? taken.map((b) => b.id) : null) }) }))
      return { ok: true, json: null }
    },
    focus: () => el.querySelector('select, input')?.focus(),
    dispose() {},
  }
}
