// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The model's file guard (PLAN SEC-3, SEC-4): every file a call names handed to the engine absolute and in the job's
// folder, whatever folder the engine would take a relative one from; which inputs are files, and which tools open the
// session, read from the tools' schemas; the review of a newer engine's tools. With the engine itself: engine.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { engineTool } from '../src/agent.js'
import { NOT_PATHS, REVIEWED, confineCall, opensSession, pathInputs, pathKeys, reviewTools } from '../src/enginetools.js'

const dir = path.resolve(os.tmpdir(), 'scanlocal-guard', '20260101-000000-aaaaaa')
const input = path.join(dir, 'input')
const str = (description, more = {}) => ({ type: 'string', description, ...more })
const OUT = str('Where to write the file: a file path, or a folder to write it into. A relative path is taken from the folder of the scan or project last opened or saved.')
const IN = str('The file to read, on this computer: an absolute path, or a relative one.')
const def = (name, properties, required) => ({ name, description: name, inputSchema: { type: 'object', properties, ...(required ? { required } : {}) } })
const save = def('project_save', { path: OUT })
const importStep = def('reverse_import_step', { path: IN, name: str("The file's name.") }, ['path'])
const read = def('bananascan_read', { path: str('The file: a name in the scan’s folder, or an absolute path.'), offset: { type: 'integer' } }, ['path'])
const ok = (r) => {
  assert.equal(r.refused, undefined, r.refused)
  return r.args
}

test('a relative path goes to the engine absolute, from the job’s input/; an absolute one in the job as it is', () => {
  assert.deepEqual(ok(confineCall('project_save', { path: 'sub/p.bananascan' }, dir, save)), { path: path.join(input, 'sub', 'p.bananascan') })
  assert.deepEqual(ok(confineCall('project_save', { path: './p.bananascan' }, dir, save)), { path: path.join(input, 'p.bananascan') })
  const inInput = path.join(input, 'work', 'p.bananascan')
  assert.deepEqual(ok(confineCall('project_save', { path: inInput }, dir, save)), { path: inInput })
  assert.deepEqual(ok(confineCall('project_save', { path: input }, dir, save)), { path: input })
  // A folder stays one: the engine names the file in it.
  assert.equal(ok(confineCall('project_save', { path: 'sub/' }, dir, save)).path, path.join(input, 'sub') + path.sep)
  assert.deepEqual(ok(confineCall('project_save', { path: '' }, dir, save)), {}, 'empty is not given')
  assert.deepEqual(ok(confineCall('bananascan_read', { path: 'banana-scan-work/answers/1.json', offset: 5 }, dir, read)), { path: path.join(input, 'banana-scan-work', 'answers', '1.json'), offset: 5 })
})

test('no path, relative or absolute, reaches outside the job', () => {
  const other = path.join(path.dirname(dir), '20260101-000000-bbbbbb')
  const outside = ['../../20260101-000000-bbbbbb/out/x.step', '../out/x.step', 'a/../../../x', '..', '..\\..\\x', 'a/.. /x', 'a/.../x', other, `${dir}x${path.sep}p.step`, path.parse(dir).root, '/x.step', 'x\0.step']
  if (process.platform === 'win32') outside.push('\\\\server\\share\\x.step', '\\\\?\\C:\\x.step', 'C:x.step', 'D:\\x.step', 'p.step:hidden', '\\x.step')
  for (const p of outside) {
    const held = (why, name, args, d) => assert.match(confineCall(name, args, dir, d).refused ?? `let through: ${p}`, /outside it/, `${why} ${JSON.stringify(p)}`)
    held('written', 'project_save', { path: p }, save)
    held('its schema not known', 'project_save', { path: p })
    held('read', 'bananascan_read', { path: p }, read)
    held('a $file', 'scan_query', { points: { deep: [{ $file: p }] } })
    held('saveTo', 'project_save', { path: 'x.bananascan', saveTo: p }, save)
  }
  if (process.platform === 'win32') assert.ok(confineCall('project_save', { path: path.join(input.toUpperCase(), 'p.step') }, dir, save).args, 'the same folder in other letters')
})

