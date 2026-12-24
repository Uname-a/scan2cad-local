// SPDX-License-Identifier: AGPL-3.0-only
// A late answer about one cleanup must not land on the next one opened (public/clean/workspace.js leaving()): every
// function of the page that waits for the service's answer about the cleanup shown asks, once it is there, whether that
// cleanup is still the one shown. Read off the page's own text, so one added without it is found.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const page = fs.readFileSync(new URL('../public/clean/workspace.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

/** The functions at the page's top level: [name, text]. */
const functions = [...page.matchAll(/^(?:export )?(?:async )?function (\w+)\([^\n]*\{\n[\s\S]*?^\}/gm)].map((m) => [m[1], m[0]])

/** An answer about the cleanup shown, waited for or gone on from. */
const ASKS = /await (?:api|fetch|post|asking)\((?!['"`]\/api\/settings)|(?:api|post)\((?!['"`]\/api\/settings)[^\n]*\)\n\s*\.then\(/

/** Those that go by something else than leaving(): a ticket of their own, or what they return is asked about by who called. */
const OTHERWISE = {
  loadPoints: /if \(ticket !== loading\) return false/,
  showClean: /if \(gone\(\)\) return/,
  snapPick: /list !== pairs\.a && list !== pairs\.b/,
  pairsChanged: /pairsAsking = null\n[\s\S]*if \(pairsAsking !== mine\) return/,
  // asking() answers null once another part is shown.
  aiPieces: /if \(!r\) return/,
  aiWords: /if \(!r\) return/,
  aiLook: /if \(!r\) return/,
  aiAssist: /if \(!r\) return/,
  // Its caller, loadMesh, looks.
  meshTexture: /return \{ uv:/,
}

test('what waits for an answer about a cleanup looks whether that cleanup is still shown', () => {
  const waits = functions.filter(([, text]) => ASKS.test(text))
  assert.ok(waits.length > 12, `only ${waits.length} found: has the page's shape changed?`)
  for (const [name, text] of waits) {
    const own = OTHERWISE[name]
    if (own) assert.match(text, own, name)
    else {
      assert.match(text, /const gone = leaving\(\)/, `${name} does not ask before it waits`)
      assert.match(text.slice(text.indexOf('leaving()')), /gone\(\)/, `${name} never looks`)
    }
  }
  for (const name of Object.keys(OTHERWISE)) assert.ok(waits.some(([n]) => n === name), `${name} is no longer one of them`)
})

test('buttons held for an answer are let go with the part, and after it only where that part is still shown', () => {
  const letGo = functions.find(([n]) => n === 'letGo')[1]
  assert.match(letGo, /for \(const b of HELD\) \$\(b\)\.disabled = false/)
  const held = page.match(/^const HELD = \[(.*)\]$/m)[1]
  for (const [name, text] of functions) {
    const own = text.match(/const buttons = \[(.*)\]/)?.[1].split(', ').filter((b) => !b.includes('cl-pairs-'))
    if (!own) continue
    for (const b of own) assert.ok(held.includes(b), `${name} holds ${b}, which another part does not let go`)
    assert.match(text, /finally \{\n {4}if \(!gone\(\)\) \{/, name)
  }
})
