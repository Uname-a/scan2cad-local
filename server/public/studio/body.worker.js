// SPDX-License-Identifier: AGPL-3.0-only
// The part's thickness and how it leaves a mould (bodymaths.js), worked out
// off the page's thread: a ray from every piece of its skin.

import { bodyOf, draft, draftAt, draftColour, draftShares, painted, placesOf, thickness, wallAt, wallColour } from './bodymaths.js'

let body = null
let walls = null
let leaving = null

/** Where a place is and which way its skin faces there, for the list. */
const placed = ({ places, more }, x) => ({
  more,
  places: places.map((p) => ({ ...x(p), area: p.area, face: body.skin.of[p.i], at: [...body.skin.mid.subarray(3 * p.i, 3 * p.i + 3)], way: [...body.skin.way.subarray(3 * p.i, 3 * p.i + 3)] })),
})
const least = (a) => a.reduce((m, x) => (x < m ? x : m), Infinity)

const steps = {
  /** The part as it stands: { positions, normals, of }; its skin in pieces is what the colours are of. */
  part({ soup }) {
    body = bodyOf(soup)
    walls = leaving = null
    const { positions, normals, of } = body.skin
    return [{ positions, normals, of }]
  },
  /** Its thickness in colours, thin under limit mm: { colours, least, thin: a share of the skin, places, more }. */
  walls({ limit }) {
    walls ??= thickness(body)
    const { mm, opposite, to } = walls
    const { skin } = body
    const colours = painted(skin.count, (i) => wallColour(mm[i], limit))
    const thin = (i) => opposite[i] && mm[i] < limit
    let [under, all] = [0, 0]
    for (let i = 0; i < skin.count; i++) {
      all += skin.area[i]
      if (thin(i)) under += skin.area[i]
    }
    return [{ colours, least: least(mm.filter((_, i) => opposite[i])), thin: under / all, ...placed(placesOf(skin, thin, (i) => mm[i], { to }), (p) => ({ mm: p.value })) }, [colours.buffer]]
  },
  /** How it leaves a mould opened along pull, wanted degrees being enough: { colours, shares, places, more }. */
  draft({ pull, wanted }) {
    const key = pull.join()
    if (leaving?.key !== key) leaving = { key, ...draft(body, pull) }
    const { deg, under } = leaving
    const { skin } = body
    const colours = painted(skin.count, (i) => draftColour(deg[i], under[i], wanted))
    // The widest first: an undercut has no least.
    const got = placesOf(skin, (i) => under[i] === 1, () => 0)
    return [{ colours, shares: draftShares(skin, leaving, wanted), ...placed(got, () => ({})) }, [colours.buffer]]
  },
  /** At a place: the wall there, or with a pull how it leaves the mould. */
  at: ({ at, way, pull }) => [pull ? draftAt(body, at, way, pull) : { wall: wallAt(body, at, way)?.mm ?? null }],
}

onmessage = ({ data: { id, what, args } }) => {
  try {
    const [got, give = []] = steps[what](args)
    postMessage({ id, got }, give)
  } catch (err) {
    postMessage({ id, error: String(err?.message ?? err) })
  }
}
