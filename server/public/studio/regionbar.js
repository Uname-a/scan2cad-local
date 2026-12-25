// SPDX-License-Identifier: AGPL-3.0-only
// What the Regions tab shows in Studio's view (PARITY.md X4, X5), and the Mesh tab (X34): a strip with
// the slider the scan is cut by and what the tool in hand takes, the region
// picked with its neighbours, and the regions' rows for Objects.

import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { len, unitWord } from '../lengths.js'
import { fail } from '../ui.js'
import { KIND_WORDS, areaText, chosenLine, kindOf, nameOf, now, pickedRegions, regionCommand, regionOf, segment, setTab, sizeOf } from './regions.js'
import { TOOLS, held, initRegionTools, setHeld } from './regiontools.js'
import { hasTriangles } from './scan.js'
import { on, session } from './session.js'
import { make, popMenu } from './shell-ui.js'
import { openNow } from './toolbox.js'
import { setPicked } from './view.js'
import { againstRow, backToOpened } from './meshform.js'

/** The kinds a region can be set to, in a menu at a button. */
export function kindMenu(at) {
  const some = pickedRegions()
  if (some.length !== 1) return void regionCommand('kind:')
  popMenu(at, [
    ...Object.entries(KIND_WORDS).map(([k, w]) => ({ label: t(w), mark: some[0].kind === k ? '✓' : '', run: () => regionCommand(`kind:${k}`).catch(fail) })),
    { line: true },
    { label: t('As it looks'), run: () => regionCommand('kind:').catch(fail) },
  ], { label: t('Set its kind') })
}
/** What else is done with a region, in a menu. */
export const regionMenu = (r, at) => {
  const go = (what) => () => {
    pickRegion(r)
    regionCommand(what).catch(fail)
  }
  popMenu(at, [
    { label: t('Rename'), icon: 'rename', run: go('name') },
    { label: t('Set its kind…'), run: () => (pickRegion(r), kindMenu(at)) },
    { label: t('Cut into its joined pieces'), run: go('cut') },
    { label: t('Delete'), icon: 'delete', danger: true, run: go('delete') },
  ], { label: nameOf(r) })
}
export const pickRegion = (r) => setPicked({ type: 'region', id: r.id, ids: [r.id], name: nameOf(r), kind: r.kind })

/** How one region meets another: a crease with its angle, or smoothly. */
const meeting = (m) => {
  const deg = Math.abs(m.angleDeg)
  if (deg < 8) return t('smooth')
  return m.angleDeg > 0 ? t('outer edge {deg}°', { deg: num(deg, 0) }) : t('inner edge {deg}°', { deg: num(deg, 0) })
}
const MOST_NEAR = 6

function about(some) {
  if (some.length > 1) return [make('p', { class: 'small', text: tn(some.length, '{n} region picked', '{n} regions picked', {}) + ` · ${areaText(some.reduce((s, r) => s + r.area, 0))}` })]
  const r = some[0]
  const run = now.list.runs.find((x) => x.regions.includes(r.id) && x.regions.length > 1)
  const rows = r.near.map((m) => ({ ...m, r: regionOf(m.id) })).filter((m) => m.r).slice(0, MOST_NEAR)
  return [
    make('p', {}, make('strong', { text: nameOf(r) }), ` ${[kindOf(r), sizeOf(r)].filter(Boolean).join(' · ')}`),
    make('p', { class: 'dim small', text: [areaText(r.area), r.rms ? t('strays {n} {unit}', { n: len(r.rms, 3), unit: unitWord() }) : '', r.own ? t('corrected by hand') : ''].filter(Boolean).join(' · ') }),
    run ? make('p', { class: 'dim small', text: run.kind === 'turned' ? tn(run.regions.length, '{n} region turned about one axis', '{n} regions turned about one axis') : tn(run.regions.length, '{n} region pulled one way', '{n} regions pulled one way') }) : null,
    rows.length ? make('ul', { class: 'rg-near' }, ...rows.map((m) => make('li', {}, make('button', { class: 'ghost small', click: () => pickRegion(m.r) }, `${nameOf(m.r)} · ${kindOf(m.r)}`), make('span', { class: 'dim small', text: meeting(m) })))) : null,
  ].filter(Boolean)
}

