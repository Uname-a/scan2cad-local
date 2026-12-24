// SPDX-License-Identifier: AGPL-3.0-only
// The drawing of a part (src/drawread.js, src/drawing.js; ROADMAP.md D8): parts made by the CAD kernel, read from
// their STEP, laid out on a sheet; each size once and right, no text over another, what was typed escaped.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { readDrawing } from '../src/drawread.js'
import { dxfOf, dxfText, pageOf, sheetOf, svgOf, writeDrawing } from '../src/drawing.js'
import { drawReadApart } from '../src/scanwork.js'

let k
let dir
before(async () => {
  const { OcctKernel } = await import('occt-wasm')
  k = await OcctKernel.init()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drawing-'))
})
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const box = (x0, y0, z0, x1, y1, z1) => k.translate(k.makeBox(x1 - x0, y1 - y0, z1 - z0), x0, y0, z0)
const drill = (x, y, r, z0 = -1, h = 40) => k.translate(k.makeCylinder(r, h), x, y, z0)
const less = (s, ...tools) => tools.reduce((a, b) => k.cut(a, b), s)
const stepOf = (name, shape) => {
  const f = path.join(dir, `${name}.step`)
  fs.writeFileSync(f, k.exportStep(shape))
  return f
}
/** The bench's plate (bench/parts.js), as its CAD: eight sizes. */
const plate = () => less(box(-40, -25, 0, 40, 25, 6), drill(32, 17, 3.3), drill(-32, 17, 3.3), drill(32, -17, 3.3), drill(-32, -17, 3.3), drill(0, 0, 10))
const result = (more = {}) => ({ name: 'Plate', tolerance: { T: 0.1 }, status: 'done', finished: '2026-12-24T10:00:00Z', ...more })
const texts = (sheet) => sheet.items.filter((i) => i.text).map((i) => i.text)

/** Texts over one another, over the frame's edge, or with a line of a size or a leader through them. */
function clashes(sheet) {
  const all = sheet.items.filter((i) => i.text)
  const out = []
  for (const [i, a] of all.entries()) {
    if (a.box[0] < 8 || a.box[1] < 8 || a.box[2] > sheet.w - 8 || a.box[3] > sheet.h - 8) out.push(`off: ${a.text}`)
    for (const b of all.slice(0, i)) if (a.box[0] < b.box[2] && b.box[0] < a.box[2] && a.box[1] < b.box[3] && b.box[1] < a.box[3]) out.push(`${a.text} / ${b.text}`)
    for (const { line } of sheet.items.filter((x) => ['SIZES', 'CENTRE'].includes(x.layer) && x.line)) {
      for (let t = 0; t <= 200; t++) {
        const [x, y] = [line[0] + ((line[2] - line[0]) * t) / 200, line[1] + ((line[3] - line[1]) * t) / 200]
        if (x > a.box[0] && x < a.box[2] && y > a.box[1] && y < a.box[3]) {
          out.push(`a line through ${a.text}`)
          break
        }
      }
    }
  }
  return out
}

test("the bench plate's drawing has its eight sizes, each once, on one sheet", async () => {
  const read = await readDrawing({ step: stepOf('plate', plate()) })
  assert.deepEqual([read.box.min, read.box.max], [[-40, -25, 0], [40, 25, 6]])
  assert.deepEqual(read.holes.map((h) => [h.d, h.at.length, h.through]).sort((a, b) => a[0] - b[0]), [[6.6, 4, true], [20, 1, true]])
  for (const [sizes, want, paper] of [
    ['mm', ['80', '50', '6', 'Ø20', '4 × Ø6.6, 64 × 34 apart'], [297, 210]],
    ['in', ['3.1496', '1.9685', '0.2362', 'Ø0.7874', '4 × Ø0.2598, 2.5197 × 1.3386 apart'], [279.4, 215.9]],
  ]) {
    const sheet = sheetOf(read, result(), { sizes })
    const said = sheet.items.filter((i) => i.text && i.layer === 'SIZES').map((i) => i.text)
    for (const w of want) assert.equal(said.filter((s) => s === w).length, 1, `${w} in ${said.join(' | ')}`)
    assert.deepEqual(clashes(sheet), [])
    assert.deepEqual([sheet.w, sheet.h], paper)
    assert.equal(pageOf(sheet).match(/<svg/g).length, 1)
  }
  assert.ok(texts(sheetOf(read, result())).some((s) => /^M6 clearance/.test(s)), 'the standard its holes match')
  assert.ok(!texts(sheetOf(read, result())).some((s) => /counterbore/.test(s)), 'a hole straight through is no counterbore')
})

