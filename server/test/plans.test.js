// SPDX-License-Identifier: AGPL-3.0-only
// Measuring plans (CAPTURE.md Y49): what was measured on one part kept with its CAD part and run on the next scans of
// it, from New scan, the inbox and a folder; the history; what happens with a part that does not pass; another CAD part said.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tempDir, removeMade } from './revoproject.js'
import { plateStep } from './madeupcheck.js'

const tmp = tempDir('s2c-plans-')
process.env.SCANLOCAL_DATA_DIR = tmp
const { Plans, historyCsv, isOfName, historyLine, planPartWrong, planRef, planUnknown } = await import('../src/plans.js')
const { PlanRuns, planJob } = await import('../src/planruns.js')
const { planRoutes } = await import('../src/planroutes.js')
const { Inbox, placesIn, scansWaiting } = await import('../src/inbox.js')
const { changedSince, recordOf } = await import('../src/record.js')
const { pickedFaces, readFaces } = await import('../src/measured.js')
const { itemsOnApart, stepFacesApart } = await import('../src/scanwork.js')
const { writeStepFaces } = await import('../src/stepfaces.js')
const { runPipeline } = await import('../src/pipeline.js')
after(removeMade)

let step
let measure
before(async () => {
  const dir = path.join(tmp, 'made')
  fs.mkdirSync(dir)
  step = path.join(dir, 'plate.step')
  fs.writeFileSync(step, await plateStep())
  await writeStepFaces({ step, file: path.join(dir, 'faces.bin') })
  const { faces } = readFaces(path.join(dir, 'faces.bin'))
  const at = (f) => faces.findIndex(f)
  const top = at((f) => f.way[2] > 0.9)
  const size = (...which) => pickedFaces({ dir, which, as: 'size' })
  measure = {
    points: [{ id: 'aaaa1111', name: 'P1', at: [5, 5, 10], normal: [0, 0, 1], tolMm: null, from: 'click' }],
    faces: [{ id: 'bbbb1111', name: 'Side', tolMm: 0.05, ...pickedFaces({ dir, which: [at((f) => f.kind === 'plane' && f.way[0] > 0.9)], as: 'faces' }) }],
    sizes: [
      { id: 'cccc1111', name: 'Bore', ...size(at((f) => f.radius === 5)), lower: 9.9, upper: 10.1 },
      { id: 'cccc2222', name: 'Thick', ...size(top, at((f) => f.way[2] < -0.9)), lower: 9.95, upper: null },
    ],
    list: { file: 'points.csv', sha256: 'x' },
  }
})

let made = 0
const plansIn = (dir = path.join(tmp, `plans${made++}`)) => new Plans({ dir, itemsOn: itemsOnApart, readFaces: stepFacesApart })
/** The job store, as far as plans need it. */
function fakeJobs() {
  const dir = path.join(tmp, `jobs${made++}`)
  const all = []
  return {
    all,
    create(spec) {
      const id = `j${all.length + 1}`
      for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, id, d), { recursive: true })
      all.push({ id, status: 'draft', ...spec })
      return all.at(-1)
    },
    get: (id) => all.find((j) => j.id === id) ?? null,
    list: () => all,
    dirOf: (id) => path.join(dir, id),
    inputPath: (id, n) => path.join(dir, id, 'input', n),
    start: (id) => (all.find((j) => j.id === id).status = 'queued'),
    setPlan: (id, plan) => Object.assign(all.find((j) => j.id === id), { plan }),
    remove: (id) => all.splice(all.findIndex((j) => j.id === id), 1),
  }
}
const verdictOf = (pass, more = {}) => ({ inspect: { reference: 'plate.step', verdict: { pass, untold: pass === null, withinT: 99.4, T: 0.1 }, sizes: { list: [{ id: 'cccc1111', name: 'Bore', kind: 'diameter', value: 10.02, u: 0.01, lower: 9.9, upper: 10.1, verdict: pass === false ? 'out' : pass ? 'in' : 'untold' }] }, ...more } })

