// SPDX-License-Identifier: AGPL-3.0-only
// Scan2CAD Local as an MCP server (bin/scan2cad-mcp.mjs), against a stand-in
// for the app's service: a scan started for an agent, its brief once prepared,
// the agent's calls passed through (pictures too), a long one collected with
// scan2cad_wait, finish waited out and the part's files copied beside the scan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeServer, toolList } from '../bin/scan2cad-mcp.mjs'

/** The app's service as the MCP server sees it: get, post and putFile. */
function fakeApp() {
  const job = { id: 'J1', name: 'bracket.stl', status: 'draft' }
  const seen = { posts: [], files: [], agentPolls: 0 }
  let slow = null
  const api = {
    seen,
    get: async (p) => {
      if (p === '/api/state') return { settings: { engine: { consent: true } }, queue: { running: null, order: [] } }
      if (p === '/api/agent') return { sessions: [{ job: 'J1', name: job.name, since: '2026-11-21T10:00:00Z', calls: 3 }] }
      if (p === '/api/jobs/J1/agent') return ++seen.agentPolls < 2 ? { open: false, status: 'running', external: true } : { open: true, brief: 'THE BRIEF' }
      if (p === '/api/jobs/J1') return { job, result: job.status === 'done' ? { review: { withinT: 96.3 }, tolerance: { T: 0.1 }, warnings: ['one warning'] } : null, files: job.status === 'done' ? [{ name: 'bracket.step' }, { name: 'bracket_REPORT.md' }] : [] }
      if (p.startsWith('/api/jobs/J1/out/')) return Buffer.from(`contents of ${decodeURIComponent(p.split('/').pop())}`)
      throw Object.assign(new Error(`No route ${p}`), { status: 404 })
    },
    post: async (p, b) => {
      seen.posts.push([p, b])
      if (p === '/api/jobs') return { ...job, name: b.name }
      if (p === '/api/jobs/J1/start') return (job.status = 'running'), job
      if (p === '/api/jobs/J1/agent') {
        if (b.name === 'finish') {
          setTimeout(() => (job.status = 'done'), 50)
          return { content: 'Recorded.', finished: true }
        }
        if (b.args?.tool === 'slow') return new Promise((r) => (slow = () => r({ content: 'slow done' })))
        return { content: `${b.name} ${b.args?.tool ?? ''} ok`, images: b.args?.tool === 'view_render' ? [{ mime: 'image/png', data: 'AAAA' }] : [] }
      }
      throw Object.assign(new Error(`No route ${p}`), { status: 404 })
    },
    putFile: async (p, f) => seen.files.push([p, f]),
    release: () => slow?.(),
  }
  return api
}

test('the tools: the app model\'s four, and those that start, follow and collect a job', () => {
  const names = toolList().map((t) => t.name)
  assert.deepEqual(names, ['scan2cad_start', 'banana', 'banana_batch', 'banana_tools', 'photo', 'finish', 'scan2cad_wait', 'scan2cad_jobs', 'scan2cad_join', 'scan2cad_scans', 'scan2cad_result', 'scan2cad_build', 'scan2cad_change', 'scan2cad_add_scan', 'scan2cad_tree', 'scan2cad_set', 'scan2cad_hint', 'scan2cad_axes', 'scan2cad_report', 'scan2cad_clean'])
  for (const t of toolList()) assert.equal(t.inputSchema.type, 'object', t.name)
  assert.deepEqual(toolList().find((t) => t.name === 'finish').inputSchema.required, ['status', 'summary'])
})

