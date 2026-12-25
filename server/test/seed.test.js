// SPDX-License-Identifier: AGPL-3.0-only
// The AI model started from the built-in route's part (pipeline.js
// seedFromRoute), and asked to improve one the built-in route made
// (improveInstruction).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SEED_MIN, improveInstruction, seedFromRoute, deviationReadings, DEVIATION_LIMIT_MS } from '../src/pipeline.js'

test('improving a built-in part: what it was made of and its fit said, its numbers kept', () => {
  const said = improveInstruction({ route: 'profile', tolerance: { T: 0.1 }, review: { withinT: 84.7 }, profile: { kept: 'Z levels', holes: { kept: true, drilled: 2 }, fillets: [{ radius: 1 }] } })
  assert.match(said, /built-in route made it, with no AI model: profiles \(Z levels\), 2 holes read off the scan, 1 round, 84\.7 % of the scan within ±0\.1 mm\./)
  assert.match(said, /Keep what already fits, and its dimensions and parameters/)
  assert.ok(said.length < 2000)
  // Holes found but taken back are not said.
  assert.doesNotMatch(improveInstruction({ profile: { kept: 'X', holes: { kept: false, drilled: 3 } } }), /read off the scan/)
})

test('no part from the built-in route: the model starts from the scan, nothing said', async () => {
  const calls = []
  const tryCall = async (name) => (calls.push(name), name === 'history_checkpoint' ? { json: { checkpoint: 7 } } : null)
  const logs = []
  const result = {}
  assert.equal(await seedFromRoute({ tryCall, log: (m) => logs.push(m), result, T: 0.1, bounds: null }), '')
  assert.equal(result.seeded, undefined)
  assert.match(logs[0], /made no part to start the model from: No scan bounds/)
  // Nothing built, nothing to take back.
  assert.deepEqual(calls, ['history_checkpoint'])
  assert.equal(SEED_MIN, 50)
})

test('the scan readings as the model reads them: extent, turned axis, levels, holes with their depth', async () => {
  const { scanFactsNote } = await import('../src/pipeline.js')
  const said = scanFactsNote({
    ends: [{ lo: -10, hi: 10 }, { lo: -5, hi: 5 }, { lo: 0, hi: 12.345 }],
    turn: { axis: 2, center: [0.004, -0.01], share: 0.83 },
    levels: [{ axis: 'z', at: [4, 8.5] }],
    holes: [{ dir: [0, 0, 1], start: [3, 0, 0], end: [3, 0, 12], radius: 2.1, rms: 0.012 }],
  })
  assert.match(said, /X -10 to 10, Y -5 to 5, Z 0 to 12\.35 mm/)
  assert.match(said, /Turned: .* 83 % through one axis along Z, at X 0, Y -0\.01/)
  assert.match(said, /Stacked across Z: flat faces at 4, 8\.5 mm/)
  assert.match(said, /Ø4\.2 mm, axis \[0, 0, 1\], wall from \[3, 0, 0\] to \[3, 0, 12\] \(12 mm\)/)
  assert.doesNotMatch(said, /Overhangs/)
  assert.equal(scanFactsNote(null), '')
  // Overhangs, each in words, then how to read and build them.
  const over = scanFactsNote({
    ends: [{ lo: -10, hi: 10 }, { lo: -5, hi: 5 }, { lo: 0, hi: 5 }],
    turn: null,
    levels: [],
    holes: [],
    overhangs: [{ kind: 'ledge', at: 1.97, box: { min: [-29.71, -3.36, 1.97], max: [-25.1, -0.89, 1.97] }, from: 1.97, to: 1.97, toward: null }],
  })
  assert.match(over, /- Overhangs — the scan facing down above its floor, one place, largest first:\n {2}- a flat face facing down at Z 1\.97, X -29\.71 to -25\.1, Y -3\.36 to -0\.89/)
  assert.match(over, /cut a section square to it through the place \(section_cut, section_render\)/)
})

test('after a seeded run, the better of the model’s part and the seed: the seed put back when the model left less', async () => {
  const { keepBetterOfSeed } = await import('../src/pipeline.js')
  const run = async ({ bodies, within }) => {
    const calls = []
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'reverse_body_check') return { json: { bodies } }
      if (name === 'reverse_body_compare') return { json: { within, read: 100, far: { count: 0 } } }
      if (name === 'history_restore') return { json: { ok: true } }
      return null
    }
    const result = { warnings: [], seeded: { kept: 'Y levels', withinT: 94.1 } }
    Object.defineProperty(result.seeded, 'mark', { value: { checkpoint: 12, file: null }, enumerable: false })
    const logs = []
    const back = await keepBetterOfSeed({ tryCall, T: 0.1, result, log: (m) => logs.push(m) })
    return { back, calls, result, logs }
  }
  const solid = [{ closed: true, solids: 1 }]
  // Worse than the seed: put back, said in the log and the warnings, kept out of result.json's checkpoint.
  const worse = await run({ bodies: solid, within: 80 })
  assert.equal(worse.back, true)
  assert.deepEqual(worse.calls.at(-1), ['history_restore', { checkpoint: 12 }])
  assert.deepEqual(worse.result.seedKept, { model: 80, seed: 94.1 })
  assert.match(worse.result.warnings[0], /fits 80 % of the scan within ±0\.1 mm, the built-in route's part it started from 94\.1 %: the built-in route's part it started from is kept/)
  assert.doesNotMatch(JSON.stringify(worse.result), /checkpoint|mark/)
  // No solid left at all: put back.
  const none = await run({ bodies: [], within: 0 })
  assert.equal(none.back, true)
  assert.deepEqual(none.result.seedKept, { model: null, seed: 94.1 })
  assert.match(none.result.warnings[0], /left no closed solid/)
  // As good or better: the model's part stays.
  for (const within of [94.1, 97]) {
    const kept = await run({ bodies: solid, within })
    assert.equal(kept.back, false)
    assert.ok(!kept.calls.some(([n]) => n === 'history_restore'))
    assert.equal(kept.result.seedKept, undefined)
  }
  // No seed: nothing read.
  const calls = []
  assert.equal(await keepBetterOfSeed({ tryCall: async (n) => (calls.push(n), null), T: 0.1, result: { warnings: [] }, log: () => {} }), false)
  assert.deepEqual(calls, [])
})

test('after a run from the scan alone, a poor part of the model’s: the built-in route tried, the model’s put back when it does no better', async () => {
  const { keepBetterOfRoute, MODEL_POOR } = await import('../src/pipeline.js')
  const run = async ({ bodies, within, result = { warnings: [] }, clear = true }) => {
    const calls = []
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'reverse_body_check') return { json: { bodies } }
      if (name === 'reverse_body_compare') return { json: { within, read: 100, far: { count: 0 } } }
      if (name === 'history_checkpoint') return { json: { checkpoint: 7 } }
      if (name === 'history_restore') return { json: { ok: true } }
      if (name === 'reverse_feature_clear') return clear ? { json: { removed: 3 } } : null
      return null
    }
    const logs = []
    // No scan bounds: the route makes nothing, as when it fails.
    const kept = await keepBetterOfRoute({ tryCall, T: 0.1, result, log: (m) => logs.push(m), routeArgs: { bounds: null } })
    return { kept, calls: calls.map(([n]) => n), result, logs }
  }
  const solid = [{ closed: true, solids: 1 }]
  // Fits well enough, or no solid (the route runs anyway then), or a seeded run: nothing tried.
  for (const r of [await run({ bodies: solid, within: MODEL_POOR }), await run({ bodies: [], within: 0 }), await run({ bodies: solid, within: 1, result: { warnings: [], seeded: { withinT: 90 } } })]) {
    assert.equal(r.kept, false)
    assert.ok(!r.calls.includes('history_checkpoint'), r.calls.join())
  }
  // Poor: checkpointed, cleared, the route tried; it made nothing, so the model's part is put back.
  const poor = await run({ bodies: solid, within: 1.1 })
  assert.equal(poor.kept, false)
  assert.deepEqual(poor.calls.slice(-3), ['history_checkpoint', 'reverse_feature_clear', 'history_restore'])
  assert.equal(poor.result.routeKept, undefined)
  assert.match(poor.logs[0], /fits 1\.1 % of the scan within ±0\.1 mm: building the built-in route's part/)
  // The clear refused: the route is not built on top of the model's part.
  const stuck = await run({ bodies: solid, within: 1.1, clear: false })
  assert.equal(stuck.kept, false)
  assert.equal(stuck.calls.at(-1), 'history_restore')
})

