// SPDX-License-Identifier: AGPL-3.0-only
// The neighbour searches of a whole cloud, on the graphics card where there is
// one (GPU.md GP15). eachKnn gives every point's k nearest, one point after
// another, exactly as Grid.knn would: the same neighbours, in the same order,
// their distances in doubles. What the callers work out from them is therefore
// the same to the last bit on every computer, card or none.
//
// How that holds though the card counts in single precision: it answers with a
// few more neighbours than asked (EXTRA), and the processor works their
// distances out again and puts them in order. A point left out by the card is
// further than the last it gave; where the k-th comes nearer to that last one
// than single precision can tell apart (CLOSE), the point is searched again on
// the processor. A few points of every part are searched both ways as well: a
// card that answers wrongly is not used further.
//
// The worker waits while the card works (Atomics.wait), so the cleanup's code
// stays one thing after another. Its messages go to the service's thread
// (cardhost.js), which has the page.

import { NONE } from './cardpage.js'

/** Fewer points than this are searched on the processor: sending them costs more than it saves. */
export const CARD_FLOOR = 100000
/** Neighbours asked of the card beyond the k wanted. */
const EXTRA = 4
/** How near, as a share of its square, two distances may lie before single precision could have them in the wrong order: forty times its rounding here. */
const CLOSE = 1e-5
/** The points of an answer's part, and the bytes one place for them may take. */
const PART = 1 << 19
/** Of every part, the points searched on the processor too. */
const CHECKED = 24
/** How long the first part is waited for (the page may have to open, the cloud to be sent), and each after it, ms. */
const FIRST_MS = 60 * 1000
const NEXT_MS = 20 * 1000

/** How the worker reaches the card's page: { post(message), floor }, or null: the processor alone. */
let channel = null
/** What the card did for this worker's task, for its log, by kind of work. */
let use = {}

/** The kinds of work, as the log says them: what was done, one of them, several, and what is counted. */
const SAID = {
  near: ['Neighbours searched', 'search', 'searches', 'points'],
  wind: ['Inside and outside told', 'reading', 'readings', 'places'],
}

/** Told by the worker as it starts (work.js): post sends the service's thread a message. floor: for the tests, in place of each kind's own. */
export function openCard(post, { floor = null } = {}) {
  channel = post ? { post, floor } : null
  use = {}
}

/** What ran where in this task, in a line for its log; null where nothing was large enough to ask the card. */
export function cardWords() {
  const n = (v) => v.toLocaleString('en')
  const lines = Object.entries(use).map(([kind, u]) => {
    const [done, one, several, of] = SAID[kind]
    const card = u.searches ? `on the graphics card (${u.searches} ${u.searches === 1 ? one : several}, ${n(u.points)} ${of}, ${(u.ms / 1000).toFixed(1)} s)` : null
    if (!u.why) return `${done} ${card}`
    return card ? `${done} ${card}, then on the processor: ${u.why}` : `${done} on the processor: ${u.why}`
  })
  return lines.length ? lines.join('. ') : null
}

/** Whether the card may be asked for `count` answers, `floor` being the fewest worth it. */
export const cardFor = (count, floor) => Boolean(channel) && count >= (channel.floor ?? floor)

/** The tally of a kind of work, for the log. What failed once is not waited for again in this task: stop(why). */
export function tally(kind) {
  const u = (use[kind] ??= { searches: 0, points: 0, ms: 0, why: null })
  return {
    add: (searches, points, ms) => {
      u.searches += searches
      u.points += points
      u.ms += ms
    },
    stop: (why) => {
      u.why = why
      channel = null
    },
  }
}

export const shared = (Type, length) => new Type(new SharedArrayBuffer(Math.max(4, length * Type.BYTES_PER_ELEMENT)))
let ids = 0
export const newId = () => `${process.pid}-${Date.now().toString(36)}-${ids++}`

/** What the card is sent of a grid, kept with it: a cloud searched twice is sent once. */
const sent = new WeakMap()

/**
 * A grid as the card reads it: its points sorted cell by cell, each one's place in the table, and a table of the cells
 * that hold any (Grid's own has room for a cell a point), each with its run of points as Grid ordered them.
 */
export function cardGrid(grid) {
  let g = sent.get(grid)
  if (g) return g
  const { P, n, order } = grid
  const size = grid.start.length
  let cells = 0
  for (let s = 0; s < size; s++) if (grid.start[s] >= 0) cells++
  let slots = 1024
  while (slots < cells * 2) slots *= 2
  const mask = slots - 1
  const table = shared(Int32Array, slots * 5)
  for (let s = 0; s < slots; s++) table[5 * s + 3] = -1
  const slotOf = shared(Uint32Array, n)
  for (let s = 0; s < size; s++) {
    const start = grid.start[s]
    if (start < 0) continue
    const x = grid.kx[s]
    const y = grid.ky[s]
    const z = grid.kz[s]
    let t = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
    while (table[5 * t + 3] !== -1) t = (t + 1) & mask
    table[5 * t] = x
    table[5 * t + 1] = y
    table[5 * t + 2] = z
    table[5 * t + 3] = start
    table[5 * t + 4] = grid.len[s]
    slotOf.fill(t, start, start + grid.len[s])
  }
  const pos = shared(Float32Array, n * 3)
  for (let t = 0; t < n; t++) {
    const i = order[t]
    pos[3 * t] = P[3 * i]
    pos[3 * t + 1] = P[3 * i + 1]
    pos[3 * t + 2] = P[3 * i + 2]
  }
  g = { id: newId(), pos, slotOf, table, mask }
  sent.set(grid, g)
  return g
}

