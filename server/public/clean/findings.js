// SPDX-License-Identifier: AGPL-3.0-only
// What the one click was unsure of, settled one click each (CLEANUP.md K81;
// the service's cloud/findings.js has them and what an answer does): Simple
// asks one at a time, Engineer lists them all. A click on one turns the view to
// its place and lights what it is about, as the part's places are shown
// (app/places.js); its two answers stand beside it. The AI model's second look
// (K36) is walked the same way: a place is shown before its step can be done.

import * as THREE from 'three'
import { $, esc, level } from '../app/core.js'
import { t, tn } from '../i18n.js'
import { tell } from '../say.js'
import { fail } from '../ui.js'
import { wayTo } from './findway.js'
import { answerText, askText, settledText } from './unsure.js'

const AMBER = 0xf0a020
/** What the workspace lends (initFindings). */
let work = null
/** The one shown (a finding's id, or 'ai-0' …), and what the view showed before it ('points', 'mesh', 'both'). */
let on = null
let was = null
/** Settled ones asked again, not answered yet. */
const again = new Set()
/** The points the findings are about, and the cleanup they were loaded for. */
let found = { key: '', points: null }
/** The second look's lines drawn again, while they stand. */
let drawSecond = () => {}

const simple = () => level() !== 'engineer'
const all = () => work?.view()?.findings ?? []
const isOpen = (f) => !f.answered || again.has(f.id)
const keyOf = () => `${work.job()?.id}/${work.job()?.finished}`

// ---------------------------------------------------------------- shown on the view

function unlight() {
  for (const m of work.marks().children.filter((x) => x.userData.group === 'lit')) {
    m.removeFromParent()
    m.geometry.dispose()
    m.material.dispose()
  }
}

/** Points lit over the view: plainly where they are seen, faintly through what stands before them. */
function light(positions) {
  unlight()
  for (const [depthTest, opacity] of [[false, 0.18], [true, 1]]) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const p = new THREE.Points(g, new THREE.PointsMaterial({ size: depthTest ? 6 : 4, sizeAttenuation: false, color: AMBER, transparent: true, opacity, depthTest, depthWrite: false }))
    p.renderOrder = 4
    p.userData.group = 'lit'
    work.marks().add(p)
  }
}

/** The view turned to some points of the scan, and those lit; the mesh, which would hide them, put aside till it is left. */
function lookAt(positions) {
  const show = $('#cl-show')
  was ??= show.value
  if (show.value === 'mesh') showAs('points')
  light(positions)
  work.turnTo(wayTo(positions, work.points(), Math.hypot(...work.view().current.bounds.size)))
}
function showAs(what) {
  const show = $('#cl-show')
  show.value = what
  show.dispatchEvent(new Event('change'))
}

/** Done looking: nothing lit, the view's points or mesh as they were. */
export function leaveFindings() {
  if (on === null) return
  on = null
  unlight()
  if (was === 'mesh' && $('#cl-show').value === 'points' && work.view()?.mesh?.current && !work.view().mesh.stale) showAs('mesh')
  was = null
  draw()
}

/** The points a finding is about; its place alone where none were kept (a cleanup made before they were). */
async function pointsOf(f) {
  if (f.lit !== null && found.key !== keyOf()) {
    const key = keyOf()
    const points = await work.load('findings/points')
    found = { key, points }
  }
  const P = f.lit !== null ? found.points : null
  const out = []
  for (let i = 0; i < (P?.count ?? 0); i++) if (P.scan[i] === f.lit) out.push(P.positions[3 * i], P.positions[3 * i + 1], P.positions[3 * i + 2])
  return Float32Array.from(out.length ? out : f.at)
}

async function show(f) {
  on = f.id
  draw()
  if (!f.at) return unlight()
  const gone = work.leaving()
  try {
    const P = await pointsOf(f)
    if (!gone() && on === f.id) lookAt(P)
  } catch (err) {
    if (!gone()) fail(err)
  }
}

/** An amber ball at each place still open, but the one shown, whose points are lit; in Simple at the one asked. */
function markOpen() {
  work.clear('unsure')
  for (const f of simple() ? [asked()].filter(Boolean) : all().filter(isOpen)) if (f.at && f.id !== on) work.ball(f.at, AMBER, 'unsure')
}

// ---------------------------------------------------------------- the lines

