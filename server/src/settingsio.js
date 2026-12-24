// SPDX-License-Identifier: AGPL-3.0-only
// Settings and presets that move (PLAN PRO-3): a shop sets one computer up,
// saves its settings to a file and reads them on the rest. What belongs to
// the one computer or the one person stays behind: the keys and the addresses
// they go to, what was agreed to (sending a part to a model, a model in the
// cloud taking over), the folders, the browser, the setup, and where updates
// come from; and what would spend, send or delete without asking: the inbox
// on or off, the clean-up, hidden names, the prices, a higher spend limit.
// A file read in is held to the same checks as a patch from Settings
// (settings.js update), and can set nothing else.

import { DEFAULTS, LOGO_MAX_BYTES, logoKind } from './settings.js'

export const KIND = 'scan2cad-local-settings'
export const VERSION = 1
/** A file read in: the settings and a logo at most. */
export const MAX_BYTES = 2 * LOGO_MAX_BYTES + 1_000_000

/**
 * What stays on its own computer, as paths into DEFAULTS. And what would switch on spending, sending or deleting
 * without a word (AUDIT-2026-11-30 S7): the inbox on or off (each scan in it a run), the clean-up, which names are
 * hidden from the model, and the prices the spend limits are reckoned with. The add-ons too: each is switched on by
 * the person on the computer it runs on (and each scanner program's projects folder is a path of this computer, and what
 * fusion runs on is this computer's card), and so is
 * the watched folder (watched.js, CLEANUP.md K77): a path of this computer, its scans cleaned without a word.
 */
const STAYS = new Set(['keys', 'engine', 'setup', 'inbox.folder', 'inbox.results', 'inbox.enabled', 'watched', 'addons', 'scanners', 'capture', 'updates.feed', 'report.logo', 'fallback.cloudOk', 'calibration.use', 'ui.language', 'printers', 'cleanup', 'privacy', 'prices'])
/** Lists put together by name, not replaced: this computer's own stay beside the ones read in, which win. */
const KEYED = {
  presets: (p) => String(p?.name ?? '').toLowerCase(),
  'calibration.list': (c) => c?.id,
}
/** The spend limits, 0 for none: a file read in may lower one, never raise it (AUDIT-2026-11-30 S7). */
const LIMITS = ['maxCostUsd', 'maxMonthUsd', 'maxRunMTokens']

/** The settings of data that may move, in the shape of DEFAULTS and nothing more. */
function portable(data, shape = DEFAULTS, at = '') {
  const out = {}
  for (const [k, def] of Object.entries(shape)) {
    const key = at ? `${at}.${k}` : k
    if (STAYS.has(key) || data === null || typeof data !== 'object' || !Object.hasOwn(data, k)) continue
    const v = data[k]
    if (def !== null && typeof def === 'object' && !Array.isArray(def)) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) out[k] = portable(v, def, key)
    } else out[k] = structuredClone(v)
  }
  return out
}

/** The settings file: what moves of these settings, and the reports' logo. */
export function exportSettings(settings, { version = null, now = new Date() } = {}) {
  const logo = settings.logo()
  return { kind: KIND, version: VERSION, app: version, saved: now.toISOString(), settings: portable(settings.get()), logo: logo ? logo.data.toString('base64') : null }
}

const bad = (msg) => Object.assign(new Error(msg), { status: 400 })

/**
 * A settings file read in: checked whole before anything is changed. Returns { view, askAgain }: askAgain where a model
 * the file names is not the one agreed to here, so the app asks before anything is sent to it.
 */
export function importSettings(settings, file) {
  if (file === null || typeof file !== 'object' || Array.isArray(file) || file.kind !== KIND) throw bad('This is not a settings file saved by Scan2CAD Local.')
  if (!Number.isInteger(file.version) || file.version < 1) throw bad('This settings file cannot be read: it does not say its version.')
  if (file.version > VERSION) throw bad('This settings file was saved by a newer version of the app. Update this copy first.')
  let logo = null
  if (typeof file.logo === 'string' && file.logo) {
    logo = Buffer.from(file.logo, 'base64')
    try {
      logoKind(logo)
    } catch (err) {
      throw bad(err.message)
    }
  }
  const patch = portable(file.settings)
  const here = settings.get()
  for (const [key, id] of Object.entries(KEYED)) {
    const [a, b] = key.split('.')
    const held = b ? patch[a] : patch
    const name = b ?? a
    if (!held || !Object.hasOwn(held, name)) continue
    const given = Array.isArray(held[name]) ? held[name].filter((x) => x !== null && typeof x === 'object') : []
    const taken = new Set(given.map(id))
    const own = (b ? here[a][b] : here[a]).filter((x) => !taken.has(id(x)))
    // Past the most a list holds, presets keep the first and the rest the last: the ones read in, either way.
    held[name] = key === 'presets' ? [...given, ...own] : [...own, ...given]
  }
  // A spend limit read in is taken only where it is the lower one: a file can neither raise a limit nor take it away.
  for (const k of LIMITS) {
    if (!patch.llm || !Object.hasOwn(patch.llm, k)) continue
    const given = patch.llm[k]
    if (typeof given !== 'number' || !Number.isFinite(given) || given < 0) {
      delete patch.llm[k]
      continue
    }
    const limit = (v) => (Number(v) > 0 ? Number(v) : Infinity)
    const lower = Math.min(limit(given), limit(here.llm[k]))
    patch.llm[k] = lower === Infinity ? 0 : lower
  }
  // Who a part is sent to: agreed to per computer, so another model than the one here is asked about again, and so
  // is the AI model switched on by the file where it was off here (AUDIT-2026-11-30 S7).
  const sentTo = (d) => JSON.stringify([d.llm, d.reviewer, d.fallback].map((m) => [m.enabled ?? true, m.provider, m.model]))
  const before = sentTo(here)
  const modelWasOn = here.pipeline.useLlm !== false
  settings.update(patch)
  const now = settings.get()
  const askAgain = now.engine.consent && (sentTo(now) !== before || (!modelWasOn && now.pipeline.useLlm !== false))
  if (askAgain) settings.update({ engine: { consent: false } })
  if (logo) settings.setLogo(logo)
  return { view: settings.publicView(), askAgain: Boolean(askAgain) }
}
