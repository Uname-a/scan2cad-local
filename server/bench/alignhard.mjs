// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The alignment's hard cases (CLEANUP.md K70), made up, their true poses known:
// each fit placed right, refused, or placed wrong — the last never allowed.
//
//   node bench/alignhard.mjs [sheet] [thinL] [box] [cupm] [sheetm] [--seeds 8]
//
// sheet: an L whose plate is 1 mm thick, its top scanned and its underside,
//   turned over between (K57: placed 1.0 mm off, its two faces laid as one).
// thinL: the same L at 2.5 mm, the tests' part (K57: placed 135 mm off).
// box: a part 300 × 200 × 100 mm, a boss, a bore and a notch, seen from two
//   sides that both see its top, at eight scales from a quarter to twice (K51:
//   refused at five, placed at three).
// cupm: a cup with a ring of twelve lugs (as Revo's Merge_03), seen from two
//   sides, on a turntable with markers both scans see: its shape fits as well
//   turned a lug along, its markers tell the turn (K70). cupm-moved: the cup
//   turned 37° on the turntable between the scans, the markers wrong for it.
// sheetm: K70's test sheet, each side seen with its walls part way down, in a
//   frame with markers, turned over with it: its shape holds the far side only
//   loosely along its normal, its markers hold it (K70). sheetm-moved: the
//   part turned over in the frame alone, the markers wrong for it.
// Each at three poses (four for sheetm) and the seeds asked (at most four for
// cupm and sheetm). The nearly round cup is a real scan too:
// `node bench/revo.mjs align --seed n Merge_03`.
//
// Placed right: every corner of the part within 0.1 mm plus a spacing of
// where it belongs. To read a change against the code before it, put the old
// register.js beside the new (git show) and name it: ALIGN_REGISTER=<path
// from bench/>.

import { pick, shuffled } from '../src/cloud/store.js'
import { poseOf, rawPieces, rawViews } from './rawclouds.js'
import { box, cyl, diff, union } from './shapes.js'

const { IDENTITY, applyTo, compose, fitAll, invert, prepareScan, voxelFor } = await import(process.env.ALIGN_REGISTER ?? '../src/cloud/register.js')

const args = process.argv.slice(2)
const seedsAt = args.indexOf('--seeds')
const SEEDS = seedsAt >= 0 ? Number(args[seedsAt + 1]) : 8
const asked = args.filter((a, i) => !a.startsWith('--') && (seedsAt < 0 || i !== seedsAt + 1))
const want = (name) => !asked.length || asked.includes(name)

const shuffledOf = (c, k) => pick(c, { order: shuffled(c.count, k + 1) })
const POSES = [poseOf([166, 22, 60], [10, -12, 40]), poseOf([170, -15, 10], [-8, 20, 15]), poseOf([185, 30, 120], [30, 5, -20])]

/** One scene fitted: 'right', 'refused' or 'wrong', with how far the moved scan's corners land. */
function judge(clouds, corners, truths, spacing, { log, markers } = {}) {
  const sh = clouds.map(shuffledOf)
  const v = voxelFor(sh[0].positions, sh[0].count, 6000)
  const t0 = Date.now()
  const out = fitAll(sh.map((c) => prepareScan(c.positions, c.count, v)), { fixed: [0], log, markers: markers ? (i) => markers[i] : null })
  const s = (Date.now() - t0) / 1000
  const res = []
  for (let k = 1; k < clouds.length; k++) {
    const miss = Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[k].T, truths[k]), ...p).map((x, a) => x - p[a]))))
    const doubt = out[k].doubt ? Math.max(...corners.map((p) => Math.hypot(...applyTo(compose(out[k].doubt.T, truths[k]), ...p).map((x, a) => x - p[a])))) : null
    const what = !out[k].placed ? 'refused' : miss <= 0.1 + spacing ? 'right' : 'wrong'
    res.push({ what, miss, why: out[k].why, doubt, s, byMarkers: out[k].byMarkers ?? 0 })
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

const fmt = (r) => `${r.what}${r.what === 'refused' ? ` (${r.why}${r.doubt !== null ? `, offered ${r.doubt.toFixed(2)} off` : ''})` : ` ${r.miss.toFixed(3)} mm${r.byMarkers ? ` by ${r.byMarkers} markers` : ''}`} ${r.s.toFixed(1)} s`

/** Marker dots in a ring about (cx, cy) at height z, radii r0 to r1, as on a mat or a turntable: count of them. */
function ring(count, [cx, cy], r0, r1, z, seed) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  return Array.from({ length: count }, () => {
    const a = 2 * Math.PI * rnd()
    const r = r0 + (r1 - r0) * rnd()
    return [cx + r * Math.cos(a), cy + r * Math.sin(a), z]
  })
}

/** Markers as a scan reads them: each centre off by a scatter of sd mm along each axis (seeded). */
function scattered(list, sd, seed) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd())
  return list.map((p) => p.map((x) => x + sd * gauss()))
}

/** A turn by deg about the line through c along u, as a pose. */
function turnOn(u, c, deg) {
  const T = poseOf(u.map((x) => x * deg), [0, 0, 0])
  const at = applyTo(T, ...c)
  for (let a = 0; a < 3; a++) T[12 + a] += c[a] - at[a]
  return T
}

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

