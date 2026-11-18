// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The reports under the client's name (AUDIT F13): the company and logo set in Settings, the logo checked and kept
// in the config folder, and both at the head of the inspection PDF's page and the written report.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Settings, checkValues, logoKind, reportBrand, LOGO_MAX_BYTES, DEFAULTS } from '../src/settings.js'
import { renderInspection, writeInspection } from '../src/inspection.js'
import { renderReport, writeReport } from '../src/report.js'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(30, 3)])

const scratch = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-brand-'))
  return { dir, file: path.join(dir, 'config', 'settings.json') }
}
const RESULT = { name: 'bracket', status: 'done', route: 'profile', scanFile: 'bracket.stl', tolerance: { T: 0.2, why: 'x' }, review: { withinT: 99 }, prep: [], warnings: [], finished: '2026-11-17T10:00:00Z' }

test('a logo is read by its first bytes: PNG, JPEG and WebP taken; SVG, text, empty and too large refused', () => {
  assert.deepEqual(logoKind(PNG), { ext: 'png', mime: 'image/png' })
  assert.deepEqual(logoKind(JPEG), { ext: 'jpg', mime: 'image/jpeg' })
  assert.deepEqual(logoKind(WEBP), { ext: 'webp', mime: 'image/webp' })
  for (const bad of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), Buffer.from('GIF89a........'), Buffer.from('not a picture'), Buffer.alloc(0)]) {
    assert.throws(() => logoKind(bad), (err) => err.code === 'logo')
  }
  const big = Buffer.concat([PNG, Buffer.alloc(LOGO_MAX_BYTES)])
  assert.throws(() => logoKind(big), /512 KB at most/)
})

test('Settings: the logo saved in the config folder, one kind at a time, removed; never set by naming a file', () => {
  const { dir, file } = scratch()
  try {
    const s = new Settings(file)
    let view = s.setLogo(PNG)
    assert.equal(view.report.logo, 'report-logo.png')
    assert.deepEqual(fs.readFileSync(path.join(dir, 'config', 'report-logo.png')), PNG)
    view = s.setLogo(JPEG)
    assert.equal(view.report.logo, 'report-logo.jpg')
    assert.ok(!fs.existsSync(path.join(dir, 'config', 'report-logo.png')), 'the PNG before is gone')
    assert.equal(s.logo().mime, 'image/jpeg')
    // A patch cannot point the logo at another file.
    s.update({ report: { company: 'Northfield Precision Ltd', logo: '../../secret.png' } })
    assert.equal(s.get().report.logo, 'report-logo.jpg')
    assert.equal(s.get().report.company, 'Northfield Precision Ltd')
    assert.throws(() => s.setLogo(Buffer.from('<svg/>')), /PNG, JPEG or WebP/)
    assert.equal(s.get().report.logo, 'report-logo.jpg', 'a refused logo leaves the one before')
    view = s.clearLogo()
    assert.equal(view.report.logo, '')
    assert.ok(!fs.readdirSync(path.join(dir, 'config')).some((f) => f.startsWith('report-logo')))
    assert.equal(s.logo(), null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('checkValues: a logo name not the app\'s own goes, a company name loses its control characters and is held to 120', () => {
  const d = checkValues({ ...structuredClone(DEFAULTS), report: { company: `  Acme\n\tLtd${'x'.repeat(300)}`, logo: 'C:\\Windows\\win.ini' }, privacy: { hideNames: 'yes' } })
  assert.equal(d.report.logo, '')
  assert.equal(d.report.company.length, 120)
  assert.match(d.report.company, /^Acme Ltd/)
  assert.equal(d.privacy.hideNames, false, 'a switch that is not true or false goes back to off')
  assert.equal(checkValues({ ...structuredClone(DEFAULTS), report: { company: 'A', logo: 'report-logo.webp' } }).report.logo, 'report-logo.webp')
})

test('reportBrand: the company and logo as saved; none set, null; a logo file gone or spoiled, left out', () => {
  const { dir, file } = scratch()
  try {
    assert.equal(reportBrand(file), null, 'no settings yet')
    const s = new Settings(file)
    assert.equal(reportBrand(file), null, 'nothing set')
    s.update({ report: { company: 'Northfield Precision Ltd' } })
    assert.deepEqual(reportBrand(file), { company: 'Northfield Precision Ltd', logo: null })
    s.setLogo(PNG)
    assert.deepEqual(reportBrand(file), { company: 'Northfield Precision Ltd', logo: { mime: 'image/png', data: PNG.toString('base64') } })
    fs.writeFileSync(path.join(dir, 'config', 'report-logo.png'), 'spoiled')
    assert.deepEqual(reportBrand(file), { company: 'Northfield Precision Ltd', logo: null })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the inspection report and the written report carry the company and logo at their head, escaped', async () => {
  const brand = { company: 'Northfield <Precision> & Co', logo: { mime: 'image/png', data: PNG.toString('base64') } }
  const html = renderInspection(RESULT, { outDir: 'nowhere', base: 'bracket', brand })
  assert.match(html, /<div class="brand"><img src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="Northfield &lt;Precision&gt; &amp; Co"><span class="co">Northfield &lt;Precision&gt; &amp; Co<\/span><\/div>\s*<div class="head">/)
  assert.ok(!/class="brand"/.test(renderInspection(RESULT, { outDir: 'nowhere', base: 'bracket' })), 'none set: the head as it was')
  // A logo that is not one of the three kinds is never put in the page.
  assert.ok(!/<img src="data:image\/svg/.test(renderInspection(RESULT, { outDir: 'nowhere', base: 'bracket', brand: { company: '', logo: { mime: 'image/svg+xml', data: 'PHN2Zz4=' } } })))
  const md = renderReport(RESULT, { brand })
  const head = md.split('\n').slice(0, 5)
  assert.match(head[0], /^!\[Northfield <Precision> & Co\]\(data:image\/png;base64,[A-Za-z0-9+/=]+\)$/)
  assert.equal(head[2], '**Northfield <Precision> & Co**')
  assert.match(head[4], /^# bracket — scan to CAD report$/)
  assert.match(renderReport(RESULT), /^# bracket — scan to CAD report/, 'none set: the report as it was')

  // Written: as given, the PDF printed from the page that carries them.
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-brand-out-'))
  try {
    let printed = null
    await writeInspection({ result: RESULT, outDir: out, base: 'bracket', brand, printPdf: async (f) => ((printed = fs.readFileSync(f, 'utf8')), Buffer.from('%PDF-1.7')) })
    assert.match(printed, /class="co">Northfield/)
    assert.ok(fs.existsSync(path.join(out, 'bracket_inspection.pdf')))
    writeReport(path.join(out, 'bracket_REPORT.md'), RESULT, { brand: { company: 'Northfield', logo: null } })
    assert.match(fs.readFileSync(path.join(out, 'bracket_REPORT.md'), 'utf8'), /^\*\*Northfield\*\*\n\n# bracket/)
  } finally {
    fs.rmSync(out, { recursive: true, force: true })
  }
})
