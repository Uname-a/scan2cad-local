// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part exported where the scanner saw it: in the scan file's own
// coordinates (millimetres) rather than the axes the run squared it to, so
// parts of one assembly, scanned together and modelled one by one, line up.
//
// A run's frame takes a point of the file to the run's axes: p = R·(s·q) + t
// (hints.js, s the millimetres per file unit). The way back, in millimetres,
// is q·s = Rᵀ·(p − t). The kernel moves the bodies there for the exports
// (reverse moveBody: one turn about each axis, each unambiguous, then the
// move) and takes the moves off again after, so the review, the pictures and
// the project stay in the run's axes.

const DEG = 180 / Math.PI

/**
 * The turns and move taking the run's axes to the scan's (mm): rotate [x, y,
 * z] degrees applied about X, then Y, then Z through the origin, then
 * translate. Null when the frame is the identity.
 */
export function scanFrameMoves(frame) {
  if (!frame?.rotation || !frame?.translation) return null
  const R = frame.rotation
  // M = Rᵀ, as rows.
  const M = [
    [R[0], R[3], R[6]],
    [R[1], R[4], R[7]],
    [R[2], R[5], R[8]],
  ]
  const t = frame.translation
  const translate = [0, 1, 2].map((i) => -(M[i][0] * t[0] + M[i][1] * t[1] + M[i][2] * t[2]))
  // M = Rz(c)·Ry(b)·Rx(a): a turn about X first, then Y, then Z (all about the fixed axes).
  const sb = Math.max(-1, Math.min(1, -M[2][0]))
  const b = Math.asin(sb)
  let a
  let c
  if (Math.abs(sb) > 1 - 1e-9) {
    // Gimbal lock: X and Z turn about the same line; all of it on X.
    a = Math.atan2(-M[1][2], M[1][1])
    c = 0
  } else {
    a = Math.atan2(M[2][1], M[2][2])
    c = Math.atan2(M[1][0], M[0][0])
  }
  const rotate = [a, b, c].map((x) => Number((x * DEG).toFixed(9)))
  const identity = rotate.every((x) => Math.abs(x) < 1e-7) && translate.every((x) => Math.abs(x) < 1e-7)
  return identity ? null : { rotate, translate: translate.map((x) => Number(x.toFixed(9))) }
}

/** The 4×4 (row-major) that takes a point in the scan's coordinates (mm) back to the run's axes: for the 3D view. */
export function toRunMatrix(frame) {
  const R = frame.rotation
  const t = frame.translation
  return [R[0], R[1], R[2], t[0], R[3], R[4], R[5], t[1], R[6], R[7], R[8], t[2], 0, 0, 0, 1]
}

const MOVES = ['To the scanner (X)', 'To the scanner (Y)', 'To the scanner (Z)']

/**
 * Run exportFiles with the bodies moved into the scan's coordinates, then
 * moved back. Returns 'scan' when the files were written there, 'run' when
 * they could not be (said in the log) or the frame is the run's own.
 */
export async function withScanFrame({ tryCall, frame, bodies, log = () => {} }, exportFiles) {
  const moves = scanFrameMoves(frame)
  if (!moves || !bodies?.length) {
    await exportFiles()
    return moves ? 'run' : 'scan'
  }
  const [a, b, c] = moves.rotate
  const steps = [
    { name: MOVES[0], rotate: [a, 0, 0], translate: [0, 0, 0] },
    { name: MOVES[1], rotate: [0, b, 0], translate: [0, 0, 0] },
    { name: MOVES[2], rotate: [0, 0, c], translate: moves.translate },
  ]
  const added = []
  let moved = true
  for (const s of steps) {
    const r = await tryCall('reverse_feature_add', { feature: { kind: 'moveBody', name: s.name, bodies, rotate: s.rotate, translate: s.translate, pivot: [0, 0, 0] }, detail: 'none' }, { quiet: true })
    if (!r || (r.json?.status ?? 'ok') !== 'ok') {
      moved = false
      if (r) added.push(s.name)
      break
    }
    added.push(s.name)
  }
  const takeOff = async () => {
    for (const name of added.reverse()) await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
  }
  if (!moved) {
    await takeOff()
    log("The part could not be moved to the scanner's coordinates: exported in the run's axes")
    await exportFiles()
    return 'run'
  }
  try {
    await exportFiles()
  } finally {
    await takeOff()
  }
  return 'scan'
}
