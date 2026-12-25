// SPDX-License-Identifier: AGPL-3.0-only
// The box of a part's variants (PARITY.md X33): its parameters as a table, a
// column a variant, a field left empty as in the part. "Make the files" builds
// one after the other on the part open here, each written out under its name,
// and leaves the part as it was (src/variants.js).

import { t, tn } from '../i18n.js'
import { inches, len, saySizes, unitWord, volumeNum } from '../lengths.js'
import { api, jobId } from './api.js'
import { buildVariant, session } from './session.js'
import { make, picture } from './shell-ui.js'
import { plainly } from './tool-run.js'

const at = `/api/jobs/${encodeURIComponent(jobId)}/studio/variants`
const linkTo = (file, text, more = {}) => make('a', { href: `${at}/files/${encodeURIComponent(file)}`, download: file, text, ...more })

/** The names given twice or left empty, which no two files may have: the columns at fault. */
export function namesAtFault(variants) {
  const key = (v) => v.name.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}-]+/gu, '_')
  const all = variants.map(key)
  return variants.map((v, i) => i).filter((i) => !variants[i].name.trim() || all.indexOf(all[i]) !== i)
}

/** toolbox.js OWN. */
export function variantsForm(el, host) {
  let variants = []
  let files = []
  /** What came of each when it was last made here: { files, volume, size } or { error }, by the variant itself. */
  const came = new Map()
  let gone = false
  let running = false
  let halt = false

  const table = make('table', { class: 'va-table' })
  const said = make('p', { class: 'cut-said', role: 'status' })
  const stl = make('input', { type: 'checkbox', id: 'va-stl' })
  const more = make('button', { class: 'small', id: 'va-add', click: () => add() }, picture('plus', 14), make('span', { text: t('Add a variant') }))
  const go = make('button', { class: 'small primary', id: 'va-make', text: t('Make the files'), click: () => (running ? ((halt = true), draw()) : build()) })
  const zip = make('a', { class: 'va-zip', href: `${at}/zip`, download: '' })
  el.append(
    make('div', { class: 'cut-form hl-form va-form' },
      make('div', { class: 'va-scroll' }, table),
      make('div', { class: 'cut-line' }, more, go),
      make('div', { class: 'cut-line' }, make('label', { class: 'check', for: 'va-stl' }, stl, make('span', { text: t('An STL of each too') }))),
      said, zip))

  const parameters = () => session.state.parameters
  const keep = () => api('studio/variants', { body: { variants: variants.filter((v) => v.name.trim()) } }).catch((err) => !gone && host.say(err.message, { bad: true }))
  function add() {
    variants.push({ name: '', values: {} })
    draw()
    table.querySelector(`[data-name="${variants.length - 1}"]`)?.focus()
  }
  function cell(v, i, p) {
    const f = make('input', { type: 'text', spellcheck: 'false', 'aria-label': t('{name} in {variant}', { name: p.name, variant: v.name || t('variant {n}', { n: i + 1 }) }), ...(p.unit === 'mm' ? { 'data-mm': '', 'data-said': '' } : {}) })
    f.value = v.values[p.name] ?? ''
    f.placeholder = t('as it is')
    f.disabled = running
    f.onchange = () => {
      const x = f.value.trim()
      if (x) v.values[p.name] = x
      else delete v.values[p.name]
      came.delete(v)
      keep()
      draw()
    }
    return make('td', {}, f)
  }
  function result(v) {
    const r = came.get(v)
    if (!r) return make('td', { class: 'dim', text: '–' })
    if (r.error) return make('td', { class: 'va-bad', role: 'alert', text: saySizes(plainly(r.error)) })
    const size = r.size ? `${r.size.map((x) => len(x, 1)).join(' × ')} ${unitWord()}` : ''
    return make('td', {}, make('span', { class: 'dim', text: [size, `${volumeNum(r.volume, 0)} ${unitWord('mm³')}`].filter(Boolean).join(', ') }), ...r.files.map((f) => linkTo(f, f.split('.').at(-1).toUpperCase())))
  }
  function draw() {
    if (gone) return
    const list = parameters()
    const bad = new Set(namesAtFault(variants))
    const head = variants.map((v, i) => {
      const name = make('input', { type: 'text', 'data-name': String(i), placeholder: t('Name'), 'aria-label': t('Name of variant {n}', { n: i + 1 }), 'aria-invalid': bad.has(i) && v.name ? 'true' : null })
      name.value = v.name
      name.disabled = running
      name.onchange = () => ((v.name = name.value.trim()), came.delete(v), keep(), draw())
      const off = make('button', { class: 'small ghost', 'aria-label': t('Take {name} away', { name: v.name || t('variant {n}', { n: i + 1 }) }), title: t('Take this variant away'), disabled: running, text: '×', click: () => (variants.splice(i, 1), keep(), draw()) })
      return make('th', { scope: 'col' }, make('div', { class: 'va-name' }, name, off))
    })
    table.replaceChildren(
      make('thead', {}, make('tr', {}, make('th', { scope: 'col', text: t('Parameter') }), make('th', { scope: 'col', text: t('In the part') }), ...head)),
      make('tbody', {}, ...list.map((p) => make('tr', {}, make('th', { scope: 'row', text: p.name, title: p.comment ?? null }), make('td', { class: 'dim', text: p.unit === 'mm' && inches() ? `${len(p.value)} ${unitWord()}` : p.expression }), ...variants.map((v, i) => cell(v, i, p))))),
      ...(came.size ? [make('tfoot', {}, make('tr', {}, make('th', { scope: 'row', colspan: '2', text: t('What came of it') }), ...variants.map(result)))] : []),
    )
    more.disabled = running || !list.length
    go.disabled = running ? halt : !variants.length || bad.size > 0
    go.textContent = running ? t('Stop after this one') : t('Make the files')
    if (!running) said.textContent = !list.length ? t('The part has no parameters yet. Give it some in Objects, under Parameters, and use their names in its sizes.') : !variants.length ? t('Each variant gets a column of its own: what is left empty in it stays as in the part.') : bad.size ? t('Each variant needs a name of its own: its file is called by it.') : ''
    const made = variants.flatMap((v) => came.get(v)?.files ?? [])
    const list2 = made.length ? made : files.map((f) => f.file)
    zip.hidden = running || !list2.length
    zip.href = `${at}/zip${made.length ? `?${made.map((f) => `file=${encodeURIComponent(f)}`).join('&')}` : ''}`
    zip.textContent = made.length ? tn(made.length, 'Save the file in a zip', 'Save the {n} files in one zip') : tn(list2.length, 'Save the file made before, in a zip', 'Save the {n} files made before, in one zip')
    host.sync()
  }

  async function build() {
    host.say('')
    ;[running, halt] = [true, false]
    came.clear()
    draw()
    let stopped = false
    try {
      for (const [i, v] of variants.entries()) {
        if (halt || gone) break
        said.textContent = t('Building {name}, {i} of {n}…', { name: v.name, i: i + 1, n: variants.length })
        came.set(v, await buildVariant({ name: v.name, values: v.values, stl: stl.checked }))
        draw()
      }
    } catch (err) {
      stopped = err.code === 'stopped'
      if (!gone && !stopped) host.say(err.message, { bad: true })
    }
    running = false
    if (gone) return
    draw()
    const bad = [...came.values()].filter((r) => r.error).length
    if (stopped || halt) said.textContent = t('Stopped. The part is as it was.')
    else if (bad) said.textContent = tn(bad, 'One variant was not built: its reason stands under it. The part is as it was.', '{n} variants were not built: the reasons stand under them. The part is as it was.')
    else if (came.size) said.textContent = tn(came.size, 'Made, and the part is as it was.', 'All {n} are made, and the part is as it was.')
  }

  api('studio/variants').then((r) => {
    if (gone) return
    variants = r.variants
    files = r.files
    draw()
  }).catch((err) => !gone && host.say(err.message, { bad: true }))
  draw()
  return {
    ready: () => !running,
    enter: () => {},
    focus: () => (variants.length ? go : more).focus(),
    make: async () => ({ ok: true, json: null }),
    dispose() {
      gone = true
      halt = true
    },
  }
}
