// SPDX-License-Identifier: AGPL-3.0-only
// The desktop shell's guards, tested without Electron (desktop/origin.cjs): a link in a window stays in the app only
// on the service's own pages and opens in the browser only when it is a web page; the app answers IPC only from the
// service's page; and the IPC handlers take a job id and a printable file name, never a path.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const { linkAction, fromService, isJobId, studioUrl, showScript, isPrintFile, isStepFile, isOutFile } = require('../../desktop/origin.cjs')
const { findCadApps, fusionLink } = require('../../desktop/cadapps.cjs')

const svc = 'http://127.0.0.1:8470'

test("a link in the app's window: the service's pages stay, web pages go to the browser, the rest goes nowhere", () => {
  assert.equal(linkAction('http://127.0.0.1:8470/', svc), 'allow')
  assert.equal(linkAction('http://127.0.0.1:8470/report/abc#x', svc), 'allow')
  assert.equal(linkAction('https://github.com/Uname-a/banana-scan', svc), 'external')
  assert.equal(linkAction('http://127.0.0.1:8470@evil.example/', svc), 'external', 'another site: the browser, never the app')
  assert.equal(linkAction('http://127.0.0.1:7417/', svc), 'external', 'the engine port is not the service')
  for (const u of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-settings:', 'smb://host/share', 'data:text/html,x', 'http://', 'not a url', '', null, undefined]) {
    assert.equal(linkAction(u, svc), 'deny', String(u))
  }
  assert.equal(linkAction('http://127.0.0.1:8470/', null), 'external', 'before the service is up nothing stays in the app')
})

test('the app answers IPC only from a frame on the service itself', () => {
  assert.ok(fromService('http://127.0.0.1:8470/', 'http://127.0.0.1:8470/'))
  assert.ok(fromService('http://127.0.0.1:8470/#job=abc', 'http://127.0.0.1:8470'))
  for (const f of ['http://127.0.0.1:7417/', 'https://127.0.0.1:8470/', 'http://localhost:8470/', 'http://127.0.0.1:8470@evil.example/', 'about:blank', 'file:///C:/x.html', '', undefined]) {
    assert.equal(fromService(f, 'http://127.0.0.1:8470/'), false, String(f))
  }
  assert.equal(fromService('http://127.0.0.1:8470/', null), false, 'no service yet: nothing is answered')
  assert.equal(fromService('http://127.0.0.1:8470/', undefined), false)
})

test('Studio: a window of its own on the service, the job after the #', () => {
  const u = studioUrl('http://127.0.0.1:8470/', 'mn8k2x-4f')
  assert.equal(u, 'http://127.0.0.1:8470/studio.html#job=mn8k2x-4f')
  assert.equal(linkAction(u, svc), 'allow')
  assert.ok(fromService(u, 'http://127.0.0.1:8470/'))
})

test('a part shown in the open window: its address set, and told again where it is that already', () => {
  const page = { location: { hash: '' }, told: 0, dispatchEvent: () => page.told++, Event: class {} }
  vm.runInNewContext(showScript('#job=abc'), page)
  assert.deepEqual([page.location.hash, page.told], ['#job=abc', 0], 'the browser tells of the change itself')
  vm.runInNewContext(showScript('#job=abc'), page)
  assert.deepEqual([page.location.hash, page.told], ['#job=abc', 1])
})

test("the IPC handlers' arguments: a job id and a part's file name, never a path", () => {
  for (const id of ['abc', 'job_1-2', 'mn8k2x-4f']) assert.ok(isJobId(id), id)
  for (const id of ['..', '.', '', 'a/b', 'a\\b', '../x', 'C:', 'a b', null, 42, ['a']]) assert.equal(isJobId(id), false, String(id))
  for (const f of ['part.3mf', 'Part 2.STL', 'bracket (2).stl']) assert.ok(isPrintFile(f), f)
  for (const f of ['../part.stl', '..\\part.stl', 'C:part.stl', 'sub/part.stl', 'part.step', 'part.stl.exe', 'part.3mf ', '', null]) {
    assert.equal(isPrintFile(f), false, String(f))
  }
})

test("a part's STEP to open in a CAD program, and any of its files to drag out: a bare name, never a path", () => {
  for (const f of ['part.step', 'Part 2.STP', 'bracket (2).step']) assert.ok(isStepFile(f), f)
  for (const f of ['../part.step', '..\\part.step', 'C:part.step', 'sub/part.step', 'part.stl', 'part.step.exe', '', null]) assert.equal(isStepFile(f), false, String(f))
  for (const f of ['part.step', 'Housing-M2-WIFI.bananascan', 'REPORT.md', 'part_inspection.pdf']) assert.ok(isOutFile(f), f)
  for (const f of ['..', '.', '.hidden', '../x.step', '..\\x.step', 'a/b.stl', 'a\\b.stl', 'C:x.stl', 'x.stl.', 'x.stl ', 'a'.repeat(256), '', null, 42]) {
    assert.equal(isOutFile(f), false, String(f))
  }
})

test('the CAD programs found where they install (Windows) and on the PATH (Linux); Fusion by its launcher, opened by its link', () => {
  const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }
  const have = new Set([
    'C:\\Program Files\\FreeCAD 0.21\\bin\\freecad.exe',
    'C:\\Program Files\\FreeCAD 1.1\\bin\\freecad.exe',
    'C:\\Users\\u\\AppData\\Local\\Autodesk\\webdeploy\\production\\6a0c9611291d45bb9226980209917c3d\\FusionLauncher.exe',
    'C:\\Program Files\\SOLIDWORKS Corp\\SOLIDWORKS\\SLDWORKS.exe',
  ])
  const dirs = { 'C:\\Program Files': ['FreeCAD 0.21', 'FreeCAD 1.0', 'FreeCAD 1.1', 'SOLIDWORKS Corp'] }
  const win = findCadApps({ platform: 'win32', env, isFile: (f) => have.has(f), listDir: (d) => dirs[d] ?? [] })
  assert.deepEqual(
    win.map((c) => [c.id, c.exe, c.how]),
    [
      ['freecad', 'C:\\Program Files\\FreeCAD 1.1\\bin\\freecad.exe', 'args'],
      ['fusion', 'C:\\Users\\u\\AppData\\Local\\Autodesk\\webdeploy\\production\\6a0c9611291d45bb9226980209917c3d\\FusionLauncher.exe', 'fusion'],
      ['solidworks', 'C:\\Program Files\\SOLIDWORKS Corp\\SOLIDWORKS\\SLDWORKS.exe', 'args'],
    ],
    'the newest FreeCAD with a program in it (1.0 has none here)',
  )
  assert.deepEqual(findCadApps({ platform: 'win32', env, isFile: () => false, listDir: () => [] }), [])
  const linux = findCadApps({ platform: 'linux', env: { PATH: '/usr/bin', HOME: '/home/u' }, isFile: (f) => f === '/home/u/.local/share/flatpak/exports/bin/org.freecad.FreeCAD' })
  assert.deepEqual(linux.map((c) => c.id), ['freecad'])
  assert.equal(fusionLink('C:\\Jobs\\a b\\out\\part#1.step'), 'fusion360://host/?command=open&file=C%3A%5CJobs%5Ca%20b%5Cout%5Cpart%231.step')
})
