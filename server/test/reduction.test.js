// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan reduced to a share of T, before the alignment, and judged by what
// the reduction measured, not by a second noise reading (AUDIT O2, O4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describeReduction, largeScanNote, reduceTolerance, LARGE_SCAN } from '../src/reduction.js'
import { runPipeline } from '../src/pipeline.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-red-'))

test('the reduction holds a third of T', () => {
  assert.equal(reduceTolerance(0.1), 0.033)
  assert.equal(reduceTolerance(0.2), 0.067)
  assert.equal(reduceTolerance(0.18), 0.06)
  assert.equal(reduceTolerance(0.01), 0.005, 'never under 5 µm')
  assert.equal(reduceTolerance(0), null)
  assert.equal(reduceTolerance(undefined), null)
})

// What mesh_reduce answered on the gear, asked for 400 000 triangles and no tolerance.
const gear = { triangles: 42898, fromTriangles: 500000, tolerance: 0.05, maxTriangles: 400000, held: true, capped: false, p999: 0.048192, rms: 0.014227, backP999: 0.044204 }

test("a reduction held within half of T is said in the preparation, with what it measured, and not warned of", () => {
  const { step, warning } = describeReduction(gear, { fromTriangles: 500000, T: 0.1, maxTriangles: 400000 })
  assert.equal(warning, null)
  assert.match(step.step, /reduced 500,000 → 42,898 triangles, held to ±0\.05 mm/)
  assert.equal(step.held, true)
  assert.equal(step.p999, 0.048)
  assert.equal(step.rms, 0.014)
  assert.match(step.note, /99\.9 % of the scan within 0\.048 mm/)
})

test('a reduction that moved the scan by over half of T is warned of; capped, with what to do', () => {
  const strayed = { ...gear, triangles: 400000, fromTriangles: 6100000, tolerance: 0.025, held: false, capped: true, p999: 0.071, backP999: 0.04 }
  const { step, warning } = describeReduction(strayed, { fromTriangles: 6100000, T: 0.1, maxTriangles: 400000 })
  assert.equal(step.capped, true)
  assert.equal(step.held, false)
  assert.match(warning, /moved 0\.1 % of the scan more than 0\.071 mm, over half the ±0\.1 mm/)
  assert.match(warning, /Raise the limit/)
  // The way back out of the scan counts too.
  assert.match(describeReduction({ ...gear, p999: 0.01, backP999: 0.3 }, { T: 0.2, maxTriangles: 400000 }).warning, /more than 0\.3 mm/)
  // Unmeasured: said, never warned of.
  const bare = describeReduction({}, { fromTriangles: 900000, T: 0.1, maxTriangles: 400000 })
  assert.equal(bare.warning, null)
  assert.match(bare.step.step, /900,000 → ≤ 400,000/)
})

test('a scan over three million triangles is said before it is prepared', () => {
  assert.equal(largeScanNote(LARGE_SCAN), null)
  assert.equal(largeScanNote(undefined), null)
  assert.match(largeScanNote(6_100_000), /6\.1 million triangles/)
})

/** An engine that answers the preparation, then stops the run when it asks for the session's state after it. */
function preparingEngine(seen, reduced) {
  const json = (j) => ({ json: j })
  return {
    ensurePage: async () => {},
    call: async (tool, args) => {
      seen.push({ tool, args })
      if (tool === 'session_reset' || tool === 'export_cloud' || tool === 'mesh_apply_reduced' || tool === 'mesh_use_edited') return json({})
      if (tool === 'scan_open') return json({ scan: { triangles: 3_400_000, size: 317 } })
      if (tool === 'scan_qa') return json({ noise: { median: 0.007, p90: 0.02 } })
      if (tool === 'mesh_inspect') return json({ islands: { islands: 0 }, holes: { holes: 0 } })
      if (tool === 'mesh_reduce') return json({ reduced })
      if (tool === 'align_auto') return json({ note: 'planes', square: { largest: { tiltDeg: 0.1 } } })
      throw Object.assign(new Error('stop here'), { code: 'cancelled' })
    },
  }
}

async function prepare(name, reduced, pipeline = {}) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'input', 'part.stl'), Buffer.alloc(84))
  const seen = []
  const settings = { get: () => ({ pipeline: { maxTriangles: 400000, removeMarkers: false, fillHolesUnderMm: 0, ...pipeline } }) }
  const logs = []
  await assert.rejects(runPipeline({ id: name, name: 'part', dir }, { engine: preparingEngine(seen, reduced), settings, log: (m) => logs.push(m), stage: () => {} }), /stop here/)
  return { seen, logs, tools: seen.map((s) => s.tool) }
}

test('the scan is reduced to a third of T after the repairs and before the alignment, and its noise is not read again', async () => {
  const { seen, tools, logs } = await prepare('order', { ...gear, fromTriangles: 3_400_000, tolerance: 0.033 })
  const reduce = seen.find((s) => s.tool === 'mesh_reduce')
  assert.deepEqual(reduce.args, { maxTriangles: 400000, tolerance: 0.033 }, 'T is 0.1 (3 σ of 0.007, at least 0.1): a third of it')
  assert.ok(tools.indexOf('mesh_reduce') < tools.indexOf('align_auto'), tools.join(' '))
  assert.ok(tools.indexOf('mesh_inspect') < tools.indexOf('mesh_reduce'), 'inspected on the scan as scanned')
  assert.equal(tools.filter((t) => t === 'scan_qa').length, 1, 'one noise reading, on the scan as scanned')
  assert.ok(logs.some((l) => /3\.4 million triangles/.test(l)), 'a scan this large is said')
  assert.ok(logs.some((l) => /reduced 3,400,000 → 42,898 triangles, held to ±0\.033 mm/.test(l)), logs.join('\n'))
})

test("a given tolerance sets the reduction's; a scan under the limit is not reduced", async () => {
  const given = await prepare('given', gear, { defaultTolerance: 0.2 })
  assert.equal(given.seen.find((s) => s.tool === 'mesh_reduce').args.tolerance, 0.067)
  const small = await prepare('small', gear, { maxTriangles: 5_000_000 })
  assert.ok(!small.tools.includes('mesh_reduce'))
  assert.ok(small.tools.includes('align_auto'))
})
