// SPDX-License-Identifier: AGPL-3.0-only
// One fitted surface with its controls (PARITY.md X23): a smooth sheet through
// regions of the scan, or through the triangles selected. Its net lies over the
// scan and follows two sliders, how far it goes past the region is dragged by
// an arrow at its edge, and the miss is said and drawn at every step, worked
// out in the page (patchmaths.js). An arrow at its middle turns the net, by hand
// or as the scan suits. OK has the engine build it, one step of undo. With an
// edge held to a face beside it (patchsides.js) the engine builds it at once:
// how well it is held is the engine's to say.

import { mark, t } from '../i18n.js'
import { num } from '../format.js'
import { len, tu } from '../lengths.js'
import { barsEl, drawBars } from './bars.js'
import { quietly } from './closeform.js'
import { flowArrow } from './flowarrow.js'
import { showHandle } from './handle.js'
import { coloursOf, tellOf } from './livefield.js'
import { LEAST, MOST, fitPatch, flowFor, heldWhy, layOf, netFor, netLines, placeAt, reachFor, turnTo, turnedLay } from './patchmaths.js'
import { patchSides } from './patchsides.js'
import { hasTriangles } from './scan.js'
import { nameOf, now as regions, pickRegions, pickedRegions, placesOf, regionOf, verticesOf } from './regions.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { tries } from './tries.js'
import { endPick, viewer } from './view.js'

/** Places read for the picture and the figures; the engine fits through as many of its own points. */
const PLACES = 4000
/** Past the region at first, % of its extent: enough to meet a neighbour, near enough not to run away. */
const REACH = 10
/** At rest so long, one with an edge held is built again, ms. */
const REST_MS = 400

