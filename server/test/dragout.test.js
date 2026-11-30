// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part's file dragged out of the window and let go over it again (public/dragout.js, AUDIT-2026-11-30 U8): not taken
// for a new scan; any other drop is, and a click in the window ends what was dragged out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OUT_MS, cameBack, dragOutEnded, draggedOut } from '../public/dragout.js'

const file = (name) => ({ name })

test('the file dragged out, let go over the window, came back; nothing else did', () => {
  dragOutEnded()
  assert.equal(cameBack([file('bracket.step')]), false, 'nothing was dragged out')
  draggedOut('bracket.step', 1000)
  assert.equal(cameBack([file('bracket.step')], 2000), true)
  assert.equal(cameBack([file('bracket.stl')], 2000), false, 'another file is a scan')
  assert.equal(cameBack([file('bracket.step'), file('scan.stl')], 2000), false, 'with a scan beside it, the drop is taken')
  assert.equal(cameBack([], 2000), false)
  assert.equal(cameBack(null, 2000), false)
})

test('a click in the window, or minutes gone, and the same file is a scan again', () => {
  draggedOut('bracket.step', 1000)
  assert.equal(cameBack([file('bracket.step')], 1000 + OUT_MS + 1), false)
  draggedOut('bracket.step', 1000)
  dragOutEnded()
  assert.equal(cameBack([file('bracket.step')], 2000), false)
})
