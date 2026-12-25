// SPDX-License-Identifier: AGPL-3.0-only
// Slicing a part with the slicer on this computer (src/slicing.js) and the service's calls for it: the presets put
// together out of a made settings folder, the command line each slicer is given, what came of it, and a job sent only
// while it is the part's own. The slicers here are pretend ones.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-slicing-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'data')
process.env.SCANLOCAL_PORT = '0'
const { BambuPresets, Slicing, bedCenter, readGcode, run, slicerFolder } = await import('../src/slicing.js')
const { startService } = await import('../src/service.js')
const opened = []
after(async () => {
  for (const s of opened) await s.close().catch(() => {})
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** A made OrcaSlicer settings folder: one maker with two printers, one of them set up, and presets of the person's own. */
const ORCA = path.join(tmp, 'OrcaSlicer')
const put = (at, j) => {
  const f = path.join(ORCA, at)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, JSON.stringify(j))
}
fs.mkdirSync(ORCA, { recursive: true })
fs.writeFileSync(
  path.join(ORCA, 'OrcaSlicer.conf'),
  `${JSON.stringify({ app: { preset_folder: 'me' }, models: [{ vendor: 'Acme', model: 'Acme One', nozzle_diameter: '0.4' }, { vendor: '../evil', model: 'x' }], presets: { machine: 'Acme One 0.4', process: '0.20 Own', filaments: ['PLA @One'] }, orca_presets: [{ machine: 'Acme One 0.4', curr_bed_type: '4' }], user_access_code: { serial: 'SECRET-CODE' } })}\n# MD5 checksum ABC`,
)
put('system/Acme.json', {
  machine_list: [{ name: 'base_m', sub_path: 'machine/base.json' }, { name: 'Acme One 0.4', sub_path: 'machine/one4.json' }, { name: 'Acme One 0.6', sub_path: 'machine/one6.json' }, { name: 'Acme Two 0.4', sub_path: 'machine/two.json' }, { name: 'out', sub_path: '../../x.json' }],
  process_list: [{ name: 'base_p', sub_path: 'process/base.json' }, { name: '0.10 One', sub_path: 'process/a.json' }, { name: '0.20 One', sub_path: 'process/b.json' }, { name: '0.20 Two', sub_path: 'process/c.json' }, { name: 'orphan', sub_path: 'process/orphan.json' }],
  filament_list: [{ name: 'PLA @One', sub_path: 'filament/pla.json' }, { name: 'PETG @One', sub_path: 'filament/petg.json' }, { name: 'gone', sub_path: 'filament/gone.json' }],
})
put('system/Acme/machine/base.json', { name: 'base_m', printer_technology: 'FFF', bed: '1', retract: ['1'], instantiation: 'false' })
put('system/Acme/machine/one4.json', { name: 'Acme One 0.4', inherits: 'base_m', printer_model: 'Acme One', nozzle_diameter: ['0.4'], retract: ['2'], instantiation: 'true', default_print_profile: '0.20 One', default_filament_profile: ['PLA @One'] })
put('system/Acme/machine/one6.json', { name: 'Acme One 0.6', inherits: 'base_m', printer_model: 'Acme One', nozzle_diameter: ['0.6'], instantiation: 'true' })
put('system/Acme/machine/two.json', { name: 'Acme Two 0.4', inherits: 'base_m', printer_model: 'Acme Two', nozzle_diameter: ['0.4'], instantiation: 'true' })
put('system/Acme/process/base.json', { name: 'base_p', walls: '3', layer_height: '0.2', instantiation: 'false' })
put('system/Acme/process/a.json', { name: '0.10 One', inherits: 'base_p', layer_height: '0.1', compatible_printers: ['Acme One 0.4'], instantiation: 'true' })
put('system/Acme/process/b.json', { name: '0.20 One', inherits: 'base_p', compatible_printers: ['Acme One 0.4'], instantiation: 'true' })
put('system/Acme/process/c.json', { name: '0.20 Two', inherits: 'base_p', compatible_printers: ['Acme Two 0.4'], instantiation: 'true' })
put('system/Acme/process/orphan.json', { name: 'orphan', inherits: 'nowhere', instantiation: 'true', compatible_printers: ['Acme One 0.4'] })
put('system/Acme/filament/pla.json', { name: 'PLA @One', filament_id: 'GF1', temp: ['210'], cool_plate_temp: ['35'], textured_plate_temp: ['55'], compatible_printers: ['Acme One 0.4'], instantiation: 'true' })
put('system/Acme/filament/petg.json', { name: 'PETG @One', temp: ['240'], cool_plate_temp: ['0'], hot_plate_temp: ['70'], compatible_printers: ['Acme One 0.4'], instantiation: 'true' })
put('user/me/machine/My One.json', { name: 'My One', inherits: 'Acme One 0.4', retract: ['9'], print_host: 'octopi.local', printhost_apikey: 'SECRET-KEY' })
put('user/me/process/Own.json', { name: '0.20 Own', inherits: '0.20 One', walls: '5' })
put('user/other/process/Not mine.json', { name: 'Not mine', inherits: '0.20 One' })
put('user/Temp/process/Temp.json', { name: 'Temp', inherits: '0.20 One' })
put('x.json', { name: 'out', instantiation: 'true', printer_model: 'Acme One', nozzle_diameter: ['0.4'] })

test('a slicer’s printers: the ones set up there and the person’s own, the last used first', () => {
  const p = new BambuPresets(ORCA, 'OrcaSlicer.conf')
  assert.deepEqual(p.machines().map((m) => m.name), ['Acme One 0.4', 'My One'])
  // A preset that reaches outside the maker's folder is none.
  assert.equal(p.preset('machine', 'out'), null)
})

test('a printer’s processes and filaments: what fits it, the last used first, one of the person’s own by what it stands on', async () => {
  const p = new BambuPresets(ORCA, 'OrcaSlicer.conf')
  const one = await p.forMachine('Acme One 0.4')
  assert.deepEqual(one.process, ['0.20 Own', '0.20 One', '0.10 One'])
  assert.deepEqual(one.filament, ['PLA @One', 'PETG @One'])
  // The plate last used with it, and what each filament's bed is on the plates it can be printed on.
  assert.equal(one.plate, 'Textured PEI Plate')
  assert.deepEqual(one.beds, { 'PLA @One': { 'Cool Plate': 35, 'Textured PEI Plate': 55 }, 'PETG @One': { 'High Temp Plate': 70 } })
  assert.equal((await p.forMachine('My One')).plate, 'Textured PEI Plate')
  assert.equal((await p.forMachine('Acme Two 0.4')).plate, 'High Temp Plate')
  assert.deepEqual((await p.forMachine('My One')).process, ['0.20 One', '0.20 Own', '0.10 One'])
  await assert.rejects(p.forMachine('Nothing'), /not one of this slicer/)
})

test('a preset whole: all it inherits, its own last, nothing that reaches a printer', async () => {
  const p = new BambuPresets(ORCA, 'OrcaSlicer.conf')
  const f = path.join(tmp, 'whole.json')
  p.write('machine', 'My One', 'My One', f)
  const m = JSON.parse(fs.readFileSync(f, 'utf8'))
  assert.deepEqual([m.name, m.type, m.from, m.bed, m.retract, m.printer_model], ['My One', 'machine', 'system', '1', ['9'], 'Acme One'])
  assert.ok(!/octopi|SECRET|inherits|instantiation/.test(fs.readFileSync(f, 'utf8')))
  p.write('process', '0.20 Own', 'My One', f)
  const proc = JSON.parse(fs.readFileSync(f, 'utf8'))
  assert.deepEqual([proc.walls, proc.layer_height, proc.compatible_printers], ['5', '0.2', ['My One']])
  p.write('filament', 'PLA @One', 'My One', f)
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).filament_id, 'GF1')
  assert.throws(() => p.write('process', 'orphan', 'My One', f), /a part of it is missing/)
  assert.ok(!JSON.stringify(p.conf).includes('SECRET-CODE'))
})