let strip = null
function draw() {
  if (!strip) return
  strip.hidden = !now.tab || !session.state || Boolean(session.ended) || Boolean(openNow())
  if (strip.hidden) return
  const keep = strip.contains(document.activeElement) ? document.activeElement.id : null
  const { list } = now
  if (!hasTriangles()) return strip.replaceChildren(make('p', { class: 'small', text: t('This scan came as points: it has no triangles to select or to cut into regions.') }))
  const slider = make('input', { type: 'range', id: 'rg-fine', min: '0', max: '1', step: '0.05', 'aria-label': t('Coarse to fine'), title: t('Coarse: fewer regions, small faces with the ones beside them. Fine: more.') })
  slider.value = String(now.fine)
  slider.onchange = () => segment(Number(slider.value)).catch(fail)
  const number = (id, label, key, unit, [min, max, step], title) => {
    const i = make('input', { type: 'number', id, min, max, step, title })
    i.value = String(held[key])
    i.onchange = () => setHeld({ [key]: Math.min(max, Math.max(min, Number(i.value) || held[key])) })
    return make('label', { class: 'rg-number small' }, `${label} `, i, make('span', { class: 'dim', text: unit }))
  }
  const through = make('input', { type: 'checkbox', id: 'rg-through' })
  through.checked = held.through
  through.onchange = () => setHeld({ through: through.checked })
  const { tool } = held
  const some = pickedRegions()
  const count = list?.regions.length ?? 0
  const toMesh = now.at === 'mesh'
  strip.setAttribute('aria-label', toMesh ? t('Mesh') : t('Regions'))
  strip.replaceChildren(
    ...[
      ...(toMesh ? meshLines(tool) : [
      make('div', { class: 'rg-line' }, make('span', { class: 'small dim', text: t('Coarse') }), slider, make('span', { class: 'small dim', text: t('Fine') }), make('button', { class: `small ${count ? '' : 'primary'}`, id: 'rg-segment', text: count ? t('Again') : t('Cut into regions'), title: t('Cuts the whole scan into its faces, a colour each. Regions corrected by hand stay as they are.'), disabled: Boolean(now.busy), click: () => regionCommand('segment').catch(fail) })),
      make('p', { class: 'small', role: 'status', text: now.busy ?? (count ? [tn(count, '{n} region', '{n} regions'), list.free > 0.005 * list.all ? t('{n} % in none', { n: num((100 * list.free) / list.all, 1) }) : ''].filter(Boolean).join(' · ') : t('Not cut into regions yet.')) }),
      tool ? make('p', { class: 'dim small', text: t(TOOLS[tool]) }) : make('p', { class: 'dim small', text: count ? t('Click a region to pick it, with Shift several.') : '' }),
      ]),
      tool === 'flood' ? number('rg-deg', t('Angle'), 'deg', '°', [0.5, 45, 0.5], t('How far the surface may turn from one triangle to the next')) : null,
      tool === 'brush' ? number('rg-size', t('Size'), 'size', 'px', [4, 120, 2], t('The brush’s radius on the screen')) : null,
      ['rect', 'lasso', 'polygon'].includes(tool) ? make('label', { class: 'cut-tick small' }, through, t('What lies behind too')) : null,
      ...(some.length ? [make('hr'), ...about(some)] : []),
    ].filter(Boolean),
  )
  if (keep) strip.querySelector(`#${keep}`)?.focus({ preventScroll: true })
}

/** The Mesh tab's: what is selected, what was edited, and what the part is measured against. */
function meshLines(tool) {
  const { mesh } = session.state
  return [
    make('p', { class: 'small', role: 'status', text: now.busy ?? (chosenLine() || t('Select a place on the scan and press what to do with it. The scan as opened is kept.')) }),
    tool ? make('p', { class: 'dim small', text: t(TOOLS[tool]) }) : null,
    againstRow('rg-against'),
    mesh ? make('button', { class: 'ghost small', id: 'rg-opened', text: t('Take back every edit'), title: t('The scan as it was opened again, the part as it stands'), click: () => backToOpened().catch(fail) }) : null,
  ]
}

/** The Regions rows for Objects, the largest first: { rows, more } by row, Objects' own row. */
export const MOST_ROWS = 60
export function regionRows(row, isOn) {
  const all = [...(now.list?.regions ?? [])].sort((a, b) => b.area - a.area)
  const rows = all.slice(0, MOST_ROWS).map((r) =>
    row({
      key: `r${r.id}`, name: nameOf(r), icon: 'region', colour: r.id, note: [kindOf(r), areaText(r.area)].join(' · '), on: isOn(r.id), pick: () => (isOn(r.id) ? setPicked(null) : pickRegion(r)), menu: (at) => regionMenu(r, at),
      title: [nameOf(r), kindOf(r), sizeOf(r), areaText(r.area), r.rms ? t('strays {n} {unit}', { n: len(r.rms, 3), unit: unitWord() }) : '', ...r.near.slice(0, MOST_NEAR).map((m) => (regionOf(m.id) ? `${nameOf(regionOf(m.id))}: ${meeting(m)}` : ''))].filter(Boolean).join('\n'),
    }),
  )
  return { rows, count: all.length, more: all.length - rows.length }
}
export const REGION_HINT = mark('Cut the scan into its faces on the Regions tab and they stand here.')
export { chosenLine }

/** The strip put into the view, and the tools over it. */
export function initRegions(view) {
  strip = make('div', { class: 'rg-strip', id: 'st-regions', role: 'group', 'aria-label': t('Regions'), hidden: true })
  view.append(strip)
  initRegionTools(view)
  on('tab', (id) => {
    now.at = id
    setTab(id === 'regions' || id === 'mesh')
    draw()
  })
  for (const what of ['regions', 'state', 'picked', 'tool', 'ended', 'scan', 'busy']) on(what, draw)
  draw()
}