test('the rest of the job folder is the app’s: its record, checkpoint, transcript and out/ are out of reach (AUDIT-2026-11-30 S12)', () => {
  for (const p of [path.join(dir, 'job.json'), path.join(dir, 'checkpoint.bananascan'), path.join(dir, 'agent', 'transcript.jsonl'), path.join(dir, 'out', 'part.step'), dir, '../job.json', '../out/part.step', `${input}x${path.sep}p.step`]) {
    assert.match(confineCall('project_save', { path: p }, dir, save).refused ?? `let through: ${p}`, /input folder .*outside it/, p)
    assert.match(confineCall('bananascan_read', { path: p }, dir, read).refused ?? `let through: ${p}`, /outside it/, p)
    assert.match(confineCall('scan_query', { points: { $file: p } }, dir).refused ?? `let through: ${p}`, /outside it/, p)
  }
})

test('what the engine would turn into a path unseen is refused: a list, a $file in its place or of the whole call, __proto__', () => {
  const bad = (args, why) => assert.match(confineCall('project_save', args, dir, save).refused ?? 'let through', why)
  bad({ path: ['C:/x.step'] }, /as text/)
  bad({ path: { $file: 'p.json' } }, /as text/)
  bad({ path: 5 }, /as text/)
  bad({ $file: 'args.json' }, /not a \$file of them all/)
  bad(JSON.parse('{"__proto__":{"path":"C:/x.step"}}'), /__proto__/)
  bad(JSON.parse('{"a":{"__proto__":{"$file":"C:/x.step"}}}'), /__proto__/)
  bad('{"path":"C:/x.step"}', /as an object/)
  bad([{ path: 'x' }], /as an object/)
  let deep = { $file: '../../x.json' }
  for (let i = 0; i < 40; i++) deep = { a: deep }
  bad(deep, /nested too deep/)
  // A file to read and none given: the engine would look through its folder.
  assert.match(confineCall('reverse_import_step', {}, dir, importStep).refused, /needs path/)
  assert.match(confineCall('reverse_import_step', { path: '' }, dir, importStep).refused, /needs path/)
})

test('what is no path is left as it is', () => {
  const same = (name, args, d) => assert.deepEqual(ok(confineCall(name, args, dir, d)), args)
  same('dimension_add', { from: 'Plane 1', to: 'Sphere 1' }, def('dimension_add', { from: str('An element.'), to: str('An element.') }))
  same('dimension_add', { from: 'Plane 1', to: 'Sphere 1' })
  same('scan_gear', { to: 12.5 }, def('scan_gear', { to: { type: 'number' } }))
  same('reverse_plane_along_path', { path: { route: { points: [[0, 0, 0]] } } }, def('reverse_plane_along_path', { path: { oneOf: [{ type: 'object' }] } }))
  same('reverse_feature_add', { kind: 'sweep', params: { path: 'Sketch 2', profile: 'Sketch 1' } }, def('reverse_feature_add', { kind: str('Its kind.'), params: { type: 'object' } }))
  same('guide_read', {}, def('guide_read', { topic: str('Which guide.') }))
  assert.deepEqual(ok(confineCall('reverse_feature_add', { params: { loops: { $file: 'loops.json', $at: 'a.0' } } }, dir)), { params: { loops: { $file: path.join(input, 'loops.json'), $at: 'a.0' } } })
})

test('a tool the guard never heard of: its files and what it opens read from its schema', () => {
  const fresh = def('mesh_bake', {
    destination: str('Where the picture goes: an absolute path, or a relative one.'),
    shots: { type: 'array', items: str('A picture: a file path.'), description: 'Each shot, a file path.' },
    opts: { type: 'object', properties: { logs: str('A folder to write the log into.') } },
    title: str('Its title.'),
  })
  assert.deepEqual(pathInputs(fresh), ['destination', 'opts.logs', 'shots'])
  assert.ok(pathKeys(new Map([['mesh_bake', fresh]])).has('destination'))
  const args = ok(confineCall('mesh_bake', { destination: 'a.png', shots: ['b.png'], opts: { logs: 'logs/' }, title: '../x' }, dir, fresh))
  assert.deepEqual(args, { destination: path.join(input, 'a.png'), shots: [path.join(input, 'b.png')], opts: { logs: path.join(input, 'logs') + path.sep }, title: '../x' })
  for (const bad of [{ destination: '../../x.png' }, { shots: ['ok.png', '../../x.png'] }, { opts: { logs: '../../x' } }, { destination: ['x.png'] }]) assert.ok(confineCall('mesh_bake', bad, dir, fresh).refused, JSON.stringify(bad))
  // One that replaces the session, or opens a file, is kept from the model.
  assert.ok(opensSession('scan_swap', def('scan_swap', { discard: { type: 'boolean' } })))
  assert.ok(opensSession('scan_second', def('scan_second', { path: IN }, ['path'])))
  assert.match(confineCall('scan_second', { path: 'x.stl' }, dir, def('scan_second', { path: IN }, ['path'])).refused, /reserved for the pipeline/)
  assert.equal(opensSession('project_save', save), false)
  assert.equal(opensSession('reverse_import_step', importStep), false, 'into the part, from the job’s files')
  assert.equal(opensSession('bananascan_read', read), false)
  for (const t of ['scan_open', 'session_reset', 'project_load', 'bananascan_open', 'deviation_open_reference', 'flat_open_image', 'mesh_merge_open']) assert.ok(opensSession(t), `${t}, its schema not known`)
})

