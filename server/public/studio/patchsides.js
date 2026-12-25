// SPDX-License-Identifier: AGPL-3.0-only
// The edges of a fitted surface held to the faces beside them (PARITY.md X23):
// each is clicked in the view, or chosen in its row, and lies on the nearest
// face of the part there, touching it or tangent to it. The engine does the
// holding and says how well it did; this finds the face and keeps the rows.

import { num } from '../format.js'
import { mark, t } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { nearestOn, triangleTree } from '../mesh/signed.js'
import { line, quietly } from './closeform.js'
import { EDGES, alongEdge, besideOf, netLines, probedRows, shortOf } from './patchmaths.js'
import { verticesPast } from './regions.js'
import { session } from './session.js'
import { make } from './shell-ui.js'
import { endPick, pick, skins, viewer } from './view.js'

/** So near a drawn edge a click is on it, px: its number is as wide, and the region's own edge lies a little inside it. */
const NEAR = 20
/** A face is beside an edge up to this far off, of the patch's shorter side, and no less than so many mm. */
const BESIDE = 0.15
const LEAST_MM = 2
/** The face is looked for so far past the edge, mm: at the edge itself another of the body's may be as near, and a region can end a few triangles short of the face that goes on from it. */
const PAST = [0.5, 1, 2]
/** An edge further off its face than this, mm, or tangent to it no better than this, is said in red. */
const [BAR_MM, BAR_DEG] = [0.05, 0.5]
/** The numbers at the edges, as the inspection report colours its own. */
const [FREE, HELD] = ['#6b7280', '#1e4fd8']
const MODES = { free: mark('Free'), contact: mark('Touching'), tangent: mark('Tangent') }
/** What a click on an edge makes of it next. */
const NEXT = { free: null, tangent: 'contact', contact: 'free' }

