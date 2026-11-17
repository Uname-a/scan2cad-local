// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The desktop shell's guards, tested without Electron (desktop/origin.cjs): a link in a window stays in the app only
// on the service's own pages and opens in the browser only when it is a web page; the app answers IPC only from the
// service's page; and the IPC handlers take a job id and a printable file name, never a path.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { linkAction, fromService, isJobId, isPrintFile } = require('../../desktop/origin.cjs')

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

test("the IPC handlers' arguments: a job id and a part's file name, never a path", () => {
  for (const id of ['abc', 'job_1-2', 'mn8k2x-4f']) assert.ok(isJobId(id), id)
  for (const id of ['..', '.', '', 'a/b', 'a\\b', '../x', 'C:', 'a b', null, 42, ['a']]) assert.equal(isJobId(id), false, String(id))
  for (const f of ['part.3mf', 'Part 2.STL', 'bracket (2).stl']) assert.ok(isPrintFile(f), f)
  for (const f of ['../part.stl', '..\\part.stl', 'C:part.stl', 'sub/part.stl', 'part.step', 'part.stl.exe', 'part.3mf ', '', null]) {
    assert.equal(isPrintFile(f), false, String(f))
  }
})
