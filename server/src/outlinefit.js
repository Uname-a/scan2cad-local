// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A sketch fitted to a cut of the scan, within a time (ROADMAP: the built-in
// route). The engine fits on its page's own thread, where nothing outside can
// stop it, so the time is the engine's to keep (fit.timeLimit): past it the
// call is refused as a timeout, with nothing changed. Most of a slow fit is
// the relations it accepts being tried one by one, so a fit that ran out is
// tried once more without them; one that runs out again is given up.

/** Seconds one fit may take: the engine's 160-hole plate takes 22 s in all where it is slowest. */
export const FIT_LIMIT_S = 120
/** Fits given up on one axis's levels before the axis is. */
export const LATE_MOST = 2

/** The limit to pass, or null for an engine whose fit takes none: it refuses a field it does not know. Asked of the engine, as its tool list gives no such detail. */
export async function fitLimitOf(tryCall) {
  const fit = await tryCall('reverse_feature_schema', { kind: 'sketch', field: 'sketch.fit' }, { quiet: true })
  return JSON.stringify(fit?.json ?? null).includes('"timeLimit"') ? FIT_LIMIT_S : null
}

/** Whether a refusal is for time. The engine's own answer carries its code before its message; a queued call's, apart. */
export const isLate = (err) => err?.code === 'timeout' || /^timeout:/.test(err?.message ?? '')

/** `fit` with the limit, where there is one. */
export const limited = (fit, limitS) => (limitS ? { ...fit, timeLimit: limitS } : fit)

/**
 * The sketch `feature` fitted by `fit`: { made, late } — the call's answer or
 * null, and whether it was given up for time. Refused for another reason it is
 * fitted again without `accept`, as fitted, unless `strict` (the caller tries
 * another cut first); run out of time, it is, strict or not: another cut of the
 * same scatter would take as long.
 */
export async function fitOutline({ tryCall, feature, fit, limitS = null, strict = false, quiet = false }) {
  const run = async (f) => {
    let late = false
    const made = await tryCall('reverse_feature_add', { feature: { ...feature, sketch: { fit: limited(f, limitS) } }, detail: 'none' }, { quiet, refused: (e) => { late = isLate(e) } })
    return { made, late }
  }
  const first = await run(fit)
  if (first.made || !fit.accept || (strict && !first.late)) return first
  const { accept: _accept, ...plain } = fit
  const again = await run(plain)
  return { made: again.made, late: !again.made && again.late }
}
