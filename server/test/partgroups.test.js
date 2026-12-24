// SPDX-License-Identifier: AGPL-3.0-only
// Parts in groups, and pinned (STUDIO.md W58): the list's rows, the name offered for scans dropped together, and where
// each part stands kept with its record, its folder where it was.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { commonName, groupNames, rowsOf } from '../public/app/listrows.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-partgroups-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { startService } = await import('../src/service.js')
const svc = await startService({ port: 0, log: () => {}, openInbox: false })
after(() => {
  svc.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

const part = (id, group = null, pinned = false) => ({ id, group, pinned })
/** The rows in short: "*" the pinned head, "[name n]" a group's ("+" folded), a part by its id. */
const short = (rows) => rows.map((r) => (r.kind === 'pinned' ? '*' : r.kind === 'group' ? `[${r.name} ${r.jobs.length}${r.folded ? '+' : ''}]` : r.job.id)).join(' ')

test('the rows: pinned first, a group where its first part would be, the rest in the order given', () => {
  assert.equal(short(rowsOf([part('a'), part('b')])), 'a b')
  const list = [part('a'), part('b', 'Miller'), part('c'), part('d', 'Pump', true), part('e', 'miller'), part('f', 'Pump')]
  assert.equal(short(rowsOf(list)), '* d a [Miller 2] b e c [Pump 1] f')
  assert.equal(short(rowsOf(list, { folded: new Set(['miller']) })), '* d a [Miller 2+] c [Pump 1] f')
  assert.equal(short(rowsOf(list, { folded: new Set(['miller', 'pump']), open: true })), '* d a [Miller 2] b e c [Pump 1] f', 'searched: nothing hidden')
  assert.equal(short(rowsOf([...list].reverse())), '* d [Pump 1] f [miller 2] e b c a', 'the order chosen holds inside a group and across them')
  assert.deepEqual(rowsOf([]), [])
  assert.deepEqual(groupNames(list), ['miller', 'Pump'])
})

test('the name offered for scans dropped together: the whole words they share', () => {
  assert.equal(commonName(['bracket left.stl', 'bracket leg.stl']), 'bracket')
  assert.equal(commonName(['pump_01.ply', 'pump_02.ply', 'Pump_10.ply']), 'pump')
  assert.equal(commonName(['Pump (old) a.stl', 'Pump (old) b.stl']), 'Pump (old)')
  assert.equal(commonName(['lid.stl', 'lid.ply']), 'lid')
  assert.equal(commonName(['cover.stl', 'lid.stl']), '')
  assert.equal(commonName(['part.stl', 'party.stl']), '')
  assert.equal(commonName(['one.stl']), '')
})

const post = async (body) => {
  const r = await fetch(new URL('/api/parts/place', svc.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}
const record = (id) => JSON.parse(fs.readFileSync(path.join(svc.jobs.dirOf(id), 'job.json'), 'utf8'))

test('POST /api/parts/place: a group and a pin kept with each part, told once, no folder moved', async () => {
  const [a, b, c] = ['a', 'b', 'c'].map((name) => svc.jobs.create({ name }).id)
  const folders = () => fs.readdirSync(svc.jobs.dir).filter((f) => /^\d{8}/.test(f)).sort()
  const before = folders()
  const told = []
  const off = svc.jobs.on((m) => told.push(m))
  let r = await post({ ids: [a, b, 'nobody'], group: '  Miller\n & Sons ' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.jobs.map((j) => [j.id, j.group, j.pinned]), [[a, 'Miller & Sons', false], [b, 'Miller & Sons', false]])
  assert.deepEqual(told, [{ type: 'placed', ids: [a, b] }])
  off()
  assert.equal(record(a).group, 'Miller & Sons')
  // The group there is keeps its spelling for one more part; renamed whole, it takes the new one.
  r = await post({ ids: [c], group: 'MILLER & SONS', pinned: true })
  assert.deepEqual([r.body.jobs[0].group, r.body.jobs[0].pinned], ['Miller & Sons', true])
  r = await post({ ids: [a, b, c], group: 'miller & sons' })
  assert.deepEqual(new Set(r.body.jobs.map((j) => j.group)), new Set(['miller & sons']))
  assert.equal(r.body.jobs[2].pinned, true, 'the pin is left as it was')
  // Out again; nothing is left in the record.
  r = await post({ ids: [a, c], group: '', pinned: false })
  assert.deepEqual(r.body.jobs.map((j) => [j.group, j.pinned]), [[null, false], [null, false]])
  assert.ok(!('group' in record(a)) && !('pinned' in record(c)))
  assert.equal(record(b).group, 'miller & sons')
  assert.equal((await post({ ids: [b], group: 'x'.repeat(200) })).body.jobs[0].group.length, 60)
  assert.deepEqual(folders(), before)
})

test('what is not a place is refused, and changes nothing', async () => {
  const id = svc.jobs.create({ name: 'd' }).id
  for (const body of [{ ids: [id] }, { ids: [id], group: 7 }, { ids: [id], pinned: 'yes' }, { group: 'x' }]) assert.equal((await post(body)).status, 400, JSON.stringify(body))
  assert.deepEqual([svc.jobs.get(id).group, svc.jobs.get(id).pinned], [undefined, undefined])
})

test('a part made from another is in its group, not pinned with it', () => {
  const from = svc.jobs.create({ name: 'e', group: 'Pump' })
  svc.jobs.place([from.id], { pinned: true })
  assert.equal(svc.jobs.summary(from).group, 'Pump')
  fs.writeFileSync(path.join(svc.jobs.dirOf(from.id), 'input', 'scan.stl'), 'solid x\nendsolid x\n')
  svc.jobs.setQueue({ paused: true })
  const again = svc.jobs.runAgain(from.id, { provider: 'none' })
  assert.deepEqual([again.group, again.pinned], ['Pump', undefined])
  svc.jobs.cancel(again.id)
})
