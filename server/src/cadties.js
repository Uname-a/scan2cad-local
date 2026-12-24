// SPDX-License-Identifier: AGPL-3.0-only
// A sketch's relations and sizes as the CAD scripts take them over (PARITY.md
// X37; cadscript.js): each of the engine's constraints as a tie between the
// pieces a script draws, in one form for FreeCAD, Fusion and SOLIDWORKS. A
// size a parameter drives keeps its expression. What no script can say is
// named; the pieces it held are held where they lie instead.
//
// A tie: { kind, on: [ref, …], value?, expr? }. A ref: [piece, at], piece the
// place in the step's pieces, -1 the sheet itself, -2, -3, … its helpers (the
// construction pieces the ties need); at: 'a', 'b', 'c' (its centre), '' the
// whole of it, and of the sheet 'o' (its zero), 'u' and 'v' (its axes).

const HAIR = 1e-6
const SHEET = -1
const sub = (p, q) => p.map((x, i) => x - q[i])
const dot = (p, q) => p.reduce((s, x, i) => s + x * q[i], 0)
const len = (p) => Math.hypot(...p)

/** The ties in words, for the list of what was left out. */
export const TIE_WORDS = {
  coincident: 'two ends that meet',
  middle: 'a point at the middle of a line',
  horizontal: 'a horizontal line',
  vertical: 'a vertical line',
  parallel: 'two parallel lines',
  perpendicular: 'two lines at a right angle',
  tangent: 'a tangent',
  concentric: 'one centre for two pieces',
  equal: 'an equal size',
  on: 'a point on a piece',
  collinear: 'two lines in one',
  symmetric: 'a symmetry',
  length: 'a length',
  radius: 'a radius',
  diameter: 'a diameter',
  distance: 'a distance',
  distanceU: 'a distance',
  distanceV: 'a distance',
  apart: 'a distance',
  angle: 'an angle',
}
const said = (c) => TIE_WORDS[c.kind === 'pointOn' ? 'on' : c.kind] ?? `a ${c.kind}`

/** The pieces a constraint names. */
const named = (c) => [c.a, c.b, c.entity, c.line, c.p?.entity, c.q?.entity, c.q?.line, c.on?.line, c.on?.curve, c.about?.line].filter((x) => Number.isInteger(x))

/** Where a point of a piece lies on the sheet, or null: 'a', 'b' its ends, 'c' its centre or a line's middle. */
export function spotOf(e, at) {
  if (e.kind === 'line') return at === 'c' ? [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2] : (e[at] ?? null)
  if (at === 'c') return e.c ?? e.p ?? null
  if (e.kind !== 'arc') return null
  const t = at === 'a' ? e.start : e.start + e.sweep
  return [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]
}

/** The sheet's axis a coordinate plane cuts it in, 'u' or 'v', or null where it is neither. */
export function datumAxis(datum, frame) {
  const k = { yz: 0, zx: 1, xz: 1, xy: 2 }[datum]
  if (k === undefined || !frame?.basisU) return null
  const [o, u, v] = [frame.origin[k], frame.basisU[k], frame.basisV[k]]
  if (Math.abs(o) > HAIR) return null
  if (Math.abs(u) < HAIR && Math.abs(v) > HAIR) return 'u'
  return Math.abs(v) < HAIR && Math.abs(u) > HAIR ? 'v' : null
}

/**
 * The ties among a sketch's drawn pieces. entities, constraints: the engine's; drawn: the ids of the pieces, in the
 * order the script draws them. Answers { ties, helpers: [construction pieces the ties need], loose: [what is left out, in words] }.
 */