test('a mark outlives the undo history: past 64 steps the project saved beside it is opened again', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const { keepBetterOfRoute, markPart, backToMark, dropMark } = await import('../src/pipeline.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-mark-'))
  try {
    // The history still reaches: restored by it, nothing reopened.
    const calls = []
    const tryCall = async (name, args) => {
      calls.push(name)
      if (name === 'history_checkpoint') return { json: { checkpoint: 'cp3' } }
      if (name === 'project_save') return (fs.writeFileSync(args.path, 'p'), { json: { ok: true } })
      if (name === 'history_restore') return { json: { ok: true } }
      return null
    }
    const mark = await markPart({ tryCall, dir, name: 'model-part' })
    assert.deepEqual(mark, { checkpoint: 'cp3', file: path.join(dir, 'model-part.bananascan') })
    const called = []
    assert.equal(await backToMark(mark, { tryCall, call: async (n) => called.push(n) }), true)
    assert.deepEqual(called, [])
    dropMark(mark)
    assert.equal(fs.existsSync(mark.file), false)

    // The 1 Dec cap: the route's steps pushed the checkpoint out; the model's part is opened again from its project.
    const steps = []
    const lost = async (name, args) => {
      steps.push(name)
      if (name === 'reverse_body_check') return { json: { bodies: [{ closed: true, solids: 1 }] } }
      if (name === 'reverse_body_compare') return { json: { within: 11.7, read: 100, far: { count: 0 } } }
      if (name === 'history_checkpoint') return { json: { checkpoint: 'cp9' } }
      if (name === 'project_save') return (fs.writeFileSync(args.path, 'p'), { json: { ok: true } })
      if (name === 'reverse_feature_clear') return { json: { removed: 3 } }
      return null // history_restore refused
    }
    const loaded = []
    const call = async (name, args) => {
      loaded.push([name, args?.path])
      if (name === 'bananascan_wait') return { json: { state: 'idle' } }
      if (name === 'reverse_body_check') return { json: { bodies: [{ closed: true, solids: 1 }] } }
      return { json: {} }
    }
    const logs = []
    const result = { warnings: [] }
    const kept = await keepBetterOfRoute({ tryCall: lost, T: 0.1, result, log: (m) => logs.push(m), routeArgs: { bounds: null, dir, call } })
    assert.equal(kept, false)
    assert.ok(steps.includes('history_restore'))
    assert.deepEqual(loaded.slice(0, 2), [['session_reset', undefined], ['project_load', path.join(dir, 'model-part.bananascan')]])
    assert.ok(logs.some((m) => /model's part is kept/.test(m)), logs.join(' | '))
    assert.equal(result.routeKept, undefined)
    assert.deepEqual(fs.readdirSync(dir), [], 'the saved project is removed after')

    // Opened again but still building past the wait (freeform bodies are fitted anew): back all the same, and said so.
    const slow = async (name) => {
      if (name === 'bananascan_wait') throw Object.assign(new Error('The page was still building the part after 900 s'), { code: 'busy' })
      return { json: {} }
    }
    const slowLogs = []
    assert.equal(await backToMark({ checkpoint: 'gone', file: path.join(dir, 'x.bananascan') }, { tryCall: async () => null, call: slow, log: (m) => slowLogs.push(m) }), true)
    assert.match(slowLogs.join('\n'), /its part still building/)

    // Neither way back: said so, not called kept.
    const nowhere = { warnings: [] }
    const failing = async (name) => {
      if (name === 'project_load') throw new Error('no such file')
      return { json: {} }
    }
    assert.equal(await keepBetterOfRoute({ tryCall: lost, T: 0.1, result: nowhere, log: () => {}, routeArgs: { bounds: null, dir, call: failing } }), true)
    assert.equal(nowhere.routeKept.lost, true)
    assert.match(nowhere.warnings[0], /could not be put back/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the deviation colours are left out when the compare runs past its limit', async () => {
  const calls = []
  const logs = []
  const tryCall = async (tool, args, opts = {}) => {
    calls.push({ tool, opts })
    opts.refused?.(Object.assign(new Error('Job j1 still running after 10 min'), { code: 'timeout' }))
    return null
  }
  const out = await deviationReadings({ dir: '.', T: 0.1, tryCall, log: (m) => logs.push(m) })
  assert.equal(out, null)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].opts.timeoutMs, DEVIATION_LIMIT_MS)
  assert.match(logs.join(' | '), /took past 10 min; left out/)
})

test('a model that left no closed solid: its work saved, then cleared before the built-in route builds', async () => {
  const { clearUnfinished } = await import('../src/pipeline.js')
  const run = async (answers) => {
    const calls = []
    const logs = []
    const said = await clearUnfinished({ tryCall: async (name, args) => (calls.push([name, args]), answers[name] ?? null), outDir: '/out', base: 'Part', log: (m) => logs.push(m) })
    return { calls, said, logs }
  }
  const ok = await run({ project_save: { json: { ok: true } }, reverse_feature_clear: { json: { ok: true } } })
  assert.deepEqual(ok.calls.map(([n]) => n), ['project_save', 'reverse_feature_clear'])
  assert.match(ok.calls[0][1].path, /[\\/]out[\\/]Part_model-unfinished\.bananascan$/)
  assert.equal(ok.said, "The model left no closed solid; the profile route built one instead. The model's unfinished work is in Part_model-unfinished.bananascan.")
  const unsaved = await run({ reverse_feature_clear: { json: { ok: true } } })
  assert.match(unsaved.said, /was cleared, not saved\.$/)
  // Not cleared: said, in the log and the warning.
  const stuck = await run({ project_save: { json: { ok: true } } })
  assert.match(stuck.said, /could not be cleared and are exported with the route's part/)
  assert.match(stuck.logs[0], /could not be cleared/)
})

test("the model's best closed part put back where its run ended on none or a worse one", async () => {
  const { keepBestOfRun } = await import('../src/pipeline.js')
  const fsm = await import('node:fs')
  const osm = await import('node:os')
  const pathm = await import('node:path')
  const run = async ({ closed, within }) => {
    const file = pathm.join(fsm.mkdtempSync(pathm.join(osm.tmpdir(), 's2c-best-')), 'best-part.bananascan')
    fsm.writeFileSync(file, 'x')
    const calls = []
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'reverse_body_check') return { json: { bodies: [{ closed, solids: 1 }] } }
      if (name === 'reverse_body_compare') return { json: { within, read: 100, far: { count: 0 } } }
      if (name === 'history_restore') return { json: { ok: true } }
      return null
    }
    const result = { warnings: [] }
    const back = await keepBestOfRun({ tryCall, call: null, best: { withinT: 90.4, T: 0.1, turn: 53, checkpoint: 'c7', file }, result })
    return { back, calls, result, left: fsm.existsSync(file) }
  }
  const none = await run({ closed: false })
  assert.equal(none.back, true)
  assert.deepEqual(none.calls.at(-1), ['history_restore', { checkpoint: 'c7' }])
  assert.equal(none.result.warnings[0], 'The model left no closed solid at the end; its best closed part, 90.4 % of the scan within ±0.1 mm at turn 53, is exported in its place.')
  assert.deepEqual(none.result.bestKept, { turn: 53, withinT: 90.4, last: null })
  assert.equal(none.left, false, 'its saved project removed')
  const worse = await run({ closed: true, within: 85 })
  assert.equal(worse.back, true)
  assert.match(worse.result.warnings[0], /^The model's last part fitted 85 % of the scan within ±0\.1 mm, less than its best; its best closed part, 90\.4 %/)
  assert.deepEqual(worse.calls.find(([n]) => n === 'reverse_body_compare')[1], { tolerance: 0.1, detail: 'score' })
  // Within a point of the best, or better: the last part stands.
  for (const within of [89.5, 93]) {
    const kept = await run({ closed: true, within })
    assert.equal(kept.back, false)
    assert.ok(!kept.calls.some(([n]) => n === 'history_restore'))
    assert.deepEqual(kept.result.warnings, [])
    assert.equal(kept.left, false)
  }
})

test('with regions at their own T, the best and the last part are ranked by those met first, read by a review (SR6)', async () => {
  const { keepBestOfRun } = await import('../src/pipeline.js')
  const fsm = await import('node:fs')
  const osm = await import('node:os')
  const pathm = await import('node:path')
  // The best kept: 88 % within T, the nut seat at ±0.3 met, the clips not.
  const best = (file) => ({ withinT: 88, T: 0.1, regions: { met: 1, of: 2 }, turn: 40, checkpoint: 'c4', file })
  const run = async ({ within, met }) => {
    const file = pathm.join(fsm.mkdtempSync(pathm.join(osm.tmpdir(), 's2c-best-')), 'best-part.bananascan')
    fsm.writeFileSync(file, 'x')
    const calls = []
    const ownT = [{ name: 'Nut seat', tolerance: 0.3, target: 70, got: met >= 1 ? 75 : 50, met: met >= 1 }, { name: 'Clips', tolerance: 0.2, target: 90, got: met >= 2 ? 92 : 60, met: met >= 2 }]
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'reverse_body_check') return { json: { bodies: [{ closed: true, solids: 1 }] } }
      if (name === 'reverse_body_review') return { json: { tolerance: args.tolerance, score: { withinT: within }, target: { regions: { ownT } } } }
      if (name === 'history_restore') return { json: { ok: true } }
      return null
    }
    const result = { warnings: [] }
    return { back: await keepBestOfRun({ tryCall, call: null, best: best(file), result }), calls, result }
  }
  // More of the scan within T, but the nut seat lost: the best put back, said so.
  const lost = await run({ within: 93, met: 0 })
  assert.equal(lost.back, true)
  assert.match(lost.result.warnings[0], /^The model's last part fitted 93 % of the scan within ±0\.1 mm, 0 of 2 regions at their own T met, worse than its best; its best closed part, 88 % of the scan within ±0\.1 mm, 1 of 2 regions at their own T met at turn 40, is exported/)
  const review = lost.calls.find(([n]) => n === 'reverse_body_review')[1]
  assert.deepEqual([review.tolerance, review.picture, Number.isFinite(review.limit)], [0.1, false, true])
  assert.ok(!lost.calls.some(([n]) => n === 'reverse_body_compare'))
  // Less of the scan, but the clips met too: the last part stands. As many met and within a point: so too.
  for (const o of [{ within: 80, met: 2 }, { within: 87.5, met: 1 }]) assert.equal((await run(o)).back, false)
  // As many met, more than a point worse: put back.
  assert.equal((await run({ within: 85, met: 1 })).back, true)
})

