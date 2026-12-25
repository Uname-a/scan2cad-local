// SPDX-License-Identifier: AGPL-3.0-only
// How each thing of Studio is shown (PARITY.md X41), the hand's side: the box
// of an object's own look, one thing alone and back, the scan's triangles
// fetched for the looks that need them, views kept by name, and all of it kept
// beside the part (src/studioviews.js), so that the window is as it was left.

import { num } from '../format.js'
import { t } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { ask, fail, notify } from '../ui.js'
import { usedDoc } from '../windows.js'
import { api } from './api.js'
import { cutOnce, drawnWith } from './regions.js'
import { columns } from './rigid.js'
import { hasTriangles, moved, scanWhole } from './scan.js'
import { on, session } from './session.js'
import { $, make, popMenu } from './shell-ui.js'
import { putViews } from './twoviews.js'
import { setViews, viewer, viewsNow } from './view.js'
import { BODY_LOOKS, SCAN_LOOKS, alone, back, read, setStyle, styleOf, written } from './wearing.js'

const view = () => viewsNow().list[viewsNow().chosen]
/** The views drawn again after a change of one of them. */
const redraw = () => setViews(viewsNow().list, viewsNow().chosen)

// ---- the scan's triangles, for the looks that want them

/** What was read of them: { geometry, look (meshlook.js) }, and what is under way. */
let mesh = null
let reading = null
const wanted = () => {
  const as = viewsNow().list.flatMap((v) => (v.shown.style.scan ? [v.shown.style.scan.as] : [])).filter((x) => SCAN_LOOKS[x]?.mesh || x === 'deviation')
  return { any: as.length > 0, shaded: as.some((x) => ['smooth', 'curvature', 'deviation'].includes(x)), regions: as.includes('regions') }
}
/** Read what the looks want of them and hand it to the drawing. say: told in words while it is read. */
async function fetchMesh(say = () => {}, tried = '') {
  const want = wanted()
  if (!want.any || !viewer() || !hasTriangles()) return
  reading ??= (async () => {
    say(t('Reading the scan…'))
    const whole = await scanWhole()
    if (!whole) return
    if (mesh?.geometry !== whole.geometry) mesh = { geometry: whole.geometry, look: null }
    if (want.shaded && !mesh.look) mesh.look = await whole.mesh.ask('look', {})
    if (want.regions) await cutOnce()
  })().finally(() => (reading = null))
  await reading
  say('')
  handOver()
  // Asked for more meanwhile.
  const asked = JSON.stringify(want)
  if (JSON.stringify(wanted()) !== asked && tried !== asked) await fetchMesh(say, asked)
}
let handed = ''
function handOver() {
  if (!mesh || !viewer()) return
  const m = moved()
  const at = JSON.stringify([m, Boolean(mesh.look), drawnWith()?.id, mesh.geometry.id])
  if (at === handed) return
  handed = at
  viewer().setSoup({ geometry: mesh.geometry, look: mesh.look, columns: m ? columns(m) : null, regions: drawnWith(), many: mesh.geometry.getAttribute('position').count > MANY })
}
/** Corners past which the deviation is shown on the scan's points alone: read at each corner it would take half a minute. */
const MANY = 4.5e6

// ---- one object's look

