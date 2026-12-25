// SPDX-License-Identifier: AGPL-3.0-only
// Beside the forms of Thin wall and Rib (PARITY.md X19): the band the wall takes
// up along its line drawn in the view, and under its thickness what the scan
// has there, read across the line (acrossmaths.js): how thick, how much each
// side leans, and whether the line lies in its middle. A thin wall opened again
// says whether its ends are in the part still, and carries them on anew.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { draftOffer, leaningWay } from './acrossmaths.js'
import { fill } from './fillin.js'
import { back, placed, pointed } from './rigid.js'
import { hasTriangles, moved, scanWhole } from './scan.js'
import { call, featureFull, session } from './session.js'
import { make } from './shell-ui.js'
import { endRays, freeEnds, movedBy, runsOf, sidesOf } from './thinmaths.js'
import { viewer } from './view.js'
import { wallOffers } from './wallmaths.js'

/** So near the wall's middle, or one of its sides, a line is on it, mm and a share of the thickness. */
const ON_IT = [0.1, 0.05]

/** formaids.js. */
export function lineAids(host) {
  const rib = host.kind === 'rib'
  const at = rib ? { thick: 'thickness', side: 'side' } : { thick: 'thin.thickness', side: 'thin.side' }
  const held = () => host.form()?.value() ?? {}
  const wall = () => (rib ? held() : (held().thin ?? {}))
  let gone = false
  /** The sketch the form names, whole. */
  let sketch = { key: null, whole: null }
  async function sketchNow() {
    const id = held().sketchId
    const f = session.state?.features.find((x) => x.kind === 'sketch' && (x.id === id || x.name === id))
    const key = f ? `${f.id}/${session.state.seq}` : null
    if (sketch.key !== key) sketch = { key, whole: f ? featureFull(f.id).catch(() => null) : null }
    return sketch.whole
  }

  /** The band at the line: in the sketch's plane for a wall pulled from it, square to it for a rib. */
  async function draw() {
    const f = await sketchNow()
    if (gone) return
    const { thickness, side = 'both' } = wall()
    const runs = f?.frame ? runsOf(f.sketch?.entities ?? []) : []
    if (!runs.length || !(thickness > 0)) return viewer()?.setDrawn([])
    const { origin, basisU, basisV, normal } = f.frame
    const lift = (run, h = 0) => run.map(([u, v]) => origin.map((x, k) => x + u * basisU[k] + v * basisV[k] + h * normal[k]))
    const sides = sidesOf(thickness, side)
    viewer()?.setDrawn(runs.flatMap((r) => {
      const [one, two] = sides.map((by) => (rib ? lift(r.run, by) : lift(movedBy(r, by))))
      const edges = [one, two, ...(r.closed ? [] : [[one[0], two[0]], [one.at(-1), two.at(-1)]])]
      return [...edges.map((points) => ({ points, colour: '--accent' })), { points: lift(r.run), colour: '--measure' }]
    }))
  }

  // ---- read off the scan

  const el = make('div', { class: 'sf-note wl', role: 'status' })
  const button = (text, click, title) => make('button', { class: 'small', type: 'button', text, title, click })
  const ask = () => button(t('Read it off the scan'), read, t('Looks across the line for the scan’s own wall: its thickness and its draft'))
  const start = () => fill(el, ask())
  const say = (text) => fill(el, make('p', { text }), ask())
  async function read() {
    fill(el, make('p', { text: t('Reading the scan…') }))
    try {
      const f = await sketchNow()
      if (!f?.frame || !runsOf(f.sketch?.entities ?? []).length) return say(t('Choose a sketch with a line in it first: the scan is read across the line.'))
      const got = await acrossRead(f, rib ? 'rib' : 'wall', wayNow())
      if (!gone) got ? tell(got, f) : say(t('The scan has no wall along this line that both sides were scanned of.'))
    } catch (err) {
      if (!gone) say(t('The wall could not be read: {why}', { why: err.message }))
    }
  }
  /** Which way from the line the wall goes, where the form says it: 1 to a rib's left, or along the sketch's normal; -1 the other; 0 not said. */
  function wayNow() {
    const { reverse, extent } = held()
    if (rib) return typeof reverse === 'boolean' ? (reverse ? -1 : 1) : 0
    if (extent?.kind === 'distance') return Math.sign((extent.to ?? 0) + (extent.from ?? 0))
    return extent?.reverse === true ? -1 : extent?.kind === 'symmetric' ? 0 : 1
  }
  function tell({ mm, spread, draftDeg, off, tiltDeg, way }, f) {
    const near = ON_IT[0] + ON_IT[1] * mm
    const lies = [['both', 0], ['left', mm / 2], ['right', -mm / 2]].find(([, by]) => Math.abs(off - by) <= near)?.[0]
    // A rib's draft is told as it widens into the part, a pulled wall's as it narrows away from its sketch.
    const draft = draftOffer(rib ? draftDeg : -draftDeg)
    const leaning = tiltDeg && !rib ? leaningWay({ frame: f.frame, entities: f.sketch.entities }, { tiltDeg, way }) : null
    const [first, ...more] = wallOffers({ mm, spread })
    const press = (o) => button(o.round ? tu('{n} mm', { n: len(o.v) }) : tu('As read: {n} mm', { n: len(o.v, 3) }), () => host.form().set(at.thick, o.v), o.round ? t('The round value the scan cannot tell from its own wall') : t('As it was read'))
    const notes = [
      draftDeg ? (rib === draftDeg > 0 ? t('Each side leans {n}°.', { n: num(Math.abs(draftDeg), 2) }) : t('Each side leans {n}° the other way: a draft cannot make that.', { n: num(Math.abs(draftDeg), 2) })) : t('Its sides are straight.'),
      lies ? '' : tu('The line lies {n} mm beside the wall’s middle: move it in the sketch.', { n: len(Math.abs(off), 2) }),
      tiltDeg ? t('As a whole it leans {n}° to one side.', { n: num(Math.abs(tiltDeg), 2) }) : '',
      tiltDeg && !leaning ? t('Made from this sketch it stands straight: tilt the sketch’s plane by as much to follow the scan.') : '',
    ].filter(Boolean)
    fill(el, 
      make('div', { class: 'wl-row' }, make('span', { class: 'wl-read', text: tu('{mm} mm ± {spread} at the line', { mm: len(mm, 3), spread: len(spread, 3) }) }), ...[first, ...more].filter(Boolean).map(press)),
      make('div', { class: 'wl-row' }, make('span', { class: 'wl-read', text: notes.join(' ') }),
        draft > 0 ? button(t('Draft {n}°', { n: num(draft, 1) }), () => host.form().set('draftDeg', draft), t('The draft as the scan has it')) : null,
        leaning ? button(t('Lean it {n}°', { n: num(Math.abs(tiltDeg), 2) }), () => host.form().set('direction', leaning), t('Pulls the wall the way the scan’s own leans')) : null,
        lies && lies !== (wall().side ?? 'both') ? button(lies === 'both' ? t('Half to each side') : lies === 'left' ? t('To one side') : t('To the other side'), () => host.form().set(at.side, lies), t('The line lies so in the scan’s wall')) : null),
    )
  }
  start()

  // ---- its ends, once it stands

  const ends = make('div', { class: 'sf-note wl', role: 'status' })
  async function lookAtEnds() {
    fill(ends)
    const { op, thin, sketchId } = held()
    const row = session.state?.features.find((f) => f.id === host.editing)
    if (rib || !host.editing || op !== 'join' || !thin || sketchId === undefined || row?.status !== 'ok' || session.busy) return
    const f = await sketchNow()
    if (!f?.frame) return
    const { rays, ends: n } = endRays(held(), { frame: f.frame, entities: f.sketch.entities })
    if (!n) return
    const r = await call('reverse_body_probe', { rays }, { quiet: true })
    const free = r.ok ? freeEnds(r.json.rays.map((x) => x.hits ?? []), n) : 0
    if (gone || !free) return
    fill(ends, make('p', { text: tn(free, '{n} end of the wall stands free of the part, or reaches it only in part.', '{n} ends of the wall stand free of the part, or reach it only in part.') }), button(t('Carry the ends on anew'), host.anew, t('Draws the wall’s ends again as far as the part is now, longer or shorter')))
  }

  let line = null
  return {
    below: { [at.thick]: hasTriangles() ? () => el : () => null, ...(rib ? {} : { 'thin.side': () => ends }) },
    stood: lookAtEnds,
    changed() {
      const now = JSON.stringify(held().sketchId)
      if (line === null) lookAtEnds()
      else if (line !== now) start()
      line = now
      draw()
    },
    dispose() {
      gone = true
      viewer()?.setDrawn([])
    },
  }
}

/** The scan's wall along a sketch's line, as acrossmaths.js wallAcross has it; way: the side of the line looked at first (0: either); null where there is none. */
async function acrossRead(f, how, way) {
  const w = await scanWhole()
  if (!w) return null
  const box = session.state?.scan?.bounds
  const sides = box ? box.max.map((x, k) => x - box.min[k]).sort((a, b) => a - b) : [Infinity, Infinity, 100]
  const m = moved()
  const home = m ? back(m) : null
  const { origin, basisU, basisV, normal } = f.frame
  const frame = home ? { origin: placed(home, origin), basisU: pointed(home, basisU), basisV: pointed(home, basisV), normal: pointed(home, normal) } : { origin, basisU, basisV, normal }
  const got = await w.mesh.ask('across', { sketch: { frame, entities: f.sketch.entities }, how, reach: sides[2], under: sides[1] / 2 })
  // Not told the side: the one where more of the scan agrees, for a line across a wall has some of it to both.
  const both = got.map((x, i) => x && { ...x, way: i ? -1 : 1 })
  return way ? both[way > 0 ? 0 : 1] : (both.filter(Boolean).sort((a, b) => b.n - a.n)[0] ?? null)
}