const GCODE = '; HEADER\n; model printing time: 34m 22s; total estimated time: 1h 9m 30s\n; total layer number: 38\n; total filament weight [g] : 12.80,1.20\n; max_z_height: 6.12\nG1 X1\n'
/** A pretend OrcaSlicer: keeps its arguments and the presets it was given, and makes a job. */
function pretendOrca({ id = 'orca', name = 'OrcaSlicer', code = 0, result = { return_code: 0, error_string: 'Success.', sliced_plates: [{ warning_message: 'a floating region' }] }, text = '', plates = 1 } = {}) {
  const seen = []
  const runner = async (exe, args) => {
    const at = (k) => args[args.indexOf(k) + 1]
    seen.push({ exe, args, presets: at('--load-settings').split(';').map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))), filament: JSON.parse(fs.readFileSync(at('--load-filaments'), 'utf8')), part: fs.readFileSync(args.at(-1), 'utf8') })
    const out = at('--outputdir')
    if (code === 0) for (let i = 1; i <= plates; i++) fs.writeFileSync(path.join(out, `plate_${i}.gcode`), GCODE)
    if (code === 0) fs.writeFileSync(path.join(out, 'sliced.gcode.3mf'), 'PROJECT')
    if (result) fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result))
    return { code, text }
  }
  return { seen, slicing: new Slicing({ slicers: [{ id, name, exe: `${id}.exe` }, { id: 'cura', name: 'Cura', exe: 'cura.exe' }], folderOf: () => ORCA, runner }) }
}
const PART = path.join(tmp, 'part.3mf')
fs.writeFileSync(PART, 'THE PART')
const what = { slicer: 'orca', machine: 'Acme One 0.4', process: '0.20 Own', filament: 'PLA @One', plate: 'Textured PEI Plate', input: PART }

