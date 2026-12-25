// SPDX-License-Identifier: AGPL-3.0-only
// What Studio's window says of the part as it goes (STUDIO.md W25): the line at
// the foot (the fit against the scan before and after, what is picked, the
// engine), the tag over the view, "Rebuilding…" in the head, and the features
// that do not build, named over the view.

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { areaNum, inches, len, lenText, saySizes, tu, unitWord, volumeNum } from '../lengths.js'
import { tell } from '../say.js'
import { severalOf } from './context.js'
import { featureOf, stateWord } from './history.js'
import { chosenLine, kindOf, nameOf, regionOf, sizeOf } from './regions.js'
import { on, refreshShape, session, stop, undo } from './session.js'
import { longText } from './longtext.js'
import { folded, plainly } from './plaintext.js'
import { step } from './shell-act.js'
import { $, faceWord, kindWord, make, shapeWord } from './shell-ui.js'
import { editFeature, saysFailed, showPlaces } from './toolbox.js'
import { facesOf, picked, viewer } from './view.js'

function fitLine() {
  const el = $('#st-fit')
  const now = session.shape?.fit
  const T = len(session.T)
  if (!session.shape) return el.replaceChildren()
  if (!now) {
    el.title = ''
    return el.replaceChildren(make('span', { text: session.state?.byHand ? t('Fit not known until there is a body') : t('Not measured: there is no solid body.') }))
  }
  const was = session.fitWas
  const text = was && was.withinT !== now.withinT ? tu('{before} % → {after} % within ±{T} mm', { before: num(was.withinT, 1), after: num(now.withinT, 1), T }) : tu('{after} % within ±{T} mm', { after: num(now.withinT, 1), T })
  const { against } = session.shape
  // The part as opened was measured against the scan as opened: no figure to set beside one of the edited mesh.
  const opened = against === 'edited' ? null : session.shape.before
  el.replaceChildren(make('button', { class: 'st-fit', text, click: () => session.busy || showPlaces() }), opened ? make('span', { class: 'dim', text: ` · ${t('as opened {n} %', { n: num(opened.withinT, 1) })}` }) : '', against ? make('span', { class: 'dim', text: ` · ${against === 'edited' ? t('against the edited mesh') : t('against the scan as opened')}` }) : '')
  el.title = [now.rms === null ? '' : tu('Typical distance between the part and the scan: {rms} mm', { rms: len(now.rms, 3) }), t('Click for the worst places.')].filter(Boolean).join('\n')
}

/** What is picked and its numbers, in a line. */
function pickedLine() {
  const p = picked()
  if (!p) return chosenLine()
  if (p.type === 'region') {
    const r = regionOf(p.id)
    return [chosenLine(), p.ids.length > 1 ? tn(p.ids.length, '{n} region picked', '{n} regions picked') : r ? [nameOf(r), kindOf(r), sizeOf(r)].filter(Boolean).join(' · ') : ''].filter(Boolean).join(' · ')
  }
  if (p.items) {
    const area = p.type === 'face' ? p.items.reduce((s, x) => s + (viewer()?.faces()[x.face]?.area ?? 0), 0) : 0
    return [severalOf(p), area ? tu('{n} mm²', { n: areaNum(area, area < 10 ? 2 : 0) }) : ''].filter(Boolean).join(' · ')
  }
  if (p.type === 'face') {
    const f = viewer()?.faces()[p.face]
    if (!f) return t('A place on the part')
    const by = p.by ? featureOf(p.by) : null
    return [t('Face'), faceWord(f.kind), tu('{n} mm²', { n: areaNum(f.area, f.area < 10 ? 2 : 0) }), by ? t('made by {feature}', { feature: by.name }) : t('which feature made it is not known')].join(' · ')
  }
  if (p.type === 'edge') {
    const names = (p.faces ?? []).map((i) => faceWord(viewer()?.faces()[i]?.kind))
    if (p.open !== undefined) return t('Open edge of {name}', { name: session.state.bodies.find((x) => x.id === p.open)?.name ?? t('a surface') })
    return [t('Edge'), names.length === 2 ? t('between {a} and {b}', { a: names[0], b: names[1] }) : ''].filter(Boolean).join(' · ')
  }
  if (p.type === 'element') {
    const e = session.state.elements.find((x) => x.id === p.id)
    return [e?.name ?? p.name, shapeWord(e?.kind), e?.fit?.radius ? `Ø ${lenText(2 * e.fit.radius, 3)}` : '', e?.fit?.formError ? tu('the scan strays {n} mm from it', { n: len(e.fit.formError, 3) }) : ''].filter(Boolean).join(' · ')
  }
  if (p.type === 'body') {
    const b = session.state.bodies.find((x) => x.id === p.id)
    if (!b) return ''
    return [b.name, tu('{n} mm³', { n: volumeNum(b.volume, 1) }), tn(b.faces, '{n} face', '{n} faces'), b.bounds?.size ? `${b.bounds.size.map((v) => len(v, 2)).join(' × ')} ${unitWord()}` : ''].filter(Boolean).join(' · ')
  }
  const f = featureOf(p.id)
  if (!f) return ''
  const n = ['sketch', 'curve'].includes(f.kind) ? 0 : facesOf(f.id).length
  return [f.name, kindWord(f.kind), f.value !== undefined ? `${f.unit === 'mm' ? len(f.value) : num(f.value)} ${unitWord(f.unit ?? '')}`.trim() : '', f.plane && f.kind === 'sketch' ? t('on {plane}', { plane: f.plane }) : '', n ? tn(n, '{n} face', '{n} faces') : '', stateWord(f)].filter(Boolean).join(' · ')
}
function sayPicked() {
  const line = pickedLine()
  $('#st-picked').textContent = line
  const f = featureOf(picked()?.id)
  // Why it does not build is said in the tool's box or over the view: here only that it does not, the reason on resting on it.
  $('#st-picked').title = f?.status === 'failed' && f.message ? `${line}: ${saySizes(folded(plainly(f.message)).head)}` : line
  $('#st-picked').classList.toggle('bad', ['feature', 'sketch'].includes(picked()?.type) && f?.status === 'failed')
}

