// SPDX-License-Identifier: AGPL-3.0-only
// Beside Round's form (PARITY.md X18): the faces picked for a whole-face round
// or for one between two sets outlined in the view, the edge between the sets
// found for the handle, and under the radius the round the scan has along the
// edges (reverse_body_fillet_read), each value a press.

import { t, tn } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { skinOf } from './faceskin.js'
import { plainly } from './plaintext.js'
import { roundRead } from './roundread.js'
import { hasTriangles } from './scan.js'
import { call, readBefore } from './session.js'
import { make } from './shell-ui.js'
import { viewer } from './view.js'

const keyOf = (v) => JSON.stringify(v)
/** Why no round was read: the engine's words of the first edge that has some. */
const whyNone = (json) => plainly([...(json?.edges ?? []).map((e) => e.why), json?.sharp?.why, json?.empty].find(Boolean) ?? '')

/** formaids.js. */
export function roundAids(host) {
  /** The faces picked, by what stands for each in the form: { skin, face: its number in the view, read: the part it is of }. */
  const seen = new Map()
  const held = () => host.form()?.value() ?? {}
  const known = (list) => (list ?? []).map((v) => seen.get(keyOf(v))).filter(Boolean)

  const el = make('div', { class: 'sf-note wl', role: 'status' })
  const button = (text, click, title) => make('button', { class: 'small', type: 'button', text, title, click })
  const ask = () => button(t('Read the radius off the scan'), read, t('Reads the round the scan has along these edges'))
  const start = () => el.replaceChildren(ask())
  const say = (text) => el.replaceChildren(make('p', { text }), ask())
  /** A round opened again: its edges are gone from the part. The engine still knows picked ones, and fits the radius to them itself. */
  const standing = () =>
    held().between
      ? say(t('A preview of the round took the edge away meanwhile: press it again.'))
      : el.replaceChildren(make('p', { text: t('This round is on the part already: its radius is read off the scan by fitting it again.') }), button(t('Fit it to the scan'), () => host.form().set('radius', 'fit'), t('Its radius as the scan has it, when you press Preview or OK')))
  /** The edges read: those picked, or where a face of one set meets one of the other. */
  function edgesNow() {
    const { edges, between } = held()
    if (!between) return edges?.map((e) => e?.edge ?? e) ?? []
    const [a, b] = between.map((x) => x ?? [])
    return a.flatMap((i) => b.filter((j) => typeof i === 'number' && typeof j === 'number').map((j) => ({ faces: [i, j], optional: true })))
  }
  async function read() {
    const { body, between } = held()
    const reading = () => el.replaceChildren(make('p', { text: t('Reading the scan…') }))
    if (host.stands()) {
      // Between faces the edge is gone, and with it what is read: the part is asked as it was before the round.
      if (host.editing && between) return readAgain(body, between)
      reading()
      if (!(await host.back())) return standing()
    }
    const edges = edgesNow()
    if (!edges.length) return say(between ? t('Pick faces in both sets first: the scan is read where they meet.') : t('Pick the edges first: the scan is read along them.'))
    reading()
    const r = await call('reverse_body_fillet_read', { ...(body === undefined ? {} : { body }), edges }, { quiet: true })
    // A preview made meanwhile took the edges away.
    if (host.stands()) return standing()
    if (!r.ok) return say(plainly(r.error))
    tell(r.json)
  }
  async function readAgain(body, between) {
    if (between.length !== 2 || between.some((x) => !x?.length)) return say(t('Pick faces in both sets first: the scan is read where they meet.'))
    el.replaceChildren(make('p', { text: t('Reading the scan…') }))
    try {
      const r = await readBefore({ feature: host.editing, round: { body, between } })
      if (r.error) say(plainly(r.error))
      else if (!r.read) say(t('Its faces were not found on the part as it was before the round: pick them again.'))
      else tell(r.read)
    } catch (err) {
      say(err.message)
    }
  }
  function tell(json) {
    const got = roundRead(json)
    if (!got) return say([t('The scan shows no round there.'), whyNone(json)].filter(Boolean).join(' '))
    const put = (v, text, title) => button(text, () => host.form().set('radius', v), title)
    el.replaceChildren(
      make('div', { class: 'wl-row' },
        make('span', { class: 'wl-read', text: [tu('R{mm} mm ± {spread}', { mm: len(got.mm, 3), spread: len(got.spread, 3) }), got.of > 1 ? tn(got.of, 'on {got} of {n} edge', 'on {got} of {n} edges', { got: got.n }) : ''].filter(Boolean).join(', ') }),
        got.nominal ? put(got.nominal, tu('{n} mm', { n: len(got.nominal) }), t('The round value the scan cannot tell from what was read')) : null,
        put(Number(got.mm.toFixed(3)), tu('As read: {n} mm', { n: len(got.mm, 3) }), t('As it was read'))),
    )
  }
  start()

  /** The edge the two sets meet in, for the handle on it: only while the part is the one they were picked on. */
  function edgeNow() {
    const [a, b] = (held().between ?? []).map(known)
    const now = viewer()?.read()
    if (!a?.length || !b?.length || [...a, ...b].some((x) => x.read !== now)) return null
    return viewer().edgeBetween(a.map((x) => x.face), b.map((x) => x.face))
  }
  let last = null
  return {
    below: { radius: hasTriangles() ? () => el : () => null },
    keep(kind, { face }) {
      const read = kind === 'face' && Number.isInteger(face) ? viewer()?.read() : null
      const now = read && { skin: skinOf(read, face), face, read }
      return now && ((value) => seen.set(keyOf(value), now))
    },
    changed() {
      const { edges, full, between } = held()
      const now = keyOf([edges, between])
      if (last !== null && last !== now) start()
      if (between && last !== now) host.edge(edgeNow())
      last = now
      const sets = full ? [full] : (between ?? [])
      viewer()?.setDrawn(sets.flatMap((list, i) => known(list).map((x) => ({ ends: x.skin.ends, colour: i ? '--measure' : '--accent' }))))
    },
    dispose: () => viewer()?.setDrawn([]),
  }
}
