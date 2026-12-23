// SPDX-License-Identifier: AGPL-3.0-only
// About how long a run takes (STUDIO.md W46): from past runs by the same route and model, scaled by the scan's size
// where a stage reads the scan, said as a person would and not at all until three such runs are known.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-howlong-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'svc')
process.env.SCANLOCAL_PORT = '0'
// Only now: what these load reads the folders above as it is loaded (config.js), and an import at the top comes first.
const { aboutHowLong, pastRun, routeFor, runsOf, scanSize } = await import('../src/howlong.js')
const { modelLabel } = await import('../src/cost.js')
const { aboutTime, roundTime } = await import('../public/abouttime.js')
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** Never the app's own folder: these tests write parts and delete files. */
assert.ok(path.resolve(svc.jobs.dir).startsWith(path.resolve(tmp)), `the test's service is on ${svc.jobs.dir}`)

const SOL = modelLabel('openrouter', 'openai/gpt-6.1-sol')
const agent = { route: 'agent', model: SOL }
const stl = (mb) => ({ format: 'stl', bytes: mb * 1e6 })
/** A past run with the AI model: seconds in reading the scan, in modelling, in measuring. */
const run = (scan, model, verify, size = stl(10), who = SOL) => ({ route: 'agent', model: who, clock: { stages: { open: scan / 2, repair: scan / 2, model, verify }, modelling: { thinking: model / 2 } }, size })

test('not said until three runs by the same route and model are known; then the middle one', () => {
  const runs = [run(10, 300, 50), run(10, 340, 50)]
  assert.equal(aboutHowLong({ like: agent, size: stl(10), runs }), null)
  const other = run(10, 9000, 50, stl(10), modelLabel('anthropic', 'claude-opus-5-5'))
  const builtIn = { ...run(10, 20, 50), route: 'profile', model: null }
  assert.equal(aboutHowLong({ like: agent, size: stl(10), runs: [...runs, other, builtIn] }), null, 'another model and the built-in route do not count')
  assert.deepEqual(aboutHowLong({ like: agent, size: stl(10), runs: [...runs, other, builtIn, run(10, 2000, 50)] }), { seconds: 400, runs: 3 })
  assert.equal(aboutHowLong({ like: null, runs: [...runs, run(1, 1, 1)] }), null)
})

test('scaled by the scan’s size where a stage reads the scan, and only between files of one format', () => {
  const runs = [run(20, 300, 50), run(20, 300, 50), run(20, 300, 50)]
  const at = (size) => aboutHowLong({ like: agent, size, runs }).seconds
  assert.equal(at(stl(10)), 370)
  assert.equal(at(stl(100)), 550, 'ten times the scan: the reading ten times as long, the modelling as it was')
  assert.equal(at(stl(1)), 352)
  assert.equal(at({ format: 'ply', bytes: 100e6 }), 370)
  assert.equal(at(null), 370)
  assert.equal(aboutHowLong({ like: agent, size: stl(100), runs: runs.map((r) => ({ ...r, size: null })) }).seconds, 370, 'a past scan cleaned up')
})

test('only the newest ten count: a faster computer tells after a while', () => {
  const runs = [...Array.from({ length: 10 }, () => run(0, 100, 0)), ...Array.from({ length: 40 }, () => run(0, 900, 0))]
  assert.deepEqual(aboutHowLong({ like: agent, runs }), { seconds: 100, runs: 10 })
})

test('which past runs tell a whole run of one route', () => {
  const clock = { stages: { model: 100 }, modelling: { thinking: 60 } }
  assert.deepEqual(pastRun({ route: 'agent', agent: { model: SOL }, clock }), { route: 'agent', model: SOL, clock, size: null })
  assert.equal(pastRun({ route: 'agent+profile', agent: { model: SOL }, clock })?.route, 'agent')
  assert.equal(pastRun({ route: 'profile', clock })?.route, 'profile')
  assert.equal(pastRun({ route: 'inspect', clock })?.route, 'inspect')
  assert.equal(pastRun({ route: 'agent', agent: { model: SOL } }), null, 'made before there was a clock')
  assert.equal(pastRun({ route: 'agent', agent: { model: SOL }, clock: { stages: {} } }), null)
  assert.equal(pastRun({ route: 'agent', agent: { model: SOL, fallback: { to: 'x' } }, clock }), null)
  assert.equal(pastRun({ route: 'agent', agent: { model: 'Your AI agent', external: true }, clock }), null)
  assert.equal(pastRun({ route: 'agent', agent: { model: SOL }, clock: { stages: { model: 30 } } }), null, 'the built-in route’s run, the model asked later')
})

