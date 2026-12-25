// SPDX-License-Identifier: AGPL-3.0-only
// The sums of Automatic surface (PARITY.md X25): which of its two ways suits
// the part, how long so many patches take, and what the engine's answer says is
// wrong with the surface, each with its place. No page needed: node tests it.

/** Its two ways, by the engine's names. */
export const WAYS = ['mechanical', 'organic']
/** The patches the engine lays out at most, about, where it chooses, and the fewest and the most it takes. */
export const USUAL = 400
export const FEWEST = 24
export const MOST = 1500

const MADE = new Set(['flat', 'round', 'cone', 'ball', 'ring', 'pulled', 'turned'])
/** So much of the skin flat, round and the like is a part with edges; so much less is a freeform shape. */
const MOSTLY = 0.6
/**
 * The way that suits the part, by the regions its scan was cut in: { way, made: the share of its skin that is flat, round
 * and the like }, or null with none to go by.
 */
export function suitsBy(regions) {
  const all = regions.reduce((s, r) => s + r.area, 0)
  if (!(all > 0)) return null
  const made = regions.filter((r) => MADE.has(r.kind)).reduce((s, r) => s + r.area, 0) / all
  return { way: made >= MOSTLY ? 'mechanical' : 'organic', made }
}

/** Seconds so many patches took on twelve scans, fitted; it was between 0.6 and 2 times that. pace: this computer's against it. */
const model = (patches) => 15 + 0.00035 * patches * patches
export const secondsFor = (patches, pace = 1) => pace * model(patches ?? USUAL)
export const spanFor = (patches, pace = 1) => [0.6, 2].map((k) => k * secondsFor(patches, pace))
/** This computer's pace after another surface: half the old one, half how long that took. */
export const paceAfter = (pace, patches, seconds) => Math.min(8, Math.max(0.25, (pace + seconds / model(patches)) / 2))

/** A shape can need many more patches than were asked for: then that is said, and the time told by those it took. */
export const farMore = (asked, made) => Boolean(asked) && made > 1.5 * asked

/** The slider's places: finer among the few, where one more counts. */
const STEPS = 60
export const patchesAt = (i) => {
  const n = FEWEST * (MOST / FEWEST) ** (i / STEPS)
  const by = n < 100 ? 4 : n < 400 ? 10 : 50
  return i >= STEPS ? MOST : Math.max(FEWEST, by * Math.round(n / by))
}
export const placeOf = (patches) => Math.round((STEPS * Math.log(patches / FEWEST)) / Math.log(MOST / FEWEST))
export const PLACES = STEPS

/** Digits past the point for a size, usually so many, more for one that would read as nothing: a tiny part's. */
export const digitsFor = (v, usual) => (v > 0 && v < 10 ** -usual ? Math.min(6, Math.ceil(-Math.log10(v)) + 1) : usual)

const list = (v) => (Array.isArray(v) ? v : [])
/**
 * What is wrong with a surface, by the engine's answer: { kind: 'missed' (the scan it went past) | 'made' (the surface where
 * there is no scan) | 'folded' | 'turned' (patches lying back over one another) | 'left' (a region left out), at, off?, area?,
 * angle? }, the worst of each kind first.
 */
export function troublesOf(json) {
  const { follows: f, folded, layout } = json ?? {}
  const back = f?.bodyToScan
  return [
    ...list(f?.missed?.worst).map((x) => ({ kind: 'missed', at: x.at, off: x.off, area: x.area })),
    ...(back?.at && back.max > (f.limit ?? Infinity) ? [{ kind: 'made', at: back.at, off: back.max }] : []),
    ...list(folded?.worst).map((x) => ({ kind: 'folded', at: x.at, area: x.area })),
    ...list(folded?.worstSides).map((x) => ({ kind: 'turned', at: x.at, angle: x.angle })),
    ...list(layout?.left).filter((x) => x.at).map((x) => ({ kind: 'left', at: x.at })),
  ]
}
/** How closely it lies: { patches, mm, pct, max, closed, whole, holes, filledPct, more: places of each kind beyond those listed }. */
export function readingOf(json) {
  const { follows: f, layout, folded } = json ?? {}
  const near = f && (f.within.find((w) => Math.abs(w.mm - 0.1) < 1e-6) ?? f.within[0])
  const patches = layout?.patches ?? json?.patchCount ?? (Array.isArray(json?.patches) ? json.patches.length : json?.patches)
  return {
    patches: Number.isFinite(patches) ? patches : null,
    ...(near ? { mm: near.mm, pct: near.pct, max: f.max } : {}),
    closed: json?.closed === true,
    whole: json?.complete === true,
    holes: layout?.holesFilled ?? 0,
    filledPct: layout?.filledPct ?? 0,
    leftPct: layout?.leftOutPct ?? 0,
    missed: f?.missed?.places ?? 0,
    folded: folded?.patches ?? 0,
  }
}
