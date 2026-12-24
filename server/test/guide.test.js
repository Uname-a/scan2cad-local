// SPDX-License-Identifier: AGPL-3.0-only
// The guide and the way into it from a tool (public/guidetopics.js, STUDIO.md W59): every tool's "?" names a topic
// there is and a sentence that is in it, every "?" on the pages names a tool, and the search finds by every word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { GUIDE, TOOL_HELP, findSentence, searchGuide, sentenceIn, sentencesOf, studioHelp, topicOf } from '../public/guidetopics.js'

// Studio's parts read the page's address as they load.
globalThis.location ??= { hash: '' }
const { COMMANDS, TABS } = await import('../public/studio/commands.js')

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const page = (f) => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const valuesOf = (html, attr) => [...html.matchAll(new RegExp(`\\s${attr}="([^"]+)"`, 'g'))].map((m) => m[1])

test('the topics: each with an id of its own, a title and a text', () => {
  assert.equal(new Set(GUIDE.map((x) => x.id)).size, GUIDE.length)
  for (const x of GUIDE) assert.ok(x.title && x.text.length && x.text.every((s) => s && s === s.trim()), x.id)
})

test('every tool’s help is a topic there is, at a sentence that is in it once', () => {
  for (const [tool, [topic, begins]] of Object.entries(TOOL_HELP)) {
    assert.ok(topicOf(topic), `${tool}: no topic ${topic}`)
    if (!begins) continue
    assert.ok(findSentence(topicOf(topic), begins), `${tool}: “${begins}” begins no sentence of ${topic}`)
    assert.equal(topicOf(topic).text.flatMap(sentencesOf).filter((s) => s.startsWith(begins)).length, 1, `${tool}: “${begins}”`)
  }
})

test('every tool has its help: the view’s, the cleanup’s and each box of Studio’s; and every "?" names one', () => {
  const html = page('index.html')
  for (const tool of valuesOf(html, 'data-tool')) assert.ok(TOOL_HELP[tool], tool)
  for (const tool of [...valuesOf(html, 'data-cl-tool'), 'mark3']) assert.ok(TOOL_HELP[`clean-${tool}`], tool)
  // A tool of the ribbon opens the sentence of its own tab; one of All tools has none, and opens how a box works.
  for (const x of TABS.filter((x) => x.id !== 'main')) assert.equal(studioHelp(x.id), `studio-${x.id}`)
  for (const c of COMMANDS) assert.equal(studioHelp(c.tab), `studio-${c.tab}`, c.id)
  assert.equal(studioHelp(), 'studio')
  for (const f of ['index.html', 'studio.html']) {
    const named = valuesOf(page(f), 'data-help')
    assert.ok(named.length)
    for (const x of named) assert.ok(TOOL_HELP[x], `${f}: ${x}`)
    for (const id of ['guide-dlg', 'guide-title', 'guide-find', 'guide-find-row', 'guide-found', 'guide-body', 'guide-about']) assert.ok(page(f).includes(`id="${id}"`), `${f}: ${id}`)
  }
})

test('the tools with a sentence of their own open that one, not a topic nor another tool’s', () => {
  const own = ['measure', 'section', 'axes', 'regions', ...['orbit', 'msmooth', 'bridge', 'dot', 'base3', 'axes'].map((x) => `clean-${x}`), ...TABS.filter((x) => x.id !== 'main').map((x) => `studio-${x.id}`)]
  const said = own.map((tool) => {
    const [topic, begins] = TOOL_HELP[tool]
    assert.ok(begins, `${tool}: only the topic ${topic}`)
    return sentenceIn(topicOf(topic), begins)
  })
  assert.ok(said.every(Boolean))
  assert.equal(new Set(said).size, own.length, 'each its own')
  for (const [other, at] of Object.entries(TOOL_HELP)) if (!own.includes(other)) assert.ok(!said.includes(sentenceIn(topicOf(at[0]), at[1])), other)
})

test('a text in its sentences, and one of them in another language', () => {
  assert.deepEqual(sentencesOf('Drop a file (.mkf) here. “Try it.” Under 0.3 mm²; yes. e.g. this'), ['Drop a file (.mkf) here. ', '“Try it.” ', 'Under 0.3 mm²; yes. e.g. this'])
  assert.deepEqual(sentencesOf('一つ。二つ。'), ['一つ。', '二つ。'])
  for (const x of GUIDE) for (const s of x.text) assert.equal(sentencesOf(s).join(''), s)
  const topic = { text: ['First one.', 'One. Two is here. Three.'] }
  assert.equal(sentenceIn(topic, 'Two'), 'Two is here.')
  const said = { 'One. Two is here. Three.': 'Eins. Zwei ist da. Drei.' }
  assert.equal(sentenceIn(topic, 'Two', (s) => said[s] ?? s), 'Zwei ist da.')
  // Cut up otherwise there: no guess.
  assert.equal(sentenceIn(topic, 'Two', () => 'Eins und zwei. Drei.'), null)
  assert.equal(sentenceIn(topic, 'Four'), null)
})

test('the search: every word typed, in the title or the text, in the page’s language', () => {
  assert.equal(searchGuide('').length, GUIDE.length)
  const ids = (q, t) => searchGuide(q, t).map((x) => x.id)
  assert.ok(ids('LASSO').includes('selecting'))
  assert.deepEqual(ids('units inches calipers'), ['units'])
  assert.deepEqual(ids('lasso zebra'), [])
  assert.deepEqual(ids('größe', (s) => (s === 'Size and units' ? 'Größe und Einheiten' : s)), ['units'])
})
