// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The key each local model runner was started with (localModels.js BuiltIn),
// by the exact address it answers on. The app's own model calls (llm.js) look
// it up, so a runner started with --api-key answers this app and no other
// program on the computer; the key goes to that one address only.

const keys = new Map()
const norm = (url) => String(url ?? '').replace(/\/+$/, '')

export function setRunnerKey(baseUrl, key) {
  if (key) keys.set(norm(baseUrl), key)
  else keys.delete(norm(baseUrl))
}

export function runnerKeyFor(baseUrl) {
  return keys.get(norm(baseUrl)) ?? null
}
