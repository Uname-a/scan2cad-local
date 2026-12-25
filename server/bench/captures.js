// SPDX-License-Identifier: AGPL-3.0-only
// The figures of real captures built in one press held against those kept
// (bench/captures.mjs, CLEANUP.md K80).

/**
 * A figure this many points under the kept one is worse. Measured with six other samples of the part, fit moves by some
 * 0.7 points and cover by 0.4 (docs/cleanup-measurements.md, K80); the bench's own sample is always the same.
 */
export const WORSE_BY = 2
/** A run this much longer than the kept one is said, not failed: the time is the computer's as much as the app's. */
const SLOWER_BY = 1.5

const NAMES = [['within T', (r) => r.within], ['cover 0.1', (r) => r.cover?.[0]], ['cover 0.25', (r) => r.cover?.[1]], ['fit 0.1', (r) => r.fit?.[0]], ['fit 0.25', (r) => r.fit?.[1]]]

const r1 = (v) => Math.round(10 * v) / 10

/** A part of bench/onepress.mjs as it is kept: its shares in %, to a tenth. */
export const figuresOf = (p) => ({
  within: p.within ?? null,
  cover: p.cover ? p.cover.map((v) => r1(100 * v)) : null,
  fit: p.fit ? p.fit.map((v) => r1(100 * v)) : null,
  seconds: p.seconds ?? null,
  ...(p.error ? { error: p.error } : {}),
})

/**
 * One capture's figures against the kept ones: { worse, better, said }, each a list of words. No part, or no figure
 * where one is kept, is worse; one never kept is only said.
 */
export function heldAgainst(kept, now) {
  const out = { worse: [], better: [], said: [] }
  if (!now.cover) out.worse.push(`no part${now.error ? `: ${now.error}` : ''}`)
  if (!kept) out.said.push('no figures kept to hold it against')
  if (!kept || !now.cover) return out
  for (const [name, of] of NAMES) {
    const [a, b] = [of(kept), of(now)]
    if (a === null || a === undefined) continue
    if (b === null || b === undefined) out.worse.push(`${name}: none, kept ${a}`)
    else if (b <= a - WORSE_BY) out.worse.push(`${name}: ${b}, kept ${a}`)
    else if (b >= a + WORSE_BY) out.better.push(`${name}: ${b}, kept ${a}`)
  }
  if (kept.seconds && now.seconds > SLOWER_BY * kept.seconds) out.said.push(`${now.seconds} s, kept ${kept.seconds} s`)
  return out
}