test('a plan: made of a part’s list with a copy of its CAD part, read back, changed at a new version', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: ' Plate: line 3. ', step, file: 'plate.step', measure, tolerance: 0.1, scan: { units: 'in' } })
  assert.deepEqual([p.name, p.rev, p.part.file, p.measure.list, p.alignment.how, p.calls, p.scan.units], ['Plate line 3', 1, 'plate.step', undefined, 'best-fit', [], 'in'])
  assert.deepEqual(fs.readFileSync(plans.stepOf(p.id)), fs.readFileSync(step))
  const again = new Plans({ dir: plans.dir })
  assert.deepEqual(again.byName('PLATE LINE 3'), JSON.parse(JSON.stringify(p)))
  await assert.rejects(plans.create({ name: 'plate line 3', step, measure }), /named “Plate line 3” already/)
  await assert.rejects(plans.create({ name: ' ', step, measure }), /Give the plan a name/)
  assert.equal(plans.change(p.id, { name: 'Plate', onFail: 'stop' }).rev, 1, 'what is measured is as it was')
  assert.equal(plans.change(p.id, { tolerance: 0.2 }).rev, 2)
  assert.throws(() => plans.change(p.id, { onFail: 'shrug' }), /No such choice/)
  assert.throws(() => plans.change(p.id, { asideTo: 'rejects' }), /whole path/)
  // What a later version writes beside the items is kept.
  const file = path.join(plans.dirOf(p.id), 'plan.json')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...raw, measure: { ...raw.measure, later: [{ letter: 'A' }] } }))
  const later = new Plans({ dir: plans.dir })
  assert.deepEqual(later.change(p.id, { tolerance: 0.3 }).measure.later, [{ letter: 'A' }])
  plans.remove(p.id)
  assert.deepEqual([plans.list().length, fs.existsSync(plans.dirOf(p.id))], [0, false])
})

test('kept with a name: the scans of that name, by themselves or numbered, are its; one name is one plan’s', async () => {
  const of = (list) => list.map((s) => isOfName(s, 'Bracket'))
  assert.deepEqual(of(['Bracket', ' bracket ', 'Bracket 2', 'Bracket_03', 'BRACKET (2)', 'Bracket-20261224 1030', 'Bracket #7']), Array(7).fill(true))
  assert.deepEqual(of(['Bracket2', 'Brackets', 'Bracket left', 'My Bracket', 'Bracket 2 left', '']), Array(6).fill(false))
  assert.equal(isOfName('M125', 'M12'), false)
  assert.equal(isOfName('anything', ''), false)
  const plans = plansIn()
  const a = await plans.create({ name: 'A', step, measure, tolerance: 0.1 })
  const b = await plans.create({ name: 'B', step, measure, tolerance: 0.1 })
  assert.equal(plans.forScan('Bracket'), null, 'none is kept with a name unasked')
  assert.equal(plans.change(a.id, { scanName: ' Bracket ' }).rev, 1)
  assert.throws(() => plans.change(b.id, { scanName: 'bracket' }), (e) => e.status === 409)
  plans.change(b.id, { scanName: 'Bracket 2' })
  assert.deepEqual(['Bracket', 'Bracket 2', 'Bracket 2 (1)', 'Bracket 3', 'Clip'].map((s) => plans.forScan(s)?.name), ['A', 'B', 'B', 'A', undefined])
  assert.equal(new Plans({ dir: plans.dir }).forScan('Bracket 4').name, 'A', 'read back')
  plans.change(a.id, { scanName: '' })
  assert.equal(plans.forScan('Bracket 3'), null)
})

test('the datums a part was set by are the plan’s alignment: run with, taken from a part, and not left out of a new CAD part', async () => {
  const plans = plansIn()
  const dir = path.join(tmp, 'made')
  const { faces } = readFaces(path.join(dir, 'faces.bin'))
  const at = (f) => faces.findIndex(f)
  const datums = (...which) => pickedFaces({ dir, which: which.map((i) => [i]), as: 'datums' }).datums
  const [bottom, front, left, large] = [at((f) => f.way[2] < -0.9), at((f) => f.kind === 'plane' && f.way[1] < -0.9), at((f) => f.kind === 'plane' && f.way[0] < -0.9), at((f) => f.radius === 5)]
  const p = await plans.create({ name: 'Plate', step, file: 'plate.step', measure: { ...measure, datums: datums(bottom, front, left) }, tolerance: 0.1 })
  assert.deepEqual([p.alignment.how, p.alignment.datums.map((d) => d.letter), p.measure.datums], ['datums', ['A', 'B', 'C'], undefined])
  assert.equal(planUnknown(planRef(p)), null)
  assert.match(planUnknown({ ...planRef(p), alignment: { how: 'datums', datums: p.alignment.datums.slice(1) } }), /the alignment “datums”/)
  const job = planJob({ jobs: fakeJobs(), plans, plan: p, name: 'a.stl' })
  assert.deepEqual(job.measure.datums, p.alignment.datums, 'a run’s list has them')
  const now = plans.change(p.id, { measure: { ...measure, datums: datums(bottom, front, large) } })
  assert.deepEqual([now.rev, now.alignment.datums[2].faces[0].radius], [2, 5])
  assert.equal(plans.change(p.id, { measure }).alignment.how, 'best-fit')
  plans.change(p.id, { measure: { ...measure, datums: datums(bottom, front, large) } })
  // The hole a datum is has another size: every value would be from elsewhere.
  const wider = path.join(tmp, 'datum.step')
  fs.writeFileSync(wider, await plateStep({ hole: 11 }))
  for (const leave of [false, true]) await assert.rejects(plans.retie(p.id, { step: wider, leave }), /datum C of this plan is|datum A and datum C of this plan are/)
  assert.equal(plans.get(p.id).part.file, 'plate.step')
})

