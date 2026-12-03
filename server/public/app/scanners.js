// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner add-ons' scans beside the drop (CAPTURE.md Y11, the bridge):
// the scans each scanner program switched on in Settings › Add-ons has made,
// newest first, each with its project's picture, its point count and point
// distance, and "Clean it", "Model it", "Inspect it". A scan that lands while
// the app is open comes to the top marked new, and is said. The same list for
// every brand; the service only reads the programs' projects (server
// capture/bridge.js, capture/addons.js).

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

const number = (n) => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n)

/** The list as the service has it now, drawn. */
export async function loadScans() {
  try {
    scans = (await api('/api/scanners')).scans ?? []
  } catch {
    scans = []
  }
  renderScans()
}

/** Its points (a cloud) or triangles (a mesh), and the point distance unless the name says it already, "(0.30mm)". */
function line(s) {
  const count = s.kind === 'mesh' ? (s.faces ? tn(s.faces, '{n} triangle', '{n} triangles', { n: number(s.faces) }) : '') : s.count ? tn(s.count, '{n} point', '{n} points', { n: number(s.count) }) : ''
  const named = /\(\s*\d+(?:\.\d+)?\s*mm\s*\)/i.test(s.name)
  return [count, s.spacing && !named ? `${number(s.spacing)} mm` : ''].filter(Boolean).join(' · ')
}

export function renderScans() {
  const box = $('#scanners')
  box.hidden = !scans.length
  if (box.hidden) return
  const programs = [...new Set(scans.map((s) => s.software))]
  $('#scanners-h').textContent = programs.length === 1 ? t('From {software}', { software: programs[0] }) : t('From your scanners')
  const shown = scans.slice(0, all ? MANY : FEW)
  $('#scanners-list').innerHTML = shown
    .map((s, i) => {
      const odd = s.project.known ? '' : ` title="${esc(t('Saved by {software} {version}, a version this app has not seen yet: read where it can be.', { software: s.software, version: s.project.version || '?' }))}"`
      const where = programs.length > 1 ? `<span class="dim small scan-from">${esc(s.software)}</span>` : ''
      return `<li class="scan-item${s.fresh ? ' fresh' : ''}"${odd}>
        ${s.project.preview ? `<img class="scan-pic" src="/api/scanners/${encodeURIComponent(s.addon)}/preview/${encodeURIComponent(s.project.id)}" alt="" loading="lazy">` : '<span class="scan-pic"></span>'}
        <span class="scan-t">
          <span class="scan-n"><b>${esc(s.project.name)}</b>${s.fresh ? ` <span class="scan-new">${esc(t('New'))}</span>` : ''}${s.project.known ? '' : ' <span class="scan-odd">?</span>'}</span>
          <span class="scan-s" title="${esc(s.name)}">${esc(s.name)}</span>
          <span class="dim small scan-c">${esc(line(s))}</span>${where}
        </span>
        <span class="scan-acts">
          <button type="button" class="small" data-scan="clean" data-i="${i}">${esc(t('Clean it'))}</button>
          <button type="button" class="small" data-scan="model" data-i="${i}">${esc(t('Model it'))}</button>
          <button type="button" class="small ghost" data-scan="inspect" data-i="${i}">${esc(t('Inspect it'))}</button>
        </span>
      </li>`
    })
    .join('')
  const more = $('#scanners-more')
  more.hidden = scans.length <= FEW
  more.textContent = all ? t('Show fewer') : t('Show all ({n})', { n: Math.min(scans.length, MANY) })
}

/** The details the next scan dropped would have, for a scan taken from a scanner's program. */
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
  const job = await api(`/api/scanners/${encodeURIComponent(s.addon)}/take`, { method: 'POST', body: JSON.stringify({ ...details(purpose), project: s.project.id, rel: s.rel, start }) })
  await refresh()
  select(job.id)
  return job
}

/** Inspect: the STEP of the part picked, the scan taken without starting, the STEP sent, then started. */
let inspecting = null
$('#scanners-step').onchange = async () => {
  const file = $('#scanners-step').files?.[0]
  $('#scanners-step').value = ''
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

$('#scanners-list').onclick = async (e) => {
  const b = e.target.closest('button[data-scan]')
  if (!b) return
  const s = scans.slice(0, all ? MANY : FEW)[Number(b.dataset.i)]
  if (!s) return
  if (!state.settings?.engine?.consent) return notify(t('Start the engine first, then take the scan from {software}.', { software: s.software }), { bad: true })
  if (b.dataset.scan === 'inspect') {
    inspecting = s
    return $('#scanners-step').click()
  }
  // Modelling: the CAD purpose chosen under "What is it for?" (checking against a part is "Inspect it").
  const cad = purposeNow() === 'clean' ? $('#next-purpose').value : purposeNow()
  b.disabled = true
  try {
    await take(s, b.dataset.scan === 'clean' ? 'clean' : cad === 'inspect' ? 'cad' : cad)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

$('#scanners-more').onclick = () => {
  all = !all
  renderScans()
}

/** A scan a scanner's program has just made (the service's { type: 'scan-landed' }): said, and the list read again. */
export function onScanLanded(scan) {
  notify(t('A new scan from {software}: {name}', { software: scan.software, name: `${scan.project.name} · ${scan.name}` }))
  loadScans()
}

// Read at the start, and again now and then for scans taken away or an add-on switched in Settings.
loadScans()
setInterval(loadScans, 30000)
