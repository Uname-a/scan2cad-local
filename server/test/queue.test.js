// SPDX-License-Identifier: AGPL-3.0-only
// The queue driven (AUDIT F7, F2, R10, R5): held and released, held until a
// time, reordered, kept over a restart; a run paused at a safe point and
// picked up; a record that cannot be saved failing its job, not the queue;
// old parts' working files to the trash by the clean-up rules; the command
// line's queue, pause and cleanup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { JobStore, TRASH, cleanJobs, cleanableFiles, runTime } from '../src/jobs.js'
import { DEFAULTS, checkValues } from '../src/settings.js'
import { cleanupLines, main, parseCleanupArgs, queueLines } from '../bin/scan2cad.mjs'

const finished = (over = {}) => ({ status: 'not_done', review: { withinT: 80 }, tolerance: { T: 0.2 }, route: 'profile', warnings: [], ...over })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-queue-'))

/** A store over `dir`, its runs scripted; the order runs began in. */
function store({ dir = scratch(), run = async () => finished(), edit = async () => finished({ status: 'changed' }), settings = { get: () => ({}) } } = {}) {
  const began = []
  const s = new JobStore({
    dir,
    engine: null,
    settings,
    runners: {
      run: async (spec, ctx) => {
        began.push(spec.name)
        const r = await run(spec, ctx)
        fs.writeFileSync(path.join(spec.dir, 'result.json'), JSON.stringify(r))
        return r
      },
      edit: async (spec, request, ctx) => edit(spec, request, ctx),
    },
  })
  return { s, dir, began }
}

function job(s, name) {
  const j = s.create({ name })
  fs.writeFileSync(s.inputPath(j.id, 'part.stl'), 'solid x')
  return j
}

async function settle(s) {
  const end = Date.now() + 30000
  while (Date.now() < end && (s.running || (s.queue.length && !s.hold.paused))) await sleep(5)
}

async function until(fn, what) {
  const end = Date.now() + 30000
  while (Date.now() < end) {
    if (fn()) return
    await sleep(5)
  }
  assert.fail(`timed out waiting for ${what}`)
}

/** A run as the pipeline models: a turn at a time, pausing at a turn's end with its checkpoint saved, stopping when aborted. */
const turns = (count = 200) => async (spec, ctx) => {
  for (let turn = 1; turn <= count; turn++) {
    await sleep(5)
    ctx.event({ usage: { turns: turn, cost: turn / 100, costKnown: true } })
    if (ctx.pause?.requested()) {
      fs.writeFileSync(path.join(spec.dir, 'checkpoint.json'), JSON.stringify({ turns: turn, usage: { cost: turn / 100 }, savedAt: new Date().toISOString(), result: {}, tol: { T: 0.2 } }))
      fs.writeFileSync(path.join(spec.dir, 'checkpoint.bananascan'), 'project')
      ctx.pause.now()
    }
    if (ctx.signal.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
  }
  return finished()
}

test('R10: a job whose record cannot be saved is failed with the reason, and the queue goes on', async () => {
  const { s, dir, began } = store({
    run: async (spec) => {
      // The disk "full" for this job's record: its job.json made a folder, so the final save cannot replace it.
      if (spec.name === 'a.stl') {
        fs.rmSync(path.join(spec.dir, 'job.json'))
        fs.mkdirSync(path.join(spec.dir, 'job.json'))
      }
      return finished()
    },
  })
  const a = job(s, 'a.stl')
  const b = job(s, 'b.stl')
  s.start(a.id)
  s.start(b.id)
  await settle(s)
  assert.deepEqual(began, ['a.stl', 'b.stl'])
  assert.equal(s.get(a.id).status, 'failed')
  assert.match(s.get(a.id).error, /record could not be saved.*disk full/)
  assert.equal(s.get(b.id).status, 'not_done')
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, b.id, 'job.json'), 'utf8')).status, 'not_done')
  assert.equal(s.running, null)
})