test('another CAD part, or one that asks for what this version cannot do: said, nothing run', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: 'Plate', step, measure, tolerance: 0.1 })
  const ref = planRef(p)
  const other = path.join(tmp, 'other.step')
  fs.writeFileSync(other, await plateStep({ thick: 12 }))
  assert.equal(await planPartWrong(ref, [step]), null)
  assert.match(await planPartWrong(ref, [step, other]), /^other\.step is not the CAD part the plan “Plate” was made on: it has changed since/)
  assert.match(await planPartWrong(ref, []), /is not in this job/)
  assert.equal(planUnknown(ref), null)
  assert.match(await planPartWrong({ ...ref, calls: [{ tool: 'dimension.set_position', args: {} }] }, [step]), /asks for dimension\.set_position, which this version of the app cannot do/)
  assert.match(planUnknown({ ...ref, alignment: { how: 'placed' } }), /the alignment “placed”/)
  // The run itself stops before the engine is asked for anything.
  const dir = path.join(tmp, 'run')
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  fs.copyFileSync(other, path.join(dir, 'input', 'plate.step'))
  fs.writeFileSync(path.join(dir, 'input', 'scan.stl'), 'solid x\nendsolid x\n')
  const engine = new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : () => assert.fail(`the engine was asked: ${String(k)}`)) })
  const settings = { get: () => ({ pipeline: {}, engine: {}, llm: {}, privacy: {}, cleaning: {}, report: {}, calibration: { list: [] } }) }
  await assert.rejects(runPipeline({ id: 'r', name: 'scan.stl', dir, plan: ref, measure }, { engine, settings, log: () => {}, stage: () => {}, event: () => {} }), /is not the CAD part the plan/)
})

test('given another CAD part: what is still there is kept, what is not is named and left out only when told to', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: 'Plate', step, measure, tolerance: 0.1 })
  assert.equal((await plans.retie(p.id, { step, file: 'plate.step' })).same, true)
  const wider = path.join(tmp, 'wider.step')
  fs.writeFileSync(wider, await plateStep({ hole: 11 }))
  const asked = await plans.retie(p.id, { step: wider, file: 'plate.step' })
  assert.deepEqual([asked.asked, asked.lost.includes('Bore'), asked.lost.includes('P1'), plans.get(p.id).rev], [true, true, false, 1])
  const done = await plans.retie(p.id, { step: wider, file: 'plate v2.step', leave: true })
  assert.deepEqual([done.plan.rev, done.plan.part.file, done.plan.measure.sizes.some((s) => s.name === 'Bore'), done.plan.measure.faces.length], [2, 'plate v2.step', false, 1])
  assert.equal(await planPartWrong(planRef(done.plan), [wider]), null)
  // The top moved from under the point.
  const thicker = path.join(tmp, 'thicker.step')
  fs.writeFileSync(thicker, await plateStep({ thick: 10.5, hole: 11 }))
  assert.ok((await plans.retie(p.id, { step: thicker, file: 'plate.step' })).lost.includes('P1'))
  fs.writeFileSync(path.join(tmp, 'bad.step'), 'nothing')
  await assert.rejects(plans.retie(p.id, { step: path.join(tmp, 'bad.step') }), /could not be read as a CAD part/)
  assert.deepEqual(fs.readdirSync(plans.dirOf(p.id)).sort(), ['part.step', 'plan.json'])
})

