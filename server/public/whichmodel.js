// SPDX-License-Identifier: AGPL-3.0-only
// Which AI model a run uses, told before it starts, so that one that costs
// money is never a surprise: named by the button, or the line beside it. The
// service decides by the same rule (server jobs.js start and #runSettings;
// test/runagain.test.js holds the two together). No page is needed here, so
// the tests read it as it is.

import { t } from './i18n.js'

/**
 * What "Build again with another model" opens on: Settings' provider where the AI model is switched on there and can
 * be used; else 'none', the built-in route. ai: an AI model was asked for (the built-in route is not in the list), and
 * then '' with none switched on: a provider that costs money is picked by the person, never for them.
 */
export function againFirst({ on, provider, usable, ai = false }) {
  if (on && usable.includes(provider)) return provider
  return ai ? '' : 'none'
}

const MADE = ['done', 'target_reached', 'not_done', 'changed']

/**
 * { provider, model, label, paid } of the model a run of this job would use, or null where the app calls none: the
 * built-in route, a part modelled by hand or by the person's own AI agent, a cleanup, a check against a CAD part.
 * change: asked for in words, which is always the model of Settings. state: the app's (settings, providers).
 */
export function modelNext(job, state, { change = false } = {}) {
  const s = state?.settings
  if (!s) return null
  if (!change && ['clean', 'inspect'].includes(job?.purpose)) return null
  let own = change ? null : (job?.llm ?? null)
  if (own && !state.providers[own.provider]) return null
  // A part made, built again: the model it was made with counts for that run only (jobs.js start).
  if (own && MADE.includes(job.status)) own = null
  if (!own && !s.pipeline?.useLlm) return null
  const provider = own?.provider ?? s.llm?.provider
  const p = state.providers[provider]
  if (!p) return null
  const model = (own ? own.model : s.llm.model) || p.defaultModel || ''
  const here = p.local || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(s.keys?.[provider]?.baseUrl ?? '')
  return { provider, model, label: [p.label, model].filter(Boolean).join(' · '), paid: !here }
}

/** The line beside a button that starts such a run: '' where nothing is paid. */
export function paidWords(job, state, opts) {
  const m = modelNext(job, state, opts)
  return m?.paid ? t('This uses {model}, which costs money.', { model: m.label }) : ''
}