let shut = () => {}
/** The box by a row of Objects: its look, colour and see-through. kind: 'scan', 'body', 'element' or 'sketch'; x: { id, name }. */
function lookBox(kind, x, at) {
  shut()
  const own = () => styleOf(view(), kind, x.id) ?? {}
  const looks = kind === 'scan' ? Object.entries(SCAN_LOOKS).filter(([, l]) => !l.mesh || hasTriangles()) : kind === 'body' ? Object.entries(BODY_LOOKS) : []
  const as = looks.length ? make('select', { id: 'lk-as' }, ...looks.map(([id, l]) => make('option', { value: id, text: t(l.label) }))) : null
  const colour = make('input', { id: 'lk-colour', type: 'color' })
  const usual = make('button', { class: 'small', text: t('Usual') })
  const see = make('input', { id: 'lk-see', type: 'range', min: '0', max: '95', step: '5' })
  const said = make('p', { class: 'small dim', role: 'status' })
  const line = (label, id, ...els) => make('div', { class: 'lk-line' }, make('label', { for: id, text: label }), ...els)
  const colours = line(t('Colour'), 'lk-colour', colour, usual)
  const sees = line(t('See-through'), 'lk-see', see)
  const box = make('div', { class: 'lk-box', role: 'dialog', 'aria-label': t('How {name} looks', { name: x.name }) }, make('h3', { text: x.name }), as && line(t('Look'), 'lk-as', as), colours, sees, said)
  const say = () => {
    const s = own()
    if (as) as.value = s.as ?? looks[0][0]
    colour.value = s.colour ?? '#8a93a0'
    colour.classList.toggle('usual', !s.colour)
    usual.disabled = !s.colour
    see.value = String(Math.round(100 * (1 - (s.see ?? 1))))
    see.title = `${see.value} %`
    colours.hidden = Boolean((SCAN_LOOKS[s.as] ?? {}).own)
    sees.hidden = s.as === 'regions'
    const r = s.as === 'curvature' && mesh?.look?.full ? 1 / mesh.look.full : 0
    said.textContent = r ? tu('Red bends out, blue bends in; the full colour is a radius of {r} mm or less.', { r: len(r, 1) }) : ''
  }
  const change = (next) => {
    setStyle(view(), kind, x.id, next)
    // Shown to be seen, where it was hidden.
    if (kind === 'scan' && next.as) view().shown.scan = true
    redraw()
    say()
    if (kind === 'scan') fetchMesh((text) => box.isConnected && (text ? (said.textContent = text) : say())).catch(fail)
  }
  if (as) as.onchange = () => change({ as: as.value })
  colour.oninput = () => change({ colour: colour.value })
  usual.onclick = () => change({ colour: null })
  see.oninput = () => change({ see: 1 - Number(see.value) / 100 })
  // In the window its button is in.
  const doc = at instanceof Element ? at.ownerDocument : usedDoc()
  const view = doc.defaultView
  const before = doc.activeElement
  const away = (e) => !box.contains(e.target) && shut()
  const esc = (e) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    e.preventDefault()
    shut()
  }
  shut = () => {
    shut = () => {}
    const held = box.contains(doc.activeElement)
    box.remove()
    doc.removeEventListener('pointerdown', away, true)
    doc.removeEventListener('keydown', esc, true)
    if (held && before?.isConnected) before.focus()
  }
  doc.body.append(box)
  const r = at instanceof Element ? at.getBoundingClientRect() : { right: at.x, top: at.y }
  box.style.left = `${Math.max(8, Math.min(r.right + 8, view.innerWidth - box.offsetWidth - 8))}px`
  box.style.top = `${Math.max(8, Math.min(r.top, view.innerHeight - box.offsetHeight - 8))}px`
  doc.addEventListener('pointerdown', away, true)
  doc.addEventListener('keydown', esc, true)
  say()
  ;(as ?? see).focus()
}

// ---- alone, and back

function onlyThis(kind, x) {
  const s = session.state
  alone(view(), kind, x.id, { body: s.bodies.map((b) => b.id), element: s.elements.map((e) => e.id) })
  redraw()
}
export function allBack() {
  back(view())
  redraw()
}
/** A row's entries of its menu: how it looks, and it alone. */
export const lookItems = (kind, x, at) => [
  { label: t('How it looks…'), icon: 'eye', run: () => lookBox(kind, x, at) },
  { label: t('This alone'), icon: 'fit', title: t('All else hidden, until “All back”'), run: () => onlyThis(kind, x) },
  ...(view().before ? [{ label: t('All back'), icon: 'undo', run: allBack }] : []),
]
export const scanMenu = (at) => popMenu(at, lookItems('scan', { id: 0, name: t('Scan') }, at), { label: t('Scan') })

// ---- views kept by name, and the window as it was left

