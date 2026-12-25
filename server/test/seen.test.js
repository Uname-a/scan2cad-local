// SPDX-License-Identifier: AGPL-3.0-only
// What a scan just landed still lacks (capture/seen.js, CAPTURE.md Y42): the
// side not seen, a face that reads noisy, a hole not seen to its end; and the
// faces of its CAD part no scan has seen (Y78). On made surfaces.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deepHoles, facesSeen, lackSay, lacking, layOnPart, noisyFaces, openSide, partPoints, roughness, stretches } from '../src/capture/seen.js'
import { translatorFor } from '../src/locale.js'

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** An angle profile of unequal legs, 60 × 35 × 80 long, 8 and 5 thick: its eight faces, each as rectangles [corner, u, v] facing u × v. */
const L = 80
const PROFILE = [[0, 0], [60, 0], [60, 5], [8, 5], [8, 35], [0, 35]]
const FACES = [
  ...PROFILE.map(([x, y], i) => {
    const [a, b] = PROFILE[(i + 1) % 6]
    return [[[x, y, 0], [a - x, b - y, 0], [0, 0, L]]]
  }),
  [[[0, 0, 0], [0, 5, 0], [60, 0, 0]], [[0, 5, 0], [0, 30, 0], [8, 0, 0]]],
  [[[0, 0, L], [60, 0, 0], [0, 5, 0]], [[0, 5, L], [8, 0, 0], [0, 30, 0]]],
]
const len = (v) => Math.hypot(...v)

/** The CAD part as readFaces gives it, of the faces above. */
function part() {
  const soup = []
  const faces = FACES.map((rects) => {
    const from = soup.length / 9
    let area = 0
    for (const [o, u, v] of rects) {
      const at = (s, t) => o.map((w, k) => w + s * u[k] + t * v[k])
      soup.push(...at(0, 0), ...at(1, 0), ...at(1, 1), ...at(0, 0), ...at(1, 1), ...at(0, 1))
      area += len(cross(u, v))
    }
    return { kind: 'plane', area, tris: [from, soup.length / 9 - from] }
  })
  return { faces, soup: Float32Array.from(soup) }
}

/** A scan of some of those faces, step mm apart, with noise (mm; more on `rough`), turned about z and moved. */
function scanOf(which, { step = 0.5, noise = 0.01, rough = null, turn = 0, move = [0, 0, 0], normals = true, seed = 3 } = {}) {
  const rand = rng(seed)
  const P = []
  const N = []
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const spin = ([x, y, z]) => [c * x - s * y, s * x + c * y, z]
  for (const k of which) for (const [o, u, v] of FACES[k]) {
    const n = cross(u, v).map((w) => w / len(cross(u, v)))
    const [nu, nv] = [Math.round(len(u) / step), Math.round(len(v) / step)]
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const h = (rand() + rand() + rand() + rand() - 2) * 1.73 * (rough === k ? 0.08 : noise)
      const p = o.map((w, a) => w + ((i + rand()) / nu) * u[a] + ((j + rand()) / nv) * v[a] + h * n[a])
      P.push(...spin(p).map((w, a) => w + move[a]))
      N.push(...spin(n))
    }
  }
  const cloud = { positions: Float32Array.from(P), normals: normals ? Float32Array.from(N) : null, count: P.length / 3 }
  return { ...cloud, area: null, whole: cloud }
}
const ALL = [0, 1, 2, 3, 4, 5, 6, 7]

test('a side not seen is told by its opening and which way it lies; a whole scan lacks nothing', () => {
  assert.deepEqual(lacking(scanOf(ALL)), [])
  // Face 1 (index 0) faces −y: 60 × 80 mm of it not seen.
  const s = openSide(scanOf(ALL.filter((k) => k !== 0)))
  assert.ok(Math.abs(s.area - 4800) < 0.06 * 4800, `${s.area} mm²`)
  assert.ok(s.dir[1] < -0.99, String(s.dir))
  // Where the scanner passed twice the points lie closer: no opening is made of that.
  const once = scanOf(ALL)
  const twice = scanOf([1, 2, 3], { seed: 9 })
  const both = { positions: Float32Array.from([...once.positions, ...twice.positions]), normals: Float32Array.from([...once.normals, ...twice.normals]), count: once.count + twice.count, area: null }
  assert.equal(openSide(both), null)
  // Points that do not say which way they face tell nothing of it.
  assert.equal(openSide(scanOf([1, 2], { normals: false })), null)
})