test('a scan started for an agent: its brief, the calls passed through, a long one collected, finish waited out and the files copied', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-mcp-'))
  const scan = path.join(dir, 'bracket.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  const api = fakeApp()
  const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 2500 })
  const txt = (r) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')

  // Calls before a job are told to start one.
  assert.equal((await call('banana', { tool: 'guide_read' })).isError, true)

  const started = await call('scan2cad_start', { files: [scan], description: 'A fridge bracket' })
  assert.match(txt(started), /Job J1: the scan is prepared/)
  assert.match(txt(started), /THE BRIEF/)
  const create = api.seen.posts.find(([p]) => p === '/api/jobs')[1]
  assert.equal(create.agent, 'external')
  assert.equal(create.description, 'A fridge bracket')
  assert.deepEqual(api.seen.files.map(([p]) => p), ['/api/jobs/J1/files/bracket.stl'])

  const r = await call('banana', { tool: 'view_render', arguments: {} })
  assert.equal(txt(r), 'banana view_render ok')
  assert.deepEqual(r.content[1], { type: 'image', data: 'AAAA', mimeType: 'image/png' })
  assert.deepEqual(api.seen.posts.at(-1), ['/api/jobs/J1/agent', { name: 'banana', args: { tool: 'view_render', arguments: {} } }])

  // A call longer than the answer time: "still working", then collected.
  const { call: quick } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 30 })
  await quick('scan2cad_join', { job: 'J1' })
  const late = await quick('banana', { tool: 'slow' })
  assert.match(txt(late), /Still working on slow after 0 s\. Call scan2cad_wait/)
  assert.equal((await quick('banana', { tool: 'guide_read' })).isError, true)
  api.release()
  assert.equal(txt(await quick('scan2cad_wait')), 'slow done')
  assert.equal(txt(await quick('scan2cad_wait')), 'Nothing is being waited for.')

  assert.match(txt(await call('scan2cad_jobs')), /J1 — bracket\.stl: waiting since/)

  const fin = await call('finish', { status: 'met', summary: 'A bracket.' })
  const said = txt(fin)
  assert.match(said, /Job J1 \(bracket\.stl\): met\./)
  assert.match(said, /96\.3 % of the scan within ±0\.1 mm/)
  assert.match(said, /Warning: one warning/)
  const out = path.join(dir, 'bracket CAD')
  assert.equal(fs.readFileSync(path.join(out, 'bracket.step'), 'utf8'), 'contents of bracket.step')
  assert.ok(said.includes(path.join(out, 'bracket_REPORT.md')))
  assert.match(txt(await call('scan2cad_result')), /met/)
})

test('the scans of the person\'s scanner listed, and one taken by its id with what it was made with; none can be started', async () => {
  const api = fakeApp()
  const list = {
    addons: [{ enabled: true, watching: true, software: 'Made Scan' }],
    scans: [
      { addon: 'made', software: 'Made Scan', project: { id: 'p-1', name: 'Bracket' }, kind: 'cloud', name: 'Bracket (0.2mm)', rel: 'data/a b.ply', count: 1200, spacing: 0.2, mtime: Date.UTC(2026, 11, 24, 10, 5) },
      { addon: 'made', software: 'Made Scan', project: { id: 'p-2', name: 'Clip' }, kind: 'mesh', name: 'Mesh', rel: 'm.ply', faces: 90, spacing: null, mtime: 0 },
    ],
  }
  let on = list
  const get = api.get
  api.get = async (p) => (p === '/api/scanners' ? on : get(p))
  const post = api.post
  api.post = async (p, b) => (p === '/api/scanners/made/take' ? (api.seen.posts.push([p, b]), { id: 'J1', name: 'Bracket · Bracket (0.2mm)' }) : post(p, b))
  const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 4000 })
  const said = async (name, args) => (await call(name, args)).content[0].text
  assert.equal(await said('scan2cad_scans'), 'made/p-1/data/a b.ply — Bracket: point cloud "Bracket (0.2mm)", 1200 points, 0.2 mm apart, made 2026-12-24 10:05 UTC\nmade/p-2/m.ply — Clip: mesh "Mesh", 90 triangles, made 1970-01-01 00:00 UTC')
  assert.match(await said('scan2cad_scans', { name: 'clip' }), /^made\/p-2\/m\.ply — Clip: [^\n]*$/)
  assert.match(await said('scan2cad_scans', { limit: 1 }), /\nand 1 older\.$/)
  assert.match(await said('scan2cad_scans', { name: 'x' }), /No scan of that name/)
  on = { addons: [{ enabled: false }], scans: [] }
  assert.match(await said('scan2cad_scans'), /add-on is off/)

  assert.match(await said('scan2cad_start', { scan: 'made/p-1/data/a b.ply', description: 'A bracket' }), /THE BRIEF/)
  assert.deepEqual(api.seen.posts.slice(-2), [['/api/scanners/made/take', { description: 'A bracket', tolerance: undefined, units: undefined, agent: 'external', project: 'p-1', rel: 'data/a b.ply', start: false }], ['/api/jobs/J1/start', undefined]])
  assert.deepEqual(api.seen.files, [], 'copied by the app, nothing sent')
  assert.match(await said('scan2cad_start', { scan: '../jobs/x' }), /an id as scan2cad_scans lists them/)
  assert.match(await said('scan2cad_build', { scan: 'made/p-1/m.ply', files: ['a.stl'] }), /not both/)
  assert.ok(!toolList().some((t) => /scan2cad_scan$/.test(t.name)), 'no tool starts the scanner')
})