test('a part sliced: with the presets asked for, in a folder of its own, and what it came to', async () => {
  const { seen, slicing } = pretendOrca()
  const dir = path.join(tmp, 'sliced')
  const r = await slicing.slice({ ...what, dir, orient: true })
  assert.deepEqual({ ...r, files: null }, { files: null, minutes: 69.5, grams: 14, layers: 38, height: 6.12, bed: 55, warnings: ['a floating region'], pictures: [], supports: null })
  assert.deepEqual(fs.readdirSync(dir).sort(), ['part.gcode', 'part.gcode.3mf'])
  const [s] = seen
  assert.deepEqual([s.presets[0].name, s.presets[1].name, s.filament.name, s.part], ['Acme One 0.4', '0.20 Own', 'PLA @One', 'THE PART'])
  assert.equal(s.args[s.args.indexOf('--orient') + 1], '1')
  assert.equal(s.args[s.args.indexOf('--curr-bed-type') + 1], 'Textured PEI Plate')
  // The slicer's own data is not the person's, and nothing of the scratch is left.
  const data = s.args[s.args.indexOf('--datadir') + 1]
  assert.notEqual(data, ORCA)
  assert.ok(!fs.existsSync(data))
})

test('QIDI Studio is run as they are, without the folder for its data, which its command line does not take', async () => {
  fs.copyFileSync(path.join(ORCA, 'OrcaSlicer.conf'), path.join(ORCA, 'QIDIStudio.conf'))
  const { seen, slicing } = pretendOrca({ id: 'qidi', name: 'QIDI Studio' })
  const r = await slicing.slice({ ...what, slicer: 'qidi', dir: path.join(tmp, 'qidi') })
  assert.equal(r.minutes, 69.5)
  assert.equal(seen[0].args[0], '--debug')
  assert.ok(!seen[0].args.includes('--datadir'))
})

test('a slice is of the slicer’s own printers, processes and filaments alone', async () => {
  const { seen, slicing } = pretendOrca()
  const dir = path.join(tmp, 'no')
  await assert.rejects(slicing.slice({ ...what, dir, process: '0.20 Two' }), /not a process of Acme One/)
  await assert.rejects(slicing.slice({ ...what, dir, filament: 'Wood' }), /not a filament/)
  await assert.rejects(slicing.slice({ ...what, dir, machine: 'Nothing' }), /not one of this slicer/)
  await assert.rejects(slicing.slice({ ...what, dir, slicer: 'prusa' }), /PrusaSlicer is not on this computer/)
  await assert.rejects(slicing.slice({ ...what, dir, slicer: 'cura' }), /not on this computer/)
  await assert.rejects(slicing.slice({ ...what, dir, plate: 'High Temp Plate' }), /not for a High Temp Plate/)
  await assert.rejects(slicing.slice({ ...what, dir, plate: '' }), /Choose the plate/)
  assert.equal(seen.length, 0)
  assert.deepEqual(slicing.list(), [{ id: 'orca', name: 'OrcaSlicer' }])
})

test('a slice that failed says why, in the slicer’s words where it has some', async () => {
  const dir = path.join(tmp, 'bad')
  await assert.rejects(pretendOrca({ code: 1, result: { return_code: -50, error_string: 'Some objects are too tall.' } }).slicing.slice({ ...what, dir }), /could not slice the part: Some objects are too tall/)
  await assert.rejects(pretendOrca({ code: 1, result: null, text: 'found error\nAll objects are outside of the print volume.' }).slicing.slice({ ...what, dir }), /does not fit this printer/)
  await assert.rejects(pretendOrca({ code: 1, result: null }).slicing.slice({ ...what, dir }), /did not say why/)
  await assert.rejects(pretendOrca({ plates: 2 }).slicing.slice({ ...what, dir }), /more than one plate/)
})

