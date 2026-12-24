// SPDX-License-Identifier: AGPL-3.0-only
// Patch networks drawn over the scan (PARITY.md X26): clicks on the scan lay a
// curve, one that ends on another joins it, and as soon as curves close a
// region the engine fills it with a patch fitted to the scan. Points are
// dragged, a curve dragged away makes the next patch beside it; C makes it a
// crease, the wheel changes its strip's spans, Delete takes out what is under
// the pointer. A row a patch with its miss, and what holds of all of them below.
//
// The network is the engine's own feature all the while (reverse_network_create
// and _edit): every change is one call, and OK keeps what is seen. Cancel takes
// all of it back.

import { t, tn } from '../i18n.js'
import { num } from '../format.js'
import { len, tu } from '../lengths.js'
import { showHandle } from './handle.js'
import { coloursOf } from './livefield.js'
import { quantile } from './meshgraph.js'
import { bendsOf, curvesOf, mayClose, pulledOut, refusedCurve, runOf, spansFrom, spansNow, underPointer } from './networkmaths.js'
import { hitAt, ready as scanRead } from './regions.js'
import { placed } from './rigid.js'
import { hasTriangles, moved, scanWhole } from './scan.js'
import { call, joinSteps, on, session } from './session.js'
import { $, make } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { endPick, viewer } from './view.js'

/** So near on the page to a point, or a line, is on it, pixels. */
const NEAR = 10
/** Points nearer than this join, mm; on a small part less. */
const snapNow = () => {
  const b = session.state?.scan?.bounds
  return b ? Math.min(0.5, 0.01 * Math.hypot(...b.max.map((v, i) => v - b.min[i]))) : 0.5
}
/** The wheel at rest for so long, the spans turned to are asked for, ms. */
const REST_MS = 300
const NONE = { nodes: [], curves: [] }

let form = null
/** How the scan last coloured bends: { n, P, bend }. */
let bends = null
let sheet = null
/** Once a window: the lines and points over the view, drawn as the camera has it. */
function overView() {
  if (sheet) return
  sheet = make('canvas', { class: 'rg-sheet nw-sheet', 'aria-hidden': 'true' })
  $('#st-canvas').append(sheet)
  viewer().whenDrawn(() => form?.())
}

