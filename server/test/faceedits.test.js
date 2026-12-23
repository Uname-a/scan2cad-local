// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Faces deleted or combined by hand (faceedits.js): what the page sends checked, the faces found again on the body,
// the engine's Delete face asked for, and each refusal said with the part left as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT_S, checkFaceEdit, connected, faceEditWord, findFace, makeFaceEdit, sizeNow } from '../src/faceedits.js'
import { planEdits } from '../src/model.js'

/** A bar's top in three strips (0, 1, 2), its underside (3): 1 is the largest strip. */
const plane = (index, area, x, z = 5, nz = 1) => ({ index, kind: 'plane', area, centroid: [x, 0, z], normal: [0, 0, nz] })
const LIST = [plane(0, 50, -10), plane(1, 100, 0), plane(2, 50, 10), plane(3, 200, 0, 4.98, -1)]
const EDGES = [{ faces: [0, 1] }, { faces: [1, 2] }, { faces: [3] }]
const pick = (i, more = {}) => ({ kind: LIST[i].kind, area: LIST[i].area, at: LIST[i].centroid, way: LIST[i].normal, ...more })
const edit = (op, list, whole = false) => ({ ...checkFaceEdit({ op, whole, faces: list.map((i) => pick(i)) }), name: 'F' })

/** An engine standing in: what a body reads after the edit, how the feature came out; calls kept. */
function engine({ after = [plane(0, 200, 0)], status = 'ok', add = null } = {}) {
  const calls = []
  let made = false
  const call = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_body_describe') return { json: { bodies: [{ faceList: made ? after : LIST, edgeList: EDGES }] } }
    if (tool === 'reverse_feature_add') {
      if (add) return add()
      made = true
      return { json: { status } }
    }
    return { json: {} }
  }
  return { call, calls, names: () => calls.map(([t]) => t) }
}

test('what the page sends is checked', () => {
  assert.equal(typeof checkFaceEdit({ op: 'paint', faces: [pick(0)] }), 'string')
  assert.equal(typeof checkFaceEdit({ op: 'delete', faces: [] }), 'string')
  assert.equal(typeof checkFaceEdit({ op: 'combine', faces: [pick(0)] }), 'string')
  assert.equal(typeof checkFaceEdit({ op: 'delete', faces: [{ kind: 'plane', at: [0, 'x', 0], way: [0, 0, 1], area: 3 }] }), 'string')
  assert.equal(typeof checkFaceEdit({ op: 'delete', faces: Array.from({ length: 201 }, () => pick(0)) }), 'string')
  const ok = checkFaceEdit({ op: 'delete', whole: true, faces: [pick(0, { more: 1 })] })
  assert.deepEqual(ok, { op: 'delete', whole: true, faces: [pick(0)] })
  // The rest of a hole is taken by a deletion only.
  assert.equal(checkFaceEdit({ op: 'combine', whole: true, faces: [pick(0), pick(1)] }).whole, false)
  assert.deepEqual([faceEditWord(ok), faceEditWord(edit('combine', [0, 1]))], ['Delete 1 face', 'Combine 2 faces'])
})

test('the edits of a tree take them, each named apart', () => {
  const e = { type: 'faces', op: 'delete', faces: [pick(0)] }
  const plan = planEdits({ features: [], parameters: [] }, [e, e])
  const names = plan.adds.map((a) => a.name)
  assert.equal(names.length, 2)
  assert.notEqual(names[0], names[1])
  assert.throws(() => planEdits({ features: [], parameters: [] }, [{ type: 'faces', op: 'delete', faces: [] }]), /Pick the faces/)
})

test('a face is found by its kind, place, size and way, not by its number; a thin wall’s two sides are told apart', () => {
  assert.equal(findFace(LIST, pick(1, { area: 101, at: [0.05, 0, 5] })), 1)
  assert.equal(findFace(LIST, pick(3)), 3)
  assert.equal(findFace(LIST, pick(1, { kind: 'cylinder' })), null)
  assert.equal(findFace(LIST, pick(1, { at: [0, 6, 5] })), null)
  assert.equal(findFace(LIST, pick(1), new Set([1])), null)
})

test('touching faces, and the size of the one kept', () => {
  assert.equal(connected([0, 1, 2], EDGES), true)
  assert.equal(connected([0, 2], EDGES), false)
  assert.equal(sizeNow([plane(0, 200, 5)], LIST[1]), 200)
  assert.equal(sizeNow([plane(0, 200, 5, 7)], LIST[1]), 0)
})

test('faces deleted: the engine’s Delete face, held to a time', async () => {
  const { call, calls } = engine({ after: LIST.slice(1) })
  assert.equal(await makeFaceEdit(call, edit('delete', [0], true), ['Body']), 'deleted 1 face')
  const [, args] = calls.find(([t]) => t === 'reverse_feature_add')
  assert.deepEqual(args.feature, { kind: 'deleteFace', name: 'F', body: 'Body', faces: [0], whole: true })
  assert.equal(args.limit, LIMIT_S)
})

test('faces combined: all but the largest taken off, and it runs on over them', async () => {
  const { call, calls } = engine()
  assert.equal(await makeFaceEdit(call, edit('combine', [0, 1, 2]), ['Body']), 'combined 3 faces into one')
  assert.deepEqual(calls.find(([t]) => t === 'reverse_feature_add')[1].feature.faces, [0, 2])
})

test('refused with the reason, and the feature taken off again', async () => {
  const apart = engine()
  await assert.rejects(makeFaceEdit(apart.call, edit('combine', [0, 2]), ['Body']), /do not all touch/)
  assert.ok(!apart.names().includes('reverse_feature_add'))

  const open = engine({ status: 'failed' })
  await assert.rejects(makeFaceEdit(open.call, edit('delete', [0]), ['Body']), /do not run on to close the gap/)
  assert.equal(open.names().at(-1), 'reverse_feature_remove')

  const others = engine({ after: [plane(0, 100, 0)] })
  await assert.rejects(makeFaceEdit(others.call, edit('combine', [0, 1, 2]), ['Body']), /other faces would close over them/)
  assert.equal(others.names().at(-1), 'reverse_feature_remove')

  const gone = engine()
  const lost = { ...edit('delete', [0]), faces: [pick(0, { at: [0, 40, 0] })] }
  await assert.rejects(makeFaceEdit(gone.call, lost, ['Body']), /Pick them again/)
  assert.ok(!gone.names().includes('reverse_feature_add'))
})

test('one the engine does not finish is given up and taken off; a cancel is passed on', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const slow = engine({
    add: () => {
      t.mock.timers.tick(LIMIT_S * 1000 + 1)
      throw new Error('failed: the build was stopped')
    },
  })
  await assert.rejects(makeFaceEdit(slow.call, edit('delete', [0]), ['Body']), /given up after/)
  assert.equal(slow.names().at(-1), 'reverse_feature_remove')
  const cancelled = engine({
    add: () => {
      throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    },
  })
  await assert.rejects(makeFaceEdit(cancelled.call, edit('delete', [0]), ['Body']), { code: 'cancelled' })
})
