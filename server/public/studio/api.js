// SPDX-License-Identifier: AGPL-3.0-only
// Studio's window and the service: which part it is about, from its address
// (/studio.html#job=…), and calls to the API with JSON in and out.

import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'

/** The part this window is about, or null where its address names none. */
export const jobId = /(?:^#|&)job=([\w-]+)/.exec(location.hash)?.[1] ?? null

const full = (path) => (path.startsWith('/') ? path : `/api/jobs/${jobId}/${path}`)

async function answer(path, opts = {}) {
  let res
  try {
    res = await fetch(full(path), opts)
  } catch {
    throw Object.assign(new Error(t('Scan2CAD Local does not answer: is it still running?')), { status: 0, code: 'offline' })
  }
  if (res.ok) return res
  const body = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => null) : null
  const code = body?.code ?? null
  // The service started again has another token, and this window the old one (app/core.js says the same).
  const text = code === 'token' ? t('The app restarted: open its new address.') : saySizes(body?.error) || res.statusText || String(res.status)
  throw Object.assign(new Error(text), { status: res.status, code, ...(body?.state ? { state: body.state } : {}) })
}

/**
 * JSON from the API. path: from the root ('/api/state'), or under this part ('studio', 'studio/call'). opts.body: an
 * object to send, which makes it a POST. Throws an Error with .status (0: no answer at all) and .code on a refusal,
 * and .state where the part was opened afresh (code 'lost').
 */
export async function api(path, { body, method = body === undefined ? 'GET' : 'POST', ...more } = {}) {
  const res = await answer(path, { method, ...more, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  return res.json()
}

/** A file's bytes, or null where it is not there. */
export async function bytes(path) {
  try {
    return await (await answer(path)).arrayBuffer()
  } catch (err) {
    if (err.status === 404) return null
    throw err
  }
}
