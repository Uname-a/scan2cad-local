// SPDX-License-Identifier: AGPL-3.0-only
// A page text that says "mm" goes through tu(), tnu(), unitWord() or saySizes() (public/lengths.js), and a box beside
// "mm" is marked data-mm, so that both follow Settings › Sizes in (STUDIO.md W52). Read from the source: what this finds
// is a text in the plain t(), tn() or mark() with "mm" in it, not on the list below.
// It does not find a length whose unit is not in the text, one put together from pieces, a text from the service or the
// engine, a box that does not say its unit, or that a text on the list is indeed turned to inches where it is shown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const BARE = /(?<![\w{])mm[²³]?(?![\w}])/

/** Texts with "mm" in them that are right as they are: [file, how it begins, why]. */
const RIGHT = [
  // Turned where they are shown.
  ['guidetopics.js', 'A closed mesh', 'guidebox.js'],
  ['guidetopics.js', 'When you sketch', 'guidebox.js'],
  ['guidetopics.js', 'Alike (Engineer)', 'guidebox.js'],
  ['nextstep.js', 'It is only {size} mm', 'said through saySizes'],
  ['app/upload.js', 'Each scan tidied, thinned', 'said through tu'],
  ['studio/commands.js', 'Sizes, mm', 'a label form.js draws'],
  ['app/scanners.js', 'Point distance, mm', 'the label of a box marked data-mm'],
  // About the two units, or a unit whatever is chosen.
  ['guidetopics.js', 'A file that does not say its units', 'names both'],
  ['guidetopics.js', 'To work in inches', 'names both'],
  ['app/tree.js', 'In inches: 0.25', 'names both'],
  ['studio/params.js', 'In inches: 0.25', 'names both'],
  ['studio/params.js', '12 mm, or', 'the one shown in mm; inches have their own'],
  ['studio/form.js', 'mm or °', 'a box the engine takes as mm or degrees, by another field'],
  ['clean/workspace.js', '{d} mm dot', 'marker dots are sold by their mm'],
  ['app/pointing.js', 'at ({at}) mm', 'told to the AI model'],
]
/** clean/workspace.js draws its steps' boxes, and those of fitform.js, from lists of [name, () => label, …]; showFields marks each data-mm but the dots' sizes. */
const STEP_BOX = /\[(?:'\w+'|`\w+\$\{\w+\}`), \(\) => $/

const files = fs.readdirSync(PUBLIC, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.js') && !/^(locales|vendor)\//.test(f))

/** The texts with "mm" given to t, tn or mark in a source: [{ line, before, text }]. */
function bareIn(src) {
  const out = []
  for (const m of src.matchAll(/(?<![\w.$])(?:t|tn|mark)\(((?:[^'"`()]|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")*)/g)) {
    for (const [, a, b] of m[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) {
      const text = a ?? b
      if (BARE.test(text)) out.push({ line: src.slice(0, m.index).split('\n').length, before: src.slice(Math.max(0, m.index - 60), m.index), text })
    }
  }
  return out
}

test('no page text says "mm" whatever Settings has', () => {
  const found = []
  for (const f of files) {
    for (const { line, before, text } of bareIn(fs.readFileSync(path.join(PUBLIC, f), 'utf8'))) {
      if (RIGHT.some(([file, begins]) => file === f && text.startsWith(begins))) continue
      if (['clean/workspace.js', 'clean/fitform.js'].includes(f) && STEP_BOX.test(before)) continue
      found.push(`${f}:${line} ${text.slice(0, 80)}`)
    }
  }
  // Ask for a change in Studio (STUDIO.md W61) is worked on beside this.
  assert.deepEqual(found, [], 'say it with tu(), tnu(), unitWord() or saySizes(), or put it on the list with why')
  // The check itself: a bare one is seen, one through tu() or a {mm} filled in is not.
  assert.equal(bareIn("x = t('Depth, mm') + tu('Depth, mm') + t('{mm} deep')").length, 1)
})

test('a box beside "mm" in a page is marked as one of lengths', () => {
  const found = []
  for (const page of ['index.html', 'studio.html']) {
    const src = fs.readFileSync(path.join(PUBLIC, page), 'utf8')
    for (const m of src.matchAll(/<input\b[^>]*type="number"[^>]*>/g)) {
      if (/\sdata-mm\b/.test(m[0])) continue
      const before = src.slice(Math.max(0, m.index - 110), m.index).split(/<\/(?:label|span|h\d|p)>|<input/).at(-1).replace(/<[^>]*>/g, ' ').replace(/^[^<]*>/, '')
      const after = src.slice(m.index + m[0].length).slice(0, 24).split('<')[0]
      if (BARE.test(before) || BARE.test(after) || BARE.test(m[0])) found.push(`${page}:${src.slice(0, m.index).split('\n').length} ${m[0].slice(0, 90)}`)
    }
  }
  assert.deepEqual(found, [])
})
