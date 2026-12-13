// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What the one click was unsure of (CLEANUP.md K75, server/src/cloud/selfcheck.js),
// in the reader's language: the page says it above the steps and marks each
// place on the scan; the report lists it.

import { mark } from '../i18n.js'

const pct = (v) => +(100 * Number(v || 0)).toFixed(1)

/** One unsure finding ({ why, share, at }) in words: t is the language's translator. */
export function unsureText(u, t) {
  switch (u.why) {
    case 'lost':
      return t(mark('{pct} % of the part went with the steps'), { pct: pct(u.share) })
    case 'which':
      return t(mark('the part told from another piece nearly its size'))
    case 'taken':
      return t(mark('a piece apart from the part, {pct} % of its size, taken'), { pct: pct(u.share) })
    case 'against':
      return t(mark('a piece against the part kept, {pct} % of its size: a clamp or a stand?'), { pct: pct(u.share) })
    case 'clamp':
      return t(mark('a block against the part, {pct} % of its size, taken as a clamp'), { pct: pct(u.share) })
    case 'apart':
      return t(mark('a piece apart from the part kept, {pct} % of its size'), { pct: pct(u.share) })
    case 'unplaced':
      return t(mark('the scan {name} not placed for sure: left out'), { name: String(u.name ?? '') })
    default:
      return String(u.why ?? '')
  }
}

/** A step tried again a gentler way ({ op, was, now }), in words: words, the step's own words, translated. */
export function triedText(x, words, t) {
  return t(mark('{step} tried again a gentler way: the part {was} % kept, then {now} %'), { step: words, was: pct(x.was), now: pct(x.now) })
}
