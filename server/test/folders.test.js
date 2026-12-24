// SPDX-License-Identifier: AGPL-3.0-only
// The folders the desktop app gives its service (desktop/folders.cjs): from the sources the ones the environment
// names, installed always the app's own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const { appFolders } = createRequire(import.meta.url)('../../desktop/folders.cjs')

const resources = path.resolve('app')
const documents = path.resolve('docs')
const own = { engine: path.join(resources, 'engine'), root: resources, data: path.join(documents, 'Scan2CAD'), llama: null }
/** Installed, the model runner is the one the installer put beside the app; from the sources the service finds the checkout's. */
const installed = { ...own, llama: path.join(resources, 'llama') }
const env = { SCANLOCAL_ENGINE_DIR: path.resolve('other-engine'), SCANLOCAL_ROOT: path.resolve('other-root'), SCANLOCAL_DATA_DIR: path.resolve('other-data'), SCANLOCAL_LLAMA_DIR: path.resolve('other-llama') }

test('nothing set, or set empty: the app\'s own, installed or from the sources', () => {
  for (const [packaged, its] of [[true, installed], [false, own]]) {
    assert.deepEqual(appFolders({ packaged, env: {}, resources, documents }), its)
    assert.deepEqual(appFolders({ packaged, env: { SCANLOCAL_ENGINE_DIR: '', SCANLOCAL_ROOT: '', SCANLOCAL_DATA_DIR: '', SCANLOCAL_LLAMA_DIR: '' }, resources, documents }), its)
  }
})

test('from the sources a folder already set is kept; the engine is looked for under a root that is', () => {
  assert.deepEqual(appFolders({ packaged: false, env, resources, documents }), { engine: env.SCANLOCAL_ENGINE_DIR, root: env.SCANLOCAL_ROOT, data: env.SCANLOCAL_DATA_DIR, llama: env.SCANLOCAL_LLAMA_DIR })
  assert.deepEqual(appFolders({ packaged: false, env: { SCANLOCAL_ENGINE_DIR: env.SCANLOCAL_ENGINE_DIR }, resources, documents }), { ...own, engine: env.SCANLOCAL_ENGINE_DIR })
  assert.equal(appFolders({ packaged: false, env: { SCANLOCAL_ROOT: env.SCANLOCAL_ROOT }, resources, documents }).engine, path.join(env.SCANLOCAL_ROOT, 'engine'))
})

test('an installed app takes none of them from the environment', () => {
  assert.deepEqual(appFolders({ packaged: true, env, resources, documents }), installed)
})

test('main.cjs gives the service what was chosen, and the installer carries the file', () => {
  const read = (f) => fs.readFileSync(new URL(`../../desktop/${f}`, import.meta.url), 'utf8')
  const main = read('main.cjs')
  for (const [name, key] of [['ENGINE_DIR', 'engine'], ['ROOT', 'root'], ['DATA_DIR', 'data']]) {
    assert.deepEqual(main.match(new RegExp(`process\\.env\\.SCANLOCAL_${name} = .*`, 'g'))?.map((l) => l.trim()), [`process.env.SCANLOCAL_${name} = folders.${key}`])
  }
  assert.deepEqual(main.match(/.*SCANLOCAL_LLAMA_DIR.*/g)?.map((l) => l.trim()), ['if (folders.llama) process.env.SCANLOCAL_LLAMA_DIR = folders.llama'])
  assert.match(main, /appFolders\(\{ packaged, env: process\.env/)
  assert.match(read('electron-builder.yml'), /^ {2}- folders\.cjs\r?$/m)
})