test('a plan’s project and inspector are at the head of every part’s papers; a scan’s own goes over them, and a serial number is never the plan’s', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: 'Headed', step, file: 'plate.step', measure, tolerance: 0.1, fields: { project: 'Pumps', inspector: 'A', serial: '7', note: 'x' } })
  assert.deepEqual(p.fields, { project: 'Pumps', inspector: 'A' })
  assert.deepEqual([plans.change(p.id, { fields: { inspector: 'B' } }).fields, plans.get(p.id).rev], [{ project: 'Pumps', inspector: 'B' }, 1], 'what is measured is the same')
  const now = plans.get(p.id)
  assert.deepEqual(planJob({ jobs: fakeJobs(), plans, plan: now, name: 'a.stl' }).fields, { project: 'Pumps', inspector: 'B' })
  assert.deepEqual(planJob({ jobs: fakeJobs(), plans, plan: now, name: 'a.stl', details: { fields: { serial: '8', inspector: 'C', project: '' } } }).fields, { project: 'Pumps', inspector: 'C', serial: '8' })
  assert.deepEqual(plans.change(p.id, { fields: { inspector: '' } }).fields, { project: 'Pumps' })
})

test('the history: a line a run with every value; one that cannot be told is no pass; stop and set aside', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: 'Plate', step, measure, tolerance: 0.1, onFail: 'stop' })
  const jobs = fakeJobs()
  const run = (name, result, error) => {
    const job = planJob({ jobs, plans, plan: plans.get(p.id), name })
    Object.assign(job, { status: 'done', error })
    fs.writeFileSync(jobs.inputPath(job.id, name), 'scan')
    fs.writeFileSync(path.join(jobs.dirOf(job.id), 'out', 'a_REPORT.md'), 'report')
    return plans.finished(job, { dir: jobs.dirOf(job.id), result })
  }
  assert.equal(run('a.stl', verdictOf(true)).items[0].value, 10.02)
  assert.equal(plans.get(p.id).held, null)
  assert.equal(run('b.stl', verdictOf(null)).pass, null)
  assert.deepEqual([plans.get(p.id).held.name, plans.get(p.id).held.why, plans.ready(plans.get(p.id), jobs)], ['b.stl', 'untold', false])
  plans.release(p.id)
  assert.equal(plans.ready(plans.get(p.id), jobs), true)
  plans.change(p.id, { onFail: 'aside', asideTo: path.join(tmp, 'rejects') })
  run('c, d.stl', verdictOf(false))
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'rejects', 'c, d')).sort(), ['a_REPORT.md', 'c, d.stl'], 'the scan and its papers, not the CAD part')
  run('e.stl', null, 'plate.step is not the CAD part')
  assert.equal(plans.get(p.id).held, null)
  assert.deepEqual(plans.history(p.id).map((l) => [l.scan, l.pass]), [['e.stl', null], ['c, d.stl', false], ['b.stl', null], ['a.stl', true]])
  const csv = historyCsv(plans.history(p.id)).trim().split('\r\n')
  assert.match(csv[0], /^when,scan,plan_rev,result,within_pct,Bore,Bore ±,Bore verdict$/)
  assert.deepEqual(csv.slice(1).map((l) => l.replace(/^[^,]*,/, '')), ['a.stl,1,pass,99.4,10.02,0.01,in', 'b.stl,1,cannot be told,99.4,10.02,0.01,untold', '"c, d.stl",1,fail,99.4,10.02,0.01,out', 'e.stl,1,not measured,,,,'])
  assert.match(historyCsv([{ ...plans.history(p.id)[3], serial: '7' }]), /Bore verdict,number\r\n.*,in,7\r\n/, 'a column of numbers where there is one')
  assert.equal(historyLine({ id: 'x', name: 'x' }, { inspect: { verdict: { pass: null, untold: true } } }).pass, null)
  // A half line, the app stopped as it was written, is passed over.
  fs.appendFileSync(path.join(plans.dirOf(p.id), 'history.jsonl'), '{"at":')
  assert.equal(plans.history(p.id).length, 4)
})

