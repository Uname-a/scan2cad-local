// SPDX-License-Identifier: AGPL-3.0-only
// The box for a wall along the open line of a sketch (PARITY.md X19: a rib,
// a thin extrude): its thickness and to which side, pulled a distance or
// until it meets the part, with draft, its ends carried on to the part. The
// outline is a sketch of its own (thinmaths.js), drawn in the view as the
// numbers change; the engine's extrude does the rest. One step of undo.

import { mark, t, tn } from '../i18n.js'
import { unitWord } from '../lengths.js'
import { line, quietly } from './closeform.js'
import { wholeFeatures } from './copyform.js'
import { carriedSketch, onSheet } from './featurecopy.js'
import { groupThese } from './history.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { NoWall, chainsOf, drawnLoop, endOf, entitiesOf, longer, reachOf, sidesOf, wallOf } from './thinmaths.js'
import { plainly } from './tool-run.js'
import { viewer } from './view.js'

const WHY = {
  round: mark('The wall is thicker there than an arc of the line goes round: make it thinner, or put it on the other side.'),
  short: mark('A piece of the line is too short for a wall this thick: make it thinner, or put it on the other side.'),
  corner: mark('The line turns back on itself: a wall cannot follow it there.'),
}
/** The rays an end is carried on by run so far over the sketch, mm: in its very plane they would graze the face it lies on. */
const OVER_MM = 0.05

