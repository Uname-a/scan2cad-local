// SPDX-License-Identifier: AGPL-3.0-only
// What every part of the window shares: the app's state, the part shown, the
// 3D view, and the service's API. It imports no other part of the window, and
// waits for the language, so whatever imports it runs on a translated page.

import { num } from '../format.js'
import { loadLanguage, pickLanguage, t, translatePage } from '../i18n.js'
import { watchLengths } from '../lengthfield.js'
import { inches, len, saySizes, setSizes, unitWord } from '../lengths.js'

export const $ = (s) => document.querySelector(s)
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const desktop = Boolean(window.scan2cad?.desktop)

// The page in the language chosen in Settings, else this computer's (i18n.js),
// before anything is written into it; and at the level of detail chosen.
{
  let ui = {}
  try {
    ui = (await (await fetch('/api/state')).json()).settings?.ui ?? {}
  } catch {
    /* this computer's language, Simple */
  }
  await loadLanguage(pickLanguage(ui.language ?? 'auto', navigator.languages))
  translatePage()
  // Lengths in the unit chosen in Settings (lengths.js): before anything is written, and the boxes they are typed in.
  setSizes(ui.sizes)
  watchLengths()
  document.body.dataset.level = ui.level === 'engineer' ? 'engineer' : 'simple'
}

export const level = () => document.body.dataset.level

// The 3D view, made on first use: loaded on its own, so a machine without
// WebGL still gets the rest of the page.
export let viewer = null
export const setViewer = (v) => (viewer = v)
/** A signed length as shown: "+0.34 mm", "−1.2 mm", "0.00 mm" (the sign of the rounded value); "+0,34 mm" in German, "+0.0134 in" in inches. */
export const mmText = (v) => {
  if (inches()) return `${/[1-9]/.test(len(Math.abs(v), 2)) ? (v > 0 ? '+' : '−') : ''}${len(Math.abs(v), 2)} ${unitWord()}`
  const d = Math.abs(v) < 1 ? 2 : 1
  const s = Math.abs(v).toFixed(d)
  return `${Number(s) === 0 ? '' : v > 0 ? '+' : '−'}${num(Number(s), d)} mm`
}
export const FINISHED = ['done', 'target_reached', 'not_done', 'changed']

export let state = null
export const setState = (v) => (state = v)
export let selected = null
export const setSelected = (v) => (selected = v)
export let detail = null
export const setDetail = (v) => (detail = v)
/**
 * The job on screen, when its detail is the one loaded: null while another part picked is still loading, its name
 * already in the head, so the head's buttons do not act on the part shown before (AUDIT-2026-11-30 U3).
 */
export const shownJob = () => (detail && detail.job?.id === selected ? detail.job : null)

export async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
  if (isStale(res.status, body)) throw staleError()
  if (!res.ok) throw Object.assign(new Error(saySizes(body?.error || body || res.statusText)), body?.code ? { code: body.code } : {})
  return body
}

// In a browser, the page holds the token of the service's launch it was opened
// from (a cookie). Started again, the service has a new one, and every call is
// refused: said once, over the page, rather than in a message per call.
export let stale = false
/** A refusal for the token itself (the service's 401 with code 'token'), not for anything else. */
export const isStale = (status, body) => status === 401 && body?.code === 'token'
export function staleError() {
  if (!stale) {
    stale = true
    $('#stale-token').hidden = false
  }
  // quiet: fail() shows no message for it; the notice says it.
  return Object.assign(new Error(t('The app restarted: open its new address.')), { quiet: true })
}
