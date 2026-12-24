// SPDX-License-Identifier: AGPL-3.0-only
// What "Edit a patch network" offers once a network is chosen (STUDIO.md W23):
// its points and its curves by number, each with where it lies, to choose from
// in the form's rows, and the points' numbers on the scan.

import { t } from '../i18n.js'
import { len, unitWord } from '../lengths.js'

/** The fields that name a point or a curve of the network, by their path in reverse_network_edit's schema. */
export const NETWORK_LISTS = {
  feature: 'networks',
  'move.*.node': 'nodes',
  'remove.nodes.*': 'nodes',
  'set.*.curve': 'curves',
  'move.*.curve': 'curves',
  'remove.curves.*': 'curves',
  'remove.grips.*.curve': 'curves',
  'grips.*.curve': 'curves',
}
/** More numbers than this hide the part they are on. */
const MOST_MARKS = 200
const COLOUR = '#1e4fd8'

/** A network as reverse_network_read gives it whole, as { lists: { nodes, curves }, marks } for the form and the view. */
export function networkParts(json) {
  const nodes = (json?.nodes ?? []).map((n) => ({ id: n.id, name: `${n.id} · ${n.at.map((v) => len(v, 1)).join(', ')} ${unitWord()}` }))
  const curves = (json?.curves ?? []).map((c) => ({ id: c.id, name: `${c.id} · ${t('from point {a} to point {b}', { a: c.from, b: c.to })}` }))
  const marks = nodes.length > MOST_MARKS ? [] : (json?.nodes ?? []).map((n) => ({ at: n.at, text: String(n.id), colour: COLOUR }))
  return { lists: { nodes, curves }, marks }
}

/** Read off the engine for the network chosen; nothing to choose from while there is none. */
export async function networkOffers(call, { feature } = {}) {
  if (feature === undefined || feature === null || feature === '') return networkParts(null)
  const r = await call('reverse_network_read', { feature, detail: 'full' })
  return networkParts(r.ok ? r.json : null)
}
