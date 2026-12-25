// SPDX-License-Identifier: AGPL-3.0-only
// A CAD part, or another scan, as a reference in Studio's window (PARITY.md X9;
// server studioref.js): fetched, drawn beside the part and the scan in a colour
// of its own, clicked on for the tool that lays the scan on it
// (referenceform.js), and its row in Objects. No tool of the part takes it.

import * as THREE from 'three'
import { num } from '../format.js'
import { outline, parseFaces } from '../facemesh.js'
import { t } from '../i18n.js'
import { len, unitWord } from '../lengths.js'
import { pickMesh } from '../mesh/meshpick.js'
import { buildTree, firstMet } from '../mesh/meshtree.js'
import { ask, fail } from '../ui.js'
import { api, bytes, jobId } from './api.js'
import { back, columns, placed, pointed } from './rigid.js'
import { emit, on, session } from './session.js'
import { popMenu } from './shell-ui.js'
import { viewer } from './view.js'

/** A quiet violet: none of the part's face colours, nor the scan's. */
const TINT = '#8d7cc4'
/** note: what the service keeps of it (studioref.js referenceIn), or null; read: its faces (facemesh.js); shown: its tick. */
const now = { note: null, read: null, soup: null, tree: null, shown: true, seen: true, see: 0.45 }
let group = null
let lit = null
let coming = 0

export const referenceNow = () => now.note
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** What the service has of it, taken in; its triangles fetched where they are another's. */
async function take(note) {
  const mine = ++coming
  if (note?.seq !== now.note?.seq || !note) {
    now.read = null
    clear()
  }
  now.note = note
  if (note && !now.read) {
    const got = await bytes('studio/reference/faces')
    if (mine !== coming || !got) return
    now.read = parseFaces(got)
    build()
  }
  lay()
  emit('reference')
}
/** Counts what is asked: an answer to a question before the last says how it stood before. */
let asked = 0
/** The scan's pose it was last asked about. */
let scanThen = null
const scanPose = () => JSON.stringify(session.state?.scan?.pose ?? null)
export const refresh = async () => {
  const mine = ++asked
  scanThen = scanPose()
  const { reference } = await api('studio/reference')
  if (mine === asked) await take(reference)
}
export const change = async (body) => {
  const mine = ++asked
  const got = await api('studio/reference', { body })
  if ('reference' in got && mine === asked) await take(got.reference)
  return got
}
/** A file sent as the reference, in place of the one there is. */
export async function sendReference(file) {
  asked++
  const res = await fetch(`/api/jobs/${jobId}/studio/reference/${encodeURIComponent(file.name)}`, { method: 'PUT', body: file })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? res.statusText)
  Object.assign(now, { shown: true })
  await take(body.reference)
}

// ---- drawn

