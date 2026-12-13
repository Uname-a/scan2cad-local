// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The plan's regions at a tolerance of their own, as the app reads them off a review (ownregions.js, SR6).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownRegions, partBetter, partScore, regionsShort } from '../src/ownregions.js'

const REVIEW = {
  tolerance: 0.1,
  score: { withinT: 91.2 },
  target: {
    regions: {
      open: [],
      ownT: [
        { name: 'Nut seat', tolerance: 0.3, target: 70, got: 64.5, met: false },
        { name: 'Clips', tolerance: 0.2, target: 90, got: 95, met: true },
        { name: 'Boss', tolerance: 0.3, target: 90, got: null, met: false },
      ],
    },
  },
}

test("a review's regions at their own T, and the score a part is ranked by", () => {
  assert.deepEqual(ownRegions(REVIEW).map((r) => [r.name, r.tolerance, r.target, r.got, r.met]), [['Nut seat', 0.3, 70, 64.5, false], ['Clips', 0.2, 90, 95, true], ['Boss', 0.3, 90, null, false]])
  assert.deepEqual(partScore(REVIEW), { withinT: 91.2, T: 0.1, regions: { met: 1, of: 3 } })
  // No plan, or none with a T of its own: the share alone, as before.
  assert.deepEqual(ownRegions({ target: null }), [])
  assert.deepEqual(partScore({ tolerance: 0.1, score: { withinT: 80 }, target: { regions: { open: [] } } }), { withinT: 80, T: 0.1 })
  assert.equal(partScore({ score: { withinT: null } }), null)
  assert.deepEqual(regionsShort(ownRegions(REVIEW)).map((r) => r.name), ['Nut seat', 'Boss'])
})

test('a part meeting more regions at their own T is the better, whatever the share; as many, the share decides', () => {
  const a = { withinT: 85, regions: { met: 2, of: 2 } }
  const b = { withinT: 95, regions: { met: 1, of: 2 } }
  assert.equal(partBetter(a, b), true)
  assert.equal(partBetter(b, a), false)
  assert.equal(partBetter({ withinT: 90, regions: { met: 1, of: 2 } }, b), false)
  assert.equal(partBetter({ withinT: 96, regions: { met: 1, of: 2 } }, b), true)
  assert.equal(partBetter({ withinT: 95.5 }, { withinT: 95 }, 1), false, 'within the margin')
  assert.equal(partBetter({ withinT: 97 }, { withinT: 95 }, 1), true)
})

test('the report lists each region at its own T, those short in bold, in every language', async () => {
  const { renderReport } = await import('../src/report.js')
  const { LANGUAGES } = await import('../public/i18n.js')
  const r = {
    name: 'lock', status: 'not_done', route: 'agent', scanFile: 'lock.stl', finished: '2026-12-13', scan: { triangles: 100, size: 20 },
    tolerance: { T: 0.1, why: 'given' }, review: { withinT: 91.2, rms: 0.05, p95: 0.1, places: [], regions: ownRegions(REVIEW) }, warnings: [],
  }
  const md = renderReport(r)
  assert.match(md, /\n\| — Nut seat at ±0\.3 mm \| \*\*64\.5 % of the scan in its box, held to 70 %: short of its share\*\* \|\n/)
  assert.match(md, /\n\| — Clips at ±0\.2 mm \| 95 % of the scan in its box, held to 90 % \|\n/)
  assert.match(md, /\n\| — Boss at ±0\.3 mm \| \*\*no scan in its box: short of its share\*\* \|\n/)
  for (const { code } of LANGUAGES) {
    const out = renderReport(r, { lang: code })
    assert.doesNotMatch(out, /\{\w+\}|undefined/, code)
    if (code !== 'en') assert.doesNotMatch(out, /short of its share|held to 70 %/, code)
  }
  // No regions of their own: no such rows.
  assert.doesNotMatch(renderReport({ ...r, review: { ...r.review, regions: undefined } }), /at ±0\.3 mm/)
})