test('a hole through the part is through however the part is turned, one with a skin left over it is not', async () => {
  const stub = less(k.fuse(k.makeCylinder(30, 8.05), k.makeCylinder(15, 20.05)), drill(0, 0, 8), drill(23, 0, 3.3, -1, 9.049))
  for (const [x, turn] of [[0, 0], [1, 0.4], [2, 1.1], [3, 2.7]]) {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const lean = { x: Math.sin(x), y: Math.cos(x), z: 0.3 }
    const about = { point: { x: 0, y: 0, z: 0 }, direction: lean }
    const moved = k.translate(k.rotate(stub, about, turn), 215, -45, 260)
    // The frame that takes it back (Rodrigues' formula, turned the other way).
    const l = Math.hypot(lean.x, lean.y, lean.z)
    const [u, v, w] = [lean.x / l, lean.y / l, lean.z / l]
    const R = [c + u * u * (1 - c), u * v * (1 - c) + w * s, u * w * (1 - c) - v * s, u * v * (1 - c) - w * s, c + v * v * (1 - c), v * w * (1 - c) + u * s, u * w * (1 - c) + v * s, v * w * (1 - c) - u * s, c + w * w * (1 - c)]
    const T = [0, 1, 2].map((i) => -(R[3 * i] * 215 + R[3 * i + 1] * -45 + R[3 * i + 2] * 260))
    const read = await readDrawing({ step: stepOf(`stub${x}`, moved), matrix: [R[0], R[1], R[2], T[0], R[3], R[4], R[5], T[1], R[6], R[7], R[8], T[2], 0, 0, 0, 1] })
    const bores = Object.fromEntries(read.holes.filter((h) => h.bore).map((h) => [h.d, h.through]))
    assert.deepEqual(bores, { 16: true, 6.6: false }, `turned ${turn}`)
  }
})

test('hidden edges are dashed, from the views they are hidden in, and none at an angle', async () => {
  const read = await readDrawing({ step: stepOf('blind', less(box(0, 0, 0, 40, 30, 20), drill(20, 15, 5, 12, 20))) })
  const upright = (v) => v.filter((e) => e.line && Math.abs(e.line[0] - e.line[2]) < 1e-6 && Math.abs(Math.abs(e.line[3] - e.line[1]) - 8) < 1e-6).length
  assert.equal(upright(read.views.front.hidden), 2, "the bore's two sides")
  assert.equal(upright(read.views.front.seen), 0)
  assert.equal(read.views.top.seen.filter((e) => e.circle).length, 1)
  assert.equal(read.views.iso.hidden.length, 0)
  const svg = svgOf(sheetOf(read, result()))
  assert.match(svg, /<g id="HIDDEN"[^>]*stroke-dasharray/)
  assert.deepEqual(read.holes.map((h) => [h.d, h.through, h.depth]), [[10, false, 8]])
  assert.ok(texts(sheetOf(read, result())).includes('8 deep'))
})