test('F7: a held queue starts nothing new; jobs move up and down; released, they run in the new order', async () => {
  const { s, began } = store()
  const events = []
  s.on((m) => m.type === 'queue' && events.push(m.queue))
  s.setQueue({ paused: true })
  const [a, b, c] = ['a.stl', 'b.stl', 'c.stl'].map((n) => job(s, n))
  for (const j of [a, b, c]) s.start(j.id)
  await sleep(30)
  assert.deepEqual(began, [])
  assert.deepEqual(s.queueState(), { paused: true, runAt: null, running: null, pausing: false, order: [a.id, b.id, c.id], asks: [] })
  s.move(c.id, 'up')
  s.move(a.id, 'bottom')
  assert.deepEqual(s.queueState().order, [c.id, b.id, a.id])
  s.move(a.id, 1)
  assert.deepEqual(s.queueState().order, [a.id, c.id, b.id])
  s.move(b.id, 'down') // already last: stays
  assert.deepEqual(s.queueState().order, [a.id, c.id, b.id])
  assert.throws(() => s.move(a.id, 'sideways'), /up, down, top, bottom/)
  assert.throws(() => s.move('nope', 'up'), /not waiting in the queue/)
  assert.ok(events.length >= 3, 'each change told to listeners')
  s.setQueue({ paused: false })
  await settle(s)
  assert.deepEqual(began, ['a.stl', 'c.stl', 'b.stl'])
  assert.throws(() => s.setQueue({}), /paused: true or false/)
})

test('F7: held until a time ("run tonight"), the queue starts by itself then', async (t) => {
  const { s, began } = store()
  // A fake clock: two hours pass at once.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-11-17T20:00:00Z') })
  const flush = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
  }
  const q = s.setQueue({ runAt: '2026-11-17T22:00:00Z' })
  assert.equal(q.paused, true)
  assert.equal(q.runAt, '2026-11-17T22:00:00.000Z')
  s.start(job(s, 'night.stl').id)
  await flush()
  t.mock.timers.tick(2 * 3600e3 - 61e3)
  await flush()
  assert.deepEqual(began, [])
  assert.equal(s.queueState().paused, true)
  t.mock.timers.tick(62e3)
  await flush()
  assert.deepEqual(began, ['night.stl'])
  assert.deepEqual(s.queueState(), { paused: false, runAt: null, running: null, pausing: false, order: [], asks: [] })
  // A time dropped: held no more.
  s.setQueue({ runAt: '23:59' })
  assert.equal(s.setQueue({ runAt: null }).paused, false)
  t.mock.timers.reset()
})

test('runTime: HH:MM the next time the clock shows it; a date within 30 days', () => {
  const now = new Date(2026, 10, 17, 21, 30)
  assert.deepEqual(runTime('22:00', now), new Date(2026, 10, 17, 22, 0))
  assert.deepEqual(runTime('6:15', now), new Date(2026, 10, 18, 6, 15))
  assert.deepEqual(runTime('21:30', now), new Date(2026, 10, 18, 21, 30))
  assert.throws(() => runTime('25:00', now), /Not a time of day/)
  assert.throws(() => runTime('tonight', now), /Not a time/)
  assert.throws(() => runTime(new Date(2026, 10, 17, 9).toISOString(), now), /passed/)
  assert.throws(() => runTime(new Date(2027, 0, 30).toISOString(), now), /within 30 days/)
})

