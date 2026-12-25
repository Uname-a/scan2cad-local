// SPDX-License-Identifier: AGPL-3.0-only
// The Fusion add-in (ROADMAP D2): the routes it asks (fusionaddin.js), its zip,
// and its Python as far as it runs without Fusion (fusion_addin_test.py, and
// its client against this service). Nothing here starts Fusion.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { spawn, spawnSync } from 'node:child_process'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'data')
process.env.SCANLOCAL_JOBS_DIR = path.join(tmp, 'jobs')
process.env.SCANLOCAL_CONFIG_DIR = path.join(tmp, 'config')
process.env.SCANLOCAL_INBOX_DIR = path.join(tmp, 'inbox')
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const { startService } = await import('../src/service.js')
const { cadScripts, FUSION_DIR } = await import('../src/cadscript.js')
const { addinZip, GEAR_FORMAT, PLAN_FORMAT, PLAN_WITH_BODIES } = await import('../src/fusionaddin.js')

const treeText = fs.readFileSync(new URL('./fixtures/block-tree.json', import.meta.url), 'utf8')
const tree = JSON.parse(treeText)
const token = 'fusion-test-token'

/** A finished part in the service's jobs, as a run leaves it. */
function finishedPart(svc, name, t = tree) {
  const job = svc.jobs.create({ name })
  const dir = svc.jobs.dirOf(job.id)
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'cad-tree.json'), JSON.stringify(t))
  fs.writeFileSync(path.join(dir, 'out', `${name}_fusion.py`), cadScripts(name, t).fusion)
  Object.assign(svc.jobs.get(job.id), { status: 'done', finished: '2026-11-23T10:00:00.000Z', result: { withinT: 98.5, T: 0.1 } })
  return job.id
}

async function withService(fn) {
  const svc = await startService({ port: 0, log: () => {}, openInbox: false, apiToken: token })
  try {
    const get = (p, h = { 'x-scan2cad-token': token }) => fetch(new URL(p, svc.url), { headers: h })
    await fn(svc, get)
  } finally {
    for (const j of svc.jobs.list()) svc.jobs.remove(j.id, { forever: true })
    await svc.close()
  }
}

