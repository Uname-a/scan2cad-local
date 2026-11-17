// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The 3D view's mouse and keys as each CAD program has them by default, and
// the choice kept in the settings (Fusion unless chosen).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_STYLE, dragAction, keyAction, MOUSE_STYLES, styleName, styleOf } from '../public/navstyles.js'
import { Settings, DEFAULTS } from '../src/settings.js'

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

test('Scan2CAD: middle turns, right pans, a held key swaps them', () => {
  assert.equal(dragAction('scan2cad', { buttons: MIDDLE }), 'turn')
  assert.equal(dragAction('scan2cad', { buttons: MIDDLE, ctrlKey: true }), 'pan')
  assert.equal(dragAction('scan2cad', { buttons: RIGHT }), 'pan')
  assert.equal(dragAction('scan2cad', { buttons: RIGHT, shiftKey: true }), 'turn')
  assert.equal(dragAction('scan2cad', { buttons: LEFT }), null)
})

test("Fusion unless chosen: no style, an unknown one, or a name off the object's prototype", () => {
  assert.equal(DEFAULT_STYLE, 'fusion')
  for (const name of [undefined, null, '', 'nonsense', 'toString', '__proto__']) {
    assert.equal(styleName(name), 'fusion')
    assert.equal(styleOf(name), MOUSE_STYLES.fusion)
    assert.equal(dragAction(name, { buttons: MIDDLE }), 'pan')
    assert.deepEqual(keyAction(name, { key: 'F6' }), { fit: true })
  }
  // The first in the picker.
  assert.equal(Object.keys(MOUSE_STYLES)[0], 'fusion')
})

test("Scan2CAD's keys: 0–6 the standard views, F fits; nothing else", () => {
  assert.deepEqual(keyAction('scan2cad', { key: '0' }), { view: 'iso' })
  assert.deepEqual(keyAction('scan2cad', { key: '1' }), { view: 'front' })
  assert.deepEqual(keyAction('scan2cad', { key: '2' }), { view: 'top' })
  assert.deepEqual(keyAction('scan2cad', { key: '6' }), { view: 'left' })
  assert.deepEqual(keyAction('scan2cad', { key: 'f' }), { fit: true })
  assert.deepEqual(keyAction('scan2cad', { key: 'F', shiftKey: true }), { fit: true })
  for (const e of [{ key: '7' }, { key: '1', altKey: true }, { key: '1', ctrlKey: true }, { key: 'F6' }, { key: 'z' }, { key: 'ArrowLeft' }, { key: 'Home' }, { key: 'PageUp' }]) {
    assert.equal(keyAction('scan2cad', e), null, JSON.stringify(e))
  }
})

test("Fusion's keys: F6 fits (its Zoom to Fit); 0–6 the app's own views, as Fusion has none; F stays Fillet's", () => {
  assert.deepEqual(keyAction('fusion', { key: 'F6' }), { fit: true })
  assert.deepEqual(keyAction('fusion', { key: '0' }), { view: 'iso' })
  assert.deepEqual(keyAction('fusion', { key: '3' }), { view: 'right' })
  for (const e of [{ key: 'f' }, { key: 'F' }, { key: 'z' }, { key: 'ArrowLeft' }, { key: '1', ctrlKey: true }, { key: 'Home' }]) {
    assert.equal(keyAction('fusion', e), null, JSON.stringify(e))
  }
})

test("SolidWorks' keys: Ctrl + 1–7, F, Z and Shift + Z, the arrows (Shift 90°, Alt rolls, Ctrl pans)", () => {
  const sw = (e) => keyAction('solidworks', e)
  assert.deepEqual(sw({ key: '1', ctrlKey: true }), { view: 'front' })
  assert.deepEqual(sw({ key: '2', ctrlKey: true }), { view: 'rear' })
  assert.deepEqual(sw({ key: '3', ctrlKey: true }), { view: 'left' })
  assert.deepEqual(sw({ key: '4', ctrlKey: true }), { view: 'right' })
  assert.deepEqual(sw({ key: '5', ctrlKey: true }), { view: 'top' })
  assert.deepEqual(sw({ key: '6', ctrlKey: true }), { view: 'bottom' })
  assert.deepEqual(sw({ key: '7', metaKey: true }), { view: 'iso' })
  assert.deepEqual(sw({ key: 'f' }), { fit: true })
  assert.deepEqual(sw({ key: 'z' }), { zoom: 'out' })
  assert.deepEqual(sw({ key: 'Z', shiftKey: true }), { zoom: 'in' })
  assert.deepEqual(sw({ key: 'ArrowLeft' }), { turn: [-15, 0] })
  assert.deepEqual(sw({ key: 'ArrowUp', shiftKey: true }), { turn: [0, -90] })
  assert.deepEqual(sw({ key: 'ArrowRight', ctrlKey: true }), { pan: [40, 0] })
  assert.deepEqual(sw({ key: 'ArrowLeft', altKey: true }), { roll: 15 })
  assert.deepEqual(sw({ key: 'ArrowRight', altKey: true }), { roll: -15 })
  // Not SolidWorks' keys: the plain digits (Ctrl + digits are its views), AltGr.
  for (const e of [{ key: '0' }, { key: '1' }, { key: 'F6' }, { key: 'ArrowUp', altKey: true }, { key: '1', ctrlKey: true, altKey: true }]) {
    assert.equal(sw(e), null, JSON.stringify(e))
  }
})

