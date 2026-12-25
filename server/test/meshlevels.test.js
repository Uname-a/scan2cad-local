// SPDX-License-Identifier: AGPL-3.0-only
// A large mesh in levels (GPU.md GP27), here on a small one: each level about half the one before, on the mesh's own
// corners, no farther off it than its cells, in parts whose boxes hold them; the level drawn by the pixel and by what
// the card can draw; and the pace told by how long the pictures take.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { Pace, levelFor, makeLevels, partsSeen, runsOf } from '../public/mesh/meshlevels.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import * as THREE from '../public/vendor/three/three.module.min.js'

// 'three' as index.html's import map has it.
registerHooks({ resolve: (what, context, next) => next(what === 'three' ? new URL('../public/vendor/three/three.module.min.js', import.meta.url).href : what, context) })
const { LevelDraw } = await import('../public/mesh/leveldraw.js')

/** A closed ball of 20 mm, 2·n·(n − 1) triangles. */
function ball(n) {
  const at = (i, j) => {
    const u = ((i % n) / n) * 2 * Math.PI
    const v = (j / n) * Math.PI
    return j === 0 ? [0, 0, 20] : j === n ? [0, 0, -20] : [20 * Math.sin(v) * Math.cos(u), 20 * Math.sin(v) * Math.sin(u), 20 * Math.cos(v)]
  }
  const tris = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
    if (j > 0) tris.push(a, d, b)
    if (j < n - 1) tris.push(b, d, c)
  }
  return pickMesh(Float32Array.from(tris.flat()))
}
const mesh = ball(160)
const { boxes, levels } = makeLevels(mesh, { least: 1500, part: 1024 })
const corner = (c) => Array.from(mesh.positions.subarray(3 * c, 3 * c + 3))

test('each level has fewer triangles than the one before, the whole mesh first', () => {
  assert.equal(levels[0].cell, 0)
  assert.deepEqual(Array.from(levels[0].index).sort((a, b) => a - b), Array.from({ length: 3 * mesh.count }, (_, i) => i))
  assert.ok(levels.length >= 5, `${levels.length} levels`)
  for (let k = 1; k < levels.length; k++) {
    const [was, is] = [levels[k - 1], levels[k]]
    assert.ok(is.index.length <= 0.7 * was.index.length, `${was.index.length} to ${is.index.length}`)
    assert.ok(is.cell > was.cell)
    assert.equal(is.starts.at(-1), is.index.length / 3)
  }
  assert.ok(levels.at(-1).index.length / 3 <= 1500)
})

test('a level lies on the ball within its cells, facing out, and closed', () => {
  for (const { cell, index } of levels) {
    const sides = new Map()
    let volume = 0
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [corner(index[i]), corner(index[i + 1]), corner(index[i + 2])]
      const mid = a.map((v, k) => (v + b[k] + c[k]) / 3)
      assert.ok(Math.abs(Math.hypot(...mid) - 20) < Math.max(0.05, cell), `${Math.hypot(...mid)} at cells of ${cell}`)
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
      const at = [a, b, c].map(String)
      for (let k = 0; k < 3; k++) {
        const [p, q] = [at[k], at[(k + 1) % 3]]
        sides.set(`${p}|${q}`, (sides.get(`${p}|${q}`) ?? 0) + 1)
      }
    }
    assert.ok(Math.abs(volume / ((4 / 3) * Math.PI * 8000) - 1) < 0.08, `volume ${volume}`)
    // Every side has as many one way as the other: no crack.
    for (const [side, n] of sides) assert.equal(sides.get(side.split('|').reverse().join('|')), n, `cells of ${cell}`)
  }
})

test('the parts hold their triangles, and only those in sight are drawn', () => {
  const parts = boxes.length / 6
  for (const { index, starts } of levels) for (let p = 0; p < parts; p++) for (let i = 3 * starts[p]; i < 3 * starts[p + 1]; i++) {
    const v = corner(index[i])
    for (let a = 0; a < 3; a++) assert.ok(v[a] >= boxes[6 * p + a] && v[a] <= boxes[6 * p + 3 + a])
  }
  const all = partsSeen(boxes, [], [0, 0, 100])
  assert.deepEqual(runsOf(levels[2], all.seen), { runs: [[0, levels[2].index.length / 3]], count: levels[2].index.length / 3 })
  assert.equal(all.near, 80)
  // What lies above z = 10, the rest out of sight.
  const { seen } = partsSeen(boxes, [[0, 0, 1, -10]], [0, 0, 100])
  const { runs, count } = runsOf(levels[0], seen)
  assert.ok(count > 0 && count < 0.7 * mesh.count, `${count}`)
  const drawn = new Uint8Array(mesh.count)
  for (const [first, many] of runs) for (let i = first; i < first + many; i++) drawn[levels[0].index[3 * i] / 3] = 1
  for (let t = 0; t < mesh.count; t++) if (corner(3 * t)[2] > 10) assert.ok(drawn[t])
  assert.equal(partsSeen(boxes, [[0, 0, 1, -100]], [0, 0, 200]).near, Infinity)
})