test('a scan dropped in the app for an agent, still queued or being prepared, listed by scan2cad_jobs', async () => {
  const api = fakeApp()
  const lists = { ...api, get: async (p) => (p === '/api/agent' ? { sessions: [], coming: [{ job: 'J2', name: 'hook.stl', status: 'queued', stage: null }, { job: 'J3', name: 'plate.stl', status: 'running', stage: 'align' }] } : api.get(p)) }
  const { call } = makeServer({ getApp: async () => lists, log: () => {} })
  const said = (await call('scan2cad_jobs')).content[0].text
  assert.match(said, /J2 — hook\.stl: queued in the app; scan2cad_join waits for it/)
  assert.match(said, /J3 — plate\.stl: its scan being prepared \(align\)/)
  const none = { ...api, get: async (p) => (p === '/api/agent' ? { sessions: [] } : api.get(p)) }
  assert.match((await makeServer({ getApp: async () => none, log: () => {} }).call('scan2cad_jobs')).content[0].text, /No job is waiting/)
})

test('a change asked for in Studio: listed as one, joined with its brief, finished without waiting for an export; over, said how', async () => {
  const words = 'The person pressed Stop in Studio: this change is over.'
  let open = true
  const posts = []
  const api = {
    get: async (p) => {
      if (p === '/api/agent') return { sessions: open ? [{ job: 'S1', name: 'bracket', since: 'then', calls: 0, studio: true, change: 'Round the edge' }] : [], coming: [{ job: 'J2', name: 'lid.stl', status: 'queued' }], held: 'a part is open in Studio' }
      if (p === '/api/jobs/S1/agent') return open ? { open: true, studio: true, brief: 'THE CHANGE' } : { open: false, status: 'done', external: false, over: words }
      if (p === '/api/jobs/J2/agent') return { open: false, status: 'queued', external: true, held: 'a part is open in Studio' }
      if (p === '/api/state') return { settings: { engine: { consent: true } } }
      return { job: { id: p.split('/').pop(), name: 'bracket', status: 'done' }, files: [{ name: 'bracket.step' }] }
    },
    post: async (p, b) => {
      posts.push([p, b])
      if (!open) throw Object.assign(new Error(words), { status: 409 })
      return b.name === 'finish' ? { content: 'Recorded: the change is over.', finished: true, studio: true } : { content: 'ok' }
    },
  }
  const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 2000 })
  const said = async (...a) => (await call(...a)).content[0].text
  const list = await said('scan2cad_jobs')
  assert.match(list, /S1 — bracket: a change asked for in Studio.*not a part to model from nothing.*"Round the edge"/)
  assert.match(list, /J2 — lid\.stl: queued in the app \(a part is open in Studio: it starts once that is closed\)/)
  // A job that cannot start while Studio is open is said so, not waited for.
  assert.match(await said('scan2cad_join', { job: 'J2' }), /cannot start while a part is open in Studio/)
  assert.match(await said('scan2cad_join', { job: 'S1' }), /a change asked for in Studio[^]*THE CHANGE/)
  assert.match(await said('scan2cad_start', { files: ['x.stl'] }), /finish first/)
  await call('banana', { tool: 'reverse_feature_list' })
  // Its answer is the end of it: no export waited for, no files copied.
  assert.equal(await said('finish', { status: 'met', summary: 's' }), 'Recorded: the change is over.')
  assert.deepEqual(posts.map(([p, b]) => [p, b.name]), [['/api/jobs/S1/agent', 'banana'], ['/api/jobs/S1/agent', 'finish']])
  open = false
  assert.equal(await said('scan2cad_join', { job: 'S1' }), words)
})

