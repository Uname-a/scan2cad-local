// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Engine updates in the service (docs/engine-updates.md; the package and the folders: enginepack.js): which engine
// runs, installing a package, switching the running engine to it once nothing uses the engine, and falling back to
// the engine before it (else the bundled one) when the new one does not start or pair.
//
// The switch stops the engine's server and its page (engine.stop), points the engine at the new folder, and starts
// both again when the engine was running: the app itself keeps running. It waits while a part is built, a scan waits
// in the queue, or a part is open live or in Banana Scan's own window; idle() is called as those change.

import fs from 'node:fs'
import path from 'node:path'
import { EnginePackageError, chooseEngine, installPackage, markFailed, markProven, readInfo, readKeys, sourceOf, useBundled } from './enginepack.js'

export class EngineUpdates {
  /**
   * engine: the service's Engine (dir, stop, ensurePage, onPairFailed, onPaired, browser)
   * busy(): why the engine cannot be switched now (a sentence), or null
   * keys: update-keys.json's "keys" ({ current, spare }: base64 DER public keys)
   * wantRunning(): whether to start the engine again after a switch (the person consented to it)
   */
  constructor({ engine, enginesDir, bundledDir, appVersion, keys, busy = () => null, wantRunning = () => true, log = () => {}, onChange = () => {} }) {
    this.engine = engine
    this.enginesDir = enginesDir
    this.bundledDir = bundledDir
    this.appVersion = appVersion
    this.keys = readKeys(keys)
    this.busy = busy
    this.wantRunning = wantRunning
    this.log = log
    this.onChange = onChange
    /** 'idle' | 'installing' | 'waiting' (installed, switched once nothing uses the engine) | 'switching' */
    this.status = 'idle'
    /** The last thing worth saying: { kind: 'installed' | 'fell-back' | 'refused' | 'error', ... }. */
    this.last = null
    this.choice = null
    this.switching = null
  }

  /** At start: the engine chosen, and told how to fall back. */
  start() {
    this.choice = chooseEngine({ enginesDir: this.enginesDir, bundledDir: this.bundledDir, appVersion: this.appVersion, keys: this.keys })
    this.engine.dir = this.choice.dir
    this.engine.onPairFailed = (err) => this.#pairFailed(err)
    this.engine.onPaired = () => this.#paired()
    const c = this.choice
    if (c.which === 'installed') this.log(`Engine: the installed Banana Scan ${c.info.commit.slice(0, 7)} (${c.info.date.slice(0, 10)}${c.info.signed ? '' : ', not signed by the maker'}${c.proven ? '' : ', first start'})`)
    else if (c.reason && c.reason !== 'none') this.log(`Engine: the installed Banana Scan ${c.passedOver.slice(0, 7)} passed over (${c.reason}${c.problem ? `: ${c.problem}` : ''}); the built-in one runs`)
    return c
  }

  /** The complete source of the engine running: its own engine-source.zip (an update), else the bundled one's. */
  source() {
    return sourceOf(this.choice?.dir ?? this.bundledDir)?.zip ?? null
  }

  get keysSetUp() {
    return this.keys.length > 0
  }

  /** The bundled engine's commit and date: its ENGINE.json (the installer writes it), else the pin beside a checkout's engine/. */
  bundledInfo() {
    const info = readInfo(this.bundledDir)
    if (info) return info
    try {
      const pin = JSON.parse(fs.readFileSync(path.join(path.dirname(this.bundledDir), 'engine.json'), 'utf8'))
      return { commit: pin.commit ?? null, date: null }
    } catch {
      return null
    }
  }

  /** What Settings → Updates shows. */
  view() {
    const c = this.choice ?? chooseEngine({ enginesDir: this.enginesDir, bundledDir: this.bundledDir, appVersion: this.appVersion, keys: this.keys })
    const bundled = this.bundledInfo()
    const info = c.which === 'bundled' ? bundled : c.info
    const pending = this.status === 'idle' ? null : (this.pending ?? null)
    return {
      status: this.status,
      running: { which: c.which, commit: info?.commit ?? null, date: info?.date ?? null, signed: c.which === 'bundled' ? 'bundled' : c.info?.signed ?? null, source: Boolean(sourceOf(c.dir)) },
      bundled: { commit: bundled?.commit ?? null, date: bundled?.date ?? null },
      pending,
      waitingFor: this.status === 'waiting' ? this.busy() : null,
      last: this.last,
      canUseBundled: c.which === 'installed',
    }
  }

