// SPDX-License-Identifier: AGPL-3.0-only
// Beside Shell's form (PARITY.md X22): the faces it is open at and those whose
// wall is their own outlined in the view, each wall with its thickness on it;
// and under each thickness the wall the scan has at those faces (wallread.js).

import { len } from '../lengths.js'
import { t } from '../i18n.js'
import { likeFace, skinOf } from './faceskin.js'
import { viewer } from './view.js'
import { wallLine } from './wallread.js'

/** The walls' colours in the view, in turn. */
const COLOURS = ['--accent', '--measure', '--hint-sym']
const keyOf = (v) => JSON.stringify(v)

/** formaids.js. */
export function shellAids(host) {
  /** The faces picked, as the view had them then, by what stands for each in the form. */
  const seen = new Map()
  /** The line under each wall's thickness, by the wall's faces: it keeps what it read while the form is drawn again. */
  const lines = new Map()
  const held = () => host.form()?.value() ?? {}
  const skin = (v) => {
    const key = keyOf(v)
    if (!seen.has(key) && typeof v === 'object') {
      const read = viewer()?.read()
      const i = likeFace(read, v)
      if (i !== null) seen.set(key, skinOf(read, i))
    }
    return seen.get(key) ?? null
  }
  const facesAt = (i) => held().walls?.[i]?.faces ?? []
  /** The places over a wall's faces, or null where the view does not know them. */
  const placesAt = (faces) => {
    const over = faces.map((v) => skin(v)?.over).filter(Boolean)
    return over.length ? { P: over.flatMap((o) => o.P), N: over.flatMap((o) => o.N), within: Math.max(...over.map((o) => o.within)) } : null
  }
  const wallAt = (path) => {
    const i = Number(path.split('.')[1])
    const key = keyOf(facesAt(i))
    if (!lines.has(key)) {
      const faces = facesAt(i)
      // The wall may be another row by the time a number is pressed.
      const row = () => (held().walls ?? []).findIndex((w) => keyOf(w.faces ?? []) === key)
      lines.set(key, wallLine({ places: () => placesAt(faces), missing: t('Pick the wall’s faces in the view first: the scan is read there.'), put: (v) => host.form().set(`walls.${row()}.thickness`, v) }))
    }
    return lines.get(key)()
  }

  function draw() {
    const { faces = [], walls = [], exprs = {} } = held()
    const drawn = []
    const marks = []
    const one = (v, colour, text) => {
      const s = skin(v)
      if (!s) return
      drawn.push({ ends: s.ends, colour })
      if (text) marks.push({ at: s.at, text, colour })
    }
    for (const v of faces) one(v, '--warn', t('open'))
    walls.forEach((w, i) => {
      const said = exprs[`walls.${i}.thickness`] ?? (typeof w.thickness === 'number' ? len(w.thickness) : '')
      for (const v of w.faces ?? []) one(v, COLOURS[i % COLOURS.length], said)
    })
    viewer()?.setDrawn(drawn)
    viewer()?.setMarks(marks)
  }
  // As the form is first drawn it cannot be asked yet: the lines are those of no faces.
  let faces = '[]'
  return {
    below: { thickness: wallLine({ put: (v) => host.form().set('thickness', v) }), 'walls.*.thickness': wallAt },
    keep(kind, { face }) {
      const now = kind === 'face' && Number.isInteger(face) ? skinOf(viewer()?.read(), face) : null
      return now && ((value) => seen.set(keyOf(value), now))
    },
    changed() {
      // Another face in a wall: what was read under its thickness is of the others.
      const now = keyOf((held().walls ?? []).map((w) => w.faces ?? []))
      const other = now !== faces
      faces = now
      if (other) (held().walls ?? []).forEach((_, i) => host.form().redraw(`walls.${i}.thickness`))
      draw()
    },
    dispose() {
      viewer()?.setDrawn([])
      viewer()?.setMarks([])
    },
  }
}
