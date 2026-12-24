// SPDX-License-Identifier: AGPL-3.0-only
// A fault report to send (capture/faultreport.js, CAPTURE.md Y97): what it says, and what it leaves out unless ticked:
// names, the serial number, the log from before; keys always.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { tempDir, removeMade } from './revoproject.js'
import { faultText, lastLines, namesOut } from '../src/capture/faultreport.js'
import { makeScannerBridge } from '../src/capture/bridge.js'
import { makeScrubber } from '../src/diagnostics.js'
import { readProject, serialIn } from '../src/capture/brands/revopoint/project.js'
after(removeMade)

test('names stand as numbers: whole words only, the longest first, case aside', () => {
  const hide = namesOut({ scans: ['Pump', 'Pump cover (2)', 'a'], parts: ['pump.step'] })
  assert.equal(hide('Revo Scan: Pump cover (2) · Fused; pump taken; a pumping station; pump.step'), 'Revo Scan: scan 2 · Fused; scan 1 taken; scan 3 pumping station; part 1')
  assert.equal(namesOut({})('as it is'), 'as it is')
})

test('the text: the person’s words, the scanner, the losses, the errors before the rest', () => {
  const kept = lastLines(() => new Date('2026-12-24T10:00:00Z'))
  kept.add('Revo Scan: Pump: 714 frames checked')
  kept.add('Revo Scan: the graphics card could not fuse it')
  const text = faultText({
    said: { what: 'It stops', scanner: 'MetroY 1.2.3' },
    versions: [['Scan2CAD Local', '0.12.0'], ['Engine', null]],
    computer: ['Windows'],
    brands: [{ name: 'Revopoint', software: 'Revo Scan', version: '6.1', serial: null, scans: 3, device: { connected: true, temperature: 31.24, calibrated: 29 }, live: { mode: 'full', name: 'full field', frames: 100, fps: 3.32, dropped: 7, ended: 'the cable' } }],
    compute: { compute: 'auto', card: null, why: 'no NVIDIA card' },
    lines: kept.lines(),
    names: { scans: ['Pump'], parts: [] },
    now: new Date('2026-12-24T11:00:00Z'),
  })
  for (const said of ['It stops', 'MetroY 1.2.3', 'Engine: not known', 'Revo Scan: 6.1, by its newest project', 'a cable (USB)', '31.2 °C, calibrated at 29 °C', 'full field, 100 frames at 3.3 a second, 7 missed', 'ended: the cable', 'Card: none (no NVIDIA card)', '2026-12-24 10:00:00 Revo Scan: scan 1: 714 frames checked']) assert.ok(text.includes(said), said)
  assert.ok(!/Pump|Serial/.test(text))
  assert.match(text.slice(text.indexOf('The last errors'), text.indexOf('What was noted')), /could not fuse it\n/)
  assert.doesNotMatch(text.slice(text.indexOf('The last errors'), text.indexOf('What was noted')), /714/)
})

test('asked of the service: names, serial and the older log only when ticked; keys never', async () => {
  const folder = tempDir('s2c-fault-')
  fs.mkdirSync(path.join(folder, '20261224000000'))
  fs.writeFileSync(path.join(folder, '20261224000000', 'Secret pump.revox'), JSON.stringify({ version: '6.1', scan: { scanner_sn: 'SN-12345-X' }, point_clouds: [], measurement: { scan_temp: 30.5, cal_temp: 28 } }))
  const dir = path.join(folder, '20261224000000')
  assert.deepEqual([serialIn(dir), serialIn(folder), readProject(dir).temperature], ['SN-12345-X', null, { scanner: 30.5, calibrated: 28 }])
  const brand = { id: 'made', name: 'Made', software: 'Made Scan', about: '', knownVersions: ['6.1'], defaultFolder: () => folder, projectStamp: (d) => fs.readdirSync(d)[0], readProject, serialOf: (p) => serialIn(p.dir), markerSize: () => null, companions: () => [], modeWords: () => null, ownWords: () => [] }
  const data = { addons: { made: true }, scanners: {} }
  const b = makeScannerBridge({
    settings: { get: () => data, update: () => {} },
    jobs: {},
    makeJob: () => null,
    brands: [brand],
    devices: false,
    about: async () => ({ versions: [['Scan2CAD Local', '1']], computer: [], log: '[10:00] Made Scan: Older one could not be read\n[10:01] Engine: started\n', scrub: (s) => makeScrubber({ home: folder }).scrub(s).text }),
  })
  b.watches.get('made').look()
  const ask = async (body) => {
    const res = { writeHead: (status) => (res.status = status), end: (d) => (res.text = String(d)) }
    await b.route(Object.assign(Readable.from([]), { method: 'POST', url: '/api/scanners/fault' }), res, new URL('http://x/api/scanners/fault'), { send: (_r, status, x) => Object.assign(res, { status, text: x.error }), readJson: async () => body })
    return res
  }
  const plain = await ask({ what: 'api_key=abcdefghijkl it fails' })
  assert.equal(plain.status, 200)
  assert.ok(plain.text.includes('Projects read: 1') && plain.text.includes('[scrubbed:secret] it fails'))
  assert.ok(!/Secret pump|SN-12345|Older one|abcdefghijkl/.test(plain.text), plain.text)
  const all = await ask({ names: true, serial: true })
  assert.ok(all.text.includes('Serial number: SN-12345-X') && all.text.includes('Older one could not be read') && !all.text.includes('Engine: started'))
  data.addons.made = false
  assert.equal((await ask({})).status, 403)
  b.stop()
})
