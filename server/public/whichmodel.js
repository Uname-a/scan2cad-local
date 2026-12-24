// SPDX-License-Identifier: AGPL-3.0-only
// Which AI model a run uses, told before it starts, so that one that costs
// money is never a surprise. No page is needed here, so the tests read it as
// it is.

/**
 * What "Build again with another model" opens on: Settings' provider where the AI model is switched on there and can
 * be used; else 'none', the built-in route. ai: an AI model was asked for (the built-in route is not in the list), and
 * then '' with none switched on: a provider that costs money is picked by the person, never for them.
 */
export function againFirst({ on, provider, usable, ai = false }) {
  if (on && usable.includes(provider)) return provider
  return ai ? '' : 'none'
}