  #set(change) {
    Object.assign(this, change)
    this.onChange(this.view())
  }

  /**
   * A package file installed; switched to at once when nothing uses the engine, else once nothing does. Refusals
   * come back as { ok: false, code, error } (code 'unsigned': ask the person, then again with allowUnsigned).
   */
  async install(file, { allowUnsigned = false } = {}) {
    if (this.status === 'installing' || this.status === 'switching') return { ok: false, code: 'busy', error: 'An engine update is already being installed.' }
    // A file on this computer: a network path (\\host\share, //host) would make Windows sign in to that host.
    if (typeof file !== 'string' || !file || /^[\\/]{2}/.test(file) || !path.isAbsolute(file)) return { ok: false, code: 'missing', error: 'Pick a package file on this computer.' }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { ok: false, code: 'missing', error: 'No such file.' }
    this.#set({ status: 'installing' })
    let got
    try {
      got = await installPackage({ file, keys: this.keys, enginesDir: this.enginesDir, appVersion: this.appVersion, bundled: readInfo(this.bundledDir), allowUnsigned })
    } catch (err) {
      const code = err instanceof EnginePackageError ? err.code : 'error'
      if (code !== 'unsigned') this.log(`Engine update ${path.basename(file)} refused (${code}): ${err.message}`)
      this.#set({ status: 'idle', last: code === 'unsigned' ? this.last : { kind: 'refused', code, error: err.message } })
      return { ok: false, code, error: err.message }
    }
    this.log(`Engine update installed: Banana Scan ${got.commit.slice(0, 7)} (${got.date.slice(0, 10)}), ${got.signed ? `signed by the ${got.signed} key` : 'NOT signed by the maker (the person said yes)'}, in ${got.dir}`)
    this.#set({ status: 'waiting', pending: { commit: got.commit, date: got.date, signed: got.signed }, last: { kind: 'installed', commit: got.commit, date: got.date, signed: got.signed } })
    await this.idle()
    return { ok: true, ...this.view() }
  }

  /** "Use the built-in engine": the installed one set aside, and the bundled one switched to once nothing uses the engine. */
  async useBundled() {
    useBundled(this.enginesDir)
    this.log('Engine: back to the built-in Banana Scan, as asked')
    this.#set({ status: 'waiting', pending: { commit: readInfo(this.bundledDir)?.commit ?? null, bundled: true }, last: null })
    await this.idle()
    return this.view()
  }

  /** Something that used the engine finished: a switch waiting is made now if nothing else does. */
  async idle() {
    if (this.status !== 'waiting' || this.busy()) {
      if (this.status === 'waiting') this.onChange(this.view())
      return
    }
    this.switching ??= this.#switch().finally(() => {
      this.switching = null
    })
    return this.switching
  }

  async #switch() {
    this.#set({ status: 'switching' })
    const was = this.choice
    const next = chooseEngine({ enginesDir: this.enginesDir, bundledDir: this.bundledDir, appVersion: this.appVersion, keys: this.keys })
    const restart = Boolean(this.engine.client) || this.wantRunning()
    try {
      if (next.dir !== was?.dir) {
        this.log(`Engine: switching from ${was?.which ?? '?'} ${was?.info?.commit?.slice(0, 7) ?? ''} to ${next.which} ${next.info?.commit?.slice(0, 7) ?? ''}`.replace(/\s+/g, ' '))
        await this.engine.stop({ restarting: true })
        // The new page's files have the old ones' address: none of the old ones taken from the cache.
        await this.engine.browser?.clearCache?.()
        this.choice = next
        this.engine.dir = next.dir
      }
      if (restart) await this.engine.ensurePage()
    } catch (err) {
      this.log(`Engine: after the switch: ${err.message}`)
      if (this.last?.kind !== 'fell-back') this.last = { kind: 'error', error: err.message }
    } finally {
      this.#set({ status: 'idle', pending: null })
    }
  }

  /** The new engine started and paired: kept. */
  #paired() {
    const c = this.choice
    if (c?.which !== 'installed' || c.proven) return
    markProven(this.enginesDir, c.info.commit)
    this.choice = { ...c, proven: true }
    this.log(`Engine: Banana Scan ${c.info.commit.slice(0, 7)} started and paired; kept`)
  }

  /**
   * The engine did not start or pair. An installed one on its first start is marked failed and the one before it
   * (else the bundled one) chosen: its folder, for the engine to try once more. null: nothing to fall back to.
   */
  async #pairFailed(err) {
    const c = this.choice
    if (c?.which !== 'installed' || c.proven) return null
    const commit = c.info.commit
    markFailed(this.enginesDir, commit, err?.message)
    this.choice = chooseEngine({ enginesDir: this.enginesDir, bundledDir: this.bundledDir, appVersion: this.appVersion, keys: this.keys })
    this.log(`Engine: Banana Scan ${commit.slice(0, 7)} did not start (${err?.message}); back to the ${this.choice.which} one ${this.choice.info?.commit?.slice(0, 7) ?? ''}`.trim())
    this.last = { kind: 'fell-back', commit, error: String(err?.message ?? err), to: this.choice.which }
    this.onChange(this.view())
    await this.engine.browser?.clearCache?.()
    return this.choice.dir
  }
}