/** The box's form (toolbox.js OWN). host.preset: { regions: [their numbers] }. */
export function patchForm(el, host) {
  /** ids: the regions' numbers, or null for what is selected; own: the net that suits the region (suits), until a slider is moved; flat: how the region lies by itself, deg: how far the net is turned from that; laid: the engine's own figures while an edge is held. */
  const now = { ids: null, P: null, flat: null, deg: 0, laid: null, lay: null, net: null, suits: null, own: true, reach: REACH, got: null, turn: 0, gone: false }
  const chosen = make('span', { class: 'wz-names', text: t('Regions of one smooth face') })
  const again = make('button', { class: 'small', id: 'pf-pick', text: t('Pick'), click: () => choose() })
  const add = make('button', { class: 'small', id: 'pf-add', text: t('Add a region'), hidden: true, title: t('Another region of the same smooth face, laid through with those there are'), click: () => choose(true) })
  const slider = (id) => make('input', { type: 'range', id, min: String(LEAST), max: String(MOST), step: '1', value: String(LEAST), title: t('More follow the scan closer; fewer are smoother') })
  const [long, short] = [slider('pf-u'), slider('pf-v')]
  const [longSaid, shortSaid, reachSaid] = Array.from({ length: 3 }, () => make('output', { class: 'pf-n' }))
  const suits = make('button', { class: 'small', text: t('As the scan suits'), title: t('As few as follow the scan about as closely as more would') })
  const reach = make('input', { type: 'range', id: 'pf-reach', min: '0', max: '100', step: '1', value: String(REACH), title: t('Drag the arrow in the view, or the slider') })
  const turned = make('input', { type: 'range', id: 'pf-turn', min: '-90', max: '90', step: '1', value: '0', title: t('Drag the arrow in the view, or the slider') })
  const turnSaid = make('output', { class: 'pf-n' })
  const flow = make('button', { class: 'small', id: 'pf-flow', text: t('As the scan runs'), title: t('Turned so that few lines follow the scan as closely as they can') })
  const bars = barsEl()
  const said = make('p', { class: 'cut-said', role: 'status' })
  const row = (label, id, ...rest) => make('div', { class: 'cut-line' }, make('label', { for: id, text: label }), ...rest)
  const tried = tries(host, said, { call: quietly, leave: () => {} })
  const sides = patchSides(host, { patch: () => now.got, changed: () => built(0) })
  const parts = make('div', { class: 'cut-rows', hidden: true }, row(t('Net, long way'), 'pf-u', long, longSaid), row(t('Net, short way'), 'pf-v', short, shortSaid), make('div', { class: 'cut-line' }, suits), row(t('Turned'), 'pf-turn', turned, turnSaid), make('div', { class: 'cut-line' }, flow), row(t('Past its edge'), 'pf-reach', reach, reachSaid), sides.el, bars, said)
  el.append(make('div', { class: 'cut-form pf-form' }, make('div', { class: 'cut-line' }, chosen, again, add), parts))

  const T = () => session.T ?? 0.1
  const R = () => Math.max(viewer()?.deviation()?.R ?? 0, 2 * T())

  /** One picture a frame, however fast a slider goes. */
  let asked = 0
  const soon = () => (asked ||= requestAnimationFrame(() => ((asked = 0), now.gone || lay())))
  for (const [input, k] of [[long, 'u'], [short, 'v']])
    input.oninput = () => {
      now.net = { ...now.net, [k]: Number(input.value) }
      now.own = false
      soon()
    }
  suits.onclick = () => {
    now.own = true
    soon()
  }
  /** The net turned: which of its edges lies where is another then, so none stays held. */
  const setTurn = (deg) => {
    if (deg === now.deg || !now.flat) return
    Object.assign(now, { deg, lay: turnedLay(now.flat, deg) })
    if (sides.any()) {
      sides.free()
      host.say(t('Turned, its edges run elsewhere: none is held any more. Click them again.'))
      built(0)
    }
    soon()
  }
  /** The net that suits it as it is turned, once that is done. */
  const settled = () => ((now.suits = netFor(now.P, { reach: now.reach, lay: now.lay })), soon())
  turned.oninput = () => setTurn(Number(turned.value))
  turned.onchange = settled
  flow.onclick = () => (setTurn(flowFor(now.P, { reach: now.reach, lay: now.flat })), settled())
  const arrow = flowArrow({
    set: (deg) => (setTurn(deg), clearTimeout(rest), (rest = setTimeout(() => now.gone || settled(), REST_MS))),
    degAt: ({ from, dir }) => {
      const { at, n } = now.flat
      const on = placeAt(now.got, 0, 0)
      const over = dir.reduce((s, v, i) => s + v * n[i], 0)
      if (Math.abs(over) < 0.05) return null
      const far = on.reduce((s, v, i) => s + (v - from[i]) * n[i], 0) / over
      return turnTo({ ...now.flat, at }, from.map((v, i) => v + far * dir[i]))
    },
  })
  let rest = 0
  const setReach = (v) => {
    now.reach = v
    soon()
  }
  reach.oninput = () => setReach(Number(reach.value))

  function lay() {
    if (!now.P) return
    if (now.own) now.net = now.suits
    if (sides.any()) built()
    now.got = fitPatch(now.P, { net: now.net, reach: now.reach, lay: now.lay })
    long.value = now.net.u
    short.value = now.net.v
    reach.value = now.reach
    longSaid.textContent = now.net.u
    shortSaid.textContent = now.net.v
    reachSaid.textContent = `${now.reach} %`
    turned.value = now.deg
    turnSaid.textContent = `${num(now.deg, 1)}°`
    suits.disabled = now.own
    tell()
    show()
    handle()
    host.sync()
  }
  function tell() {
    // The engine's own words stand while an edge is held.
    if (sides.any()) return (bars.hidden = true)
    bars.hidden = false
    const g = now.got
    said.classList.toggle('am-far', !g)
    if (!g) return (said.textContent = t('Too little of the scan lies there for this net: take fewer lines.'))
    const told = tellOf(g.misses, T(), R())
    drawBars(bars, told.bars, T(), R())
    said.textContent = tu('Typically {rms} mm off the scan, {worst} mm at most; {share} % within ±{T} mm.', { rms: len(g.rms, 3), worst: len(g.worst, 3), share: num(told.within, 1), T: len(T()) })
  }
  function show() {
    const v = viewer()
    if (!v || now.gone) return
    v.setMarks(sides.marks())
    if (!now.got) {
      v.setDrawn([])
      return v.setMisses(null)
    }
    const { border, lines } = netLines(now.got)
    // The engine's own surface is what is seen while an edge is held; its edges are there to be clicked.
    if (sides.any()) {
      v.setDrawn(border.map((points) => ({ points, colour: '--dim' })))
      return v.setMisses(null)
    }
    v.setDrawn([...lines.map((points) => ({ points, colour: '--hint-sym' })), ...border.map((points) => ({ points, colour: '--accent' }))])
    v.setMisses(now.P, coloursOf(now.got.misses, T(), R()))
  }
  /** The arrow at the middle of its far edge, along it: how far it goes past the region. */
  function handle() {
    const g = now.got
    if (now.gone || !g) return (arrow.show(null), showHandle(null))
    const [[lo, hi], [v0, v1]] = g.ranges
    const run = Math.min(hi - lo, v1 - v0) / 4
    arrow.show({ ends: [-run, run].map((x) => placeAt(g, x, 0)), deg: now.deg })
    const [middle, half] = [(lo + hi) / 2, (hi - lo) / 2]
    const across = (v0 + v1) / 2
    const edge = placeAt(g, hi, across)
    const dir = g.lay.u
    showHandle({
      kind: 'cut',
      value: { at: half, angleDeg: 0 },
      cut: { at: edge.map((c, i) => c - half * dir[i]), dir, most: 3 * half },
      running: () => false,
      set: (_path, v) => setReach(reachFor(g.ranges[0], now.reach, middle + v)),
      preview: () => {},
      takeBack: () => {},
      ok: () => host.ok(),
    })
  }

  /** One region clicked is laid at once; more: others of the same face with it. */
  async function choose(more = false) {
    host.say('')
    let got = null
    try {
      got = more ? await pickRegions({ multiple: true, hint: t('Click the other regions of the same face, then press Enter') }) : [await pickRegions({ hint: t('Click a region of the scan to lay a surface through') })].filter(Boolean)
    } catch (err) {
      host.say(err.message, { bad: true })
    }
    host.picked()
    if (got?.length && !now.gone) await take([...new Set([...(more ? now.ids : []), ...got.map((r) => r.id)])])
  }
  async function take(ids) {
    const mine = ++now.turn
    const { P: read, N } = await placesOf(ids, PLACES)
    const P = Float32Array.from(read)
    if (now.gone || mine !== now.turn) return
    if (P.length < 48) return host.say(t('Too little of the scan lies there to fit a surface.'), { bad: true })
    const out = [0, 1, 2].map((k) => N.reduce((s, v, i) => (i % 3 === k ? s + v : s), 0))
    const lies = layOf(P, { out })
    Object.assign(now, { ids, P, flat: lies, deg: 0, lay: lies, suits: netFor(P, { reach: now.reach, lay: lies }), own: true, got: null })
    chosen.textContent = ids ? ids.map((id) => nameOf(regionOf(id))).join(', ') : t('What is selected on the scan')
    again.textContent = t('Pick again')
    add.hidden = !ids
    parts.hidden = false
    if (sides.any()) (sides.free(), built(0))
    now.region = null
    sides.show()
    lay()
    sides.start()
  }

  async function build() {
    // Held, it stands there as tried.
    if (sides.any()) return tried.form.make()
    const r = await call('reverse_feature_add', { feature: await feature() })
    return r.ok ? r : { ...r, error: plainly(r.error) }
  }
  async function feature() {
    now.region ??= await verticesOf(now.ids, PLACES)
    const { u, n } = now.lay
    return { kind: 'surface', region: [...new Set([...now.region, ...sides.past()])], shape: 'freeform', fit: { net: now.net, expandPct: now.reach, ...(now.deg || sides.any() ? { along: u, normal: n } : {}), ...(sides.any() ? { sides: sides.wanted() } : {}) } }
  }
  let waits = 0
  /** Built by the engine with its edges held, once nothing changes for a moment; taken back where none is held any more. */
  function built(ms = REST_MS) {
    clearTimeout(waits)
    waits = setTimeout(async () => {
      if (now.gone) return
      if (!sides.any()) {
        await tried.form.undo()
        if (!now.gone) lay()
        return
      }
      bars.hidden = true
      host.sync()
      let away = false
      await tried.run(async (go) => {
        const r = await go('reverse_feature_add', { feature: await feature() })
        const { result } = r.json ?? {}
        if (!r.ok || result?.status === 'failed') {
          const said = r.ok ? result.message : r.error
          const no = heldWhy(said)
          if (!no?.edge) throw new Error(plainly(said))
          const why = {
            square: mark('Edge {n}: the face there stands across the surface, which cannot run into it smoothly. Choose Touching.'),
            short: mark('Edge {n}: the face beside it runs along only a part of it. Turn the surface so that the edge lies along the face, or hold another edge.'),
            away: mark('Edge {n} cannot be laid on the face there. Leave it free: “Cut and sew” brings the two together where they cross.'),
          }
          throw new Error(t(why[no.why], { n: no.edge }))
        }
        const s = result?.surface ?? r.json?.surface
        sides.told(s?.sides)
        // Held to a face it does not run into by itself, it can be pulled off its own scan.
        away = Boolean(s && s.rms > T() && s.rms > 2 * (now.got?.rms ?? 0))
        return { stands: true, text: s ? [tu('Typically {rms} mm off the scan, {worst} mm at most.', { rms: len(s.rms, 3), worst: len(s.max, 3) }), away ? t('Held so it leaves the scan: choose Touching, or let the edge go.') : ''].filter(Boolean).join(' ') : '' }
      }, { last: true })
      if (now.gone) return
      said.classList.toggle('am-far', away)
      show()
      host.sync()
    }, ms)
  }

  const given = (host.preset?.regions?.map(regionOf) ?? pickedRegions()).filter(Boolean)
  const wrong = (err) => host.say(err.message, { bad: true })
  if (given.length) take(given.map((r) => r.id)).catch(wrong)
  else if (regions.chosen.count) take(null).catch(wrong)
  else if (hasTriangles()) choose()
  else host.say(t('This scan is points alone: it has no regions to fit a surface through.'), { bad: true })
  return {
    ready: () => Boolean(now.got) && (!sides.any() || tried.form.ready()),
    enter: () => {},
    make: build,
    focus: () => again.focus(),
    handle,
    undo: () => (clearTimeout(waits), tried.form.undo()),
    dispose() {
      now.gone = true
      clearTimeout(waits)
      clearTimeout(rest)
      sides.dispose()
      arrow.dispose()
      tried.form.dispose()
      cancelAnimationFrame(asked)
      endPick(null)
      showHandle(null)
      viewer()?.setDrawn([])
      viewer()?.setMisses(null)
      viewer()?.setMarks([])
    },
  }
}
