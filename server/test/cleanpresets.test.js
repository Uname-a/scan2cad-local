// SPDX-License-Identifier: AGPL-3.0-only
// "Clean the scan", phase 5 (CLEANUP.md K38, K39): cleanup presets — the
// steps each makes of what the check found, the mesh it asks, yours kept from
// a list and offered again for its scanner — and a scan cleaned unattended
// with one, as the inbox, the command line and several dropped at once do.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BUILT_IN, keptLastFor, keptPreset, keptPresets, meshFor, presetFor, presetFromState, presetNamed, rememberFor, stepsFor } from '../src/cloud/cleanpresets.js'
import { CleanJobs, runClean, withPreset } from '../src/cloud/cleanjobs.js'
import { readState } from '../src/cloud/clean.js'
import { checkValues } from '../src/settings.js'
import { LABEL, rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cleanpresets-'))

/** What the scan check says of a raw scan with everything in it (analyse.js checkCloud's steps). */
const CHECK = {
  words: ['a base the part stood on', '2 pieces apart from the part', '1.2 % of it seen twice, a little apart', '4 marker dots'],
  steps: [
    { op: 'base', params: {} },
    { op: 'isolate', params: { rate: 15 } },
    { op: 'overlap', params: {} },
    { op: 'markers', params: { sizes: [6] } },
    { op: 'strays', params: { strength: 'medium' } },
  ],
}

test('each built-in preset: what the check found, done its way; nothing found, nothing done but the strays', () => {
  const ops = (p, c = CHECK) => stepsFor(c, p).map((s) => [s.op, s.params])
  const [draft, standard, fine] = BUILT_IN
  // Standard is the one click as it was: the check's own steps.
  assert.deepEqual(ops(standard), [['base', {}], ['isolate', { rate: 15 }], ['overlap', {}], ['markers', { sizes: [6], offset: 0.5 }], ['strays', { strength: 'medium' }]])
  // Draft thins the points last; Fine detail keeps the stray filter light and cuts the dots closer.
  assert.deepEqual(ops(draft).at(-1), ['simplify', { spacing: 0.4 }])
  assert.deepEqual(ops(fine).at(-1), ['strays', { strength: 'light' }])
  assert.equal(ops(fine).find(([op]) => op === 'markers')[1].offset, 0.3)
  // A clean, processed scan: no base, pieces, layers or dots found, so none taken.
  const bare = { words: [], steps: [{ op: 'strays', params: { strength: 'light' } }] }
  assert.deepEqual(ops(standard, bare), [['strays', { strength: 'light' }]])
  // Yours: what it switches off is not done, even where found; smoothing before thinning, both last.
  const mine = keptPreset({ name: 'Shiny parts', base: false, markers: false, strays: 'off', smooth: 0.6, simplify: 0.2 })
  assert.deepEqual(ops(mine).map(([op]) => op), ['isolate', 'overlap', 'smooth', 'simplify'])
})

test('Measuring moves no point: only what is not the part taken away, nothing filled, no mesh (CAPTURE.md Y89)', () => {
  const measuring = presetNamed([], 'measuring')
  assert.equal(measuring.name, 'Measuring')
  const steps = stepsFor(CHECK, measuring)
  assert.deepEqual(steps.map((s) => s.op), ['base', 'isolate', 'overlap', 'markers', 'strays'])
  assert.equal(steps.find((s) => s.op === 'markers').params.fill, false, 'the dots cut out, their places left empty')
  assert.deepEqual(meshFor(measuring, 8), { settings: { wanted: false }, steps: [] })
  // Kept as your own, the switch holds; read back off a cleanup's list, too.
  assert.equal(keptPreset({ name: 'Mine', fillDots: false }).fillDots, false)
  assert.equal(keptPreset({ name: 'Mine' }).fillDots, true)
  assert.equal(presetFromState({ steps: [{ op: 'markers', params: { fill: false }, enabled: true }], mesh: {} }, { name: 'Off a list' }).preset.fillDots, false)
})

test('the mesh a preset asks: repair and holes filled under its size, Settings’ size where it gives none, none at all', () => {
  assert.deepEqual(meshFor(BUILT_IN[1], 6), { settings: { wanted: true, method: 'closed', quality: 'quick', spikes: false, even: false }, steps: [{ op: 'repair', params: { patch: 'tangent' } }, { op: 'fillHoles', params: { size: 6, patch: 'tangent' } }] })
  const fine = meshFor(BUILT_IN[2], 6)
  assert.equal(fine.settings.quality, 'fine')
  assert.equal(fine.steps[1].params.size, 3, 'its own size, not Settings’')
  assert.deepEqual(meshFor(keptPreset({ name: 'Open, no fill', method: 'open', fillHolesMm: 0, repair: false }), 6), { settings: { wanted: true, method: 'open', quality: 'quick', spikes: false, even: false }, steps: [] })
  assert.deepEqual(meshFor(keptPreset({ name: 'Points only', mesh: false })), { settings: { wanted: false }, steps: [] })
  // Even triangles (K72) kept as a preset's, and read back off a cleanup's settings.
  assert.equal(meshFor(keptPreset({ name: 'Even', even: true })).settings.even, true)
  assert.equal(presetFromState({ steps: [], mesh: { wanted: true, even: true } }, { name: 'Off a list' }).preset.even, true)
})

test('your presets as held: numbers in range, words checked, no built-in name, no name twice; Settings keep them so', () => {
  const p = keptPreset({ name: '  MetroY\u0007 fine ', scanner: 'MetroY', strays: 'loud', smooth: 4, simplify: -1, markerOffset: 9, method: 'sideways', quality: 'fine', fillHolesMm: '', base: 'yes' })
  assert.equal(p.name, 'MetroY  fine')
  assert.equal(p.strays, 'auto')
  assert.equal(p.smooth, 1)
  assert.equal(p.simplify, 0)
  assert.equal(p.markerOffset, 3)
  assert.equal(p.method, 'closed')
  assert.equal(p.quality, 'fine')
  assert.equal(p.fillHolesMm, null)
  assert.equal(p.base, true, 'a switch that is not true or false: its default')
  assert.equal(keptPreset({ name: 'Draft' }), null)
  assert.equal(keptPreset({ name: 'fine' }), null)
  assert.equal(keptPreset({ name: '' }), null)
  assert.deepEqual(keptPresets([{ name: 'A' }, { name: 'a', smooth: 1 }, null, 'B', { name: 'B' }]).map((x) => [x.name, x.smooth]), [['A', 0], ['B', 0]])
  const s = checkValues({ cleaning: { preset: 'x'.repeat(80), presets: [{ name: 'Mine', strays: 'strong' }, { name: 'Standard' }], lastFor: [{ scanner: 'MetroY', preset: 'Mine' }, { scanner: 'metroy', preset: 'Draft' }, { preset: '' }] } })
  assert.equal(s.cleaning.preset.length, 60)
  assert.deepEqual(s.cleaning.presets.map((x) => x.name), ['Mine'])
  assert.deepEqual(s.cleaning.lastFor, [{ scanner: 'metroy', preset: 'Draft' }], 'one a scanner, the last given')
})

test('the preset offered for a scanner: the one last used with it, else Settings’, else Standard', () => {
  const cleaning = { preset: '', presets: [keptPreset({ name: 'MetroY fine', scanner: 'MetroY', quality: 'fine' })], lastFor: [] }
  assert.equal(presetFor(cleaning, 'MetroY').name, 'Standard')
  cleaning.lastFor = rememberFor(cleaning.lastFor, 'MetroY', 'MetroY fine')
  cleaning.lastFor = rememberFor(cleaning.lastFor, 'POP 3', 'draft')
  assert.equal(presetFor(cleaning, 'metroy').name, 'MetroY fine')
  assert.equal(presetFor(cleaning, 'POP 3').name, 'Draft')
  assert.equal(presetFor({ ...cleaning, preset: 'fine' }, 'Other').name, 'Fine detail')
  // A preset since deleted: passed over.
  assert.equal(presetFor({ ...cleaning, presets: [] }, 'MetroY').name, 'Standard')
  assert.equal(presetNamed(cleaning.presets, 'metroy FINE').id, 'own')
  assert.equal(presetNamed([], 'nothing'), null)
  assert.deepEqual(keptLastFor(rememberFor([], '', 'Draft')), [{ scanner: '', preset: 'Draft' }])
})

test('a preset read off a list: each kind of step with its numbers; what a preset cannot hold is said', () => {
  const state = {
    steps: [
      { op: 'base', params: {}, enabled: true },
      { op: 'delete', params: { selection: { kind: 'box', min: [0, 0, 0], max: [1, 1, 1] } }, enabled: true },
      { op: 'markers', params: { sizes: [3], offset: 0.8 }, enabled: true },
      { op: 'overlap', params: {}, enabled: false },
      { op: 'strays', params: { strength: 'strong' }, enabled: true },
      { op: 'simplify', params: { ratio: 0.4 }, enabled: true },
    ],
    mesh: { wanted: true, method: 'open', quality: 'fine', steps: [{ op: 'fillHoles', params: { size: 5 }, enabled: true }, { op: 'smooth', params: {}, enabled: true }] },
  }
  const { preset, left } = presetFromState(state, { name: 'From a part', scanner: 'MetroY' })
  assert.deepEqual(
    { base: preset.base, isolate: preset.isolate, overlap: preset.overlap, markers: preset.markers, markerOffset: preset.markerOffset, strays: preset.strays, simplify: preset.simplify, method: preset.method, quality: preset.quality, fillHolesMm: preset.fillHolesMm, repair: preset.repair, scanner: preset.scanner },
    { base: true, isolate: false, overlap: false, markers: true, markerOffset: 0.8, strays: 'strong', simplify: 0, method: 'open', quality: 'fine', fillHolesMm: 5, repair: false, scanner: 'MetroY' },
  )
  assert.deepEqual(left.sort(), ['delete', 'mesh smooth', 'simplify'])
  assert.equal(presetFromState(state, { name: 'Standard' }).preset, null)
  // A plane stands where one scan lies: neither what it took of the points nor the mesh's cut is held, and both are said.
  const plane = { kind: 'plane', point: [0, 0, 1], normal: [0, 0, -1] }
  const cut = presetFromState({ steps: [{ op: 'delete', params: { selection: plane } }], mesh: { wanted: true, steps: [{ op: 'cut', params: { point: [0, 0, 1], normal: [0, 0, 1], cap: true } }] } }, { name: 'Cut' })
  assert.deepEqual(cut.left, ['plane', 'mesh cut'])
})

// ---------------------------------------------------------------- a scan cleaned unattended

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))

