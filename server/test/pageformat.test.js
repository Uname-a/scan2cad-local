// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Numbers, money and dates in the language chosen, and a direction said as its axis (public/format.js;
// AUDIT-2026-11-30 U12, U13).
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { axisWord, dateText, num, plainDirections, usd } from '../public/format.js'
import { setCatalog } from '../public/i18n.js'

afterEach(() => setCatalog('en', {}))

test('numbers follow the page’s language, not the computer’s', () => {
  assert.equal(num(37.5), '37.5')
  assert.equal(num(0.32, 2), '0.32')
  setCatalog('de', {})
  assert.equal(num(37.5), '37,5')
  assert.equal(num(0.32, 2), '0,32')
  assert.equal(num(1234.5, 1), '1234,5')
  assert.equal(num(12345), '12.345')
  setCatalog('fr', {})
  assert.equal(num(0.5, 2), '0,50')
})

test('what is not a number is given back as it is', () => {
  assert.equal(num('?'), '?')
  assert.equal(num(null), '')
  assert.equal(num(undefined), '')
  assert.equal(num(' [(1, 2, 3)]'), ' [(1, 2, 3)]')
  assert.equal(num('12.5'), '12.5')
})

test('dollars and dates in the page’s language', () => {
  assert.equal(usd(1.2), '$1.20')
  setCatalog('de', {})
  assert.match(usd(1.2), /^1,20\s\$$/)
  assert.equal(dateText('2026-11-30T12:00:00', { day: 'numeric', month: 'long', year: 'numeric' }), '30. November 2026')
  assert.equal(dateText(null), '')
})

test('a direction is said as the axis it is nearest, marked ≈ where it is well off it', () => {
  assert.equal(axisWord([0, 0, 1]), '+Z')
  assert.equal(axisWord([-0.995, 0.0998, 0]), '−X')
  assert.equal(axisWord([-0.77, -0.23, -0.59]), '≈ −X')
  assert.equal(axisWord([0, 0, 0]), null)
  assert.equal(
    plainDirections('Faces across [-0.56, -0.18, 0.81] that should be parallel are 1.2° apart: the part thickens from 2 to 3 mm over 40 mm toward [-0.77, -0.23, -0.59].'),
    'Faces across ≈ +Z that should be parallel are 1.2° apart: the part thickens from 2 to 3 mm over 40 mm toward ≈ −X.',
  )
  // Not a direction: a box's corners and a list of three sizes stay as they are.
  assert.equal(plainDirections('between (1, 2, 3) and (4, 5, 6) mm; sizes [10, 20, 30]'), 'between (1, 2, 3) and (4, 5, 6) mm; sizes [10, 20, 30]')
})
