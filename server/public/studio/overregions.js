// SPDX-License-Identifier: AGPL-3.0-only
// A tool that goes over a part of the scan, given regions in place of a typed
// box (PARITY.md X6). An entry says which of its fields holds the scan's points
// (commands.js over); with regions chosen that field and those it stands for
// are out of the form, and the regions' points are sent for them.

import { t } from '../i18n.js'
import { fail } from '../ui.js'
import { askPoints } from './regionpick.js'
import { hasTriangles } from './scan.js'
import { make } from './shell-ui.js'

/** An entry as it is with regions chosen. over: { name, vertices }. */
export function withRegions(entry, over) {
  const { field, instead = [] } = entry.over
  const gone = new Set([field, ...instead])
  const left = (list) => list?.filter((k) => !gone.has(k))
  return {
    ...entry,
    over: entry.over,
    preset: Object.fromEntries(Object.entries(entry.preset ?? {}).filter(([k]) => !gone.has(k))),
    need: left(entry.need),
    first: left(entry.first),
    oneOf: undefined,
    reshape(schema) {
      const s = entry.reshape ? entry.reshape(schema) : schema
      return { ...s, required: left(s.required), properties: Object.fromEntries(Object.entries(s.properties).filter(([k]) => !gone.has(k))) }
    },
    args: (a) => ({ ...(entry.args ? entry.args(a) : a), [field]: over.vertices }),
  }
}

/**
 * The line over the form that says which regions it goes over, or offers to take some. over: those chosen or null;
 * again(over | null): the box drawn with others, or without.
 */
export function regionLine(over, again) {
  if (!hasTriangles()) return null
  const ask = async () => {
    try {
      const got = await askPoints()
      if (got) again(got)
    } catch (err) {
      fail(err)
    }
  }
  return make(
    'div',
    { class: 'cut-line over-line' },
    make('span', { class: over ? '' : 'dim', text: over ? t('Over {names}', { names: over.name }) : t('A box typed below, or') }),
    make('button', { class: 'small', type: 'button', text: over ? t('Others') : t('Pick regions'), click: ask }),
    over ? make('button', { class: 'small', type: 'button', text: t('A box instead'), click: () => again(null) }) : null,
  )
}
