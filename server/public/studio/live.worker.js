// SPDX-License-Identifier: AGPL-3.0-only
// The accuracy dock's figures and colours (dock.js), worked out off the page's
// thread: the scan's readings as the part has them, those of a shape being
// dragged (livefield.js), and which of them a face or a region is.

import { measureScan, nearestOn, signedDistance, triangleTree } from '../mesh/signed.js'
import { coloursOf, fieldOf, readings, tellOf, worstPlaces } from './livefield.js'

/** A point is of a region that lies so near it, mm: the points are the scan's own, or an even share of them. */
const ON_REGION = 0.02

/** The scan's points; now: their readings against the part as it stands; base: against the part a drag began from. */
let points = null
let now = null
let base = null
/** What is dragged: its distances by size; and the points it was about last. */
let field = null
let about = null
/** The nearest face of each point (-1 none), worked out once a shape. */
let faces = null
let part = null

function answer(d, { T, R, near }, only) {
  const colours = coloursOf(d, T, R, only)
  return [{ colours, ...tellOf(d, T, R, only, near) }, [colours.buffer]]
}
const maskOf = (test) => Uint8Array.from({ length: points.length / 3 }, (_, i) => (test(i) ? 1 : 0))
const nearestFaces = () => {
  const tree = triangleTree(part.soup)
  return Int32Array.from({ length: points.length / 3 }, (_, i) => {
    const hit = nearestOn(tree, [points[3 * i], points[3 * i + 1], points[3 * i + 2]])
    return hit ? part.of[hit.triangle] : -1
  })
}
/** Which points are meant: { shape: true } what is dragged, { faces: numbers }, { soup: a region's triangles }; null: all. */
function meant(only) {
  if (!only) return null
  if (only.shape) return about
  if (only.faces) {
    faces ??= nearestFaces()
    const are = new Set(only.faces)
    return maskOf((i) => are.has(faces[i]))
  }
  const tree = triangleTree(only.soup)
  return maskOf((i) => nearestOn(tree, [points[3 * i], points[3 * i + 1], points[3 * i + 2]], null, ON_REGION) !== null)
}

const steps = {
  /** The part's shape as it stands: P, d (null: not measured by the app's service, as where the part was never built by it: read here); part { soup, of }: its triangles and each one's face; begins: a drag from here on begins from it. */
  shape({ P, d, part: own, begins }) {
    if (points && points.length !== P.length) base = field = about = null
    points = P
    now = d ?? (own ? Float32Array.from(measureScan(P, null, own.soup).values) : new Float32Array(P.length / 3).fill(NaN))
    part = own
    faces = null
    if (begins || !base) {
      base = now
      about = null
    }
    return [{}]
  },
  /** A shape to be dragged (livefield.js fieldOf). */
  field({ what }) {
    field = fieldOf(points, what)
    return [{}]
  },
  /** It at a size, on the part it began from. */
  step({ size, op, T, R, near, only }) {
    const { d, mask } = readings(base, field(size), op)
    about = mask
    return answer(d, { T, R, near }, only ? mask : null)
  },
  /** The part as it stands. */
  rest: ({ T, R, near, only }) => answer(now, { T, R, near }, meant(only)),
  /** Where the scan's readings of the part are over T, the worst first (livefield.js worstPlaces). */
  places({ T }) {
    const tree = triangleTree(part?.soup ?? new Float32Array(0))
    return [worstPlaces(points, now, { T, far: (p) => signedDistance(tree, ...p, Infinity) })]
  },
}

onmessage = ({ data: { id, what, args } }) => {
  try {
    const [got, give = []] = steps[what](args)
    postMessage({ id, got }, give)
  } catch (err) {
    postMessage({ id, error: String(err?.message ?? err) })
  }
}
