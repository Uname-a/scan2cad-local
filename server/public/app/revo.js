// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Revo Scan's scans beside the drop (CAPTURE.md Y11, the bridge): the scans
// Revo Scan 6 has fused, newest first, each with its project's picture, its
// point count and point distance, and "Clean it", "Model it", "Inspect it". A
// scan that lands while the app is open comes to the top marked new, and is
// said. The service only reads Revo Scan's projects (server capture/bridge.js).

import { $, api, esc, state } from './core.js'
import { nextDetails } from '../choices.js'
import { t, tn } from '../i18n.js'
import { fail, notify } from '../ui.js'
import { select } from './detail.js'
import { refresh } from './header.js'
import { purposeNow } from './upload.js'

const FEW = 3
const MANY = 12
let scans = []
let all = false
let watching = false

const number = (n) => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n)

/** The list as the service has it now, drawn. */
export async function loadRevo() {
  try {
    const r = await api('/api/revo')
    watching = r.watching
    scans = r.scans ?? []
  } catch {
    watching = false
    scans = []
  }
  renderRevo()
}

/** Its points (a cloud) or triangles (a mesh), and the point distance unless the name says it already, "(0.30mm)". */
function line(s) {
  const count = s.kind === 'mesh' ? (s.faces ? tn(s.faces, '{n} triangle', '{n} triangles', { n: number(s.faces) }) : '') : s.count ? tn(s.count, '{n} point', '{n} points', { n: number(s.count) }) : ''
  const named = /\(\s*\d+(?:\.\d+)?\s*mm\s*\)/i.test(s.name)
  return [count, s.spacing && !named ? `${number(s.spacing)} mm` : ''].filter(Boolean).join(' · ')
}

export function renderRevo() {
  const box = $('#revo')
  box.hidden = !watching || !scans.length
  if (box.hidden) return
  const shown = scans.slice(0, all ? MANY : FEW)
  $('#revo-list').innerHTML = shown
    .map((s, i) => {
      const odd = s.project.known ? '' : ` title="${esc(t('Saved by Revo Scan {version}, a version this app has not seen yet: read where it can be.', { version: s.project.version || '?' }))}"`
      return `<li class="revo-item${s.fresh ? ' fresh' : ''}"${odd}>
        ${s.project.preview ? `<img class="revo-pic" src="/api/revo/preview/${encodeURIComponent(s.project.id)}" alt="" loading="lazy">` : '<span class="revo-pic"></span>'}
        <span class="revo-t">
          <span class="revo-n"><b>${esc(s.project.name)}</b>${s.fresh ? ` <span class="revo-new">${esc(t('New'))}</span>` : ''}${s.project.known ? '' : ' <span class="revo-odd">?</span>'}</span>
          <span class="revo-s" title="${esc(s.name)}">${esc(s.name)}</span>
          <span class="dim small revo-c">${esc(line(s))}</span>
        </span>
        <span class="revo-acts">
          <button type="button" class="small" data-revo="clean" data-i="${i}">${esc(t('Clean it'))}</button>
          <button type="button" class="small" data-revo="model" data-i="${i}">${esc(t('Model it'))}</button>
          <button type="button" class="small ghost" data-revo="inspect" data-i="${i}">${esc(t('Inspect it'))}</button>
        </span>
      </li>`
    })
    .join('')
  const more = $('#revo-more')
  more.hidden = scans.length <= FEW
  more.textContent = all ? t('Show fewer') : t('Show all ({n})', { n: Math.min(scans.length, MANY) })
}

/** The details the next scan dropped would have, for a scan taken from Revo Scan. */
function details(purpose) {
  return {
    ...nextDetails(),
    purpose,
    description: $('#next-desc').value.trim(),
    tolerance: $('#next-tol').value || null,
    agent: $('#next-agent').checked ? 'external' : null,
    ...(purpose === 'clean' && $('#next-clean').value ? { cleanPreset: $('#next-clean').value } : {}),
  }
}

async function take(s, purpose, { start = true } = {}) {
  const job = await api('/api/revo/take', { method: 'POST', body: JSON.stringify({ ...details(purpose), project: s.project.id, rel: s.rel, start }) })
  await refresh()
  select(job.id)
  return job
}

/** Inspect: the STEP of the part picked, the scan taken without starting, the STEP sent, then started. */
let inspecting = null
$('#revo-step').onchange = async () => {
  const file = $('#revo-step').files?.[0]
  $('#revo-step').value = ''
  const s = inspecting
  inspecting = null
  if (!file || !s) return
  if (!/\.(step|stp)$/i.test(file.name)) return notify(t('That is not a STEP file.'), { bad: true })
  let job = null
  try {
    job = await take(s, 'inspect', { start: false })
    const r = await fetch(`/api/jobs/${job.id}/files/${encodeURIComponent(file.name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || r.statusText)
    await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
    await refresh()
  } catch (err) {
    if (job) await api(`/api/jobs/${job.id}?forever`, { method: 'DELETE' }).catch(() => {})
    await refresh()
    fail(err)
  }
}

$('#revo-list').onclick = async (e) => {
  const b = e.target.closest('button[data-revo]')
  if (!b) return
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.i)]
  if (!s) return
  if (!state.settings?.engine?.consent) return notify(t('Start the engine first, then take the scan from Revo Scan.'), { bad: true })
  if (b.dataset.revo === 'inspect') {
    inspecting = s
    return $('#revo-step').click()
  }
  // Modelling: the CAD purpose chosen under "What is it for?" (checking against a part is "Inspect it").
  const cad = purposeNow() === 'clean' ? $('#next-purpose').value : purposeNow()
  b.disabled = true
  try {
    await take(s, b.dataset.revo === 'clean' ? 'clean' : cad === 'inspect' ? 'cad' : cad)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

$('#revo-more').onclick = () => {
  all = !all
  renderRevo()
}

/** A scan Revo Scan has just fused (the service's { type: 'revo' }): said, and the list read again. */
export function onRevoScan(scan) {
  notify(t('A new scan from Revo Scan: {name}', { name: `${scan.project.name} · ${scan.name}` }))
  loadRevo()
}

// Read at the start, and again now and then for scans taken away or the watching switched in Settings.
loadRevo()
setInterval(loadRevo, 30000)