test('F7: the queue outlasts a restart — its order, its hold and its time', async () => {
  const { s, dir } = store()
  s.setQueue({ runAt: '23:59' })
  const [a, b] = ['a.stl', 'b.stl'].map((n) => job(s, n))
  s.start(a.id)
  s.start(b.id)
  s.move(b.id, 'top')
  const { s: again, began } = store({ dir })
  assert.equal(again.get(a.id).status, 'queued')
  assert.deepEqual(again.queueState().order, [b.id, a.id])
  assert.equal(again.queueState().paused, true)
  assert.equal(again.queueState().runAt, s.queueState().runAt)
  // A time that passed while the app was closed: the queue starts at once.
  const file = path.join(dir, 'queue.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), runAt: new Date(Date.now() - 60e3).toISOString() }))
  const { s: late, began: lateBegan } = store({ dir })
  await settle(late)
  assert.deepEqual(lateBegan, ['b.stl', 'a.stl'])
  assert.deepEqual(began, [])
  clearTimeout(again.holdTimer)
  clearTimeout(s.holdTimer)
})

test('F2: a run paused at a safe point keeps its checkpoint, the queue goes on, and it is picked up later', async () => {
  const resumed = []
  const { s, began } = store({
    run: async (spec, ctx) => {
      if (spec.resume) return resumed.push(spec.name), finished()
      return spec.name === 'a.stl' ? turns()(spec, ctx) : finished()
    },
  })
  const a = job(s, 'a.stl')
  const b = job(s, 'b.stl')
  s.start(a.id)
  s.start(b.id)
  await until(() => s.get(a.id).usage?.turns >= 3, 'a few turns')
  assert.throws(() => s.pause(b.id), /has not started: pause the queue/)
  const p = s.pause(a.id)
  assert.equal(p.pausing, true)
  assert.equal(s.summary(p).pausing, true)
  assert.equal(s.queueState().pausing, true)
  await until(() => s.get(a.id).status === 'paused', 'the pause')
  const ja = s.get(a.id)
  assert.equal(ja.interrupted.kind, 'run')
  assert.equal(ja.interrupted.paused, true)
  assert.ok(ja.interrupted.turns >= 3)
  assert.equal(ja.error, null)
  assert.equal(s.summary(ja).pausing, false)
  assert.ok(fs.existsSync(path.join(s.dirOf(a.id), 'checkpoint.bananascan')))
  assert.ok(s.readLog(a.id).some((l) => /^Paused after \d+ turns/.test(l.msg)))
  await settle(s)
  assert.equal(s.get(b.id).status, 'not_done')
  // A paused job outlasts a restart as paused, still to pick up.
  const reopened = new JobStore({ dir: s.dir, engine: null, settings: { get: () => ({}) }, runners: {} })
  assert.equal(reopened.get(a.id).status, 'paused')
  assert.equal(reopened.get(a.id).interrupted.paused, true)
  // Picked up: from its checkpoint, at the end of the queue.
  s.resume(a.id)
  await settle(s)
  assert.deepEqual(resumed, ['a.stl'])
  assert.equal(s.get(a.id).status, 'not_done')
  assert.equal(s.get(a.id).interrupted, null)
  assert.deepEqual(began, ['a.stl', 'b.stl', 'a.stl'])
})

test('F2: a paused run resumed, still behind another when the app quits or is killed, goes on from its checkpoint at the next start', async () => {
  const seen = []
  const run = async (spec, ctx) => {
    seen.push([spec.name, spec.resume, fs.existsSync(path.join(spec.dir, 'checkpoint.bananascan'))])
    return spec.resume ? finished() : turns()(spec, ctx)
  }
  for (const quit of [true, false]) {
    seen.length = 0
    const { s, dir } = store({ run })
    const [a, b] = ['a.stl', 'b.stl'].map((n) => job(s, n))
    s.start(a.id)
    await until(() => s.get(a.id).usage?.turns >= 2, 'a few turns')
    s.pause(a.id)
    await until(() => s.get(a.id).status === 'paused', 'the pause')
    s.start(b.id)
    await until(() => s.get(b.id).usage?.turns >= 1, 'the other run')
    s.resume(a.id)
    assert.equal(s.get(a.id).status, 'queued')
    // Killed: the folder as it is, the store that wrote it never told.
    let there = dir
    if (quit) await s.shutDown()
    else {
      there = scratch()
      fs.cpSync(dir, there, { recursive: true })
    }
    const { s: again } = store({ dir: there, run })
    await until(() => again.get(a.id).status === 'not_done', 'the resumed run')
    assert.deepEqual(seen.at(-1), ['a.stl', true, true], quit ? 'quit' : 'killed')
    if (quit) continue
    s.cancel(b.id)
    await settle(s)
  }
})

test('F2: a pause asked for and called off; a run that finishes first; a change cannot be paused', async () => {
  let release
  const gate = new Promise((r) => (release = r))
  let changed
  const changing = new Promise((r) => (changed = r))
  const { s } = store({
    edit: async () => {
      await changing
      return finished({ status: 'changed' })
    },
    run: async (spec, ctx) => {
      if (spec.name === 'quick.stl') {
        await gate
        return finished()
      }
      return turns(40)(spec, ctx)
    },
  })
  const a = job(s, 'a.stl')
  s.start(a.id)
  await until(() => s.running, 'the run')
  s.pause(a.id)
  const back = s.resume(a.id)
  assert.equal(back.pausing, false)
  await settle(s)
  assert.equal(s.get(a.id).status, 'not_done')
  assert.ok(s.readLog(a.id).some((l) => /pause is called off/.test(l.msg)))
  // The built-in route past its last safe point: it finishes, and says so.
  const q = job(s, 'quick.stl')
  s.start(q.id)
  await until(() => s.running, 'the quick run')
  s.pause(q.id)
  release()
  await settle(s)
  assert.equal(s.get(q.id).status, 'not_done')
  assert.ok(s.readLog(q.id).some((l) => /finished before it reached a point to pause/.test(l.msg)))
  // A change to a finished part.
  s.edit(a.id, { instruction: 'make it 8 mm' })
  await until(() => s.running, 'the change')
  assert.throws(() => s.pause(a.id), /change to a finished part cannot be paused/)
  changed()
  await settle(s)
  assert.throws(() => s.pause(a.id), /Only a running job/)
})

/** A finished job's folder as runs leave it, ended `days` days ago. */
function oldJob(s, name, days, extra = {}) {
  const j = job(s, name)
  const d = s.dirOf(j.id)
  fs.mkdirSync(path.join(d, 'agent'), { recursive: true })
  fs.writeFileSync(path.join(d, 'agent', 'transcript.jsonl'), 'x'.repeat(1000))
  fs.writeFileSync(path.join(d, 'agent', 'view-1-1.png'), 'p'.repeat(500))
  fs.mkdirSync(path.join(d, 'input', 'banana-scan-work', 'answers'), { recursive: true })
  fs.writeFileSync(path.join(d, 'input', 'banana-scan-work', 'answers', '0001-x.json'), '{}')
  fs.writeFileSync(path.join(d, 'checkpoint.json'), '{}')
  fs.writeFileSync(path.join(d, 'checkpoint.bananascan'), 'c'.repeat(300))
  fs.writeFileSync(path.join(d, 'deviation-scan.ply'), 'ply')
  fs.writeFileSync(path.join(d, 'out', 'part.step'), 'STEP')
  Object.assign(s.get(j.id), { status: 'not_done', finished: new Date(Date.now() - days * 864e5).toISOString(), ...extra })
  return s.get(j.id)
}

test('R5: the clean-up moves old parts\' transcripts, pictures and checkpoints to the trash; outputs and the record stay', async () => {
  const { s, dir } = store()
  const old = oldJob(s, 'old.stl', 40, { interrupted: { kind: 'run', turns: 4, cancelled: true } })
  const recent = oldJob(s, 'recent.stl', 3)
  const waiting = oldJob(s, 'paused.stl', 90, { status: 'paused' })
  assert.deepEqual(cleanableFiles(s.dirOf(old.id), { transcripts: true }).sort(), ['agent/transcript.jsonl', 'input/banana-scan-work'])
  // A dry run says, and moves nothing.
  const dry = s.cleanup({}, { dryRun: true })
  assert.deepEqual(dry.jobs.map((j) => j.name), ['old.stl'])
  assert.equal(dry.files, 5)
  assert.ok(fs.existsSync(path.join(s.dirOf(old.id), 'agent', 'transcript.jsonl')))
  const r = s.cleanup()
  assert.deepEqual(r.kinds, ['transcripts', 'pictures', 'checkpoints'])
  assert.equal(r.days, 30)
  assert.equal(r.jobs.length, 1)
  assert.equal(r.bytes, 1000 + 500 + 2 + 2 + 300)
  const d = s.dirOf(old.id)
  for (const gone of ['agent/transcript.jsonl', 'agent/view-1-1.png', 'input/banana-scan-work', 'checkpoint.json', 'checkpoint.bananascan']) assert.ok(!fs.existsSync(path.join(d, gone)), gone)
  for (const kept of ['job.json', 'out/part.step', 'input/part.stl', 'deviation-scan.ply']) assert.ok(fs.existsSync(path.join(d, kept)), kept)
  // In the trash for a week, with the date it went.
  const bin = fs.readdirSync(path.join(dir, TRASH)).find((f) => f.startsWith(`${old.id}~cleaned-`))
  assert.ok(bin)
  assert.ok(fs.existsSync(path.join(dir, TRASH, bin, 'agent', 'transcript.jsonl')))
  assert.ok(fs.existsSync(path.join(dir, TRASH, bin, 'deleted-at.txt')))
  // The record says what went; a cancelled run's checkpoint gone, nothing is offered to pick up.
  const rec = JSON.parse(fs.readFileSync(path.join(d, 'job.json'), 'utf8'))
  assert.equal(rec.cleaned.files, 5)
  assert.equal(rec.interrupted, null)
  assert.ok(fs.existsSync(path.join(s.dirOf(recent.id), 'agent', 'transcript.jsonl')))
  assert.ok(fs.existsSync(path.join(s.dirOf(waiting.id), 'checkpoint.bananascan')))
  // Readings and inputs only when asked; days 0: every part that ended.
  const more = s.cleanup({ days: 0, readings: true, inputs: true, transcripts: false, pictures: false, checkpoints: false })
  assert.deepEqual(more.kinds, ['readings', 'inputs'])
  assert.ok(!fs.existsSync(path.join(d, 'deviation-scan.ply')))
  assert.ok(!fs.existsSync(path.join(d, 'input', 'part.stl')))
  assert.ok(fs.existsSync(path.join(d, 'out', 'part.step')))
  // Emptied a week later, as deleted jobs are.
  fs.writeFileSync(path.join(dir, TRASH, bin, 'deleted-at.txt'), new Date(Date.now() - 8 * 864e5).toISOString())
  s.cleanup({ days: 1000 })
  assert.ok(!fs.existsSync(path.join(dir, TRASH, bin)))
  assert.throws(() => cleanJobs(dir, { days: -1 }), /0 or more/)
})

test('R5: the clean-up leaves running and queued jobs alone, takes its rules from the settings, and runs by itself only when on', async () => {
  const settings = { get: () => ({ cleanup: { enabled: false, days: 10, transcripts: false, pictures: true, checkpoints: false, readings: false, inputs: false } }) }
  const { s } = store({ settings })
  const a = oldJob(s, 'a.stl', 20)
  const r = s.cleanup()
  assert.deepEqual(r.kinds, ['pictures'])
  assert.equal(r.days, 10)
  assert.ok(fs.existsSync(path.join(s.dirOf(a.id), 'agent', 'transcript.jsonl')))
  assert.ok(!fs.existsSync(path.join(s.dirOf(a.id), 'agent', 'view-1-1.png')))
  // Queued again: skipped.
  s.setQueue({ paused: true })
  const b = oldJob(s, 'b.stl', 20)
  s.start(b.id)
  assert.equal(s.cleanup({ days: 0, transcripts: true }).jobs.some((j) => j.id === b.id), false)
  // The settings' rules are checked like any other: on or off, days within bounds.
  const checked = checkValues(structuredClone({ ...DEFAULTS, cleanup: { enabled: 'yes', days: -4, transcripts: true } }))
  assert.equal(checked.cleanup.enabled, false)
  assert.equal(checked.cleanup.days, 30)
  assert.equal(DEFAULTS.cleanup.enabled, false)
})

test('the command line: cleanup options, the queue and a clean-up said in lines', () => {
  assert.deepEqual(parseCleanupArgs(['--days', '7', '--with', 'readings,inputs', '--without', 'checkpoints', '--dry-run']), { days: 7, kinds: { readings: true, inputs: true, checkpoints: false }, dryRun: true, help: false })
  assert.throws(() => parseCleanupArgs(['--with', 'everything']), /--with takes transcripts/)
  assert.throws(() => parseCleanupArgs(['--days', 'x']), /0 or more/)
  const lines = queueLines({ paused: true, runAt: null, running: 'j1', pausing: true, order: ['j2', 'j3'] }, [
    { id: 'j1', name: 'a.stl' },
    { id: 'j2', name: 'b.stl' },
  ])
  assert.equal(lines[0], 'Running: a.stl (j1), pausing at its next safe point')
  assert.match(lines[1], /paused/)
  assert.deepEqual(lines.slice(2), ['  1. b.stl (j2)', '  2. ? (j3)'])
  // One that waits for an OK to a paid AI model says so, with the model.
  const ask = queueLines({ paused: false, runAt: null, running: null, order: ['j4'], asks: ['j4'] }, [{ id: 'j4', name: 'd.stl', asks: ['OpenRouter · m'] }])
  assert.match(ask[1], /needs your OK/)
  assert.match(ask[2], /^ {2}1\. d\.stl \(j4\), waiting for your OK: it would use OpenRouter · m, which costs money \(scan2cad allow j4\)$/)
  assert.match(cleanupLines({ days: 30, kinds: ['transcripts'], jobs: [{ id: 'j1', name: 'a.stl', files: 2, bytes: 3 * 1048576 }], files: 2, bytes: 3 * 1048576, dryRun: true })[0], /^Would move 2 working files of 1 part older than 30 days to the trash \(3\.0 MB\): transcripts\.$/)
  assert.match(cleanupLines({ days: 30, kinds: [], jobs: [], files: 0, bytes: 0 })[0], /Nothing to clean/)
})

/** Console output kept quiet while `fn` runs; what was printed. */
async function quietly(fn) {
  const out = []
  const { log, error } = console
  console.log = (...a) => out.push(a.join(' '))
  console.error = (...a) => out.push(a.join(' '))
  try {
    return { result: await fn(), out }
  } finally {
    Object.assign(console, { log, error })
  }
}

async function withEnv(vars, fn) {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  Object.assign(process.env, vars)
  try {
    return await fn()
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
}

test('scan2cad queue, pause and cleanup reach the running app', async () => {
  const dir = scratch()
  const asked = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const p = new URL(req.url, 'http://x').pathname
      asked.push(`${req.method} ${p} ${Buffer.concat(chunks).toString() || ''}`.trim())
      const send = (b) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(b)))
      if (p === '/api/state') return send({ jobs: [{ id: 'j2', name: 'b.stl' }, { id: 'j4', name: 'd.stl', asks: ['OpenRouter · m'] }] })
      if (p === '/api/queue/allow') return send({ jobs: [{ id: 'j4', name: 'd.stl', pays: null }] })
      if (p === '/api/queue' || p === '/api/queue/move') return send({ paused: req.method === 'POST', runAt: null, running: null, pausing: false, order: ['j2'] })
      if (p === '/api/jobs/j2/pause') return send({ id: 'j2', name: 'b.stl', status: 'running', pausing: true })
      if (p === '/api/cleanup') return send({ days: 7, kinds: ['transcripts'], jobs: [], files: 0, bytes: 0, dryRun: true })
      res.writeHead(404)
      res.end('{}')
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, token: 't' }))
  try {
    await withEnv({ SCANLOCAL_USER_DATA: dir }, async () => {
      let r = await quietly(() => main(['queue', 'pause']))
      assert.equal(r.result, 0)
      assert.ok(r.out.some((l) => /queue is paused/.test(l)), r.out.join('\n'))
      assert.ok(r.out.includes('  1. b.stl (j2)'))
      r = await quietly(() => main(['queue', 'move', 'j2', 'top']))
      assert.equal(r.result, 0)
      r = await quietly(() => main(['pause', 'j2']))
      assert.match(r.out.join('\n'), /b\.stl: pausing at its next safe point/)
      r = await quietly(() => main(['allow', 'all']))
      assert.equal(r.result, 0)
      assert.match(r.out.join('\n'), /d\.stl: goes on; it uses OpenRouter · m, which costs money/)
      r = await quietly(() => main(['allow', 'j4', '--builtin']))
      assert.match(r.out.join('\n'), /nothing spent/)
      assert.equal((await quietly(() => main(['allow', 'j2']))).result, 1, 'it does not wait')
      assert.equal((await quietly(() => main(['allow']))).result, 2)
      r = await quietly(() => main(['cleanup', '--days', '7', '--dry-run']))
      assert.equal(r.result, 0)
      r = await quietly(() => main(['queue', 'sideways']))
      assert.equal(r.result, 2)
    })
    assert.ok(asked.includes('POST /api/queue {"paused":true}'))
    assert.ok(asked.includes('POST /api/queue/move {"id":"j2","to":"top"}'))
    assert.ok(asked.includes('POST /api/jobs/j2/pause {}'))
    assert.ok(asked.includes('POST /api/queue/allow {"ids":["j4"],"models":["OpenRouter · m"]}'))
    assert.ok(asked.includes('POST /api/queue/allow {"ids":["j4"],"route":"builtin"}'))
    assert.ok(asked.includes('POST /api/cleanup {"days":7,"dryRun":true}'))
  } finally {
    server.close()
  }
})