test('several on one plate: each part’s own file is given to the slicer, and what does not fit is said', async () => {
  const { seen, slicing } = pretendOrca()
  const other = path.join(tmp, 'other.stl')
  fs.writeFileSync(other, 'ANOTHER')
  const dir = path.join(tmp, 'several')
  await slicing.slice({ ...what, dir, others: [PART, other] })
  assert.deepEqual(seen[0].args.slice(-3).map((f) => path.basename(f)), ['part.3mf', 'part_2.3mf', 'part_3.stl'])
  await assert.rejects(pretendOrca({ plates: 2 }).slicing.slice({ ...what, dir, others: [PART] }), /2 parts do not fit on one plate/)
  await assert.rejects(pretendOrca({ code: 1, result: null, text: 'All objects are outside of the print volume.' }).slicing.slice({ ...what, dir, others: [PART] }), /do not all fit/)
})

test('PrusaSlicer: asked for its printers and presets, and the part put on the middle of the bed', async () => {
  const asked = []
  const runner = async (exe, args) => {
    asked.push([exe, args])
    const out = args[args.indexOf('--output') + 1]
    if (args.includes('--query-printer-models')) fs.writeFileSync(out, JSON.stringify({ printer_models: [{ name: 'MK4S', variants: [{ printer_profiles: [{ name: 'MK4S 0.4', bed: { type: 'Rectangle', width: 250, height: 210, origin: '[0, 0]' } }], user_printer_profiles: [{ name: 'Mine' }] }] }] }))
    else if (args.includes('--query-print-filament-profiles')) fs.writeFileSync(out, JSON.stringify({ print_profiles: [{ name: '0.2', filament_profiles: ['PLA'], user_filament_profiles: ['My PLA'] }], user_print_profiles: [{ name: 'Fast', filament_profiles: ['PLA'] }] }))
    else fs.writeFileSync(out, '; estimated printing time (normal mode) = 46m 12s\n;LAYER_CHANGE\nG1\n;LAYER_CHANGE\n; filament used [g] = 13.58\n')
    return { code: 1, text: 'print warning: Low bed adhesion\n' }
  }
  const slicing = new Slicing({ slicers: [{ id: 'prusa', name: 'PrusaSlicer', exe: '/usr/bin/prusa-slicer' }], folderOf: () => tmp, runner })
  assert.deepEqual((await slicing.machines('prusa')).map((m) => m.name), ['MK4S 0.4', 'Mine'])
  assert.deepEqual(await slicing.profiles('prusa', 'MK4S 0.4'), { process: ['0.2', 'Fast'], filament: ['PLA', 'My PLA'] })
  const r = await slicing.slice({ slicer: 'prusa', machine: 'MK4S 0.4', process: 'Fast', filament: 'My PLA', input: PART, dir: path.join(tmp, 'prusa') })
  assert.deepEqual([r.minutes, r.grams, r.layers, r.files.project, r.warnings], [46.2, 13.6, 2, undefined, ['print warning: Low bed adhesion']])
  const last = asked.at(-1)[1]
  assert.equal(last[last.indexOf('--center') + 1], '125,105')
  // Several are laid out on the bed, not all put on its middle; laid over each other, no job.
  await slicing.slice({ slicer: 'prusa', machine: 'MK4S 0.4', process: 'Fast', filament: 'My PLA', input: PART, others: [PART], dir: path.join(tmp, 'prusa') })
  const two = asked.pop()[1]
  assert.ok(!two.includes('--center') && two.includes('--merge') && two[two.indexOf('--duplicate') + 1] === '1')
  assert.deepEqual(two.slice(-2).map((f) => path.basename(f)), ['part.3mf', 'part_2.3mf'])
  // Asked once each, however often it is wanted.
  assert.equal(asked.length, 3)
  assert.equal(bedCenter({ type: 'Rectangle', width: 200, height: 100, origin: '[100, 0]' }), '0,50')
  assert.equal(bedCenter({ type: 'Circle', diameter: 200 }), '0,0')
  assert.equal(bedCenter(null), null)
})

