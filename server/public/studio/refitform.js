// SPDX-License-Identifier: AGPL-3.0-only
// The box that moves a body brought in from a STEP onto the scan (PARITY.md
// X21; refitbody.js has what is asked and how the answer is read): how its
// faces are held, those held otherwise clicked in the view, one press, and then
// a row for each face: how far it went, how it lies on the scan now by the
// app's own reading, and why one stands off or stayed. The faces wear the
// colour of what became of them; a click on a row turns the view to its face,
// one on a face lights its row. A refit that stands opens here again
// (host.preset.editing: it whole).

import { t, tn } from '../i18n.js'
import { num } from '../format.js'
import { areaNum, lenText, tu, unitWord } from '../lengths.js'
import { sightOf } from '../places.js'
import { line, quietly, trying } from './closeform.js'
import { pickResolver } from './formmodel.js'
import { plainly } from './plaintext.js'
import { freeOf } from './places.js'
import { brokenAt, didSaid, facesAt, featureFor, changeTo, headsUp, heldIn, lies, liesSaid, placesOn, reasonSaid, relationsOf, roundIt, rowsOf, SLIVER, sorted, standsOff, STATES, stateOf, takeAll, totalSaid, USUAL, whySaid } from './refitbody.js'
import { offTheScan } from './scan.js'
import { on, session, stop } from './session.js'
import { dropLook, tintLook } from './shapelook.js'
import { showShape } from './shapepanel.js'
import { faceWord, make } from './shell-ui.js'
import { facesOfBody, picked, pick, setLook, setPicked, viewer } from './view.js'

const HOLDS = { tight: () => t('Tight to the scan'), loose: () => t('Loosely: only moved'), left: () => t('Left where they are') }
const SHORT = { tight: () => t('tightly'), loose: () => t('loosely'), left: () => t('left') }
/** What became of a face: its heading, and the colour it wears. */
const STATE = {
  off: { say: () => t('Off the scan'), colour: '#d64550' },
  stayed: { say: () => t('Stayed where they were, and lie on the scan'), colour: '#e0a100' },
  bare: { say: () => t('Too little scan there to say'), colour: '#8a93a3' },
  left: { say: () => t('Left, as asked'), colour: '#7a8fd6' },
  on: { say: () => t('On the scan'), colour: '#3fa36b' },
}
/** Less of the body than this with scan beside it: it hardly lies where the scan does. */
const SEEN = 0.5

/** The engine hears no Stop inside a step: its modeller is ended and started again, with the scan and the part before this. */
const STOPPING = () => t('Stopping: the engine’s modeller is ended and started again, and the part put back as it was. That takes some seconds.')

const number = (id, value, more) => make('input', { type: 'number', id, value: value ?? '', ...more })
const faceName = (kind, { r, area }) => {
  const word = faceWord(kind === 'other' ? undefined : kind)
  return `${word[0].toUpperCase()}${word.slice(1)}, ${r ? `Ø ${lenText(2 * r, 2)}` : tu('{n} mm²', { n: areaNum(area ?? 0, area < 10 ? 1 : 0) })}`
}