test('the route a run would take, by Settings and by the job’s own choice', () => {
  const s = { pipeline: { useLlm: true }, llm: { provider: 'openrouter', model: 'openai/gpt-6.1-sol' } }
  assert.deepEqual(routeFor(s), agent)
  assert.deepEqual(routeFor({ ...s, pipeline: { useLlm: false } }), { route: 'profile', model: null })
  assert.deepEqual(routeFor(s, { llm: { provider: 'none' } }), { route: 'profile', model: null })
  assert.equal(routeFor(s, { llm: { provider: 'anthropic', model: 'claude-opus-5-5' } }).model, modelLabel('anthropic', 'claude-opus-5-5'))
  assert.deepEqual(routeFor(s, { purpose: 'inspect' }), { route: 'inspect', model: null })
  assert.equal(routeFor(s, { purpose: 'clean' }), null)
  assert.equal(routeFor(s, { llm: { provider: 'external' } }), null)
})

test('the scan among a job’s files: its pieces added up, not its texture nor the CAD part beside it', () => {
  assert.deepEqual(scanSize([{ name: 'a.STL', bytes: 5 }, { name: 'b.stl', bytes: 7 }, { name: 'a.png', bytes: 900 }, { name: 'part.step', bytes: 800 }]), { format: 'stl', bytes: 12 })
  assert.deepEqual(scanSize([{ name: 'part.step', bytes: 800 }]), { format: 'step', bytes: 800 })
  assert.equal(scanSize([{ name: 'a.png', bytes: 5 }]), null)
})

test('said as a person would', () => {
  const said = [4, 38, 54, 55, 89, 91, 362, 569, 570, 760, 3149, 3150, 4400, 5400, 7300, 9100, 36000].map(aboutTime)
  assert.deepEqual(said, ['about 10 seconds', 'about 40 seconds', 'about 50 seconds', 'about a minute', 'about a minute', 'about 2 minutes', 'about 6 minutes', 'about 9 minutes', 'about 10 minutes', 'about 15 minutes', 'about 50 minutes', 'about an hour', 'about an hour', 'about an hour and a half', 'about 2 hours', 'about 2.5 hours', 'about 10 hours'])
  assert.deepEqual(roundTime(NaN), { unit: 'second', n: 10 })
})

/** Finished parts on disk, as the store keeps them. */
function finished(n, { seconds = 360, from = 0 } = {}) {
  for (let i = from; i < from + n; i++) {
    const id = `2026120${i}-100000-abcde${i}`
    const dir = svc.jobs.dirOf(id)
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'input', 'a.stl'), Buffer.alloc(1000))
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ route: 'profile', clock: { stages: { repair: 60, model: seconds - 60 } } }))
    svc.jobs.jobs.set(id, { id, name: 'a.stl', status: 'done', created: `2026-12-0${i}T10:00:00Z`, finished: `2026-12-0${i}T10:06:00Z`, result: { route: 'profile' }, llm: { provider: 'none' }, purpose: null })
  }
}

test('asked of the service: for a job, and for scans not sent yet', async () => {
  const ask = async (q) => {
    const r = await fetch(`${svc.url.replace(/\/$/, '')}/api/howlong?${q}`)
    return { status: r.status, ...(await r.json()) }
  }
  svc.settings.update({ pipeline: { useLlm: false } })
  finished(2, { from: 1 })
  assert.deepEqual(await ask('scan=stl:1000'), { status: 200, seconds: null, runs: 0, scans: 1 })
  finished(1, { from: 3 })
  assert.deepEqual(await ask('scan=stl:1000'), { status: 200, seconds: 360, runs: 3, scans: 1 })
  assert.deepEqual(await ask('scan=stl:1000&scan=stl:2000'), { status: 200, seconds: 780, runs: 3, scans: 2 }, 'one after the other')
  assert.equal((await ask('scan=stl:1000&purpose=clean')).seconds, null)
  assert.equal((await ask('scan=stl:1000&agent=external')).seconds, null)
  assert.equal((await ask('')).seconds, null)
  const [job] = svc.jobs.jobs.values()
  assert.equal((await ask(`job=${job.id}`)).seconds, 360)
  job.resume = true
  assert.equal((await ask(`job=${job.id}`)).seconds, null)
  assert.equal((await ask('job=nobody')).status, 404)
  // Each result read once: gone from the disk, the run is still known.
  const runs = runsOf(svc.jobs)
  const like = { route: 'profile', model: null }
  assert.equal(runs(like).length, 3)
  for (const j of svc.jobs.jobs.values()) fs.rmSync(path.join(svc.jobs.dirOf(j.id), 'result.json'))
  assert.equal(runs(like).length, 3)
})