test('the level: the coarsest that looks the same, a coarser one where the card needs it, and no to and fro', () => {
  const { seen } = partsSeen(boxes, [], [0, 0, 100])
  const n = (k) => levels[k].index.length / 3
  assert.equal(levelFor(levels, seen, { pixel: 0, most: Infinity }), 0)
  assert.equal(levelFor(levels, seen, { pixel: 1.01 * levels[2].cell, most: Infinity }), 2)
  assert.equal(levelFor(levels, seen, { pixel: 0, most: n(3) }), 3)
  assert.equal(levelFor(levels, seen, { pixel: 0, most: 1 }), levels.length - 1)
  assert.equal(levelFor(levels, seen, { pixel: 0, most: 0.9 * n(3) }), 4)
  assert.equal(levelFor(levels, seen, { pixel: 0, most: 0.9 * n(3), was: 3 }), 3)
  assert.equal(levelFor(levels, seen, { pixel: 0.9 * levels[2].cell, most: Infinity, was: 2 }), 2)
})

/** A card drawing so many triangles a millisecond, and what it is then asked to draw. */
function card(rate, whole, { base = 2, pictures = 400 } = {}) {
  const pace = new Pace()
  let ms = 0
  let drawn = whole
  const seen = []
  for (let i = 0; i < pictures; i++) {
    // The levels halve.
    drawn = whole
    while (drawn > pace.most) drawn /= 2
    ms = Math.max(1000 / 60, base + drawn / rate)
    pace.picture(ms, drawn)
    seen.push(drawn)
  }
  return { most: pace.most, ms, drawn, seen }
}

test('the pace: a fast card draws the whole mesh, a slow one as much as it can 30 times a second, and stays there', () => {
  assert.equal(card(1e6, 4e6).most, Infinity)
  const slow = card(20000, 4e6)
  assert.ok(slow.ms < 1000 / 30, `${slow.ms} ms`)
  assert.ok(slow.drawn >= 250_000, `${slow.drawn}`)
  assert.equal(new Set(slow.seen.slice(-200)).size, 1)
  // Slow for another reason, whatever is drawn: not brought down without end.
  const other = card(1e9, 4e6, { base: 60 })
  assert.ok(other.drawn >= 4e6 / 4, `${other.drawn}`)
})

test('the pace: what was too many while the card had something else to do is tried again', () => {
  const pace = new Pace()
  const at = { drawn: 4e6 }
  const run = (rate, pictures) => {
    for (let i = 0; i < pictures; i++) {
      at.drawn = 4e6
      while (at.drawn > pace.most) at.drawn /= 2
      pace.picture(Math.max(1000 / 60, 2 + at.drawn / rate), at.drawn)
    }
  }
  run(5000, 400)
  assert.ok(at.drawn <= 125_000, `${at.drawn}`)
  // A picture of the whole mesh, by the first that was too slow: 802 ms.
  assert.equal(Math.round(pace.takes(4e6)), 802)
  run(1e6, 1200)
  assert.equal(at.drawn, 4e6)
})

/** The mesh in a scene as the cleanup page has it, its pictures drawn by a card that takes so long (ms) for each of its triangles. */
async function shown(t, { perTriangle, whole = 4e6 }) {
  const doc = new EventTarget()
  globalThis.document = doc
  t.after(() => delete globalThis.document)
  let clock = 1000
  t.mock.method(performance, 'now', () => clock)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20)
  const obj = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
  const scene = new THREE.Scene()
  scene.add(obj)
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000)
  camera.position.set(0, 0, 100)
  const el = new EventTarget()
  let asked = 0
  // Told as a mesh of millions: the ball's own levels stand for its.
  const triangles = { count: whole, lit: 0, ask: async () => (asked++, { boxes, levels }) }
  const draw = new LevelDraw(obj, triangles, el)
  const picture = async ({ turn = false, height = 800 } = {}) => {
    if (turn) camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.01)
    camera.lookAt(0, 0, 0)
    const drew = draw.ready(camera, height, clock)
    const stand = obj.children[0]
    const what = stand?.visible ? stand.geometry.index.count / 3 : obj.layers.isEnabled(0) ? whole : 0
    clock += drew ? Math.max(1000 / 60, what * perTriangle) : 1000 / 60
    await null
    await null
    return drew ? what : 0
  }
  const turn = async (n) => {
    let last
    for (let i = 0; i < n; i++) last = await picture({ turn: true })
    return last
  }
  return { obj, draw, el, doc, triangles, picture, turn, asked: () => asked, wait: (ms) => (clock += ms) }
}
const of = (type, more = {}) => Object.assign(new Event(type), more)