/** toolbox.js OWN. */
export function refitForm(el, host) {
  const said = make('p', { class: 'cut-said', role: 'status' })
  // Cancelled while they are moved, it is not waited for to the end.
  const tried = trying(host, said, stop)
  const was = host.preset?.editing ?? null
  const solids = session.state.bodies.filter((b) => b.solid)
  const kindOf = (b) => session.state.features.find((f) => f.id === Math.floor(b.id))?.kind
  const first = was ? solids.find((b) => b.id === was.body || b.name === was.body) ?? solids[0] : solids.find((b) => picked()?.type === 'body' && picked().id === b.id) ?? solids.find((b) => b.id === host.preset?.body) ?? solids.findLast((b) => kindOf(b) === 'import') ?? solids.at(-1)
  /** faces, edges: the body's as it came, as the engine tells them; held: those held otherwise than the rest, by their places in it; rows: what became of each, once moved. */
  const now = { faces: [], edges: [], held: new Map(), rows: null, refit: null, warning: '', chosen: null, stale: false, before: null, gone: false }
  let turn = 0
  let tints = []
  /** The body's own faces, as the view numbers them; null where it is no body any more: any of them. */
  const own = () => (([list]) => (list.length ? list : null))([facesOfBody(Number(body.value))])

  // A refit opened again is of its own body, though what was made after it has made another of that.
  const gone = was && Number.isFinite(Number(was.body)) && !solids.some((b) => b.id === was.body) ? [{ id: was.body, name: t('The body as it was') }] : []
  const body = make('select', { id: 'rb-body' }, ...[...solids, ...gone].map((b) => make('option', { value: String(b.id), text: b.name })))
  if (first) body.value = String((gone[0] ?? first).id)
  body.disabled = Boolean(was)
  const rest = make('select', { id: 'rb-hold', title: t('Tight: moved, turned and resized. Loosely: moved, with its lean and its size kept.') }, ...Object.entries(HOLDS).map(([k, say]) => make('option', { value: k, text: say() })))
  rest.value = was?.hold ?? 'tight'
  const other = make('select', { id: 'rb-other', 'aria-label': t('How the faces clicked are held') }, ...Object.entries(SHORT).map(([k, say]) => make('option', { value: k, text: say() })))
  other.value = 'left'
  const choose = make('button', { class: 'small', id: 'rb-faces', text: t('Click faces'), title: t('Faces to be held otherwise than the rest'), click: () => clickFaces().catch((err) => host.say(err.message, { bad: true })) })
  const list = make('ul', { class: 'rb-held' })
  const more = {
    tolerance: number('rb-tol', was?.tolerance, { min: '0', step: '0.01', 'data-mm': '', placeholder: String(USUAL.tolerance) }),
    toleranceDeg: number('rb-deg', was?.toleranceDeg, { min: '0', step: '0.05', placeholder: String(USUAL.toleranceDeg) }),
    reach: number('rb-reach', was?.reach, { min: '0.1', step: '0.5', 'data-mm': '', placeholder: t('by itself') }),
    minCover: number('rb-cover', was?.minCover, { min: '1', max: '100', step: '5', placeholder: String(USUAL.minCover) }),
  }
  const field = (input, words, unit, title) => line(make('label', { for: input.id, text: words, title }), input, make('span', { class: 'dim', text: unit }))
  const start = make('button', { class: 'small primary', id: 'rb-go', click: () => go() })
  const halt = make('button', { class: 'small', id: 'rb-stop', text: t('Stop'), hidden: true, click: () => ((halt.disabled = true), (said.textContent = STOPPING()), stop().catch((err) => host.say(err.message, { bad: true }))) })
  const results = make('div', { class: 'rb-rows' })
  if (solids.length) {
    el.append(make('div', { class: 'cut-form cl-form rb-form' },
      line(make('label', { for: body.id, text: t('Body') }), body),
      line(make('label', { for: rest.id, text: t('Its faces') }), rest),
      line(make('span', { class: 'rb-label', text: t('Some faces') }), other, choose), list,
      make('details', {}, make('summary', { text: t('Finer') }),
        make('div', { class: 'cut-form' },
          field(more.tolerance, t('Kept within'), unitWord(), t('Two faces in line, or of one radius, stay so where the scan has them no further apart than this')),
          field(more.toleranceDeg, t('and within'), '°', t('Two faces parallel or square stay so where the scan has them no further off than this')),
          field(more.reach, t('Looks as far as'), unitWord(), t('How far off a face its scan is looked for')),
          field(more.minCover, t('Least scan'), '%', t('A face with less of it scanned than this stays where it is')))),
      line(start, halt), said, results))
  } else host.say(t('This takes a solid body. Bring one in with Import a STEP, and lay the scan on it with On a CAD part or scan first.'), { bad: true })

  const value = (input) => (input.value.trim() === '' ? null : Number(input.value))
  const feature = () => featureFor({ body: Number(body.value), rest: rest.value, held: now.held, faces: now.faces, more: Object.fromEntries(Object.entries(more).map(([k, x]) => [k, value(x)])) })
  const T = () => session.T ?? 0.1

  // ---- which face is which

  /** The body's faces as it came: before the refit where that stands. */
  async function readFaces() {
    const mine = ++turn
    const r = await quietly('reverse_body_describe', { body: Number(body.value), edges: true, fingerprints: true, ...(was ? { before: was.id } : {}) })
    if (now.gone || mine !== turn) return
    if (!r.ok) throw new Error(plainly(r.error))
    now.faces = r.json?.bodies?.[0]?.faceList ?? []
    now.edges = r.json?.bodies?.[0]?.edgeList ?? []
    now.held = was ? heldIn(was.holds, now.faces) : new Map()
    drawHeld()
  }
  const resolve = pickResolver(quietly)
  /** A face clicked in the view, as one of the body's as it came; null for another body's. */
  async function faceOf(p) {
    if (now.rows) return now.rows.find((r) => r.views.includes(p.face))?.face ?? null
    const got = await resolve('face', p)
    return got && got.body === Number(body.value) ? got.value : null
  }
  async function clickFaces() {
    const got = await pick('face', { multiple: true, hint: t('Click the faces to be held {how}; Enter when done', { how: SHORT[other.value]() }) })
    host.picked()
    if (!got || now.gone) return
    let missed = 0
    for (const p of got) {
      const i = await faceOf(p)
      if (i === null || i === undefined) missed++
      else hold(i, other.value)
    }
    host.say(missed ? tn(missed, 'One face clicked is not of this body as it came, and was passed over.', '{n} faces clicked are not of this body as it came, and were passed over.') : '', { warn: true })
    asked()
  }
  function hold(i, how) {
    if (how === rest.value) now.held.delete(i)
    else now.held.set(i, how)
  }
  /** Asked for otherwise than it was made. */
  function asked() {
    now.stale = Boolean(now.rows)
    if (now.stale) said.textContent = t('Press “Move it again” to see what comes of it.')
    drawHeld()
    dress()
    tint()
  }
  function drawHeld() {
    list.replaceChildren(...[...now.held].map(([i, how]) => {
      const f = now.faces[i]
      const name = faceName(f.kind, { r: f.radius, area: f.area })
      return make('li', {}, make('button', { class: 'link', text: `${name}: ${SHORT[how]()}`, title: t('Show it'), click: () => showAt(now.rows?.find((r) => r.face === i)?.at ?? f.centroid) }), make('button', { class: 'ghost', text: '✕', 'aria-label': t('Hold {name} as the rest', { name }), title: t('Hold it as the rest'), click: () => (now.held.delete(i), asked()) }))
    }))
  }

  // ---- moved

  function dress() {
    const { busy } = tried.now
    start.textContent = now.rows ? t('Move it again') : t('Move it onto the scan')
    start.disabled = busy || !solids.length
    halt.hidden = !busy
    if (!busy) halt.disabled = false
    for (const x of [body, rest, other, choose, ...Object.values(more)]) x.disabled = busy || (x === body && Boolean(was))
    host.sync()
  }
  async function go() {
    if (!solids.length || tried.now.busy) return
    if (rest.value === 'left' && !now.held.size) return host.say(t('Every face is left where it is: hold some of them tight to the scan, or loosely.'), { bad: true })
    now.rows = now.refit = now.chosen = null
    now.stale = results.hidden = false
    told = null
    results.replaceChildren()
    tint()
    const from = performance.now()
    const n = now.faces.length
    const { stops } = session
    // Stopped here or in the head: said at once, with what it waits for.
    const clock = setInterval(() => (said.textContent = session.stops !== stops ? STOPPING() : t('Moving {n} faces onto the scan: {s} s so far. It can take a minute or two.', { n, s: num(Math.round((performance.now() - from) / 1000)) })), 500)
    const run = tried.run(async (call) => {
      const asks = feature()
      const r = was ? await call('reverse_feature_update', { feature: was.id, set: changeTo(was, asks) }) : await call('reverse_feature_add', { feature: asks })
      const why = r.ok ? (r.json?.result?.status === 'failed' ? r.json.result.message : null) : r.error
      if (why) throw new Error(refusedSaid(plainly(why)))
      now.refit = r.json?.result?.refit ?? null
      now.warning = r.json?.result?.warning ?? ''
      return { stands: true, text: t('Moved. Holding each face against the scan…') }
    })
    dress()
    await run
    clearInterval(clock)
    if (now.gone) return
    if (tried.now.laid) await measure().catch((err) => host.say(err.message, { bad: true }))
    else said.textContent = ''
    dress()
  }
  /** What the engine will not do, with what to do about it. */
  function refusedSaid(said) {
    const { why, at } = brokenAt(said, now.faces)
    const some = broken(at)
    if (/^No face of the body is moved/.test(why)) return t('{why} Does the body lie where the scan does? Lay the scan on it first, with On a CAD part or scan.', { why })
    if (some) return t('{why} Leave the faces listed here where they are, and move it again.', { why })
    return at.length ? t('{why} It breaks there however they are held: this body cannot be moved like this.', { why }) : why
  }
  /** The faces a refusal names, each to be looked at and left as it is with those it meets. Answers whether there is one to leave still. */
  function broken(at) {
    let some = false
    results.replaceChildren(...at.map((i) => {
      const f = now.faces[i]
      const name = faceName(f.kind, { r: f.radius, area: f.area })
      const all = roundIt(i, now, (j) => (now.held.get(j) ?? rest.value) === 'left')
      const more = all.filter((j) => j !== i).length
      const slivers = f.area < SLIVER
      some ||= all.length > 0
      const leave = make('button', { class: 'small', text: !more ? t('Leave it') : slivers ? tn(more + 1, 'Leave the slivers', 'Leave the slivers: {n} faces') : tn(more, 'Leave it and one beside it', 'Leave it and {n} beside it'), title: slivers ? t('Leave every face as small as this one where it is, with the faces they meet') : t('Leave {name} where it is, with the faces it meets', { name }), click: () => {
        for (const j of all) hold(j, 'left')
        leave.disabled = true
        asked()
      } })
      return line(make('button', { class: 'link', text: name, title: t('Show it'), click: () => showAt(f.centroid) }), all.length ? leave : make('span', { class: 'dim small', text: t('left already, and all beside it') }))
    }))
    return some
  }

  // ---- held against the scan, by the app itself

  async function readFit() {
    const v = viewer()
    const read = v?.surface()
    const all = v?.faces() ?? []
    if (!read || !all.length) return null
    const at = placesOn(read, all)
    const d = await offTheScan(at.P, at.N)
    return d && { all, read, off: (views) => lies(views.flatMap((i) => [...d.subarray(at.from[i], at.from[i + 1])]), T()) }
  }
  async function measure() {
    const rows = rowsOf(now.refit, now.faces)
    const got = await readFit()
    if (now.gone) return
    const at = got ? facesAt(rows.map((r) => r.at), got.read, got.all, own()) : rows.map(() => null)
    rows.forEach((r, i) => (r.view = at[i]))
    if (got) takeAll(rows, viewer().faceParts().read, own())
    for (const r of rows) {
      r.views ??= []
      r.fit = got && r.view !== null ? got.off(r.views) : null
      r.state = stateOf(r, r.fit, T())
    }
    now.rows = rows
    now.stale = false
    said.textContent = [headsUp(now.refit, now.warning), totalSaid(rows, now.refit, T()), now.before === null ? '' : t('Before it was moved, {n} did.', { n: num(now.before) }), got ? '' : t('This scan has no triangles: how each face lies is the engine’s own reading.')].filter(Boolean).join(' ')
    setLook('faces')
    drawRows()
    drawHeld()
    tint()
  }
  /** How many stand off before anything is moved, and whether the body lies where the scan does at all. */
  async function lookFirst() {
    const got = await readFit()
    if (!got || now.gone || now.rows || tried.now.busy) return
    const mine = facesOfBody(Number(body.value)).map((i) => got.off([i]))
    if (!mine.length) return
    now.before = mine.filter((f) => standsOff(f, T())).length
    const seen = mine.reduce((s, f) => s + f.seen, 0) / mine.length
    if (seen < SEEN) host.say(t('Only {n} % of this body has scan near it: it does not lie where the scan does. Lay the scan on it first, with On a CAD part or scan.', { n: num(Math.round(100 * seen)) }), { warn: true })
    else said.textContent = tn(now.before, 'Now one of its {all} faces stands off the scan by more than {T}.', 'Now {n} of its {all} faces stand off the scan by more than {T}.', { all: mine.length, T: lenText(T()) })
  }

  // ---- shown

  const wears = () => (now.rows ? now.rows.flatMap((r) => r.views.map((v) => [v, STATE[r.state].colour])) : [])
  function tint() {
    viewer()?.setOver([])
    dropLook(tints)
    tints = []
    const parts = viewer()?.faceParts()
    const of = new Map(wears())
    if (!parts || !of.size || now.gone || undone()) return
    tints = tintLook(parts, of)
    viewer().setOver(tints)
  }
  function showAt(at) {
    const sight = sightOf(at, viewer()?.surface())
    if (sight) viewer().lookAt(sight, Math.max(3, 0.22 * sight.size), freeOf(el))
  }
  function show(r) {
    now.chosen = now.chosen === r.i ? null : r.i
    if (now.chosen !== null) {
      const f = r.view === null ? null : viewer().faces()[r.view]
      if (f) setPicked({ type: 'face', face: r.view, kind: f.kind, by: f.by || null, ...viewer().placeOn(r.view) })
      showAt(r.at)
    } else setPicked(null)
    drawRows()
    results.querySelector(`[data-row="${r.i}"]`)?.focus({ preventScroll: true })
  }
  const nameOf = (r) => faceName(r.kind, { r: r.radius?.[1] ?? (r.face === null ? null : now.faces[r.face].radius), area: r.area })
  /** What is told of the row that is open: why, what it is to other faces, and how it is to be held instead. */
  function whole(r) {
    const rel = relationsOf(r, now.refit)
    const how = make('select', { id: 'rb-one', 'aria-label': t('How this face is held') }, ...Object.entries(SHORT).map(([k, say]) => make('option', { value: k, text: say() })))
    how.value = now.held.get(r.face) ?? rest.value
    how.onchange = () => (hold(r.face, how.value), asked(), drawRows())
    const others = (ids) => ids.map((i) => now.rows[i]).filter(Boolean).slice(0, 3).map(nameOf).join(' · ')
    return make('div', { class: 'rb-whole' },
      ...[whySaid(r), liesSaid(r, T())].filter(Boolean).map((text) => make('p', { text: `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}` })),
      ...rel.slice(0, 5).map((x) => make('p', { class: x.kept ? 'dim' : 'rb-gone', text: x.kept ? t('Kept {relation} {others}.', { relation: x.words, others: others(x.others) }) : t('No longer {relation} {others}: the scan has it {off} off.', { relation: x.words, others: others(x.others), off: x.off || t('further') }) })),
      r.face === null || r.hold === 'round' ? null : line(make('label', { for: 'rb-one', text: t('Hold it') }), how))
  }
  const folds = new Map([['on', false]])
  function drawRows() {
    if (!now.rows) return results.replaceChildren()
    const by = sorted(now.rows)
    results.replaceChildren(...STATES.filter((s) => by[s].length).map((s) => {
      const box = make('details', { open: (folds.get(s) ?? true) || by[s].some((r) => r.i === now.chosen) }, make('summary', {}, make('i', { class: 'rb-dot', style: `background: ${STATE[s].colour}` }), make('span', { text: STATE[s].say() }), make('span', { class: 'dim', text: num(by[s].length) })),
        make('ol', {}, ...by[s].map((r) => {
          const open = r.i === now.chosen
          const b = make('button', { class: 'place', 'data-row': r.i, 'aria-pressed': String(open), 'aria-expanded': String(open), title: t('Show it, and why'), click: () => show(r) }, make('span', { text: nameOf(r) }), make('span', { class: 'dim small', text: [s === 'stayed' ? reasonSaid(r) : didSaid(r), s === 'off' && r.fit ? t('{share} % off, up to {mm}', { share: num(Math.round(100 * (1 - r.fit.within))), mm: lenText(r.fit.most, 2) }) : ''].filter(Boolean).join(' · ') }))
          return make('li', {}, b, open ? whole(r) : null)
        })))
      box.ontoggle = () => folds.set(s, box.open)
      return box
    }))
  }

  /** Undo in the window's head took the move off under the box. */
  const undone = () => tried.now.laid && !tried.now.busy && !tried.now.leaving && !tried.stands()
  let told = null
  const off = [
    on('state', () => {
      if (undone() === (told !== null)) return
      if (told === null) told = said.textContent
      said.textContent = undone() ? t('Undone. Redo it, or move it onto the scan again.') : told
      if (!undone()) told = null
      results.hidden = told !== null
      tint()
    }),
    // The shape of a new part comes with none of ours on it.
    on('shape', () => now.rows && !tried.now.busy && tint()),
    // A face clicked in the view: its row.
    on('picked', () => {
      const p = picked()
      if (!now.rows || p?.type !== 'face' || p.items?.length > 1) return
      const r = now.rows.find((x) => x.views.includes(p.face))
      if (!r || r.i === now.chosen) return
      now.chosen = r.i
      drawRows()
      results.querySelector(`[data-row="${r.i}"]`)?.scrollIntoView({ block: 'nearest' })
    }),
  ]
  body.onchange = () => {
    now.rows = null
    results.replaceChildren()
    host.say('')
    readFaces().then(lookFirst).catch((err) => host.say(err.message, { bad: true }))
  }
  rest.onchange = () => {
    for (const [i, how] of now.held) if (how === rest.value) now.held.delete(i)
    asked()
  }
  for (const x of Object.values(more)) x.onchange = asked
  dress()
  if (solids.length) {
    showShape(false)
    readFaces().then(async () => {
      const there = was && (now.refit = was.result?.refit ?? null)
      now.warning = was?.result?.warning ?? ''
      if (there && !now.gone) await measure().then(dress)
      else await lookFirst()
    }).catch((err) => now.gone || host.say(err.message, { bad: true }))
  }
  return {
    ...tried.form,
    ready: () => !now.stale && !tried.now.busy && !undone() && (tried.now.laid ? Boolean(now.rows) : Boolean(was && now.rows)),
    enter: () => go(),
    focus: () => (solids.length ? start : el).focus(),
    dispose() {
      now.gone = true
      for (const x of off) x()
      tint()
      tried.form.dispose()
    },
  }
}