function tag() {
  const el = $('#st-tag')
  const s = session.state
  if (!s) return (el.hidden = true)
  el.hidden = false
  const solid = s.bodies.filter((b) => b.solid).length
  // The last shape says whether there is a whole solid; before the first, the state does.
  const none = session.shape ? !session.shape.solid : !solid
  const rolled = s.rollback && s.rollback.at < s.rollback.of
  const never = none && !viewer()?.has().model
  el.textContent = never ? t('No body yet: the view shows the scan') : none ? t('No solid body: the view shows the last one there was') : [solid === 1 ? t('Solid body') : tn(solid, '{n} solid body', '{n} solid bodies'), rolled ? t('rolled back to step {n} of {of}', { n: s.rollback.at, of: s.rollback.of }) : ''].filter(Boolean).join(' · ')
  el.className = `st-tag ${never ? '' : none ? 'bad' : rolled ? 'warn' : 'ok'}`
}

/** What the head says is under way. */
const DOING = { open: () => t('Opening…'), keep: () => t('Saving the changes…'), undo: () => t('Undoing…'), redo: () => t('Redoing…'), reset: () => t('Going back…'), reference: () => t('Working with the reference…'), mesh: () => t('Editing the mesh…'), ask: () => (session.asker === 'waiting' ? t('Waiting for your AI agent…') : session.asker === 'agent' ? t('Your AI agent is at work…') : t('The AI model is at work…')) }
function busy() {
  $('#st-running').hidden = !session.busy
  $('#st-running-text').textContent = (DOING[session.doing] ?? (() => t('Rebuilding…')))()
  // Opening and keeping are not stopped half way.
  $('#st-stop').hidden = ['open', 'keep'].includes(session.doing)
  document.body.classList.toggle('st-busy', session.busy)
  const e = $('#st-engine')
  e.textContent = session.ended ? t('Closed') : session.busy ? t('Engine working') : session.reading ? t('Engine reading') : t('Engine ready')
}

/** The features that do not build, but for one the tool's box says itself. Put away by the person, they come back when another fails. */
let away = ''
/** What it says now: drawn again only where that changes, for each time is read out, and what was unfolded would close. */
let saying = ''
function banner() {
  const el = $('#st-banner')
  const failed = (session.state?.features ?? []).filter((f) => f.status === 'failed' && !saysFailed(f.id))
  const key = failed.map((f) => f.id).join()
  if (!key) away = ''
  const trouble = session.shapeError
  el.hidden = !trouble && (!key || key === away)
  const now = el.hidden ? '' : JSON.stringify([trouble, key !== away && failed.map((f) => [f.id, f.name, f.message]), session.state?.canUndo])
  if (now === saying) return
  saying = now
  if (el.hidden) return
  const button = (text, run, cls = 'small') => make('button', { class: cls, text, click: run })
  const rows = []
  if (trouble) rows.push(make('div', { class: 'st-trouble' }, make('span', { text: t('The view is out of date: {why}', { why: trouble }) }), button(t('Bring it up to date'), () => refreshShape())))
  if (key && key !== away) {
    for (const f of failed.slice(0, 2)) rows.push(make('div', { class: 'st-trouble' }, make('span', {}, make('b', { text: t('{name} does not build.', { name: f.name }) }), ' ', ...longText(plainly(f.message))), button(t('Edit it'), () => session.busy || editFeature(f.id))))
    if (failed.length > 2) rows.push(make('div', { class: 'dim small', text: tn(failed.length - 2, 'and {n} more, red in History', 'and {n} more, red in History') }))
    rows.push(make('div', { class: 'st-acts' }, session.state.canUndo ? button(t('Undo'), () => session.busy || step(undo)) : null, button(t('Hide'), () => ((away = key), banner()), 'small ghost')))
  }
  el.replaceChildren(...rows)
}

export function initStatus() {
  if (inches()) {
    $('#st-unit').textContent = unitWord()
    $('#st-unit').title = t('Lengths are in inches. A number inside a formula is in millimetres.')
  }
  $('#st-stop').onclick = () => step(stop)
  const all = () => {
    fitLine()
    sayPicked()
    tag()
    banner()
  }
  on('state', all)
  on('shape', () => {
    all()
    // The part as it is after a change, said once it is known.
    tell($('#st-fit > :first-child')?.textContent)
  })
  for (const what of ['picked', 'regions']) on(what, sayPicked)
  for (const what of ['said', 'tool']) on(what, banner)
  on('busy', busy)
  on('ended', busy)
}
