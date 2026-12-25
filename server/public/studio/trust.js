// SPDX-License-Identifier: AGPL-3.0-only
// The ± of the elements in the tree (CAPTURE.md Y94): asked of the service one
// at a time, while nothing else runs, and kept until an element is fitted
// again. A row shows it as it comes ('trust').

import { api } from './api.js'
import { emit, session } from './session.js'
import { elementWords } from './trustwords.js'

/** id → { sign, trust }: what was said, of the element as it was fitted then. */
const known = new Map()
const signOf = (e) => JSON.stringify([e.fit, e.source])
const asks = (e) => e.source?.type === 'fitted' && Boolean(e.fit)
let asking = false

/** An element's own ± as last read, or null. */
export const trustOf = (e) => (known.get(e.id)?.sign === signOf(e) ? known.get(e.id).trust : null)

/** Its row's hint: its name, what its fit rests on. Nothing where nothing is known. */
export function trustTitle(e) {
  const words = elementWords(trustOf(e))
  return words.length ? [e.name, ...words].join('\n') : undefined
}

/** Those not known yet, one after another; a change begun meanwhile goes first. */
export async function askTrust() {
  if (asking) return
  asking = true
  try {
    for (;;) {
      const { state, busy, ended, asker } = session
      const e = !busy && !ended && !asker && state?.elements.find((x) => asks(x) && known.get(x.id)?.sign !== signOf(x))
      if (!e) return
      // One that cannot be asked now is not asked over and over.
      const sign = signOf(e)
      const trust = await api('studio/trust', { body: { element: e.id } }).then((r) => r.trust, () => null)
      known.set(e.id, { sign, trust })
      if (trust) emit('trust')
    }
  } finally {
    asking = false
  }
}
