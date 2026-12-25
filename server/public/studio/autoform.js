// SPDX-License-Identifier: AGPL-3.0-only
// Automatic surface (PARITY.md X25): a smooth surface laid over the whole scan
// by itself, by the part's edges and rounds or evenly over a freeform shape.
// How many patches is on a slider, the time it takes said before and while it
// runs. What it went past, made up or folded is listed, and a click on one
// turns the view to it. OK keeps what is seen, as one step of undo.

import { t, tn } from '../i18n.js'
import { num } from '../format.js'
import { areaNum, len, tu } from '../lengths.js'
import { sightOf } from '../places.js'
import { digitsFor, farMore, MOST, PLACES, WAYS, paceAfter, patchesAt, placeOf, readingOf, spanFor, suitsBy, troublesOf } from './automaths.js'
import { line, quietly } from './closeform.js'
import { freeOf } from './places.js'
import { cutOnce, now as cutNow } from './regions.js'
import { hasTriangles } from './scan.js'
import { session, stop } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { tries } from './tries.js'
import { viewer } from './view.js'

/** The engine lets no tool run longer than ten minutes: it gives up by itself before that, and says why. */
const LIMIT_S = 540
const most = (s) => Math.min(s, LIMIT_S)
/** This computer's pace, kept between windows. */
const PACE = 'studio.autoPace'
const paceNow = () => {
  try {
    return Number(localStorage.getItem(PACE)) || 1
  } catch {
    return 1
  }
}
const keepPace = (v) => {
  try {
    localStorage.setItem(PACE, String(v))
  } catch {
    // No room for it: the next guess is as good as this one.
  }
}
const COLOURS = { missed: '#c62828', made: '#1e4fd8', folded: '#8a5a00', turned: '#8a5a00', left: '#c62828' }
/** The name of one laid out in another's place, till that is gone. */
const anew = (name) => {
  const names = new Set(session.state.features.map((f) => f.name))
  for (let n = 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const span = ([lo, hi]) => {
  const [a, b] = [Math.max(1, Math.round(lo / 60)), Math.max(1, Math.ceil(hi / 60))]
  return a === b ? tn(b, 'about {n} minute', 'about {n} minutes') : t('{a} to {b} minutes', { a, b })
}
const words = (p) =>
  ({
    missed: () => tu('The scan lies {mm} mm off the surface here, over {area} mm²', { mm: len(p.off, 2), area: areaNum(p.area, digitsFor(p.area, 1)) }),
    made: () => tu('The surface runs {mm} mm from the scan here: made up, where the scan shows nothing', { mm: len(p.off, 2) }),
    folded: () => tu('A patch is folded over here, over {area} mm²', { area: areaNum(p.area, digitsFor(p.area, 2)) }),
    turned: () => t('Two patches lie back over each other here, by {deg}°', { deg: num(p.angle, 0) }),
    left: () => t('A region is left open here'),
  })[p.kind]()

/** The box's form (toolbox.js OWN). host.preset: { feature, name }: one there is, to be read again and laid out anew. */
export function autoForm(el, host) {
  const { feature = null, name = null } = host.preset ?? {}
  const now = { way: null, chosen: false, gone: false, began: 0, ran: false, asked: null, least: 0 }
  const ways = Object.fromEntries(WAYS.map((way) => [way, make('input', { type: 'radio', name: 'au-way', id: `au-${way}`, value: way })]))
  const suits = make('p', { class: 'dim small', role: 'status' })
  const own = make('input', { type: 'checkbox', id: 'au-own', checked: true })
  const many = make('input', { type: 'range', id: 'au-many', min: '0', max: String(PLACES), step: '1', value: String(placeOf(400)), disabled: true })
  const manySaid = make('output', { class: 'pf-n' })
  const time = make('p', { class: 'dim small au-time' })
  const start = make('button', { class: 'small', id: 'au-go', text: feature === null ? t('Lay it out') : t('Lay it out again'), click: () => go() })
  const halt = make('button', { class: 'small', id: 'au-stop', text: t('Stop'), hidden: true, click: () => halted() })
  const said = make('p', { class: 'cut-said', role: 'status' })
  const found = make('div', { class: 'places au-found' })
  const tried = tries(host, said, { call: quietly, leave: () => {} })
  const way = (key, text, about) => make('label', { class: 'au-way', for: `au-${key}` }, ways[key], make('span', {}, make('b', { text }), make('br'), make('span', { class: 'dim small', text: about })))
  el.append(
    make('div', { class: 'cut-form au-form' },
      make('div', { class: 'cut-rows', role: 'radiogroup', 'aria-label': t('How the patches lie') },
        way('mechanical', t('By its edges and rounds'), t('For a machined or moulded part: patches meet along its edges, which stay sharp')),
        way('organic', t('Evenly over a freeform shape'), t('For a cast, a carving or a figure: patches of one size all over; sharp edges come out a little rounded'))),
      suits,
      make('label', { class: 'cut-tick' }, own, make('span', { text: t('As many patches as it needs') })),
      line(make('label', { for: many.id, text: t('Patches') }), many, manySaid),
      time, line(start, halt), said, found),
  )
  if (!hasTriangles()) host.say(t('This takes a scan with triangles: a point cloud is meshed first.'), { bad: true })

  const patches = () => (own.checked ? undefined : patchesAt(Number(many.value)))
  /** How long it takes, s: a shape that took more patches than asked for takes as many again. */
  const spanNow = () => spanFor(own.checked ? undefined : Math.max(patches(), now.least), paceNow())
  function tell() {
    many.disabled = own.checked
    manySaid.textContent = own.checked ? '' : patches() === MOST ? String(MOST) : t('about {n}', { n: patches() })
    if (tried.now.busy) return
    const about = spanNow()
    time.textContent = about[1] > LIMIT_S ? t('Takes {span} on this computer; not done by then, it is given up and the part stays as it was.', { span: span(about.map(most)) }) : t('Takes {span} on this computer.', { span: span(about) })
    for (const k of WAYS) ways[k].checked = now.way === k
    start.disabled = !hasTriangles()
  }
  own.onchange = many.oninput = tell
  for (const k of WAYS) ways[k].onchange = () => ((now.way = k), (now.chosen = true), tell())

  /** The way that suits the part, by the regions its scan is cut in: offered until one is chosen. */
  async function look() {
    now.way = 'mechanical'
    tell()
    if (!hasTriangles()) return
    suits.textContent = t('Looking at what the part is…')
    await cutOnce().catch(() => {})
    if (now.gone) return
    const s = suitsBy(cutNow.list?.regions ?? [])
    suits.textContent = !s ? t('No faces were found on this scan to choose by.') : s.way === 'mechanical' ? t('{pct} % of this scan is flat, round and the like: by its edges suits it.', { pct: num(100 * s.made, 0) }) : t('Only {pct} % of this scan is flat, round and the like: evenly suits it.', { pct: num(100 * s.made, 0) })
    if (s && !now.chosen) now.way = s.way
    tell()
  }

  let ticks = 0
  function running(yes) {
    clearInterval(ticks)
    halt.hidden = !yes
    halt.disabled = false
    halt.textContent = t('Stop')
    start.disabled = yes
    for (const x of [own, ...Object.values(ways)]) x.disabled = yes
    many.disabled = yes || own.checked
    if (!yes) return tell()
    now.began = performance.now()
    const about = span(spanNow().map(most))
    const tick = () => (time.textContent = t('{clock} so far, of {span}', { clock: clock((performance.now() - now.began) / 1000), span: about }))
    tick()
    ticks = setInterval(tick, 1000)
  }
  function halted() {
    halt.disabled = true
    halt.textContent = t('Stopping…')
    said.textContent = t('Stopping: the engine ends the step it is at, or is started afresh where it does not hear. The part stays as it was.')
    stop().catch((err) => host.say(err.message, { bad: true }))
  }

  async function go() {
    if (tried.now.busy || !hasTriangles()) return
    found.replaceChildren()
    viewer()?.setMarks([])
    const [mode, count, pace] = [now.way, patches(), paceNow()]
    const as = name === null ? null : anew(name)
    const work = tried.run(async (ask) => {
      const sure = async (tool, args = {}) => {
        const r = await ask(tool, args)
        if (!r.ok) throw new Error(plainly(r.error))
      }
      // One laid out by itself is not changed curve by curve: another takes its place, once it stands, for stopped midway the
      // part is as it was last saved. Whether the old one can go at all is asked before the minutes are spent.
      if (feature !== null) {
        await sure('reverse_feature_remove', { feature })
        await sure('history_undo')
      }
      const r = await ask('reverse_network_auto', { mode, limit: LIMIT_S, ...(count === undefined ? {} : { patches: count }), ...(as === null ? {} : { name: as }) })
      if (!r.ok) {
        if (/a count for an even net/.test(r.error)) throw new Error(t('Too much of the part is missing from this scan to lay it out by its edges in a number of patches. Tick “As many patches as it needs”, or lay it out evenly.'))
        const late = /timeout|still being laid out|limit/i.test(`${r.code ?? ''} ${r.error}`)
        throw new Error(late ? t('It was not done after {n} minutes and was given up; the part is as it was. Take fewer patches, or make the scan smaller first.', { n: LIMIT_S / 60 }) : plainly(r.error))
      }
      if (feature !== null) {
        await sure('reverse_feature_remove', { feature })
        await sure('reverse_feature_update', { feature: as, set: { name } })
      }
      now.json = r.json
      const got = readingOf(r.json).patches
      now.asked = count ?? null
      if (got) keepPace(paceAfter(pace, got, (performance.now() - now.began) / 1000))
      return { stands: true, text: '' }
    })
    running(true)
    await work
    if (now.gone) return
    running(false)
    if (tried.now.laid) (now.ran = true), show(now.json)
    host.sync()
  }

  /** What came of it: how closely it lies, and each place that is not right. */
  function show(json) {
    const r = readingOf(json)
    if (farMore(now.asked, r.patches)) (now.least = r.patches), tell()
    said.textContent = [
      r.patches === null ? '' : tn(r.patches, '{n} patch.', '{n} patches.'),
      farMore(now.asked, r.patches) ? t('That is more than the {n} asked for: this shape takes so many.', { n: now.asked }) : '',
      r.closed ? (json.complete === false ? t('It closes to a solid, but not to the whole part: something is missing from it or made up, as said below.') : t('It closes to a solid.')) : t('It does not close to a solid: it stays an open surface. Another number of patches may close it.'),
      r.leftPct ? t('{pct} % of the scan stands apart from the rest and is left out.', { pct: num(r.leftPct, 1) }) : '',
      // Measured on what was laid out, without the pieces left.
      r.pct === undefined ? '' : r.leftPct ? tu('{pct} % of the rest lies within {mm} mm of it, {max} mm off at most.', { pct: num(r.pct, 1), mm: len(r.mm, 2), max: len(r.max, 2) }) : tu('{pct} % of the scan lies within {mm} mm of it, {max} mm off at most.', { pct: num(r.pct, 1), mm: len(r.mm, 2), max: len(r.max, 2) }),
      r.holes ? tn(r.holes, '{n} hole of the scan is closed over, {pct} % of the skin made up.', '{n} holes of the scan are closed over, {pct} % of the skin made up.', { pct: num(r.filledPct, 1) }) : '',
      json.layout?.instead ? t('Its edges alone did not close it, so it is laid out evenly with the edges kept.') : '',
    ].filter(Boolean).join(' ')
    const wrong = troublesOf(json)
    const surface = viewer()?.surface() ?? null
    const rows = wrong.map((p, i) => {
      const sight = sightOf(p.at, surface)
      const row = make('button', { class: 'place', type: 'button', 'aria-pressed': 'false', disabled: !sight, 'data-kind': p.kind }, make('span', { class: 'pin', style: `background:${COLOURS[p.kind]}`, text: i + 1 }), make('span', { text: words(p) }))
      row.onclick = () => {
        for (const x of rows) x.setAttribute('aria-pressed', String(x === row))
        viewer().setMarks(wrong.map((x, k) => ({ at: x.at, text: String(k + 1), colour: COLOURS[x.kind] })))
        viewer().lookAt(sight, Math.max(3, 0.16 * sight.size), freeOf(el))
      }
      return row
    })
    const more = [r.missed - wrong.filter((x) => x.kind === 'missed').length, r.folded - wrong.filter((x) => x.kind === 'folded').length]
    found.replaceChildren(
      make('h4', { text: wrong.length ? tn(wrong.length, '{n} place to look at: click it to see it', '{n} places to look at: click one to see it') : t('Nothing past the scan, made up or folded.') }),
      make('ol', {}, ...rows.map((x) => make('li', {}, x))),
      ...(more[0] > 0 ? [make('p', { class: 'dim small', text: tn(more[0], '{n} more place the surface went past, less far off', '{n} more places the surface went past, less far off') })] : []),
      ...(more[1] > 0 ? [make('p', { class: 'dim small', text: tn(more[1], '{n} more patch folded over, smaller', '{n} more patches folded over, smaller') })] : []),
    )
  }
  if (feature === null) look()
  else {
    now.chosen = true
    now.way = host.preset.way ?? 'mechanical'
    if (host.preset.patches) ((own.checked = false), (many.value = placeOf(host.preset.patches)), (now.asked = host.preset.patches))
    tell()
    quietly('reverse_network_read', { feature, detail: 'full' }).then(
      (r) => now.gone || now.ran || tried.now.busy || (r.ok && r.json.follows && show(r.json)),
      () => {},
    )
  }
  return {
    ...tried.form,
    // Read again and left as it was is no change: OK closes the box.
    ready: () => tried.form.ready() || (feature !== null && !tried.now.busy),
    make: () => (tried.now.laid ? tried.form.make() : Promise.resolve({ ok: true, json: null, from: session.state.steps })),
    enter: go,
    focus: () => (ways[now.way] ?? start).focus(),
    dispose() {
      now.gone = true
      clearInterval(ticks)
      // Closed while at work, it has nobody to wait for it.
      if (tried.now.busy) stop().catch(() => {})
      viewer()?.setMarks([])
      tried.form.dispose()
    },
  }
}
