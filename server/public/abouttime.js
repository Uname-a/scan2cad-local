// SPDX-License-Identifier: AGPL-3.0-only
// How long something takes, about, as a person would say it (STUDIO.md W46):
// "about 40 seconds", "about 6 minutes", "about an hour and a half".

import { num } from './format.js'
import { t, tn } from './i18n.js'

/** The seconds rounded as they are said: { unit: 'second' | 'minute' | 'hour', n }; the hours by halves. */
export function roundTime(seconds) {
  const s = Math.max(0, Number(seconds) || 0)
  if (s < 55) return { unit: 'second', n: Math.max(10, Math.round(s / 10) * 10) }
  const m = s / 60
  if (m < 9.5) return { unit: 'minute', n: Math.max(1, Math.round(m)) }
  if (m < 52.5) return { unit: 'minute', n: Math.round(m / 5) * 5 }
  const h = m / 60
  return { unit: 'hour', n: h < 9.5 ? Math.max(1, Math.round(h * 2) / 2) : Math.round(h) }
}

/** The same in words, "about" with them. */
export function aboutTime(seconds) {
  const { unit, n } = roundTime(seconds)
  if (unit === 'second') return t('about {n} seconds', { n })
  if (unit === 'minute') return tn(n, 'about a minute', 'about {n} minutes')
  if (n === 1) return t('about an hour')
  if (n === 1.5) return t('about an hour and a half')
  return t('about {n} hours', { n: num(n) })
}
