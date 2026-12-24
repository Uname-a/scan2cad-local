// SPDX-License-Identifier: AGPL-3.0-only
// The mesh's holes walked one by one (CLEANUP.md K83): a list of all of them,
// open, filled and left open on purpose; Next and Previous, and a click on a
// line, turn the view to a hole; each is filled with a patch of its own, left
// open, or opened again. A step of the mesh each, so each is undone.

import * as THREE from 'three'
import { $, esc } from '../app/core.js'
import { t, tn } from '../i18n.js'
import { lenAsIs, tu } from '../lengths.js'
import { holeOf, holesOf, matchHoles, wayToHole } from './holes.js'

const fmt = (n) => Number(n).toLocaleString()

// By kind (CLEANUP.md K16): their colours on the view and in the list, and their words.
const COLOURS = { bore: '#d4a017', marker: '#3b82f6', gap: '#22a06b', unscanned: '#d9534f' }
const FILLED = '#8b96a5'
const PICKED = '#2f81f7'
const KINDS = { bore: () => t('bore ends'), marker: () => t('marker holes'), gap: () => t('small gaps'), unscanned: () => t('sides not scanned') }
const ONE = { bore: () => t('a bore’s end'), marker: () => t('a marker hole'), gap: () => t('a small gap'), unscanned: () => t('a side not scanned') }
const STATES = { open: () => t('open'), left: () => t('left open'), filled: () => t('filled') }
const colourOf = (h) => (h.state === 'filled' ? FILLED : (COLOURS[h.kind] ?? COLOURS.unscanned))

let work = null
/** The holes listed, and the one walked to: known by its place, as the list is made anew with each mesh. */
let holes = []
let at = null
let patch = 'tangent'
/** The rings on the view, and the one round the hole walked to. */
let rings = null

const index = () => (at ? holes.indexOf(matchHoles([at], holes)[0]) : -1)
const size = (h) => tu('{mm} mm across', { mm: lenAsIs(Number(h.across).toPrecision(3)) })

/** The list as the mesh stands. */
export function showHoles() {
  const mesh = work.view()?.mesh
  holes = holesOf(mesh)
  if (index() < 0) at = null
  const open = holes.filter((h) => h.state === 'open')
  const count = mesh?.current?.holes?.count ?? 0
  const listed = mesh?.current?.holes?.list?.length ?? 0
  $('#cl-mesh-holes-box').hidden = !holes.length
  $('#cl-mesh-holes-note').textContent = open.length ? tn(open.length, '{n} opening left open: fill it only where the part has no opening there.', '{n} openings left open: fill each only where the part has no opening there.', { n: fmt(open.length) }) : t('Every hole is filled, or left open as you said.')
  if (count > listed) $('#cl-mesh-holes-note').textContent += ` ${t('The {n} widest of {all} are listed.', { n: fmt(listed), all: fmt(count) })}`
  const kinds = [...new Set(open.map((h) => h.kind).filter(Boolean))]
  $('#cl-mesh-kinds').innerHTML = kinds.map((k) => `<button type="button" class="small" data-kind="${k}"><span class="hole-dot" style="background:${COLOURS[k]}"></span>${esc(t('Fill the {kind}', { kind: KINDS[k]() }))}</button>`).join('')
  $('#cl-mesh-holes').innerHTML = holes.map((h, i) => `<li data-hole="${i}" class="${h.state}"></li>`).join('')
  for (const li of $('#cl-mesh-holes').children) row(li)
  walked()
}

