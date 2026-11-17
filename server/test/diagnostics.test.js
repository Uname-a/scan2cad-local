// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The diagnostics bundle (AUDIT F8, L12): a job's record, logs and transcript,
// the app's log and settings — and none of the keys and tokens planted in
// them, in any file; the manifest says what is in it and how much was scrubbed.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-diag-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const { buildDiagnostics, makeScrubber, safeSettings } = await import('../src/diagnostics.js')
const { Settings } = await import('../src/settings.js')
const { diagnostics } = await import('../bin/scan2cad.mjs')

// Fake secrets, each in a provider's shape (none is real).
const OPENROUTER = `sk-or-v1-${'a1b2c3d4'.repeat(8)}`
const ANTHROPIC = `sk-ant-api03-${'Zx9_Yw8-'.repeat(10)}AA`
const OPENAI = `sk-proj-${'Qr7sT6uV'.repeat(6)}`
const GOOGLE = `AIza${'Sy0FakeKey1234567890abcdefghijk'}`
const SERVICE_TOKEN = 'svcTok_9f8e7d6c5b4a3f2e1d0c9b8a'
const BEARER = 'eyJhbGciOiJIUzI1NiJ9.fakepayload.fakesig42'
const UNSHAPED = 'hunter2hunter2hunter2' // a password with no provider's shape: caught by its field's name
const ENV_GEMINI = 'gemini-env-key-0123456789abcdef'
const SECRETS = [OPENROUTER, ANTHROPIC, OPENAI, GOOGLE, SERVICE_TOKEN, BEARER, UNSHAPED, ENV_GEMINI]

/** The files in a zip, read back by its central directory. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const n = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  const out = {}
  for (let i = 0; i < n; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50)
    const method = buf.readUInt16LE(at + 10)
    const size = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8')
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const body = buf.subarray(start, start + size)
    out[name] = method === 8 ? zlib.inflateRawSync(body) : body
    at += 46 + nameLen
  }
  return out
}

/** No planted secret, nor its last eight characters, in any file of the bundle. */
function assertClean(files) {
  for (const [name, data] of Object.entries(files)) {
    const text = data.toString('utf8')
    for (const s of SECRETS) {
      assert.ok(!text.includes(s), `${name} still holds a planted secret (${s.slice(0, 6)}…)`)
      assert.ok(!text.includes(s.slice(-8)), `${name} still holds the end of a planted secret (${s.slice(0, 6)}…)`)
    }
  }
}

