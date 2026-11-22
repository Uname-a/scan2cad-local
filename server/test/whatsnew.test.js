// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Help › What's new (whatsnew.js): the changelog's section for the version running.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sectionOf, whatsNew, CHANGELOG_FILE } from '../src/whatsnew.js'

const log = ['# Changelog', '', '## Unreleased', '', '- **Next.** Coming.', '', '## 0.10.0 — 2026-11-22', '', '- **Faces.** Read off the scan,', '  shown coloured.', '- Second.', '', '## 0.9.0 — 2026-11-18', '', '- Older.'].join('\r\n')

test('a version’s section: its date and its items, continued lines joined', () => {
  assert.deepEqual(sectionOf(log, '0.10.0'), { version: '0.10.0', date: '2026-11-22', items: ['**Faces.** Read off the scan, shown coloured.', 'Second.'] })
  assert.deepEqual(sectionOf(log, '0.9.0').items, ['Older.'])
})

test('a build with no section of its own shows Unreleased; no changelog, nothing', () => {
  assert.deepEqual(sectionOf(log, '0.11.0-dev'), { version: 'Unreleased', date: null, items: ['**Next.** Coming.'] })
  assert.equal(sectionOf('# Changelog', '1.0.0'), null)
  assert.equal(whatsNew('1.0.0', 'no/such/CHANGELOG.md'), null)
})

test('the changelog the app ships is found and read', () => {
  const w = whatsNew('0.10.0', CHANGELOG_FILE)
  assert.equal(w.version, '0.10.0')
  assert.ok(w.items.length > 5)
})
