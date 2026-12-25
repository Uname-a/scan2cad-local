// SPDX-License-Identifier: AGPL-3.0-only
// Under Shell's and Thicken's thickness (PARITY.md X22): the wall the scan
// itself has, read where both skins were scanned (wallmaths.js), how much it
// spreads, and the round value nearest to it, each a press. Of a wall of its
// own, at the faces picked for it alone.

import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { hasTriangles, moved, scanWhole } from './scan.js'
import { back, placed, pointed } from './rigid.js'
import { call, session } from './session.js'
import { make } from './shell-ui.js'
import { wallOffers } from './wallmaths.js'

/** What is read once stays read, for the scan and the surface it was read at. */
let last = null

/** About so many places on a surface: those of it nearest to a grid through its box (the view has no triangles of a surface). */
const GRID = 200
async function placesOn(id) {
  const box = session.state?.bodies.find((b) => b.id === id || b.name === id)?.bounds
  if (!box) return null
  const size = box.max.map((x, k) => Math.max(x - box.min[k], 1e-3))
  let step = Math.cbrt((size[0] * size[1] * size[2]) / GRID)
  const counts = () => size.map((s) => Math.max(1, Math.round(s / step)))
  while (counts().reduce((a, b) => a * b) > GRID) step *= 1.05
  const [nx, ny, nz] = counts()
  const at = (k, i, n) => box.min[k] + ((i + 0.5) * size[k]) / n
  const points = []
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) points.push([at(0, i, nx), at(1, j, ny), at(2, k, nz)])
  const r = await call('reverse_body_probe', { points, bodies: [id] }, { quiet: true })
  if (!r.ok) throw new Error(r.error)
  return r.json.points.flatMap((p) => p.nearest ?? [])
}
/**
 * The walls of the scan, { walls: [{ mm, spread, share }], range: how thick it is where none is agreed on }: of a body to be hollowed those less than half as thick as it is
 * small, of a surface to be thickened or a face those beside it, not from one side of the scan to the other. at: its places, { P, N (the ways the
 * part looks there, where only the skin that looks so counts), within (as wallmaths.js takes them) }, or null for the whole scan.
 */
async function wallsRead(at) {
  const w = await scanWhole()
  if (!w) return { walls: [], range: null }
  const box = session.state?.scan?.bounds
  const size = box ? box.max.map((x, k) => x - box.min[k]).sort((a, b) => a - b)[at ? 1 : 0] : Infinity
  const key = JSON.stringify([w.n, session.state.scan.pose, at?.P.length, at?.P.slice(0, 6), at?.P.slice(-6), size])
  if (last?.key === key) return last.got
  const m = moved()
  const home = at && m ? back(m) : null
  const carried = (list, by) => (home && list ? Array.from({ length: list.length / 3 }, (_, i) => by(home, list.slice(3 * i, 3 * i + 3))).flat() : list)
  const near = at && { P: carried(at.P, placed), ...(at.N ? { N: carried(at.N, pointed) } : {}), within: at.within }
  const got = await w.mesh.ask('walls', { near, under: size / 2 })
  last = { key, got }
  return got
}

/**
 * What stands under the thickness: the form asks for it each time the field is drawn, the same one. put(v): a value into the field.
 * Of the whole scan; or sheet(): the surface it is read beside; or places(): the places it is read at, as wallsRead takes them, and missing: what to do where there are none.
 */
export function wallLine({ sheet, places, missing, put }) {
  if (!hasTriangles()) return () => null
  const el = make('div', { class: 'sf-note wl', role: 'status' })
  const start = () => el.replaceChildren(make('button', { class: 'small', type: 'button', text: t(READ), title: t('Looks through the scan where both skins of the wall were scanned'), click: read }))
  async function read() {
    let at = null
    if (sheet || places) {
      el.replaceChildren(make('p', { text: t('Reading the scan…') }))
      if (places) at = places()
      else {
        const P = await placesOn(sheet()).catch(() => null)
        at = P?.length ? { P, within: 1.5 } : null
      }
      if (!at) return el.replaceChildren(make('p', { text: missing ?? t('Choose the surface first: the wall is read beside it.') }), ...again())
    }
    el.replaceChildren(make('p', { text: t('Reading the scan…') }))
    try {
      say(await wallsRead(at))
    } catch (err) {
      el.replaceChildren(make('p', { text: t('The wall could not be read: {why}', { why: err.message }) }), ...again())
    }
  }
  const again = () => [make('button', { class: 'small', type: 'button', text: t(READ), click: read })]
  const press = (v, text, title) => make('button', { class: 'small', type: 'button', title, text, click: () => put(v) })
  const asRead = (v) => press(v, tu('As read: {n} mm', { n: len(v, 3) }), t('As it was read'))
  function say({ walls, range }) {
    if (!walls.length && range) return el.replaceChildren(make('p', { text: tu('No one thickness: the scan is {low} to {high} mm thick there, {mid} mm in the middle.', { low: len(range.low, 2), high: len(range.high, 2), mid: len(range.mid, 2) }) }), asRead(Number(range.mid.toFixed(2))))
    if (!walls.length) return el.replaceChildren(make('p', { text: t('No wall was found that many places of the scan agree on: both its skins must have been scanned.') }), ...again())
    el.replaceChildren(
      make('p', { text: walls.length === 1 ? t('The scan’s own wall') : tn(walls.length, 'The scan has {n} wall', 'The scan has {n} walls, the widest first') }),
      ...walls.map((w) =>
        make(
          'div',
          { class: 'wl-row' },
          make('span', { class: 'wl-read', text: tu('{mm} mm ± {spread}, on {share} % of the skin', { mm: len(w.mm, 3), spread: len(w.spread, 3), share: num(100 * w.share, 0) }) }),
          ...wallOffers(w).map((o) => (o.round ? press(o.v, tu('{n} mm', { n: len(o.v) }), t('The round value the scan cannot tell from its own wall')) : asRead(o.v))),
        ),
      ),
    )
  }
  start()
  return () => el
}
const READ = mark('Read the wall off the scan')
