// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Frontier models: the long, tool-heavy runs a part takes go best on these.
// Matched against what the provider actually lists, never offered by a made-up
// id: a provider without one shows no suggestion. Used by Settings and the setup.

export const FRONTIER = [
  { label: 'Claude Opus 5.5', match: /claude[-_. ]?opus[-_. ]?5[-_.]5(?![0-9])/i },
  { label: '6.1 Sol', match: /(^|[^0-9.])6[-_.]1[-_. ]?sol\b|\bsol[-_. ]?6[-_.]1(?![0-9])/i },
  { label: 'Claude Fable 5.2', match: /claude[-_. ]?fable[-_. ]?5[-_.]2(?![0-9])/i },
]

/**
 * The frontier family a listed model belongs to. Small variants (mini, nano,
 * lite, flash) are not it, whatever their family; nor is a batch endpoint
 * (OpenRouter's :batch), which answers later, not within a run's turns.
 */
export const frontierOf = (m) => (/\b(mini|nano|lite|flash)\b|:batch\b|\(batch\)/i.test(`${m.id} ${m.name ?? ''}`) ? undefined : FRONTIER.find((f) => f.match.test(`${m.id} ${m.name ?? ''}`)))

/** Models sorted for picking: the frontier ones first, in FRONTIER's order, then the rest as listed. */
export function frontierFirst(models) {
  const suggested = models.filter(frontierOf).sort((a, b) => FRONTIER.indexOf(frontierOf(a)) - FRONTIER.indexOf(frontierOf(b)))
  return { suggested, rest: models.filter((m) => !frontierOf(m)) }
}