test("FreeCAD's keys: 0–6, V then F, Home, Ctrl + + and −, Page Up and Down, Shift + left and right", () => {
  const fc = (e, chord) => keyAction('freecad', e, chord)
  const views = ['iso', 'front', 'top', 'right', 'rear', 'bottom', 'left']
  views.forEach((v, i) => assert.deepEqual(fc({ key: String(i) }), { view: v }))
  assert.deepEqual(fc({ key: 'v' }), { chord: 'v' })
  assert.deepEqual(fc({ key: 'f' }, 'v'), { fit: true })
  assert.deepEqual(fc({ key: 'F' }, 'v'), { fit: true })
  assert.equal(fc({ key: 'f' }), null) // F alone is not FreeCAD's
  assert.equal(fc({ key: '1' }, 'v'), null) // V then another key: neither
  assert.deepEqual(fc({ key: 'Home' }), { view: 'iso' })
  assert.deepEqual(fc({ key: '+', ctrlKey: true, shiftKey: true }), { zoom: 'in' })
  assert.deepEqual(fc({ key: '=', ctrlKey: true }), { zoom: 'in' })
  assert.deepEqual(fc({ key: '-', ctrlKey: true }), { zoom: 'out' })
  assert.deepEqual(fc({ key: 'PageUp' }), { zoom: 'in' })
  assert.deepEqual(fc({ key: 'PageDown' }), { zoom: 'out' })
  assert.deepEqual(fc({ key: 'ArrowLeft', shiftKey: true }), { roll: 90 })
  assert.deepEqual(fc({ key: 'ArrowRight', shiftKey: true }), { roll: -90 })
  for (const e of [{ key: '7' }, { key: 'F6' }, { key: 'z' }, { key: 'ArrowLeft' }, { key: '1', ctrlKey: true }, { key: '1', altKey: true }]) {
    assert.equal(fc(e), null, JSON.stringify(e))
  }
})

test('every style lists its keys to show in Settings', () => {
  for (const [name, m] of Object.entries(MOUSE_STYLES)) {
    assert.ok(m.keys.length >= 2, name)
    for (const [keys, what] of m.keys) assert.ok(typeof keys === 'string' && keys && typeof what === 'string' && what, name)
  }
})

test('the style is kept in the settings: Fusion for a new one, a choice kept across a restart, an unknown one put back to Fusion', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-mouse-'))
  const file = path.join(dir, 'settings.json')
  try {
    assert.equal(DEFAULTS.ui.mouseStyle, 'fusion')
    const s = new Settings(file)
    assert.equal(s.publicView().ui.mouseStyle, 'fusion')
    assert.equal(s.update({ ui: { mouseStyle: 'solidworks' } }).ui.mouseStyle, 'solidworks')
    // The language is left as it was.
    assert.equal(s.get().ui.language, 'auto')
    // Saved: read again, as at the next start.
    assert.equal(new Settings(file).get().ui.mouseStyle, 'solidworks')
    assert.equal(s.update({ ui: { mouseStyle: 'nonsense' } }).ui.mouseStyle, 'fusion')
    // Settings saved before the style was there: Fusion.
    fs.writeFileSync(file, JSON.stringify({ ui: { language: 'de' } }))
    assert.equal(new Settings(file).get().ui.mouseStyle, 'fusion')
    // One edited by hand to a style not known: Fusion too.
    fs.writeFileSync(file, JSON.stringify({ ui: { mouseStyle: 'catia' } }))
    assert.equal(new Settings(file).get().ui.mouseStyle, 'fusion')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
