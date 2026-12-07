// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The alignment's hard cases (CLEANUP.md K70), made up, their true poses known:
// each fit placed right, refused, or placed wrong — the last never allowed.
//
//   node bench/alignhard.mjs [sheet] [thinL] [box] [--seeds 8]
//
// sheet: an L whose plate is 1 mm thick, its top scanned and its underside,
//   turned over between (K57: placed 1.0 mm off, its two faces laid as one).
// thinL: the same L at 2.5 mm, the tests' part (K57: placed 135 mm off).
// box: a part 300 × 200 × 100 mm, a boss, a bore and a notch, seen from two
//   sides that both see its top, at eight scales from a quarter to twice (K51:
//   refused at five, placed at three).
// Each at three poses and the seeds asked. The nearly round cup is a real scan:
// `node bench/revo.mjs align --seed n Merge_03`.
//
// Placed right: every corner of the part within 0.1 mm plus a spacing of
// where it belongs. To read a change against the code before it, put the old
// register.js beside the new (git show) and name it: ALIGN_REGISTER=<path
// from bench/>.

import { pick, shuffled } from '../src/cloud/store.js'
import { poseOf, rawPieces, rawViews } from './rawclouds.js'
import { box, cyl, diff, union } from './shapes.js'

const { applyTo, compose, fitAll, prepareScan, voxelFor } = await import(process.env.ALIGN_REGISTER ?? '../src/cloud/register.js')

const args = process.argv.slice(2)
const seedsAt = args.indexOf('--seeds')
const SEEDS = seedsAt >= 0 ? Number(args[seedsAt + 1]) : 8
const asked = args.filter((a, i) => !a.startsWith('--') && (seedsAt < 0 || i !== seedsAt + 1))
const want = (name) => !asked.length || asked.includes(name)

const shuffledOf = (c, k) => pick(c, { order: shuffled(c.count, k + 1) })
const POSES = [poseOf([166, 22, 60], [10, -12, 40]), poseOf([170, -15, 10], [-8, 20, 15]), poseOf([185, 30, 120], [30, 5, -20])]

/** One scene fitted: 'right', 'refused' or 'wrong', with how far the moved scan's corners land. */
function judge(clouds, corners, truths, spacing, { log } = {}) {
  const sh = clouds.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const t0 = Date.now()
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0], log })
  const s = (Date.now() - t0) / 1000
  const res = []
  for (let k = 1; k < clouds.length; k++) {
    const miss = Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[k].T, truths[k]), ...p).map((x, a) => x - p[a]))))
    const doubt = out[k].doubt ? Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[k].doubt.T, truths[k]), ...p).map((x, a) => x - p[a])))) : null
    const what = !out[k].placed ? 'refused' : miss <= 0.1 + spacing ? 'right' : 'wrong'
    res.push({ what, miss, why: out[k].why, doubt, s })
  }
  return res
}

const tally = []
function report(name, rows) {
  const n = { right: 0, refused: 0, wrong: 0 }
  for (const r of rows) n[r.what]++
  tally.push([name, n])
  console.log(`${name}: ${n.right} right, ${n.refused} refused, ${n.wrong} wrong`)
}

const fmt = (r) => `${r.what}${r.what === 'refused' ? ` (${r.why}${r.doubt !== null ? `, offered ${r.doubt.toFixed(2)} off` : ''})` : ` ${r.miss.toFixed(3)} mm`} ${r.s.toFixed(1)} s`

function ell(thick, name) {
  const part = union(box([0, 0, 0], [70, 30, thick]), box([0, 0, 0], [6, 30, 15]))
  const corners = [[0, 0, 0], [70, 30, thick], [70, 0, 0], [0, 30, 15]]
  const rows = []
  for (const [pi, pose] of POSES.entries()) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { pieces } = rawPieces(part, { spacing: 0.6, seed, pose })
      const [r] = judge(pieces, corners, [null, pose], 0.6)
      console.log(`  ${name} pose ${pi + 1} seed ${seed}: ${fmt(r)}`)
      rows.push(r)
    }
  }
  report(name, rows)
}

if (want('sheet')) ell(1, 'sheet')
if (want('thinL')) ell(2.5, 'thinL')

if (want('box')) {
  const rows = []
  for (const scale of [0.25, 0.35, 0.5, 0.7, 1, 1.25, 1.6, 2]) {
    const L = (x) => x * scale
    const part = diff(union(box([0, 0, 0], [L(300), L(200), L(100)]), cyl('z', [L(220), L(140), 0], L(30), L(90), L(130))), cyl('z', [L(70), L(70), 0], L(20), L(-5), L(105)), box([L(150), L(-5), L(50)], [L(200), L(50), L(105)]))
    const corners = [[0, 0, 0], [L(300), L(200), L(100)], [L(300), 0, 0], [0, L(200), L(130)]]
    const spacing = L(300) / 300
    const dirs = [[1, 0, 1], [-1, 0, 1]]
    for (const [pi, pose] of POSES.slice(0, 2).entries()) {
      const poses = [poseOf([0, 0, 0], [0, 0, 0]), pose.map((x, i) => (i >= 12 && i < 15 ? x * scale : x))]
      const { scans } = rawViews(part, dirs, poses, { spacing, seed: pi + 1 })
      const [r] = judge(scans, corners, poses, spacing)
      console.log(`  box ×${scale} pose ${pi + 1}: ${fmt(r)}`)
      rows.push(r)
    }
  }
  report('box', rows)
}

console.log(tally.map(([n, t]) => `${n} ${t.right}/${t.refused}/${t.wrong}`).join(' · ') + '  (right/refused/wrong)')