/** { last, named: [{ name, … }] }: each { views: one or two (wearing.js written), chosen, camera }. */
let doc = { last: null, named: [] }
let sent = ''
const cameraNow = () => {
  const v = viewer()
  const r = (p) => p.toArray().map((x) => Math.round(x * 1e4) / 1e4)
  return { at: r(v.camera.position), to: r(v.controls.target), up: r(v.camera.up) }
}
const now = () => ({ views: viewsNow().list.map(written), chosen: viewsNow().chosen, camera: cameraNow() })
function put(one) {
  const list = (one?.views ?? []).slice(0, 2).map(read)
  if (!list.length) return
  putViews(list, list[one.chosen] ? one.chosen : 0)
  look(one.camera)
  fetchMesh().catch(fail)
}
function look(camera) {
  const ok = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
  const v = viewer()
  if (!v || ![camera?.at, camera?.to, camera?.up].every(ok)) return
  v.camera.up.set(...camera.up)
  v.camera.position.set(...camera.at)
  v.controls.target.set(...camera.to)
  v.controls.update()
  v.draw()
}
let soon = null
function keepSoon() {
  if (!opened) return
  clearTimeout(soon)
  soon = setTimeout(keep, 900)
}
async function keep() {
  clearTimeout(soon)
  soon = null
  if (session.ended || !viewer()) return
  doc.last = now()
  const text = JSON.stringify(doc)
  if (text === sent) return
  sent = text
  // Only how the window looks: not kept this time, it is at the next change.
  await api('studio/views', { body: { views: doc } }).catch((err) => console.warn(err))
}

async function keepAs() {
  const name = (await ask(t('A name for this view:'), { input: t('View {n}', { n: num(doc.named.length + 1) }), ok: t('Keep') }))?.trim()
  if (!name) return
  doc.named = [...doc.named.filter((x) => x.name !== name), { name: name.slice(0, 60), ...now() }]
  await keep()
  notify(t('Kept with the part: {name}', { name }))
}
function takeAway(at) {
  popMenu(at, doc.named.map((x) => ({ label: x.name, icon: 'delete', danger: true, run: () => ((doc.named = doc.named.filter((y) => y !== x)), keep()) })), { label: t('Delete a view') })
}
function menu(e) {
  const at = e.currentTarget
  popMenu(at, [
    ...(doc.named.length ? doc.named.map((x) => ({ label: x.name, icon: 'eye', title: t('What is shown, how, and from where'), run: () => put(x) })) : [{ say: t('What is shown, how it looks and where from, kept with this part under a name.') }]),
    { line: true },
    { label: t('Keep this view…'), icon: 'plus', run: () => keepAs().catch(fail) },
    ...(doc.named.length ? [{ label: t('Delete a view…'), icon: 'delete', run: () => takeAway(at) }] : []),
  ], { label: t('Views') })
}

let opened = false
let first = null
export function initLooks() {
  $('#st-views').onclick = menu
  $('#st-back').onclick = allBack
  const show = () => ($('#st-back').hidden = !view().before)
  on('shown', () => (show(), keepSoon()))
  on('look', keepSoon)
  on('views', keepSoon)
  viewer()?.controls.addEventListener('end', keepSoon)
  // The scan was moved, read again or cut into regions anew: what is drawn of it goes by that.
  for (const what of ['state', 'regions']) on(what, handOver)
  on('scan', () => {
    mesh = null
    handed = ''
    viewer()?.setSoup(null)
    fetchMesh().catch(fail)
  })
  on('opened', () => {
    opened = false
    mesh = null
    handed = ''
    first = api('studio/views').then((x) => x.views, () => null)
  })
  // After the first shape, whose drawing looks at the part whole.
  on('laid', async () => {
    if (!first) return
    const got = first
    first = null
    const kept = await got
    if (kept) {
      doc = { last: kept.last ?? null, named: Array.isArray(kept.named) ? kept.named : [] }
      sent = JSON.stringify(doc)
      put(doc.last)
    }
    opened = true
  })
}
