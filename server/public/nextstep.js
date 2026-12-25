// SPDX-License-Identifier: AGPL-3.0-only
// What to do next with a part that is no good match (STUDIO.md W44): of the
// helps the app has, those this result speaks for, the likeliest first. Only
// the choosing and the words; app/nextstep.js draws them and does them. No page
// is needed here, so the tests read it as it is.

import { mark } from './i18n.js'
import { skinsOf } from './places.js'

/** Under this share within ±T the built-in route says a part is beyond it (server profile.js ROUTE_REACH, choices.js). */
const ROUTE_REACH = 20

/** A good match, as the app grades one (app/words.js grade). */
const GOOD = 99

/** Each help's button. */
export const BUTTONS = {
  units: mark('Read it as inches'),
  axes: mark('Check the axes and build again'),
  again: mark('Build again with an AI model…'),
  improve: mark('Improve with an AI model'),
  scan: mark('Add a scan of it…'),
  photo: mark('Add a photo of it…'),
  where: mark('Show me where'),
  spray: mark('Set the spray for the next scan'),
}

/**
 * The helps for a finished part, best first: [{ id, why, vars }], id one of BUTTONS, why a sentence with vars filled in.
 * grade: 'close' or 'look' (words.js grade); anything else has none. ai: an AI model is set up. result: result.json.
 *
 * The order: what would make every number wrong (the units, a scan lying askew), then what can add shape the part
 * lacks (an AI model, where none has worked on it), then looking at where it is off, which always can be done, and a
 * scan of what none saw, where the part takes one (takes: app/addscan.js), or a photo of it for the model (photo: app/photos.js); last what helps the next scan and not this part.
 */
export function nextSteps({ grade, result, ai = false, takes = false, photo = false }) {
  if (!['close', 'look'].includes(grade) || !result || result.clean) return []
  const within = result.review?.withinT
  // Not judged: the sentence itself says to build it again, and there is nothing to point at.
  if (!Number.isFinite(within)) return []
  const steps = []
  const own = Boolean(result.inspect)

  const hint = result.unitsHint
  if (hint?.sizeMm) steps.push({ id: 'units', why: mark('It is only {size} mm, and the file does not say in what unit. It may be in inches.'), vars: { size: hint.sizeMm.join(' × ') } })

  // Not by the angles off: the part's own faces lean for many reasons. A scan that lies askew leans whole, walls with a
  // draft each their own way (server askew.js). A part built before that was read has its largest face alone to go by.
  // Laid anew while it was modelled, what was read before says nothing of the axes it has.
  const askew = result.align?.askew
  const tilt = askew ? askew.deg : result.align?.largestTiltDeg
  if (askew && !own && !result.realigned && tilt > (result.angles?.limitDeg ?? 0.5)) steps.push({ id: 'axes', why: mark('The scan as a whole leans by {deg}°: the axes may be wrong.'), vars: { deg: tilt } })
  else if (!askew && !own && !result.realigned && tilt > (result.angles?.limitDeg ?? 0.5)) steps.push({ id: 'axes', why: mark('The largest flat face of the scan leans by {deg}°: the axes may be wrong.'), vars: { deg: tilt } })

  // A broken part carried on past its scan (server pastbreak.js): where that is all that is off, there is nothing to improve.
  const list = result.review.places ?? []
  const past = list.filter((p) => p.pastBreak).length
  const angles = Number(result.angles?.off) || 0
  const rest = result.review.thisSide?.withinT
  const skins = skinsOf(result.fins).length
  const whole = past > 0 && past === list.length && !angles && !skins && !(rest < GOOD)

  if (!own && ai && !whole && result.route === 'profile') {
    const improve = { id: 'improve', why: mark('It was built with no AI model. One can go on from this part and add what it lacks.') }
    // So little of it fits that there is nothing much to go on from.
    if (within < ROUTE_REACH) steps.push({ id: 'again', why: mark('Its shape is more than the app can build with no AI model.') }, improve)
    else steps.push(improve)
  }

  steps.push({
    id: 'where',
    ...(whole
      ? Number.isFinite(rest)
        ? { why: mark('The scan ends at the break, and the part was carried on past it: that is no fault. Of the rest of the scan {pct} % is within tolerance.'), vars: { pct: rest } }
        : { why: mark('The scan ends at the break, and the part was carried on past it: that is no fault.') }
      : skins
        ? { why: mark('The part has walls too thin to be made, and a hole may be closed by one. They are marked first.') }
        : list.length
        ? { why: mark('The places that are off are marked, the worst first.') }
        : angles
          ? { why: mark('The faces that lean are marked on the part.') }
          : { why: mark('No one place stands out. The colours show how far off each face is.') }),
  })

  // A side no scan has seen is the model's guess: another scan of it is added to this part (server addscan.js).
  const missing = (result.scanAdvice ?? []).find((a) => a.kind === 'missing')
  if (takes && missing) steps.push({ id: 'scan', why: missing.unseen?.length ? mark('One side of the part was never scanned, and was filled in. A scan of it can be added to this part.') : mark('{pct} % of the part was never scanned, and was filled in. A scan of it can be added to this part.'), vars: missing.unseen?.length ? {} : { pct: missing.pct } })

  // Only some places want scan (server scanagain.js): a scan of those is added.
  else if (takes && result.scanAgain?.places?.length) steps.push({ id: 'scan', why: mark('At some places the scan has too little to tell what the part is there. They are listed under “Scan this again”; a scan of them can be added to this part.') })

  if (photo && takes && missing) steps.push({ id: 'photo', why: mark('A photo of what was not scanned shows the AI model what is there. It builds that, its sizes from the scan and from standard sizes.') })

  if ((result.scanAdvice ?? []).some((a) => a.kind === 'noisy' && !a.sprayed)) steps.push({ id: 'spray', why: mark('Some faces scanned rougher than the rest: they may be shiny or dark, which a scanning spray helps.') })
  return steps.map((s) => ({ vars: {}, ...s }))
}
