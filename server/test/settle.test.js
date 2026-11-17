// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A change to a finished part waits for the page to build the part
// (pipeline.js waitForBodies): on a cold engine project_load, and the change
// itself, answer while the CAD kernel is still building the bodies.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { projectFiles, runEdit, waitForBodies } from '../src/pipeline.js'
import { Engine } from '../src/engine.js'

const solid = { bodies: [{ name: 'Part', valid: true, closed: true, solids: 1 }] }
const open = { bodies: [{ name: 'Part', valid: false, closed: false, solids: 0 }] }
const BUSY = 'the CAD kernel is building the bodies'

// A stand-in page: busy for `busyFor` idle waits, then answers checks in turn.
function page({ busyFor = 0, checks = [solid] } = {}) {
  const calls = []
  let t = 0
  let busy = busyFor
  let i = 0
  const call = async (tool, args) => {
    calls.push(tool)
    if (tool === 'bananascan_wait') {
      assert.equal(args.for, 'idle')
      // A busy page answers at the end of the wait; an idle one at once.
      if (busy-- > 0) return (t += 1000 * args.timeoutSeconds), { json: { connected: true, state: 'running', busy: BUSY } }
      return { json: { connected: true, state: 'idle', finished: [] } }
    }
    if (tool === 'reverse_body_check') {
      const c = checks[Math.min(i++, checks.length - 1)]
      if (c instanceof Error) throw c
      return { json: c }
    }
    throw new Error(`unexpected ${tool}`)
  }
  return { call, calls, now: () => t, sleep: async (ms) => { t += ms } }
}

test('a warm page goes straight on', async () => {
  const p = page()
  const check = await waitForBodies(p.call, { now: p.now, sleep: p.sleep })
  assert.deepEqual(check, solid)
  assert.deepEqual(p.calls, ['bananascan_wait', 'reverse_body_check'])
})

test('a page still building is waited for, then the body checked', async () => {
  const p = page({ busyFor: 2 })
  const logs = []
  await waitForBodies(p.call, { now: p.now, sleep: p.sleep, log: (l) => logs.push(l) })
  assert.deepEqual(p.calls, ['bananascan_wait', 'bananascan_wait', 'bananascan_wait', 'reverse_body_check'])
  assert.match(logs[0], /building the bodies/)
  assert.match(logs.at(-1), /The page finished building the part \(8\d s\)/)
})

test('idle before the body closes, or the check refused: checked again until it does', async () => {
  const p = page({ checks: [Object.assign(new Error('invalid_state: no bodies yet'), { code: 'invalid_state' }), { bodies: [] }, open, solid] })
  await waitForBodies(p.call, { now: p.now, sleep: p.sleep })
  assert.equal(p.calls.filter((c) => c === 'reverse_body_check').length, 4)
})

test('never a closed solid: says what it found, once idle long enough', async () => {
  const p = page({ checks: [open] })
  await assert.rejects(waitForBodies(p.call, { now: p.now, sleep: p.sleep, solidMs: 5000 }), (e) => e.code === 'no_solid' && e.found === '1 body, none a closed solid' && e.check === open)
})

test('busy past the limit: says the page was still building', async () => {
  const p = page({ busyFor: 1e9 })
  await assert.rejects(waitForBodies(p.call, { now: p.now, sleep: p.sleep, busyMs: 90000 }), (e) => e.code === 'busy' && /after 90 s .*CAD kernel is building/.test(e.message))
})

test('cancelled while waiting', async () => {
  const p = page({ busyFor: 1e9 })
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(waitForBodies(p.call, { now: p.now, sleep: p.sleep, signal: ac.signal }), (e) => e.code === 'cancelled')
})

// The bug of 2026-11-17: the edit, review and export ran while the cold page
// was still building, and the review found no body. A stand-in engine that
// builds for a while after project_load and after the change, and refuses to
// read or review the part meanwhile; the run is stopped at the export.
test('runEdit on a cold page: edits and reviews only a built part', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-settle-'))
  fs.mkdirSync(path.join(dir, 'out'))
  const { project } = projectFiles(dir, 'bracket')
  fs.writeFileSync(project, '{}')
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ status: 'not_done', tolerance: { T: 0.2 }, warnings: [] }))
  let building = 0
  const order = []
  const refuse = (tool) => Object.assign(new Error(`invalid_state: ${tool} while building`), { code: 'invalid_state' })
  const engine = {
    ensurePage: async () => {},
    call: async (tool, args) => {
      order.push(building ? `${tool}*` : tool)
      if (tool === 'bananascan_wait') return building-- > 0 ? { json: { state: 'running', busy: BUSY } } : (building = 0, { json: { state: 'idle' } })
      if (tool === 'project_load') return (building = 2), { json: {} }
      if (tool === 'reverse_parameter_set') {
        if (building) throw refuse(tool)
        return (building = 2), { json: {} }
      }
      if (tool === 'reverse_feature_list' || tool === 'reverse_parameter_list') {
        if (building) throw refuse(tool)
        if (tool === 'reverse_parameter_list') return { json: { parameters: [{ id: 1, name: 'body_length', kind: 'length', expression: '17.9', value: 17.9, unit: 'mm' }] } }
        return { json: { features: [], build: 'built' } }
      }
      if (tool === 'reverse_body_check') return { json: building ? { bodies: [] } : solid }
      if (tool === 'reverse_body_review') {
        if (building) throw refuse(tool)
        return { json: { score: { withinT: 99 } }, images: [] }
      }
      if (tool === 'reverse_export_step') throw Object.assign(new Error('stop here'), { code: 'test_stop' })
      return { json: {} }
    },
  }
  const logs = []
  const ctx = { engine, settings: { get: () => ({ pipeline: {} }) }, log: (l) => logs.push(l), stage: () => {} }
  await assert.rejects(runEdit({ id: 'j', dir, name: 'bracket' }, { edits: [{ type: 'parameter', id: 1, expression: '18' }] }, ctx), /stop here/)
  assert.deepEqual(order.filter((t) => t.endsWith('*') && t !== 'bananascan_wait*'), [], `nothing read or changed while building: ${order.join(', ')}`)
  assert.ok(order.includes('reverse_body_review'))
  assert.ok(logs.some((l) => /Changed: parameter body_length/.test(l)))
  assert.ok(!logs.some((l) => /refused/.test(l)), logs.join('\n'))
})

// The app starts the engine at launch; a change sent at once asks too. Two
// opens loaded the page twice: the second aborted the first, and could wipe a
// project a job had just opened. Callers at the same time share one start.
test('ensurePage at the same time opens the page once', async () => {
  const opens = []
  let connected = false
  const engine = new Engine({ settings: { get: () => ({ engine: { consent: true, token: 't' } }) }, pageHost: { open: async (url) => opens.push(url), acceptAgentWarning: async () => {} } })
  engine.start = async () => {}
  engine.refreshTools = async () => {}
  engine.status = async () => ({ connected, page: { version: 'x' } })
  const both = Promise.all([engine.ensurePage(), engine.ensurePage()])
  await new Promise((r) => setTimeout(r, 50))
  connected = true
  const [a, b] = await both
  assert.equal(opens.length, 1)
  assert.equal(a, b)
  // Once connected, a later caller opens nothing.
  await engine.ensurePage()
  assert.equal(opens.length, 1)
})
