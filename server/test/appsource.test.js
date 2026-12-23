// SPDX-License-Identifier: AGPL-3.0-only
// The app's own source in every installer (desktop/build/after-pack.cjs): each tracked file is named as going in or
// as staying behind, and the zip made from this checkout holds the code and the licence and none of the papers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const { appSource, appSourceNote, unlistedSource } = createRequire(import.meta.url)('../../desktop/build/after-pack.cjs')

/** The tracked files, or null where this is not a git checkout (the source zip unpacked, say). */
function tracked() {
  try {
    return execFileSync('git', ['-C', repo, 'ls-files', '-z'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean)
  } catch {
    return null
  }
}
const files = tracked()
const skip = files ? false : 'not a git checkout'

test('a file is in the source zip or named as staying behind, never neither', () => {
  assert.deepEqual(unlistedSource(['server/src/main.js', 'docs/api/http.md', 'LICENSE', 'AUDIT.md', 'docs/capture-usb.md']), [])
  assert.deepEqual(unlistedSource(['NEW-PLAN.md', 'docs/new-notes.md', 'tools/x.js', 'LICENSE.txt']), ['NEW-PLAN.md', 'docs/new-notes.md', 'tools/x.js', 'LICENSE.txt'])
})

test('every tracked file of this checkout is named (SOURCE or PAPERS in after-pack.cjs)', { skip }, () => {
  assert.deepEqual(unlistedSource(files), [])
})

test('the zip holds the code, the build and the licence, and none of the papers', { skip }, () => {
  const staged = () => execFileSync('git', ['-C', repo, 'ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const before = staged()
  const { commit, changed, zip } = appSource(repo)
  assert.match(commit, /^[0-9a-f]{40}$/)
  assert.ok(Array.isArray(changed))
  assert.equal(zip.subarray(0, 2).toString('latin1'), 'PK')
  // A zip names each file unpacked, in its own header.
  const has = (name) => zip.includes(Buffer.from(`scan2cad-local-${commit.slice(0, 7)}/${name}`))
  for (const name of ['LICENSE', 'COMMERCIAL.md', 'NOTICE.md', 'README.md', 'server/src/main.js', 'server/package-lock.json', 'server/test/appsource.test.js', 'desktop/main.cjs', 'desktop/build/after-pack.cjs', 'desktop/electron-builder.yml', 'scripts/setup.ps1', 'native/revopoint-hid/s2c-revopoint.c', 'engine.json']) {
    assert.ok(has(name), `${name} is missing`)
  }
  for (const name of ['AUDIT.md', 'CAPTURE.md', 'PLAN.md', 'docs/licensing-plan.md', 'docs/capture-usb.md', 'server/node_modules/', 'engine/']) {
    assert.ok(!has(name), `${name} is in it`)
  }
  assert.equal(staged(), before, "the checkout's own index is left alone")
})

test('APP-SOURCE.txt names the commit, says when the build held uncommitted work, and says when the source is missing', () => {
  const commit = 'a'.repeat(40)
  assert.match(appSourceNote({ commit, changed: [] }), new RegExp(`commit ${commit}\\n`))
  assert.match(appSourceNote({ commit, changed: ['server/src/x.js', 'server/src/y.js'] }), /with 2 files changed or added since and not yet committed/)
  assert.match(appSourceNote(null), /without the app's source/)
  assert.doesNotMatch(appSourceNote(null), /app-source\.zip/)
})