/**
 * Whether Grid.knn comes to sorted place u before v, searching round the point at sorted place t: the nearer ring of
 * cells first, in it by z, y, x, in a cell by place. Of neighbours equally far it keeps those it comes to first.
 */
function before(grid, t, u, v) {
  const { ci, order } = grid
  const c = 3 * order[t]
  const a = 3 * order[u]
  const b = 3 * order[v]
  const ax = ci[a] - ci[c]
  const ay = ci[a + 1] - ci[c + 1]
  const az = ci[a + 2] - ci[c + 2]
  const bx = ci[b] - ci[c]
  const by = ci[b + 1] - ci[c + 1]
  const bz = ci[b + 2] - ci[c + 2]
  const ra = Math.max(Math.abs(ax), Math.abs(ay), Math.abs(az))
  const rb = Math.max(Math.abs(bx), Math.abs(by), Math.abs(bz))
  if (ra !== rb) return ra < rb
  if (az !== bz) return az < bz
  if (ay !== by) return ay < by
  if (ax !== bx) return ax < bx
  return u < v
}

/**
 * One point's answer from the card made exact: near holds its `keep` sorted places from `at` on. idx and d2 are filled
 * as Grid.knn fills them; answers how many were found, or −1 where the card's answer does not settle it.
 */
export function settle(grid, pos, t, near, at, keep, k, idx, d2, place, dist) {
  const x = pos[3 * t]
  const y = pos[3 * t + 1]
  const z = pos[3 * t + 2]
  let m = 0
  for (; m < keep; m++) {
    const u = near[at + m]
    if (u === NONE) break
    if (!(u < grid.n) || u === t) return -1
    const d = (pos[3 * u] - x) ** 2 + (pos[3 * u + 1] - y) ** 2 + (pos[3 * u + 2] - z) ** 2
    let p = m
    while (p > 0 && (dist[p - 1] > d || (dist[p - 1] === d && before(grid, t, u, place[p - 1])))) {
      dist[p] = dist[p - 1]
      place[p] = place[p - 1]
      p--
    }
    dist[p] = d
    place[p] = u
  }
  // As many as it was asked for: others may lie just past the last. Fewer: no other lies within reach, or none nearer
  // than the k-th.
  if (m === keep && !(dist[k - 1] < dist[keep - 1] * (1 - CLOSE))) return -1
  const found = Math.min(m, k)
  for (let a = 0; a < k; a++) {
    if (a < found) {
      // The same place twice (they lie side by side, equally far): not an answer.
      if (a && place[a] === place[a - 1]) return -1
      idx[a] = grid.order[place[a]]
      d2[a] = dist[a]
    } else d2[a] = Infinity
  }
  return found
}

/** The search asked of the card. */
function ask(grid, k, reach, list, count) {
  const g = cardGrid(grid)
  const keep = k + EXTRA
  const job = { kind: 'near', cloud: g.id, cell: grid.cell, mask: g.mask, k, keep, reach }
  return { keep, pos: g.pos, ...askCard(job, { pos: g.pos, slotOf: g.slotOf, table: g.table }, { list, count, part: PART, words: keep }) }
}

/**
 * Work asked of the card and its answers taken as they come, `part` at a time, `words` numbers of four bytes each:
 * { part, take(no) → a part's answers, free(no), done() }. job: the kind of work (cardpage.js) and its numbers; data:
 * what the card keeps of the cloud, by name; list: the places asked about, where not all.
 */
export function askCard(job, data, { list = null, count, part: most, words, answers: Type = Uint32Array }) {
  const part = Math.min(most, count)
  const id = newId()
  const state = shared(Int32Array, 3)
  const why = shared(Uint8Array, 400)
  const out = shared(Uint8Array, 2 * part * words * 4)
  const answers = new Type(out.buffer)
  const { post } = channel
  post({ search: { id, state, why, out, ask: { ...job, count, listed: Boolean(list), part, each: words * 4 }, data: { ...data, ...(list ? { list } : {}) } } })
  let late = false
  return {
    part,
    /** The part's answers (from `from` on in `answers`), or throws why there are none. */
    take(no) {
      const slot = no % 2
      const until = Date.now() + (no ? NEXT_MS : FIRST_MS)
      while (Atomics.load(state, slot) !== 1) {
        if (Atomics.load(state, 2)) throw new Error(Buffer.from(why).toString('utf8').replace(/\0+$/, '') || 'the graphics card stopped')
        const left = until - Date.now()
        if (left <= 0) {
          late = true
          throw new Error('the graphics card did not answer in time')
        }
        Atomics.wait(state, slot, 0, Math.min(left, 1000))
      }
      return { answers, from: slot * part * words }
    },
    free(no) {
      Atomics.store(state, no % 2, 0)
      post({ free: no % 2, id })
    },
    done: () => post({ done: true, late, id }),
  }
}