test('run on a folder: one after another, files only read, until the count, the time, or a part that does not pass', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: 'Plate', step, measure, tolerance: 0.1, onFail: 'stop' })
  const jobs = fakeJobs()
  const folder = path.join(tmp, 'line')
  fs.mkdirSync(folder)
  const save = (name, text = 'solid x\nendsolid x\n') => fs.writeFileSync(path.join(folder, name), text)
  let now = 1e12
  const runs = new PlanRuns({ plans, jobs, taken: () => [{ folder: path.join(tmp, 'inbox'), what: 'the inbox takes scans from' }], now: () => now })
  const look = (s = 5) => ((now += s * 1000), runs.look())
  const end = (id, result) => ((jobs.get(id).status = 'done'), plans.finished(jobs.get(id), { dir: jobs.dirOf(id), result }))
  save('old.stl')
  assert.throws(() => runs.start(p.id, { folder: path.join(tmp, 'nowhere') }), /There is no folder/)
  fs.mkdirSync(path.join(tmp, 'inbox', 'in'), { recursive: true })
  assert.throws(() => runs.start(p.id, { folder: path.join(tmp, 'inbox', 'in') }), /the inbox takes scans from/)
  assert.throws(() => runs.start(p.id, { folder, count: 0 }), /whole number/)
  runs.start(p.id, { folder, count: 3, fromNow: true })
  assert.deepEqual([look(), look()], [[], []], 'what was there already is left')
  save('a.stl')
  save('b.stl')
  look()
  assert.deepEqual(look(), ['j1'], 'one at a time, once it held still')
  assert.deepEqual([jobs.get('j1').name, jobs.get('j1').plan.sha256, jobs.get('j1').purpose, jobs.get('j1').tolerance, fs.readdirSync(path.join(jobs.dirOf('j1'), 'input')).sort()], ['a.stl', p.part.sha256, 'inspect', 0.1, ['a.stl', 'plate.step']])
  assert.deepEqual([look(), look()], [[], []], 'the second waits for the first')
  end('j1', verdictOf(false))
  assert.deepEqual([look(), look()], [[], []], 'stopped at the part that fails')
  plans.release(p.id)
  // A CAD part beside the scans goes in too, to be held against the plan's.
  save('Plate new.step', 'another')
  assert.deepEqual([look(), ...look()].flat(), ['j2'])
  assert.ok(fs.existsSync(jobs.inputPath('j2', 'Plate new.step')))
  end('j2', verdictOf(true))
  // Taken up again by the app's next start; a scan saved over is a new one.
  const next = new PlanRuns({ plans, jobs, now: () => now })
  save('a.stl', 'solid yy\nendsolid yy\n')
  now += 5000
  next.look()
  now += 5000
  assert.deepEqual(next.look(), ['j3'])
  end('j3', verdictOf(true))
  save('c.stl')
  for (let i = 0; i < 3; i++) assert.deepEqual(((now += 5000), next.look()), [])
  assert.deepEqual([next.of(p.id).on, next.of(p.id).ended.why, next.of(p.id).done], [false, 'count', 3])
  next.start(p.id, { folder, hours: 1, fromNow: true })
  now += 3601e3
  next.look()
  assert.equal(next.of(p.id).ended.why, 'time')
  assert.deepEqual(fs.readdirSync(folder).sort(), ['Plate new.step', 'a.stl', 'b.stl', 'c.stl', 'old.stl'])
})

test('from the inbox: Plans/<its name>, or a details file; a plan that is not there builds nothing; held, it waits', async () => {
  const plans = plansIn()
  const p = await plans.create({ name: 'Plate', step, measure, tolerance: 0.1, onFail: 'stop' })
  const jobs = fakeJobs()
  const folder = path.join(tmp, 'inbox2')
  const mine = path.join(folder, 'Plans', 'plate')
  fs.mkdirSync(mine, { recursive: true })
  fs.mkdirSync(path.join(folder, 'Plans', 'Nobody'))
  const save = (f, text = 'solid x\nendsolid x\n') => fs.writeFileSync(path.join(folder, f), text)
  const logs = []
  const inbox = new Inbox({ jobs, folder, log: (m) => logs.push(m), plans: { named: plans.byName, ready: (x) => plans.ready(x, jobs), job: (x, { name, source, steps, ...details }) => planJob({ jobs, plans, plan: x, name, source, steps, details }) } })
  const looks = async () => {
    const t0 = Date.now()
    const got = []
    for (let i = 0; i < 4; i++) got.push(...(await inbox.scan(t0 + i * 5000)))
    return got
  }
  save('Plans/plate/1.stl')
  save('Plans/plate/plate rev B.step', 'another')
  save('Plans/Nobody/9.stl')
  save('named.stl')
  save('named.json', '{ "plan": "PLATE" }')
  save('lost.stl')
  save('lost.json', '{ "plan": "Plait" }')
  assert.equal(scansWaiting(folder, [], null, plans.byName), 3)
  assert.equal(placesIn(folder).length, 1, 'no plans asked for')
  assert.equal((await looks()).length, 1, 'one at a time: this plan stops at a part that does not pass')
  assert.deepEqual([jobs.all[0].name, jobs.all[0].plan.id, jobs.all[0].source], ['named.stl', p.id, 'inbox'])
  assert.equal(logs.filter((m) => /Plait/.test(m)).length, 1)
  assert.ok(fs.existsSync(path.join(folder, 'lost.stl')), 'left where it is, not modelled')
  jobs.all[0].status = 'done'
  plans.hold(p.id, { why: 'fail' })
  assert.equal((await looks()).length, 0)
  plans.release(p.id)
  assert.equal((await looks()).length, 1)
  assert.deepEqual(fs.readdirSync(path.join(jobs.dirOf(jobs.all[1].id), 'input')).sort(), ['1.stl', 'plate rev B.step', 'plate.step'])
  assert.deepEqual(fs.readdirSync(mine).sort(), ['plate rev B.step', 'processed'])
})