test('no consent yet, no scan in the files: said, and nothing sent', async () => {
  const api = fakeApp()
  const noConsent = { ...api, get: async (p) => (p === '/api/state' ? { settings: { engine: { consent: false } } } : api.get(p)) }
  const { call } = makeServer({ getApp: async () => noConsent, log: () => {} })
  assert.match((await call('scan2cad_start', { files: ['x.stl'] })).content[0].text, /accept the engine's note/)
  const { call: call2 } = makeServer({ getApp: async () => api, log: () => {} })
  const r = await call2('scan2cad_start', { files: [path.join(os.tmpdir(), 'no-such-scan-here.stl')] })
  assert.equal(r.isError, true)
  assert.equal(api.seen.posts.length, 0)
})

test('a paid AI model is named in the answer; a part that waits for the OK to one is said, and the OK left to the person', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-mcp-'))
  const scan = path.join(dir, 'plate.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  const run = async (end) => {
    let job = { id: 'J5', name: 'plate.stl', status: 'draft' }
    const api = {
      get: async (p) => (p === '/api/state' ? { settings: { engine: { consent: true } } } : { job, result: null, files: [] }),
      post: async (p) => {
        if (!p.endsWith('/start')) return job
        const started = { ...job, status: 'queued', pays: ['OpenRouter · m'], asks: null }
        job = { ...started, ...end }
        return started
      },
      putFile: async () => ({}),
    }
    const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 20000 })
    return (await call('scan2cad_build', { files: [scan] })).content.map((c) => c.text).join('\n')
  }
  assert.match(await run({ status: 'done' }), /OpenRouter · m, which costs money/)
  assert.match(await run({ status: 'queued', asks: ['OpenRouter · n'] }), /waits in the queue for the person's OK: it would use OpenRouter · n, which costs money.*theirs to give, in the app/)
  assert.ok(!toolList().some((t) => /allow/.test(t.name)), 'no tool gives the OK')
})

test('a scan checked against its CAD part: cannot be told is said with its reason, and is not called not done', async () => {
  const result = async (pass, words) => {
    const s = { job: { id: 'J6', name: 'lid.stl', status: pass ? 'done' : 'not_done' }, result: { inspect: { verdict: { pass, words } } }, files: [] }
    const api = { get: async (p) => (p === '/api/state' ? { settings: { engine: { consent: true } } } : s), post: async () => ({}), putFile: async () => ({}) }
    const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 20000 })
    return (await call('scan2cad_result', { job: 'J6' })).content.map((c) => c.text).join('\n')
  }
  const open = await result(null, 'Cannot be told: the scanner’s error could take it either way.')
  assert.match(open, /\(lid\.stl\): cannot be told\.\nCannot be told: the scanner’s error could take it either way\./)
  assert.doesNotMatch(open, /not done/)
  assert.match(await result(false, 'Fail.'), /\(lid\.stl\): fail\./)
  assert.match(await result(true, 'Pass.'), /\(lid\.stl\): pass\./)
})