/** A line of the list; the hole walked to has what can be done with it. */
function row(li) {
  const i = Number(li.dataset.hole)
  const h = holes[i]
  const on = i === index()
  const words = `${size(h)}${h.kind ? ` · ${ONE[h.kind]?.() ?? h.kind}` : ''}`
  const acts =
    h.state === 'filled'
      ? `<button type="button" class="small" data-reopen>${esc(t('Open it again'))}</button>`
      : `${on ? `<label class="eng">${esc(t('Patch'))} <select data-patch>${[['tangent', t('following the surface round it')], ['curved', t('curved')], ['flat', t('flat')], ['bridge', t('a bridge first')]].map(([v, w]) => `<option value="${v}"${v === patch ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select></label>` : ''}<button type="button" class="small" data-fill>${esc(t('Fill it'))}</button>${on && h.state === 'open' ? `<button type="button" class="small" data-leave title="${esc(t('An opening of the part’s own: no filling by size takes it, and the report says it was left open'))}">${esc(t('Leave it open'))}</button>` : ''}`
  li.classList.toggle('picked', on)
  li.innerHTML = `<span class="hole-dot" style="background:${colourOf(h)}"></span><button type="button" class="link hole-go" data-go aria-current="${on}">${esc(words)}</button> <span class="dim small">${esc(STATES[h.state]())}</span> ${acts}`
}

/** What the walk says, and the ring round its hole. */
function walked() {
  const i = index()
  $('#cl-holes-walk').hidden = holes.length < 2 && i < 0
  $('#cl-holes-at').textContent = i < 0 ? tn(holes.length, '{n} hole', '{n} holes', { n: fmt(holes.length) }) : t('{i} of {n}', { i: fmt(i + 1), n: fmt(holes.length) })
  showRings()
}

/** The view turned to a hole of the list, and its line shown. */
function goTo(i, { focus = false } = {}) {
  const was = index()
  at = holes[i]
  const list = $('#cl-mesh-holes')
  for (const k of [was, i]) if (list.children[k]) row(list.children[k])
  walked()
  const li = list.children[i]
  li.scrollIntoView({ block: 'nearest' })
  if (focus) li.querySelector('[data-go]').focus({ preventScroll: true })
  work.showMesh()
  work.turnTo({ at: at.centre, dir: wayToHole(at, work.points()), reach: Math.max(2, 1.1 * at.across) })
}

/** The view turned to one of these holes, as a step of the mesh names it. */
export function goToHole(places) {
  const h = matchHoles(places, holes).find(Boolean)
  if (h) goTo(holes.indexOf(h))
}

/** Every hole ringed on the view in its colour, the one walked to twice as plain. */
export function showRings() {
  const scene = work.scene()
  if (rings) {
    scene.remove(rings)
    for (const o of rings.children) {
      o.geometry.dispose()
      o.material.dispose()
    }
  }
  rings = null
  if (!holes.length || !work.hasMesh()) return
  const P = []
  const C = []
  const put = (h) => {
    const n = new THREE.Vector3(...(h.normal ?? [0, 0, 1])).normalize()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    const r = Math.max(0.3, h.across / 2)
    const c = new THREE.Color(colourOf(h))
    const steps = 48
    const on = (k) => new THREE.Vector3(Math.cos((k / steps) * Math.PI * 2) * r, Math.sin((k / steps) * Math.PI * 2) * r, 0).applyQuaternion(q)
    for (let k = 0; k < steps; k++)
      for (const p of [on(k), on(k + 1)]) {
        P.push(p.x + h.centre[0], p.y + h.centre[1], p.z + h.centre[2])
        C.push(c.r, c.g, c.b)
      }
    return { q, r }
  }
  for (const h of holes) put(h)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3))
  const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }))
  lines.renderOrder = 10
  rings = new THREE.Group()
  rings.add(lines)
  const h = holes[index()]
  if (h) {
    const r = Math.max(0.3, h.across / 2)
    const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + Math.max(0.12, r * 0.12), 48), new THREE.MeshBasicMaterial({ color: PICKED, side: THREE.DoubleSide, depthTest: false }))
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...(h.normal ?? [0, 0, 1])).normalize())
    ring.position.set(...h.centre)
    ring.renderOrder = 11
    rings.add(ring)
  }
  scene.add(rings)
  work.marksShown()
}

/** The rings seen or not, with the mesh and the marks. */
export const holeRingsShown = (on) => {
  if (rings) rings.visible = on
}

const note = (words, h) => t('{what}: {size}', { what: words, size: size(h) })

function fill(h) {
  if (patch === 'bridge' && document.body.dataset.level === 'engineer') return work.bridge()
  return work.add('fillHoles', { of: [holeOf(h)], patch: patch === 'bridge' || document.body.dataset.level !== 'engineer' ? 'tangent' : patch, note: note(t('Fill a hole'), h) })
}

/** One filled, opened again: the step that filled it alone taken out; one that filled many leaves it open. */
function reopen(h) {
  const step = h.one ? work.view().mesh.steps.find((s) => s.id === h.step) : null
  if (!step) return work.add('leave', { ...holeOf(h), note: note(t('Left open'), h) })
  if (step.params.of.length === 1) return work.drop(step.id)
  const it = matchHoles([h], step.params.of)[0]
  return work.change(step.id, { ...step.params, of: step.params.of.filter((x) => x !== it) })
}

/**
 * lent: { view(), scene(), points() (positions), hasMesh(), showMesh(), marksShown(), turnTo({ at, dir, reach }),
 * bridge() (the tool taken up), add(op, params), change(id, params), drop(id) (a mesh step's) }.
 */
export function initHoles(lent) {
  work = lent
  $('#cl-mesh-holes').onclick = (e) => {
    const li = e.target.closest('[data-hole]')
    if (!li || e.target.closest('select, label')) return
    const i = Number(li.dataset.hole)
    const h = holes[i]
    if (e.target.closest('[data-fill]')) {
      at = h
      return fill(h)
    }
    if (e.target.closest('[data-leave]')) return work.add('leave', { ...holeOf(h), note: note(t('Left open'), h) })
    if (e.target.closest('[data-reopen]')) {
      at = h
      return reopen(h)
    }
    goTo(i, { focus: true })
  }
  $('#cl-mesh-holes').onchange = (e) => {
    if (e.target.matches('[data-patch]')) patch = e.target.value
  }
  const step = (by) => {
    if (!holes.length) return
    const i = index()
    goTo(i < 0 ? (by > 0 ? 0 : holes.length - 1) : (i + by + holes.length) % holes.length)
  }
  $('#cl-holes-next').onclick = () => step(1)
  $('#cl-holes-prev').onclick = () => step(-1)
  $('#cl-mesh-kinds').onclick = (e) => {
    const b = e.target.closest('[data-kind]')
    if (b) work.add('fillHoles', { kind: b.dataset.kind, patch: 'tangent' })
  }
}