/** The one Simple asks: the one shown while it is open, else the first open. */
function asked() {
  const open = all().filter(isOpen)
  return open.find((f) => f.id === on) ?? open[0] ?? null
}

const TOOL = {
  align: () => [t('Place it yourself'), t('Puts the scan back in and opens Align, to place it on the others')],
  select: () => [t('Select it yourself'), t('No step takes it away cleanly: it is selected for you to look over, change and delete')],
  step: () => [t('See the step'), t('The step that took it cannot be taken back without much else coming back: change its numbers, or switch it off, in the list')],
}

function acts(f) {
  const tool = f.tool && TOOL[f.tool.name]?.()
  return `<span class="find-acts">${f.answers.map((is) => `<button type="button" class="small" data-answer="${is}">${esc(answerText(f, is, t))}</button>`).join('')}${tool ? `<button type="button" class="small" data-find-tool title="${esc(tool[1])}">${esc(tool[0])}</button>` : ''}</span>`
}

/** A line of Engineer's list. */
function row(f, i) {
  const shown = on === f.id
  const say = f.at
    ? `<button type="button" class="find-say" data-find-show aria-pressed="${shown}" title="${esc(shown ? t('Done looking') : t('Turn the view to it'))}">${esc(askText(f, t))}</button>`
    : `<span class="find-say">${esc(askText(f, t))}</span>`
  const then = isOpen(f) ? acts(f) : `<span class="find-acts"><b>${esc(settledText(f, f.answered, t))}</b> <button type="button" class="link small" data-find-again>${esc(t('Change'))}</button></span>`
  return `<li data-finding="${esc(f.id)}" class="${isOpen(f) ? '' : 'settled'}${shown ? ' picked' : ''}"><b class="find-n">${i + 1}</b><div>${say}${then}</div></li>`
}

/** Simple's one question. */
function question(f, several) {
  const where = f.at && on !== f.id ? `<button type="button" class="link small" data-find-show>${esc(t('Show me where'))}</button>` : ''
  const next = several ? `<button type="button" class="link small" data-find-next>${esc(t('Next'))}</button>` : ''
  return `<li data-finding="${esc(f.id)}"><div><span class="find-say">${esc(askText(f, t))}</span>${acts(f)}${where || next ? `<span class="find-acts">${where}${next}</span>` : ''}</div></li>`
}

function draw() {
  const box = $('#cl-findings')
  const list = all()
  box.hidden = !list.length
  drawSecond()
  if (!list.length) return
  const open = list.filter(isOpen)
  $('#cl-findings-h').textContent = open.length ? tn(open.length, '{n} place it is not sure of', '{n} places it is not sure of') : t('Every place it was not sure of is settled')
  // The button pressed is drawn again: the keyboard stays with its line.
  const had = box.contains(document.activeElement)
  const line = document.activeElement?.closest?.('[data-finding]')?.dataset.finding
  const one = asked()
  $('#cl-findings-list').innerHTML = simple() ? (one ? question(one, open.length > 1) : '') : list.map(row).join('')
  if (had) (box.querySelector(`[data-finding="${CSS.escape(line ?? '')}"] button`) ?? box.querySelector('button'))?.focus()
  markOpen()
}

/** The lines as the cleanup stands: once it is loaded, and after every change of its list. */
export function showFindings() {
  if (on !== null && !on.startsWith('ai-') && !all().some((f) => f.id === on)) leaveFindings()
  // The mesh come in while a place is shown: put aside as it would have been.
  if (on !== null && was !== 'mesh' && $('#cl-show').value === 'mesh') {
    was = 'mesh'
    showAs('points')
  }
  draw()
}

/** Another part picked: nothing of this one's kept. */
export function letFindingsGo() {
  on = was = null
  again.clear()
  found = { key: '', points: null }
  drawSecond = () => {}
  unlight()
  work.clear('unsure')
}

async function settle(f, is) {
  for (const b of $('#cl-findings').querySelectorAll('button')) b.disabled = true
  // The steps are played again: seconds on a large scan.
  $('#cl-findings-h').textContent = t('working…')
  const gone = work.leaving()
  await work.answer(f.id, is)
  if (gone()) return
  // Refused, which the workspace says: asked still.
  if (all().find((x) => x.id === f.id)?.answered !== is) return draw()
  again.delete(f.id)
  tell(`${askText(f, t)} ${settledText(f, is, t)}`)
  const next = simple() ? all().find(isOpen) : null
  if (next) return show(next)
  leaveFindings()
  draw()
}