test('the app used as it is: built its own way, changed in words and numbers, its tree and report read', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-mcp-'))
  const scan = path.join(dir, 'plate.stl')
  fs.writeFileSync(scan, 'solid x\nendsolid x\n')
  const job = { id: 'J2', name: 'plate.stl', status: 'draft' }
  const posts = []
  const api = {
    get: async (p) => {
      if (p === '/api/state') return { settings: { engine: { consent: true } } }
      if (p === '/api/jobs/J2') return { job, result: job.status === 'done' ? { review: { withinT: 99.1 }, tolerance: { T: 0.1 } } : null, files: job.status === 'done' ? [{ name: 'plate.step' }, { name: 'plate_REPORT.md' }] : [] }
      if (p === '/api/jobs/J2/model') return { tree: { parameters: [{ id: 1, name: 'len_x', expression: '40', value: 40, unit: 'mm' }], features: [{ id: 3, name: 'Sketch X', kind: 'sketch', dimensions: [{ id: 7, label: 'width', value: 12.5, unit: 'mm' }] }] }, edits: [] }
      if (p.startsWith('/api/jobs/J2/out/')) return Buffer.from(p.endsWith('REPORT.md') ? '# plate\n**Verdict: met**' : 'step')
      throw new Error(`No route ${p}`)
    },
    post: async (p, b) => {
      posts.push([p, b])
      if (p === '/api/jobs') return { ...job, name: b.name }
      if (p === '/api/jobs/J2/start' || p === '/api/jobs/J2/model' || p === '/api/jobs/J2/scans') {
        job.status = 'queued'
        setTimeout(() => (job.status = 'done'), 30)
        return job
      }
      throw new Error(`No route ${p}`)
    },
    putFile: async (p, f) => (p.includes('/scans/') ? { id: '0123abcd', file: path.basename(f) } : {}),
  }
  const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 20000 })
  const txt = (r) => r.content.map((c) => c.text).join('\n')
  const built = txt(await call('scan2cad_build', { files: [scan] }))
  assert.equal(posts[0][1].agent, undefined)
  assert.match(built, /Job J2 \(plate\.stl\): met\./)
  assert.ok(fs.existsSync(path.join(dir, 'plate CAD', 'plate.step')))
  const tree = txt(await call('scan2cad_tree'))
  assert.match(tree, /parameter 1: len_x = 40 \(40 mm\)/)
  assert.match(tree, /dimension 7 of sketch 3: width 12\.5 mm/)
  await call('scan2cad_set', { edits: [{ type: 'parameter', id: 1, expression: '42' }] })
  assert.deepEqual(posts.at(-1), ['/api/jobs/J2/model', { edits: [{ type: 'parameter', id: 1, expression: '42' }] }])
  await call('scan2cad_change', { instruction: 'make the holes Ø8' })
  assert.deepEqual(posts.at(-1), ['/api/jobs/J2/model', { instruction: 'make the holes Ø8' }])
  await call('scan2cad_add_scan', { file: scan, rebuild: false })
  assert.deepEqual(posts.at(-1), ['/api/jobs/J2/scans', { id: '0123abcd', file: 'plate.stl', units: null, pairs: null, rebuild: false }])
  assert.match(txt(await call('scan2cad_add_scan', { file: path.join(dir, 'none.stl') })), /No such file/)
  assert.match(txt(await call('scan2cad_report')), /Verdict: met/)
})

