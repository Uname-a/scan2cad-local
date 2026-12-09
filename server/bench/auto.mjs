// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The one click measured on every maker's scans (CLEANUP.md K74), in this
// process, no app: each scan cleaned as an unattended cleanup is, with a
// preset and nothing asked, then scored point by point (bench/autoclean.js).
//
//   node bench/auto.mjs [scenes] [revo] [whole] [--preset standard] [--label <name>] [name ...]
//   node bench/auto.mjs --compare <results.json> <results.json> ...
//
// scenes: the made-up scenes, every point labelled (the part, the table, a
// clamp, specks, a doubled patch, marker blocks).
// revo: the Revo Scan projects in testdata/revo (out of the repository) whose
// own mesh leaves out what its owner cleaned away (over 1 % of the cloud
// past 1 mm from it): that mesh is the hand-cleaned copy. Projects whose mesh
// was made of the whole cloud say nothing of what should go and are left out.
// Two of them, whose mesh also leaves out part of the item (ITEM_ONLY), are scored on the item alone.
// whole: those others, the item alone scored (the cloud within 1 mm of the
// mesh kept): a step that takes what is not the item must take none of theirs.
// Other makers' projects go beside them (K67) when they come, each with a
// hand-cleaned copy.
//
// Pass marks (proposed): the item 99.5 % kept, what is not the item 98 % gone.
// Results go to testdata/bench-results/auto-<when>-<label>.json, so a change
// to a step is read against the last run. One scan at a time.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PASS, SCENES, keptOf, oneClick, referenceScore, sceneScore, sharesByLabel, writeScene } from './autoclean.js'
import { readPointCloud } from '../src/pointcloud.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// The projects: SCAN2CAD_REVO, or testdata/revo of this checkout, or of the main checkout when this is a worktree of
// it (.claude/worktrees/<name>), where they are kept.
const REVO = [process.env.SCAN2CAD_REVO, path.resolve(HERE, '../../testdata/revo'), path.resolve(HERE, '../../../../../testdata/revo')].find((d) => d && fs.existsSync(d)) ?? path.resolve(HERE, '../../testdata/revo')
const RESULTS = path.resolve(HERE, '../../testdata/bench-results')
/** The Revo projects whose own mesh is a hand-cleaned copy (measured 6 December: 18–90 % of the cloud left out). */
const REVO_CLEANED = ['34cf221e', '3aed2317', '44a8ac6f', '72f3b78a', 'e529f51d', 'f3759c9c', 'fc8168ec']
/**
 * Of those, the ones whose mesh also leaves out part of the item itself (K75, 9 December): 34cf221e a whole face,
 * 44a8ac6f the grip's side walls above a straight cut. What lies off them is partly the item, so only the item is
 * scored there, as on the whole projects.
 */
const ITEM_ONLY = ['34cf221e', '44a8ac6f']

function args(argv) {
  const o = { what: [], preset: 'standard', label: null, names: [], compare: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--compare') {
      o.compare = argv.slice(i + 1)
      break
    }
    if (a === '--preset' || a === '--label') o[a.slice(2)] = argv[++i]
    else if (a === 'scenes' || a === 'revo' || a === 'whole') o.what.push(a)
    else o.names.push(a)
  }
  if (!o.what.length) o.what = ['scenes', 'revo']
  return o
}

const pct = (v) => (v == null ? '   –  ' : `${(100 * v).toFixed(2).padStart(6)}`)
const mark = (r) => (r.kept == null ? '' : r.kept >= PASS.kept && (r.gone == null || r.gone >= PASS.gone) ? 'pass' : 'FAIL')