/** A Python 3 that runs (Windows' python3 may be the store's stub), or null. */
const python = ['python3', 'python'].find((p) => {
  const r = spawnSync(p, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' })
  return r.status === 0 && r.stdout.trim() === '3'
})
// On GitHub's runners there is one: a missing Python fails there instead of leaving these out.
const noPython = python || process.env.CI ? false : 'no Python 3 here'

const run = (args) =>
  new Promise((resolve) => {
    const p = spawn(python, args, { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' } })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('close', (code) => resolve({ code, out }))
  })

test('the finished parts and their steps, with the token alone; a part changed has a new version, one renamed has not', () =>
  withService(async (svc, get) => {
    assert.equal((await get('/api/fusion/parts', {})).status, 401)
    assert.equal((await get('/api/fusion/parts/x', {})).status, 401)
    const id = finishedPart(svc, 'block')
    svc.jobs.create({ name: 'a draft' })
    const none = finishedPart(svc, 'no tree', { features: [] })
    const { parts } = await (await get('/api/fusion/parts')).json()
    assert.deepEqual(parts.map((p) => p.name), ['block'], 'neither the draft nor the part with no steps')
    assert.deepEqual({ ...parts[0], rev: null }, { id, name: 'block', status: 'done', finished: '2026-11-23T10:00:00.000Z', withinT: 98.5, T: 0.1, rev: null, steps: 9, missed: 0, brought: 0 })
    const plan = await (await get(`/api/fusion/parts/${id}`)).json()
    assert.equal(plan.format, PLAN_FORMAT)
    assert.equal(plan.rev, parts[0].rev)
    assert.equal(plan.steps.length, 9)
    assert.deepEqual(plan.parameters.map((p) => p.length), plan.parameters.map(() => 3))
    assert.equal((await get(`/api/fusion/parts/${none}`)).status, 404)
    assert.equal((await get('/api/fusion/parts/nope')).status, 404)
    svc.jobs.rename(id, 'renamed')
    const renamed = (await (await get('/api/fusion/parts')).json()).parts[0]
    assert.deepEqual([renamed.name, renamed.rev], ['renamed', plan.rev])
    const other = structuredClone(tree)
    const x = other.features.find((f) => f.kind === 'extrude')
    x.extent.to += 1.5
    fs.writeFileSync(path.join(svc.jobs.dirOf(id), 'cad-tree.json'), JSON.stringify(other))
    assert.notEqual((await (await get('/api/fusion/parts')).json()).parts[0].rev, plan.rev)
    // Being changed: neither listed nor built half way.
    svc.jobs.get(id).status = 'running'
    assert.deepEqual((await (await get('/api/fusion/parts')).json()).parts, [])
    assert.equal((await get(`/api/fusion/parts/${id}`)).status, 404)
    svc.jobs.get(id).status = 'done'
  }))

test('a part with a body brought in has a format an add-in from before it refuses whole', () =>
  withService(async (svc, get) => {
    const features = [...tree.features, { id: 99, kind: 'thread', name: 'Thread M10', body: 34, result: { status: 'ok' } }]
    const id = finishedPart(svc, 'bolt', { ...tree, features, brought: [{ feature: 99, there: [34], bodies: [{ id: 34, name: 'Bolt', step: 'eJwDAAAAAAE=' }] }] })
    const plan = await (await get(`/api/fusion/parts/${id}`)).json()
    assert.deepEqual([plan.format, plan.missed, plan.brought, plan.steps.at(-1).kind], [PLAN_WITH_BODIES, [], ['Thread M10: a thread'], 'body'])
    // A gear's outline is a format of its own; with a body beside it the plan is of the body's.
    const gear = { id: 98, kind: 'gear', name: 'Gear', teeth: 20, module: 2, pressureDeg: 20, helixDeg: 0, shift: 0, tipDiameter: 44, rootDiameter: 35, rootFillet: 0, from: 0, to: 10, origin: [0, 0, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0], op: 'new', result: { status: 'ok', bodies: [98] } }
    const formatOf = async (more, brought) => (await (await get(`/api/fusion/parts/${finishedPart(svc, 'gear', { ...tree, features: [...tree.features, ...more], brought })}`)).json()).format
    const thread = features.at(-1)
    assert.equal(await formatOf([gear], []), GEAR_FORMAT)
    assert.equal(await formatOf([gear, thread], [{ feature: 99, there: [34, 98], bodies: [{ id: 34, name: 'Bolt', step: 'eJwDAAAAAAE=' }] }]), PLAN_WITH_BODIES)
    assert.deepEqual([PLAN_FORMAT, GEAR_FORMAT, PLAN_WITH_BODIES], [1, 2, 3])
  }))

/** A zip's files from its central directory: { name: Buffer }. */
function unzip(buf) {
  const files = {}
  let i = buf.readUInt32LE(buf.length - 6)
  for (let n = buf.readUInt16LE(buf.length - 12); n > 0; n--) {
    const [method, size, nameLen, at] = [buf.readUInt16LE(i + 10), buf.readUInt32LE(i + 20), buf.readUInt16LE(i + 28), buf.readUInt32LE(i + 42)]
    const name = buf.toString('utf8', i + 46, i + 46 + nameLen)
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28)
    const data = buf.subarray(start, start + size)
    files[name] = method ? zlib.inflateRawSync(data) : data
    i += 46 + nameLen
  }
  return files
}

test('the add-in as a zip: its folder as Fusion wants it, nothing Python left behind', () =>
  withService(async (svc, get) => {
    const r = await get('/api/fusion/addin')
    assert.equal(r.headers.get('content-type'), 'application/zip')
    assert.match(r.headers.get('content-disposition'), /Scan2CAD-for-Fusion\.zip/)
    const files = unzip(Buffer.from(await r.arrayBuffer()))
    assert.deepEqual(Object.keys(files).sort(), ['16x16', '32x32', '64x64'].map((s) => `Scan2CAD/resources/${s}.png`).concat(['Scan2CAD/Scan2CAD.manifest', 'Scan2CAD/Scan2CAD.py', 'Scan2CAD/client.py', 'Scan2CAD/runner.py']).sort())
    const m = JSON.parse(files['Scan2CAD/Scan2CAD.manifest'])
    assert.deepEqual([m.autodeskProduct, m.type, m.supportedOS], ['Fusion', 'addin', 'windows|mac'])
    // Fusion finds the entry by the folder's name.
    assert.match(String(files['Scan2CAD/Scan2CAD.py']), /^def run\(context\):/m)
    assert.deepEqual(Object.keys(unzip(addinZip())), Object.keys(files))
  }))

test('the installer ships the add-in folder beside the service', () => {
  const yml = fs.readFileSync(new URL('../../desktop/electron-builder.yml', import.meta.url), 'utf8')
  assert.match(yml, /^\s+- integrations\/\*\*$/m)
  assert.equal(path.relative(path.resolve(import.meta.dirname, '..'), FUSION_DIR).replaceAll('\\', '/'), 'integrations/fusion/Scan2CAD')
})

test('the part\'s own script carries the add-in\'s runner, its steps as Python reads them', () => {
  const { fusion } = cadScripts('a "part"', tree)
  const runner = fs.readFileSync(path.join(FUSION_DIR, 'runner.py'), 'utf8').replace(/\r\n/g, '\n')
  assert.ok(fusion.includes(runner.slice(runner.indexOf('import ast'))))
  assert.doesNotMatch(fusion, /from \. import/)
  assert.doesNotMatch(fusion, /^STEPS = \[/m, "JSON's true, false and null are no Python")
})

test('every step the scripts write is one the add-in takes', () => {
  const written = fs.readFileSync(new URL('../src/cadscript.js', import.meta.url), 'utf8').matchAll(/steps\.push\(\{ kind: '(\w+)'/g)
  const kinds = new Set([...written].map((m) => m[1]))
  const taken = /^STEP_KINDS = \((.*)\)\r?$/m.exec(fs.readFileSync(path.join(FUSION_DIR, 'client.py'), 'utf8'))[1]
  assert.ok(kinds.has('draft') && kinds.has('trim'), [...kinds].join())
  for (const k of kinds) assert.ok(taken.includes(`'${k}'`), `${k} is refused by the add-in`)
})

test('the add-in\'s Python without Fusion', { skip: noPython }, async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'py-'))
  await withService(async (svc, get) => {
    const id = finishedPart(svc, 'block')
    fs.writeFileSync(path.join(dir, 'plan.json'), await (await get(`/api/fusion/parts/${id}`)).text())
  })
  fs.writeFileSync(path.join(dir, 'block_fusion.py'), cadScripts('block', tree).fusion)
  const r = await run([path.join(import.meta.dirname, 'fusion_addin_test.py'), path.join(dir, 'plan.json'), path.join(dir, 'block_fusion.py')])
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /Ran \d\d tests/)
})

test('the add-in\'s client against this service: the token from control.json, the list and the steps', { skip: noPython }, () =>
  withService(async (svc) => {
    const id = finishedPart(svc, 'block')
    const dir = fs.mkdtempSync(path.join(tmp, 'ctl-'))
    const file = path.join(dir, 'control.json')
    const py = [
      'import json, sys',
      `sys.path.insert(0, ${JSON.stringify(path.dirname(FUSION_DIR))})`,
      'from Scan2CAD import client',
      'try:',
      '    c = client.read_control(sys.argv[1])',
      '    ps = client.parts(c)',
      "    print(json.dumps([ps[0]['id'], len(client.plan(c, ps[0]['id'])['steps'])]))",
      'except client.ScanError as err:',
      "    print('said: ' + str(err))",
    ].join('\n')
    fs.writeFileSync(file, JSON.stringify({ url: svc.url, token, pid: 1 }), { mode: 0o600 })
    const ok = await run(['-c', py, file])
    assert.deepEqual(JSON.parse(ok.out), [id, 9])
    fs.writeFileSync(file, JSON.stringify({ url: svc.url, token: 'an-old-one', pid: 1 }))
    assert.match((await run(['-c', py, file])).out, /^said: .*started again/)
  }))
