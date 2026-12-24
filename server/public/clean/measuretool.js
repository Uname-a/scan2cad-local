// SPDX-License-Identifier: AGPL-3.0-only
// Measure on the cleanup page (CLEANUP.md K85): distance, angle and circle, by
// the part's own maths (measure.js), clicked on the points or on the mesh, and
// drawn on them until taken away. Nothing of the cleanup is changed by it.

import * as THREE from 'three'
import { $, esc } from '../app/core.js'
import { mark, t, tn } from '../i18n.js'
import { POINTS, measure } from '../measure.js'
import { label } from '../viewlabel.js'

const COLOUR = '#7c3aed'
const WORDS = { distance: mark('Distance'), angle: mark('Angle'), circle: mark('Circle') }

let work = null
let measures = []
let picks = []
const group = new THREE.Group()

function line(pts, closed = false) {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p)))
  const l = new (closed ? THREE.LineLoop : THREE.Line)(g, new THREE.LineBasicMaterial({ color: COLOUR, depthTest: false }))
  l.renderOrder = 6
  return l
}

/** The circle of three points as a closed line of 72. */
function ringOf({ centre, r, normal }, from) {
  const n = new THREE.Vector3(...normal)
  const c = new THREE.Vector3(...centre)
  const u = new THREE.Vector3(...from).sub(c).normalize()
  const v = new THREE.Vector3().crossVectors(n, u)
  return Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2
    return c.clone().addScaledVector(u, r * Math.cos(a)).addScaledVector(v, r * Math.sin(a)).toArray()
  })
}

/** What is measured, and the places half picked: the slice draws them too (slicebox.js). */
export const measured = () => ({ measures, picks })

function draw() {
  for (const o of [...group.children]) {
    o.geometry?.dispose()
    o.material.map?.dispose()
    o.material.dispose()
    group.remove(o)
  }
  const scene = work.scene()
  if (group.parent !== scene) scene.add(group)
  const dots = [...measures.flatMap((m) => (m.circle ? [...m.pts, m.circle.centre] : m.pts)), ...picks]
  if (dots.length) {
    const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints(dots.map((q) => new THREE.Vector3(...q))), new THREE.PointsMaterial({ color: COLOUR, size: 8, sizeAttenuation: false, depthTest: false }))
    p.renderOrder = 7
    group.add(p)
  }
  for (const m of measures) {
    group.add(m.circle ? line(ringOf(m.circle, m.pts[0]), true) : line(m.pts))
    const tag = label(m.text, COLOUR)
    tag.position.set(...m.at)
    tag.scale.multiplyScalar(0.7)
    tag.renderOrder = 8
    group.add(tag)
  }
  if (picks.length > 1) group.add(line(picks))
  work.drawn()
}

function show(note) {
  draw()
  $('#cl-m-list').hidden = !measures.length
  $('#cl-m-list').innerHTML = measures.map((m, i) => `<li title="${esc(`${t(WORDS[m.kind])}: ${m.detail}`)}"><b>${esc(m.text)}</b> <button type="button" class="ghost small" data-off="${i}" title="${esc(t('Remove this measurement'))}" aria-label="${esc(`${t('Remove this measurement')}: ${m.text}`)}">×</button></li>`).join('')
  $('#cl-m-clear').hidden = measures.length < 2
  // Between two measurements, what more there is to say of the last.
  if (!note && !picks.length && measures.length) note = measures.at(-1).detail
  const left = POINTS[$('#cl-m-kind').value] - picks.length
  $('#cl-m-note').textContent = note ?? tn(left, 'Click {n} more place on the scan.', 'Click {n} more places on the scan.')
}

/** The box there while the tool is held; what was half picked is let go with the tool. */
export function measuring(on) {
  $('#cl-measure').hidden = !on
  if (!on) picks = []
  if (work) show()
}

/** A place clicked, with the tool held. */
export function measureAt(point) {
  const kind = $('#cl-m-kind').value
  picks.push(point)
  if (picks.length < POINTS[kind]) return show()
  const m = measure(kind, picks)
  picks = []
  if (m) measures.push(m)
  show(m ? undefined : t('Those points lie in a line (or two are the same): pick three apart.'))
  if (m) $('#cl-m-list').lastElementChild.scrollIntoView({ block: 'nearest' })
}

/** The last place picked let go, or false where none is. */
export function unpickMeasure() {
  if (!picks.length) return false
  picks.pop()
  show()
  return true
}

/** Where the scan stands, by the steps that put it in its axes or scale it. */
let stands = ''
const MOVES = new Set(['place', 'scale'])

/** The steps as they are now: a scan put in other axes, or scaled, is no longer where it was measured. */
export function measuresFit(view) {
  const now = JSON.stringify((view?.steps ?? []).filter((s) => s.enabled !== false && MOVES.has(s.op)).map((s) => [s.op, s.params]))
  if (now !== stands && (measures.length || picks.length)) dropMeasures()
  stands = now
}

/** Another cleanup: none. */
export function dropMeasures() {
  measures = []
  picks = []
  if (work) show()
}

/** lent: { scene(), drawn() (what is measured has changed) }. */
export function initMeasure(lent) {
  work = lent
  $('#cl-m-kind').onchange = () => {
    picks = []
    show()
  }
  $('#cl-m-clear').onclick = dropMeasures
  $('#cl-m-list').onclick = (e) => {
    const b = e.target.closest('[data-off]')
    if (!b) return
    measures.splice(Number(b.dataset.off), 1)
    show()
  }
}