function clear() {
  now.soup = now.tree = null
  light([])
  group?.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()))
  group?.removeFromParent()
  group = null
}
function build() {
  clear()
  if (!viewer()) return
  const { positions, normals, indices, edges } = now.read
  const attribute = (a) => new THREE.BufferAttribute(a, 3)
  const skin = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', attribute(positions)).setAttribute('normal', attribute(normals)).setIndex(new THREE.BufferAttribute(indices, 1)), new THREE.MeshStandardMaterial({ color: TINT, metalness: 0, roughness: 0.8, side: THREE.DoubleSide }))
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', attribute(edges)), new THREE.LineBasicMaterial({ color: '#4d3f80', transparent: true }))
  skin.renderOrder = lines.renderOrder = 1
  group = new THREE.Group()
  group.matrixAutoUpdate = false
  group.add(skin, lines)
  viewer().scene.add(group)
}
/** Whole while it is clicked on, else as see-through as it was set. */
let whole = false
function lay() {
  if (!group) return void viewer()?.draw()
  group.matrix.fromArray(columns(now.note?.pose ?? null))
  group.matrixWorldNeedsUpdate = true
  group.visible = now.seen && (now.shown || whole)
  const [skin, lines] = group.children
  const see = whole ? 1 : now.see
  Object.assign(skin.material, { transparent: see < 1, opacity: see, depthWrite: see === 1 })
  skin.material.needsUpdate = true
  lines.material.opacity = Math.max(see, 0.5)
  viewer().draw()
}
export function setReferenceShown(yes) {
  now.shown = yes
  lay()
  emit('reference')
}
/** Shown whole to be clicked on (true), hidden while something else is (false), or as its tick says (null). */
export function hold(how) {
  whole = how === true
  now.seen = how !== false
  lay()
}
/** Some of its faces lit, by their numbers. */
export function light(which) {
  if (lit) {
    lit.geometry.dispose()
    lit.material.dispose()
    lit.removeFromParent()
    lit = null
  }
  if (!which.length || !group) return
  const index = which.flatMap((i) => { const [from, n] = now.read.faces[i].tris; return [...now.read.indices.subarray(3 * from, 3 * (from + n))] })
  lit = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(now.read.positions, 3)).setIndex(index), new THREE.MeshBasicMaterial({ color: css('--accent'), transparent: true, opacity: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
  lit.renderOrder = 2
  group.add(lit)
  viewer().draw()
}

/** Its box's middle and half its diagonal, where it stands. */
export function placeOf() {
  if (!group) return null
  const box = new THREE.Box3().setFromObject(group.children[0], true)
  return { at: box.getCenter(new THREE.Vector3()).toArray(), reach: box.getSize(new THREE.Vector3()).length() / 2 }
}

/** What of it is under the pointer: { face (its number), kind, point, ends (the face's rim, as it stands) }, or null. */
export function referenceAt(e) {
  if (!group?.visible) return null
  if (!now.tree) {
    const { positions, indices } = now.read
    now.soup = new Float32Array(3 * indices.length)
    for (let i = 0; i < indices.length; i++) for (let a = 0; a < 3; a++) now.soup[3 * i + a] = positions[3 * indices[i] + a]
    now.tree = buildTree(pickMesh(now.soup))
  }
  // The ray turned into its own axes.
  const pose = now.note.pose ?? null
  const home = pose && back(pose)
  const { from, dir } = viewer().rayAt(e)
  const hit = firstMet(now.tree, now.soup, placed(home, from), pointed(home, dir))
  if (!hit) return null
  const face = now.read.faceOf[hit.triangle]
  return { face, kind: now.read.faces[face].kind, point: placed(pose, hit.point) }
}
/** A face's rim as it stands, six numbers a piece. */
export function rimOf(face) {
  const ends = outline(now.read, [face])
  const pose = now.note.pose ?? null
  if (pose) for (let i = 0; i < ends.length; i += 3) ends.set(placed(pose, ends.subarray(i, i + 3)), i)
  return ends
}

// ---- its row in Objects

/** row: objects.js; openForm(): the box that lays the scan on it. */
export function referenceRow(row, openForm) {
  const n = now.note
  if (!n) return null
  const menu = (at) =>
    popMenu(at, [
      { label: t('Lay the scan on it'), icon: 'axes', run: openForm, off: session.busy ? t('The part is still being rebuilt: wait for it, or press Stop.') : null },
      { label: now.see < 1 ? t('Whole') : t('See-through'), icon: 'eye', run: () => ((now.see = now.see < 1 ? 1 : 0.45), lay()) },
      ...(n.pose ? [{ label: t('Back where its file has it'), icon: 'undo', run: () => change({ pose: null }).catch(fail) }] : []),
      { label: t('Take it away'), icon: 'delete', danger: true, run: () => takeAway().catch(fail) },
    ], { label: n.name })
  return row({ key: 'ref', name: n.name, icon: 'importStep', shown: now.shown, tick: setReferenceShown, note: n.faces > 1 ? t('{n} faces', { n: num(n.faces) }) : t('{n} triangles', { n: num(n.triangles) }), title: `${t('The reference: nothing of it is part of what you build')}\n${n.size.map((v) => len(v, 2)).join(' × ')} ${unitWord()}`, menu })
}
export async function takeAway() {
  if (await ask(t('Take the reference {name} away? The part and the scan stay as they are.', { name: now.note.name }), { ok: t('Take it away'), danger: true })) await change({ remove: true })
}

export function initReference() {
  on('opened', () => refresh().catch(fail))
  // Aligned again, or that undone: one the scan was laid on goes along (server studioref.js standsWith).
  on('state', () => now.note && scanPose() !== scanThen && refresh().catch(fail))
}
