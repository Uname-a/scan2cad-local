// SPDX-License-Identifier: AGPL-3.0-only
// The part's own shape, whatever the scan says (PARITY.md X30): a panel down
// the right of Studio, beside the accuracy one (dockhead.js), with six looks
// for the part in the view: how it bends, stripes and a room mirrored in it,
// how its faces meet, how it leaves a mould, how thick it is. What is asked of
// the surfaces themselves comes from the service (server bodyshape.js), what
// is worked out on the triangles from a worker (body.worker.js).

import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { areaNum, len, tu } from '../lengths.js'
import { sightOf } from '../places.js'
import { fail } from '../ui.js'
import { focusBy } from '../windows.js'
import { api } from './api.js'
import { COLOURS, UPRIGHT_DEG, strongest, usualRadius } from './bodymaths.js'
import { dockHead, dockPanel, onlyDock } from './dockhead.js'
import { on, session } from './session.js'
import { MEET_COLOURS, bendLook, dropLook, edgesLook, mirrorLook, piecesLook } from './shapelook.js'
import { $, keepFor, kept, make } from './shell-ui.js'
import { partSeen, picked, setLook, setShown, isShown, viewer, viewsNow } from './view.js'

const LOOKS = {
  bend: { label: mark('Bends'), title: mark('How strongly each place bends, and which way') },
  zebra: { label: mark('Stripes'), title: mark('Stripes mirrored in the part: broken at an edge, kinked where two faces only touch smoothly, whole where they bend alike') },
  room: { label: mark('Room'), title: mark('A room mirrored in the part, as in polished metal') },
  edges: { label: mark('Edges'), title: mark('How the two faces at each edge go on into each other') },
  draft: { label: mark('Draft'), title: mark('How the walls lean from the way a mould opens, and what it would catch on') },
  walls: { label: mark('Walls'), title: mark('How thick the part is under each place') },
}
/** Faces that turn less than this into each other were meant to be smooth, degrees. */
const SLIGHT_DEG = 5
/** And the most of them listed. */
const MOST_ROWS = 12

const parts = {}
let shownNow = false
let look = null
/** What the person set, kept for the next time. pull: 'x', 'y', 'z', '-x', … or three numbers. */
const own = { radius: null, stripes: 12, across: false, pull: 'z', wanted: 1, limit: 1, ...read(kept('shape.set')) }
function read(text) {
  try {
    return JSON.parse(text ?? '') ?? {}
  } catch {
    return {}
  }
}
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
const pullOf = () => (Array.isArray(own.pull) ? own.pull : AXES[own.pull.at(-1)].map((v) => (own.pull[0] === '-' ? -v : v)))

/** What is known of the shape in the view: { seq, faces (how many are drawn), form (the service's, once asked for), skin (the worker's pieces) }. */
let of = null
let told = null
let drawn = []

// ---- the worker

