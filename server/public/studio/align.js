// SPDX-License-Identifier: AGPL-3.0-only
// "Align the scan" in Studio (PARITY.md X7): what the tool's box holds for it.
// Three rows — a flat face and the way it looks, a line and the way it runs,
// the zero point — and the scan turned in the view as each is filled, by the
// engine itself (align_datum), OK keeping what is seen. Or the engine's own
// guess (align_auto), its mirror plane (align_symmetry), or the scan back as
// the scanner gave it (align_clear). Each is one step of undo: another try
// first takes the last one back.
//
// Points are kept as they lay before the box moved anything, for that is where
// the engine is told them again.

import { t } from '../i18n.js'
import { len, tu } from '../lengths.js'
import { TAKES, POINTS, WAYS, datumArgs, notesOf, waysLeft } from './alignmaths.js'
import { showHandle } from './handle.js'
import { nameOf, now as regions, pickRegions, regionOf } from './regions.js'
import { scanNow } from './scan.js'
import { between, placed, pointed } from './rigid.js'
import { call, session, stop } from './session.js'
import { make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, pick, viewer } from './view.js'

const quietly = (tool, args = {}) => call(tool, args, { quiet: true })
const wayName = (w) => `${w[1] === '-' ? '−' : '+'}${w[0].toUpperCase()}`

