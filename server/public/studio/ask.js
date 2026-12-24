// SPDX-License-Identifier: AGPL-3.0-only
// "Ask for a change" in Studio's head (STUDIO.md W61): what the person wants,
// in their own words, made by the AI model on the part as it stands here
// (server studioask.js). What it does comes in as it is done, each step in
// History and in the view with the fit after it, to edit or undo like any
// other; "Update the part" keeps it, as it keeps the rest. Before the first
// call of a session the person says yes to the model and what it costs.

import { num, usd } from '../format.js'
import { t, tn } from '../i18n.js'
import { ask, fail, notify } from '../ui.js'
import { api } from './api.js'
import { asked, emit, on, session, toolDef } from './session.js'
import { $, make } from './shell-ui.js'
import { sketching } from './sketch-edit.js'
import { closeTool, openNow } from './toolbox.js'
import { picked, setPicked } from './view.js'

/** How often what the model does is asked for while it works, ms. */
const LOOK_MS = 700

/** The service's last word (GET studio/ask), or null: not asked yet. */
let now = null

// ---- what is said

/** What the person agrees to before the model is first called: which model, what it reads, what it costs. */
export function question(v) {
  const cost = v.local
    ? t('It runs on this computer: nothing leaves it, and there is nothing to pay.')
    : [
        t('What it reads of the part goes to its provider: sizes, reports, pictures of it and file names. Each change costs money, on your account there.'),
        v.cost === 'none' ? t('What a call of this model costs is not known here, so no spend limit can stop it.') : v.limit > 0 ? t('It stops at {limit} a change, the limit in Settings.', { limit: usd(v.limit) }) : t('No spend limit is set in Settings.'),
      ].join(' ')
  return [t('Let {model} work on the part here?', { model: v.model }), cost, t('Each thing it does is a step you can edit or undo, and nothing is kept until you press Update the part. You are asked once each time a part is opened.')].join('\n\n')
}

/** How a request ended, in a sentence; '' while it runs. */
export function ending(run) {
  const kept = run.steps.length ? t('What it did up to then stays: undo it, or go on from it.') : t('It had changed nothing.')
  switch (run.status) {
    case 'running':
      return ''
    case 'done':
      return run.said || t('Done.')
    case 'not_done':
      return `${t('It could not make the change as asked.')} ${run.said}`.trim()
    case 'stopped':
      return `${t('Stopped.')} ${kept}`
    case 'spend':
      return `${t('Stopped at the spend limit of {limit} a change, set in Settings.', { limit: usd(run.limit) })} ${kept}`
    case 'tokens':
      return `${t('Stopped at the token limit set in Settings.')} ${kept}`
    case 'turns':
      return `${t('It used the turns a change may take without finishing.')} ${kept}`
    default:
      return `${t('It ended with an error: {why}', { why: run.error ?? '?' })} ${kept}`
  }
}

/** What the person has picked, for the model to know what "this" is; '' for nothing. The model reads it, not the person: no t(). */
export function about(p, features) {
  if (!p) return ''
  const at = (v) => (v ? ` at (${v.map((n) => Number(n).toFixed(2)).join(', ')}) mm` : '')
  const f = features.find((x) => x.id === (p.type === 'face' ? p.by : p.id))
  const named = f && `feature ${f.id} "${f.name}"`
  if (p.type === 'face') return `a face${at(p.at)}${named ? `, made by ${named}` : ''}`
  if (p.type === 'edge') return `an edge${at(p.near)}`
  if (p.type === 'point') return `a point${at(p.point)}`
  if (p.type === 'element') return `the element ${p.id}${p.name ? ` "${p.name}"` : ''}`
  if (p.type === 'body') return `the body ${p.id}`
  return named ?? ''
}

/** Why nothing can be asked, or null. */
function whyNot(v) {
  if (!v) return t('Asking…')
  if (v.on) return v.refused
  if (v.why === 'external') return t('The AI model is set to your own agent. To ask here, choose a model the app can call, in the main window under Settings › AI model.')
  return v.problem ?? t('Asking for a change needs an AI model. Set one up in the main window, under Settings › AI model.')
}

// ---- the box

const box = () => $('#st-ask-box')

function stepRow(x) {
  const fit = x.undone ? t('undone') : x.solid === false ? t('no solid body') : x.fit ? t('{n} % within ±{T} mm', { n: num(x.fit.withinT, 1), T: num(session.T) }) : ''
  const there = x.features.find((id) => session.state?.features.some((f) => f.id === id))
  const words = [make('span', { class: 'st-name', text: x.line }), make('span', { class: 'st-state', text: fit })]
  return make('li', {}, there === undefined ? make('span', { class: 'st-row' }, ...words) : make('button', { class: 'st-row', title: t('Show it in History and in the view'), click: () => setPicked({ type: session.state.features.find((f) => f.id === there).kind === 'sketch' ? 'sketch' : 'feature', id: there }) }, ...words))
}

