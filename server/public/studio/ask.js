// SPDX-License-Identifier: AGPL-3.0-only
// "Ask for a change" in Studio's head (STUDIO.md W61): what the person wants,
// in their own words, made by the AI model on the part as it stands here
// (server studioask.js). What it does comes in as it is done, each step in
// History and in the view with the fit after it, to edit or undo like any
// other; "Update the part" keeps it, as it keeps the rest. Before the first
// call of a session the person says yes to the model and what it costs.
//
// Or their own AI agent does it, over the app's MCP server: they say yes each
// time, ask the agent in its own client to take the job up, and see its steps
// here as they see the model's. Stop takes the part back at any moment.

import { num, timeText, usd } from '../format.js'
import { pastePhotos, photoField, photoWords } from '../photos.js'
import { t, tn } from '../i18n.js'
import { inches, len, saySizes, tu } from '../lengths.js'
import { ask, fail, notify } from '../ui.js'
import { api, jobId } from './api.js'
import { asked, emit, on, session, toolDef } from './session.js'
import { $, make } from './shell-ui.js'
import { sketching } from './sketch-edit.js'
import { closeTool, openNow } from './toolbox.js'
import { picked, setPicked } from './view.js'

/** How often what the model does is asked for while it works, ms. */
const LOOK_MS = 700
/** The person's own agent without a call for this long: said, with the time it is left at. */
const QUIET_MS = 60 * 1000

