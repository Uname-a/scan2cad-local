// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-test-'))
process.env.SCANLOCAL_DATA_DIR = tmp

const { checkStl } = await import('../src/verify.js')
const { Settings } = await import('../src/settings.js')
const { chooseTolerance, safeName } = await import('../src/pipeline.js')
const { plyHeader, classifyInputs } = await import('../src/meshprep.js')
const { toOpenAiMessages, toAnthropicMessages } = await import('../src/llm.js')

function cubeStl(file, size = 10, dropLast = false) {
  const v = (x, y, z) => [x * size, y * size, z * size]
  const quads = [
    [v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)],
    [v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)],
    [v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)],
    [v(0, 1, 0), v(0, 1, 1), v(1, 1, 1), v(1, 1, 0)],
    [v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0)],
    [v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)],
  ]
  const tris = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]])
  if (dropLast) tris.pop()
  const buf = Buffer.alloc(84 + tris.length * 50)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.flat().forEach((x, k) => buf.writeFloatLE(x, 84 + i * 50 + 12 + k * 4)))
  fs.writeFileSync(file, buf)
}

test('a closed cube STL is manifold with its volume', () => {
  const f = path.join(tmp, 'cube.stl')
  cubeStl(f, 10)
  const r = checkStl(f)
  assert.equal(r.triangles, 12)
  assert.equal(r.manifold, true)
  assert.ok(Math.abs(r.volume - 1000) < 1e-6)
})

test('an STL with a triangle missing reports its open edges', () => {
  const f = path.join(tmp, 'open.stl')
  cubeStl(f, 10, true)
  const r = checkStl(f)
  assert.equal(r.manifold, false)
  assert.equal(r.boundaryEdges, 3)
})

test('settings never show keys, keep them on an empty patch, drop them on null', () => {
  const s = new Settings(path.join(tmp, 'settings.json'))
  s.update({ keys: { openrouter: { apiKey: 'sk-or-secret-1234' } } })
  const view = s.publicView()
  assert.equal(view.keys.openrouter.hasKey, true)
  assert.equal(view.keys.openrouter.last4, '1234')
  assert.ok(!JSON.stringify(view).includes('secret'))
  assert.ok(!('token' in view.engine))
  s.update({ keys: { openrouter: { apiKey: '' } } })
  assert.equal(s.keyFor('openrouter'), 'sk-or-secret-1234')
  s.update({ keys: { openrouter: { apiKey: null } } })
  assert.equal(new Settings(path.join(tmp, 'settings.json')).get().keys.openrouter.apiKey, undefined)
})

test('settings refuse an unknown provider and clamp the step budget', () => {
  const s = new Settings(path.join(tmp, 'settings2.json'))
  assert.throws(() => s.update({ keys: { nope: { apiKey: 'x' } } }))
  s.update({ llm: { maxSteps: 99999 } })
  assert.equal(s.get().llm.maxSteps, 70)
})

test('tolerance: given beats noise; a sheet-metal guess widens nothing by itself (AUDIT Q3, tolerance.test.js)', () => {
  assert.equal(chooseTolerance({ jobTolerance: 0.05, qa: { sheet: {} } }).T, 0.05)
  assert.equal(chooseTolerance({ qa: { sheet: { gauge: { p5: 1.45, p50: 1.5, p95: 1.6 } } } }).T, 0.1)
  assert.equal(chooseTolerance({ qa: { noise: { median: 0.06 } } }).T, 0.18)
  assert.equal(chooseTolerance({ qa: { noise: { median: 0.004 } } }).T, 0.1)
})

test('safe names', () => {
  assert.equal(safeName('My Part (v2).stl'), 'My_Part_v2')
  assert.equal(safeName('../../evil'), 'evil')
  // Letters of any script kept (PLAN BUG-2); decomposed accents put together first.
  assert.equal(safeName('Gehäuse.stl'), 'Gehäuse')
  assert.equal(safeName('Gehäuse.stl'), 'Gehäuse')
  assert.equal(safeName('部品 v2.stl'), '部品_v2')
  assert.equal(safeName('Ωmega-ŁÓDŹ_3.ply'), 'Ωmega-ŁÓDŹ_3')
  // Never a device name Windows keeps; never empty; 60 characters, none split.
  assert.equal(safeName('CON.stl'), 'CON_')
  assert.equal(safeName('com1.stl'), 'com1_')
  assert.equal(safeName('console.stl'), 'console')
  assert.equal(safeName('###.stl'), 'part')
  assert.equal([...safeName('𝔸'.repeat(80))].length, 60)
})