async function scenes(o, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-autoscenes-'))
  try {
    for (const [name, make] of Object.entries(SCENES)) {
      if (o.names.length && !o.names.some((n) => name.includes(n))) continue
      const raw = make()
      const file = path.join(tmp, 'scene.ply')
      writeScene(file, raw)
      const r = await oneClick(file, { preset: o.preset })
      const kept = keptOf(raw, r.cleaned, 0.5)
      const row = { kind: 'scene', name, points: raw.count, ...sceneScore(raw, kept), labels: sharesByLabel(raw, kept), ms: r.ms, said: r.log.filter((l) => /preset|Cleaned|Unsure|Tried again/.test(l)), unsure: r.log.filter((l) => l.startsWith('Unsure')).length }
      out.push(row)
      console.log(`${pct(row.kept)} kept ${pct(row.gone)} gone  ${mark(row).padEnd(4)} ${row.unsure ? `unsure ${row.unsure}` : '        '}  ${name}  (${(r.ms / 1000).toFixed(1)} s)`)
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

async function revo(o, out) {
  if (!fs.existsSync(REVO)) {
    console.log(`No ${REVO}: the Revo projects are kept out of the repository. Left out.`)
    return
  }
  // whole: every other project with a cloud and a mesh.
  const ids = o.whole
    ? fs.readdirSync(REVO).filter((d) => !REVO_CLEANED.some((id) => d.startsWith(id)) && ['pointclouds', 'meshs'].every((x) => fs.existsSync(path.join(REVO, d, x)))).map((d) => d.slice(0, 8))
    : REVO_CLEANED
  for (const id of ids) {
    if (o.names.length && !o.names.some((n) => id.startsWith(n))) continue
    const dir = fs.readdirSync(REVO).find((d) => d.startsWith(id))
    if (!dir) continue
    const pcs = fs.readdirSync(path.join(REVO, dir, 'pointclouds')).filter((f) => f.endsWith('.ply'))
    const ms = fs.readdirSync(path.join(REVO, dir, 'meshs')).filter((f) => f.endsWith('.ply'))
    if (!pcs.length || !ms.length) continue
    const file = path.join(REVO, dir, 'pointclouds', pcs[0])
    const raw = await readPointCloud(file)
    const reference = await readPointCloud(path.join(REVO, dir, 'meshs', ms[0]))
    const r = await oneClick(file, { preset: o.preset })
    const spacing = raw.spacing ?? 0.3
    const kept = keptOf(raw, r.cleaned, Math.max(0.2, spacing))
    const score = referenceScore(raw, kept, reference)
    // The few points past 3 mm of a mesh made of the whole cloud are its own scatter, and past a mesh that leaves out
    // part of the item they are partly the item: not scored.
    const itemOnly = o.whole || ITEM_ONLY.includes(id)
    if (itemOnly) score.gone = null
    const row = { kind: o.whole ? 'whole' : 'revo', name: id, ...(itemOnly && !o.whole ? { itemOnly: true } : {}), points: raw.count, ...score, ms: r.ms, said: r.log.filter((l) => /preset|Cleaned|Unsure|Tried again/.test(l)), unsure: r.log.filter((l) => l.startsWith('Unsure')).length }
    out.push(row)
    console.log(`${pct(row.kept)} kept ${pct(row.gone)} gone  ${mark(row).padEnd(4)} ${row.unsure ? `unsure ${row.unsure}` : '        '}  ${id}${row.itemOnly ? ' (item only)' : ''}  (${row.item.toLocaleString('en')} item, ${row.away.toLocaleString('en')} away; ${(r.ms / 1000).toFixed(1)} s)`)
  }
}

function compare(files) {
  const runs = files.map((f) => ({ f: path.basename(f), rows: JSON.parse(fs.readFileSync(f, 'utf8')).rows }))
  const names = [...new Set(runs.flatMap((r) => r.rows.map((x) => x.name)))]
  console.log(['', ...runs.map((r) => r.f)].join('\t'))
  for (const n of names) console.log([n, ...runs.map((r) => {
    const x = r.rows.find((y) => y.name === n)
    return x ? `${pct(x.kept)} / ${pct(x.gone)}` : '–'
  })].join('\t'))
}

const o = args(process.argv.slice(2))
if (o.compare) compare(o.compare)
else {
  const rows = []
  console.log(`The one click, preset ${o.preset}: the item kept, what is not it gone (pass: ${100 * PASS.kept} %, ${100 * PASS.gone} %)`)
  if (o.what.includes('scenes')) await scenes(o, rows)
  if (o.what.includes('revo')) await revo(o, rows)
  if (o.what.includes('whole')) await revo({ ...o, whole: true }, rows)
  fs.mkdirSync(RESULTS, { recursive: true })
  const when = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const file = path.join(RESULTS, `auto-${when}${o.label ? `-${o.label}` : ''}.json`)
  fs.writeFileSync(file, JSON.stringify({ preset: o.preset, made: new Date().toISOString(), pass: PASS, rows }, null, 1))
  const failed = rows.filter((r) => mark(r) === 'FAIL').length
  // K75's measure: every scan it got wrong is one it said it was unsure of.
  const said = rows.filter((r) => mark(r) === 'FAIL' && r.unsure).length
  console.log(`${rows.length - failed} of ${rows.length} pass; of the ${failed} that fail, ${said} said unsure. ${file}`)
}