test('hints placed, listed and taken off, and the axes set: the part run again, for the agent to model or the app', async () => {
  const job = { id: 'J3', name: 'hook.stl', status: 'done', hints: [] }
  const sent = []
  let external = false
  let align
  const api = {
    get: async (p) => {
      if (p === '/api/jobs/J3') return { job, result: { align, review: { withinT: 98 }, tolerance: { T: 0.1 } }, files: [] }
      if (p === '/api/jobs/J3/agent') return { open: external && job.status === 'running', external, status: job.status, brief: 'Read the guides.' }
      throw new Error(`No route ${p}`)
    },
    post: async (p, b) => {
      sent.push([p, b])
      if (p.endsWith('/hints')) job.hints.push({ id: `h${job.hints.length + 1}`, ...b })
      if (p.endsWith('/axes')) {
        job.status = external ? 'running' : 'queued'
        if (!external) setTimeout(() => (job.status = 'done'), 20)
      }
      return job
    },
    delete: async (p) => {
      sent.push([p])
      job.hints = job.hints.filter((h) => !p.endsWith(h.id))
      return job
    },
  }
  const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 20000 })
  const txt = (r) => r.content.map((c) => c.text).join('\n')
  assert.equal((await call('scan2cad_hint', { kind: 'feature' })).isError, true, 'no job yet')
  assert.match(txt(await call('scan2cad_hint', { job: 'J3' })), /No hints on hook\.stl/)
  const said = txt(await call('scan2cad_hint', { job: 'J3', kind: 'feature', text: 'a Ø8 bore, through', point: [1, 2.005, 3] }))
  assert.deepEqual(sent.at(-1), ['/api/jobs/J3/hints', { kind: 'feature', text: 'a Ø8 bore, through', point: [1, 2.005, 3], radius: undefined, axis: undefined }])
  assert.match(said, /h1: feature "a Ø8 bore, through" at \(1, 2/)
  assert.match(txt(await call('scan2cad_hint', { job: 'J3', kind: 'ignore', point: [0, 0, 0], radius: 4 })), /h2: ignore at \(0, 0, 0\), 4 mm round it/)
  assert.doesNotMatch(txt(await call('scan2cad_hint', { job: 'J3', remove: 'h1' })), /h1:/)
  assert.deepEqual(sent.at(-1), ['/api/jobs/J3/hints/h1'])
  // A job that is not an id never reaches an address (AUDIT-2026-11-30 S3).
  const before = sent.length
  for (const job of ['J3?forever&', '../app/quit?', '../settings/reset?', 'J3/hints', 7]) {
    assert.equal((await call('scan2cad_hint', { job, remove: 'x' })).isError, true, String(job))
    assert.equal((await call('scan2cad_result', { job })).isError, true, String(job))
  }
  assert.equal(sent.length, before, 'nothing sent')
  // Run again in axes of its own: the app's own way, answered when it is done.
  assert.match(txt(await call('scan2cad_axes', { job: 'J3', up: '+y', x: '+x' })), /Job J3 \(hook\.stl\): met\./)
  assert.deepEqual(sent.at(-1), ['/api/jobs/J3/axes', { up: '+y', x: '+x' }])
  // A direction of its own for up, the front instead of the long side: laid square, of length 1 (STUDIO.md W44).
  await call('scan2cad_axes', { job: 'J3', up: [0, 0, 2], front: [0.1, -1, 0.3] })
  const [, laid] = sent.at(-1)
  assert.equal(laid.up, '+z')
  assert.ok(Math.abs(Math.hypot(...laid.x) - 1) < 1e-6 && laid.x[2] === 0 && Math.abs(laid.x[0] * 0.1 - laid.x[1]) < 1e-6 && laid.x[0] > 0, String(laid.x))
  // Refused before anything is sent: no second direction, both, one along up, none at all.
  const asked = sent.length
  for (const bad of [{ up: '+z' }, { up: '+z', x: '+x', front: '-y' }, { up: '+z', x: [0.1, 0, 1] }, { up: [0, 0, 0], x: '+x' }, { up: 'top', x: '+x' }, {}, { square: true, up: '+z' }]) {
    assert.equal((await call('scan2cad_axes', { job: 'J3', ...bad })).isError, true, JSON.stringify(bad))
  }
  // Stood square by what the run read: not known, square already, and leaning.
  assert.match(txt(await call('scan2cad_axes', { job: 'J3', square: true })), /not known for this part/)
  align = { askew: { deg: 0, up: [0, 0, 1], x: [1, 0, 0] } }
  assert.match(txt(await call('scan2cad_axes', { job: 'J3', square: true })), /stands square already: nothing was run/)
  assert.equal(sent.length, asked, 'nothing sent')
  align = { askew: { deg: 3, up: [0, -0.052336, 0.99863], x: [1, 0, 0] } }
  assert.match(txt(await call('scan2cad_axes', { job: 'J3', square: true })), /met\./)
  assert.deepEqual(sent.at(-1), ['/api/jobs/J3/axes', { up: [0, -0.052336, 0.99863], x: [1, 0, 0] }])
  // A part an agent models: its brief.
  external = true
  assert.match(txt(await call('scan2cad_axes', { job: 'J3', up: '+z', x: '+x' })), /Read the guides\./)
})

