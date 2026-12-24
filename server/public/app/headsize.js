// SPDX-License-Identifier: AGPL-3.0-only
// The part's size beside its name (#d-size), there with the name and the
// sentence: from the part's record, which has the box of the very STL the 3D
// view loads. The view's own reading replaces it once the model is in. Where
// the record has none, its room is held until the view brings it, so that the
// sentence is not pushed to another line, and the view under it made to jump.

import { showBox, sidesOf } from '../scalebar.js'

/** What the view shows is not the part: the scan's points, or nothing yet. */
const NO_PART = ['draft', 'queued', 'running', 'waiting', 'byhand']
/** The room held: a size no part under a metre is wider than. */
const WIDEST = [888.8, 888.8, 888.8]

/**
 * The sides, mm, in the run's axes, of the part the view will show, from the job's record; null where it does not say:
 * no STL checked, a replacement piece (the view shows the whole part, the record has the piece), or files in the
 * scanner's axes made before their size in the run's was kept (stl.runSize).
 */
export function recordSize(job, result, files = []) {
  // A scan checked against the person's CAD part: the view shows that part.
  const theirs = result?.inspect?.bounds
  if (!NO_PART.includes(job.status) && theirs?.min && theirs.max) return sidesOf(theirs)
  const stl = result?.stl
  if (NO_PART.includes(job.status) || result?.broken?.files || !stl?.file) return null
  if (files.find((f) => /\.stl$/i.test(f.name))?.name !== stl.file) return null
  const size = result.exportFrame === 'scan' ? stl.runSize : stl.bounds?.min && stl.bounds.max ? sidesOf(stl.bounds) : null
  return size?.length === 3 && size.every(Number.isFinite) ? size : null
}

const box = () => document.querySelector('#d-size')
/** The part whose size stands there, and what it was last set from. */
let now = { job: null, key: '' }

/** Another part picked: nothing of the one before. */
export function forgetSize() {
  now = { job: null, key: '' }
  box().style.minWidth = ''
  showBox(box(), null)
}

/** The size with the name: the record's; else what the view read of this part already; else, where one is to come, its room. */
export function headSize(job, size, comes) {
  const key = JSON.stringify([size, comes])
  if (now.job === job.id && now.key === key) return
  const same = now.job === job.id
  now = { job: job.id, key }
  const el = box()
  if (!size && same && el.textContent) return
  el.style.minWidth = ''
  showBox(el, size)
  if (size || !comes) return
  showBox(el, WIDEST)
  el.style.minWidth = `${Math.ceil(el.getBoundingClientRect().width)}px`
  el.textContent = ''
}

/** The view's own reading, in the room held for it if there is one. */
export const readSize = (size) => showBox(box(), size)