test('holes on a circle are said as "6 × Ø6.6 on Ø80"; a stepped hole has the depth of its wide end; rounds are counted', async () => {
  const six = [0, 1, 2, 3, 4, 5].map((i) => drill(40 * Math.cos((i * Math.PI) / 3), 40 * Math.sin((i * Math.PI) / 3), 3.3))
  const disc = await readDrawing({ step: stepOf('disc', less(k.makeCylinder(50, 10), ...six, drill(0, 0, 4), drill(0, 0, 8, 6))) })
  const sheet = sheetOf(disc, result())
  const said = texts(sheet)
  assert.ok(said.includes('6 × Ø6.6 on Ø80'), said.join(' | '))
  const wide = said.indexOf('Ø16')
  assert.equal(said[wide + 1], '4 deep')
  assert.equal(said[said.indexOf('Ø8') + 1], 'through')
  assert.deepEqual(clashes(sheet), [])
  assert.deepEqual([said.filter((s) => /100/.test(s)), said.filter((s) => /^10( |$)/.test(s))], [['Ø100'], ['10']], "a round part's diameter and length, each once")
  assert.ok(sheet.items.some((i) => i.layer === 'CENTRE' && i.circle), 'the circle they lie on')

  let block = k.makeBox(40, 30, 10)
  const upright = k.getSubShapes(block, 'edge').filter((e) => {
    const b = k.getBoundingBox(e, false)
    return b.zmax - b.zmin > 9
  })
  block = k.fillet(block, upright, 4)
  const rounded = await readDrawing({ step: stepOf('rounded', block) })
  assert.deepEqual(rounded.rounds.map((x) => [x.r, x.count]), [[4, 4]])
  assert.deepEqual(rounded.holes, [], 'a corner round is no peg')
  assert.ok(texts(sheetOf(rounded, result())).includes('4 × R4'))
})

