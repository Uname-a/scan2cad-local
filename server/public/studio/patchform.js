// SPDX-License-Identifier: AGPL-3.0-only
// One fitted surface with its controls (PARITY.md X23): a smooth sheet through
// regions of the scan, or through the triangles selected. Its net lies over the
// scan and follows two sliders, how far it goes past the region is dragged by
// an arrow at its edge, and the miss is said and drawn at every step, worked
// out in the page (patchmaths.js). OK has the engine build it, one step of undo.

import { t } from '../i18n.js'
import { num } from '../format.js'
import { len, tu } from '../lengths.js'
import { barsEl, drawBars } from './bars.js'
import { showHandle } from './handle.js'
import { coloursOf, tellOf } from './livefield.js'
import { LEAST, MOST, fitPatch, layOf, netFor, netLines, placeAt, reachFor } from './patchmaths.js'
import { hasTriangles } from './scan.js'
import { nameOf, now as regions, pickRegions, pickedRegions, placesOf, regionOf, verticesOf } from './regions.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, viewer } from './view.js'

/** Places read for the picture and the figures; the engine fits through as many of its own points. */
const PLACES = 4000
/** Past the region at first, % of its extent: enough to meet a neighbour, near enough not to run away. */
const REACH = 10

/** The box's form (toolbox.js OWN). host.preset: { regions: [their numbers] }. */
export function patchForm(el, host) {
  /** ids: the regions' numbers, or null for what is selected; own: the net that suits the region (suits), until a slider is moved. */
  const now = { ids: null, P: null, lay: null, net: null, suits: null, own: true, reach: REACH, got: null, turn: 0, gone: false }
  const chosen = make('span', { class: 'wz-names', text: t('Regions of one smooth face') })
  const again = make('button', { class: 'small', id: 'pf-pick', text: t('Pick'), click: () => choose() })
  const slider = (id) => make('input', { type: 'range', id, min: String(LEAST), max: String(MOST), step: '1', value: String(LEAST), title: t('More follow the scan closer; fewer are smoother') })
  const [long, short] = [slider('pf-u'), slider('pf-v')]
  const [longSaid, shortSaid, reachSaid] = Array.from({ length: 3 }, () => make('output', { class: 'pf-n' }))
  const suits = make('button', { class: 'small', text: t('As the scan suits'), title: t('As few as follow the scan about as closely as more would') })
  const reach = make('input', { type: 'range', id: 'pf-reach', min: '0', max: '100', step: '1', value: String(REACH), title: t('Drag the arrow in the view, or the slider') })
  const bars = barsEl()
  const said = make('p', { class: 'cut-said', role: 'status' })
  const row = (label, id, ...rest) => make('div', { class: 'cut-line' }, make('label', { for: id, text: label }), ...rest)
  const parts = make('div', { class: 'cut-rows', hidden: true }, row(t('Net, long way'), 'pf-u', long, longSaid), row(t('Net, short way'), 'pf-v', short, shortSaid), make('div', { class: 'cut-line' }, suits), row(t('Past its edge'), 'pf-reach', reach, reachSaid), bars, said)
  el.append(make('div', { class: 'cut-form pf-form' }, make('div', { class: 'cut-line' }, chosen, again), parts))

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
  const setReach = (v) => {
    now.reach = v
    soon()
  }
  reach.oninput = () => setReach(Number(reach.value))

  function lay() {
    if (!now.P) return
    if (now.own) now.net = now.suits
    now.got = fitPatch(now.P, { net: now.net, reach: now.reach, lay: now.lay })
    long.value = now.net.u
    short.value = now.net.v
    reach.value = now.reach
    longSaid.textContent = now.net.u
    shortSaid.textContent = now.net.v
    reachSaid.textContent = `${now.reach} %`
    suits.disabled = now.own
    tell()
    show()
    handle()
    host.sync()
  }
  function tell() {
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
    if (!now.got) {
      v.setDrawn([])
      return v.setMisses(null)
    }
    const { border, lines } = netLines(now.got)
    v.setDrawn([...lines.map((points) => ({ points, colour: '--hint-sym' })), ...border.map((points) => ({ points, colour: '--accent' }))])
    v.setMisses(now.P, coloursOf(now.got.misses, T(), R()))
  }
  /** The arrow at the middle of its far edge, along it: how far it goes past the region. */
  function handle() {
    const g = now.got
    if (now.gone || !g) return showHandle(null)
    const [[lo, hi], [v0, v1]] = g.ranges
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

  async function choose() {
    host.say('')
    let got = null
    try {
      got = await pickRegions({ multiple: true, hint: t('Click the regions of one smooth face, then press Enter') })
    } catch (err) {
      host.say(err.message, { bad: true })
    }
    host.picked()
    if (got?.length && !now.gone) await take(got.map((r) => r.id))
  }
  async function take(ids) {
    const mine = ++now.turn
    const { P: read, N } = await placesOf(ids, PLACES)
    const P = Float32Array.from(read)
    if (now.gone || mine !== now.turn) return
    if (P.length < 48) return host.say(t('Too little of the scan lies there to fit a surface.'), { bad: true })
    const out = [0, 1, 2].map((k) => N.reduce((s, v, i) => (i % 3 === k ? s + v : s), 0))
    const lies = layOf(P, { out })
    Object.assign(now, { ids, P, lay: lies, suits: netFor(P, { reach: now.reach, lay: lies }), own: true, got: null })
    chosen.textContent = ids ? ids.map((id) => nameOf(regionOf(id))).join(', ') : t('What is selected on the scan')
    again.textContent = t('Pick again')
    parts.hidden = false
    lay()
  }

  async function build() {
    const region = await verticesOf(now.ids, PLACES)
    const r = await call('reverse_feature_add', { feature: { kind: 'surface', region, shape: 'freeform', fit: { net: now.net, expandPct: now.reach } } })
    return r.ok ? r : { ...r, error: plainly(r.error) }
  }

  const given = (host.preset?.regions?.map(regionOf) ?? pickedRegions()).filter(Boolean)
  const wrong = (err) => host.say(err.message, { bad: true })
  if (given.length) take(given.map((r) => r.id)).catch(wrong)
  else if (regions.chosen.count) take(null).catch(wrong)
  else if (hasTriangles()) choose()
  else host.say(t('This scan is points alone: it has no regions to fit a surface through.'), { bad: true })
  return {
    ready: () => Boolean(now.got),
    enter: () => {},
    make: build,
    focus: () => again.focus(),
    handle,
    dispose() {
      now.gone = true
      cancelAnimationFrame(asked)
      endPick(null)
      showHandle(null)
      viewer()?.setDrawn([])
      viewer()?.setMisses(null)
    },
  }
}
