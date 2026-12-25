// SPDX-License-Identifier: AGPL-3.0-only
// The desktop app's menu (desktop/main.cjs) in each window: what a Studio window's holds in the place of the main
// window's, and which window carries an entry out. The menu's own source is run here, with stand-ins for the rest.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

function shell() {
  const main = read('../../desktop/main.cjs')
  const from = main.indexOf("/** Whether a window is one of Studio's. */")
  const to = main.indexOf('/**\n * What the page may ask of the app')
  assert.ok(from > 0 && to > from, 'the menu in main.cjs')
  const did = []
  const window = (name) => ({ name, isDestroyed: () => false, webContents: { executeJavaScript: async (js) => void did.push(`${name}: ${js.match(/"(\w+)"/)[1]}`) } })
  const mainWin = window('main')
  const studio = window('studio')
  const panels = window('panels')
  const given = {
    mainWin,
    studioWins: new Map([['job', studio]]),
    panelWins: new Set([panels]),
    setupMode: false,
    devTools: false,
    t: (s) => s,
    showMainWindow: () => did.push('main window up'),
    readOnFinish: () => null,
    onFinishFile: () => '',
    engineInUse: () => '',
    saveDiagnostics: () => {},
    app: { getVersion: () => '1' },
    dialog: { showMessageBox: (win) => did.push(`box over ${win.name}`) },
  }
  const template = new Function(...Object.keys(given), `${main.slice(from, to)}\nreturn menuTemplate`)(...Object.values(given))
  const click = (inStudio, label) => {
    did.length = 0
    const item = template(inStudio).flatMap((m) => m.submenu).find((i) => i.label === label)
    assert.ok(item, `${label} is there`)
    item.click(item, inStudio ? studio : mainWin)
    return did.slice()
  }
  /** The menu of the window Studio's panels stand in (PARITY.md X43). */
  const inPanels = (label) => {
    did.length = 0
    const item = template(true).flatMap((m) => m.submenu).find((i) => i.label === label)
    item.click(item, panels)
    return did.slice()
  }
  const labels = (inStudio) => template(inStudio).flatMap((m) => m.submenu).map((i) => i.label).filter(Boolean)
  return { click, inPanels, labels, template }
}

test('in the main window every entry is the main window’s', () => {
  const { click, labels } = shell()
  for (const [label, what] of [['Add a scan…', 'open'], ['Save the part', 'save'], ['Settings…', 'settings'], ['Search commands…', 'palette'], ['Guide', 'guide'], ['Keyboard', 'keys'], ['Show me round', 'tour']]) assert.deepEqual(click(false, label), ['main window up', `main: ${what}`], label)
  assert.ok(!labels(false).includes('Update the part'))
  assert.deepEqual(click(false, 'About Scan2CAD Local'), ['box over main'])
})

test('in Studio its own search, guide, keys and update; what only the main window does brings that up', () => {
  const { click, inPanels, labels, template } = shell()
  for (const [label, what] of [['Search tools', 'palette'], ['Guide', 'guide'], ['Keys', 'keys'], ['Update the part', 'keep']]) assert.deepEqual(click(true, label), [`studio: ${what}`], label)
  for (const [label, what] of [['Add a scan…', 'open'], ['Settings…', 'settings']]) assert.deepEqual(click(true, label), ['main window up', `main: ${what}`], label)
  assert.deepEqual(click(true, 'About Scan2CAD Local'), ['box over studio'])
  for (const gone of ['Save the part', 'Show me round', 'Search commands…']) assert.ok(!labels(true).includes(gone), gone)
  assert.deepEqual(inPanels('Search tools'), ['panels: palette'], 'the window of its panels does as Studio’s')
  // A key is shown only where Studio's page has it.
  const keys = template(true).flatMap((m) => m.submenu).filter((i) => i.accelerator).map((i) => i.accelerator)
  assert.deepEqual(keys, ['CmdOrCtrl+K', 'F1'])
  // And its page knows each one asked of it.
  const page = read('../public/studio/main.js')
  const known = page.slice(page.indexOf('const DO = {'), page.indexOf('window.scan2cadDo'))
  for (const what of ['palette', 'guide', 'keys', 'keep']) assert.match(known, new RegExp(`\\b${what}: `))
})