test('a slicer with nothing set up, none there, or one that will not start, says what to do', async () => {
  const none = new Slicing({ slicers: [{ id: 'orca', name: 'OrcaSlicer', exe: 'x' }], folderOf: () => null })
  await assert.rejects(none.machines('orca'), /open it once and set your printer up/)
  const empty = path.join(tmp, 'empty')
  fs.mkdirSync(empty)
  await assert.rejects(new Slicing({ slicers: [{ id: 'orca', name: 'OrcaSlicer', exe: 'x' }], folderOf: () => empty }).machines('orca'), /no printer set up/)
  await assert.rejects(run(path.join(tmp, 'no-such-program'), [], { ms: 5000 }), /would not start/)
  await assert.rejects(run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { ms: 300 }), /was stopped/)
  const ac = new AbortController()
  const going = run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { ms: 20000, signal: ac.signal })
  ac.abort()
  await assert.rejects(going, { code: 'cancelled' })
  assert.equal((await run(process.execPath, ['-e', 'console.log("hi")'], { ms: 20000 })).text.trim(), 'hi')
})

test('where a slicer keeps its settings', () => {
  const all = { isDir: () => true }
  assert.equal(slicerFolder('orca', { platform: 'win32', env: { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, ...all }), 'C:\\Users\\a\\AppData\\Roaming\\OrcaSlicer')
  assert.equal(slicerFolder('prusa', { platform: 'linux', env: { HOME: '/home/a' }, ...all }), '/home/a/.config/PrusaSlicer')
  assert.equal(slicerFolder('bambu', { platform: 'linux', env: { HOME: '/home/a' }, isDir: (d) => d.includes('.var') }), '/home/a/.var/app/com.bambulab.BambuStudio/config/BambuStudio')
  assert.equal(slicerFolder('bambu', { platform: 'linux', env: {}, ...all }), null)
  assert.equal(slicerFolder('cura', all), null)
})

test('what a job says of itself, read from either end of a long one; nothing where it does not', () => {
  const f = path.join(tmp, 'x.gcode')
  fs.writeFileSync(f, `G1\n${'G1 X1 Y1 E1\n'.repeat(80_000)}; filament used [g] = 8.8\n; estimated printing time (normal mode) = 1d 2h 3m 30s\n`)
  assert.deepEqual(readGcode(f), { minutes: 1563.5, grams: 8.8, layers: null, height: null })
  fs.writeFileSync(f, 'G1\n')
  assert.deepEqual(readGcode(f), { minutes: null, grams: null, layers: null, height: null })
})

test('the service: a part sliced, saved and sent; not once the part has changed, nor to a printer it was not sliced for', async () => {
  const { slicing } = pretendOrca()
  const svc = await startService({ port: 0, log: () => {}, openInbox: false, slicing })
  opened.push(svc)
  const got = []
  const printer = http.createServer((req, res) => {
    const parts = []
    req.on('data', (d) => parts.push(d))
    req.on('end', () => {
      got.push({ url: req.url, body: Buffer.concat(parts).toString('latin1') })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(req.url.startsWith('/server/files/list') ? { result: [{ path: 'other.gcode' }] } : req.url === '/server/info' ? { result: { klippy_state: 'ready', moonraker_version: '1' } } : { print_started: true }))
    })
  })
  await new Promise((r) => printer.listen(0, '127.0.0.1', r))
  const call = async (p, { method = 'GET', body } = {}) => {
    const r = await fetch(svc.url + p.slice(1), { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
    const type = r.headers.get('content-type') ?? ''
    return { status: r.status, body: type.includes('json') ? await r.json() : await r.text(), headers: r.headers }
  }
  const post = (p, body) => call(p, { method: 'POST', body })
  try {
    assert.deepEqual((await call('/api/slicers')).body, { slicers: [{ id: 'orca', name: 'OrcaSlicer' }] })
    assert.deepEqual((await call('/api/slicers/orca')).body.machines.map((m) => m.name), ['Acme One 0.4', 'My One'])
    assert.equal((await call('/api/slicers/orca?machine=My%20One')).body.process.length, 3)
    assert.equal((await call('/api/slicers/prusa')).status, 404)

    const bad = await post('/api/printers', { name: 'P', kind: 'octoprint', address: 'http://example.com' })
    assert.deepEqual([bad.status, /unencrypted/.test(bad.body.error)], [400, true])
    const saved = await post('/api/printers', { name: 'P', kind: 'moonraker', address: `127.0.0.1:${printer.address().port}`, key: 'SECRET', slicer: 'orca', machine: 'Acme One 0.4' })
    assert.equal(saved.status, 200)
    assert.ok(!JSON.stringify(saved.body).includes('SECRET'))
    const id = saved.body.id
    assert.deepEqual((await post(`/api/printers/${id}/test`)).body, { says: 'Moonraker 1', state: 'ready' })
    assert.equal((await post('/api/printers/abcdef/test')).status, 404)

    const job = svc.jobs.create({ name: 'bracket' })
    const dir = path.join(svc.jobs.dirOf(job.id), 'out')
    fs.mkdirSync(dir, { recursive: true })
    const print = `/api/jobs/${job.id}/print`
    const ask = { slicer: 'orca', machine: 'Acme One 0.4', process: '0.20 Own', filament: 'PLA @One', plate: 'Textured PEI Plate' }
    assert.equal((await post(print, ask)).status, 409)
    fs.writeFileSync(path.join(dir, 'bracket.stl'), 'S')
    fs.writeFileSync(path.join(dir, 'bracket_whole.3mf'), 'W')
    fs.writeFileSync(path.join(dir, 'bracket.3mf'), 'M')
    const refused = await post(print, { ...ask, filament: 'Wood' })
    assert.deepEqual([refused.status, /not a filament/.test(refused.body.error)], [400, true])
    const made = await post(print, ask)
    assert.equal(made.status, 200)
    assert.deepEqual([made.body.minutes, made.body.grams, made.body.project], [69.5, 14, true])
    const { slice } = made.body

    const file = await call(`${print}/${slice}`)
    assert.equal(file.body, GCODE)
    assert.match(file.headers.get('content-disposition'), /bracket\.gcode/)
    const project = await call(`${print}/${slice}?kind=project`)
    assert.match(project.headers.get('content-disposition'), /bracket\.gcode\.3mf/)
    assert.equal((await call(`${print}/00000000`)).status, 404)

    assert.deepEqual((await post(`${print}/send`, { slice, printer: id })).body, { name: 'bracket.gcode', started: false })
    assert.match(got.at(-1).body, /name="print"\r\n\r\nfalse/)
    assert.equal((await post(`${print}/send`, { slice, printer: id, start: 'yes' })).body.started, false)
    assert.equal((await post(`${print}/send`, { slice, printer: id, start: true })).body.started, true)
    assert.equal((await post(`${print}/send`, { slice: 'ffffffff', printer: id })).status, 409)
    assert.equal((await post(`${print}/send`, { slice, printer: 'abcdef' })).status, 404)

    await post('/api/printers', { id, machine: 'My One' })
    const other = await post(`${print}/send`, { slice, printer: id })
    assert.deepEqual([other.status, other.body.code], [400, 'again'])
    await post('/api/printers', { id, machine: 'Acme One 0.4' })
    // Two of it and one of another part: refused where that one has no file, not sent once either has changed.
    const mate = svc.jobs.create({ name: 'lid' })
    assert.match((await post(print, { ...ask, with: [mate.id] })).body.error, /lid has no 3MF or STL/)
    for (const copies of [0, 1.5, 51, 'x']) assert.equal((await post(print, { ...ask, copies })).status, 400)
    const mateOut = path.join(svc.jobs.dirOf(mate.id), 'out')
    fs.mkdirSync(mateOut, { recursive: true })
    fs.writeFileSync(path.join(mateOut, 'lid.3mf'), 'L')
    const three = await post(print, { ...ask, copies: 2, with: [mate.id, mate.id, job.id] })
    assert.deepEqual([three.body.parts, three.body.picture, three.body.supports], [3, false, null])
    assert.match((await call(`${print}/${three.body.slice}`)).headers.get('content-disposition'), /bracket_x3\.gcode/)
    assert.equal((await call(`${print}/${three.body.slice}?kind=picture`)).status, 404)
    assert.equal((await post(`${print}/send`, { slice: three.body.slice, printer: id })).status, 200)
    fs.writeFileSync(path.join(mateOut, 'lid.3mf'), 'CHANGED')
    const before = got.length
    assert.equal((await post(`${print}/send`, { slice: three.body.slice, printer: id })).status, 409)
    assert.equal(got.length, before)
    fs.writeFileSync(path.join(dir, 'bracket.3mf'), 'CHANGED')
    const stale = await post(`${print}/send`, { slice, printer: id })
    assert.deepEqual([stale.status, stale.body.code], [409, 'again'])
    assert.equal(got.length, before)

    assert.deepEqual((await call(`/api/printers/${id}`, { method: 'DELETE' })).body.printers, [])
  } finally {
    await new Promise((r) => printer.close(r))
  }
})
