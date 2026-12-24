// SPDX-License-Identifier: AGPL-3.0-only
// The engine's recovery copies of a deleted part (docs/licensing-plan.md,
// section 11). Banana Scan's page writes its session, the scan's file with it,
// into its browser storage as it works, for a page that crashes, and keeps what
// closed pages left for up to two weeks. The app has checkpoints of its own and
// uses none of these, so after a part is deleted for good, by hand or by the
// trash's week, they go too. The copies do not say whose part they hold: those
// no open page holds go, all or by age, and the open page's own once it holds
// nothing. Nothing in the engine is changed; its database is only cleared of
// its records.

/* global indexedDB -- the engine page has it; forget() runs there */

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { ENGINE_OUT_DIR } from './config.js'
import { emptyOut } from './engine.js'
import { TRASH_DAYS } from './jobs.js'

/** The page's database of them, and the name of the lock an open page holds on its own (engine/src/app/recoveryStorage.ts). */
export const COPIES = { db: 'banana-scan-recovery', list: 'info', lock: 'banana-scan-recovery:' }

/**
 * Runs in the engine's page: the copies older than `olderThanMs` taken away, but those an open page holds; `own` takes
 * those as well. Returns { gone, held }, or null where the page keeps none. Never makes the database.
 */
async function forget({ db: name, list, lock, olderThanMs, own }) {
  if (!(await indexedDB.databases()).some((d) => d.name === name)) return null
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open(name)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  try {
    const stores = [...db.objectStoreNames]
    if (!stores.includes(list)) return null
    const locks = await navigator.locks?.query()
    const held = new Set((locks?.held ?? []).map((l) => l.name))
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite')
      const out = { gone: 0, held: 0 }
      tx.oncomplete = () => resolve(out)
      tx.onabort = () => reject(tx.error)
      const rows = tx.objectStore(list).openCursor()
      rows.onsuccess = () => {
        const at = rows.result
        if (!at) return
        const age = Date.now() - (at.value?.savedAt ?? 0)
        if (age >= olderThanMs) {
          if (!own && held.has(lock + at.key)) out.held++
          else {
            for (const s of stores) tx.objectStore(s).delete(at.key)
            out.gone++
          }
        }
        at.continue()
      }
    })
  } finally {
    db.close()
  }
}

/** The expression for the page (browser.js, engine-window.cjs evaluate). */
export const forgetExpression = (opts = {}) => `(${forget})(${JSON.stringify({ ...COPIES, olderThanMs: 0, own: false, ...opts })})`

const WEEK_MS = TRASH_DAYS * 864e5
/** How long the page is given to clear them. */
const ANSWER_MS = 15000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export class EngineCopies {
  /**
   * engine: the service's Engine. file: where it is kept that copies are still to go, for when no page is open.
   * idle(): whether nothing holds the engine's session (no run, no part open in Studio, live or in Banana Scan).
   * settleMs: after the session is emptied, until the page has written that (it looks every 2 s).
   */
  constructor({ engine, file, idle = () => false, log = () => {}, settleMs = 3000 }) {
    Object.assign(this, { engine, file, idle, log, settleMs })
  }

  async #open() {
    return Boolean(this.engine.client && (await this.engine.browser?.alive?.().catch(() => false)))
  }

  #due(on) {
    try {
      if (on) {
        fs.mkdirSync(path.dirname(this.file), { recursive: true })
        writeFileAtomic(this.file, JSON.stringify({ since: new Date().toISOString() }))
      } else fs.rmSync(this.file, { force: true })
    } catch (err) {
      this.log(`The engine's recovery copies: ${err.message}`)
    }
  }

  async #forget(opts) {
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('the engine page did not answer')), ANSWER_MS)
    })
    const r = await Promise.race([this.engine.browser.evaluate(forgetExpression(opts)), late]).finally(() => clearTimeout(timer))
    if (r?.gone) this.log(`${r.gone} of the engine's recovery copies deleted`)
    return r
  }

  /**
   * After a part was deleted for good: 'now' when its copies are gone, 'later' when they go as the engine's page next
   * opens (none is open, it holds a part being worked on, or it did not answer). Never throws.
   */
  async forgetNow() {
    // Kept as still to do until it is done: a crash or a page lost in between leaves it to the next opening.
    this.#due(true)
    try {
      if (!(await this.#open())) return 'later'
      await this.#forget()
      if (!this.idle()) return 'later'
      // The page's own copy is of the last part it held, which may be this one: the session emptied, then it too.
      await this.engine.call('session_reset', { discard: true })
      // Files its runs left with no path given: the app's own folder of them, never one a caller gave.
      if (this.engine.outDir === ENGINE_OUT_DIR) emptyOut(ENGINE_OUT_DIR, { keptMs: -1 })
      await sleep(this.settleMs)
      if (!this.idle()) return 'later'
      await this.#forget({ own: true })
      this.#due(false)
      return 'now'
    } catch (err) {
      this.log(`The engine's recovery copies could not be deleted yet: ${err.message}`)
      return 'later'
    }
  }

  /** The engine's page has opened: what is still to go goes, and copies older than the trash keeps a part. Never throws. */
  async opened() {
    try {
      const due = fs.existsSync(this.file)
      await this.#forget({ olderThanMs: due ? 0 : WEEK_MS })
      if (due) this.#due(false)
    } catch (err) {
      this.log(`The engine's recovery copies were not looked through: ${err.message}`)
    }
  }
}
