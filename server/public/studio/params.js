// SPDX-License-Identifier: AGPL-3.0-only
// The part's parameters (STUDIO.md W29): name, expression, value, and what
// reads each. An expression is changed where it stands; the part follows. What
// the engine refuses is said under the row, in its words.

import { num } from '../format.js'
import { t } from '../i18n.js'
import { inches, len, saySizes, unitWord } from '../lengths.js'
import { ask } from '../ui.js'
import { focusBy } from '../windows.js'
import { plainly } from './plaintext.js'
import { on, session } from './session.js'
import { run } from './shell-act.js'
import { make, picture, popMenu } from './shell-ui.js'
import { waitingFor } from './waiting.js'

let box = null
/** What was refused last: { id (0 for the row that adds), text, typed, seq (the part's state it was refused at) }. */
let refused = null
/** A name and an expression typed to be added, kept over a redraw. */
let fresh = { name: '', expression: '' }

const waiting = () => (session.busy ? t('The part is still being rebuilt: wait for it, or press Stop.') : null)

async function set(p, expression) {
  if (!expression || expression === (waitingFor({ parameter: p.id })?.value ?? p.expression)) {
    refused = null
    return draw()
  }
  const r = await run('reverse_parameter_set', { parameter: p.id, expression }, { quiet: true })
  refused = r && !r.ok ? { id: p.id, text: plainly(r.error), typed: expression, seq: session.state?.seq } : null
  draw()
}

async function add() {
  const [name, expression] = [fresh.name.trim(), fresh.expression.trim()]
  if (!name || !expression) {
    refused = { id: 0, text: t('Give it a name and a value.'), seq: session.state?.seq }
    return draw()
  }
  const r = await run('reverse_parameter_add', { name, expression }, { quiet: true })
  refused = r && !r.ok ? { id: 0, text: plainly(r.error), seq: session.state?.seq } : null
  if (r?.ok) fresh = { name: '', expression: '' }
  draw()
}

async function rename(p) {
  const name = (await ask(t('Another name for {name}:', { name: p.name }), { input: p.name, ok: t('Rename') }))?.trim()
  if (name && name !== p.name) await run('reverse_parameter_rename', { parameter: p.id, name })
}

const usersOf = (p) => (p.usedBy ?? []).map((u) => u.feature ?? u.parameter ?? u.name).filter(Boolean)

function menu(p, at) {
  const off = waiting()
  popMenu(at, [
    { label: t('Rename'), icon: 'rename', run: () => rename(p), off },
    { label: t('Remove'), icon: 'delete', danger: true, run: () => run('reverse_parameter_remove', { parameter: p.id }), off },
  ], { label: p.name })
}

const said = (id) => (refused?.id === id ? make('p', { class: 'st-refused', role: 'alert', text: saySizes(refused.text) }) : null)

function row(p) {
  const users = usersOf(p)
  const field = make('input', { type: 'text', spellcheck: 'false', 'aria-label': t('Expression of {name}', { name: p.name }), 'aria-invalid': refused?.id === p.id ? 'true' : null, 'data-key': `p${p.id}`, ...(p.unit === 'mm' ? { 'data-mm': '', 'data-said': '', title: inches() ? t('In inches: 0.25, 1/4 or 6.35 mm. A number inside a formula is in millimetres.') : null } : {}) })
  const wait = waitingFor({ parameter: p.id })?.value
  field.value = refused?.id === p.id ? refused.typed : (wait ?? p.expression)
  field.disabled = session.busy
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') field.blur()
    else if (e.key === 'Escape') {
      e.stopPropagation()
      field.value = p.expression
      field.blur()
    }
  })
  field.addEventListener('change', () => set(p, field.value.trim()))
  field.addEventListener('blur', () => refused?.id === p.id && field.value === p.expression && set(p, p.expression))
  const more = make('button', { class: 'ghost st-more', 'aria-haspopup': 'menu', title: t('More'), 'aria-label': t('What to do with {name}', { name: p.name }) }, picture('more'))
  more.onclick = () => menu(p, more)
  const value = wait !== undefined ? t('waits') : `${p.unit === 'mm' ? len(p.value) : num(p.value)}${p.unit ? ` ${unitWord(p.unit)}` : ''}`
  return make(
    'li',
    { class: 'st-param' },
    make('span', { class: 'st-pname', text: p.name, title: [p.name, p.comment].filter(Boolean).join(' — ') }),
    field,
    make('span', { class: 'st-pvalue', text: value, title: value }),
    more,
    make('span', { class: 'st-pused dim', text: users.length ? t('used by {features}', { features: users.join(', ') }) : t('not used'), title: users.join(', ') }),
    said(p.id),
  )
}

function adding() {
  const field = (key, placeholder, label) => {
    const f = make('input', { type: 'text', spellcheck: 'false', placeholder, 'aria-label': label, 'data-key': `new-${key}` })
    f.value = fresh[key]
    f.oninput = () => (fresh[key] = f.value)
    f.addEventListener('keydown', (e) => e.key === 'Enter' && add())
    return f
  }
  // In inches a plain number is a length in them, as in the rows above; a formula is the engine's, in mm.
  const value = field('expression', inches() ? t('0.5 in, or 2 * width') : t('12 mm, or 2 * width'), t('Its value or expression'))
  if (inches()) value.dataset.mm = ''
  const b = make('button', { class: 'small', title: t('Add a parameter'), 'aria-label': t('Add a parameter'), disabled: session.busy }, picture('plus'))
  b.onclick = add
  return make('li', { class: 'st-param st-padd' }, field('name', t('new name'), t('The new parameter’s name')), value, b, said(0))
}

function draw() {
  if (!box) return
  const held = focusBy(box)
  const key = box.contains(held) ? held.dataset.key : null
  const list = session.state?.parameters ?? []
  // One being typed in, while something else brought the state up to date: left as it is until it is done with.
  const typed = key?.startsWith('p') && list.find((p) => `p${p.id}` === key)
  if (typed && !session.busy && held.value !== typed.expression && refused?.id !== typed.id) return
  box.replaceChildren(...list.map(row), adding())
  if (key) box.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true })
}

export function initParams(el) {
  box = el
  on('state', () => {
    // The part went on (a change, an undo): the refusal is of a state left behind.
    if (refused && refused.seq !== session.state?.seq) refused = null
    draw()
  })
  on('busy', () => {
    for (const x of box.querySelectorAll('input[data-key^="p"], button.small')) x.disabled = session.busy
  })
}