/** A job folder as jobs.js and agent.js leave one, a secret in each of its texts. */
function plantJob(root, id = '20261117-120000-abc123') {
  const dir = path.join(root, 'jobs', id)
  fs.mkdirSync(path.join(dir, 'agent'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ id, name: 'bracket.stl', status: 'failed', error: `401 from https://openrouter.ai/api/v1?key=${GOOGLE}`, description: 'steel bracket' }, null, 2))
  fs.writeFileSync(
    path.join(dir, 'log.jsonl'),
    [
      { t: '2026-11-17T12:00:00Z', msg: 'Model: openrouter openai/gpt-6.1-sol' },
      { t: '2026-11-17T12:00:01Z', msg: `Request failed: Authorization: Bearer ${BEARER}` },
      { t: '2026-11-17T12:00:02Z', msg: `The key ${OPENAI} was refused` },
      { t: '2026-11-17T12:00:03Z', msg: `Saved to ${path.join(os.homedir(), 'Documents', 'Scan2CAD', 'jobs', id)}` },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n') + '\n',
  )
  // The transcript: a key inside a tool's answer (JSON in JSON), a token header line, the page's address with its token.
  fs.writeFileSync(
    path.join(dir, 'agent', 'transcript.jsonl'),
    [
      { role: 'assistant', text: 'Reading the scan' },
      { tool: 'banana', args: { tool: 'session_state' }, result: JSON.stringify({ env: { OPENROUTER_API_KEY: OPENROUTER }, note: `anthropic ${ANTHROPIC}` }) },
      { tool: 'debug', result: `GET /api/state\r\nx-scan2cad-token: ${SERVICE_TOKEN}\r\nhost: 127.0.0.1` },
      { tool: 'debug', result: `opened http://127.0.0.1:8470/?t=${SERVICE_TOKEN}`, password: UNSHAPED },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n') + '\n',
  )
  fs.writeFileSync(path.join(dir, 'agent', 'view-1763380800000-1.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))
  fs.writeFileSync(path.join(dir, 'input', 'bracket.stl'), 'solid x\nendsolid x\n')
  fs.writeFileSync(path.join(dir, 'out', 'bracket.step'), 'ISO-10303-21;\nSECRET-DESIGN\n')
  return { id, dir }
}

function plantConfig(root) {
  const configDir = path.join(root, 'config')
  fs.mkdirSync(configDir, { recursive: true })
  fs.writeFileSync(
    path.join(configDir, 'scan2cad.log'),
    [
      '[12:00:00] scanlocal on http://127.0.0.1:8470/',
      `[12:00:01] window opened at http://127.0.0.1:8470/?t=${SERVICE_TOKEN}`,
      `[12:00:02] headers {"x-api-key": "${ANTHROPIC}", "Content-Type": "application/json"}`,
      `[12:00:03] cookie s2c_token_8470=${SERVICE_TOKEN}`,
      `[12:00:04] gemini ${ENV_GEMINI} from the environment`,
    ].join('\n'),
  )
  // The log rotated just before the failure (desktop/logfile.cjs): the one before holds secrets too.
  fs.writeFileSync(path.join(configDir, 'scan2cad.log.1'), `[11:59:59] retry with Authorization: Bearer ${BEARER}\n[11:59:59] key ${OPENAI}\n`)
  return configDir
}

test('a job bundle holds its record, log, transcript, pictures, the app log and settings, and no secret', async () => {
  const root = fs.mkdtempSync(path.join(tmp, 'job-'))
  const job = plantJob(root)
  const configDir = plantConfig(root)
  const settings = new Settings(path.join(configDir, 'settings.json'))
  settings.update({ keys: { openrouter: { apiKey: OPENROUTER }, anthropic: { apiKey: ANTHROPIC } }, llm: { provider: 'openrouter', model: 'openai/gpt-6.1-sol' } })
  const engineToken = settings.get().engine.token
  const b = await buildDiagnostics({ job, settings, configDir, secrets: [SERVICE_TOKEN], env: { GEMINI_API_KEY: ENV_GEMINI }, engineLog: [{ t: '2026-11-17T12:00:00Z', msg: `engine page ?token=${engineToken}` }], hardware: { cpu: 'Fake CPU', cores: 8, gpus: [] } })
  const files = unzip(b.zip)
  for (const f of ['MANIFEST.json', 'job/job.json', 'job/log.jsonl', 'job/agent/transcript.jsonl', 'job/agent/view-1763380800000-1.png', 'job/files.json', 'app/scan2cad.log', 'app/scan2cad.log.1', 'app/engine.log', 'app/settings.json', 'app/versions.json', 'app/hardware.json']) assert.ok(files[f], `${f} is in the bundle`)
  assertClean(files)
  assert.ok(!Object.values(files).some((d) => d.includes(engineToken)), "the engine's token is scrubbed")
  // The part's own files are listed, never sent.
  assert.ok(!Object.values(files).some((d) => d.includes('SECRET-DESIGN')))
  assert.deepEqual(JSON.parse(files['job/files.json']).out.map((f) => f.name), ['bracket.step'])
  // The settings: whether a key is set and where it is kept, nothing of the key itself, not even its last four.
  const s = JSON.parse(files['app/settings.json'])
  assert.equal(s.keys.openrouter.hasKey, true)
  assert.equal(s.keys.openrouter.storage, 'plain')
  assert.equal(s.keys.openrouter.last4, undefined)
  assert.equal(s.engine.token, undefined)
  assert.equal(s.llm.model, 'openai/gpt-6.1-sol')
  // What the scrubbed lines still say: the header's name, the marker; the home folder as ~.
  const transcript = files['job/agent/transcript.jsonl'].toString()
  assert.match(transcript, /x-scan2cad-token: \[scrubbed:/)
  assert.match(transcript, /Reading the scan/)
  assert.match(files['job/log.jsonl'].toString(), /Authorization: \[scrubbed:authorization\]/)
  assert.ok(!files['job/log.jsonl'].toString().includes(os.homedir()))
  assert.match(files['job/log.jsonl'].toString(), /~[\\/]+Documents/)
  // The page's pictures are as they were.
  assert.deepEqual([...files['job/agent/view-1763380800000-1.png']], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
})

test('the manifest lists every file and counts what was scrubbed, never a value', async () => {
  const root = fs.mkdtempSync(path.join(tmp, 'man-'))
  const job = plantJob(root)
  const configDir = plantConfig(root)
  const settings = new Settings(path.join(configDir, 'settings.json'))
  settings.update({ keys: { openrouter: { apiKey: OPENROUTER } } })
  const b = await buildDiagnostics({ job, settings, configDir, secrets: [SERVICE_TOKEN], env: { GEMINI_API_KEY: ENV_GEMINI }, hardware: null })
  const files = unzip(b.zip)
  const m = JSON.parse(files['MANIFEST.json'])
  assert.deepEqual(m, b.manifest)
  assert.equal(m.kind, 'scan2cad-diagnostics')
  assert.equal(m.job.id, job.id)
  assert.equal(m.pictures, true)
  // Every file but the manifest is listed, with its size as written.
  assert.deepEqual(m.files.map((f) => f.name).sort(), Object.keys(files).filter((f) => f !== 'MANIFEST.json').sort())
  for (const f of m.files) assert.equal(f.bytes, files[f.name].length, `${f.name}: size`)
  // The counts add up, file by file and by kind; each planted secret was counted.
  const perFile = m.files.reduce((a, f) => a + (f.scrubbed ?? 0), 0)
  assert.equal(m.scrubbed.total, perFile + m.scrubbed.settingsFields)
  assert.equal(m.scrubbed.total, Object.values(m.scrubbed.byKind).reduce((a, b) => a + b, 0) + m.scrubbed.settingsFields)
  assert.ok(m.scrubbed.total >= 10, `scrubbed ${m.scrubbed.total}`)
  assert.ok(m.scrubbed.settingsFields >= 1, "the engine's token, taken out of the settings")
  for (const kind of ['known key or token', 'authorization header', 'openai key', 'secret field']) assert.ok(m.scrubbed.byKind[kind] > 0, `counted: ${kind}`)
  assert.equal(m.files.find((f) => f.name === 'job/agent/transcript.jsonl').scrubbed >= 3, true)
  assert.equal(m.files.find((f) => f.name === 'job/agent/view-1763380800000-1.png').scrubbed, null)
  assert.match(m.versions.node, /^v\d+/)
  assert.ok(m.versions.app)
  assertClean({ 'MANIFEST.json': files['MANIFEST.json'] })
})

test('pictures can be left out, and the manifest says so', async () => {
  const root = fs.mkdtempSync(path.join(tmp, 'nopic-'))
  const job = plantJob(root)
  const b = await buildDiagnostics({ job, configDir: null, pictures: false, env: {} })
  const files = unzip(b.zip)
  assert.ok(!Object.keys(files).some((f) => f.endsWith('.png')))
  assert.equal(b.manifest.pictures, false)
  assert.deepEqual(b.manifest.omitted.map((o) => o.name), ['job/agent/view-1763380800000-1.png'])
  assert.ok(files['job/agent/transcript.jsonl'])
  assertClean(files)
})

test('the scrubber: provider key shapes, headers, fields and addresses; ordinary words and numbers kept', () => {
  const s = makeScrubber({ secrets: ['known-token-value-123'], home: '' })
  const cases = [
    [`key ${OPENROUTER}`, 'openrouter key'],
    [`key ${ANTHROPIC}`, 'anthropic key'],
    [`key ${OPENAI}`, 'openai key'],
    [`key ${GOOGLE}`, 'google key'],
    [`xai-${'A1b2C3d4'.repeat(4)}`, 'xai key'],
    [`gsk_${'A1b2C3d4'.repeat(4)}`, 'groq key'],
    ['Authorization: Basic dXNlcjpwYXNzd29yZA==', 'authorization header'],
    [`"authorization":"Bearer ${BEARER}"`, 'authorization header'],
    [`fetch with Bearer ${BEARER}`, 'bearer token'],
    ['{"apiKeyEnc": "AQAAANCMnd8BFdERjHoAwE/Cl+sBAAAA"}', 'secret field'],
    ['{\\"token\\": \\"abcdefgh12345678\\"}', 'secret field'],
    ['https://generativelanguage.googleapis.com/v1/models?key=abc123def456', 'address token'],
    ['the token known-token-value-123 here', 'known key or token'],
  ]
  for (const [text, kind] of cases) {
    const before = s.counts[kind] ?? 0
    const r = s.scrub(text)
    assert.equal(r.n, 1, `${text}: one taken (${r.text})`)
    assert.equal(s.counts[kind], before + 1, `${text}: counted as ${kind} (${JSON.stringify(s.counts)})`)
    assert.match(r.text, /\[scrubbed:/)
  }
  // Not secrets: counts of tokens, a model's name, a short value, a switch.
  for (const text of ['{"maxOutputTokens": 16000, "contextTokens": 131072}', 'model openai/gpt-6.1-sol', '"token": true', 'skeleton sk-short', '"hasKey": true, "storage": "system"']) {
    const r = s.scrub(text)
    assert.equal(r.text, text)
    assert.equal(r.n, 0)
  }
})

test('settings as on disk (the app not running): keys and encrypted keys cut to whether one is set', () => {
  const { settings, removed } = safeSettings({ llm: { provider: 'anthropic' }, keys: { anthropic: { apiKeyEnc: 'AQAAANCMnd8BFdERjHoAwE' }, openai: { apiKey: OPENAI, baseUrl: 'https://api.openai.com/v1' } }, engine: { token: 'abcdefghijklmnop', consent: true } })
  assert.deepEqual(settings.keys, { anthropic: { hasKey: true, storage: 'system' }, openai: { hasKey: true, storage: 'plain', baseUrl: 'https://api.openai.com/v1' } })
  assert.equal(settings.engine.token, undefined)
  assert.equal(settings.engine.consent, true)
  assert.equal(removed, 3)
})

test('scan2cad diagnostics, with the app not running: a bundle from its files, with no secret', async () => {
  const root = fs.mkdtempSync(path.join(tmp, 'cli-'))
  const job = plantJob(root)
  const configDir = plantConfig(root)
  fs.writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify({ keys: { openrouter: { apiKey: OPENROUTER }, anthropic: { apiKeyEnc: 'AQAAANCMnd8BFdERjHoAwE/Cl+sBAAAAfake' } }, engine: { token: 'engine-token-abcdef123456' } }))
  const userData = path.join(root, 'userdata')
  fs.mkdirSync(userData)
  const vars = { SCANLOCAL_USER_DATA: userData, SCANLOCAL_CONFIG_DIR: configDir, SCANLOCAL_JOBS_DIR: path.join(root, 'jobs'), SCANLOCAL_API_TOKEN: SERVICE_TOKEN, GEMINI_API_KEY: ENV_GEMINI }
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  Object.assign(process.env, vars)
  const said = []
  const out = path.join(root, 'bundle.zip')
  try {
    assert.equal(await diagnostics([job.id, '--out', out, '--no-pictures'], { say: (m) => said.push(m) }), 0)
    assert.equal(await diagnostics(['no-such-job', '--out', path.join(root, 'x.zip')], { say: () => {} }), 2)
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
  assert.match(said.join('\n'), /not running/)
  const files = unzip(fs.readFileSync(out))
  assert.ok(files['job/agent/transcript.jsonl'] && files['app/scan2cad.log'] && files['app/settings.json'])
  assert.ok(!Object.keys(files).some((f) => f.endsWith('.png')))
  assertClean(files)
  assert.ok(!Object.values(files).some((d) => d.includes('engine-token-abcdef123456') || d.includes('AQAAANCMnd8BFdERjHoAwE')))
  assert.deepEqual(JSON.parse(files['app/settings.json']).keys.anthropic, { hasKey: true, storage: 'system' })
})

test('the service: GET /api/jobs/:id/diagnostics and /api/diagnostics, behind the token, with no secret', async () => {
  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false, apiToken: SERVICE_TOKEN })
  try {
    const base = svc.url.replace(/\/$/, '')
    const h = { 'x-scan2cad-token': SERVICE_TOKEN }
    await fetch(`${base}/api/settings`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: { openrouter: { apiKey: OPENROUTER } } }) })
    const job = await (await fetch(`${base}/api/jobs`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'bracket.stl' }) })).json()
    svc.jobs.log(job.id, `retrying with Authorization: Bearer ${BEARER} and ${OPENROUTER}`)
    fs.mkdirSync(path.join(svc.jobs.dirOf(job.id), 'agent'), { recursive: true })
    fs.writeFileSync(path.join(svc.jobs.dirOf(job.id), 'agent', 'transcript.jsonl'), `${JSON.stringify({ tool: 'x', result: `x-scan2cad-token: ${SERVICE_TOKEN}` })}\n`)
    assert.equal((await fetch(`${base}/api/jobs/${job.id}/diagnostics`)).status, 401)
    const r = await fetch(`${base}/api/jobs/${job.id}/diagnostics?pictures=0`, { headers: h })
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('content-type'), 'application/zip')
    assert.match(r.headers.get('content-disposition'), new RegExp(`scan2cad-diagnostics-${job.id}-\\d{8}-\\d{6}\\.zip`))
    const files = unzip(Buffer.from(await r.arrayBuffer()))
    assert.ok(files['job/job.json'] && files['job/log.jsonl'] && files['job/agent/transcript.jsonl'] && files['app/settings.json'] && files['app/hardware.json'])
    assertClean(files)
    assert.equal(JSON.parse(files['MANIFEST.json']).pictures, false)
    const app = await fetch(`${base}/api/diagnostics`, { headers: h })
    assert.equal(app.status, 200)
    const appFiles = unzip(Buffer.from(await app.arrayBuffer()))
    assert.ok(!Object.keys(appFiles).some((f) => f.startsWith('job/')))
    assert.equal(JSON.parse(appFiles['MANIFEST.json']).job, null)
    assertClean(appFiles)
    assert.equal((await fetch(`${base}/api/jobs/nope/diagnostics`, { headers: h })).status, 404)
  } finally {
    await svc.close()
  }
})