/** A job folder with a raw plate on a table, with specks: its labels' counts. */
function plateJob(name, opts = {}) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const raw = rawCloud(plate, { spacing: 0.6, seed: 11, table: 'table', specks: 6, ...opts })
  writeCloudPly(path.join(dir, 'input', 'plate.ply'), raw)
  const count = (l) => raw.labels.filter((x) => x === l).length
  return { dir, raw, part: count(LABEL.part), table: count(LABEL.table) }
}

test('a scan cleaned unattended: the preset played once at its first run, by the app, one undo; never again after', async () => {
  const { dir, raw, part, table } = plateJob('unattended')
  const preset = { ...keptPreset({ name: 'Points only', mesh: false }), id: 'own' }
  const lines = []
  const r = await runClean({ dir, name: 'plate', cleanPreset: preset }, { log: (l) => lines.push(l), stage: () => {}, settings: { pipeline: { fillHolesUnderMm: 8 } } })
  assert.equal(r.status, 'done')
  let s = readState(dir)
  assert.equal(s.preset.name, 'Points only')
  assert.equal(s.preset.played, true)
  assert.ok(s.steps.length >= 2 && s.steps.every((x) => x.by === 'app'), JSON.stringify(s.steps.map((x) => x.op)))
  assert.equal(s.steps[0].op, 'base')
  // The table gone, the part kept but for its foot and its edges.
  assert.ok(r.clean.kept < raw.count - table * 0.95, `${r.clean.kept} kept of ${raw.count}`)
  assert.ok(r.clean.kept > part * 0.95, `${r.clean.kept} kept, the part ${part}`)
  assert.equal(s.mesh.wanted, false)
  assert.equal(s.undo.length, 1, 'one undo for the lot')
  assert.ok(lines.some((l) => /^Cleaned with the preset Points only: a base the part stood on/.test(l)), lines.join('\n'))
  // Its steps undone by hand, the next run does not play the preset again.
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'plate' }), dirOf: () => dir, log: () => {} })
  await clean.undo('j')
  await runClean({ dir, name: 'plate', cleanPreset: preset }, { log: () => {}, stage: () => {} })
  s = readState(dir)
  assert.equal(s.steps.length, 0)
  assert.equal(s.current.count, raw.count)
})

