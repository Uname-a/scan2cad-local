// SPDX-License-Identifier: AGPL-3.0-only
// What to do next with a part that is no good match (STUDIO.md W44): of the
// helps the app has, those this result speaks for, the likeliest first. Only
// the choosing and the words; app/nextstep.js draws them and does them. No page
// is needed here, so the tests read it as it is.

import { mark } from './i18n.js'

/** Under this share within ±T the built-in route says a part is beyond it (server profile.js ROUTE_REACH, choices.js). */
const ROUTE_REACH = 20

/** Each help's button. */
export const BUTTONS = {
  units: mark('Read it as inches'),
  axes: mark('Check the axes and build again'),
  again: mark('Build again with an AI model…'),
  improve: mark('Improve with an AI model'),
  where: mark('Show me where'),
  spray: mark('Set the spray for the next scan'),
}

/**
 * The helps for a finished part, best first: [{ id, why, vars }], id one of BUTTONS, why a sentence with vars filled in.
 * grade: 'close' or 'look' (words.js grade); anything else has none. ai: an AI model is set up. result: result.json.
 *
 * The order: what would make every number wrong (the units, a scan lying askew), then what can add shape the part
 * lacks (an AI model, where none has worked on it), then looking at where it is off, which always can be done; last
 * what helps the next scan and not this part.
 */
export function nextSteps({ grade, result, ai = false }) {
  if (!['close', 'look'].includes(grade) || !result || result.clean) return []
  const within = result.review?.withinT
  // Not judged: the sentence itself says to build it again, and there is nothing to point at.
  if (!Number.isFinite(within)) return []
  const steps = []
  const own = Boolean(result.inspect)

  const hint = result.unitsHint
  if (hint?.sizeMm) steps.push({ id: 'units', why: mark('It is only {size} mm, and the file does not say in what unit. It may be in inches.'), vars: { size: hint.sizeMm.join(' × ') } })

  // Not by the angles off: the part's own faces lean for many reasons, a scan that lies askew shows in its largest one.
  const tilt = result.align?.largestTiltDeg
  if (!own && tilt > (result.angles?.limitDeg ?? 0.5)) steps.push({ id: 'axes', why: mark('The largest flat face of the scan leans by {deg}°: the axes may be wrong.'), vars: { deg: tilt } })

  if (!own && ai && result.route === 'profile') {
    const improve = { id: 'improve', why: mark('It was built with no AI model. One can go on from this part and add what it lacks.') }
    // So little of it fits that there is nothing much to go on from.
    if (within < ROUTE_REACH) steps.push({ id: 'again', why: mark('Its shape is more than the app can build with no AI model.') }, improve)
    else steps.push(improve)
  }

  const places = result.review.places?.length ?? 0
  const angles = Number(result.angles?.off) || 0
  steps.push({
    id: 'where',
    ...(places
      ? { why: mark('The places that are off are marked, the worst first.') }
      : angles
        ? { why: mark('The faces that lean are marked on the part.') }
        : { why: mark('No one place stands out. The colours show how far off each face is.') }),
  })

  if ((result.scanAdvice ?? []).some((a) => a.kind === 'noisy' && !a.sprayed)) steps.push({ id: 'spray', why: mark('Some faces scanned rougher than the rest: they may be shiny or dark, which a scanning spray helps.') })
  return steps.map((s) => ({ vars: {}, ...s }))
}