test("the angle check mid-run, for the model: the part's closed solids compared, read and checked; null and quiet where it cannot be made", async () => {
  const [{ anglesMidRun }, fs, path, os] = await Promise.all([import('../src/pipeline.js'), import('node:fs'), import('node:path'), import('node:os')])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-angles-'))
  // A 40 × 20 × 5 block whose scan's long walls lean 0.85°, as a sweep turned about X.
  const th = (0.85 * Math.PI) / 180
  const walls = [
    { o: [0, 20, 0], eu: [40, 0, 0], ev: [0, 0, 5], n: [0, 1, 0], ns: [0, Math.cos(th), Math.sin(th)] },
    { o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 0, 5], n: [0, -1, 0], ns: [0, -Math.cos(th), -Math.sin(th)] },
    { o: [40, 0, 0], eu: [0, 20, 0], ev: [0, 0, 5], n: [1, 0, 0] },
    { o: [0, 0, 0], eu: [0, 20, 0], ev: [0, 0, 5], n: [-1, 0, 0] },
    { o: [0, 0, 5], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, 1] },
    { o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, -1] },
  ]
  const mid = (w) => w.o.map((x, k) => x + w.eu[k] / 2 + w.ev[k] / 2)
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const writePly = (file) => {
    const pts = []
    for (const w of walls) {
      const c = mid(w)
      for (let i = 0; i < 24; i++) {
        for (let j = 0; j < 12; j++) {
          const p = w.o.map((x, k) => x + ((i + 0.5) / 24) * w.eu[k] + ((j + 0.5) / 12) * w.ev[k])
          pts.push([...p, dot(p.map((x, k) => x - c[k]), w.ns ?? w.n)])
        }
      }
    }
    const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`, 'latin1')
    const body = Buffer.alloc(pts.length * 17)
    pts.forEach((p, i) => {
      p.forEach((x, k) => body.writeFloatLE(x, i * 17 + 4 * k))
      body.writeUInt8(1, i * 17 + 16)
    })
    fs.writeFileSync(file, Buffer.concat([head, body]))
  }
  const faceList = walls.map((w, index) => ({ index, kind: 'plane', area: Math.hypot(...w.eu) * Math.hypot(...w.ev), centroid: mid(w), normal: w.n, madeBy: { name: 'Blank' } }))
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const engine = (over = {}) => {
    const calls = []
    const asked = {}
    const call = async (tool, args) => {
      calls.push(tool)
      asked[tool] = args
      if (over[tool]) return over[tool](args)
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: 1 }, { name: 'Sheet', closed: false, solids: 0 }] })
      if (tool === 'reverse_body_compare_in_deviation') return answer({ reference: 'Bodies' })
      if (tool === 'deviation_export') return (writePly(args.path), answer({ readings: 1 }))
      if (tool === 'reverse_body_describe') return answer({ bodies: [{ name: 'Part', faceList }, { name: 'Sheet', faceList: [{ index: 0, kind: 'plane', area: 50, centroid: [0, 0, 9], normal: [0, 0, 1] }] }, { name: 'Tool', faceList: [{ index: 0, kind: 'plane', area: 60, centroid: [0, 0, 30], normal: [0, 0, 1] }] }] })
      if (tool === 'session_state') return answer({ plugins: { reverse: { bodies: [] } } })
      if (tool === 'reverse_feature_list') return answer({ features: [] })
      throw new Error(`unexpected ${tool}`)
    }
    return { call, calls, asked }
  }
  try {
    const logs = []
    const e = engine()
    const a = await anglesMidRun({ dir, T: 0.1, call: e.call, log: (l) => logs.push(l) })
    // The sketches are read for curves drawn as lines only where something is off.
    assert.deepEqual(e.calls, ['reverse_body_check', 'session_state', 'reverse_body_compare_in_deviation', 'deviation_export', 'reverse_body_describe', 'reverse_feature_list', 'reverse_export_stl'])
    // The faces are asked for with their edges: each is read by the readings within its own outline.
    assert.equal(e.asked.reverse_body_describe.edges, true)
    assert.deepEqual({ off: a.off, faces: a.faces.off, checked: a.faces.checked }, { off: 2, faces: 2, checked: 6 })
    assert.deepEqual(a.curves, [])
    // A closed body the model has hidden is not one of the part's: its faces are not checked.
    const hid = engine({
      reverse_body_check: () => answer({ bodies: [{ id: 1, name: 'Part', closed: true, solids: 1 }, { id: 9, name: 'Tool', closed: true, solids: 1 }] }),
      session_state: () => answer({ plugins: { reverse: { bodies: [{ id: 1, visible: true }, { id: 9, visible: false }] } } }),
    })
    assert.equal((await anglesMidRun({ dir, T: 0.1, call: hid.call })).faces.checked, 6)
    const shown = engine({ reverse_body_check: () => answer({ bodies: [{ id: 1, name: 'Part', closed: true, solids: 1 }, { id: 9, name: 'Tool', closed: true, solids: 1 }] }) })
    assert.equal((await anglesMidRun({ dir, T: 0.1, call: shown.call })).faces.checked, 7)
    assert.deepEqual({ feature: a.sweeps[0].feature, ids: a.sweeps[0].ids.length, mends: a.sweeps[0].mends }, { feature: 'Blank', ids: 2, mends: 2 })
    assert.ok(Math.abs(a.sweeps[0].offDeg - 0.85) < 0.01)
    assert.ok(logs.some((l) => /Angle check for the model: 6 of 6 planes and axes read, 2 faces tilted against the scan off by more than ±0\.5°/.test(l)), logs.join('\n'))
    // Its readings are not left beside the transcript.
    assert.deepEqual(fs.readdirSync(path.join(dir, 'agent')), [])
    // No closed solid: nothing compared.
    const none = engine({ reverse_body_check: () => answer({ bodies: [{ name: 'Sheet', closed: false, solids: 0 }] }) })
    assert.equal(await anglesMidRun({ dir, T: 0.1, call: none.call }), null)
    assert.deepEqual(none.calls, ['reverse_body_check', 'session_state'])
    // The comparison refused: null, said in the log, nothing thrown.
    const refused = engine({
      reverse_body_compare_in_deviation: () => {
        throw Object.assign(new Error('took too long'), { code: 'timeout' })
      },
    })
    const said = []
    assert.equal(await anglesMidRun({ dir, T: 0.1, call: refused.call, log: (l) => said.push(l) }), null)
    assert.match(said[0], /reverse_body_compare_in_deviation refused \(took too long\)/)
    // A cancel is a cancel.
    const stopped = engine({
      reverse_body_check: () => {
        throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
      },
    })
    await assert.rejects(anglesMidRun({ dir, T: 0.1, call: stopped.call }), { code: 'cancelled' })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('walls leaned to the scan after the model: a draft as the last feature, else right after the feature that made the wall; kept only where the part, its fit and its angles hold', async () => {
  const { mendAngles, MEND_LOSS } = await import('../src/pipeline.js')
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const wall = (id, index, at, deg, feature = 'Blank') => ({ id, kind: 'plane', features: [feature], faceList: [{ body: 'Part', index }], area: 30, at, tiltDeg: Math.abs(deg), verdict: 'off', lean: { axis: 'Z', deg }, turnDeg: 0.02 })
  const check = (walls, more = [], pairs = []) => {
    const elements = [...walls, ...more]
    const faces = elements.filter((e) => e.verdict === 'off').length
    return { limitDeg: 0.5, off: faces + pairs.length, faces: { off: faces }, pairs: { off: pairs.length }, sweeps: [], elements, pairList: pairs }
  }
  const pair = (a, b) => ({ a: { id: a }, b: { id: b }, relation: 'parallel', offDeg: 0.8, scanOffDeg: 0.1, verdict: 'off' })
  // A fake engine: the walls still off, the features added, and what each draft does as told by `drafts` (in order).
  const engine = ({ walls, more = [], drafts, withinT = [99] }) => {
    const s = { walls: [...walls], pairs: [], features: [], calls: [], marks: [], n: 0, score: withinT[0], solids: 1 }
    const call = async (tool, args) => {
      s.calls.push([tool, args])
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: s.solids, valid: true }] })
      if (tool === 'reverse_body_compare') return answer({ within: Math.round(s.score * 10), read: 1000, far: { count: 0 } })
      if (tool === 'history_checkpoint') return (s.marks.push(JSON.stringify({ walls: s.walls, pairs: s.pairs, features: s.features.filter((f) => f.status === 'ok'), score: s.score, solids: s.solids })), answer({ checkpoint: `cp${s.marks.length}` }))
      if (tool === 'history_restore') {
        // A failed feature is no step of the history: it stays.
        const failed = s.features.filter((f) => f.status === 'failed')
        const was = JSON.parse(s.marks[Number(args.checkpoint.slice(2)) - 1])
        Object.assign(s, { walls: was.walls, pairs: was.pairs, features: [...was.features, ...failed], score: was.score, solids: was.solids })
        return answer({ undone: [] })
      }
      if (tool === 'reverse_feature_list') return answer({ features: s.features })
      if (tool === 'reverse_feature_remove') return ((s.features = s.features.filter((f) => f.id !== args.feature)), answer({ removed: args.feature }))
      if (tool === 'reverse_feature_add') {
        const d = drafts[s.n++] ?? { refuse: 'no more' }
        if (d.refuse) throw Object.assign(new Error(d.refuse), { code: 'failed' })
        const id = 60 + s.n
        s.features.push({ id, kind: 'draft', status: d.status ?? 'ok' })
        if ((d.status ?? 'ok') === 'ok') {
          // The wall mended reads true after; the pairs a draft sets off come with it.
          if (d.mends) s.walls = s.walls.map((w) => (w.id === d.mends ? { ...w, verdict: 'ok', tiltDeg: 0.1 } : w))
          if (d.pairs) s.pairs = d.pairs
          if (d.score !== undefined) s.score = d.score
          if (d.solids !== undefined) s.solids = d.solids
        }
        return answer({ id, status: d.status ?? 'ok', fitted: { angleDeg: { value: d.value ?? -0.64 } }, picked: [{ where: true, faces: d.picked ?? [6] }] })
      }
      throw new Error(`unexpected ${tool}`)
    }
    return { s, call, read: async () => check(s.walls, more, s.pairs) }
  }
  const adds = (e) => e.s.calls.filter(([t]) => t === 'reverse_feature_add').map(([, a]) => a)
  // Two walls: the first takes a draft as it stands; the second fails there (a bevel cannot follow) and takes it after its maker.
  const two = engine({ walls: [wall('P28', 80, [23.69, 15.43, 0.82], -1.1, 'Scale joined'), wall('P15', 88, [40.33, -12.18, 1.09], -0.61, 'Scale blank')], drafts: [{ mends: 'P28', value: -1.25 }, { status: 'failed' }, { mends: 'P15' }] })
  const logs = []
  const md = await mendAngles({ dir: '.', T: 0.1, call: two.call, read: two.read, log: (l) => logs.push(l) })
  assert.deepEqual({ left: md.left, before: md.before, mended: md.mended.map((m) => [m.id, m.feature, m.way, m.angleDeg, m.wasDeg]) }, { left: 0, before: 2, mended: [['P28', 'Scale joined', 'end', -1.25, 1.1], ['P15', 'Scale blank', 'after', -0.64, 0.61]] })
  const [a1, a2, a3] = adds(two)
  // About a plane a hair under the wall's middle, at the scan's own angle; the face by its number, or inserted by where it is.
  assert.deepEqual(a1, { feature: { kind: 'draft', body: 'Part', neutral: { kind: 'world', axis: 'z', offset: 0.8 }, faces: [80], angleDeg: 'fit' }, detail: 'none' })
  assert.equal(a2.after, undefined)
  assert.deepEqual({ after: a3.after, faces: a3.feature.faces, neutral: a3.feature.neutral }, { after: 'Scale blank', faces: [{ near: { at: [40.33, -12.18, 1.09], radius: Math.sqrt(30) }, kind: 'plane' }], neutral: { kind: 'world', axis: 'z', offset: 1.07 } })
  // The draft that failed is out of the tree, though the history did not hold it.
  assert.deepEqual(two.s.features.map((f) => f.status), ['ok', 'ok'])
  assert.match(logs[0], /Angle mended: plane P28 \(Scale joined\) at 23\.7, 15\.4, 0\.8 leaned 1\.25° to the scan \(it stood 1\.1° off\); 1 face and 0 pairs off left, 99 % within ±0\.1 mm/)
  assert.match(logs[1], /plane P15 \(Scale blank\).*the draft put right after Scale blank; every angle within ±0\.5° now/)
  // A draft that builds but costs the fit, splits the part, or mends no angle is undone; the wall is said left as built.
  for (const bad of [{ score: 99 - MEND_LOSS - 0.1 }, { solids: 2 }, {}]) {
    const e = engine({ walls: [wall('P17', 91, [41.74, -12.08, 1.09], -0.64)], drafts: [bad, bad] })
    const said = []
    const r = await mendAngles({ dir: '.', T: 0.1, call: e.call, read: e.read, log: (l) => said.push(l) })
    assert.deepEqual({ mended: r.mended, left: r.left }, { mended: [], left: 1 }, JSON.stringify(bad))
    assert.deepEqual(e.s.features, [], 'both tries undone')
    assert.deepEqual({ score: e.s.score, solids: e.s.solids }, { score: 99, solids: 1 })
    assert.match(said[0], /plane P17 \(Blank\) at 41\.7, -12\.1, 1\.1, 0\.64° off, takes no draft that keeps the part and its fit; left as built/)
  }
  // A wall mended that no longer stands parallel to one still off is kept — that pair is the other wall's — where no
  // more angles are off in all; one that costs more pairs than the face it mends, or sets it off a face that reads true, is undone.
  const good = { ...wall('P40', 60, [0, 20, 2], 0.1), verdict: 'ok', tiltDeg: 0.1 }
  const far = engine({ walls: [wall('P10', 2, [32.77, -12.81, 1.07], -0.71), wall('P26', 42, [-55.54, -10.53, 2.72], -3.9)], more: [good], drafts: [{ mends: 'P10', pairs: [pair('P10', 'P26')] }] })
  const fr = await mendAngles({ dir: '.', T: 0.1, call: far.call, read: far.read, log: () => {} })
  assert.deepEqual({ mended: fr.mended.map((m) => m.id), left: fr.left, before: fr.before }, { mended: ['P10'], left: 2, before: 2 })
  const more = engine({ walls: [wall('P10', 2, [32.77, -12.81, 1.07], -0.71), wall('P26', 42, [-55.54, -10.53, 2.72], -3.9)], more: [good], drafts: [{ mends: 'P10', pairs: [pair('P10', 'P26'), pair('P26', 'P40')] }, { mends: 'P10', pairs: [pair('P10', 'P26'), pair('P26', 'P40')] }, { refuse: 'no' }] })
  assert.deepEqual((await mendAngles({ dir: '.', T: 0.1, call: more.call, read: more.read, log: () => {} })).mended, [])
  const apart = engine({ walls: [wall('P10', 2, [32.77, -12.81, 1.07], -0.71)], more: [good], drafts: [{ mends: 'P10', pairs: [pair('P10', 'P40')] }, { mends: 'P10', pairs: [pair('P10', 'P40')] }] })
  const ap = await mendAngles({ dir: '.', T: 0.1, call: apart.call, read: apart.read, log: () => {} })
  assert.deepEqual({ mended: ap.mended, left: ap.left, pairs: apart.s.pairs, features: apart.s.features }, { mended: [], left: 1, pairs: [], features: [] })
  // Too little scan inside the face for the engine's own fit: the lean the check read, as a number.
  const thin = engine({ walls: [wall('P3', 5, [0, 0, 2], 0.9)], drafts: [{ refuse: 'The draft’s angle cannot be fitted: not every one picked reads' }, { mends: 'P3', value: undefined }] })
  const t = await mendAngles({ dir: '.', T: 0.1, call: thin.call, read: thin.read })
  assert.equal(adds(thin)[1].feature.angleDeg, 0.9)
  assert.equal(t.left, 0)
  // An inserted draft whose pick lands on more than one face is not kept.
  const wide = engine({ walls: [wall('P4', 7, [0, 0, 2], 0.9)], drafts: [{ refuse: 'no' }, { mends: 'P4', picked: [6, 9] }] })
  assert.equal((await mendAngles({ dir: '.', T: 0.1, call: wide.call, read: wide.read })).left, 1)
  // A face turned rather than leaned, and a round's axis, are the sketch's to mend: not drafted. Nothing off: nothing done.
  const turned = { ...wall('P5', 9, [0, 0, 2], 0.1), tiltDeg: 0.8, turnDeg: 0.79 }
  const round = { id: 'A1', kind: 'axis', features: ['Bore'], faceList: [{ body: 'Part', index: 3 }], at: [1, 1, 1], tiltDeg: 0.7, verdict: 'off' }
  const none = engine({ walls: [], more: [turned, round], drafts: [] })
  assert.deepEqual(await mendAngles({ dir: '.', T: 0.1, call: none.call, read: none.read }), { mended: [], left: 2, before: 2, seconds: 0 })
  assert.equal(adds(none).length, 0)
  // A flat face so far off that the scan has another surface there (angles.js OTHER_SURFACE_DEG) is no wall to lean
  // and no line to turn: said, and left — the wall beside it that only leans is still mended.
  const strip = { ...wall('P19', 30, [25.39, -12.27, 2], 43.49, 'Scale blank'), other: { underShare: 0.25, reachMm: 1, insideMm: 0.95, outsideMm: 0 } }
  const swung = { ...wall('P41', 31, [-46.07, 15.29, 2], 0.1, 'Scale blank'), tiltDeg: 17.75, turnDeg: 17.74, line: { sketch: 'Scale master', piece: 4, tiltDeg: 17.74, lineDeg: 17.74, edit: { sketch: 'Scale master' } }, other: { underShare: 0.99, reachMm: 1, insideMm: 0.97, outsideMm: 0 } }
  const beside = engine({ walls: [strip, swung, wall('P17', 91, [41.74, -12.08, 1.09], -0.64)], drafts: [{ mends: 'P17' }] })
  const told = []
  const bs = await mendAngles({ dir: '.', T: 0.1, call: beside.call, read: beside.read, log: (l) => told.push(l) })
  assert.deepEqual({ mended: bs.mended.map((m) => m.id), left: bs.left, before: bs.before }, { mended: ['P17'], left: 2, before: 3 })
  assert.deepEqual(adds(beside).map((a) => a.feature.faces), [[91]])
  assert.equal(beside.s.calls.some(([t]) => t === 'reverse_sketch_edit'), false)
  assert.match(told[0], /^Angle mending: plane P19 \(Scale blank\) at 25\.4, -12\.3, 2, 43\.49° off, does not lean: the scan has another surface there \(scan within 1 mm of 25 % of it, the face up to 0\.95 mm inside the scan there\), no draft or turn of a line sets that right; left as built$/)
  assert.match(told[1], /^Angle mending: plane P41 \(Scale blank\) at -46\.1, 15\.3, 2, 17\.75° off, does not lean: the scan has another surface there \(scan within 1 mm of 99 % of it/)
  assert.equal(told.filter((l) => /takes no (draft|turn)/.test(l)).length, 0)
  const clean = engine({ walls: [], drafts: [] })
  assert.equal(await mendAngles({ dir: '.', T: 0.1, call: clean.call, read: clean.read }), null)
  assert.equal(clean.s.calls.length, 0)
})

test('the sketches\' curves drawn as lines are read off the tree; the walls off that stand on them are marked and take no draft', async () => {
  const { sketchCurves, rowsUnder, mendAngles } = await import('../src/pipeline.js')
  // An outline with eight chords of an R75 arc between two sides, swept by "Blank"; a second sketch of a circle.
  const corner = (i) => [75 * Math.cos(-0.9 + i * 0.04), 75 * Math.sin(-0.9 + i * 0.04)]
  const chords = Array.from({ length: 8 }, (_, i) => ({ kind: 'line', id: 16 + i, a: corner(i), b: corner(i + 1) }))
  const entities = [{ kind: 'line', id: 15, a: [corner(0)[0] - 20, corner(0)[1] + 5], b: corner(0) }, ...chords, { kind: 'line', id: 24, a: corner(8), b: [corner(8)[0] - 9, corner(8)[1] + 3] }]
  const frame = { origin: [0, 0, 2.5], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const asked = []
  const get = async (tool, args) => {
    asked.push(args.feature ?? 'list')
    if (!args.feature) return { features: [{ id: 1, name: 'Plan', kind: 'sketch' }, { id: 2, name: 'Blank', kind: 'extrude', uses: [1] }, { id: 3, name: 'Hole', kind: 'sketch' }, { id: 4, name: 'Bore', kind: 'extrude', uses: [3] }] }
    return args.feature === 'Plan' ? { frame, sketch: { entities, nextId: 130 } } : { frame, sketch: { entities: [{ kind: 'circle', id: 1, c: [0, 0], r: 2 }], nextId: 2 } }
  }
  const curves = await sketchCurves({ T: 0.1, get })
  assert.deepEqual(asked, ['list', 'Plan', 'Hole'])
  assert.deepEqual(curves.map((s) => [s.sketch, s.sweeps, s.rows.length, s.edit.remove.pieces.length, s.edit.add.entities[0].id]), [['Plan', ['Blank'], 1, 8, 130]])
  // At a tolerance the arc does not hold (3 mm chords bow 0.015 mm): no curve said.
  assert.deepEqual(await sketchCurves({ T: 0.02, get }), [])
  // The check's walls: one on the row, one of the same feature elsewhere, one over the row but another feature's.
  const mid = [(corner(2)[0] + corner(3)[0]) / 2, (corner(2)[1] + corner(3)[1]) / 2]
  const out = [mid[0] / Math.hypot(...mid), mid[1] / Math.hypot(...mid)]
  const wall = (id, at, dir, features = ['Blank']) => ({ id, kind: 'plane', features, faceList: [{ body: 'Part', index: 7 }], area: 8, at, dir, tiltDeg: 0.7, verdict: 'off', lean: { axis: 'Z', deg: 0.64 }, turnDeg: 0.1 })
  const a = { limitDeg: 0.5, off: 3, elements: [wall('P1', [mid[0], mid[1], 1.2], [out[0], out[1], 0]), wall('P2', [0, 30, 1.2], [0, 1, 0]), wall('P3', [mid[0], mid[1], 4], [out[0], out[1], 0], ['Step'])], pairList: [] }
  rowsUnder(a, curves)
  assert.deepEqual(a.elements.map((e) => e.row ?? null), [{ sketch: 'Plan', pieces: [16, 17, 18, 19, 20, 21, 22, 23], lines: 8, radius: 75 }, null, null])
  // The mending drafts neither P1 (a flat of the curve) nor anything once only it is left.
  const calls = []
  const call = async (tool) => {
    calls.push(tool)
    if (tool === 'reverse_body_check') return { json: { bodies: [{ name: 'Part', closed: true, solids: 1, valid: true }] } }
    if (tool === 'reverse_body_compare') return { json: { within: 990, read: 1000, far: { count: 0 } } }
    throw new Error(`unexpected ${tool}`)
  }
  const only = { ...a, off: 1, elements: [a.elements[0]] }
  const md = await mendAngles({ dir: '.', T: 0.1, call, read: async () => only })
  assert.deepEqual({ mended: md.mended, left: md.left }, { mended: [], left: 1 })
  assert.ok(!calls.includes('reverse_feature_add') && !calls.includes('history_checkpoint'), calls.join(' '))
  // Nor a wall flat to the scan but for a strip along one edge (angles.js stripOf): no lean to draft; said in the log.
  calls.length = 0
  const said = []
  const edged = { ...a, off: 1, elements: [{ ...wall('P25', [-54.16, -10.52, 2.73], [0, -1, 0], ['Scale blank']), tiltDeg: 4.14, lean: { axis: 'Z', deg: -4.14 }, strip: { toward: '−Z', at: [-54.17, -10.52, 2.28], widthMm: 0.4, flatMm: 1.09, offMm: 0.177, flatTiltDeg: 0.05 } }] }
  const me = await mendAngles({ dir: '.', T: 0.1, call, read: async () => edged, log: (l) => said.push(l) })
  assert.deepEqual({ mended: me.mended, left: me.left }, { mended: [], left: 1 })
  assert.ok(!calls.includes('reverse_feature_add') && !calls.includes('history_checkpoint'), calls.join(' '))
  assert.deepEqual(said, ['Angle mending: plane P25 (Scale blank) at -54.2, -10.5, 2.7, 4.14° off, is flat to the scan (0.05°) but for a 0.4 mm strip along its edge toward −Z, 0.177 mm outside the scan: its edge is misplaced, no lean to draft; left as built'])
})

test('a face turned against the scan is mended by its line in the sketch: found off the tree, turned about the face\'s middle, kept only where the face reads true after', async () => {
  const { linesUnder, mendAngles } = await import('../src/pipeline.js')
  // The upper bevel of the lock-side scale of 12 Dec: a drafted extrude's cut from a sketch at Z 5, its first line held level.
  const frame = { origin: [0, 0, 5], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const entities = [{ kind: 'line', id: 1, a: [-100, 8.5127], b: [-58.5463, 8.5127] }, { kind: 'line', id: 2, a: [-58.5463, 8.5127], b: [-39.4828, 7.3939] }, { kind: 'line', id: 14, a: [-100, 100], b: [-100, 8.5127] }]
  const held = [{ kind: 'coincident', p: { entity: 1, at: 'b' }, q: { entity: 2, at: 'a' }, id: 15 }, { kind: 'horizontal', entity: 1, inferred: true, id: 30 }, { kind: 'vertical', entity: 14, inferred: true, id: 34 }]
  const features = [{ id: 5, name: 'Upper bevel cutter profile', kind: 'sketch' }, { id: 6, name: 'Upper broad bevel', kind: 'extrude', uses: [5] }, { id: 17, name: 'Left end bevel', kind: 'chamfer' }]
  const asked = []
  const get = (constraints = held) => async (tool, args) => (asked.push(args.feature ?? 'list'), args.feature ? { frame, sketch: { entities, constraints } } : { features })
  const bevel = (more = {}) => ({ id: 'P33', kind: 'plane', features: ['Upper broad bevel'], faceList: [{ body: 'Part', index: 68 }], area: 10.8, at: [-59.36, 13.08, 3.48], dir: [0, 0.31623, 0.94868], scanDir: [0.01914, 0.31531, 0.9488], tiltDeg: 1.098, verdict: 'off', lean: { axis: 'X', deg: 1.1 }, turnDeg: 0.05, ...more })
  const check = (elements, pairs = []) => ({ limitDeg: 0.5, off: elements.filter((e) => e.verdict === 'off').length + pairs.length, sweeps: [], elements, pairList: pairs })
  const edit = { sketch: 'Upper bevel cutter profile', remove: { constraints: [30] }, set: { 1: { a: [-99.9253, 10.9751], b: [-58.5478, 8.4634] } } }
  const a = await linesUnder(check([bevel(), bevel({ id: 'P40', features: ['Left end bevel'] }), bevel({ id: 'P41', features: ['Upper broad bevel', 'Left end bevel'] }), bevel({ id: 'P6', verdict: 'ok' }), bevel({ id: 'P42', strip: { toward: '−Z' } })]), get())
  // Read once: the tree, then the one sketch.
  assert.deepEqual(asked, ['list', 'Upper bevel cutter profile'])
  const [e, ...rest] = a.elements
  assert.deepEqual({ lean: e.lean, turnDeg: e.turnDeg, line: e.line }, { lean: { axis: 'Z', deg: 0.02 }, turnDeg: -3.47, line: { sketch: 'Upper bevel cutter profile', piece: 1, lineDeg: -3.47, tiltDeg: 1.098, held: [{ id: 30, kind: 'horizontal' }], edit } })
  // A chamfer's face, one of two features, one that reads true and one with a strip along an edge: left as they were.
  assert.deepEqual(rest.map((x) => [x.line ?? null, x.lean]), Array(4).fill([null, { axis: 'X', deg: 1.1 }]))
  // Tangent to the piece beside it, the line is named but not turned.
  const bound = (await linesUnder(check([bevel()]), get([...held, { kind: 'tangent', a: 1, b: 35, id: 36 }]))).elements[0]
  assert.deepEqual([bound.line.bound, bound.line.edit], ['tangent', undefined])
  // The mending: one sketch edit, kept where the face reads true after and the part and its fit hold.
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const engine = ({ after, solve = true, score = 99.2 }) => {
    const s = { calls: [], turned: false, restored: 0 }
    const call = async (tool, args) => {
      s.calls.push([tool, args])
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: 1, valid: true }] })
      if (tool === 'reverse_body_compare') return answer({ within: Math.round((s.turned ? score : 99.2) * 10), read: 1000, far: { count: 0 } })
      if (tool === 'history_checkpoint') return answer({ checkpoint: 'cp1' })
      if (tool === 'history_restore') return ((s.turned = false), s.restored++, answer({ undone: [] }))
      if (tool === 'reverse_sketch_edit') return ((s.turned = solve), answer({ feature: { id: 5, status: 'ok' }, solve: { ok: solve }, moved: { count: 2 } }))
      throw new Error(`unexpected ${tool}`)
    }
    const pair = { a: { id: 'P6' }, b: { id: 'P33' }, relation: 'parallel', offDeg: 1.06, scanOffDeg: 0.05, verdict: 'off' }
    const read = async () => (s.turned ? check([bevel({ ...after, line: undefined })]) : check([{ ...e }], [pair]))
    return { s, call, read }
  }
  const good = engine({ after: { id: 'P31', at: [-59.27, 13.07, 3.48], tiltDeg: 0.066, verdict: 'ok' } })
  const logs = []
  const md = await mendAngles({ dir: '.', T: 0.1, call: good.call, read: good.read, log: (l) => logs.push(l) })
  assert.deepEqual(md.mended, [{ id: 'P33', feature: 'Upper broad bevel', at: [-59.36, 13.08, 3.48], wasDeg: 1.098, angleDeg: -3.47, way: 'line', sketch: 'Upper bevel cutter profile', piece: 1 }])
  assert.deepEqual({ left: md.left, before: md.before }, { left: 0, before: 2 })
  assert.deepEqual(good.s.calls.filter(([t]) => t === 'reverse_sketch_edit').map(([, x]) => x), [{ ...edit, detail: 'brief' }])
  assert.ok(!good.s.calls.some(([t]) => t === 'reverse_feature_add'), 'no draft is tried on a face turned')
  assert.deepEqual(logs, ['Angle mended: plane P33 (Upper broad bevel) at -59.4, 13.1, 3.5 turned 3.47° to the scan by its line in Upper bevel cutter profile (piece 1; it stood 1.098° off); every angle within ±0.5° now, 99.2 % within ±0.1 mm'])
  // Undone: the face still off after, the fit lost, or a sketch that no longer solves.
  for (const bad of [engine({ after: { tiltDeg: 0.8 } }), engine({ after: { verdict: 'ok', tiltDeg: 0.1 }, score: 98.5 }), engine({ after: { verdict: 'ok', tiltDeg: 0.1 }, solve: false })]) {
    const said = []
    const r = await mendAngles({ dir: '.', T: 0.1, call: bad.call, read: bad.read, log: (l) => said.push(l) })
    assert.deepEqual({ mended: r.mended, left: r.left, restored: bad.s.restored }, { mended: [], left: 2, restored: 1 })
    assert.deepEqual(said, ['Angle mending: plane P33 (Upper broad bevel) at -59.4, 13.1, 3.5, 1.098° off, takes no turn of its line in Upper bevel cutter profile (piece 1, 3.47°) that keeps the part and its fit; left as built'])
  }
  // Held by a relation it cannot turn under: nothing is tried.
  const none = engine({ after: {} })
  const left = await mendAngles({ dir: '.', T: 0.1, call: none.call, read: async () => check([{ ...bound }]) })
  assert.deepEqual({ mended: left.mended, left: left.left, edits: none.s.calls.filter(([t]) => t === 'reverse_sketch_edit').length }, { mended: [], left: 1, edits: 0 })
})

test('a round wall that leans takes a draft by the lean the check read, and is read after as the cone it has become; refused, a twist or still off, it is left as built', async () => {
  const { mendAngles } = await import('../src/pipeline.js')
  // A plate whose long side is an R 100 arc between two corners, the scan's leaned 0.8° (tried in the engine, 12 Dec).
  const wall = (more = {}) => ({ id: 'A1', kind: 'axis', features: ['Plate'], faceList: [{ body: 'Part', index: 2 }], area: 201.4, at: [0, 1.35, 2.5], dir: [0, 0, 1], diameter: 200.04, tiltDeg: 0.802, scanDir: [0, -0.01399, 0.9999], lean: { axis: 'Z', deg: 0.79 }, wall: [0, 1, 0], verdict: 'off', ...more })
  const check = (elements) => ({ limitDeg: 0.5, off: elements.filter((e) => e.verdict === 'off').length, sweeps: [], elements, pairList: [] })
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const engine = ({ after = { tiltDeg: 0.009, verdict: 'ok' }, refuse = [], first = wall() } = {}) => {
    const s = { calls: [], leaned: false, restored: 0 }
    const call = async (tool, args) => {
      s.calls.push([tool, args])
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: 1, valid: true }] })
      if (tool === 'reverse_body_compare') return answer({ within: 992, read: 1000, far: { count: 0 } })
      if (tool === 'history_checkpoint') return answer({ checkpoint: 'cp1' })
      if (tool === 'history_restore') return ((s.leaned = false), s.restored++, answer({ undone: [] }))
      if (tool === 'reverse_feature_list') return answer({ features: [] })
      if (tool === 'reverse_feature_add') {
        if (refuse.includes(args.after ? 'after' : 'end')) return answer({ id: 9, status: 'failed', failed: [{ id: 9, message: 'The face does not lean at 0.79°' }] })
        return ((s.leaned = true), answer({ id: 9, status: 'ok', picked: [{ where: true, faces: [7] }] }))
      }
      throw new Error(`unexpected ${tool}`)
    }
    // Leaned, the wall is a cone: an axis still, with its draft, where it stood.
    const read = async () => check([s.leaned ? wall({ id: 'A2', features: ['Draft 2'], lean: undefined, wall: undefined, draftDeg: -0.79, ...after }) : first])
    return { s, call, read }
  }
  const drafts = (e) => e.s.calls.filter(([t]) => t === 'reverse_feature_add').map(([, x]) => x)
  const good = engine()
  const logs = []
  const md = await mendAngles({ dir: '.', T: 0.1, call: good.call, read: good.read, log: (l) => logs.push(l) })
  assert.deepEqual(md.mended, [{ id: 'A1', feature: 'Plate', at: [0, 1.35, 2.5], wasDeg: 0.802, angleDeg: 0.79, way: 'end' }])
  // By the lean the check read, about a plane a hair under the wall's middle: the engine's fit reads flat faces only.
  assert.deepEqual(drafts(good), [{ feature: { kind: 'draft', body: 'Part', neutral: { kind: 'world', axis: 'z', offset: 2.48 }, faces: [2], angleDeg: 0.79 }, detail: 'none' }])
  assert.deepEqual(logs, ['Angle mended: axis A1 (Plate) at 0, 1.4, 2.5 leaned 0.79° to the scan (it stood 0.802° off); every angle within ±0.5° now, 99.2 % within ±0.1 mm'])
  // Refused as the last feature: right after the feature that made it, picked as the round face there.
  const later = engine({ refuse: ['end'] })
  assert.deepEqual((await mendAngles({ dir: '.', T: 0.1, call: later.call, read: later.read })).mended.map((m) => m.way), ['after'])
  assert.deepEqual(drafts(later)[1], { feature: { kind: 'draft', body: 'Part', neutral: { kind: 'world', axis: 'z', offset: 2.48 }, faces: [{ near: { at: [0, 1.35, 2.5], radius: Math.sqrt(201.4) }, kind: 'cylinder' }], angleDeg: 0.79 }, after: 'Plate', detail: 'none' })
  // Refused both ways — a wall that runs tangent into the rounds beside it — or still off after: undone, and said.
  for (const [bad, tries] of [[engine({ refuse: ['end', 'after'] }), 2], [engine({ after: { tiltDeg: 0.7, verdict: 'off' } }), 2]]) {
    const said = []
    const r = await mendAngles({ dir: '.', T: 0.1, call: bad.call, read: bad.read, log: (l) => said.push(l) })
    assert.deepEqual({ mended: r.mended, left: r.left, tries: drafts(bad).length, restored: bad.s.restored }, { mended: [], left: 1, tries, restored: 2 })
    assert.deepEqual(said, ['Angle mending: axis A1 (Plate) at 0, 1.4, 2.5, 0.802° off, takes no draft that keeps the part and its fit; left as built'])
  }
  // No draft is tried on a twist (the scan leans one way at one end and the other at the other), on a wall whose lean
  // one draft leaves over the limit, on one that has its draft already, or on a whole round, which has no wall's lean.
  for (const first of [wall({ lean: { axis: 'Z', deg: 0.05 } }), wall({ tiltDeg: 1.6 }), wall({ draftDeg: 0.5 }), wall({ lean: undefined, wall: undefined })]) {
    const none = engine({ first })
    assert.deepEqual([(await mendAngles({ dir: '.', T: 0.1, call: none.call, read: none.read })).mended, drafts(none).length], [[], 0])
  }
})

test("the angle check looks at the scan's own triangles where the part has a round wall: on coarse flats it is read by their corners and said, or left unread and said where they lie on no one round; no mesh to look at, it reads as it did", async () => {
  const [{ anglesMidRun }, fs, path, os] = await Promise.all([import('../src/pipeline.js'), import('node:fs'), import('node:path'), import('node:os')])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-facets-'))
  // A wall, an R 100 arc over ±11.5° about +Y and 5 mm tall, whose scan leans 0.8°.
  const RAD = Math.PI / 180
  const c = [0, -98, 2.5]
  const at = (deg, t, r = 100) => [c[0] - r * Math.sin(deg * RAD), c[1] + r * Math.cos(deg * RAD), c[2] + t]
  const rim = (t, faces) => ({ kind: 'circle', mid: at(0, t), ends: [at(-11.5, t), at(11.5, t)], axis: [0, 0, 1], radius: 100, faces })
  const upright = (deg) => ({ kind: 'line', mid: at(deg, 0), ends: [at(deg, -2.5), at(deg, 2.5)], faces: [0, 3] })
  const part = { name: 'Part', faceList: [{ index: 0, kind: 'cylinder', area: 200.7, centroid: at(0, 0, (100 * Math.sin(11.5 * RAD)) / (11.5 * RAD)), axis: [0, 0, 1], center: c, radius: 100, side: 'boss', madeBy: { name: 'Plate' } }], edgeList: [rim(-2.5, [0, 1]), rim(2.5, [0, 2]), upright(-11.5), upright(11.5)] }
  const writePly = (file) => {
    const pts = []
    for (let i = 0; i < 16; i++) for (let j = 0; j < 40; j++) pts.push([...at(-11.5 + ((j + 0.5) / 40) * 23, -2.5 + ((i + 0.5) / 16) * 5), Math.tan(0.8 * RAD) * (-2.5 + ((i + 0.5) / 16) * 5)])
    const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`, 'latin1')
    const body = Buffer.alloc(pts.length * 17)
    pts.forEach((p, i) => {
      p.forEach((x, k) => body.writeFloatLE(x, i * 17 + 4 * k))
      body.writeUInt8(1, i * 17 + 16)
    })
    fs.writeFileSync(file, Buffer.concat([head, body]))
  }
  // The scan's wall as a CAD export has it: four flats wide, a zig-zag of nine long triangles — upright, or its top
  // corners in and out of the round by turns.
  const writeStl = (file, wave = 0) => {
    const low = [0, 1, 2, 3, 4].map((i) => at(-11.5 + i * 5.75, -2.5))
    const high = [-11.5, ...[0, 1, 2, 3].map((i) => -11.5 + (i + 0.5) * 5.75), 11.5].map((deg, i) => at(deg, 2.5, 100 + wave * (i % 2 ? 1 : -1)))
    const tris = [...[0, 1, 2, 3].map((i) => [low[i], low[i + 1], high[i + 1]]), ...[0, 1, 2, 3, 4].map((i) => [high[i], low[i], high[i + 1]])]
    const buf = Buffer.alloc(84 + 50 * tris.length)
    buf.writeUInt32LE(tris.length, 80)
    tris.forEach((t, i) => t.flat().forEach((x, k) => buf.writeFloatLE(x, 84 + 50 * i + 12 + 4 * k)))
    fs.writeFileSync(file, buf)
  }
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const engine = (exportStl) => {
    const calls = []
    const asked = {}
    const call = async (tool, args) => {
      calls.push(tool)
      asked[tool] = args
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: 1 }] })
      if (tool === 'session_state') return answer({ plugins: { reverse: { bodies: [] } } })
      if (tool === 'reverse_body_compare_in_deviation') return answer({ reference: 'Bodies' })
      if (tool === 'deviation_export') return (writePly(args.path), answer({ readings: 1 }))
      if (tool === 'reverse_body_describe') return answer({ bodies: [part] })
      if (tool === 'export_stl') return exportStl(args)
      if (tool === 'reverse_feature_list') return answer({ features: [] })
      throw new Error(`unexpected ${tool}`)
    }
    return { call, calls, asked }
  }
  try {
    const logs = []
    const e = engine((args) => (writeStl(args.path), answer({ file: { path: args.path } })))
    const a = await anglesMidRun({ dir, T: 0.1, call: e.call, log: (l) => logs.push(l) })
    // The scan is asked for after the part's faces, as the engine holds it, beside the readings.
    assert.deepEqual(e.calls, ['reverse_body_check', 'session_state', 'reverse_body_compare_in_deviation', 'deviation_export', 'reverse_body_describe', 'export_stl', 'reverse_export_stl'])
    assert.deepEqual(e.asked.export_stl, { format: 'stl', path: path.join(dir, 'agent', 'angles-scan.stl') })
    // The facets' corners lie on an upright round: the wall is read by them, where the readings on the triangles lean 0.8°.
    assert.deepEqual([a.off, a.faces.off, a.faces.unread, a.coarse], [0, 0, 0, undefined])
    assert.deepEqual(a.byCorners.map((x) => [x.id, x.kind, x.features, x.diameter, x.corners, x.facets, x.verdict]), [['A1', 'axis', ['Plate'], 200, 11, 9, 'ok']])
    assert.ok(a.byCorners[0].tiltDeg < 0.01 && Math.abs(a.byCorners[0].readTiltDeg - 0.8) < 0.05, JSON.stringify(a.byCorners[0]))
    assert.match(logs.at(-1), /^Angle check for the model: 1 of 1 planes and axes read, all within ±0\.5°; 1 round wall read by the corners of the scan's facets \(/)
    // Neither the readings nor the scan are left beside the transcript.
    assert.deepEqual(fs.readdirSync(path.join(dir, 'agent')), [])
    // Corners on no one round: nothing to read the wall by, and it is left unread and said.
    const w = engine((args) => (writeStl(args.path, 0.03), answer({ file: { path: args.path } })))
    const u = await anglesMidRun({ dir, T: 0.1, call: w.call, log: (l) => logs.push(l) })
    assert.deepEqual([u.off, u.faces.off, u.faces.unread, u.byCorners], [0, 0, 1, undefined])
    assert.deepEqual(u.coarse.map((x) => [x.id, x.features, x.diameter, x.facets, x.riseMm]), [['A1', ['Plate'], 200, 9, 0.044]])
    assert.match(logs.at(-1), /^Angle check for the model: 0 of 1 planes and axes read, all within ±0\.5°; 1 round wall left unread, the scan's facets under it too coarse to show its angle \(/)
    // A scan with no mesh to give — a point cloud — or one the engine writes nothing for: the wall is read as it
    // was, off by its lean, and nothing is said of the asking.
    for (const none of [() => { throw new Error('The scan has no triangles') }, () => answer({ status: 'nothing written' })]) {
      const said = []
      const p = engine(none)
      const b = await anglesMidRun({ dir, T: 0.1, call: p.call, log: (l) => said.push(l) })
      assert.deepEqual([b.faces.off, b.faces.unread, b.coarse], [1, 0, undefined])
      assert.ok(!said.some((l) => /export_stl/.test(l)), said.join('\n'))
      assert.deepEqual(fs.readdirSync(path.join(dir, 'agent')), [])
    }
    // A cancel while the scan is written is a cancel.
    const stopped = engine(() => {
      throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
    })
    await assert.rejects(anglesMidRun({ dir, T: 0.1, call: stopped.call }), { code: 'cancelled' })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("the angle check looks at the scan's own triangles where the part has a flat face too: a wall on a few facets reaching across it is read by their corners and said; no mesh to look at, it reads as it did", async () => {
  const [{ anglesMidRun }, fs, path, os] = await Promise.all([import('../src/pipeline.js'), import('node:fs'), import('node:path'), import('node:os')])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-corners-'))
  // A wall 30 × 2 mm drawn flat at y = 0; the scan bows 0.15 mm along it, upright, three corners at its foot and five at its top.
  const bow = (x) => 0.15 * (1 - ((x - 15) / 15) ** 2)
  const foot = [0, 15, 30].map((x) => [x, bow(x), 0])
  const top = [0, 7.5, 15, 22.5, 30].map((x) => [x, bow(x), 2])
  // Six triangles zig-zag between them, facing +y.
  const tris = [[top[1], foot[0], top[0]], [foot[1], foot[0], top[1]], [top[2], foot[1], top[1]], [top[3], foot[1], top[2]], [foot[2], foot[1], top[3]], [top[4], foot[2], top[3]]]
  const standsAt = (x, z) => {
    for (const [a, b, c] of tris) {
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])
      const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d
      const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d
      if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) return a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])
    }
    return NaN
  }
  const rect = [[0, 0, 0], [30, 0, 0], [30, 0, 2], [0, 0, 2]]
  const part = { name: 'Part', faceList: [{ index: 0, kind: 'plane', area: 60, centroid: [15, 0, 1], normal: [0, 1, 0], madeBy: { name: 'Plate' } }], edgeList: rect.map((p, i) => ({ kind: 'line', mid: p.map((x, k) => (x + rect[(i + 1) % 4][k]) / 2), ends: [p, rect[(i + 1) % 4]], faces: [0, i + 1] })) }
  const writePly = (file) => {
    const pts = []
    for (let i = 0; i < 120; i++) for (let j = 0; j < 16; j++) pts.push([(i + 0.5) / 4, 0, (j + 0.5) / 8, -standsAt((i + 0.5) / 4, (j + 0.5) / 8)])
    const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`, 'latin1')
    const body = Buffer.alloc(pts.length * 17)
    pts.forEach((p, i) => {
      p.forEach((x, k) => body.writeFloatLE(x, i * 17 + 4 * k))
      body.writeUInt8(1, i * 17 + 16)
    })
    fs.writeFileSync(file, Buffer.concat([head, body]))
  }
  const writeStl = (file) => {
    const buf = Buffer.alloc(84 + 50 * tris.length)
    buf.writeUInt32LE(tris.length, 80)
    tris.forEach((t, i) => t.flat().forEach((x, k) => buf.writeFloatLE(x, 84 + 50 * i + 12 + 4 * k)))
    fs.writeFileSync(file, buf)
  }
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const engine = (exportStl) => {
    const calls = []
    const call = async (tool, args) => {
      calls.push(tool)
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: 1 }] })
      if (tool === 'session_state') return answer({ plugins: { reverse: { bodies: [] } } })
      if (tool === 'reverse_body_compare_in_deviation') return answer({ reference: 'Bodies' })
      if (tool === 'deviation_export') return (writePly(args.path), answer({ readings: 1 }))
      if (tool === 'reverse_body_describe') return answer({ bodies: [part] })
      if (tool === 'export_stl') return exportStl(args)
      if (tool === 'reverse_feature_list') return answer({ features: [] })
      if (tool === 'reverse_parameter_list') return answer({ parameters: [] })
      throw new Error(`unexpected ${tool}`)
    }
    return { call, calls }
  }
  try {
    assert.equal(tris.length, 6)
    // A scan with no mesh to give: the wall is read by the readings on its triangles, and leans.
    const blind = engine(() => {
      throw new Error('The scan has no triangles')
    })
    const b = await anglesMidRun({ dir, T: 0.1, call: blind.call })
    assert.deepEqual([b.faces.off, b.byCorners], [1, undefined])
    assert.ok(b.elements[0].tiltDeg > 0.52, `read ${b.elements[0].tiltDeg}°`)
    // With it: upright by its corners, and said in the log.
    const logs = []
    const e = engine((args) => (writeStl(args.path), answer({ file: { path: args.path } })))
    const a = await anglesMidRun({ dir, T: 0.1, call: e.call, log: (l) => logs.push(l) })
    assert.ok(e.calls.includes('export_stl'))
    assert.deepEqual([a.off, a.faces.off, a.faces.read], [0, 0, 1])
    assert.deepEqual(a.byCorners.map((x) => [x.id, x.features, x.corners, x.facets, x.readTiltDeg, x.verdict]), [['P1', ['Plate'], 8, 6, b.elements[0].tiltDeg, 'ok']])
    assert.ok(a.byCorners[0].tiltDeg < 0.01, `read ${a.byCorners[0].tiltDeg}°`)
    assert.match(logs.at(-1), /^Angle check for the model: 1 of 1 planes and axes read, all within ±0\.5°; 1 flat face read by the corners of the scan's facets \(/)
    assert.deepEqual(fs.readdirSync(path.join(dir, 'agent')), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("the fin check: with the mid-run angle check and on the finished part, the part's own mesh read for a wall a hair thick, the engine's rays for its thickness and its two faces; quiet where the engine gives no mesh", async () => {
  const [{ anglesMidRun, checkFins, finsWarning, finsWarnings, finsWords, partFins, runWarnings }, fs, path, os] = await Promise.all([import('../src/pipeline.js'), import('node:fs'), import('node:path'), import('node:os')])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-fins-'))
  // A block 20 × 10 × 3 with a fin 8.6 × 0.1 × 2 standing on its top, at y 4 to 4.1: a slot cut 0.1 mm short of a face.
  const quad = (a, b, c, d) => [a, b, c, a, c, d]
  const box = ([x0, y0, z0], [x1, y1, z1], foot = true) => [
    ...(foot ? quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]) : []),
    ...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]),
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]),
    ...quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]),
    ...quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]),
    ...quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]),
  ]
  const writeStl = (file) => {
    const corners = [...box([0, 0, 0], [20, 10, 3]), ...box([5, 4, 3], [13.6, 4.1, 5], false)]
    const buf = Buffer.alloc(84 + (50 * corners.length) / 3)
    buf.writeUInt32LE(corners.length / 3, 80)
    for (let i = 0; i < corners.length / 3; i++) corners.slice(3 * i, 3 * i + 3).flat().forEach((x, k) => buf.writeFloatLE(x, 84 + 50 * i + 12 + 4 * k))
    fs.writeFileSync(file, buf)
  }
  // The part-side readings: the scan on the block's top clear of the fin's foot, none in reach of the fin's two faces.
  const writePly = (file) => {
    const pts = []
    for (let x = 0.1; x < 20; x += 0.2) for (let y = 0.1; y < 10; y += 0.2) if (Math.abs(y - 4.05) > 0.6) pts.push([x, y, 3, 0.01, 1])
    for (const y of [4, 4.1]) for (let x = 5.1; x < 13.6; x += 0.2) for (let z = 3.1; z < 5; z += 0.2) pts.push([x, y, z, 0, 0])
    const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`, 'latin1')
    const body = Buffer.alloc(pts.length * 17)
    pts.forEach((p, i) => {
      p.slice(0, 4).forEach((x, k) => body.writeFloatLE(x, i * 17 + 4 * k))
      body.writeUInt8(p[4], i * 17 + 16)
    })
    fs.writeFileSync(file, Buffer.concat([head, body]))
  }
  const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
  const top = { index: 1, kind: 'plane', area: 200, centroid: [10, 5, 3], normal: [0, 0, 1], madeBy: { name: 'Blank' } }
  const part = { id: 2, name: 'Part' }
  const blank = { index: 7, kind: 'plane', madeBy: { id: 2, name: 'Blank' } }
  const slot = { index: 9, kind: 'plane', madeBy: { id: 5, name: 'Slot' } }
  const engine = (over = {}) => {
    const calls = []
    const asked = {}
    const call = async (tool, args) => {
      calls.push(tool)
      asked[tool] = args
      if (over[tool]) return over[tool](args)
      if (tool === 'reverse_body_check') return answer({ bodies: [{ name: 'Part', closed: true, solids: 1 }] })
      if (tool === 'session_state') return answer({ plugins: { reverse: { bodies: [] } } })
      if (tool === 'reverse_body_compare_in_deviation') return answer({ reference: 'Bodies' })
      if (tool === 'deviation_export') return (writePly(args.path), answer({ readings: 1 }))
      if (tool === 'reverse_body_describe') return answer({ bodies: [{ name: 'Part', faceList: [top] }] })
      if (tool === 'reverse_export_stl') return (writeStl(args.path), answer({ file: { path: args.path }, triangles: 22 }))
      // Each ray enters by the skin it starts beside and leaves 0.1 mm on, by the other.
      if (tool === 'reverse_body_probe') return answer({ bodies: [part], rays: args.rays.map((r) => ({ from: r.from, dir: r.dir, hits: [{ t: 0.05, way: 'enter', body: part, face: r.dir[1] > 0 ? blank : slot }, { t: 0.15, way: 'leave', body: part, face: r.dir[1] > 0 ? slot : blank }] })) })
      if (tool === 'reverse_feature_list') return answer({ features: [{ name: 'Outline' }, { name: 'Blank' }, { name: 'Slot profile' }, { name: 'Slot' }] })
      throw new Error(`unexpected ${tool}`)
    }
    return { call, calls, asked }
  }
  try {
    const logs = []
    const e = engine()
    const a = await anglesMidRun({ dir, T: 0.1, call: e.call, log: (l) => logs.push(l) })
    assert.equal(a.off, 0)
    // The part's own bodies meshed beside the transcript, at the engine's normal resolution, and waited for.
    assert.deepEqual(e.asked.reverse_export_stl, { path: path.join(dir, 'agent', 'fins-part.stl'), resolution: 'normal', wait: true, bodies: ['Part'] })
    assert.deepEqual(e.asked.reverse_body_probe.bodies, ['Part'])
    assert.equal(a.fins.T, 0.1)
    assert.equal(a.fins.limitMm, 0.3)
    assert.equal(a.fins.list.length, 1)
    const [fin] = a.fins.list
    assert.deepEqual([fin.sizeMm, fin.thickMm, fin.scan, fin.rays], [[8.6, 2], [0.1, 0.1], { read: 1, within: 0, none: 1 }, undefined])
    assert.ok(fin.probed >= 3)
    assert.deepEqual(fin.faces.map((f) => f.feature).sort(), ['Blank', 'Slot'])
    assert.deepEqual(fin.cause, { cut: 'Slot', short: 'Blank' })
    assert.match(logs.at(-1), /^Fin check for the model: 1 fin \(8\.6 × 2 mm, 0\.1 mm thick, at 9\.3, 4\.05, 4 between a plane of (Blank \(face 7\) and a plane of Slot \(face 9\)|Slot \(face 9\) and a plane of Blank \(face 7\)); the scan within ±0\.1 mm on 0 % of it, none in reach on 100 %\) \(\d/)
    assert.equal(finsWords(a.fins).startsWith('1 fin (8.6 × 2 mm'), true)
    assert.equal(finsWords({ T: 0.1, limitMm: 0.3, list: [] }), 'none')
    // Neither the mesh nor the readings are left beside the transcript.
    assert.deepEqual(fs.readdirSync(path.join(dir, 'agent')), [])
    // A fin known from a reading before (the snaps' check, no scan readings yet) is passed on as read then, not measured again.
    const again = engine()
    const known = [{ ...fin, at: [9.9, 4.05, 4.4] }]
    const second = await partFins({ stl: path.join(dir, 'fins-snap.stl'), T: 0.1, wanted: new Set(['Part']), tryCall: (tool, args) => again.call(tool, args).catch(() => null), known })
    assert.deepEqual(again.calls, ['reverse_export_stl'])
    assert.equal(second.list.length, 1)
    assert.equal(second.list[0], known[0])
    // Known elsewhere only: this one is new, and measured.
    const fresh = engine()
    const third = await partFins({ stl: path.join(dir, 'fins-snap.stl'), T: 0.1, wanted: new Set(['Part']), tryCall: (tool, args) => fresh.call(tool, args).catch(() => null), known: [{ ...fin, at: [15, 4.05, 4] }] })
    assert.deepEqual(fresh.calls, ['reverse_export_stl', 'reverse_body_probe', 'reverse_feature_list'])
    assert.deepEqual([third.list[0].thickMm, third.list[0].scan, fs.existsSync(path.join(dir, 'fins-snap.stl'))], [[0.1, 0.1], undefined, false])
    // The engine's rays find the part thick there: the mesh's own doing, and no fin.
    const thick = engine({ reverse_body_probe: (args) => answer({ rays: args.rays.map(() => ({ hits: [{ t: 0.05, way: 'enter', body: part, face: blank }, { t: 3.05, way: 'leave', body: part, face: slot }] })) }) })
    const said = []
    assert.deepEqual((await anglesMidRun({ dir, T: 0.1, call: thick.call, log: (l) => said.push(l) })).fins.list, [])
    assert.ok(!said.some((l) => /Fin check/.test(l)), said.join('\n'))
    // No mesh from the engine — it refuses, or writes nothing: the angle check stands alone, nothing said of fins.
    for (const none of [() => { throw new Error('No solid body to export') }, () => answer({ status: 'nothing written' })]) {
      const quiet = []
      const p = engine({ reverse_export_stl: none })
      const b = await anglesMidRun({ dir, T: 0.1, call: p.call, log: (l) => quiet.push(l) })
      assert.deepEqual([b.off, b.fins], [0, undefined])
      assert.ok(!quiet.some((l) => /Fin check|refused/.test(l)), quiet.join('\n'))
    }
    // A cancel while the part is meshed is a cancel.
    const stopped = engine({ reverse_export_stl: () => { throw Object.assign(new Error('cancelled'), { code: 'cancelled' }) } })
    await assert.rejects(anglesMidRun({ dir, T: 0.1, call: stopped.call }), { code: 'cancelled' })
    // The finished part: against the readings beside it, logged, and warned of with the cut that left it.
    writePly(path.join(dir, 'deviation-reference.ply'))
    const done = engine()
    const end = []
    const tryCall = (tool, args) => done.call(tool, args).catch(() => null)
    const fins = await checkFins({ dir, T: 0.1, result: { bodyCheck: [{ name: 'Part', closed: true, solids: 1 }, { name: 'Sheet', closed: false, solids: 0 }] }, tryCall, log: (l) => end.push(l) })
    assert.deepEqual(done.calls, ['reverse_export_stl', 'reverse_body_probe', 'reverse_feature_list'])
    assert.deepEqual(done.asked.reverse_export_stl, { path: path.join(dir, 'fins-part.stl'), resolution: 'normal', wait: true, bodies: ['Part'] })
    assert.equal(fs.existsSync(path.join(dir, 'fins-part.stl')), false)
    assert.match(end[0], /^Fin check: 1 fin \(8\.6 × 2 mm, 0\.1 mm thick, at 9\.3, 4\.05, 4 between .*\) — under 0\.3 mm thick, and the scan has no such wall \(\d/)
    assert.match(finsWarning(fins), /^The part has a fin: a wall under 0\.3 mm thick that the scan does not have \(8\.6 × 2 mm, 0\.1 mm thick, at 9\.3, 4\.05, 4 between .*; the scan within ±0\.1 mm on 0 % of it, none in reach on 100 % — Slot stops short of the face Blank made there\)\. A cut that ends on an edge, or a hair short of it, leaves one: the solid is valid, but no mill or printer makes it\. Check the STEP before using it\.$/)
    // A change makes it again: the one before goes, the run's own warnings stay (STUDIO.md W87).
    assert.deepEqual(runWarnings([finsWarning(fins), 'The model stopped: no answer', finsWarning({ ...fins, list: [fin, fin] }), 'The part has a hollow sealed inside it. Check the STEP before using it.']), ['The model stopped: no answer', 'The part has a hollow sealed inside it. Check the STEP before using it.'])
    assert.match(finsWarning({ ...fins, list: [fin, fin, fin, fin, fin] }), /^The part has 5 fins: walls under 0\.3 mm thick that the scan does not have \(.*; and 1 more\)\./)
    // Walls too thin to be any are said apart, for a hole under one is closed; the cut to carry on named.
    const skins = [1, 2, 3, 4, 5, 6].map((k) => ({ ...fin, hair: true, at: [k, 0, 8.05], sizeMm: [6.6, 6.6], thickMm: [0.001, 0.001], scan: { read: 1, within: 1, none: 0 }, cause: { cut: 'Holes', short: 'Blank' } }))
    const both = finsWarnings({ ...fins, list: [...skins, fin] })
    assert.equal(both.length, 2)
    assert.match(both[0], /^The part has 6 skins under 0\.05 mm thick, too thin to be made: 6\.6 × 6\.6 mm, 0\.001 mm thick, at 1, 0, 8\.05 between .* — Holes stops short of the face Blank made there; .*; and 2 more\. A cut that stops a hair short of a face leaves one: a hole there is closed in the STEP and the STL/)
    assert.doesNotMatch(both[0], /of the scan|the scan within/)
    assert.equal(both[1], finsWarning(fins))
    assert.deepEqual(finsWarnings(null), [])
    assert.deepEqual(runWarnings(both), [])
    // Those alone, as the mend asks for them (finmend.js): this part's fin is a tenth thick, and none.
    const hairs = engine()
    assert.deepEqual(await partFins({ stl: path.join(dir, 'fins-mend.stl'), T: 0.1, wanted: new Set(['Part']), tryCall: (tool, args) => hairs.call(tool, args).catch(() => null), hairs: true }), { T: 0.1, limitMm: 0.05, list: [] })
    assert.deepEqual(hairs.calls, ['reverse_export_stl'])
    // A foil 0.03 mm thick, one extrude: the part's own, by its tree. The same left by a cut: a skin.
    const foil = (feature, op) => engine({
      reverse_export_stl: (args) => {
        const corners = box([0, 0, 0], [20, 0.03, 10])
        const b = Buffer.alloc(84 + (50 * corners.length) / 3)
        b.writeUInt32LE(corners.length / 3, 80)
        corners.forEach((p, i) => p.forEach((x, k) => b.writeFloatLE(x, 84 + 50 * Math.floor(i / 3) + 12 + 4 * (3 * (i % 3) + k))))
        fs.writeFileSync(args.path, b)
        return answer({ triangles: 12 })
      },
      reverse_body_probe: (args) => answer({ rays: args.rays.map(() => ({ hits: [{ t: 0.05, way: 'enter', body: part, face: blank }, { t: 0.08, way: 'leave', body: part, face: { ...slot, madeBy: { name: feature } } }] })) }),
      reverse_feature_list: () => answer({ features: [{ name: 'Blank', kind: 'extrude', op: 'new' }, { name: 'Slot', kind: 'extrude', op }] }),
    })
    const own = async (e) => (await partFins({ stl: path.join(dir, 'fins-mend.stl'), T: 0.1, wanted: new Set(['Part']), tryCall: (tool, args) => e.call(tool, args).catch(() => null), hairs: true })).list.length
    assert.deepEqual([await own(foil('Blank', 'cut')), await own(foil('Slot', 'cut'))], [0, 1])
    // A part with none: said so. No closed solid, or no mesh: nothing said.
    const clean = engine({ reverse_export_stl: (args) => (fs.writeFileSync(args.path, (() => { const b = Buffer.alloc(84 + 50 * 12); b.writeUInt32LE(12, 80); box([0, 0, 0], [20, 10, 3]).forEach((p, i) => p.forEach((x, k) => b.writeFloatLE(x, 84 + 50 * Math.floor(i / 3) + 12 + 4 * (3 * (i % 3) + k)))); return b })()), answer({ triangles: 12 })) })
    const none = []
    assert.deepEqual((await checkFins({ dir, T: 0.1, result: { bodyCheck: [{ name: 'Part', closed: true, solids: 1 }] }, tryCall: (tool, args) => clean.call(tool, args).catch(() => null), log: (l) => none.push(l) })).list, [])
    assert.match(none[0], /^Fin check: no wall of the part under 0\.3 mm thick that the scan does not have \(\d/)
    assert.equal(await checkFins({ dir, T: 0.1, result: { bodyCheck: [{ name: 'Sheet', closed: false, solids: 0 }] }, tryCall, log: (l) => none.push(l) }), null)
    assert.equal(await checkFins({ dir, T: 0.1, result: { bodyCheck: [{ name: 'Part', closed: true, solids: 1 }] }, tryCall: async () => null, log: (l) => none.push(l) }), null)
    assert.equal(none.length, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
