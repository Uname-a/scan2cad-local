// SPDX-License-Identifier: AGPL-3.0-only
// What a STEP is to hold, chosen (PARITY.md X39): which bodies, solids or
// their surfaces alone, AP214 or AP242, names, colours, the unit, and in which
// coordinate system (X8). One form for
// More files in the main window (app/stepfile.js) and for Studio's box
// (studio/stepbox.js); the service makes the file (server stepchosen.js).

import { t } from './i18n.js'

let made = 0
function el(tag, props = {}, ...inside) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v
    else if (k in e) e[k] = v
    else e.setAttribute(k, v)
  }
  e.append(...inside.filter(Boolean))
  return e
}

/** Studio's bodies that a STEP can hold, and those left: the engine writes no surface but a patch network's. */
export function writable({ bodies = [], features = [] }) {
  const networks = new Set(features.filter((f) => f.kind === 'network').map((f) => f.id))
  const can = (b) => b.solid || networks.has(Math.floor(b.id))
  return { taken: bodies.filter(can), left: bodies.filter((b) => !can(b)) }
}

/** What the choices ask of the service: bodies null where all are taken. ticks: [{ key, on }]. */
export function choiceOf(ticks, { what, schema, units, names, colours, system = '' }) {
  const some = ticks.filter((x) => x.on).map((x) => x.key)
  return { bodies: some.length === ticks.length ? null : some, what, schema, units, names, colours, ...(system ? { system } : {}) }
}

/**
 * The form: bodies [{ key, name, colour, off (not taken at first) }], schema the one Settings has, systems the names of those
 * it can be written in beside the part's own (scanner: that is the scanner's), system the one chosen at first, changed() as anything is.
 * Returns { root, ready(): whether a body is taken, value(): what to ask for }.
 */
export function stepForm({ bodies, schema = 'AP214', systems = [], scanner = false, system = '', changed = () => {} }) {
  const id = `sf${++made}`
  const list = bodies.map((b) => ({ ...b, tick: el('input', { type: 'checkbox', checked: !b.off, onchange: changed }) }))
  const one = (name, words, options, value, title = '') => {
    const s = el('select', { id: `${id}-${name}`, title, onchange: changed }, ...options.map(([v, text]) => el('option', { value: v, text })))
    s.value = value
    return [s, el('div', { className: 'sf-line' }, el('label', { htmlFor: s.id, text: words }), s)]
  }
  const [what, whatLine] = one('what', t('Shape'), [['solids', t('Solids')], ['surfaces', t('Surfaces alone')]], 'solids', t('Surfaces alone: the skin of each body, for a program that is to cut or sew it further'))
  const [protocol, protocolLine] = one('schema', t('Standard'), [['AP214', 'AP214'], ['AP242', 'AP242']], schema === 'AP242' ? 'AP242' : 'AP214', t('AP214 is read by every CAD program; AP242 is the newer standard some ask for'))
  const [units, unitsLine] = one('units', t('Unit'), [['mm', t('Millimetres')], ['in', t('Inches')]], 'mm', t('A STEP says its unit, so it opens at its true size either way'))
  const [axes, axesLine] = one('system', t('Coordinate system'), [['', scanner ? t('The scanner’s, as its other files') : t('The part’s own')], ...systems.map((s) => [s, s === 'scanner' ? t('The scanner’s') : s])], system, t('Where its 0, 0, 0 lies and how its axes run. The part itself stays as it is.'))
  const tick = (words, title = '') => {
    const box = el('input', { type: 'checkbox', checked: true, onchange: changed })
    return [box, el('label', { className: 'sf-tick', title }, box, el('span', { text: words }))]
  }
  const [names, namesLine] = tick(t('The bodies’ names'), t('Without them each is Body 1, Body 2 …'))
  const [colours, coloursLine] = tick(t('Their colours'))
  const dot = (c) => {
    const d = el('i', { className: 'sf-dot' })
    d.style.background = c ?? 'transparent'
    return d
  }
  const root = el(
    'div',
    { className: 'step-form' },
    list.length > 1 ? el('fieldset', { className: 'sf-bodies' }, el('legend', { text: t('Bodies') }), ...list.map((b) => el('label', { className: 'sf-tick' }, b.tick, dot(b.colour), el('span', { text: b.name })))) : null,
    whatLine,
    protocolLine,
    unitsLine,
    systems.length ? axesLine : null,
    el('div', { className: 'sf-ticks' }, namesLine, coloursLine),
    el('p', { className: 'dim small', text: t('IGES and Parasolid files are not written: a STEP carries the same shape to any CAD program.') }),
  )
  return {
    root,
    /** The standard Settings asks for, where it is known only later. */
    setSchema: (v) => (protocol.value = v === 'AP242' ? v : 'AP214'),
    ready: () => list.some((b) => b.tick.checked),
    value: () => choiceOf(list.map((b) => ({ key: b.key, on: b.tick.checked })), { what: what.value, schema: protocol.value, units: units.value, system: axes.value, names: names.checked, colours: colours.checked }),
  }
}

/** The file made of a choice, saved as a download is: its name. url: the service's route. */
export async function saveStep(url, choice) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(choice) })
  if (!r.ok) {
    const b = await r.json().catch(() => null)
    throw Object.assign(new Error(b?.error ?? t('It could not be saved.')), { status: r.status, code: b?.code ?? null })
  }
  const name = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('Content-Disposition') ?? '')?.[1]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await r.blob())
  a.download = name ? decodeURIComponent(name) : 'part.step'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  return a.download
}