test('a face that scatters is told with how much; a bend and an edge are not noise', () => {
  const f = noisyFaces(scanOf(ALL, { rough: 5 }))
  assert.equal(f.faces, 1, JSON.stringify(f))
  assert.ok(f.sigma > 0.05 && f.sigma < 0.12 && f.rest < 0.02, JSON.stringify(f))
  // Face 6 is 35 × 80 mm.
  assert.ok(Math.abs(f.area - 2800) < 0.35 * 2800, `${f.area} mm²`)
  assert.ok(Math.abs(f.at[0]) < 1, `on x = 0: ${f.at}`)
  // A cylinder of 6 mm, its points 0.4 mm apart: all bend, no noise.
  const rand = rng(1)
  const P = []
  for (let i = 0; i < 4000; i++) {
    const a = rand() * 2 * Math.PI
    P.push(6 * Math.cos(a), 6 * Math.sin(a), rand() * 20)
  }
  const near = Array.from({ length: 4000 }, (_, i) => i).filter((i) => Math.hypot(P[3 * i] - 6, P[3 * i + 1], P[3 * i + 2] - 10) < 1.2)
  assert.ok(roughness(P, near) < 0.003, String(roughness(P, near)))
})

/** A block 40 × 40 × 30 with a hole of 8 mm from its top, `deep` of its wall seen; floor: seen at that depth too. */
function drilled({ deep, floor = false, bottom = true }) {
  const rand = rng(5)
  const P = []
  const N = []
  const put = (p, n) => {
    P.push(...p)
    N.push(...n)
  }
  for (let i = 0; i < 24000; i++) {
    const [x, y] = [rand() * 40 - 20, rand() * 40 - 20]
    if (Math.hypot(x, y) > 4) put([x, y, 30], [0, 0, 1])
    if (bottom) put([x, y, 0], [0, 0, -1])
    else i++
  }
  for (let i = 0; i < 16000; i++) {
    const [u, z] = [rand() * 40 - 20, rand() * 30]
    put([20, u, z], [1, 0, 0])
    put([-20, u, z], [-1, 0, 0])
    put([u, 20, z], [0, 1, 0])
    put([u, -20, z], [0, -1, 0])
  }
  for (let i = 0; i < 25 * deep * 15; i++) {
    const a = rand() * 2 * Math.PI
    put([4 * Math.cos(a), 4 * Math.sin(a), 30 - rand() * deep], [-Math.cos(a), -Math.sin(a), 0])
  }
  if (floor) for (let i = 0; i < 900; i++) {
    const [a, r] = [rand() * 2 * Math.PI, 4 * Math.sqrt(rand())]
    put([r * Math.cos(a), r * Math.sin(a), 30 - deep], [0, 0, 1])
  }
  return { positions: Float32Array.from(P), normals: Float32Array.from(N), count: P.length / 3 }
}

test('a hole seen part of the way down is told with how deep; one with its floor seen is not, nor one that ends on the side not seen', () => {
  const [h, ...more] = deepHoles(drilled({ deep: 9 }))
  assert.equal(more.length, 0)
  assert.ok(Math.abs(h.dia - 8) < 0.3 && Math.abs(h.deep - 9) < 0.6 && h.dir[2] < -0.95, JSON.stringify(h))
  assert.deepEqual(deepHoles(drilled({ deep: 9, floor: true })), [])
  assert.deepEqual(deepHoles(drilled({ deep: 9, bottom: false }), [0, 0, -1]), [])
  const say = lackSay({ kind: 'deep', holes: [h], more: 0 }, { laser: true })
  assert.match(translatorFor('en').t(say.key, say.vars), /A hole of Ø\S+ mm was seen \S+ mm deep, not to its end: a single laser line/)
})

test('laid on its CAD part, the faces no scan has seen are named; a further scan of the other side fills them in', () => {
  const on = partPoints(part())
  assert.equal(on.faces, 8)
  // Faces 1 and 7 (indices 0 and 6) not seen; the scan stands turned and moved.
  const one = layOnPart(scanOf([1, 2, 3, 4, 5, 7], { step: 0.9, turn: 0.7, move: [40, -12, 90] }), on)
  assert.ok(one.on > 0.95 && one.rms < 0.2, JSON.stringify([one.on, one.rms]))
  const a = facesSeen(on, one.seen)
  assert.deepEqual([a.unseen, a.partly, a.faces], [[1, 7], [], 8])
  const two = layOnPart(scanOf([0, 1, 5, 6], { step: 0.9, turn: -1.9, move: [0, 5, -30], seed: 8 }), on)
  const both = facesSeen(on, one.seen.map((v, i) => v | two.seen[i]))
  assert.deepEqual([both.unseen, both.partly], [[], []])
  assert.ok(both.share > 0.97)
  // A scan of something else lies nowhere on it.
  assert.equal(layOnPart(drilled({ deep: 9, floor: true }), on), null)
})

test('face numbers said as stretches', () => {
  assert.equal(stretches([12, 13, 14, 15, 20]), '12–15, 20')
  assert.equal(stretches([3]), '3')
  assert.equal(stretches([]), '')
})
