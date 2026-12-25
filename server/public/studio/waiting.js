// SPDX-License-Identifier: AGPL-3.0-only
// Hold the rebuild (PARITY.md X32): while it is on, a change to a feature that
// stands, its place in the History, one suppressed or deleted and a parameter's
// value wait in a list, and "Build now" sends them as one, built once at the
// last. What waits is not on the part yet: the engine is told nothing of it, so
// it can be let go. A new feature is built at once all the same, for it is
// picked on the part.

import { t, tn } from '../i18n.js'
import { notify } from '../ui.js'
import { api } from './api.js'
import { added } from './groups.js'
import { plainly } from './plaintext.js'
import { emit, joinSteps, session, together } from './session.js'

const WAITS = new Set(['reverse_feature_update', 'reverse_feature_suppress', 'reverse_feature_move', 'reverse_feature_remove', 'reverse_parameter_set'])

let on = false
/** What waits: [{ tool, args }], in the order asked for. */
let list = []

export const holding = () => on
export const waits = () => list
const told = () => emit('state')

/** A change put with those that wait, one to the same thing in place of what was said of it before. True where it waits; false where it is to run now. */
export function waitWith(tool, args) {
  if (!on || !WAITS.has(tool)) return false
  list = added(list, { tool, args })
  told()
  return true
}
/** What waits of a feature or a parameter: { set, value, out, suppress } — its fields, its expression, deleted, suppressed or not. */
export function waitingFor({ feature, parameter }) {
  const of = {}
  for (const { tool, args } of list) {
    if (parameter !== undefined) {
      if (tool === 'reverse_parameter_set' && args.parameter === parameter) of.value = args.expression
    } else if (tool === 'reverse_feature_update' && args.feature === feature) of.set = args.set
    else if (tool === 'reverse_feature_remove' && args.feature === feature) of.out = true
    else if (tool === 'reverse_feature_suppress' && args.features?.includes(feature)) of.suppress = args.on
    else if (tool === 'reverse_feature_move' && args.features?.includes(feature)) of.moved = true
  }
  return Object.keys(of).length ? of : null
}

export function letGo() {
  list = []
  told()
}

/** What waits, built at once. True where nothing is left waiting; one refused leaves them all, and says which. */
export async function buildNow() {
  if (!list.length) return true
  const calls = list
  const from = session.state.steps
  let r
  try {
    r = await together(calls)
  } catch (err) {
    if (err.code !== 'ended') notify(err.message, { bad: true })
    return false
  }
  if (!r.ok) {
    notify(r.index === undefined ? plainly(r.error) : t('None of them is built, for number {n} is refused: {why}', { n: r.index + 1, why: plainly(r.error) }), { bad: true })
    return false
  }
  list = []
  joinSteps(from, session.state.steps)
  told()
  return true
}

/** On, or off: what waits is built first. */
export async function holdRebuild(yes) {
  if (!yes && !(await buildNow())) return
  on = yes
  told()
}
export const waitingSaid = () => (list.length ? tn(list.length, 'One change waits.', '{n} changes wait.') : t('Changes wait here and are built once.'))

// ---- the groups, kept beside the part

export const readGroups = async () => (await api('studio/groups')).groups
export const saveGroups = (groups) => api('studio/groups', { body: { groups } })
