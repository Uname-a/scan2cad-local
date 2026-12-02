// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { piecePoints, chainPolygons, signedDistances, sectionSvg, sectionDxf, deviationColour, cutSections, cutterSection, cutterDxf, chainArea } from '../src/sections.js'

// A plate's section: a 40 × 20 rectangle with a Ø6 hole.
const part = [
  { closed: true, pieces: [{ kind: 'line', a: [-20, -10], b: [20, -10] }, { kind: 'line', a: [20, -10], b: [20, 10] }, { kind: 'line', a: [20, 10], b: [-20, 10] }, { kind: 'line', a: [-20, 10], b: [-20, -10] }] },
  { closed: true, pieces: [{ kind: 'circle', center: [5, 0], radius: 3 }] },
]

test('pieces as points: lines by their ends, circles and arcs round', () => {
  assert.deepEqual(piecePoints(part[0].pieces[0]), [[-20, -10], [20, -10]])
  const c = piecePoints(part[1].pieces[0])
  assert.ok(c.length >= 36)
  assert.ok(c.every(([x, y]) => Math.abs(Math.hypot(x - 5, y) - 3) < 1e-9))
  const arc = piecePoints({ kind: 'arc', center: [0, 0], radius: 2, start: 0, sweep: Math.PI / 2 })
  assert.deepEqual(arc[0].map((x) => Number(x.toFixed(9))), [2, 0])
  assert.deepEqual(arc.at(-1).map((x) => Number(x.toFixed(9))), [0, 2])
})

test('a scan point\'s signed distance: outside the part plus, inside minus, in the hole outside', () => {
  const d = signedDistances([[0, 10.2], [0, 9.9], [5, 0], [25, 0], [5, 2.5]], chainPolygons(part))
  assert.ok(Math.abs(d[0] - 0.2) < 1e-6)
  assert.ok(Math.abs(d[1] + 0.1) < 1e-6)
  assert.ok(d[2] > 2.9) // the hole's middle: outside the material, 3 from its wall
  assert.ok(Math.abs(d[3] - 5) < 1e-6)
  assert.ok(d[4] > 0 && d[4] < 0.6)
})

test('deviation colours: blue extra, green within, red missing', () => {
  assert.equal(deviationColour(-1, 0.1), 'rgb(0,0,255)')
  assert.equal(deviationColour(0, 0.1), 'rgb(0,255,0)')
  assert.equal(deviationColour(5, 0.1), 'rgb(255,0,0)')
})

const section = { plane: 'XY', level: 50, offset: 3, frame: {}, part, scan: [[0, 10.02, 0.02], [0, 10.3, 0.3], [0, -9.7, -0.3]], stats: { points: 3, withinT: 33.3, max: 0.3, T: 0.1 } }

test('a section pictured: the outline and the scan points in their colours', () => {
  const svg = sectionSvg(section)
  assert.match(svg, /^<svg /)
  assert.equal((svg.match(/<circle /g) ?? []).length, 3)
  assert.equal((svg.match(/<polyline /g) ?? []).length, 2)
  assert.match(svg, /rgb\(255,0,0\)/)
  assert.match(svg, /rgb\(0,0,255\)/)
  assert.match(svg, /within ±0.1 mm: 33.3 %/)
})

test('a section as a DXF: lines and a circle on PART, coloured points on SCAN', () => {
  const dxf = sectionDxf(section)
  const ents = dxf.split('\r\n')
  const count = (type) => ents.filter((l, i) => l === type && ents[i - 1] === '0').length
  assert.equal(count('LINE'), 4)
  assert.equal(count('CIRCLE'), 1)
  assert.equal(count('POINT'), 3)
  assert.ok(dxf.endsWith('EOF\r\n'))
  // Colours by band: green within ±T, red outside, blue inside.
  const colours = []
  for (let i = 0; i < ents.length; i++) if (ents[i] === 'POINT' && ents[i - 1] === '0') colours.push(ents[i + 3] === '62' ? ents[i + 4] : null)
  assert.deepEqual(colours, ['3', '1', '5'])
  // An arc runs counter-clockwise in DXF, whichever way it was swept.
  const arc = sectionDxf({ ...section, scan: [], part: [{ closed: false, pieces: [{ kind: 'arc', center: [0, 0], radius: 1, start: Math.PI / 2, sweep: -Math.PI / 2 }] }] }).split('\r\n')
  const i = arc.indexOf('ARC')
  assert.equal(Number(arc[arc.indexOf('50', i) + 1]), 0)
  assert.equal(Number(arc[arc.indexOf('51', i) + 1]), 90)
})

test('the sections cut from the engine\'s answers: nine planes, scan points in the plane\'s axes', async () => {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push(tool)
    if (tool === 'reverse_body_section') return { json: { plane: { origin: [0, 0, args.offsets[0]], basisU: [1, 0, 0], basisV: [0, 1, 0] }, levels: [{ origin: [0, 0, args.offsets[0]], chains: part }] } }
    if (tool === 'section_cut') return { json: { section: { id: 7 } } }
    if (tool === 'section_get') return { json: { chains: [{ world: [[0, 10.05, 3], [0, -10.05, 3]] }] } }
    return null
  }
  const out = await cutSections({ tryCall, bounds: { min: [-20, -10, 0], max: [20, 10, 6] }, T: 0.1 })
  assert.equal(out.length, 9)
  const mid = out.find((s) => s.plane === 'XY' && s.level === 50)
  assert.equal(mid.offset, 3)
  assert.deepEqual(mid.scan.map((p) => p.slice(0, 2)), [[0, 10.05], [0, -10.05]])
  assert.equal(mid.stats.withinT, 100)
})

