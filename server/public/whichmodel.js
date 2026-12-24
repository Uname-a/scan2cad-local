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

/** Ollama's cloud models: asked for on this computer, run on its servers (the service's providers.js isCloudModel). */
export const isCloudModel = (provider, model) => provider !== 'local' && provider !== 'lmstudio' && /[:-]cloud$/i.test(String(model ?? '').trim())

/** Whether a provider's model runs on this computer, where it costs nothing. */
const here = (state, provider, model) => !isCloudModel(provider, model) && (Boolean(state.providers[provider]?.local) || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(state.settings.keys?.[provider]?.baseUrl ?? ''))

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
  return { provider, model, label: [p.label, model].filter(Boolean).join(' · '), paid: !here(state, provider, model) }
}

/**
 * The models that cost money such a run may ask besides, by label: the second opinion (not for a change in words) and the
 * fallback of Settings, as the service has them (server cost.js paidModels). None where no AI model makes the part.
 */
function besides(job, state, { change = false } = {}) {
  const main = modelNext(job, state, { change })
  if (!main) return []
  const s = state.settings
  const out = []
  const add = (r) => {
    const p = r?.enabled && state.providers[r.provider]
    if (p && !here(state, r.provider, r.model)) out.push([p.label, r.model || p.defaultModel || ''].filter(Boolean).join(' · '))
  }
  if (!change) add(s.reviewer)
  // After a model on this computer, one in the cloud is called only where that was allowed.
  if (main.paid || s.fallback?.cloudOk === true) add(s.fallback)
  return [...new Set(out)].filter((x) => x !== main.label)
}

/** Every model that costs money such a run may use, by label, the one that makes the part first; [] where nothing is paid. */
export function paidModels(job, state, opts) {
  const m = modelNext(job, state, opts)
  return [...(m?.paid ? [m.label] : []), ...besides(job, state, opts)]
}

/**
 * Who looks at a part's photos in such a run (photos.js photoWords): { by: 'none' | 'external' | 'local' | 'cloud', model,
 * sees, also: the paid fallback a model on this computer may hand them on to }. The second opinion is not sent them.
 */
export function photosGoTo(job, state, { change = false } = {}) {
  const s = state?.settings
  if (!change && job?.llm?.provider === 'external') return { by: 'external', sees: true }
  const m = modelNext(job, state, { change })
  if (!m) return { by: 'none', sees: false }
  const f = s.fallback
  const also = !m.paid && f?.enabled && f.cloudOk === true && f.vision !== false && state.providers[f.provider] && !here(state, f.provider) ? [state.providers[f.provider].label, f.model || state.providers[f.provider].defaultModel || ''].filter(Boolean).join(' · ') : ''
  return { by: m.paid ? 'cloud' : 'local', model: m.label, sees: s.llm?.vision !== false, also }
}

/** The line beside a button that starts such a run: '' where nothing is paid. */
export function paidWords(job, state, opts) {
  const m = modelNext(job, state, opts)
  const others = besides(job, state, opts).join(', ')
  if (!m?.paid) return others ? t('For a second opinion or as a fallback this may use {others}, which costs money.', { others }) : ''
  return others ? t('This uses {model}, and {others} for a second opinion or as a fallback. They cost money.', { model: m.label, others }) : t('This uses {model}, which costs money.', { model: m.label })
}