test('the review names what nobody looked at: a new tool, a new file in a known one, one that opens the session', () => {
  const names = [...['opens', 'reads', 'writes'].flatMap((k) => Object.keys(REVIEWED[k])), ...REVIEWED.none]
  assert.equal(new Set(names).size, names.length, 'each tool once')
  for (const n of NOT_PATHS) assert.ok(names.includes(n.split(' ')[0]), n)
  assert.deepEqual(reviewTools([save, importStep, def('guide_read', { topic: str('Which guide.') })]), [])
  const says = (tool, why) => assert.match(reviewTools([tool]).join('; '), why)
  says(def('mesh_bake', { destination: OUT }), /mesh_bake is new: it takes destination/)
  says(def('guide_read', { topic: str('Which guide.'), saveTo: OUT }), /guide_read takes a file by saveTo/)
  // Not seen as a path by the guard, but spoken of as one: it still stops the review.
  says(def('guide_read', { target: str('Where on the disk it goes.') }), /guide_read's target speaks of a file/)
  says(def('guide_read', { discard: { type: 'boolean' } }), /guide_read opens or replaces the session/)
  says(def('project_save', { path: { type: 'integer' } }), /no longer sees it/)
})

test('engineTool hands the engine what was checked, in a batch too, its arguments as JSON text too', async () => {
  const calls = []
  const tools = new Map([save, importStep, read, def('bananascan_batch', {})].map((t) => [t.name, t]))
  const engine = {
    tools,
    hasTool: (n) => tools.has(n),
    call: async (name, args) => {
      calls.push({ name, args })
      return { text: '{}', json: {}, images: [] }
    },
  }
  const run = (name, args) => engineTool({ engine, job: { dir }, name, args })
  const p = path.join(input, 'p.bananascan')
  await run('banana', { tool: 'project_save', arguments: { path: 'p.bananascan' } })
  await run('banana', { tool: 'project_save', arguments: '{"path":"p.bananascan"}' })
  await run('banana_batch', {
    calls: [
      { tool: ' project_save', arguments: '{"path":"p.bananascan"}', to: 'C:/x.json' },
      { tool: 'bananascan_read', arguments: { path: 'a.json' } },
    ],
    file: 'C:/x.json',
  })
  assert.deepEqual(calls.map((c) => c.args), [
    { path: p },
    { path: p },
    { calls: [{ tool: 'project_save', arguments: { path: p } }, { tool: 'bananascan_read', arguments: { path: path.join(input, 'a.json') } }] },
  ])
  calls.length = 0
  for (const a of [{ path: '../../x.step' }, '{"path":"../../x.step"}', 'not json', [], { $file: 'a.json' }]) {
    assert.ok((await run('banana', { tool: 'project_save', arguments: a })).isError, JSON.stringify(a))
    assert.ok((await run('banana_batch', { calls: [{ tool: 'project_save', arguments: a }] })).isError, JSON.stringify(a))
  }
  assert.ok((await run('banana_batch', { calls: [{ tool: ['scan_open'], arguments: {} }] })).isError)
  assert.ok((await run('banana_batch', { calls: [{ tool: 'scan_open ', arguments: {} }] })).isError)
  assert.deepEqual(calls, [], 'none reached the engine')
})
