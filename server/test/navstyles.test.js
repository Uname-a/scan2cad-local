// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The 3D view's mouse and keys as each CAD program has them by default.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dragAction, keyAction, MOUSE_STYLES, styleOf } from '../public/navstyles.js'

const LEFT = 1
const RIGHT = 2
const MIDDLE = 4

test('Fusion: middle pans, Shift + middle turns, Ctrl + Shift + middle zooms', () => {
  assert.equal(dragAction('fusion', { buttons: MIDDLE }), 'pan')
  assert.equal(dragAction('fusion', { buttons: MIDDLE, shiftKey: true }), 'turn')
  assert.equal(dragAction('fusion', { buttons: MIDDLE, shiftKey: true, ctrlKey: true }), 'zoom')
  assert.equal(dragAction('fusion', { buttons: LEFT }), null)
  assert.equal(dragAction('fusion', { buttons: RIGHT }), null)
  assert.equal(styleOf('fusion').wheelDoubleClickFits, true)
  assert.equal(styleOf('fusion').wheelAwayZoomsOut, false)
})

test('SolidWorks: middle turns, Ctrl + middle pans, Shift + middle zooms, the wheel reversed', () => {
  assert.equal(dragAction('solidworks', { buttons: MIDDLE }), 'turn')
  assert.equal(dragAction('solidworks', { buttons: MIDDLE, ctrlKey: true }), 'pan')
  assert.equal(dragAction('solidworks', { buttons: MIDDLE, metaKey: true }), 'pan')
  assert.equal(dragAction('solidworks', { buttons: MIDDLE, shiftKey: true }), 'zoom')
  assert.equal(dragAction('solidworks', { buttons: LEFT }), null)
  assert.equal(styleOf('solidworks').wheelAwayZoomsOut, true)
  assert.equal(styleOf('solidworks').wheelDoubleClickFits, true)
})

test('FreeCAD: middle pans, the middle and the left or right held together turn', () => {
  assert.equal(dragAction('freecad', { buttons: MIDDLE }), 'pan')
  assert.equal(dragAction('freecad', { buttons: MIDDLE | LEFT }), 'turn')
  assert.equal(dragAction('freecad', { buttons: MIDDLE | RIGHT }), 'turn')
  // The left alone selects in FreeCAD; the right alone is its menu.
  assert.equal(dragAction('freecad', { buttons: LEFT }), null)
  assert.equal(dragAction('freecad', { buttons: RIGHT }), null)
})

test('Scan2CAD, and an unknown style: middle turns, right pans, a held key swaps them', () => {
  for (const name of ['scan2cad', 'nonsense']) {
    assert.equal(dragAction(name, { buttons: MIDDLE }), 'turn')
    assert.equal(dragAction(name, { buttons: MIDDLE, ctrlKey: true }), 'pan')
    assert.equal(dragAction(name, { buttons: RIGHT }), 'pan')
    assert.equal(dragAction(name, { buttons: RIGHT, shiftKey: true }), 'turn')
    assert.equal(dragAction(name, { buttons: LEFT }), null)
  }
  assert.equal(styleOf('nonsense'), MOUSE_STYLES.scan2cad)
})

test('keys: 0–6 and F in every style; SolidWorks\' Ctrl + 1–7, Z and arrows only in its style', () => {
  for (const name of Object.keys(MOUSE_STYLES)) {
    assert.deepEqual(keyAction(name, { key: '0' }), { view: 'iso' })
    assert.deepEqual(keyAction(name, { key: '2' }), { view: 'top' })
    assert.deepEqual(keyAction(name, { key: 'f' }), { fit: true })
    assert.equal(keyAction(name, { key: '7' }), null)
    assert.equal(keyAction(name, { key: '1', altKey: true }), null)
  }
  assert.deepEqual(keyAction('solidworks', { key: '2', ctrlKey: true }), { view: 'rear' })
  assert.deepEqual(keyAction('solidworks', { key: '7', ctrlKey: true }), { view: 'iso' })
  assert.deepEqual(keyAction('solidworks', { key: 'z' }), { zoom: 'out' })
  assert.deepEqual(keyAction('solidworks', { key: 'Z', shiftKey: true }), { zoom: 'in' })
  assert.deepEqual(keyAction('solidworks', { key: 'ArrowLeft' }), { turn: [-15, 0] })
  assert.deepEqual(keyAction('solidworks', { key: 'ArrowUp', shiftKey: true }), { turn: [0, -90] })
  assert.deepEqual(keyAction('solidworks', { key: 'ArrowRight', ctrlKey: true }), { pan: [40, 0] })
  // Not in the other styles: the browser keeps Ctrl + digits, Z and the arrows.
  for (const name of ['scan2cad', 'fusion', 'freecad']) {
    assert.equal(keyAction(name, { key: '2', ctrlKey: true }), null)
    assert.equal(keyAction(name, { key: 'z' }), null)
    assert.equal(keyAction(name, { key: 'ArrowLeft' }), null)
  }
})
