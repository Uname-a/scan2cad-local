// SPDX-License-Identifier: AGPL-3.0-only
// The app's languages: the English catalogue up to date with the sources, and
// every other language holding every text, with the same {names} and tags.
// While the translations are on hold a language may lack texts, which the app
// shows in English, and keep some no longer used; what it does hold is still
// checked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { extract, htmlTexts, jsTexts, placeholders, tags, LOCALES_DIR } from '../src/i18nextract.js'
import { LANGUAGES, pickLanguage, translator } from '../public/i18n.js'
import { languageNote } from '../src/agent.js'
import { renderInspection } from '../src/inspection.js'

const read = (code) => JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8'))

/**
 * The owner set the nine translations aside on 23 December 2026 (STUDIO.md W38): new texts are English only until
 * told otherwise. Set to false when they are taken up again, and every language has to be whole.
 */
const TRANSLATIONS_ON_HOLD = true

test('the English catalogue is up to date with the sources (node scripts/i18n-extract.mjs)', () => {
  const { catalog, bad } = extract()
  assert.deepEqual(bad, [], 'a t() with ${} in it cannot be looked up: pass {names} instead')
  assert.deepEqual(read('en'), catalog)
})

for (const { code } of LANGUAGES.filter((l) => l.code !== 'en')) {
  test(`${code}: ${TRANSLATIONS_ON_HOLD ? 'the texts it has' : 'every text'}, with the same {names} and tags as the English`, (t) => {
    const en = read('en')
    const tr = read(code)
    const missing = Object.keys(en).filter((k) => !(k in tr))
    const unused = Object.keys(tr).filter((k) => !(k in en))
    // A text the English has since given a plural: its one form is shown for every count (i18n.js tn).
    const oneForm = Object.keys(en).filter((k) => typeof en[k] === 'object' && typeof tr[k] === 'string')
    if (TRANSLATIONS_ON_HOLD) t.diagnostic(`on hold: ${missing.length} texts missing, ${unused.length} no longer used, ${oneForm.length} with no plural yet`)
    else {
      assert.deepEqual(missing, [], `${missing.length} texts missing`)
      assert.deepEqual(unused, [], 'texts no longer used')
    }
    const forms = new Intl.PluralRules(code).resolvedOptions().pluralCategories
    for (const [key, english] of Object.entries(en)) {
      if (!(key in tr)) continue
      const v = tr[key]
      if (TRANSLATIONS_ON_HOLD && oneForm.includes(key)) {
        assert.ok(v.trim(), `${key}: empty`)
        assert.deepEqual(placeholders(v), placeholders(english.one), `${code}: {names} in "${key}"`)
      } else if (typeof english === 'object') {
        assert.equal(typeof v, 'object', `${key}: needs its plural forms (${forms.join(', ')})`)
        for (const f of forms) {
          assert.ok(typeof v[f] === 'string' && v[f], `${key}: no "${f}" form`)
          // {n} may be left out where the form says the number in words ("eine Änderung").
          assert.deepEqual(placeholders(v[f]).filter((p) => p !== 'n'), placeholders(english.other).filter((p) => p !== 'n'), `${code} ${key} [${f}]`)
        }
      } else {
        assert.ok(typeof v === 'string' && v.trim(), `${key}: empty`)
        assert.deepEqual(placeholders(v), placeholders(english), `${code}: {names} in "${key}"`)
        assert.deepEqual(tags(v), tags(english), `${code}: tags in "${key}"`)
      }
    }
  })
}

test('the language: chosen, else the computer\'s by its main part, else English', () => {
  assert.equal(pickLanguage('de', ['fr-FR']), 'de')
  assert.equal(pickLanguage('auto', ['de-AT', 'en']), 'de')
  assert.equal(pickLanguage('auto', ['pt-PT']), 'pt-BR')
  assert.equal(pickLanguage('auto', ['zh-CN']), 'zh-CN')
  assert.equal(pickLanguage('auto', ['sv-SE', 'fi']), 'en')
  assert.equal(pickLanguage('xx', []), 'en')
})

test('t fills {names}; tn takes the plural form the language has', () => {
  const en = translator('en', {})
  assert.equal(en.t('Open in {app}', { app: 'OrcaSlicer' }), 'Open in OrcaSlicer')
  assert.equal(en.tn(1, '{n} change', '{n} changes'), '1 change')
  assert.equal(en.tn(3, '{n} change', '{n} changes'), '3 changes')
  const pl = translator('pl', { '{n} change': { one: '{n} zmiana', few: '{n} zmiany', many: '{n} zmian', other: '{n} zmiany' } })
  assert.equal(pl.tn(1, '{n} change', '{n} changes'), '1 zmiana')
  assert.equal(pl.tn(3, '{n} change', '{n} changes'), '3 zmiany')
  assert.equal(pl.tn(5, '{n} change', '{n} changes'), '5 zmian')
  // A text with no entry stays English.
  assert.equal(pl.t('Not there {x}', { x: 1 }), 'Not there 1')
})

test('the extraction reads the page as the browser translates it', () => {
  const html = `<html><head><title>A page</title></head><body>
    <div data-i18n-skip><span>Brand</span></div>
    <p data-i18n-html>One <b>bold</b>
      word.</p>
    <label>Tolerance ± <input placeholder="auto"> mm</label>
    <select aria-label="Kind"><option>Off</option></select>
    <script>ignored()</script></body></html>`
  const m = htmlTexts(html)
  assert.equal(m.get('One bold word.'), 'One <b>bold</b> word.')
  assert.ok(!m.has('Brand') && !m.has('bold'))
  for (const k of ['A page', 'Tolerance ±', 'auto', 'mm', 'Kind', 'Off']) assert.ok(m.has(k), k)
  const js = jsTexts("t('One {x}', { x }); tn(n, '{n} turn', '{n} turns'); mark(\"Two\"); t(`bad ${'$'}{x}`)")
  assert.equal(js.texts.get('One {x}'), 'One {x}')
  assert.deepEqual(js.texts.get('{n} turn'), { one: '{n} turn', other: '{n} turns' })
  assert.ok(js.texts.has('Two'))
  assert.equal(js.bad.length, 1)
})

test('the inspection report in the app\'s language', () => {
  const r = { name: 'bracket', status: 'not_done', agent: { usage: {} }, scanFile: 'bracket.ply', tolerance: { T: 0.1 }, review: { withinT: 92.5 }, finished: '2026-11-17T10:00:00Z' }
  const de = renderInspection(r, { outDir: 'nowhere', base: 'bracket', lang: 'de' })
  assert.match(de, /<html lang="de">/)
  assert.match(de, /Prüfbericht/)
  assert.match(de, /Nicht erfüllt/)
  const en = renderInspection(r, { outDir: 'nowhere', base: 'bracket' })
  assert.match(en, /Inspection report/)
  assert.match(en, /Not met/)
  // Built with no AI model there is no target to meet (STUDIO.md W87).
  const alone = renderInspection({ ...r, agent: undefined }, { outDir: 'nowhere', base: 'bracket' })
  assert.match(alone, /No target set/)
  assert.doesNotMatch(alone, /Not met/)
})

test('the AI model writes its notes in the app\'s language', () => {
  assert.equal(languageNote('English'), '')
  assert.equal(languageNote(undefined), '')
  assert.match(languageNote('German'), /in German/)
})