// The cup with a ring of twelve lugs (as Revo's Merge_03), seen from two sides, on a turntable with 24 markers that
// both scans see (each read 0.03 mm off along each axis, as Revo's lie 0.09 to 0.17 mm apart on the cup): kept with the part (its turn told by them) or the part turned 37° on it between the scans (the
// markers wrong for the part; never to be placed by them).
if (want('cupm')) {
  const lugs = Array.from({ length: 12 }, (_, k) => {
    const a = (k * Math.PI) / 6
    return box([24 * Math.cos(a) - 2.5, 24 * Math.sin(a) - 2.5, 8], [24 * Math.cos(a) + 2.5, 24 * Math.sin(a) + 2.5, 14])
  })
  const cup = diff(union(cyl('z', [0, 0, 0], 22, 0, 30), ...lugs), cyl('z', [0, 0, 0], 19, 2, 31))
  const corners = [[22, 0, 0], [-22, 0, 30], [0, 26.5, 14], [0, -22, 30]]
  const table = ring(24, [0, 0], 30, 60, -0.5, 11)
  for (const kept of [true, false]) {
    const rows = []
    for (const [pi, pose] of [poseOf([8, -6, 37], [4, 9, -3]), poseOf([-12, 9, 155], [-20, 6, 10]), poseOf([4, 14, -80], [15, -30, 5])].entries()) {
      for (let seed = 1; seed <= Math.min(SEEDS, 4); seed++) {
        const poses = [poseOf([0, 0, 0], [0, 0, 0]), pose]
        const { scans } = rawViews(cup, [[1, 0, 0.4], [-0.5, 0.86, 0.4]], poses, { spacing: 0.5, seed })
        // The part turned 37° on the turntable before the second scan: in the part's own frame the markers turned back.
        const mat1 = kept ? table : table.map((p) => applyTo(turnOn([0, 0, 1], [0, 0, 0], -37), ...p))
        const markers = [scattered(table, 0.03, seed), scattered(mat1.map((p) => applyTo(pose, ...p)), 0.03, seed + 100)]
        const [r] = judge(scans, corners, poses, 0.5, { markers })
        console.log(`  cup, markers ${kept ? 'kept with it' : 'turned 37° from it'}, pose ${pi + 1} seed ${seed}: ${fmt(r)}`)
        rows.push(r)
      }
    }
    report(kept ? 'cupm' : 'cupm-moved', rows)
  }
}

// The sheet of K70's test (2 mm, holes, a round end and a notch), seen from each side, each scan seeing its walls part
// way down, held in a frame with 16 markers both scans see: the frame turned over with it (its markers hold the far
// side along the normal), or the part turned over in the frame alone (its markers wrong for the part).
if (want('sheetm')) {
  const holes = [10, 22, 34, 46].map((x, k) => cyl('z', [x, k % 2 ? 13 : 7, 0], 2.5, -1, 3))
  const sheet = diff(union(box([0, 0, 0], [56, 20, 2]), cyl('z', [56, 7, 0], 7, 0, 2)), ...holes, box([18, -1, -1], [30, 5, 3]))
  const corners = [[0, 0, 0], [63, 7, 2], [0, 20, 0], [56, 20, 2]]
  const frame = ring(16, [30, 10], 42, 55, 1, 5)
  /** The points of a cloud for which keep(x, y, z) holds, x y z as the part stood before pose moved it. */
  const keepWhere = (c, pose, keep) => {
    const inv = invert(pose)
    const mask = new Uint8Array(c.count)
    for (let i = 0; i < c.count; i++) mask[i] = keep(...applyTo(inv, c.positions[3 * i], c.positions[3 * i + 1], c.positions[3 * i + 2])) ? 1 : 0
    return pick(c, { mask })
  }
  for (const kept of [true, false]) {
    const rows = []
    for (const [pi, truth] of [poseOf([175, 12, 70], [10, -12, 40]), ...POSES].entries()) {
      for (let seed = 1; seed <= Math.min(SEEDS, 4); seed++) {
        const { pieces } = rawPieces(sheet, { spacing: 0.4, seed, pose: truth })
        const top = keepWhere(pieces[0], IDENTITY, (x, y, z) => z > 0.6)
        const under = keepWhere(pieces[1], truth, (x, y, z) => z < 1.4)
        // Turned over in the frame alone: in the part's frame the frame's markers turned half round its long axis.
        const f1 = kept ? frame : frame.map((p) => applyTo(turnOn([1, 0, 0], [28, 10, 1], 180), ...p))
        const [r] = judge([top, under], corners, [null, truth], 0.4, { markers: [scattered(frame, 0.03, seed), scattered(f1.map((p) => applyTo(truth, ...p)), 0.03, seed + 100)] })
        console.log(`  sheet, markers ${kept ? 'turned with it' : 'not turned with it'}, pose ${pi + 1} seed ${seed}: ${fmt(r)}`)
        rows.push(r)
      }
    }
    report(kept ? 'sheetm' : 'sheetm-moved', rows)
  }
}

console.log(tally.map(([n, t]) => `${n} ${t.right}/${t.refused}/${t.wrong}`).join(' · ') + '  (right/refused/wrong)')