test('scan2cad cleanup with the app not running cleans the job folders directly, by its settings', async () => {
  const userData = scratch()
  const { s, dir } = store()
  const a = oldJob(s, 'a.stl', 50)
  fs.writeFileSync(path.join(dir, a.id, 'job.json'), JSON.stringify(a))
  const config = scratch()
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ cleanup: { enabled: false, days: 40, transcripts: true, pictures: false, checkpoints: false } }))
  const { result, out } = await withEnv({ SCANLOCAL_USER_DATA: userData, SCANLOCAL_JOBS_DIR: dir, SCANLOCAL_CONFIG_DIR: config }, () => quietly(() => main(['cleanup'])))
  assert.equal(result, 0, out.join('\n'))
  assert.ok(out.some((l) => /not running/.test(l)))
  assert.ok(out.some((l) => /^Moved 2 working files of 1 part older than 40 days/.test(l)), out.join('\n'))
  assert.ok(!fs.existsSync(path.join(dir, a.id, 'agent', 'transcript.jsonl')))
  assert.ok(fs.existsSync(path.join(dir, a.id, 'agent', 'view-1-1.png')))
  assert.equal((await quietly(() => withEnv({ SCANLOCAL_USER_DATA: userData }, () => main(['pause', 'j1'])))).result, 2)
})