function runCard(run) {
  const fits = run.status !== 'running' && run.steps.length && run.before && run.fit ? t('{before} % → {after} % within ±{T} mm', { before: num(run.before.withinT, 1), after: num(run.fit.withinT, 1), T: num(session.T) }) : ''
  const spent = [run.cost > 0 ? (run.costKnown ? usd(run.cost) : t('at least ${cost}', { cost: num(run.cost, 2) })) : '', run.turns ? tn(run.turns, '{n} model turn', '{n} model turns') : ''].filter(Boolean).join(' · ')
  const doing = run.status !== 'running' ? null : make('p', { class: 'st-ask-doing small', role: 'status' }, make('span', { class: 'st-spin', 'aria-hidden': 'true' }), make('span', { text: run.doing ? (toolDef(run.doing)?.title ?? run.doing) : t('Thinking…') }))
  return make(
    'article',
    { class: `st-ask-run ${run.status}` },
    make('p', { class: 'st-ask-said', text: `“${run.text}”` }),
    run.steps.length ? make('ol', { class: 'st-list' }, ...run.steps.map(stepRow)) : null,
    doing,
    run.status === 'running' ? null : make('p', { class: ['done', 'stopped'].includes(run.status) ? 'small' : 'small st-ask-short', text: ending(run) }),
    run.assumptions.length ? make('ul', { class: 'small' }, ...run.assumptions.map((x) => make('li', { text: t('Assumed: {what}', { what: x }) }))) : null,
    fits || spent ? make('p', { class: 'dim small', text: [fits, spent].filter(Boolean).join(' · ') }) : null,
  )
}

function draw() {
  const why = whyNot(now)
  const held = session.busy || Boolean(session.ended) || !session.state
  $('#st-ask').disabled = !session.state || Boolean(session.ended)
  $('#st-ask').setAttribute('aria-expanded', String(!box().hidden))
  if (box().hidden) return
  $('#st-ask-form').hidden = Boolean(why)
  $('#st-ask-why').hidden = !why
  $('#st-ask-why').textContent = why ?? ''
  $('#st-ask-text').disabled = Boolean(now?.running)
  $('#st-ask-go').disabled = held || !$('#st-ask-text').value.trim()
  $('#st-ask-model').textContent = !now?.on ? '' : [now.model, now.local ? t('on this computer') : now.cost !== 'none' && now.limit > 0 ? t('at most {limit} a change', { limit: usd(now.limit) }) : ''].filter(Boolean).join(' · ')
  $('#st-ask-runs').replaceChildren(...[...(now?.runs ?? [])].reverse().map(runCard))
}

function take(v) {
  now = v
  const was = [...session.byAi].join()
  session.byAi = new Set(v.runs.flatMap((r) => r.steps.flatMap((x) => (x.undone ? [] : x.features))))
  if ([...session.byAi].join() !== was) emit('ai')
  draw()
}

const look = async () => {
  const v = await api(`studio/ask?seq=${session.state?.seq ?? ''}`)
  take(v)
  return v
}
/** The service asked again, a refusal left alone: what needs its answer asks for itself. */
const freshen = () => look().catch(() => {})

function show(open) {
  box().hidden = !open
  draw()
  if (!open) return $('#st-ask').focus()
  freshen().then(() => box().hidden || $('#st-ask-form').hidden || $('#st-ask-text').focus())
}

// ---- asking

/** Followed until it is done: what it does taken in and shown as it comes. */
const follow = (begin) =>
  asked(async ({ taken, shown }) => {
    let v = await begin()
    take(v)
    for (;;) {
      if (v.state && v.state.seq !== session.state.seq) taken(v.state)
      if (session.ended) return null
      // Not where the model is behind the part's back again: only a shape the service has made is asked for.
      if (v.shape !== null && v.shape !== session.shape?.seq) await shown()
      if (!v.running) break
      await new Promise((r) => setTimeout(r, LOOK_MS))
      v = await look()
    }
    // As it was left: a step stopped or refused may have changed it without a shape made of it.
    await shown()
    draw()
    return v.runs.at(-1) ?? null
  })

async function followed(begin) {
  try {
    const run = await follow(begin)
    if (run && box().hidden) notify(ending(run), { bad: ['error', 'not_done'].includes(run.status), ms: 12000 })
  } catch (err) {
    // The end of the session has a page of its own.
    if (err.code !== 'ended') fail(err)
    await freshen()
  }
}

async function go() {
  const text = $('#st-ask-text').value.trim()
  if (!text || session.busy || session.ended) return
  if (sketching()) return notify(t('A sketch is open: press Done or Cancel there first.'))
  // Settings may have changed in the main window since.
  if (!(await look().catch((err) => (err.code === 'ended' ? null : fail(err)))) || whyNot(now)) return
  const tool = openNow()
  if (tool && !tool.done && !(await ask(t('“{name}” is still open. Ask without it?', { name: tool.title }), { ok: t('Ask without it') }))) return
  const first = !now.agreed
  if (first && !(await ask(question(now), { ok: t('Ask the model'), safe: true }))) return
  const what = about(picked(), session.state?.features ?? [])
  await closeTool()
  if (session.busy || session.ended) return
  await followed(async () => {
    const v = await api('studio/ask', { body: { text, about: what, ...(first ? { agreed: true } : {}) } })
    $('#st-ask-text').value = ''
    return v
  })
}

/** The session open: what was asked in it before, and a request still under way followed again (the window was loaded anew). */
export async function askOpened() {
  now = null
  session.byAi = new Set()
  const v = await look().catch(() => null)
  if (v?.running && !session.busy) await followed(async () => v)
}

export function initAsk() {
  $('#st-ask').onclick = () => show(box().hidden)
  $('#st-ask-close').onclick = () => show(false)
  $('#st-ask-text').addEventListener('input', draw)
  $('#st-ask-go').onclick = go
  box().addEventListener('keydown', (e) => {
    if (e.key === 'Escape') show(false)
    else if (e.key === 'Enter' && e.target === $('#st-ask-text') && (e.ctrlKey || e.metaKey)) go()
    else return
    e.preventDefault()
  })
  // Back from the main window, where a model may have been set up.
  addEventListener('focus', () => box().hidden || now?.running || !session.state || session.ended || freshen())
  for (const what of ['state', 'busy', 'ended']) on(what, draw)
  // One of its steps undone, or made again, by the person.
  on('state', () => now?.runs.length && !now.running && !session.ended && freshen())
}
