// SPDX-License-Identifier: AGPL-3.0-only
// What the one click was unsure of (CLEANUP.md K75, server/src/cloud/selfcheck.js),
// in the reader's language: the report lists it; the page asks it, with its
// answers (K81, findings.js), and marks each place on the scan.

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

/** A finding asked of the person, on the page: one or two short sentences. */
export function askText(u, t) {
  const share = { pct: pct(u.share) }
  switch (u.why) {
    case 'lost':
      return t(mark('{pct} % of the part went with what was taken away. Should it come back?'), share)
    case 'which':
      return t(mark('Another piece is nearly as large. Is this one your part?'))
    case 'taken':
      return t(mark('This piece stood apart from the part and was taken away. It is {pct} % of the part’s size.'), share)
    case 'against':
      return t(mark('Is this part of your part, or a clamp or a stand? It is {pct} % of the part’s size, and was kept.'), share)
    case 'clamp':
      return t(mark('This block stood against the part and was taken away as a clamp. It is {pct} % of the part’s size.'), share)
    case 'apart':
      return t(mark('This piece stands apart from the part and was kept. It is {pct} % of the part’s size.'), share)
    case 'unplaced':
      return t(mark('The scan {name} could not be placed on the others for sure, and was left out.'), { name: String(u.name ?? '') })
    default:
      return String(u.words ?? u.why ?? '')
  }
}

/** The words of an answer's button: is 'keep' (it is in the cleaned scan) or 'take' (it is not). */
export function answerText(u, is, t) {
  if (u.why === 'which') return is === 'keep' ? t(mark('Yes, this one')) : t(mark('No, the other one'))
  if (['lost', 'taken', 'clamp'].includes(u.why)) return is === 'keep' ? t(mark('Put it back')) : t(mark('Leave it out'))
  if (u.why === 'unplaced') return t(mark('Leave it out'))
  return is === 'keep' ? t(mark('Keep it')) : t(mark('Take it away'))
}

/** What was answered, in a word or two. */
export function settledText(u, is, t) {
  if (u.why === 'which') return is === 'keep' ? t(mark('this is the part')) : t(mark('the other one is the part'))
  if (u.why === 'unplaced') return is === 'keep' ? t(mark('placed')) : t(mark('left out'))
  if (['lost', 'taken', 'clamp'].includes(u.why)) return is === 'keep' ? t(mark('put back')) : t(mark('left out'))
  return is === 'keep' ? t(mark('kept')) : t(mark('taken away'))
}

/** A step tried again a gentler way ({ op, was, now }), in words: words, the step's own words, translated. */
export function triedText(x, words, t) {
  return t(mark('{step} tried again a gentler way: the part {was} % kept, then {now} %'), { step: words, was: pct(x.was), now: pct(x.now) })
}
