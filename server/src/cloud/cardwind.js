// SPDX-License-Identifier: AGPL-3.0-only
// The winding number of a cloud read at the nodes of a grid, on the graphics
// card where there is one (GPU.md GP17). The closed skin (closecloud.js) asks
// only which side of a half it is on, there and between: the card's readings,
// each within CLOSE of the processor's or said to be unsure, settle that but
// for the few that lie so near a half that the processor must read them again.
// The skin is therefore the same to the last bit on every computer, card or
// none.
//
// The card walks the processor's own tree. A cluster at the very limit of
// being far would be opened on the one and not on the other, a difference far
// over any rounding: the card says so, and that place is the processor's.

import { askCard, cardFor, newId, shared, tally } from './card.js'
import { CLOSE, WIND_NODE, WIND_POINT } from './cardpage.js'

/** Fewer places than this are read on the processor: opening the page and sending the tree cost more than they save. */
export const WIND_FLOOR = 400000
/** The places of an answer's part. */
const PART = 1 << 20
/** Of every part, the places read on the processor too. */
const CHECKED = 24

/** The tree as the card reads it (cardpage.js windShader), the grid's corner at o and its nodes step apart; null where it holds what is no number. */
function treeFor({ node, link, point, nodes }, o, step) {
  const N = shared(Uint32Array, nodes * WIND_NODE)
  const F = new Float32Array(N.buffer)
  const I = new Int32Array(N.buffer)
  const count = point.length / 8
  const P = shared(Float32Array, count * WIND_POINT)
  // Where to go on past each node: its second child for its first, its own place for its second.
  const past = new Uint32Array(nodes)
  if (nodes) past[0] = nodes
  for (let q = 0; q < nodes; q++) {
    const second = link[4 * q + 2]
    if (second) {
      past[q + 1] = second
      past[second] = past[q]
    }
    const to = q * WIND_NODE
    const from = 8 * q
    const by = [0, 1, 2].map((a) => Math.round((node[from + a] - o[a]) / step))
    for (let a = 0; a < 3; a++) {
      I[to + a] = by[a]
      F[to + 4 + a] = node[from + a] - (o[a] + by[a] * step)
      F[to + 8 + a] = node[from + 4 + a]
    }
    N[to + 3] = past[q]
    F[to + 7] = node[from + 3]
    for (let a = 0; a < 7; a++) if (!Number.isFinite(node[from + a])) return null
    if (second) continue
    const first = link[4 * q]
    const end = link[4 * q + 1]
    N[to + 11] = first * 32 + (end - first)
    for (let k = first; k < end; k++) {
      for (let a = 0; a < 3; a++) {
        P[k * WIND_POINT + a] = point[8 * k + a] - (o[a] + by[a] * step)
        P[k * WIND_POINT + 3 + a] = point[8 * k + 3 + a] * point[8 * k + 6]
      }
    }
  }
  return { id: newId(), nodes: N, points: P }
}

/**
 * The winding number read on the card: tree, as closecloud.js builds it; at(x, y, z), the processor's reading of it;
 * the grid's corner o, its nodes step apart, n of them along each axis. Answers read(places, count, out, { times }),
 * which fills out with the readings of the grid's nodes `places` (their numbers, x first, then y, then z; null: every
 * node of a grid `times` as coarse) and answers how many it did from the first on: the rest are the processor's, and
 * so is each for which sure(reading) is false. Null where the card is not to be asked.
 */
export function windOnCard(tree, at, o, step, n, expected) {
  if (!cardFor(expected, WIND_FLOOR)) return null
  let data = null
  return (places, count, out, times = 1) => {
    if (!cardFor(expected, WIND_FLOOR) || !count) return 0
    const began = performance.now()
    const { add, stop } = tally('wind')
    const dims = times === 1 ? n : n.map((d) => (d - 1) / times + 1)
    let s = null
    let from = 0
    let done = 0
    try {
      data ??= treeFor(tree, o, step)
      if (!data) {
        stop('its points have no size')
        return 0
      }
      const job = { kind: 'wind', cloud: data.id, step, nodes: tree.nodes, nx: dims[0], ny: dims[1], times }
      s = askCard(job, { nodes: data.nodes, points: data.points }, { list: places, count, part: PART, words: 1, answers: Float32Array })
      for (let no = 0; from < count; no++) {
        const m = Math.min(s.part, count - from)
        const { answers, from: a } = s.take(no)
        for (let c = 0; c < CHECKED; c++) {
          const q = Math.floor(((c + 0.5) * m) / CHECKED)
          const v = answers[a + q]
          if (!sure(v)) continue
          const t = places ? places[from + q] : from + q
          const want = at(o[0] + (t % dims[0]) * times * step, o[1] + (Math.floor(t / dims[0]) % dims[1]) * times * step, o[2] + Math.floor(t / (dims[0] * dims[1])) * times * step)
          if (!(Math.abs(v - want) <= CLOSE)) throw new Error('the graphics card answered wrongly')
        }
        for (let q = 0; q < m; q++) out[from + q] = answers[a + q]
        s.free(no)
        from += m
      }
      done = 1
    } catch (e) {
      stop(e.message)
    } finally {
      s?.done()
      add(done, from, performance.now() - began)
    }
    return from
  }
}

/** Whether a reading of the card's is one, within CLOSE of the processor's; else the processor reads the place. */
export const sure = (v) => Math.abs(v) < 1e6