test("a part's project is found again after a rename, or from before names kept letters", async () => {
  const { projectFiles } = await import('../src/pipeline.js')
  const dir = fs.mkdtempSync(path.join(tmp, 'proj-'))
  fs.mkdirSync(path.join(dir, 'out'))
  // Built before: Gehäuse's files were Geh_use.
  for (const f of ['Geh_use.bananascan', 'Geh_use_prep.bananascan', 'Geh_use_as-built.bananascan']) fs.writeFileSync(path.join(dir, 'out', f), '')
  const p = projectFiles(dir, 'Gehäuse.stl')
  assert.equal(p.base, 'Geh_use')
  assert.equal(path.basename(p.project), 'Geh_use.bananascan')
  assert.equal(path.basename(p.asBuilt), 'Geh_use_as-built.bananascan')
  // The name as files are named now wins when it is there.
  fs.writeFileSync(path.join(dir, 'out', 'Gehäuse.bananascan'), '')
  assert.equal(projectFiles(dir, 'Gehäuse.stl').base, 'Gehäuse')
  // No project yet: the name the run will give it.
  assert.equal(projectFiles(path.join(tmp, 'none'), 'Neu.stl').base, 'Neu')
})

test('a PLY without faces is a point cloud; meshes are preferred over it', () => {
  const cloud = path.join(tmp, 'cloud.ply')
  fs.writeFileSync(cloud, 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 0 0\n0 1 0\n')
  const mesh = path.join(tmp, 'mesh.ply')
  fs.writeFileSync(mesh, 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n')
  assert.equal(plyHeader(cloud).faces, 0)
  assert.equal(plyHeader(mesh).faces, 1)
  assert.deepEqual(classifyInputs([cloud]), { mesh: null, cloud, meshes: [], clouds: [cloud] })
  assert.equal(classifyInputs([cloud, mesh]).mesh, mesh)
  assert.equal(classifyInputs([cloud, mesh]).cloud, null)
})

test('OpenAI-shaped messages: tool calls, results, then pictures as a user turn', () => {
  const img = { mime: 'image/png', data: 'AAAA' }
  const msgs = [
    { role: 'user', content: [{ type: 'text', text: 'go' }] },
    { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'banana', args: { tool: 'view_render' } }] },
    { role: 'tool', results: [{ id: 'c1', name: 'banana', content: '{"ok":true}' }], images: [img] },
  ]
  const out = toOpenAiMessages('sys', msgs, true)
  assert.equal(out[0].role, 'system')
  assert.equal(out[1].content, 'go')
  assert.equal(out[2].tool_calls[0].function.arguments, '{"tool":"view_render"}')
  assert.equal(out[3].role, 'tool')
  assert.equal(out[3].tool_call_id, 'c1')
  assert.equal(out[4].role, 'user')
  assert.ok(out[4].content[1].image_url.url.startsWith('data:image/png;base64,'))
  assert.equal(toOpenAiMessages('sys', msgs, false).length, 4, 'no picture turn without vision')
})

test('Anthropic-shaped messages: raw assistant blocks replayed unchanged, pictures inside the tool result', () => {
  const raw = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 't1', name: 'banana', input: {} }]
  const out = toAnthropicMessages(
    [
      { role: 'user', content: [{ type: 'text', text: 'go' }] },
      { role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'banana', args: {} }], raw: { anthropicContent: raw } },
      { role: 'tool', results: [{ id: 't1', content: 'x' }], images: [{ mime: 'image/png', data: 'AA' }] },
    ],
    true,
  )
  assert.equal(out[1].content, raw)
  assert.equal(out[2].content[0].type, 'tool_result')
  assert.equal(out[2].content[0].content[1].type, 'image')
})
