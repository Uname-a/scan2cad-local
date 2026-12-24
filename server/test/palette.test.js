// SPDX-License-Identifier: AGPL-3.0-only
// The search of commands and "Find a setting" (public/app/match.js), and which version Ctrl + Z goes back to
// (public/app/versionbefore.js): what of STUDIO.md's phase 3 can be told without a page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matching, score } from '../public/app/match.js'
import { foundBy } from '../public/partsearch.js'
import { versionAfter, versionBefore, wentBack } from '../public/app/versionbefore.js'

test('every word typed must be found, a name’s start before a word’s start before a word’s middle, where it belongs last', () => {
  assert.equal(score('se', 'Settings'), 0)
  assert.equal(score('scan', 'New scan'), 1)
  assert.equal(score('an', 'New scan'), 2)
  assert.equal(score('tool', 'Measure', 'Tool'), 3)
  assert.equal(score('measure tool', 'Measure', 'Tool'), 3)
  assert.equal(score('measure nothing', 'Measure', 'Tool'), null)
  assert.equal(score('mesaure', 'Measure'), null, 'nothing guessed at')
  assert.equal(score('geometrie', 'Géométrie'), 0, 'without its accents')
  assert.equal(score('3d view', '3D view'), 1)
  const e = [{ name: 'Rescan' }, { name: 'Scan faces', off: 'Not now' }, { name: 'New scan' }, { name: 'Scanner' }, { name: 'Open a scan file' }]
  assert.deepEqual(
    matching('scan', e).map((x) => x.name),
    ['Scanner', 'New scan', 'Open a scan file', 'Rescan', 'Scan faces'],
  )
})

test('a part is found by what the list finds it by: its number, revision, customer, note and group, after what is called that', () => {
  const part = (job) => ({ name: job.name, more: 'Open part · Good', found: (q) => foundBy(job, q) })
  const list = [part({ name: 'hub.stl', fields: { partNumber: 'PH-7', revision: 'C2', customer: 'Smith & Sons', note: 'for the spare' }, group: 'Pump' }), part({ name: 'smith-arm.stl' }), { name: 'Settings' }]
  const names = (q) => matching(q, list).map((e) => e.name)
  for (const q of ['ph-7', 'c2', 'smith & sons', 'the spare', 'pump']) assert.deepEqual(names(q), ['hub.stl'], q)
  assert.deepEqual(names('smith'), ['smith-arm.stl', 'hub.stl'])
  assert.deepEqual(names('ph-8'), [])
})

test('the version before the last change: the newest, but not one that came after it, nor the part itself', () => {
  const edit = (...changes) => ({ at: 'x', changes })
  const how = (...changes) => (changes.length ? { kind: 'changed', changes } : { kind: 'built', changes: [] })
  const v = (n, h) => ({ n, finished: `t${n}`, how: h })
  const v1 = v(1, how())
  const v2 = v(2, how('a'))
  const v3 = v(3, how('b'))
  const now = (h, finished = 'now') => ({ finished, how: h })
  assert.equal(versionBefore({ now: null, versions: [] }), null)
  assert.equal(versionBefore({ now: now(how()), versions: [] }), null, 'never changed')
  assert.equal(versionBefore({ now: now(how('b')), versions: [v2, v1] }, [edit('a'), edit('b')]).n, 2)
  assert.equal(versionBefore({ now: now(how('a')), versions: [v1] }, [edit('a')]).n, 1)
  // Gone back to 2, the part as it was kept as 3: before 2 stands 1, and before 1 nothing.
  assert.equal(versionBefore({ now: now(how('a'), 't2'), versions: [v3, v2, v1] }, [edit('a')]).n, 1)
  assert.equal(versionBefore({ now: now(how(), 't1'), versions: [v3, v2, v1] }, []), null)
  // Gone back to 1 and changed from there: before it stands 1, though 2 and 3 were kept later.
  assert.equal(versionBefore({ now: now(how('c')), versions: [v3, v2, v1] }, [edit('c')]).n, 1)
  // Built again, or put back to the part as built: what stood before.
  assert.equal(versionBefore({ now: now(how()), versions: [v3, v2, v1] }, []).n, 3)
  // Asked in words: told by the words asked too.
  const asked = v(2, { kind: 'asked', changes: ['a'], instruction: 'wider' })
  assert.equal(versionBefore({ now: now(how('b')), versions: [asked, v1] }, [{ changes: ['a'], instruction: 'wider' }, edit('b')]).n, 2)
  assert.equal(versionBefore({ now: now(how('b')), versions: [asked, v1] }, [edit('a'), edit('b')]), null, 'the version before is not kept any more')
})

test('forward again: the nearest version ahead, back over the steps gone back; not once the part is changed', () => {
  const [a, b, c] = ['2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z']
  const versions = [{ n: 3, finished: c }, { n: 2, finished: b }, { n: 1, finished: a }]
  const at = (finished) => ({ now: { finished }, versions })
  let trail = wentBack(null, c, b)
  assert.equal(versionAfter(at(b), trail).n, 3)
  trail = wentBack(trail, b, a)
  assert.equal(versionAfter(at(a), trail).n, 2, 'one step at a time')
  trail = wentBack(trail, a, b)
  assert.equal(versionAfter(at(b), trail).n, 3)
  assert.equal(wentBack(trail, b, c), null, 'nothing ahead of the last')
  // Two back at once, then to the one between by the list of versions.
  assert.equal(versionAfter(at(b), wentBack(wentBack(null, c, a), a, b)).n, 3)
  assert.equal(versionAfter(at('2026-01-04T00:00:00Z'), trail), null, 'changed since')
  assert.equal(versionAfter({ now: { finished: b }, versions: versions.slice(1) }, trail), null, 'not kept any more')
  assert.equal(versionAfter(at(b), null), null)
})