let worker = null
const waiting = new Map()
let count = 0
function ask(what, args) {
  if (!worker) {
    worker = new Worker(new URL('./body.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, got, error } }) => {
      const w = waiting.get(id)
      waiting.delete(id)
      if (error) w?.no(new Error(error))
      else w?.yes(got)
    }
  }
  return new Promise((yes, no) => {
    waiting.set(++count, { yes, no })
    worker.postMessage({ id: count, what, args })
  })
}
/** The triangles drawn, nine numbers each, with their corners' normals and faces. */
function soupOf({ shape, of: faces }) {
  const [P, N, I] = [shape.getAttribute('position').array, shape.getAttribute('normal').array, shape.index.array]
  const [positions, normals] = [new Float32Array(3 * I.length), new Float32Array(3 * I.length)]
  for (let i = 0; i < I.length; i++) {
    for (let k = 0; k < 3; k++) {
      positions[3 * i + k] = P[3 * I[i] + k]
      normals[3 * i + k] = N[3 * I[i] + k]
    }
  }
  return { positions, normals, of: Int32Array.from(faces) }
}

// ---- brought up to date, one thing at a time, the last asked for

let busy = false
let again = false
async function soon() {
  again = true
  if (busy) return
  busy = true
  parts.wait.hidden = false
  try {
    while (again && shownNow) {
      again = false
      await bring()
    }
  } catch (err) {
    if (shownNow) {
      clear()
      told = { why: t('The part’s shape could not be read: {why}', { why: err.message }) }
      draw()
    }
    console.error(err)
  } finally {
    busy = false
    parts.wait.hidden = true
  }
}
function clear() {
  viewer()?.setOver([])
  dropLook(drawn)
  drawn = []
}
function lay(meshes) {
  clear()
  drawn = meshes
  viewer().setOver(meshes)
}

async function bring() {
  const now = viewer().faceParts()
  if (now && !partSeen()) {
    clear()
    told = { why: viewsNow().list.length > 1 ? t('No body is shown in the view chosen.') : t('No body is shown.') }
    return draw()
  }
  if (!now) {
    clear()
    of = null
    told = { why: session.state?.bodies?.length ? t('The part’s faces cannot be read as it stands.') : t('There is no body yet.') }
    return draw()
  }
  const seq = session.shape?.seq
  if (of?.shape !== now.shape) of = { seq, shape: now.shape, form: of?.seq === seq ? of.form : null, skin: null }
  const mine = look
  if (mine === 'zebra' || mine === 'room') {
    lay(mirrorLook(now.shape, mine, { count: own.stripes, across: own.across, camera: viewer().camera }))
    told = {}
  } else if (mine === 'bend' || mine === 'edges') {
    const form = (of.form ??= await api('studio/body', { body: { seq } }))
    if (stale(now, mine)) return
    // Of a shape the view has not yet laid out: that is told next.
    if (form.bends.length / 2 !== now.read.positions.length / 3) return
    const seen = new Set(now.of)
    if (mine === 'bend') {
      const usual = usualRadius({ positions: now.read.positions, indices: now.shape.index.array }, form.bends)
      lay(bendLook(now.shape, form.bends, own.radius ?? (usual || 1)))
      told = { usual, bends: form.bends }
    } else {
      const edges = form.edges.filter((e) => e.faces.every((f) => seen.has(f)))
      lay(edgesLook(now.shape, edges))
      told = { edges }
    }
  } else {
    of.skin ??= await ask('part', { soup: soupOf(now) })
    if (stale(now, mine)) return
    const got = mine === 'walls' ? await ask('walls', { limit: own.limit }) : await ask('draft', { pull: pullOf(), wanted: own.wanted })
    if (stale(now, mine)) return
    lay(piecesLook(of.skin, got.colours))
    told = got
    if (mine === 'walls' && got.places.length) {
      draw()
      // Read again off the surfaces themselves, between which no triangle stands.
      const { walls } = await api('studio/body', { body: { seq, rays: got.places.map((p) => ({ at: p.at, dir: p.way.map((x) => -x), face: p.face })) } }).catch(() => ({ walls: [] }))
      if (stale(now, mine)) return
      got.places.forEach((p, i) => walls[i] > 0 && Object.assign(p, { mm: walls[i], exact: true }))
      got.places.sort((a, b) => a.mm - b.mm)
      if (got.places[0].exact) got.least = Math.min(got.least, got.places[0].mm)
    }
  }
  draw()
}
/** Another shape or another look was asked for meanwhile: brought by the next round. */
const stale = (now, mine) => !shownNow || look !== mine || viewer().faceParts()?.shape !== now.shape

// ---- said

const dot = (rgb) => {
  const el = make('i', { class: 'sh-dot' })
  el.style.background = typeof rgb === 'string' ? rgb : `rgb(${rgb.map((x) => Math.round(255 * x)).join(' ')})`
  return el
}
const line = (rgb, text, more = '') => make('li', {}, dot(rgb), make('span', { text }), make('span', { class: 'dim', text: more }))
const say = (text, cls = 'dim small') => make('p', { class: cls, text })
const share = (x) => `${num(100 * x, x < 0.1 ? 1 : 0)} %`
/** A bend in words: its radius and which way, or straight. */
const bendWord = (b) => (b === null ? t('it says nothing here') : Math.abs(b) < 1e-4 ? t('straight') : b > 0 ? tu('R {r} mm, bulging', { r: len(1 / b, 2) }) : tu('R {r} mm, hollow', { r: len(-1 / b, 2) }))

function field(id, label, value, set, { mm = false, min = 0, max = null, step = 'any', unit = '' } = {}) {
  const input = make('input', { id, type: 'number', min: String(min), max: max === null ? null : String(max), step: String(step), ...(mm ? { 'data-mm': '' } : {}) })
  input.value = String(value)
  input.addEventListener('change', () => {
    const v = Number(input.value)
    if (v >= min && (max === null || v <= max) && input.value !== '') set(v)
    else input.value = String(value)
  })
  return make('label', { class: 'small', for: id }, make('span', { text: label }), make('span', { class: 'dock-num' }, input, make('span', { class: 'dim', ...(mm ? { 'data-i18n-skip': '' } : {}), text: mm ? 'mm' : unit })))
}
const change = (next) => {
  Object.assign(own, next)
  keepFor('shape.set', JSON.stringify(own))
  soon()
}

/** Places on the part, numbered in the view, each a press to turn there: [{ at, text, more }]. */
function places(list, colour) {
  viewer().setMarks(list.map((p, i) => ({ at: p.at, text: String(i + 1), colour })))
  const surface = viewer().surface()
  const rows = list.map((p, i) => {
    const row = make('button', { class: 'place', 'aria-pressed': 'false' }, make('span', { class: 'pin sh-pin', text: String(i + 1) }), make('span', { text: p.text }), p.more ? make('span', { class: 'dim small', text: ` ${p.more}` }) : null)
    row.firstChild.style.background = colour
    row.onclick = () => {
      for (const r of rows) r.setAttribute('aria-pressed', String(r === row))
      const sight = sightOf(p.at, surface)
      if (sight) viewer().lookAt(sight, Math.max(3, 0.22 * sight.size))
    }
    return row
  })
  return make('section', { class: 'places' }, make('ol', {}, ...rows.map((r) => make('li', {}, r))))
}

const css = (rgb) => `rgb(${rgb.map((x) => Math.round(255 * x)).join(' ')})`
const SAYS = {
  bend(box) {
    const radius = own.radius ?? told.usual
    const scale = make('div', { class: 'dock-scale' })
    scale.style.background = `linear-gradient(to right, ${css(COLOURS.in)}, ${css(COLOURS.flat)}, ${css(COLOURS.out)})`
    box.append(
      make('div', { class: 'sh-scale' }, scale, make('div', { class: 'sh-ends small dim' }, make('span', { text: t('hollow') }), make('span', { text: t('flat') }), make('span', { text: t('bulging') }))),
      radius ? field('sh-radius', t('Full colour at radius'), +radius.toFixed(2), (v) => change({ radius: v }), { mm: true, min: 0.01 }) : say(t('Nothing on this part bends.')),
      ...(own.radius && told.usual ? [make('button', { class: 'ghost small', text: tu('The usual for this part: {r} mm', { r: len(told.usual) }), click: () => change({ radius: null }) })] : []),
      say(t('Read off the part’s own surfaces. The colour goes by the stronger of a place’s two bends.')),
    )
  },
  zebra(box) {
    const slide = make('input', { id: 'sh-stripes', type: 'range', min: '4', max: '40', step: '1' })
    slide.value = String(own.stripes)
    slide.addEventListener('input', () => change({ stripes: Number(slide.value) }))
    box.append(
      make('label', { class: 'small', for: 'sh-stripes' }, make('span', { text: t('How many stripes') }), slide),
      make('div', { class: 'seg', role: 'group', 'aria-label': t('Which way the stripes run') }, ...[[false, t('Upright')], [true, t('Lying')]].map(([v, text]) => make('button', { text, 'aria-pressed': String(own.across === v), click: () => (change({ across: v }), draw()) }))),
      say(t('Turn the part and follow a stripe over an edge. Broken: the faces only touch. Kinked: they are tangent, but bend differently. Smooth: they bend alike.')),
    )
  },
  room(box) {
    box.append(say(t('Lamps, windows and a floor line mirrored in the part. A dent or a kink bends their straight lines. The room stands still while you turn the part.')))
  },
  edges(box) {
    const by = (kind) => told.edges.filter((e) => e.kind === kind)
    const slight = by('contact').filter((e) => e.deg <= SLIGHT_DEG).sort((a, b) => b.deg - a.deg)
    box.append(
      make('ul', { class: 'sh-key' }, line(MEET_COLOURS.contact, t('Touching, at an angle'), num(by('contact').length)), line(MEET_COLOURS.tangent, t('Tangent'), num(by('tangent').length)), line(MEET_COLOURS.curvature, t('Bending alike'), num(by('curvature').length))),
      say(t('Point at an edge for its angle and the bend on either side.')),
    )
    if (slight.length) {
      box.append(
        say(tn(slight.length, '{n} edge turns by {deg}° at most: it may have been meant to be smooth', '{n} edges turn by {deg}° at most: they may have been meant to be smooth', { deg: num(SLIGHT_DEG) }), 'small'),
        places(slight.slice(0, MOST_ROWS).map((e) => ({ at: e.at, text: t('{deg}° off tangent', { deg: num(e.deg, 2) }), more: tu('{l} mm long', { l: len(e.length, 1) }) })), MEET_COLOURS.contact),
      )
      if (slight.length > MOST_ROWS) box.append(say(t('and {n} more', { n: num(slight.length - MOST_ROWS) })))
    } else viewer().setMarks([])
  },
  draft(box) {
    const { shares } = told
    const p = picked()
    const flat = p?.type === 'face' && p.normal ? p.normal : null
    const is = (id) => String(own.pull) === id
    box.append(
      say(t('The way the mould opens'), 'small'),
      make('div', { class: 'seg sh-pull', role: 'group', 'aria-label': t('The way the mould opens') }, ...['x', 'y', 'z', '-x', '-y', '-z'].map((id) => make('button', { text: `${id[0] === '-' ? '−' : '+'}${id.at(-1).toUpperCase()}`, 'data-i18n-skip': '', 'aria-pressed': String(is(id)), click: () => change({ pull: id }) }))),
      make('button', { class: 'small', text: t('Square to the face picked'), title: t('Pick a flat face of the part first: the mould opens the way it looks'), disabled: !flat, click: () => change({ pull: flat }) }),
      ...(Array.isArray(own.pull) ? [say(t('Along {x}, {y}, {z}', { x: num(own.pull[0], 3), y: num(own.pull[1], 3), z: num(own.pull[2], 3) }))] : []),
      field('sh-wanted', t('Enough draft'), own.wanted, (v) => change({ wanted: v }), { min: 0, max: 45, step: 0.5, unit: '°' }),
      make('ul', { class: 'sh-key' }, line(COLOURS.enough, t('Lets go: the half on that side'), share(shares.enough)), line(COLOURS.enoughAway, t('Lets go: the other half'), share(shares.away)), line(COLOURS.less, t('Under {deg}°, or upright', { deg: num(own.wanted, 1) }), share(shares.less)), line(COLOURS.under, t('Undercut: neither half lets it go'), share(shares.under))),
    )
    if (told.places.length) {
      box.append(
        say(tn(told.places.length + told.more, '{n} place is undercut', '{n} places are undercut'), 'small'),
        places([...told.places].sort((a, b) => b.area - a.area).map((x) => ({ at: x.at, text: tu('{n} mm²', { n: areaNum(x.area, 1) }) })), css(COLOURS.under)),
      )
    } else {
      viewer().setMarks([])
      box.append(say(t('Nothing is undercut that way.'), 'small'))
    }
  },
  walls(box) {
    box.append(
      field('sh-limit', t('Thin is under'), own.limit, (v) => change({ limit: v }), { mm: true, min: 0.05, step: 0.1 }),
      make('ul', { class: 'sh-key' }, line(COLOURS.thin, tu('under {n} mm', { n: len(own.limit) }), share(told.thin)), line(COLOURS.nearly, tu('from {n} mm', { n: len(own.limit) })), line(COLOURS.thick, tu('{n} mm', { n: len(3 * own.limit) })), line(COLOURS.thickest, tu('{n} mm and more', { n: len(10 * own.limit) }))),
      say(Number.isFinite(told.least) ? tu('The thinnest wall is {n} mm.', { n: len(told.least, 2) }) : t('No wall was found.'), 'small'),
    )
    if (told.places.length) {
      box.append(
        say(tn(told.places.length + told.more, '{n} thin place', '{n} thin places'), 'small'),
        places(told.places.map((x) => ({ at: x.at, text: tu('{n} mm', { n: len(x.mm, 2) }), more: x.exact ? '' : t('about') })), css(COLOURS.thin)),
      )
    } else {
      viewer().setMarks([])
      box.append(say(tu('No wall is under {n} mm.', { n: len(own.limit) }), 'small'))
    }
    box.append(say(tu('Measured straight in from each place to the next skin. The colours may read 0.1 mm short between round walls; the places listed are read off the part’s own surfaces.', {})))
  },
}

function draw() {
  if (!shownNow) return
  for (const b of parts.looks.children) b.setAttribute('aria-pressed', String(b.dataset.shape === look))
  // What is being typed or dragged stays as it is: the rest is said when it is done.
  const held = parts.box.contains(focusBy(parts.box)) ? focusBy(parts.box).id : ''
  if (held === 'sh-stripes') return
  parts.here.textContent = ''
  parts.box.replaceChildren()
  if (!told) return
  if (told.why) return parts.box.append(say(told.why, 'small'))
  if (look !== 'edges' && look !== 'draft' && look !== 'walls') viewer().setMarks([])
  SAYS[look](parts.box)
  if (held) parts.box.querySelector(`#${held}`)?.focus()
}

// ---- what is under the pointer

let pointed = 0
async function point(e) {
  const v = viewer()
  if (!shownNow || busy || !told || told.why || e.buttons || !drawn.length) return
  const mine = ++pointed
  const put = (text) => mine === pointed && (parts.here.textContent = text)
  const hit = v.partAt(e)
  if (look === 'edges') {
    const edge = v.edgeAt(e, 10, hit)
    const near = edge && told.edges.filter((x) => edge.faces.every((f) => x.faces.includes(f))).map((x) => ({ x, off: offOf(x.ends, edge.near) })).sort((a, b) => a.off - b.off)[0]?.x
    return put(!near ? '' : near.kind === 'contact' ? t('They meet at {deg}°', { deg: num(near.deg, near.deg < 10 ? 2 : 1) }) : `${near.kind === 'tangent' ? t('Tangent within {deg}°', { deg: num(near.deg, 3) }) : t('Bending alike, tangent within {deg}°', { deg: num(near.deg, 3) })}${near.bends ? `: ${near.bends.map(bendWord).join(' | ')}` : ''}`)
  }
  if (!hit || hit.face === undefined) return put('')
  if (look === 'bend') {
    const { read } = v.faceParts()
    const [from, n] = read.faces[hit.face].tris
    let [best, corner] = [Infinity, -1]
    for (let i = 3 * from; i < 3 * (from + n); i++) {
      const c = 3 * read.indices[i]
      const d = (read.positions[c] - hit.at[0]) ** 2 + (read.positions[c + 1] - hit.at[1]) ** 2 + (read.positions[c + 2] - hit.at[2]) ** 2
      if (d < best) [best, corner] = [d, read.indices[i]]
    }
    const [a, b] = [told.bends[2 * corner], told.bends[2 * corner + 1]]
    const most = strongest(a, b)
    return put(a === null ? bendWord(null) : Math.abs(most) < 1e-4 ? t('Flat here') : t('{one}; the other way {two}', { one: bendWord(most), two: bendWord(most === a ? b : a) }))
  }
  if (look === 'walls') {
    const { wall } = await ask('at', { at: hit.at, way: hit.normal })
    return put(wall === null ? '' : tu('{n} mm thick here', { n: len(wall, 2) }))
  }
  if (look === 'draft') {
    const got = await ask('at', { at: hit.at, way: hit.normal, pull: unit(pullOf()) })
    return put(got.under ? t('Undercut') : Math.abs(got.deg) <= UPRIGHT_DEG ? t('Upright here') : t('Leans {deg}° here', { deg: num(Math.abs(got.deg), 1) }))
  }
}
const unit = (v) => v.map((x) => x / Math.hypot(...v))
/** How far a place lies from a line of segments, by their middles and ends. */
const offOf = (ends, p) => {
  let best = Infinity
  for (let i = 0; i < ends.length; i += 6) for (const s of [0, 0.5, 1]) best = Math.min(best, Math.hypot(...[0, 1, 2].map((k) => ends[i + k] + s * (ends[i + 3 + k] - ends[i + k]) - p[k])))
  return best
}

// ---- open and closed

function build() {
  parts.looks = make('div', { class: 'sh-looks', role: 'group', 'aria-label': t('How the part is shown') }, ...Object.entries(LOOKS).map(([id, l]) => make('button', { class: 'small', 'data-shape': id, text: t(l.label), title: t(l.title), 'aria-pressed': 'false', click: () => showShape(true, id) })))
  parts.wait = make('p', { class: 'dim small', text: t('Reading the part…'), hidden: true })
  parts.here = make('p', { class: 'sh-here small', role: 'status' })
  parts.box = make('div', { class: 'sh-box' })
  $('#st-shape').replaceChildren(dockHead('shape'), parts.looks, parts.here, parts.wait, parts.box)
  let last = 0
  viewer().canvas.addEventListener('pointermove', (e) => {
    if (!shownNow || e.timeStamp - last < 80) return
    last = e.timeStamp
    point(e).catch(fail)
  })
}

/** Shown or closed; which: one of LOOKS, left out the one shown last. The accuracy panel closes for it. */
export function showShape(yes = !shownNow, which = null) {
  if (!viewer()) return
  if (yes) {
    if (which && !LOOKS[which]) which = null
    const next = which ?? look ?? (LOOKS[kept('shape')] ? kept('shape') : 'bend')
    if (shownNow && next === look) return
    onlyDock('shape')
    if (!parts.box) build()
    look = next
    keepFor('shape', look)
    // They lie on the faces: those are shown for them.
    setLook('faces')
    if (!isShown().part) setShown({ part: true })
    told = null
    shownNow = true
    $('#st-shape').hidden = false
    document.body.classList.add('st-docked')
    draw()
    return soon()
  }
  if (!shownNow) return
  shownNow = false
  $('#st-shape').hidden = true
  document.body.classList.remove('st-docked')
  clear()
  viewer().setMarks([])
  worker?.terminate()
  worker = null
  waiting.clear()
  of = told = null
  busy = again = false
}

export function initShapePanel() {
  dockPanel({ id: 'shape', label: mark('Shape'), title: mark('The part’s own shape: how it bends, meets, leaves a mould, how thick it is'), show: showShape })
  // Once the new shape stands in the view, and where a body is hidden or shown.
  on('laid', () => shownNow && soon())
  on('shown', () => shownNow && soon())
  on('picked', () => shownNow && look === 'draft' && !busy && draw())
}
