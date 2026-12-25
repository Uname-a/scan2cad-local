// SPDX-License-Identifier: AGPL-3.0-only
// The ribbon (STUDIO.md W18): the tabs, and the open tab's tools in groups, an
// icon over a word each, from commands.js; last, All tools, with every tool the
// engine has that is on no other tab, by the engine's own groups.

import { mark, t } from '../i18n.js'
import { COMMANDS, TABS, available, commandOf } from './commands.js'
import { keyOfCommand, withKey } from './keys.js'
import { wantsBody } from './needsbody.js'
import { held } from './regiontools.js'
import { fitGroups, shutButton } from './ribbonfold.js'
import { emit, on, session } from './session.js'
import { $, keepFor, kept, make, picture, popMenu } from './shell-ui.js'
import { openCommand, openNow, openTool } from './toolbox.js'

const ALL = { id: 'all', label: mark('All tools') }
const tabs = () => [...TABS, ALL]

/** The engine's groups in plain words. One not listed is shown as the engine names it. */
const GROUPS = {
  align: mark('Align the scan'),
  bananascan: mark('The engine'),
  deviation: mark('Deviation'),
  dimension: mark('Dimensions'),
  element: mark('Reference elements'),
  export: mark('Export'),
  flat: mark('Flat pictures'),
  guide: mark('Guides'),
  history: mark('Steps'),
  mesh: mark('The scan’s mesh'),
  project: mark('Project'),
  report: mark('Report'),
  'reverse.body': mark('Bodies'),
  'reverse.build': mark('Building'),
  'reverse.export': mark('Export the part'),
  'reverse.feature': mark('Features'),
  'reverse.freeform': mark('Freeform body'),
  'reverse.import': mark('Import'),
  'reverse.network': mark('Patch network'),
  'reverse.note': mark('Notes'),
  'reverse.parameter': mark('Parameters'),
  'reverse.plan': mark('The plan'),
  'reverse.plane': mark('Planes'),
  'reverse.scan': mark('Tubes in the scan'),
  'reverse.section': mark('Cuts of the scan'),
  'reverse.sketch': mark('Sketches'),
  'reverse.thread': mark('Threads'),
  scan: mark('Scan'),
  section: mark('Sections'),
  session: mark('Session'),
  thickness: mark('Thickness'),
  view: mark('View'),
  workspace: mark('Workspace'),
}
const groupName = (g) => (GROUPS[g] ? t(GROUPS[g]) : g)

/** Tools that change the scan itself: what the part is measured against. */
const changesScan = (x) => x.changes && /^(mesh_|align_(?!system_)|scan_scale$)/.test(x.name)

let tab = kept('tab') ?? 'main'
let drawn = ''

function pickTab(id, focus = false) {
  tab = id
  keepFor('tab', id)
  draw()
  emit('tab', id)
  if (focus) $(`#st-tab-${id}`)?.focus()
}

function drawTabs() {
  $('#st-tabs').replaceChildren(
    ...tabs().map((x) => {
      const b = make('button', { role: 'tab', id: `st-tab-${x.id}`, 'aria-selected': String(x.id === tab), 'aria-controls': 'st-tools', tabindex: x.id === tab ? '0' : '-1', text: t(x.label) })
      b.onclick = () => pickTab(x.id)
      return b
    }),
  )
  $('#st-tools').setAttribute('aria-labelledby', `st-tab-${tab}`)
}

/** A tab's tools: [{ name, items }], the groups in the order they come. */
function groupsOf(id) {
  const groups = new Map()
  for (const c of COMMANDS) {
    if ((c.tab !== id && !c.also?.includes(id)) || !available(c)) continue
    // Its tab's own group, or the one it goes by on the Main tab.
    const name = (id === 'main' && c.mainGroup) || c.group
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(c)
  }
  return [...groups].map(([name, items]) => ({ name, items }))
}