/** toolbox.js OWN. */
export function thinForm(el, host) {
  let fulls = null
  let chains = []
  let ends = []
  let walls = []
  let gone = false
  let turn = 0

  const select = (id, list) => make('select', { id }, ...list.map(([value, text]) => make('option', { value, text })))
  const number = (id, value, more = {}) => make('input', { type: 'number', id, value: String(value), step: '0.5', ...more })
  const row = (label, input, unit = '') => line(make('label', { for: input.id, text: label }), input, unit ? make('span', { class: 'dim', text: unit }) : null)
  const sketch = select('th-sketch', [])
  const thick = number('th-thick', 2, { min: '0', 'data-mm': '' })
  const side = select('th-side', [['both', t('Half to each side')], ['left', t('To one side')], ['right', t('To the other side')]])
  const extent = select('th-extent', [['distance', t('A distance')], ...(session.state.bodies.length ? [['toNext', t('Until it meets the part')]] : [])])
  const far = number('th-far', 10, { min: '0', 'data-mm': '' })
  const turned = make('input', { type: 'checkbox', id: 'th-back' })
  const draft = number('th-draft', 0, { min: '0', max: '45' })
  const carry = make('input', { type: 'checkbox', id: 'th-carry' })
  carry.checked = session.state.bodies.length > 0
  const op = select('th-op', [...(session.state.bodies.length ? [['join', t('Join it to the part')], ['cut', t('Cut it out of the part')]] : []), ['new', t('A body of its own')]])
  const tick = (input, label) => line(make('label', { class: 'check', for: input.id }, input, make('span', { text: label })))
  const farRow = row(t('Height'), far, unitWord())
  const said = make('p', { class: 'cut-said', role: 'status' })
  el.append(make('div', { class: 'cut-form hl-form' }, row(t('Sketch'), sketch), row(t('Thickness'), thick, unitWord()), row(t('Side'), side), row(t('How far'), extent), farRow, tick(turned, t('The other way')), row(t('Draft'), draft, '°'), tick(carry, t('Carry its ends on to the part')), row(t('Makes'), op), said))

  const picked = () => fulls?.get(Number(sketch.value)) ?? null
  const way = () => (turned.checked ? -1 : 1)
  const at3 = ({ origin, basisU, basisV, normal }, [u, v], h = 0) => origin.map((x, k) => x + u * basisU[k] + v * basisV[k] + h * normal[k])
  const T = () => Number(thick.value)
  const heightNow = () => (extent.value === 'distance' ? Number(far.value) : 0)

  /** How far each chain's ends go on, by rays along them at both sides and the middle: [[at its beginning, at its end], …]. */
  async function reaches() {
    if (!carry.checked || !session.state.bodies.length) return chains.map(() => [0, 0])
    const { frame } = picked()
    const rays = []
    const asked = []
    chains.forEach((c, i) => {
      if (c.closed) return
      const across = [...sidesOf(T(), side.value), sidesOf(T(), side.value).reduce((a, b) => a + b) / 2]
      for (const end of [0, 1]) {
        const { at, dir } = endOf(end ? c.pieces.at(-1) : c.pieces[0], end)
        const out = end ? dir : dir.map((x) => -x)
        const heights = [OVER_MM, ...(heightNow() > 1 ? [heightNow() / 2] : [])]
        for (const h of heights) for (const w of across) {
          asked.push([i, end])
          const from = [at[0] - w * dir[1], at[1] + w * dir[0]]
          rays.push({ from: at3(frame, from, way() * h), dir: at3({ ...frame, origin: [0, 0, 0] }, out) })
        }
      }
    })
    const hits = []
    for (let i = 0; i < rays.length; i += 200) {
      const r = await quietly('reverse_body_probe', { rays: rays.slice(i, i + 200) })
      if (!r.ok) throw new Error(plainly(r.error))
      hits.push(...r.json.rays.map((x) => x.hits ?? []))
    }
    return chains.map((_, i) => [0, 1].map((end) => reachOf(hits.filter((_h, q) => asked[q][0] === i && asked[q][1] === end), op.value === 'new' ? 0 : undefined)))
  }

  /** The walls as the box says now, drawn; said: what is in the way. */
  async function draw() {
    const mine = ++turn
    walls = []
    let words = ''
    farRow.hidden = extent.value !== 'distance'
    const f = picked()
    if (f) {
      const { chains: list, curves } = chainsOf(f.sketch.entities)
      chains = list
      if (curves) words = tn(curves, '{n} curve through points takes no wall: use lines and arcs.', '{n} curves through points take no wall: use lines and arcs.')
      if (chains.length > 1 && chains.some((c) => c.closed)) {
        words = t('A sketch with a closed outline takes a wall only where that is all it has.')
        chains = []
      }
      if (T() > 0 && chains.length) {
        try {
          ends = await reaches()
          if (gone || mine !== turn) return
          walls = chains.map((c, i) => wallOf(longer(c, ends[i].map((x) => x ?? 0)), T(), side.value))
          const loose = ends.flat().filter((x) => x === null).length
          if (loose) words = tn(loose, '{n} end meets nothing and stays where it is drawn.', '{n} ends meet nothing and stay where they are drawn.')
        } catch (err) {
          walls = []
          words = err instanceof NoWall ? t(WHY[err.message]) : err.message
        }
      }
    } else if (fulls) words = t('There is no sketch with a line in it yet: draw one, open at its ends.')
    if (gone || mine !== turn) return
    const lines = !f ? [] : walls.flatMap((w) => w.loops).flatMap((loop) => {
      const P = drawnLoop(loop)
      return [0, way() * heightNow()].filter((h, i) => !i || h).map((h) => ({ ends: Float32Array.from(P.slice(1).flatMap((p, i) => [...at3(f.frame, P[i], h), ...at3(f.frame, p, h)])), colour: '--accent' }))
    })
    viewer()?.setDrawn(lines)
    said.textContent = words
    host.sync()
  }
  for (const i of [sketch, thick, side, extent, far, turned, draft, carry, op]) i.onchange = () => draw()

  wholeFeatures().then((all) => {
    if (gone) return
    fulls = all
    const list = [...all.values()].filter((f) => f.kind === 'sketch' && f.frame && !f.suppressed && chainsOf(f.sketch?.entities ?? []).chains.length)
    // The one asked for, else the last with an open line, else the last.
    const open = list.filter((f) => chainsOf(f.sketch.entities).chains.some((c) => !c.closed))
    sketch.replaceChildren(...list.map((f) => make('option', { value: String(f.id), text: f.name })))
    sketch.value = String(list.find((f) => f.id === host.preset?.sketchId)?.id ?? open.at(-1)?.id ?? list.at(-1)?.id ?? '')
    draw()
  }).catch((err) => !gone && host.say(err.message, { bad: true }))

  /** A plane for the outline where the line's sketch lies: on the same face or world plane, so that it goes with it, else by its place; and how the sheet lies on it. */
  async function sheetFor({ plane: p, frame }) {
    const same = p.kind === 'bodyFace' ? { kind: 'bodyFace', body: p.body, face: p.face, ...(p.offset ? { offset: p.offset } : {}) } : p.kind === 'world' ? p : null
    for (const plane of [same, { kind: 'oriented', point: frame.origin, normal: frame.normal }]) {
      const at = plane && (await quietly('reverse_plane_describe', { plane })).json
      if (!at?.basisU) continue
      const sheet = onSheet({ r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] }, frame, at)
      if (sheet.way > 0 && Math.abs(sheet.lift) < 1e-3) return { plane, sheet }
    }
    throw new Error(t('The sketch’s plane was not found: draw the line in a new sketch.'))
  }
  async function add(feature) {
    const r = await call('reverse_feature_add', { feature }, { quiet: true })
    if (!r.ok) throw new Error(plainly(r.error))
    if (r.json?.result?.status === 'failed') throw new Error(plainly(r.json.result.message ?? t('The engine could not build it.')))
    return r.json.feature.id
  }
  return {
    ready: () => walls.length > 0 && (extent.value !== 'distance' || Number(far.value) > 0) && Number(draft.value) >= 0,
    enter: () => {},
    focus: () => thick.focus(),
    async make() {
      const from = session.state.steps
      const had = new Set(session.state.features.map((f) => f.name))
      let n = 1
      // Its outline's name too: a wall removed by itself leaves the outline behind.
      while ([t('Thin wall {n}', { n }), t('{name}, outline', { name: t('Thin wall {n}', { n }) })].some((x) => had.has(x))) n++
      const name = t('Thin wall {n}', { n })
      const f = picked()
      const loop = chains.some((c) => c.closed)
      const { plane, sheet } = await sheetFor(f)
      const { pieces } = carriedSketch({ entities: entitiesOf(walls), constraints: [] }, sheet)
      const outline = await add({ kind: 'sketch', name: t('{name}, outline', { name }), plane, sketch: { entities: pieces, project: false } })
      const h = heightNow()
      const pulled = await add({
        kind: 'extrude',
        name,
        sketchId: outline,
        regions: loop ? [{ at: sheet.of(walls[0].inside) }] : 'all',
        extent: extent.value === 'toNext' ? { kind: 'toNext', from: 0, reverse: turned.checked } : { kind: 'distance', from: turned.checked ? -h : 0, to: turned.checked ? 0 : h },
        ...(Number(draft.value) > 0 ? { draftDeg: Number(draft.value) } : {}),
        op: op.value,
      })
      return { ok: true, json: null, from, group: { ids: [outline, pulled], name } }
    },
    dispose() {
      gone = true
      viewer()?.setDrawn([])
    },
  }
}

/** After it is made: its outline and its extrude folded in the History under one name. */
export const wallMade = ({ group }) => groupThese(group.ids, group.name)