test('several scans in one cleanup: aligned and merged first (K76), then the preset played', async () => {
  const { dir } = plateJob('several', { specks: 0 })
  fs.copyFileSync(path.join(dir, 'input', 'plate.ply'), path.join(dir, 'input', 'plate-2.ply'))
  const lines = []
  await runClean({ dir, name: 'plate', cleanPreset: { ...BUILT_IN[0], mesh: false } }, { log: (l) => lines.push(l), stage: () => {} })
  const s = readState(dir)
  assert.equal(s.preset.played, true, lines.join(' | '))
  assert.equal(s.preset.aligned.placed, 2)
  assert.equal(s.steps[0].op, 'merge')
  assert.ok(s.steps.length > 1 && s.steps.every((x) => x.by === 'app'))
  assert.ok(lines.some((l) => /^Aligned: 2 of 2 scans placed, merged/.test(l)), lines.join(' | '))
})

test('Tidy it up and Make the mesh with a preset; the list kept as a preset of yours, for its scanner', async () => {
  const { dir } = plateJob('tidy', { specks: 4 })
  await runClean({ dir, name: 'plate' }, { log: () => {}, stage: () => {} })
  let settings = { cleaning: { preset: '', presets: [], lastFor: [] }, pipeline: { fillHolesUnderMm: 8 } }
  const store = {
    get: () => settings,
    update: (patch) => {
      settings = { ...settings, cleaning: { ...settings.cleaning, ...patch.cleaning } }
      return settings
    },
  }
  const started = []
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'plate' }), dirOf: () => dir, log: () => {}, start: (id) => started.push(id), settings: store })
  let v = await clean.tidy('j', { preset: 'draft' })
  assert.equal(v.preset, 'Draft')
  assert.equal(v.steps.at(-1).op, 'simplify')
  assert.equal(v.steps.at(-1).params.spacing, 0.4)
  await assert.rejects(clean.tidy('j', { preset: 'Nope' }), /No cleanup preset named "Nope"/)
  v = await clean.meshSettings('j', { wanted: true, defaults: true, fillHolesMm: 8, preset: 'fine' })
  assert.deepEqual(v.mesh.steps.map((x) => [x.op, x.params.size ?? null]), [['repair', null], ['fillHoles', 3]])
  assert.deepEqual(started, ['j'])
  const kept = await clean.savePreset('j', { name: 'Plate, my way', scanner: 'MetroY' })
  assert.equal(kept.preset.simplify, 0.4)
  assert.equal(kept.preset.fillHolesMm, 3)
  assert.deepEqual(settings.cleaning.presets.map((x) => x.name), ['Plate, my way'])
  assert.deepEqual(settings.cleaning.lastFor, [{ scanner: 'MetroY', preset: 'Plate, my way' }])
  // Kept again under its name: replaced, not doubled.
  await clean.savePreset('j', { name: 'plate, MY way' })
  assert.equal(settings.cleaning.presets.length, 1)
  await assert.rejects(clean.savePreset('j', { name: 'Standard' }), /built-in preset/)
  // The preset kept is offered for MetroY's next scan.
  assert.equal(presetFor(settings.cleaning, 'MetroY').name, 'plate, MY way')
  // The distance a scan is fused again at from its frames (K78): none, the scan's own; given; 0, not fused; out of range refused.
  assert.equal(kept.preset.fuseMm, null)
  assert.equal((await clean.savePreset('j', { name: 'Fused fine', fuseMm: 0.12 })).preset.fuseMm, 0.12)
  assert.equal((await clean.savePreset('j', { name: 'As fused', fuseMm: 0 })).preset.fuseMm, 0)
  assert.equal((await clean.savePreset('j', { name: 'Near none', fuseMm: 0.01 })).preset.fuseMm, 0, 'under fusion’s least, none')
  await assert.rejects(clean.savePreset('j', { name: 'Too far', fuseMm: 11 }), (e) => e.status === 400 && /0 to 10 mm/.test(e.message))
  assert.equal(settings.cleaning.presets.find((x) => x.name === 'Fused fine').fuseMm, 0.12)
})

test('withPreset keeps a mesh’s own steps where it has some', () => {
  const state = { steps: [], undo: [], redo: [], scans: [], mesh: { method: 'closed', quality: 'quick', formats: ['stl'], cloudFormats: ['ply'], wanted: false, steps: [{ id: 'm1', op: 'smooth', params: {}, enabled: true, by: 'person' }] } }
  const next = withPreset(state, CHECK, BUILT_IN[1], 8)
  assert.deepEqual(next.mesh.steps.map((x) => x.op), ['smooth'])
  assert.equal(next.mesh.wanted, true)
  assert.equal(next.undo.length, 1)
})

test('a preset’s sizes under the steps’ 0.01 mm least are none, so its cleanup does not fail on them (K49 C6)', () => {
  const p = keptPreset({ name: 'Tiny', simplify: 0.005, fillHolesMm: 0.004 })
  assert.equal(p.simplify, 0)
  assert.equal(p.fillHolesMm, 0)
  assert.deepEqual(meshFor({ ...p, mesh: true }).steps.map((s) => s.op), p.repair ? ['repair'] : [])
  assert.equal(keptPreset({ name: 'Ok', simplify: 0.02 }).simplify, 0.02)
})