test('what a cleanup is unsure of, answered by the agent: a waiting part’s own cleanup opened, and with the last place settled the part built', async () => {
  const sent = []
  const places = [
    { id: 'against-1', why: 'against', words: 'a piece against the part kept, 9.5 % of its size: a clamp or a stand?', at: [1, 2, 3], answers: ['keep', 'take'], answered: null, tool: null },
    { id: 'taken-2', why: 'taken', words: 'a piece apart from the part, 34.6 % of its size, taken', at: [9, 0, 0], answers: ['take'], answered: null, tool: { name: 'step', step: 'aa' } },
  ]
  const view = () => ({ scans: [{ k: 0, name: 'cup.ply', count: 1000 }], steps: [], current: { count: 900 }, mesh: {}, findings: places })
  const part = { id: 'P1', name: 'cup.ply', status: 'waiting', waitFor: 'cleaned' }
  const settledNow = () => {
    if (places.some((f) => !f.answered)) return {}
    part.status = 'not_done'
    return { sentTo: 'P1' }
  }
  const api = {
    get: async (p) => {
      if (p === '/api/jobs/P1') return { job: part, result: { whole: { points: 1000, kept: 900, unsure: places }, ...(part.status === 'waiting' ? {} : { review: { withinT: 88 }, tolerance: { T: 0.1 } }) }, files: [] }
      if (p === '/api/jobs/C1') return { job: { id: 'C1', name: 'cup.ply', status: 'done' }, files: [] }
      if (p === '/api/jobs/C1/clean') return view()
      throw Object.assign(new Error(`No route ${p}`), { status: 404 })
    },
    post: async (p, b) => {
      sent.push([p, b])
      if (p === '/api/jobs/P1/cleanup') return { id: 'C1', name: 'cup.ply' }
      if (p.startsWith('/api/jobs/C1/clean/findings/')) {
        places.find((f) => f.id === p.split('/').pop()).answered = b.answer
        return { ...view(), ...settledNow() }
      }
      if (p === '/api/jobs/C1/clean/steps') {
        places[1].answered = 'keep'
        return { ...view(), added: 's1', current: { count: 950, steps: [{ id: 's1', before: 900, after: 900 }] }, ...settledNow() }
      }
      throw Object.assign(new Error(`No route ${p}`), { status: 404 })
    },
  }
  const { call } = makeServer({ getApp: async () => api, log: () => {}, answerMs: 5000 })
  const txt = (r) => r.content.map((c) => c.text).join('\n')
  assert.match(txt(await call('scan2cad_result', { job: 'P1' })), /unsure of: a piece against.*scan2cad_clean with action open/s)
  const opened = txt(await call('scan2cad_clean', { action: 'open', job: 'P1' }))
  assert.match(opened, /Cleanup C1 of the part P1/)
  assert.match(opened, /Unsure of, 2 of 2 still open:\n- against-1: a piece against .*, at \(1, 2, 3\): answers: keep, take\n- taken-2: .*answers: take \(or by steps of your own\)/)
  assert.equal((await call('scan2cad_clean', { action: 'answer', finding: 'against-1', answer: 'yes' })).isError, true)
  assert.match(txt(await call('scan2cad_clean', { action: 'answer', finding: 'against-1', answer: 'take' })), /: taken away; 900 points now, 1 still open: taken-2/)
  assert.deepEqual(sent.at(-1), ['/api/jobs/C1/clean/findings/against-1', { answer: 'take' }])
  // The other by a step of the agent's own: the last place settled, the part is built and answered with.
  assert.match(txt(await call('scan2cad_clean', { action: 'apply', step: { op: 'isolate', params: {} } })), /Job P1 \(cup\.ply\): not done\.[\s\S]*88 % of the scan/)
})