function drawTools() {
  const el = $('#st-tools')
  el.classList.toggle('all', tab === ALL.id)
  if (tab === ALL.id) return drawAll(el)
  el.replaceChildren(
    ...groupsOf(tab).map(({ name, items }) => {
      const tools = items.map((c) => {
        const b = make('button', { class: 'st-tool', 'data-command': c.id, title: withKey(c.tip ? t(c.tip) : t(c.label), c.id), 'aria-keyshortcuts': keyOfCommand(c.id) || null }, picture(c.icon, 24), make('span', { text: t(c.label) }))
        b.onclick = () => openCommand(c.id)
        return b
      })
      return make('div', { class: 'st-tgroup', role: 'group', 'aria-label': t(name) }, make('div', { class: 'st-tbuttons' }, ...tools, shutButton(t(name), tools)), make('span', { class: 'st-tname', 'aria-hidden': 'true', text: t(name) }))
    }),
  )
  sync()
  fitGroups(el)
}

function drawAll(el) {
  const listed = new Set(COMMANDS.filter(available).flatMap((c) => [c.tool, ...(c.uses ?? [])]))
  const groups = new Map()
  for (const x of session.tools) {
    if (listed.has(x.name)) continue
    if (!groups.has(x.group)) groups.set(x.group, [])
    groups.get(x.group).push(x)
  }
  const item = (x) => ({ label: x.title, title: x.description, mark: x.changes ? t('changes') : '', run: () => openTool(x.name) })
  el.replaceChildren(
    ...[...groups]
      .map(([g, items]) => ({ name: groupName(g), items }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ name, items }) => {
        const b = make('button', { class: 'small', 'aria-haspopup': 'menu' }, make('span', { text: name }), make('span', { class: 'dim', text: String(items.length) }), picture('down', 12))
        b.onclick = () => {
          const own = items.filter((x) => !changesScan(x))
          const scan = items.filter(changesScan)
          popMenu(b, [...own.map(item), ...(scan.length ? [...(own.length ? [{ line: true }] : []), { say: t('These change the scan’s mesh, in a copy: “Use the edited mesh” takes it into use. The scan as opened is kept.') }, ...scan.map(item)] : [])], { label: name })
        }
        return b
      }),
  )
  if (!groups.size) el.append(make('p', { class: 'dim small', text: t('The engine’s tools stand here once the part is open.') }))
}

/** The tool open now is lit; while the part is rebuilt the tools wait. */
function sync() {
  const now = openNow()
  for (const b of document.querySelectorAll('#st-tools [data-command]')) {
    const c = commandOf(b.dataset.command)
    b.setAttribute('aria-pressed', String(now?.id === b.dataset.command || (c?.action === 'select' && (!now || /^mesh-/.test(now.id)) && !held.done && held.tool === c.do)))
    b.disabled = session.busy || !session.state || Boolean(session.ended)
    // One that works on a body, while there is none: it opens and says so, and says so here before it is pressed.
    const wants = c && wantsBody(c)
    b.classList.toggle('st-nobody', Boolean(wants))
    if (c) b.title = [withKey(t(c.tip ?? c.label), c.id), wants].filter(Boolean).join(' ')
  }
  for (const b of document.querySelectorAll('#st-tools.all > button')) b.disabled = session.busy || !session.state || Boolean(session.ended)
}

function draw() {
  drawTabs()
  drawTools()
  sync()
}

export function initRibbon() {
  if (!tabs().some((x) => x.id === tab)) tab = 'main'
  $('#st-tabs').addEventListener('keydown', (e) => {
    const ids = tabs().map((x) => x.id)
    const i = ids.indexOf(tab)
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ids.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    pickTab(ids[(to + ids.length) % ids.length], true)
  })
  draw()
  new ResizeObserver(() => fitGroups($('#st-tools'))).observe($('#st-tools'))
  emit('tab', tab)
  on('opened', () => emit('tab', tab))
  on('regions', sync)
  on('keys', draw)
  on('tool', sync)
  for (const what of ['busy', 'ended', 'state']) {
    on(what, () => {
      // The engine's list came, or is another's: which tools there are is asked again.
      const key = `${session.tools.length}/${session.kinds.length}`
      if (key !== drawn) {
        drawn = key
        draw()
      } else sync()
    })
  }
}