async function toolFor(f) {
  const { tool } = f
  if (tool.name === 'select') {
    // In view as it is selected.
    if (on !== f.id) await show(f)
    if (on === f.id) work.select(tool.selection)
    return
  }
  leaveFindings()
  if (tool.name === 'align') work.align(tool)
  else work.step(tool.step)
}

// ---------------------------------------------------------------- the AI model's second look (K36)

/**
 * The AI model's answers on doubtful places, listed in box: a line clicked shows its place, and only then can its step
 * be done, or the next looked at. words(item): the line, as HTML; does(steps): the steps kept, true where they were.
 */
export function showSecondLook(box, items, { words, does }) {
  const done = new Set()
  const idOf = (i) => `ai-${i}`
  drawSecond = () => {
    if (!box.isConnected) return
    box.innerHTML = `<ol class="clean-list clean-findings-list">${items
      .map((it, i) => {
        const here = on === idOf(i)
        const go = it.step ? `<button type="button" class="small" data-ai-do ${done.has(i) ? 'disabled' : ''}>${esc(done.has(i) ? t('Done') : t('Do it'))}</button>` : ''
        const next = items.length > 1 ? `<button type="button" class="link small" data-ai-next>${esc(t('Next'))}</button>` : ''
        return `<li data-ai-place="${i}" class="${here ? 'picked' : ''}"><div><button type="button" class="find-say" data-ai-show aria-pressed="${here}" title="${esc(here ? t('Done looking') : t('Turn the view to it'))}">${words(it)}</button>${here ? `<span class="find-acts">${go}${next}</span>` : ''}</div></li>`
      })
      .join('')}</ol>`
  }
  const look = (i) => {
    on = idOf(i)
    draw()
    box.querySelector(`[data-ai-place="${i}"] :is([data-ai-do]:not(:disabled), [data-ai-show])`)?.focus()
    const { at, reach } = items[i]
    const P = work.points()
    const r2 = Math.max(Number(reach) || 0, 1) ** 2
    const near = []
    for (let k = 0; k < P.length; k += 3) if ((P[k] - at[0]) ** 2 + (P[k + 1] - at[1]) ** 2 + (P[k + 2] - at[2]) ** 2 <= r2) near.push(P[k], P[k + 1], P[k + 2])
    lookAt(Float32Array.from(near.length ? near : at))
  }
  box.onclick = async (e) => {
    e.stopPropagation()
    const b = e.target.closest('button')
    const i = Number(b?.closest('[data-ai-place]')?.dataset.aiPlace)
    if (!b || !Number.isInteger(i)) return
    if (b.matches('[data-ai-show]')) return on === idOf(i) ? leaveFindings() : look(i)
    if (b.matches('[data-ai-next]')) return look((i + 1) % items.length)
    b.disabled = true
    if (await does([items[i].step])) done.add(i)
    drawSecond()
  }
  drawSecond()
}

// ---------------------------------------------------------------- set up once

/**
 * lent: { job(), view(), points() (those the view holds, [x y z …]), marks() (the view's group of marks), clear(group),
 * ball(at, colour, group), turnTo({ at, dir, reach }), load(part) (points off the service), answer(id, is), leaving(),
 * align({ scan, step }), select(selection), step(id) }.
 */
export function initFindings(lent) {
  work = lent
  $('#cl-findings').onclick = (e) => {
    const b = e.target.closest('button')
    const f = b && all().find((x) => x.id === b.closest('[data-finding]')?.dataset.finding)
    if (!f) return
    if (b.dataset.answer) return settle(f, b.dataset.answer)
    if (b.matches('[data-find-tool]')) return toolFor(f)
    if (b.matches('[data-find-next]')) {
      const open = all().filter(isOpen)
      return show(open[(open.findIndex((x) => x.id === f.id) + 1) % open.length])
    }
    if (b.matches('[data-find-again]')) {
      again.add(f.id)
      return show(f)
    }
    return on === f.id ? leaveFindings() : show(f)
  }
  new MutationObserver(() => work.job() && work.view() && draw()).observe(document.body, { attributes: true, attributeFilter: ['data-level'] })
}