test('the routes: made from a finished check, the list taken from a part measured by it, the CSV', async () => {
  const plans = plansIn()
  const jobs = fakeJobs()
  const runs = new PlanRuns({ plans, jobs })
  const job = jobs.create({ name: 'a.stl', measure })
  fs.copyFileSync(step, jobs.inputPath(job.id, 'plate.step'))
  const ask = async (m, p, body = {}) => {
    let got = null
    const res = { writeHead: (code, h) => (got = { code, h }), end: (b) => (got.text = b.toString()) }
    const was = await planRoutes({ req: {}, res, p, m, url: new URL(`http://x${p}`), send: (_, code, x) => (got = { code, ...(Array.isArray(x) ? { list: x } : x) }), readJson: async () => body, plans, runs, jobs })
    return was ? got : null
  }
  assert.equal((await ask('POST', '/api/plans', { job: job.id, name: 'Plate' })).code, 409, 'not finished yet')
  job.status = 'done'
  fs.writeFileSync(path.join(jobs.dirOf(job.id), 'result.json'), JSON.stringify({ route: 'inspect', tolerance: { T: 0.15 }, measure, ...verdictOf(true) }))
  const p = await ask('POST', '/api/plans', { job: job.id, name: 'Plate' })
  assert.deepEqual([p.code, p.tolerance, p.items, p.part.file], [200, 0.15, { points: 1, faces: 1, sizes: 2 }, 'plate.step'])
  assert.equal((await ask('POST', `/api/plans/${p.id}`, { fromJob: job.id })).code, 409, 'not measured by it')
  Object.assign(job, { plan: planRef(plans.get(p.id)), measure: { ...measure, sizes: [] } })
  const changed = await ask('POST', `/api/plans/${p.id}`, { fromJob: job.id })
  assert.deepEqual([changed.rev, changed.items.sizes, job.plan.rev], [2, 0, 2])
  plans.finished(job, { dir: jobs.dirOf(job.id), result: verdictOf(false) })
  plans.finished(job, { dir: jobs.dirOf(job.id), result: verdictOf(true) })
  const one = await ask('GET', `/api/plans/${p.id}`)
  assert.deepEqual([one.history.length, one.tally], [2, { pass: 1, fail: 0, untold: 0, error: 0 }], 'a part run again counts once')
  assert.match((await ask('GET', `/api/plans/${p.id}/history.csv`)).text, /a\.stl,2,pass/)
  assert.equal((await ask('POST', `/api/plans/${p.id}/run`, { folder: 'relative' })).code, 400)
  assert.equal((await ask('GET', '/api/plans/none')).code, 404)
  assert.equal(await ask('GET', '/api/planets'), null)
  assert.equal((await ask('DELETE', `/api/plans/${p.id}`)).ok, true)
  assert.deepEqual((await ask('GET', '/api/plans')).list, [])
})

test('the record names the plan at its version, and says when it was changed since', () => {
  const plan = { id: 'p1', name: 'Plate', rev: 2, sha256: 'ab', file: 'plate.step', calls: [] }
  const record = recordOf({ job: { name: 'a', plan: { ...plan, own: true } }, result: verdictOf(true) })
  assert.deepEqual(record.plan, { id: 'p1', name: 'Plate', rev: 2, sha256: 'ab', own: true })
  assert.deepEqual(changedSince(record, { plans: () => ({ ...plan }) }), [])
  assert.match(changedSince(record, { plans: () => ({ ...plan, rev: 4 }) })[0].words, /used its version 2; it is now 4/)
  assert.match(changedSince(record, { plans: () => null })[0].words, /no longer there/)
  assert.equal(recordOf({ job: {}, result: {} }).plan, null)
})
