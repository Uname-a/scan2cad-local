// SPDX-License-Identifier: AGPL-3.0-only
// What a click in Studio's view takes (PARITY.md X40): the kinds of thing, each
// let through or not. With no tool open the person sets them; a tool's Pick
// button sets them itself to what its field takes, and once it is done they are
// as they were. pickbar.js draws them, view.js asks before a click takes
// anything.

import { mark } from '../i18n.js'

/** The kinds in the order of the bar; the key is Alt and the number of the place. */
export const KINDS = [
  { id: 'scan', label: mark('Points on the scan'), icon: 'points' },
  { id: 'region', label: mark('Regions of the scan'), icon: 'region' },
  { id: 'element', label: mark('Reference elements'), icon: 'refPlane' },
  { id: 'sketch', label: mark('Sketches'), icon: 'sketch' },
  { id: 'face', label: mark('Faces'), icon: 'faces' },
  { id: 'edge', label: mark('Edges'), icon: 'edge' },
  { id: 'corner', label: mark('Corners'), icon: 'corner' },
  { id: 'body', label: mark('Bodies'), icon: 'body' },
]
/** What is taken unless the person says otherwise: a face and its body lie at one place, and a point is seldom meant. */
const USUAL = ['region', 'element', 'sketch', 'face', 'edge']
/** What the field a pick is for takes, and what of it is off to begin with: a corner draws a point beside it to itself, which is no place to fit a shape from. */
const FOR = { face: ['face'], edge: ['edge'], point: ['scan', 'face', 'corner'], element: ['element'], region: ['region'], any: ['scan', 'element', 'face', 'edge', 'corner'] }
const OFF = { point: ['corner'], any: ['scan'] }

export function takesOf(tell = () => {}) {
  let own = new Set(USUAL)
  /** While a pick is under way: { kinds: what its field takes, on: those let through }. */
  let asked = null
  const usual = () => own.size === USUAL.length && USUAL.every((k) => own.has(k))
  const change = (fn) => {
    fn()
    tell()
  }
  return {
    /** Whether a click takes this kind now. */
    may: (id) => (asked ? asked.on : own).has(id),
    /** One let through, or no more. False where the field of the pick under way has no use for it, or takes nothing else. */
    toggle(id) {
      const [set, kinds] = asked ? [asked.on, asked.kinds] : [own, null]
      if (kinds && (!kinds.includes(id) || kinds.length === 1)) return false
      change(() => set.delete(id) || set.add(id))
      return true
    },
    /** This one alone; the same again: as usual. */
    only(id) {
      if (asked && !asked.kinds.includes(id)) return false
      const [set, all] = asked ? [asked.on, asked.kinds] : [own, USUAL]
      const alone = set.size === 1 && set.has(id)
      change(() => (asked ? (asked.on = new Set(alone ? all : [id])) : (own = new Set(alone ? all : [id]))))
      return true
    },
    usual: () => change(() => (asked ? (asked.on = new Set(asked.kinds)) : (own = new Set(USUAL)))),
    /** A pick begun for a field: kind as view.js pick has it, regions: a region does too; and ended. */
    begin: (kind, regions) =>
      change(() => {
        const kinds = [...FOR[kind], ...(regions && kind !== 'region' ? ['region'] : [])]
        asked = { kinds, on: new Set(kinds.filter((k) => !OFF[kind]?.includes(k))) }
      }),
    end: () => asked && change(() => (asked = null)),
    /** The bar's buttons: [{ id, label, icon, on, off: it cannot be changed now }]; and whether the person has set them otherwise than usual. */
    rows: () => KINDS.map((k) => ({ ...k, on: (asked ? asked.on : own).has(k.id), off: Boolean(asked) && (!asked.kinds.includes(k.id) || asked.kinds.length === 1) })),
    changed: () => !asked && !usual(),
  }
}