/** The box's form (toolbox.js OWN). host.preset: { feature }: a network there is, drawn on. */
export function networkForm(el, host) {
  /** id: the network's feature, once the engine has one; draft: the curve in hand, its points; drafts: those that close nothing yet. */
  const now = { id: host.preset?.feature ?? null, net: NONE, drafts: [], draft: null, told: null, busy: false, steps: session.state.steps, mark: null, gone: false, seq: null, cursor: null, under: null, drag: null, spans: null }
  const said = make('p', { class: 'cut-said', role: 'status' })
  const rows = make('table', { class: 'am-each nw-rows' })
  const creases = make('button', { class: 'small', type: 'button', text: t('Find creases'), title: t('The scan’s sharp edges, traced as curves to lay the network along'), click: () => findCreases() })
  const colours = make('input', { type: 'checkbox', id: 'nw-bend' })
  const words = make('p', { class: 'dim small', text: t('Click along the scan to lay a curve; Enter or a double click ends it. Drag a point to move it, a curve to pull out the next patch. C: crease, wheel: spans, Delete: take out.') })
  el.append(make('div', { class: 'cut-form nw-form' }, words, make('div', { class: 'cut-line' }, creases), make('label', { class: 'cut-tick', title: t('Red where it bulges, blue where it is hollow, green where it is flat') }, colours, make('span', { text: t('Show how the scan bends') })), rows, said))

  const quietly = (tool, args) => call(tool, args, { quiet: true })
  const view = $('#st-canvas')
  const { canvas } = viewer()
  const spot = (e) => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const onSheet = (p) => {
    const r = canvas.getBoundingClientRect()
    return viewer().onPage(p).map((v, i) => v - (i ? r.top : r.left))
  }
  const under = (e) => underPointer(spot(e), { net: now.net, drafts: now.draft ? [...now.drafts, { points: now.draft }] : now.drafts }, onSheet, NEAR)

  // ---- the engine, one change at a time

  /** In the order they were asked for: what is drawn while the engine is at work waits for it. */
  let last = Promise.resolve()
  const change = (what) => (last = last.then(() => one(what)))
  async function one(what) {
    for (let i = 0; session.busy && i < 300 && !now.gone; i++) await new Promise((done) => setTimeout(done, 100))
    if (now.gone || session.ended) return false
    now.busy = true
    say(t('Fitting…'))
    host.sync()
    try {
      now.mark ??= (await quietly('history_checkpoint')).json?.checkpoint ?? null
      const r = await what()
      if (now.gone) return false
      if (r.ok && r.json?.result?.status !== 'failed') return true
      host.say(plainly(r.error ?? r.json.result.message ?? t('The engine could not build it.')), { bad: true })
      return false
    } catch (err) {
      if (!now.gone) host.say(err.message, { bad: true })
      return false
    } finally {
      now.busy = false
      if (!now.gone) {
        await readAgain()
        host.sync()
      }
    }
  }
  /** The network as the engine has it now; none where an undo took it away. */
  async function readAgain() {
    now.seq = session.state.seq
    if (now.id !== null && !session.state.features.some((f) => f.id === now.id)) Object.assign(now, { id: null, net: NONE, told: null })
    if (now.id !== null) {
      const r = await quietly('reverse_network_read', { feature: now.id, detail: 'full' })
      if (now.gone) return
      if (r.ok) Object.assign(now, { net: { nodes: r.json.nodes ?? [], curves: r.json.curves ?? [] }, told: r.json })
    }
    lay()
  }
  const edit = (args) => change(() => quietly('reverse_network_edit', { feature: now.id, snap: snapNow(), detail: 'brief', ...args }))

  /** A curve is ended: into the network, or kept until it closes a region with the others. */
  async function end() {
    const points = now.draft
    now.draft = null
    if (!points || points.length < 2) return lay()
    return add([{ points }])
  }
  async function add(curves) {
    host.say('')
    now.drafts.push(...curves)
    lay()
    if (now.id === null && !mayClose(now.drafts, snapNow())) return true
    return change(async () => {
      // All that was drawn by now, in one change.
      const some = [...now.drafts]
      if (!some.length) return { ok: true }
      const there = now.id !== null
      const more = { snap: snapNow(), detail: 'brief' }
      const send = () => quietly(there ? 'reverse_network_edit' : 'reverse_network_create', there ? { feature: now.id, add: curvesOf(some), fill: 'all', ...more } : { curves: curvesOf(some), ...more })
      let r = await send()
      let left = 0
      // One of several the engine names as what it cannot lay: the rest without it.
      for (let at; !r.ok && some.length > 1 && (at = refusedCurve(r.error)) < some.length; r = await send()) {
        const [out] = some.splice(at, 1)
        now.drafts = now.drafts.filter((x) => x !== out)
        host.say(tn(++left, '{n} curve could not be laid with the others and was left out.', '{n} curves could not be laid with the others and were left out.'), { bad: true })
      }
      if (r.ok && !there) now.id = (r.json.feature ?? r.json).id
      // Refused by a network there is, they would be refused again with the next; the first ones wait for what closes them.
      if (r.ok || there) now.drafts = now.drafts.filter((x) => !some.includes(x))
      return r
    })
  }
  async function remove(at) {
    if (at.kind === 'draftCurve') {
      now.drafts.splice(at.index, 1)
      return lay()
    }
    const what = at.kind === 'node' ? { nodes: [at.id] } : at.kind === 'grip' ? { grips: [{ curve: at.curve, index: at.index }] } : at.kind === 'curve' ? { curves: [at.curve] } : null
    if (what && now.id !== null) await edit({ remove: what })
  }
  const crease = (at) => {
    if (at?.kind === 'draftCurve') {
      now.drafts[at.index].crease = !now.drafts[at.index].crease
      return lay()
    }
    const c = at?.kind === 'curve' && now.net.curves.find((x) => x.id === at.curve)
    if (c) edit({ set: [{ curve: c.id, crease: !c.crease }] })
  }
  async function findCreases() {
    host.say('')
    const r = await quietly('reverse_network_suggest_creases', { limit: 12 })
    if (now.gone) return
    if (!r.ok) return host.say(plainly(r.error), { bad: true })
    const found = r.json.candidates ?? []
    if (!found.length) return host.say(t('No sharp edge was found on the scan: a rounded one is none.'))
    host.say(tn(found.length, '{n} sharp edge laid as a curve. Delete takes out one the pointer is on.', '{n} sharp edges laid as curves. Delete takes out one the pointer is on.'))
    await add(found.map((x) => ({ points: x.curve.points, crease: true })))
  }
  colours.onchange = async () => {
    const whole = await scanWhole()
    if (now.gone || !whole) return
    if (!colours.checked) return viewer().setMisses(null)
    bends = bends?.n === whole.n ? bends : { n: whole.n, ...bendsOf(whole.geometry.getAttribute('position').array) }
    const lies = moved()
    const at = lies ? Float32Array.from(bends.P) : bends.P
    if (lies) for (let i = 0; i < at.length; i += 3) at.set(placed(lies, at.subarray(i, i + 3)), i)
    const most = quantile(bends.bend.map(Math.abs), 0.95) || 1
    viewer().setMisses(at, coloursOf(bends.bend, most / 10, most))
  }

  // ---- what is said and drawn

  const say = (text) => (said.textContent = text)
  function lay() {
    if (now.gone) return
    draw()
    const { told } = now
    rows.replaceChildren(
      ...(told?.patches?.length ? [make('tr', {}, ...[t('Patch'), t('Net'), t('Typical'), t('Most')].map((text) => make('th', { scope: 'col', text })))] : []),
      ...(told?.patches ?? []).map((p) => make('tr', p.rms > (session.T ?? 0.1) ? { class: 'am-far' } : {}, make('th', { scope: 'row', text: String(p.patch) }), make('td', { text: p.net.join(' × ') }), make('td', { text: len(p.rms, 3) }), make('td', { text: len(p.max, 3) }))),
      ...(told?.cells ?? []).filter((c) => c.refused).map((c) => make('tr', { class: 'am-far' }, make('td', { colspan: 4, text: plainly(c.refused) }))),
    )
    rows.title = tu('How far the scan lies off each patch, mm')
    if (told?.patches?.length) say([tn(told.patches.length, '{n} patch', '{n} patches'), told.worstAngle !== undefined ? t('worst angle {n}°', { n: num(told.worstAngle, 2) }) : '', told.worstGap !== undefined ? t('worst gap {n} µm', { n: num(told.worstGap * 1000, 1) }) : '', told.openEnds?.length ? tn(told.openEnds.length, '{n} open end', '{n} open ends') : ''].filter(Boolean).join(' · '))
    else say(now.drafts.length ? t('No region is closed yet: end the next curve on another.') : '')
  }
  function draw() {
    if (!sheet) return
    if (sheet.width !== canvas.clientWidth || sheet.height !== canvas.clientHeight) Object.assign(sheet, { width: canvas.clientWidth, height: canvas.clientHeight })
    const g = sheet.getContext('2d')
    g.clearRect(0, 0, sheet.width, sheet.height)
    if (now.gone) return
    const line = (run, colour, wide = 2, dash = []) => {
      g.beginPath()
      run.map(onSheet).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      Object.assign(g, { strokeStyle: colour, lineWidth: wide })
      g.setLineDash(dash)
      g.stroke()
      g.setLineDash([])
    }
    const dot = (p, colour, r = 4) => {
      const [x, y] = onSheet(p)
      g.beginPath()
      g.arc(x, y, r, 0, 2 * Math.PI)
      Object.assign(g, { fillStyle: colour, strokeStyle: '#fff', lineWidth: 1.5 })
      g.fill()
      g.stroke()
    }
    const [blue, red] = ['#1e4fd8', '#d8371e']
    const held = now.under
    for (const c of now.net.curves) line(runOf(c, now.net), c.crease ? red : blue, held?.kind === 'curve' && held.curve === c.id ? 4 : 2)
    now.drafts.forEach((d, i) => line(d.points, d.crease ? red : blue, held?.kind === 'draftCurve' && held.index === i ? 4 : 2, [6, 4]))
    if (now.draft) line([...now.draft, ...(now.cursor ? [now.cursor] : [])], blue, 2, [3, 3])
    if (now.drag?.moved) for (const run of now.drag.shown()) line(run, blue, 2, [3, 3])
    for (const c of now.net.curves) for (const p of c.via ?? []) dot(p, '#6d8be8', 3)
    for (const d of [...now.drafts.map((x) => x.points), now.draft ?? []]) for (const p of d) dot(p, blue, 3)
    for (const n of now.net.nodes) dot(n.at, blue)
    if (held?.at && held.kind !== 'curve' && held.kind !== 'draftCurve') dot(held.at, '#ff7a00', 6)
  }

  // ---- the pointer: a plain left press is the box's, the rest turns and moves the view as ever

  const ours = (e) => e.target === canvas && e.isPrimary && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey
  const down = (e) => {
    if (!ours(e) || e.button !== 0) return
    e.stopPropagation()
    const at = now.draft ? null : under(e)
    now.drag = { at, start: spot(e), hit: hitAt(e)?.at ?? at?.at ?? null, to: null, moved: false, shown: () => [] }
    view.setPointerCapture(e.pointerId)
  }
  const move = (e) => {
    if (now.drag) {
      e.stopPropagation()
      const d = now.drag
      if (!d.moved && Math.hypot(...spot(e).map((v, i) => v - d.start[i])) < 4) return
      if (!d.at || d.at.kind === 'draft' || d.at.kind === 'draftCurve') return
      const hit = hitAt(e)
      if (!hit) return
      d.moved = true
      d.to = hit.at
      const curve = d.at.kind === 'curve' && now.net.curves.find((c) => c.id === d.at.curve)
      d.shown = () => {
        if (curve) return pulledOut(runOf(curve, now.net), d.to.map((v, i) => v - d.at.at[i])).map((x) => x.points)
        const by = (c) => ({ ...c, via: (c.via ?? []).map((p, i) => (d.at.kind === 'grip' && c.id === d.at.curve && i === d.at.index ? d.to : p)) })
        const net = { nodes: now.net.nodes.map((n) => (d.at.kind === 'node' && n.id === d.at.id ? { ...n, at: d.to } : n)) }
        return now.net.curves.filter((c) => (d.at.kind === 'node' ? c.from === d.at.id || c.to === d.at.id : c.id === d.at.curve)).map((c) => runOf(by(c), net))
      }
      return draw()
    }
    if (e.buttons) return
    now.under = e.target === canvas ? under(e) : null
    now.cursor = now.draft && e.target === canvas ? (now.under?.at ?? hitAt(e)?.at ?? null) : null
    draw()
  }
  const up = (e) => {
    const d = now.drag
    if (!d) return
    e.stopPropagation()
    now.drag = null
    if (d.moved) {
      if (d.at.kind === 'node') edit({ move: [{ node: d.at.id, to: d.to }] })
      else if (d.at.kind === 'grip') edit({ move: [{ curve: d.at.curve, grip: d.at.index, to: d.to }] })
      else add(pulledOut(runOf(now.net.curves.find((c) => c.id === d.at.curve), now.net), d.to.map((v, i) => v - d.at.at[i])))
      return
    }
    // Pressed and let go: a point of a curve.
    const at = under(e)
    const p = at?.at ?? hitAt(e)?.at
    if (!p) return
    now.draft ??= []
    if (now.draft.length && Math.hypot(...p.map((v, i) => v - now.draft.at(-1)[i])) < snapNow() / 2) return
    now.draft.push(p)
    // On another curve it is at its end.
    if (at && now.draft.length > 1) end()
    else draw()
  }
  const twice = (e) => {
    if (!ours(e)) return
    e.stopPropagation()
    end()
  }
  const wheel = (e) => {
    const at = now.under
    if (at?.kind !== 'curve' || now.draft || e.target !== canvas) return
    e.stopPropagation()
    e.preventDefault()
    const c = now.net.curves.find((x) => x.id === at.curve)
    if (!c) return
    const had = now.spans?.curve === c.id ? now.spans.spans : (c.spans ?? null)
    now.spans = { curve: c.id, spans: spansFrom(had, spansNow(c.id, now.told?.patches), -Math.sign(e.deltaY)) }
    say(tn(now.spans.spans, '{n} span along this curve’s strip', '{n} spans along this curve’s strip'))
    clearTimeout(now.rest)
    now.rest = setTimeout(() => {
      const { curve, spans } = now.spans
      now.spans = null
      edit({ set: [{ curve, spans }] })
    }, REST_MS)
  }
  const keys = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea, dialog[open]')) return
    const k = e.key.toLowerCase()
    if (k === 'enter' && now.draft) end()
    else if (k === 'escape' && now.draft) {
      now.draft = null
      draw()
    } else if (k === 'backspace' && now.draft) {
      now.draft.pop()
      if (!now.draft.length) now.draft = null
      draw()
    } else if (k === 'c' && now.under) crease(now.under)
    else if (k === 'delete' && now.under) remove(now.under)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const heard = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['dblclick', twice], ['wheel', wheel, { passive: false }]]
  // Another's step, an undo say. A state is told after every read too, this one's own among them.
  const state = on('state', () => {
    if (!now.busy && !now.gone && now.id !== null && now.seq !== session.state.seq) readAgain().catch(() => {})
  })

  async function begin() {
    if (!hasTriangles()) return host.say(t('This scan is points alone: curves are laid on its triangles.'), { bad: true })
    say(t('Reading the scan…'))
    await scanRead()
    await scanWhole()
    if (now.gone) return
    overView()
    form = draw
    for (const [what, fn, more] of heard) view.addEventListener(what, fn, { capture: true, ...more })
    window.addEventListener('keydown', keys, true)
    view.classList.add('rg-held')
    await readAgain()
  }
  begin().catch((err) => host.say(err.message, { bad: true }))

  return {
    ready: () => now.id !== null && !now.busy,
    enter: () => {},
    make: async () => {
      joinSteps(now.steps, session.state.steps)
      return { ok: true, json: null, from: now.steps }
    },
    async undo() {
      if (!now.mark || session.state.steps <= now.steps) return true
      const r = await quietly('history_restore', { checkpoint: now.mark })
      if (!r.ok) throw new Error(plainly(r.error))
      await host.shape()
      return true
    },
    focus: () => creases.focus(),
    handle: () => showHandle(null),
    dispose() {
      now.gone = true
      clearTimeout(now.rest)
      state()
      for (const [what, fn] of heard) view.removeEventListener(what, fn, { capture: true })
      window.removeEventListener('keydown', keys, true)
      view.classList.remove('rg-held')
      if (colours.checked) viewer().setMisses(null)
      endPick(null)
      draw()
      form = null
    },
  }
}