/** The agents this app can open for the person (GET /api/agent openers, ROADMAP D10), read as their agent is waited for. */
let openers = []
async function readOpeners() {
  const got = await fetch('/api/agent').then((r) => r.json()).catch(() => null)
  openers = got?.openers ?? []
  draw()
}
/** One of them opened in a terminal window, the request for this part in it. */
async function openAgent(a) {
  const r = await fetch(`/api/agents/${a.id}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job: jobId }) }).catch((err) => ({ json: async () => ({ error: err.message }) }))
  if (!r.ok) fail(new Error((await r.json().catch(() => ({}))).error ?? '?'))
}

/** The service's last word (GET studio/ask), or null: not asked yet. */
let now = null
/** The photos of the change being asked for (../photos.js, ROADMAP.md A10). */
let photos = null

// ---- what is said

/** What the person agrees to before the model is first called: which model, what it reads, what it costs. */
export function question(v) {
  const cost = v.local
    ? t('It runs on this computer: nothing leaves it, and there is nothing to pay.')
    : [
        t('What it reads of the part goes to its provider: sizes, reports, pictures of it, file names and the photos you add. Each change costs money, on your account there.'),
        v.cost === 'none' ? t('What a call of this model costs is not known here, so no spend limit can stop it.') : v.limit > 0 ? t('It stops at {limit} a change, the limit in Settings.', { limit: usd(v.limit) }) : t('No spend limit is set in Settings.'),
      ].join(' ')
  return [t('Let {model} work on the part here?', { model: v.model }), cost, t('Each thing it does is a step you can edit or undo, and nothing is kept until you press Update the part. You are asked once each time a part is opened.')].join('\n\n')
}

/** What the person agrees to each time their own agent is lent the part: whose account it is on, what to ask it, how long it is waited for. */
export function agentQuestion(v) {
  return [
    t('Let your own AI agent make this change?'),
    t('It works in its own app, on your account there: this app counts no cost for it. It reads what it asks for of the part: sizes, reports, pictures of it, file names and the photos you add.'),
    `${t('Then ask it, in Claude Code, Claude Desktop or another MCP client connected to Scan2CAD Local: “Take up the job waiting in Scan2CAD Local.” Settings › AI model in the main window says how to connect it.')} ${tn(v.agentWaits.come, 'It has {n} minute to take it up.', 'It has {n} minutes to take it up.')}`,
    t('Each thing it does is a step you can edit or undo, your own changes wait while it works, and Stop takes the part back at any moment. Nothing is kept until you press Update the part.'),
  ].join('\n\n')
}

/** How a request ended, in a sentence; '' while it runs. waits: the minutes the person's own agent is waited for (the view's agentWaits). */
export function ending(run, waits = now?.agentWaits) {
  const kept = run.steps.length ? t('What it did up to then stays: undo it, or go on from it.') : t('It had changed nothing.')
  switch (run.status) {
    case 'running':
      return ''
    case 'done':
      return saySizes(run.said) || t('Done.')
    case 'not_done':
      return `${t('It could not make the change as asked.')} ${saySizes(run.said)}`.trim()
    case 'stopped':
      return `${t('Stopped.')} ${kept}`
    case 'never':
      return tn(waits?.come ?? 0, 'Your agent did not take it up in {n} minute: the part is yours again, and nothing was changed.', 'Your agent did not take it up in {n} minutes: the part is yours again, and nothing was changed.')
    case 'away':
      return `${tn(waits?.away ?? 0, 'Your agent did nothing for {n} minute: it was left, and the part is yours again.', 'Your agent did nothing for {n} minutes: it was left, and the part is yours again.')} ${kept}`
    case 'unwatched':
      return `${t('Stopped: Studio’s window was away, and your agent works here only while you can watch.')} ${kept}`
    case 'spend':
      return `${t('Stopped at the spend limit of {limit} a change, set in Settings.', { limit: usd(run.limit) })} ${kept}`
    case 'tokens':
      return `${t('Stopped at the token limit set in Settings.')} ${kept}`
    case 'turns':
      return `${t('It used the turns a change may take without finishing.')} ${kept}`
    default:
      return `${t('It ended with an error: {why}', { why: saySizes(run.error ?? '?') })} ${kept}`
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

/** Why the app's model cannot be asked, or null; '' where Settings name the person's own agent, which can. */
function whyNot(v) {
  if (!v) return t('Asking…')
  if (v.on) return v.refused
  if (v.why === 'external') return ''
  return v.problem ?? t('For the app to ask an AI model, set one up in the main window, under Settings › AI model.')
}

// ---- the box

const box = () => $('#st-ask-box')

function stepRow(x) {
  const fit = x.undone ? t('undone') : x.solid === false ? t('no solid body') : x.fit ? tu('{n} % within ±{T} mm', { n: num(x.fit.withinT, 1), T: len(session.T) }) : ''
  const there = x.features.find((id) => session.state?.features.some((f) => f.id === id))
  const words = [make('span', { class: 'st-name', text: saySizes(x.line) }), make('span', { class: 'st-state', text: fit })]
  return make('li', {}, there === undefined ? make('span', { class: 'st-row' }, ...words) : make('button', { class: 'st-row', title: t('Show it in History and in the view'), click: () => setPicked({ type: session.state.features.find((f) => f.id === there).kind === 'sketch' ? 'sketch' : 'feature', id: there }) }, ...words))
}

const clock = (iso) => timeText(iso, { hour: '2-digit', minute: '2-digit' })
/** What the person's own agent is at, or waited for; until when, once it has been quiet for a while. */
function agentAt(run, a) {
  if (!run.taken) return [t('Waiting for your agent. Ask it in its own app: “Take up the job waiting in Scan2CAD Local.”'), a?.until ? t('Not taken up by {time}, the part is yours again. Stop takes it back now.', { time: clock(a.until) }) : ''].filter(Boolean).join(' ')
  if (run.doing) return toolDef(run.doing)?.title ?? run.doing
  if (a?.lastCall && a.until && Date.now() - Date.parse(a.lastCall) > QUIET_MS) return t('Nothing from your agent since {time}. With nothing by {until} it is left, and the part is yours again. Stop takes it back now.', { time: clock(a.lastCall), until: clock(a.until) })
  return t('Your agent is thinking…')
}

function runCard(run) {
  const fits = run.status !== 'running' && run.steps.length && run.before && run.fit ? tu('{before} % → {after} % within ±{T} mm', { before: num(run.before.withinT, 1), after: num(run.fit.withinT, 1), T: len(session.T) }) : ''
  const spent = [run.cost > 0 ? (run.costKnown ? usd(run.cost) : t('at least ${cost}', { cost: num(run.cost, 2) })) : '', run.turns ? tn(run.turns, '{n} model turn', '{n} model turns') : ''].filter(Boolean).join(' · ')
  const agents = run.by === 'agent'
  const doing = run.status !== 'running' ? null : make('p', { class: 'st-ask-doing small', role: 'status' }, make('span', { class: 'st-spin', 'aria-hidden': 'true' }), make('span', { text: agents ? agentAt(run, now?.agent) : run.doing ? (toolDef(run.doing)?.title ?? run.doing) : t('Thinking…') }))
  return make(
    'article',
    { class: `st-ask-run ${run.status}` },
    make('p', { class: 'st-ask-said', text: `“${run.text}”` }),
    run.photos?.length ? make('p', { class: 'dim small', text: tn(run.photos.length, 'With one photo', 'With {n} photos') }) : null,
    agents ? make('p', { class: 'dim small', text: t('By your own AI agent') }) : null,
    run.steps.length ? make('ol', { class: 'st-list' }, ...run.steps.map(stepRow)) : null,
    doing,
    agents && run.status === 'running' && !run.taken && openers.length ? make('p', { class: 'st-ask-open' }, ...openers.map((a) => make('button', { class: 'small', text: t('Open in {name}', { name: a.name }), click: () => openAgent(a) }))) : null,
    run.status === 'running' ? null : make('p', { class: ['done', 'stopped'].includes(run.status) ? 'small' : 'small st-ask-short', text: ending(run) }),
    run.assumptions.length ? make('ul', { class: 'small' }, ...run.assumptions.map((x) => make('li', { text: t('Assumed: {what}', { what: saySizes(x) }) }))) : null,
    fits || spent ? make('p', { class: 'dim small', text: [fits, spent].filter(Boolean).join(' · ') }) : null,
  )
}

function draw() {
  const why = whyNot(now)
  const held = session.busy || Boolean(session.ended) || !session.state
  $('#st-ask').disabled = !session.state || Boolean(session.ended)
  $('#st-ask').setAttribute('aria-expanded', String(!box().hidden))
  if (box().hidden) return
  $('#st-ask-form').hidden = !now
  $('#st-ask-why').hidden = !why
  $('#st-ask-why').textContent = why ?? ''
  $('#st-ask-text').disabled = Boolean(now?.running)
  $('#st-ask-photos').hidden = Boolean(now?.running)
  photos?.draw()
  $('#st-ask-go').disabled = held || !$('#st-ask-text').value.trim()
  // No model of the app's to ask: the person's own agent is the one there is.
  $('#st-ask-go').hidden = why !== null
  $('#st-ask-agent').disabled = $('#st-ask-go').disabled
  $('#st-ask-agent').classList.toggle('primary', why !== null)
  $('#st-ask-model').textContent = !now?.on ? '' : [now.model, now.local ? t('on this computer') : now.cost !== 'none' && now.limit > 0 ? t('at most {limit} a change', { limit: usd(now.limit) }) : ''].filter(Boolean).join(' · ')
  // Drawn again only where it says something else: the words to give the agent can be selected meanwhile.
  const runs = make('div', {}, ...[...(now?.runs ?? [])].reverse().map(runCard))
  if (runs.innerHTML !== $('#st-ask-runs').innerHTML) $('#st-ask-runs').replaceChildren(...runs.childNodes)
}

function take(v) {
  now = v
  const was = [...session.byAi].join()
  session.byAi = new Map(v.runs.flatMap((r) => r.steps.flatMap((x) => (x.undone ? [] : x.features.map((id) => [id, r.by])))))
  if ([...session.byAi].join() !== was) emit('ai')
  const last = v.runs.at(-1)
  const asker = !v.running ? null : last.by !== 'agent' ? 'model' : last.taken ? 'agent' : 'waiting'
  if (asker !== session.asker) {
    session.asker = asker
    emit('busy')
  }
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

async function go(by = 'model') {
  const text = $('#st-ask-text').value.trim()
  if (!text || session.busy || session.ended) return
  if (sketching()) return notify(t('A sketch is open: press Done or Cancel there first.'))
  // Settings may have changed in the main window since.
  if (!(await look().catch((err) => (err.code === 'ended' ? null : fail(err)))) || (by === 'model' && whyNot(now) !== null)) return
  const tool = openNow()
  if (tool && !tool.done && !(await ask(t('“{name}” is still open. Ask without it?', { name: tool.title }), { ok: t('Ask without it') }))) return
  const first = by === 'agent' || !now.agreed
  if (first && !(await ask(by === 'agent' ? agentQuestion(now) : question(now), { ok: by === 'agent' ? t('Let it') : t('Ask the model'), safe: true }))) return
  const what = about(picked(), session.state?.features ?? [])
  await closeTool()
  if (session.busy || session.ended) return
  await followed(async () => {
    const ids = await photos.send(jobId, undefined, { change: true })
    const v = await api('studio/ask', { body: { text, about: what, by, photos: ids, ...(first ? { agreed: true } : {}) } }).catch(async (err) => {
      await photos.unsend(jobId, ids)
      throw err
    })
    $('#st-ask-text').value = ''
    photos.clear()
    if (by === 'agent') readOpeners()
    return v
  })
}

/** The session open: what was asked in it before, and a request still under way followed again (the window was loaded anew). */
export async function askOpened() {
  now = null
  session.byAi = new Map()
  const v = await look().catch(() => null)
  if (v?.running && v.runs.at(-1)?.by === 'agent') readOpeners()
  if (v?.running && !session.busy) await followed(async () => v)
}

export function initAsk() {
  photos = photoField($('#st-ask-photos'), { fail, words: () => (now?.on ? photoWords({ by: now.local ? 'local' : 'cloud', model: now.model, sees: now.sees !== false, change: true }) : photoWords({ by: 'external' })) })
  pastePhotos([{ over: box(), field: photos, on: () => false }])
  $('#st-ask').onclick = () => show(box().hidden)
  $('#st-ask-close').onclick = () => show(false)
  $('#st-ask-text').addEventListener('input', draw)
  $('#st-ask-go').onclick = () => go()
  $('#st-ask-agent').onclick = () => go('agent')
  if (inches()) $('#st-ask-text').placeholder = t('Make the two mounting holes Ø1/4 in, through. Add a 1/16 in fillet on the top edges.')
  box().addEventListener('keydown', (e) => {
    if (e.key === 'Escape') show(false)
    else if (e.key === 'Enter' && e.target === $('#st-ask-text') && (e.ctrlKey || e.metaKey)) go($('#st-ask-go').hidden ? 'agent' : 'model')
    else return
    e.preventDefault()
  })
  // Back from the main window, where a model may have been set up.
  addEventListener('focus', () => box().hidden || now?.running || !session.state || session.ended || freshen())
  for (const what of ['state', 'busy', 'ended']) on(what, draw)
  // One of its steps undone, or made again, by the person.
  on('state', () => now?.runs.length && !now.running && !session.ended && freshen())
}