/**
 * fn(i, found, idx, d2) for every point i of the grid's cloud, or those `only` marks (a byte a point): its k nearest as
 * grid.knn(i, k, idx, d2, reach) gives them. Cell by cell (CLEANUP.md K51), not in the cloud's own order. idx and d2 are
 * the same two arrays each time: fn reads them before it returns.
 */
export function eachKnn(grid, k, reach, fn, { only = null } = {}) {
  const { n, order } = grid
  const idx = new Int32Array(k)
  const d2 = new Float64Array(k)
  let count = n
  let list = null
  if (only) {
    count = 0
    for (let i = 0; i < n; i++) if (only[i]) count++
  }
  let from = 0
  if (cardFor(count, CARD_FLOOR)) {
    if (only) {
      list = shared(Uint32Array, count)
      for (let t = 0, a = 0; t < n; t++) if (only[order[t]]) list[a++] = t
    }
    from = onCard(grid, k, reach, fn, list, count, idx, d2)
  }
  // The processor: every point, or those the card left.
  if (list) for (let a = from; a < count; a++) {
    const i = order[list[a]]
    fn(i, grid.knn(i, k, idx, d2, reach), idx, d2)
  }
  else for (let t = from; t < n; t++) {
    const i = order[t]
    if (only && !only[i]) continue
    fn(i, grid.knn(i, k, idx, d2, reach), idx, d2)
  }
}

/** eachKnn on the card: answers how many of the points it did, from the first; the rest are the processor's. */
function onCard(grid, k, reach, fn, list, count, idx, d2) {
  const { order } = grid
  const began = performance.now()
  const { add, stop } = tally('near')
  let s = null
  let from = 0
  let searches = 0
  const place = new Uint32Array(k + EXTRA)
  const dist = new Float64Array(k + EXTRA)
  const atPlace = (q) => (list ? list[from + q] : from + q)
  try {
    try {
      s = ask(grid, k, reach, list, count)
    } catch (e) {
      stop(e.message)
      return 0
    }
    const { keep, part, pos } = s
    for (let no = 0; from < count; no++) {
      const m = Math.min(part, count - from)
      let got
      try {
        got = s.take(no)
        if (!agrees(grid, pos, m, atPlace, got, keep, k, reach)) throw new Error('the graphics card answered wrongly')
      } catch (e) {
        // Before any of this part was handed on: the processor goes on from here.
        stop(e.message)
        return from
      }
      for (let q = 0; q < m; q++) {
        const t = atPlace(q)
        const i = order[t]
        let f = settle(grid, pos, t, got.answers, got.from + q * keep, keep, k, idx, d2, place, dist)
        if (f < 0) f = grid.knn(i, k, idx, d2, reach)
        fn(i, f, idx, d2)
      }
      s.free(no)
      from += m
    }
    searches = 1
    return from
  } finally {
    s?.done()
    add(searches, from, performance.now() - began)
  }
}

/** Whether a part of the card's answers is the processor's own, on CHECKED of its points. */
function agrees(grid, pos, m, atPlace, got, keep, k, reach) {
  const idx = new Int32Array(k)
  const d2 = new Float64Array(k)
  const wantIdx = new Int32Array(k)
  const wantD2 = new Float64Array(k)
  const place = new Uint32Array(keep)
  const dist = new Float64Array(keep)
  for (let c = 0; c < CHECKED; c++) {
    const q = Math.floor(((c + 0.5) * m) / CHECKED)
    const t = atPlace(q)
    for (let a = 0, u; a < keep && (u = got.answers[got.from + q * keep + a]) !== NONE; a++) if (!(u < grid.n) || u === t) return false
    const f = settle(grid, pos, t, got.answers, got.from + q * keep, keep, k, idx, d2, place, dist)
    const want = grid.knn(grid.order[t], k, wantIdx, wantD2, reach)
    if (f < 0) {
      // Not settled, by neighbours too nearly as far as one another: the k-th is still where it should be.
      if (want !== k || Math.abs(dist[k - 1] - wantD2[k - 1]) > CLOSE * wantD2[k - 1]) return false
      continue
    }
    if (f !== want) return false
    for (let a = 0; a < f; a++) if (idx[a] !== wantIdx[a] || d2[a] !== wantD2[a]) return false
  }
  return true
}