/** The box's form (toolbox.js OWN says what one is). host.preset: { element } for the first row it fits. */
export function alignForm(el, host) {
  const rows = { face: { way: 'z-' }, line: { way: 'x+' }, zero: {} }
  /** mark: the engine's before the box moved anything; pose: the scan's then; laid: what stands in the view now, the engine's answer or null; how: 'datum' | 'auto' | 'symmetry' | 'clear'. */
  const now = { mark: null, pose: session.state?.scan?.pose ?? null, laid: null, how: null, gone: false, busy: null }
  const all = (session.state?.elements ?? []).filter((x) => x.fit)
  const said = make('p', { class: 'cut-said', role: 'status' })
  const notes = make('ul', { class: 'al-notes' })
  const wayOf = (which, list) => {
    const s = make('select', { 'aria-label': which === 'face' ? t('The way the face looks') : t('The way the line runs') }, ...list.map((w) => make('option', { value: w, text: wayName(w) })))
    s.value = rows[which].way
    s.onchange = () => {
      rows[which].way = s.value
      if (which === 'face') spare()
      lay()
    }
    return s
  }
  const ways = { face: wayOf('face', WAYS), line: wayOf('line', waysLeft('z-')) }
  /** The line cannot run the way the face looks: another way taken where it did. */
  function spare() {
    const left = waysLeft(rows.face.way)
    ways.line.replaceChildren(...left.map((w) => make('option', { value: w, text: wayName(w) })))
    if (!left.includes(rows.line.way)) rows.line.way = left.find((w) => w === 'x+') ?? left.find((w) => w[1] === '+')
    ways.line.value = rows.line.way
  }

  const words = {
    face: { head: t('1 · A flat face'), tip: t('Three points far apart on one flat face, best the one the part stands on'), points: t('Pick three points'), way: t('looks along') },
    line: { head: t('2 · A line'), tip: t('Two points along a straight edge'), points: t('Pick two points'), way: t('runs along') },
    zero: { head: t('3 · The zero point'), tip: t('The point that is to be 0, 0, 0'), points: t('Pick a point') },
  }
  const parts = {}
  function rowOf(which) {
    const w = words[which]
    const src = make('select', { id: `al-${which}` }, make('option', { value: '', text: t('Not set') }), ...all.filter((x) => TAKES[which].includes(x.kind)).map((x) => make('option', { value: `e${x.id}`, text: x.name })), make('option', { value: 'points', text: w.points }), regions.list?.regions.length ? make('option', { value: 'region', text: t('Pick a region') }) : null)
    const again = make('button', { class: 'small', text: t('Pick again'), hidden: true, click: () => (src.value === 'region' ? region(which) : points(which)) })
    src.onchange = () => {
      again.hidden = !['points', 'region'].includes(src.value)
      const { way } = rows[which]
      rows[which] = { ...(way ? { way } : {}), ...(src.value[0] === 'e' ? { element: Number(src.value.slice(1)) } : {}) }
      if (src.value === 'points') points(which)
      else if (src.value === 'region') region(which)
      else lay()
    }
    parts[which] = { src, again }
    return make('div', { class: 'al-row' }, make('h3', {}, make('label', { for: `al-${which}`, text: w.head })), make('div', { class: 'cut-line' }, src, again), ways[which] ? make('div', { class: 'cut-line al-way' }, make('span', { class: 'dim', text: w.way }), ways[which]) : null)
  }
  const tries = { auto: ['align_auto', t('Quick'), t('The largest flat faces square to the axes, the part standing on its base')], symmetry: ['align_symmetry', t('By symmetry'), t('Set on the plane the part mirrors itself about: this can take over a minute')], clear: ['align_clear', t('Undo the alignment'), t('The scan as the scanner gave it')] }
  const quick = Object.entries(tries).map(([how, [tool, text, title]]) => make('button', { class: 'small', 'data-how': how, text, title, click: () => only(how, tool) }))
  const halt = make('button', { class: 'small', text: t('Stop'), hidden: true, click: () => stop() })
  const stays = session.state?.features?.length > 0
  el.append(
    make(
      'div',
      { class: 'cut-form al-form' },
      make('div', { class: 'cut-chips' }, ...quick, halt),
      ...['face', 'line', 'zero'].map(rowOf),
      said,
      notes,
      stays ? make('p', { class: 'dim small cut-said', text: t('What is modelled stays where it is: only the scan, and what was fitted to it, moves.') }) : null,
    ),
  )

  async function points(which) {
    const n = POINTS[which]
    const got = []
    host.say('')
    while (got.length < n) {
      const p = await pick('point', { hint: n > 1 ? t('{what}: {n} of {of}', { what: words[which].tip, n: got.length + 1, of: n }) : words[which].tip })
      host.picked()
      if (now.gone) return
      if (!p) break
      got.push(p.point)
      show(got)
    }
    if (got.length < n) {
      if (!rows[which].points) (parts[which].src.value = '', parts[which].again.hidden = true)
      return show()
    }
    // As they lay before the box turned the scan.
    const home = between(session.state?.scan?.pose ?? null, now.pose)
    rows[which].points = got.map((p) => placed(home, p))
    lay()
  }

  /** What a row takes of a region: a flat one's plane, the axis of a round one, a ball's middle or where such an axis runs. */
  const KINDS = { face: ['flat'], line: ['round', 'cone', 'ring', 'turned', 'pulled'], zero: ['ball', 'round', 'cone', 'ring', 'turned'] }
  function ofRegion(which, r) {
    // As it lay before the box turned the scan.
    const home = between(scanNow().pose, now.pose)
    const at = placed(home, r.at)
    if (which === 'face') return { plane: { origin: at, normal: pointed(home, r.normal) } }
    if (r.kind === 'ball') return { points: [at] }
    const dir = pointed(home, r.axis ?? r.dir)
    const seed = placed(home, r.seed)
    const k = dir.reduce((s, v, i) => s + v * (seed[i] - at[i]), 0)
    const on = at.map((v, i) => v + k * dir[i])
    return { points: which === 'zero' ? [on] : [on, on.map((v, i) => v + 100 * dir[i])] }
  }
  async function region(which, given = null) {
    host.say('')
    const r = given ?? (await pickRegions({ kinds: KINDS[which], hint: { face: t('Click a flat region of the scan'), line: t('Click a round, turned or pulled region: its axis is taken'), zero: t('Click a round region or a ball: the middle is taken') }[which] }))
    host.picked()
    if (now.gone) return
    if (!r) {
      if (!rows[which].plane && !rows[which].points) (parts[which].src.value = '', parts[which].again.hidden = true)
      return show()
    }
    const { way } = rows[which]
    rows[which] = { ...(way ? { way } : {}), ...ofRegion(which, r) }
    parts[which].src.querySelector('[value="region"]').textContent = nameOf(r)
    parts[which].src.value = 'region'
    parts[which].again.hidden = false
    lay()
  }

  /** The zero point's axes, X, Y and Z in a colour each, and the points picked for a row. */
  function show(got = []) {
    const b = session.state?.scan?.bounds ?? viewer()?.bounds()
    if (!b) return
    const size = Math.hypot(...b.max.map((v, i) => v - b.min[i]))
    const axis = (k) => {
      const tip = [0, 0, 0]
      tip[k] = size * 0.3
      const head = [1, 2].map((j) => {
        const q = [...tip]
        q[k] -= size * 0.025
        q[(k + j) % 3] += size * 0.012
        return q
      })
      return { points: [[0, 0, 0], tip, head[0], tip, head[1]], colour: ['--hint-ignore', '--ok', '--accent'][k] }
    }
    const cross = (p) => [0, 1, 2].map((k) => ({ points: [-1, 1].map((s) => p.map((v, i) => v + (i === k ? s * size * 0.012 : 0))), colour: '--measure' }))
    viewer()?.setDrawn([0, 1, 2].map(axis).concat(got.flatMap(cross)))
  }

  // ---- laid: one try at a time, the last asked for in the end

  let want = null
  let laying = null
  const lay = () => ask(() => {
    const args = datumArgs(rows)
    return args && { how: 'datum', tool: 'align_datum', args }
  })
  const only = (how, tool) => {
    for (const w of ['face', 'line', 'zero']) {
      rows[w] = rows[w].way ? { way: rows[w].way } : {}
      parts[w].src.value = ''
      parts[w].again.hidden = true
    }
    return ask(() => ({ how, tool, args: {} }))
  }
  function ask(next) {
    want = next
    return (laying ??= run().finally(() => (laying = null)))
  }
  async function run() {
    while (want && !now.gone) {
      const next = want()
      want = null
      busy(next?.how ?? 'datum')
      host.say('')
      try {
        await one(next)
      } catch (err) {
        if (!now.gone) host.say(err.message, { bad: true })
      }
    }
    busy(null)
  }
  async function one(next) {
    await back()
    if (now.gone || !next) return void show()
    now.mark ??= (await quietly('history_checkpoint')).json?.checkpoint ?? null
    const r = await quietly(next.tool, next.args)
    if (now.gone) return
    if (r.ok) Object.assign(now, { laid: r, how: next.how })
    else host.say(plainly(r.error), { bad: true })
    show()
  }
  /** The scan as it lay before the box. */
  async function back() {
    if (!now.laid) return true
    const r = await quietly('history_restore', { checkpoint: now.mark })
    if (!r.ok) throw new Error(plainly(r.error))
    now.laid = now.how = null
    return true
  }
  function busy(how) {
    now.busy = how
    if (now.gone) return
    halt.hidden = how !== 'symmetry'
    for (const b of quick) {
      b.disabled = how !== null || (b.dataset.how === 'clear' && !now.pose)
      b.setAttribute('aria-pressed', String(now.how === b.dataset.how))
    }
    said.textContent = how === 'symmetry' ? t('Looking for the mirror plane: this can take over a minute.') : how ? t('Turning the scan…') : now.laid ? '' : t('Fill a row: the scan turns to it at once.')
    notes.replaceChildren(...(how ? [] : saidOf(now.laid?.json)).map((text) => make('li', { text })))
    host.sync()
  }
  function saidOf(json) {
    const out = notesOf(json).map((x) => {
      if (x.kind === 'held') return t('The zero point sets only {axes}: the rows above hold the rest. It lies at {at}.', { axes: x.set || '–', at: x.at.map((v, i) => `${'XYZ'[i]} ${len(Math.round(v * 100) / 100 + 0, 2)}`).join(', ') })
      if (x.kind === 'middle') return t('Nothing sets {axes}: the middle of the scan is taken for zero there.', { axes: x.axes })
      return tu('A face as flat, {n} mm {side} this one, is some {times} times as large: does the part stand on that one?', { n: len(Math.abs(x.offset), 2), side: x.offset < 0 ? t('behind') : t('in front of'), times: x.times })
    })
    if (json?.note && now.how !== 'datum') out.push(plainly(json.note))
    if (json?.square?.largestInside) out.push(plainly(json.square.largestInside.note))
    return out
  }

  busy(null)
  show()
  const flat = host.preset?.region !== undefined && regionOf(host.preset.region)
  if (flat?.kind === 'flat') region('face', flat)
  const first = host.preset?.element && all.find((x) => x.id === host.preset.element)
  const fits = first && ['face', 'line', 'zero'].find((w) => TAKES[w].includes(first.kind))
  if (fits) {
    parts[fits].src.value = `e${first.id}`
    parts[fits].src.onchange()
  }
  return {
    ready: () => Boolean(now.laid) && now.busy === null,
    enter: () => {},
    // As it is seen: the step that turned it stands.
    make: async () => now.laid,
    async undo() {
      want = null
      await laying
      return back()
    },
    focus: () => parts.face.src.focus(),
    handle: () => showHandle(null),
    dispose() {
      now.gone = true
      want = null
      endPick(null)
      viewer()?.setDrawn([])
    },
  }
}
