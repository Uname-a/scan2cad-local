// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// No token on a command line (AUDIT-2026-11-30 S6): on Linux and macOS any user of the computer reads one with ps.
// The engine's Chrome starts on a blank page and is sent to the pairing link over its pipe; the person's browser is
// started on a file that leads on to the service's address, not on the address.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { browserArgs, redirectPage } from '../src/browser.js'

test("the engine's browser is started with no address but a blank page", () => {
  for (const showWindow of [false, true]) {
    const args = browserArgs({ profile: path.join(os.tmpdir(), 'profile'), showWindow })
    assert.ok(args.includes('--remote-debugging-pipe'))
    assert.ok(args.includes(showWindow ? '--app=about:blank' : 'about:blank'), String(showWindow))
    assert.ok(!args.some((a) => /#agent=|https?:/.test(a)), args.join(' '))
  }
})

test("the person's browser is sent on by a file only they can read, gone when removed", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-openpage-'))
  try {
    const url = 'http://s2c-ab.localhost:8470/?t=tok_en-1&x="<b>'
    const page = redirectPage(url, { tmp })
    assert.ok(path.dirname(page.file).startsWith(tmp))
    const html = fs.readFileSync(page.file, 'utf8')
    assert.ok(html.includes('content="0;url=http://s2c-ab.localhost:8470/?t=tok_en-1&amp;x=&quot;&lt;b&gt;"'), html)
    assert.ok(!html.includes('"<b>'), 'the address cannot end the attribute')
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(path.dirname(page.file)).mode & 0o077, 0, 'the folder is the user’s alone')
      assert.equal(fs.statSync(page.file).mode & 0o077, 0)
    }
    page.remove()
    assert.ok(!fs.existsSync(path.dirname(page.file)))
    page.remove()
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