export function sketchTies({ entities = [], constraints = [], drawn = [], frame }) {
  const byId = new Map(entities.map((e) => [e.id, e]))
  const at = new Map(drawn.map((id, i) => [id, i]))
  // The construction pieces the drawn ones are held by, and what those are held by.
  const helpers = []
  for (let more = true; more; ) {
    more = false
    for (const c of constraints) {
      const ids = named(c)
      if (!ids.some((id) => at.has(id))) continue
      for (const id of ids) {
        const e = byId.get(id)
        if (at.has(id) || !e?.construction || !['line', 'circle', 'arc', 'point'].includes(e.kind)) continue
        at.set(id, -2 - helpers.length)
        helpers.push(e)
        more = true
      }
    }
  }
  const ties = []
  const loose = []
  const piece = (id) => {
    if (!at.has(id)) throw new Error('of a piece not drawn here')
    return [at.get(id), '']
  }
  /** A point: of a piece's end or centre; a line's middle is said by `mid`. */
  const point = (p) => {
    const e = byId.get(p?.entity)
    if (!e) throw new Error('of no piece')
    const k = p.at === 'center' || (e.kind === 'point' && p.at === undefined) ? 'c' : p.at
    if (!['a', 'b', 'c'].includes(k) || !spotOf(e, k)) throw new Error('to a place on a rim')
    return Object.assign([piece(p.entity)[0], k], { mid: e.kind === 'line' && k === 'c' })
  }
  const plain = (p) => {
    const r = point(p)
    if (r.mid) throw new Error('to the middle of a line')
    return [...r]
  }
  /** A line named by a relation: one of the sketch's, an axis of the sheet, or the line a coordinate plane cuts it in. */
  const line = (x) => {
    if (x === 'x' || x === 'y') return [SHEET, x === 'x' ? 'u' : 'v']
    if (x?.datum) {
      const axis = datumAxis(x.datum, frame)
      if (!axis) throw new Error('to a plane that is no axis of the sheet')
      return [SHEET, axis]
    }
    return piece(x.line)
  }
  const spot = ([i, k]) => (i === SHEET ? [0, 0] : spotOf(byId.get([...at].find(([, n]) => n === i)[0]), k))
  const size = (c) => ({ value: c.value, ...(c.expr ? { expr: c.expr } : {}) })
  for (const c of constraints) {
    const ids = named(c)
    // Of pieces the part is not made of alone: nothing of the profile.
    if (!ids.some((id) => at.has(id))) continue
    try {
      if (c.kind === 'coincident') {
        const [p, q] = [point(c.p), point(c.q)]
        if (p.mid && q.mid) throw new Error('of two lines’ middles')
        if (p.mid || q.mid) ties.push({ kind: 'middle', on: p.mid ? [[...q], [p[0], '']] : [[...p], [q[0], '']] })
        else ties.push({ kind: 'coincident', on: [[...p], [...q]] })
      } else if (c.kind === 'horizontal' || c.kind === 'vertical') ties.push({ kind: c.kind, on: [piece(c.entity)] })
      else if (['parallel', 'perpendicular', 'tangent', 'concentric', 'equal'].includes(c.kind)) ties.push({ kind: c.kind, on: [piece(c.a), piece(c.b)] })
      else if (c.kind === 'pointOn') ties.push({ kind: 'on', on: [plain(c.p), Number.isInteger(c.on?.curve) ? piece(c.on.curve) : line(c.on)] })
      else if (c.kind === 'collinear') ties.push({ kind: 'collinear', on: [piece(c.line), line(c.on)] })
      else if (c.kind === 'symmetric') ties.push({ kind: 'symmetric', on: [plain(c.p), plain(c.q), line(c.about)] })
      else if (['length', 'radius', 'diameter'].includes(c.kind)) ties.push({ kind: c.kind, on: [piece(c.entity)], ...size(c) })
      else if (c.kind === 'angle') ties.push({ kind: 'angle', on: [piece(c.a), piece(c.b)], ...size(c) })
      else if (c.kind === 'distance' && (c.q?.datum || Number.isInteger(c.q?.line))) ties.push({ kind: 'apart', on: [plain(c.p), line(c.q)], ...size(c) })
      else if (c.kind === 'distance') {
        const [p, q] = [plain(c.p), plain(c.q)]
        // Along one axis alone, from the lesser to the greater: no program takes a length below 0.
        const k = { x: 0, y: 1 }[c.axis]
        const turned = k !== undefined && sub(spot(q), spot(p))[k] < 0
        ties.push({ kind: k === undefined ? 'distance' : k ? 'distanceV' : 'distanceU', on: turned ? [q, p] : [p, q], ...size(c) })
      } else throw new Error('')
    } catch (err) {
      loose.push(`${said(c)}${err.message ? ` ${err.message}` : ''}`)
    }
  }
  // What a parameter drives first, so that it is no relation's that says the same; before all, what joins the pieces. A
  // symmetry before a level or an upright line: it says as much and more, and after it the line's own is what is refused.
  const rank = (x) => (['coincident', 'middle'].includes(x.kind) ? 0 : x.kind === 'symmetric' ? 1 : ['horizontal', 'vertical'].includes(x.kind) ? 2 : x.expr ? 3 : x.value === undefined ? 4 : 5)
  ties.sort((x, y) => rank(x) - rank(y))
  return { ties, helpers, loose }
}

/** How two lines are to be measured for an angle to read as its value: the end each is seen from, 'a' or 'b', and the one the angle turns from first. */
export function angleEnds(e, f, deg) {
  const way = (x, from) => sub(x[from === 'a' ? 'b' : 'a'], x[from])
  let best = null
  for (const [p, q] of [['a', 'a'], ['a', 'b']]) {
    const [d, g] = [way(e, p), way(f, q)]
    const turn = (Math.atan2(d[0] * g[1] - d[1] * g[0], dot(d, g)) * 180) / Math.PI
    const off = Math.abs(Math.abs(turn) - Math.abs(deg))
    if (len(d) > HAIR && len(g) > HAIR && (!best || off < best.off)) best = { off, ends: [p, q], first: turn >= 0 ? 0 : 1 }
  }
  return best && best.off < 0.5 ? { ends: best.ends, first: best.first } : null
}

/** The corner two lines make and a millimetre along each leg of the angle that measures so much, on the sheet; null where there is none. */
export function angleCorner(e, f, deg) {
  const turn = angleEnds(e, f, deg)
  if (!turn) return null
  const ways = [e, f].map((x, i) => {
    const d = sub(x[turn.ends[i] === 'a' ? 'b' : 'a'], x[turn.ends[i]])
    return d.map((v) => v / len(d))
  })
  const k = ways[0][0] * ways[1][1] - ways[0][1] * ways[1][0]
  if (Math.abs(k) < HAIR) return null
  const d = sub(f.a, e.a)
  const s = (d[0] * ways[1][1] - d[1] * ways[1][0]) / k
  return { at: e.a.map((x, i) => x + s * ways[0][i]), legs: ways }
}
