// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The written report in the app's language (report.js, PLAN UX-10): its headings, labels, verdicts, table heads and the
// scan check's warnings; English as it ever was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANGUAGES } from '../public/i18n.js'
import { renderReport } from '../src/report.js'
import { checkWords, scanWarnings } from '../src/scancheck.js'
import { translatorFor } from '../src/locale.js'

const scanChecks = scanWarnings({
  doubled: { share: 0.2, offsetMm: 0.4, box: { min: [0, 0, 0], max: [5, 5, 5] } },
  qa: { thickness: { tiltDeg: 0.8, run: [0, 1] }, notes: ['faces that should be parallel lean, the engine says'] },
  warp: { bow: 0.5, rise: 0.4 },
})
const R = {
  name: 'bracket', status: 'target_reached', route: 'profile', scanFile: 'bracket.stl', finished: '2026-11-24', scan: { triangles: 100, size: 20 },
  tolerance: { T: 0.1, why: 'given' }, review: { withinT: 95, rms: 0.05, p95: 0.1, target: { got: 95, target: 90, next: 'one hole' }, places: [{ n: 1, kind: 'missing', mm3: 3, maxDepth: 0.2, at: [1, 2, 3] }] },
  angles: { off: 2, limitDeg: 0.5, windowDeg: 2, faces: { checked: 3, read: 3, ok: 1, off: 2, unread: 0 }, pairs: { checked: 2, exact: 1, ok: 2, off: 0, asScanned: 0, look: 0 }, elements: [], pairList: [] },
  stl: { manifold: false, triangles: 10, volume: 5, file: 'b.stl' }, printable: { threads: 2, clearanceMm: 0.15 }, step: { file: 'b.step' },
  scanChecks, warnings: [...scanChecks.map((c) => c.text), 'another warning'], markers: [{ diameter: 6, height: 0.2, center: [0, 0, 0], filled: true }],
}

test('in every language the headings and labels are its own, and nothing is left unfilled', () => {
  for (const { code } of LANGUAGES) {
    const md = renderReport(R, { lang: code })
    assert.doesNotMatch(md, /\{\w+\}|undefined/, code)
    if (code === 'en') continue
    for (const en of ['## Scan check', '## How it was built', '## Largest remaining deviations', '## Files', '| Within T |', '| STL check |', 'NOT watertight', '| # | Kind |', '**Warning:**', 'Two layers of scan', 'The largest face is not flat', 'Faces that should be parallel', 'should be parallel lean']) assert.ok(!md.includes(en), `${code}: ${en}`)
    // A warning of the page's own words stays as it was written, and the tables keep their shape.
    assert.match(md, /another warning/)
    assert.match(md, /\n\| # \|[^\n]*\|\n\|---\|---\|---\|---\|---\|\n\| 1 \|/)
  }
})

test('in English, and to the AI model, the warnings are as they were, the engine’s own note kept', () => {
  const md = renderReport(R)
  assert.match(md, /^# bracket — scan to CAD report\n\n\*\*Verdict: target reached, verdict open\*\* · route: profile · 2026-11-24/)
  assert.match(md, /the plan’s verdict is still open: 2 angles off by more than ±0\.5° \(see "Angles"\); one hole/)
  assert.match(md, /\| To print \| `b\.stl`; 2 threads 0\.15 mm looser to print — the STEP keeps them nominal \|/)
  assert.match(md, /Two layers of scan facing the same way, about 0\.4 mm apart, over 20 % of the surface between \(0, 0, 0\) and \(5, 5, 5\) mm/)
  for (const c of scanChecks) assert.equal(checkWords(c, translatorFor('en')), c.text)
  assert.match(checkWords(scanChecks[0], translatorFor('de')), /0\.4 mm.*20 %.*\[\(0, 0, 0\) – \(5, 5, 5\) mm\]/)
  // One kept by an older version has no words for other languages: as written.
  assert.equal(checkWords({ kind: 'warp', text: 'old' }, translatorFor('de')), 'old')
})