test('drawn whole always by a fast card, with no levels made', async (t) => {
  const s = await shown(t, { perTriangle: 1e-6 })
  assert.equal(await s.turn(200), 4e6)
  assert.equal(await s.picture(), 4e6)
  assert.equal(s.asked(), 0)
  assert.equal(s.obj.children.length, 0)
  s.draw.drop()
})

test('drawn in levels by a slow card while the view moves, whole at rest, and again only where something changed', async (t) => {
  const s = await shown(t, { perTriangle: 1e-3 })
  const moving = await s.turn(60)
  // As many as it draws 30 times a second, not the ball's all.
  assert.ok(moving > 5000 && moving <= 33_000, `${moving}`)
  assert.equal(s.asked(), 1)
  const rest = async (n = 40) => {
    const got = []
    for (let i = 0; i < n; i++) got.push(await s.picture())
    return got.filter(Boolean)
  }
  // Levels until it is at rest, then the whole, once in so long.
  const first = await rest(40)
  assert.equal(first.at(-1), 4e6)
  assert.equal(first.filter((n) => n === 4e6).length, 1)
  assert.deepEqual(await rest(5), [])
  // What came by itself: a selection found, a marker put there, the mesh coloured otherwise.
  s.triangles.lit++
  assert.deepEqual(await rest(5), [4e6])
  const dot = new THREE.Object3D()
  s.obj.parent.add(dot)
  assert.deepEqual(await rest(5), [4e6])
  dot.visible = false
  assert.deepEqual(await rest(5), [4e6])
  s.obj.material = new THREE.MeshStandardMaterial()
  assert.deepEqual(await rest(5), [4e6])
  s.obj.geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(mesh.positions.length), 3, true))
  assert.deepEqual(await rest(5), [4e6])
  // A drag in the pane, a slider beside it, a canvas of another size: levels at once. The pointer only passing: nothing.
  s.el.dispatchEvent(of('pointermove', { buttons: 0 }))
  assert.deepEqual(await rest(3), [])
  for (const does of [() => s.el.dispatchEvent(of('pointermove', { buttons: 1 })), () => s.doc.dispatchEvent(of('input'))]) {
    does()
    const got = await s.picture()
    assert.ok(got > 0 && got < 4e6, `${got}`)
    await rest(40)
  }
  assert.ok((await s.picture({ height: 500 })) > 0)
  // Levels have the mesh's own corners and colours, and are not met by a ray.
  const stand = s.obj.children[0]
  assert.equal(stand.geometry.attributes, s.obj.geometry.attributes)
  const met = []
  stand.raycast(null, met)
  assert.equal(met.length, 0)
  // Not shown: nothing is held back.
  s.obj.visible = false
  assert.equal(s.draw.ready(new THREE.PerspectiveCamera(), 500, performance.now()), true)
  // Let go: the mesh as it was, its geometries told to go, the page no longer heard.
  let gone = 0
  stand.geometry.addEventListener('dispose', () => gone++)
  s.draw.drop()
  assert.equal(gone, 1)
  assert.equal(s.obj.children.length, 0)
  assert.ok(s.obj.layers.isEnabled(0))
})

test('a level reads a texture at its corners, in the look the mesh has it in', async (t) => {
  const s = await shown(t, { perTriangle: 1e-3 })
  s.obj.material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
  await s.turn(60)
  const stand = s.obj.children[0]
  const built = () => {
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }
    stand.material[0].onBeforeCompile(sh, null)
    return sh
  }
  const plain = built()
  assert.notEqual(stand.material[0], s.obj.material)
  assert.equal(plain.uniforms.uAtCorner.value, s.obj.material.map)
  assert.match(plain.vertexShader, /vAtCorner = textureLod\( uAtCorner, vMapUv, 0\.0 \)/)
  assert.match(plain.fragmentShader, /vec4 sampledDiffuseColor = vAtCorner;/)
  // The page's own reading of the picture, with its brightness, in the place of three's.
  s.obj.material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
  s.obj.material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 c = texture2D( map, vMapUv );\n  c.rgb *= uTone;\n  diffuseColor *= c;')
  }
  await s.turn(2)
  assert.match(built().fragmentShader, /vec4 c = vAtCorner;\n {2}c\.rgb \*= uTone;/)
  s.draw.drop()
})

test('levels that come after the mesh was let go are not put on it', async (t) => {
  const s = await shown(t, { perTriangle: 1e-4 })
  let come
  s.triangles.ask = () => new Promise((resolve) => (come = resolve))
  await s.turn(30)
  s.draw.drop()
  come({ boxes, levels })
  await new Promise((r) => setImmediate(r))
  assert.equal(s.obj.children.length, 0)
})