/** host: the box's; patch(): the surface as the page has it (patchmaths.js fitPatch); changed(): an edge is held otherwise. */
export function patchSides(host, { patch, changed }) {
  /** By the edge's name: { mode, body, face, name, told: the engine's word on it, or null, past: the scan's vertex that carries the region onto the face, or null }. */
  const held = Object.fromEntries(EDGES.map((e) => [e, { mode: 'free', body: null, face: null, name: '', told: null, past: null }]))
  let turn = 0
  let gone = false
  const rows = EDGES.map((edge, i) => {
    const mode = make('select', { id: `pf-${edge}`, 'data-edge': edge }, ...Object.entries(MODES).map(([value, text]) => make('option', { value, text: t(text) })))
    const said = make('span', { class: 'dim small pf-side' })
    mode.onchange = () => hold(edge, mode.value)
    return { edge, mode, said, row: line(make('label', { for: mode.id, text: t('Edge {n}', { n: i + 1 }) }), mode, said) }
  })
  const again = make('button', { class: 'small', id: 'pf-edges', text: t('Click an edge'), title: t('Click it again for touching, and once more to let it go'), click: () => start() })

  const el = make('div', { class: 'cut-rows pf-sides', hidden: true }, make('div', { class: 'cut-line' }, make('span', { class: 'dim small', text: t('Edges held to the faces beside them') }), again), ...rows.map((r) => r.row))

  function draw() {
    for (const { edge, mode, said } of rows) {
      const h = held[edge]
      mode.value = h.mode
      const off = h.told && (h.told.gap > BAR_MM || (h.mode === 'tangent' && h.told.angle > BAR_DEG))
      said.classList.toggle('am-far', Boolean(off))
      said.textContent = h.mode === 'free' ? '' : !h.told ? h.name : h.told.angle === null ? tu('{name}: {gap} mm off', { name: h.name, gap: len(h.told.gap, 3) }) : tu('{name}: {gap} mm and {deg}° off', { name: h.name, gap: len(h.told.gap, 3), deg: num(h.told.angle, 2) })
    }
  }

  /** The face an edge lies by, off the engine, the way it faces off the triangles drawn. */
  async function faceBy(edge) {
    const g = patch()
    // Held, the engine's edge lies where the region ends, with nothing past it.
    const along = alongEdge(g, edge, { reach: g.reach })
    const bodies = session.state.bodies.filter((b) => b.visible !== false).map((b) => b.id)
    if (!bodies.length) return null
    const beyond = PAST.map((by) => along.map((p) => ({ ...p, at: p.at.map((v, k) => v + by * p.out[k]) })))
    let why = ''
    const [at, ...past] = await probedRows([along, ...beyond], async (places) => {
      const r = await quietly('reverse_body_probe', { points: places.map((p) => p.at.map((v) => Math.round(v * 1e5) / 1e5)), bodies })
      if (!r.ok) why = r.error
      return r.ok ? r.json.points : null
    })
    if (why && !past.flat().some((p) => p.body) && !/projection/.test(why)) throw new Error(why)
    const short = Math.min(...g.ranges.map(([lo, hi]) => hi - lo))
    const far = Math.max(LEAST_MM, BESIDE * short)
    const trees = skins().map(triangleTree)
    const wayAt = (p) => {
      const hit = trees.map((tree) => ({ tree, hit: nearestOn(tree, p, null, far) })).filter((x) => x.hit).sort((a, b) => Math.abs(a.hit.d) - Math.abs(b.hit.d))[0]
      if (!hit) return null
      const [a, b, c] = [0, 3, 6].map((k) => hit.tree.soup.subarray(9 * hit.hit.triangle + k, 9 * hit.hit.triangle + k + 3))
      const [u, v] = [[0, 1, 2].map((i) => b[i] - a[i]), [0, 1, 2].map((i) => c[i] - a[i])]
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const l = Math.hypot(...n)
      return l ? n.map((x) => x / l) : null
    }
    const found = past.map((row, k) => row.map((p, i) => (p.body && p.face ? { body: p.body.id, name: p.face.madeBy?.name ?? p.body.name, face: p.face.index, distance: p.distance, normal: wayAt(p.nearest ?? beyond[k][i].at) } : null)))
    // Where two faces meet at the edge, the one that goes on from the surface is meant.
    const all = found.map((row) => besideOf(along, row, far)).filter(Boolean)
    const by = all.find((x) => x.mode === 'tangent') ?? all[0]
    // A face that goes on from the surface begins where its region ends, or a hair past it.
    const wanting = by?.mode === 'tangent' ? shortOf(along, at.map((p) => p.nearest)) : 0
    const [vertex] = wanting ? await verticesPast([{ place: along[along.length >> 1], by: wanting, reach: far }]) : [null]
    return by && { ...by, past: vertex }
  }

  /** An edge held so; mode null: as the face there is met best. */
  async function hold(edge, mode) {
    const h = held[edge]
    host.say('')
    if (mode !== 'free' && h.face === null) {
      const mine = ++turn
      let by
      try {
        by = await faceBy(edge)
      } catch (err) {
        host.say(err.message, { bad: true })
        return draw()
      }
      if (gone || mine !== turn) return draw()
      if (!by) {
        host.say(t('No face of the part lies along that edge: let the surface go further past its region, or turn it.'), { bad: true })
        return draw()
      }
      Object.assign(h, by, { mode: mode ?? by.mode })
    } else h.mode = mode ?? 'tangent'
    if (h.mode === 'free') Object.assign(h, { face: null, body: null, name: '', past: null })
    h.told = null
    draw()
    changed()
  }

  /** The edge under the pointer: { edge, ends }, or null. */
  function at(e) {
    const g = patch()
    if (!g) return null
    let best = null
    netLines(g).border.forEach((points, i) => {
      const on = points.map((p) => viewer().onPage(p))
      for (let k = 1; k < on.length; k++) {
        const [[ax, ay], [bx, by]] = [on[k - 1], on[k]]
        const [dx, dy] = [bx - ax, by - ay]
        const s = Math.max(0, Math.min(1, ((e.clientX - ax) * dx + (e.clientY - ay) * dy) / (dx * dx + dy * dy || 1)))
        const off = Math.hypot(ax + s * dx - e.clientX, ay + s * dy - e.clientY)
        if (off <= NEAR && (!best || off < best.off)) best = { off, edge: EDGES[i], ends: points.slice(1).flatMap((p, j) => [...points[j], ...p]) }
      }
    })
    return best
  }
  let asks = 0
  async function start() {
    if (el.hidden || gone) return
    const mine = ++asks
    while (mine === asks && !gone) {
      const got = await pick('point', { hint: t('Click an edge of the surface to hold it to the face beside it'), beside: true, own: (e) => { const x = at(e); return x && { type: 'point', value: x, hot: { edges: [x.ends] } } } })
      if (mine !== asks || gone) return
      host.picked()
      if (!got) return
      await hold(got.edge, held[got.edge].mode === 'free' ? null : NEXT[held[got.edge].mode])
    }
  }
  const list = () => EDGES.filter((e) => held[e].mode !== 'free')

  return {
    el,
    start,
    /** The rows, where there is a face to hold an edge to. */
    show() {
      el.hidden = !session.state.bodies.some((b) => b.visible !== false)
      draw()
    },
    any: () => list().length > 0,
    /** As the engine takes them (fit.sides). */
    wanted: () => list().map((edge) => ({ edge, body: held[edge].body, face: held[edge].face, mode: held[edge].mode })),
    /** The scan's vertices that carry the region onto the faces it is held to. */
    past: () => list().map((edge) => held[edge].past).filter((v) => v !== null),
    /** The engine's word on each: { edge, gap, angle }. */
    told(sides) {
      for (const e of EDGES) held[e].told = null
      for (const s of sides ?? []) if (held[s.edge]) held[s.edge].told = { gap: s.gap ?? 0, angle: s.angle ?? null }
      draw()
    },
    /** Another region, or its net turned: which edge lies where is another. */
    free() {
      turn++
      for (const e of EDGES) Object.assign(held[e], { mode: 'free', body: null, face: null, name: '', told: null, past: null })
      draw()
    },
    /** Their numbers in the view, off the edges' middles: the arrow for how far it reaches stands in one of them. */
    marks: () => (el.hidden || !patch() ? [] : netLines(patch()).border.map((points, i) => ({ at: points[Math.round(points.length / 3)], text: String(i + 1), colour: held[EDGES[i]].mode === 'free' ? FREE : HELD }))),
    dispose() {
      gone = true
      asks++
      endPick(null)
    },
  }
}