test('a cut of the part that times out stops the sections: one wait, not nine (the moulded cap, 1 Dec)', async () => {
  const asked = []
  const logs = []
  const tryCall = async (name, args, opts = {}) => {
    asked.push(name)
    if (name === 'reverse_body_section') {
      opts.refused?.(Object.assign(new Error('The Banana Scan page did not answer within 240 s'), { code: 'timeout' }))
      return null
    }
    return null
  }
  const out = await cutSections({ tryCall, bounds: { min: [-20, -10, 0], max: [20, 10, 6] }, T: 0.1, log: (m) => logs.push(m) })
  assert.deepEqual(out, [])
  assert.deepEqual(asked, ['reverse_body_section'])
  assert.match(logs.join('\n'), /the rest are left out/)
})

test('a piece moved from the engine\'s sheet to the view\'s axes: a mirrored sheet turns an arc\'s way round', async () => {
  const { sheetToView } = await import('../src/sections.js')
  // The engine's sheet for XZ: u along z, v along x, its origin at y = 3; the view: x across, z up.
  const move = sheetToView({ origin: [0, 3, 0], u: [0, 0, 1], v: [1, 0, 0] }, { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] })
  assert.deepEqual(move({ kind: 'line', a: [2, 5], b: [4, 5] }).a, [5, 2])
  // An arc from +z sweeping a quarter turn to +x (counter-clockwise on the engine's sheet).
  const arc = move({ kind: 'arc', center: [0, 0], radius: 1, start: 0, sweep: Math.PI / 2 })
  const ends = piecePoints(arc)
  assert.deepEqual(ends[0].map((x) => Number(x.toFixed(9))), [0, 1]) // +z in the view
  assert.deepEqual(ends.at(-1).map((x) => Number(x.toFixed(9)) + 0), [1, 0]) // +x in the view (+ 0: a hair below zero reads −0)
})

// A 40 × 20 plate with a Ø6 hole, cut across Z: the outline to cut from sheet (ROADMAP D4).
const plate = (level, w = 40) => ({
  plane: 'XY',
  level,
  part: [
    { closed: true, pieces: [{ kind: 'line', a: [0, 0], b: [w, 0] }, { kind: 'line', a: [w, 0], b: [w, 20] }, { kind: 'line', a: [w, 20], b: [0, 20] }, { kind: 'line', a: [0, 20], b: [0, 0] }] },
    { closed: true, pieces: [{ kind: 'circle', center: [10, 10], radius: 3 }] },
  ],
})

test('the outline to cut: the section across the thinnest way, outline and openings on their layers', () => {
  const bounds = { min: [0, 0, 0], max: [40, 20, 3] }
  const cs = cutterSection([plate(25), plate(50), plate(75), { plane: 'XZ', level: 50, part: [] }], bounds)
  assert.equal(cs.plane, 'XY')
  assert.equal(cs.thickness, 3)
  assert.equal(cs.flat, true)
  const made = cutterDxf(cs.section)
  assert.equal(made.openings, 1)
  assert.equal(made.outlineArea, 800)
  assert.match(made.dxf, /LINE\r\n8\r\nOUTLINE/)
  assert.match(made.dxf, /CIRCLE\r\n8\r\nOPENINGS/)
  assert.doesNotMatch(made.dxf, /POINT/)
  // An outline that changes through the part is said: not a profile cut straight through.
  assert.equal(cutterSection([plate(25, 40), plate(50), plate(75, 30)], bounds).flat, false)
  assert.equal(cutterSection([], bounds), null)
  assert.ok(Math.abs(chainArea(plate(50).part[1]) - Math.PI * 9) < 0.05) // an 87-sided polygon round the circle
})

test('a small round drawn close to its arc: no chord more than CHORD_SAG inside it (AUDIT-2026-11-30 V12)', async () => {
  const { CHORD_SAG } = await import('../src/sections.js')
  // By the coarser of 1° and 0.5 mm an R1 circle was 13 chords, 0.029 mm inside it at their middles; an R3 one 0.010 mm.
  for (const radius of [0.5, 1, 3, 40, 400]) {
    for (const sweep of [Math.PI / 2, 2 * Math.PI]) {
      const pts = piecePoints({ kind: 'arc', center: [0, 0], radius, start: 0.2, sweep })
      for (let i = 1; i < pts.length; i++) {
        const m = [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2]
        assert.ok(radius - Math.hypot(...m) <= CHORD_SAG + 1e-9, `R${radius}: a chord ${radius - Math.hypot(...m)} mm inside`)
      }
      assert.ok(pts.length <= 4097)
    }
  }
  // A scan point on an R1 round, where the 13 chords strayed most, reads on it, not 0.029 mm off.
  const round = [{ closed: true, pieces: [{ kind: 'circle', center: [0, 0], radius: 1 }] }]
  const d = signedDistances([[Math.cos(Math.PI / 13), Math.sin(Math.PI / 13)]], chainPolygons(round))
  assert.ok(Math.abs(d[0]) <= CHORD_SAG, `${d[0]} mm`)
})

test('a section of open chains alone has no outline to cut: none, never "-1 openings" (AUDIT-2026-11-30 V12)', () => {
  const open = (level) => ({ plane: 'XY', level, part: [{ closed: false, pieces: [{ kind: 'line', a: [0, 0], b: [40, 0] }] }] })
  const bounds = { min: [0, 0, 0], max: [40, 20, 3] }
  assert.equal(cutterSection([open(25), open(50), open(75)], bounds), null)
  // Even handed one, the DXF says no openings.
  assert.equal(cutterDxf(open(50)).openings, 0)
})
