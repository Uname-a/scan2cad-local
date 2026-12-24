// SPDX-License-Identifier: AGPL-3.0-only
// What "Fit a feature again" found, said first (STUDIO.md W23): the number it
// had, the number the scan gives now, and what it was read off. The rest of the
// engine's answer stays under it, folded.

import { t, tn } from '../i18n.js'
import { num } from '../format.js'
import { lenText, tu, len } from '../lengths.js'

/** What each number is, by the end of its field's path. */
const WHAT = {
  radius: () => t('Its radius.'),
  distance: () => t('Its size.'),
  angleDeg: () => t('Its angle.'),
  to: () => t('Where it ends, measured from its sketch.'),
}

/** The numbers fitted, each as { head, rest }: "Extrusion: 11 mm before, 13.001 mm fitted", and what it is and was read off. Empty for an answer that has none. */
export function refitSaid(json) {
  const name = json?.feature?.name ?? ''
  return Object.entries(json?.fitted ?? {})
    .filter(([, x]) => Number.isFinite(x?.value))
    .map(([path, x]) => {
      const field = path.split('.').at(-1)
      const say = field === 'angleDeg' ? (v) => `${num(v, 2)}°` : (v) => lenText(v, 3)
      const [was, now] = [json.was?.[path], x.value]
      const head =
        typeof was !== 'number'
          ? t('{name}: {now} fitted', { name, now: say(now) })
          : say(was) === say(now)
            ? t('{name}: {now} fitted, the same as before', { name, now: say(now) })
            : t('{name}: {was} before, {now} fitted', { name, was: say(was), now: say(now) })
      const off = field !== 'angleDeg' && Number.isFinite(x.rms) ? tu('They stray {n} mm from it.', { n: len(x.rms, 3) }) : ''
      return { head, rest: [WHAT[field]?.(), x.points ? tn(x.points, 'Read off {n} point of the scan.', 'Read off {n} points of the scan.', { n: num(x.points) }) : '', x.points ? off : ''].filter(Boolean).join(' ') }
    })
}