test('a size the scan hardly saw has a *, and the sheet says what it is', async () => {
  const step = stepOf('unseen', plate())
  // Readings on the top and the small holes; none seen on the underside, nor in the bore.
  const at = []
  for (let x = -39; x <= 39; x += 2) for (let y = -24; y <= 24; y += 2) if (Math.hypot(x, y) > 11) at.push([x, y, 6, 0.01], [x, y, 0, NaN])
  for (let a = 0; a < 40; a++) for (const z of [1, 3, 5]) at.push([10 * Math.cos(a), 10 * Math.sin(a), z, NaN], ...[[32, 17], [-32, 17], [32, -17], [-32, -17]].map(([x, y]) => [x + 3.3 * Math.cos(a), y + 3.3 * Math.sin(a), z, 0.02]))
  const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${at.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`
  const body = Buffer.alloc(17 * at.length)
  at.forEach(([x, y, z, d], i) => {
    ;[x, y, z, Number.isNaN(d) ? 0 : d].forEach((v, j) => body.writeFloatLE(v, 17 * i + 4 * j))
    body[17 * i + 16] = Number.isNaN(d) ? 0 : 1
  })
  const readings = path.join(dir, 'readings.ply')
  fs.writeFileSync(readings, Buffer.concat([Buffer.from(head, 'latin1'), body]))
  const read = await readDrawing({ step, readings })
  assert.deepEqual(read.box.inferred, [false, false, true])
  const said = texts(sheetOf(read, result()))
  for (const s of ['6 *', 'Ø20 *', '80', '4 × Ø6.6, 64 × 34 apart']) assert.ok(said.includes(s), `${s} in ${said.join(' | ')}`)
  assert.ok(said.some((s) => s.includes('inferred, not measured')))
  assert.ok(!texts(sheetOf(await readDrawing({ step }), result())).some((s) => s.includes('*')), 'none marked where there are no readings to tell by')
})

test('no text lies over another, however many sizes there are, however odd the part', async () => {
  const many = Array.from({ length: 14 }, (_, i) => drill(8 + 12 * (i % 7), 10 + 25 * Math.floor(i / 7), 1.5 + 0.2 * i))
  const across = k.translate(k.rotate(k.makeCylinder(3, 60), { point: { x: 0, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } }, Math.PI / 5), 45, 60, -20)
  const parts = {
    many: less(box(0, 0, 0, 90, 45, 12), ...many),
    slanted: less(box(0, 0, 0, 90, 60, 30), across),
    long: less(box(0, 0, 0, 1500, 20, 8), drill(20, 10, 4), drill(1480, 10, 4)),
    tall: less(box(0, 0, 0, 15, 12, 400), drill(7, 6, 2, -1, 500)),
    tiny: less(box(0, 0, 0, 1.2, 0.8, 0.3), drill(0.6, 0.4, 0.15)),
    wire: box(0, 0, 0, 300, 0.4, 0.4),
  }
  for (const [name, shape] of Object.entries(parts)) {
    const read = await readDrawing({ step: stepOf(name, shape) })
    for (const sizes of ['mm', 'in']) {
      const sheet = sheetOf(read, result({ name: `${name} with a name much longer than the room its title has on the sheet`, fields: { project: 'P'.repeat(120), partNumber: 'P-1', revision: 'C', serial: '0012', inspector: 'An inspector', customer: 'A customer of a long name, and Sons, of some town', material: 'S355', process: 'milled', description: 'd '.repeat(200), note: 'n'.repeat(900) } }), { sizes })
      assert.deepEqual(clashes(sheet), [], `${name}, ${sizes}`)
      const across1 = sheet.items.filter((i) => i.line || i.points).flatMap((i) => i.points ?? [i.line.slice(0, 2), i.line.slice(2)])
      assert.ok(across1.every(([x, y]) => x >= 7.9 && y >= 7.9 && x <= sheet.w - 7.9 && y <= sheet.h - 7.9), `${name}, ${sizes}: on the sheet`)
    }
    if (name === 'many') {
      // No leader crosses another.
      const leaders = sheetOf(read, result()).items.filter((i) => i.layer === 'SIZES' && i.line && i.line[0] !== i.line[2] && i.line[1] !== i.line[3]).map((i) => i.line)
      assert.ok(leaders.length >= 6)
      const side = (p, q) => (p[2] - p[0]) * (q[1] - p[1]) - (p[3] - p[1]) * (q[0] - p[0])
      const cross = (a, b) => side(a, b) * side(a, b.slice(2)) < 0 && side(b, a) * side(b, a.slice(2)) < 0
      for (const [i, a] of leaders.entries()) for (const b of leaders.slice(0, i)) assert.ok(!cross(a, b), `${a} crosses ${b}`)
      // Each of the fourteen said once, beside its view or in the notes.
      const all = texts(sheetOf(read, result())).join('\n')
      for (const h of read.holes) assert.equal(all.split(new RegExp(`Ø${String(h.d).replace('.', '\\.')}(?![\\d.])`)).length - 1, 1, `Ø${h.d}`)
    }
    if (name === 'slanted') assert.ok(texts(sheetOf(read, result())).some((s) => /Ø6, .*at an angle/.test(s)))
  }
})

test('what a person typed is text, in the page and in the DXF', async () => {
  const read = await readDrawing({ step: stepOf('typed', box(0, 0, 0, 40, 30, 10)) })
  const evil = '<script>x</script>&"\'\r\n0\r\nLINE\r\n8\r\n%%c %%% Ø ™'
  const sheet = sheetOf(read, result({ name: evil, fields: { partNumber: evil, customer: evil, note: evil } }), { company: evil })
  const page = pageOf(sheet)
  assert.ok(!page.includes('<script'))
  assert.ok(page.includes('&lt;script&gt;'))
  const lines = dxfOf(sheet).split('\r\n')
  // Codes and values take turns to the end: nothing typed broke the order.
  assert.equal(lines.length % 2, 1)
  for (let i = 0; i + 1 < lines.length; i += 2) assert.match(lines[i], /^\d+$/)
  assert.deepEqual(lines.slice(-3), ['0', 'EOF', ''])
  assert.ok([...lines.join('\n')].every((c) => c.charCodeAt(0) < 127))
  assert.equal(dxfText('Ø5 ±0.1 90° × 2'), '%%c5 %%p0.1 90%%d x 2')
  assert.equal(dxfText('50%%c %Ø ™\n0'), '50% %c % %%c \\U+2122 0')
})

test('the DXF is at true size, in the units shown', async () => {
  const read = await readDrawing({ step: stepOf('true', plate()) })
  for (const [sizes, unit, wide, r] of [['mm', '4', 80, 10], ['in', '1', 80 / 25.4, 10 / 25.4]]) {
    const sheet = sheetOf(read, result(), { sizes })
    const l = dxfOf(sheet).split('\r\n')
    assert.equal(l[l.indexOf('$INSUNITS') + 2], unit)
    const got = { LINE: [], CIRCLE: [] }
    for (let i = 0; i + 1 < l.length; i += 2) {
      if (l[i] !== '0' || !got[l[i + 1]]) continue
      const e = {}
      for (let j = i + 2; l[j] !== '0'; j += 2) e[l[j]] = l[j + 1]
      if (e[8] === 'OUTLINE') got[l[i + 1]].push(e)
    }
    assert.ok(got.LINE.some((e) => Math.abs(Math.abs(e[11] - e[10]) - wide) < 1e-4), 'the length')
    assert.ok(got.CIRCLE.some((e) => Math.abs(e[40] - r) < 1e-4), 'the bore')
  }
})

test("written beside the part, off the service's thread, in the run's axes where the files are in the scan's", async () => {
  const [out, log] = [path.join(dir, 'out'), []]
  fs.mkdirSync(out)
  // Turned a quarter about z and moved: the frame takes it back (scanframe.js).
  const moved = k.translate(k.rotate(plate(), { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } }, Math.PI / 2), 100, 0, 50)
  fs.writeFileSync(path.join(out, 'p.step'), k.exportStep(moved))
  const r = result({ step: { file: 'p.step' }, exportFrame: 'scan', frame: { rotation: [0, 1, 0, -1, 0, 0, 0, 0, 1], translation: [0, 100, -50] } })
  const args = { result: r, dir, outDir: out, base: 'p', brand: null, log: (m) => log.push(m) }
  const got = await writeDrawing({ ...args, printPdf: async (f) => Buffer.from(`%PDF ${fs.readFileSync(f, 'utf8').includes('>80</text>')}`) })
  assert.deepEqual(got, { file: 'p_drawing.pdf', pdf: true, dxf: 'p_drawing.dxf', scale: got.scale }, log.join('\n'))
  assert.equal(fs.readFileSync(path.join(out, 'p_drawing.pdf'), 'utf8'), '%PDF true')
  assert.deepEqual(fs.readdirSync(out).sort(), ['p.step', 'p_drawing.dxf', 'p_drawing.pdf'])
  // Not printed: kept as a page, and the PDF of before is gone.
  assert.equal((await writeDrawing({ ...args, printPdf: async () => { throw new Error('no browser') } })).file, 'p_drawing.html')
  assert.ok(!fs.existsSync(path.join(out, 'p_drawing.pdf')))
  // A check of a CAD part has none; nor a STEP that cannot be read, or not in time: said in the log, the run goes on.
  assert.equal(await writeDrawing({ ...args, result: { ...r, inspect: {} } }), null)
  log.length = 0
  assert.equal(await writeDrawing({ ...args, read: (a, { signal }) => new Promise((_, no) => { const t = setInterval(() => {}, 50); signal.addEventListener('abort', () => { clearInterval(t); no(new Error('stopped')) }) }), limitMs: 20 }), null)
  fs.writeFileSync(path.join(out, 'p.step'), 'no STEP')
  assert.equal(await writeDrawing(args), null)
  assert.equal(log.length, 2)
  assert.deepEqual(fs.readdirSync(out), ['p.step'], 'no drawing of a part before left beside it')
  await assert.rejects(drawReadApart({ step: path.join(out, 'none.step') }))
})
