// SPDX-License-Identifier: AGPL-3.0-only
// A body brought in from a STEP file moved onto the scan (PARITY.md X21, the
// engine's refitBody), without the page: what the engine is asked, its answer
// read as a row a face, each held against the scan by the app itself, and what
// is said of them. The engine names in its warning only the faces it judges of
// another shape than the scan; a model that lacks a shape the part has keeps
// many more far off, so the rows go by the app's own reading. No page needed:
// node tests it.

import { t, tn } from '../i18n.js'
import { num } from '../format.js'
import { lenText, saySizes } from '../lengths.js'
import { nearestOn, triangleTree } from '../mesh/signed.js'
import { folded, plainly } from './plaintext.js'
import { samplesOf } from './repeatmaths.js'

/** The engine's own, where nothing else is asked: what two faces may be off by and still be kept as they were meant to each other, and the least of a face the scan has to lie under, percent. */
export const USUAL = { tolerance: 0.05, toleranceDeg: 0.1, minCover: 25 }

/** "plane 120 mm² at (1.0, 2.0, 3.0)", "cylinder Ø6.0 at (…)", as the engine names a face: its kind and its middle. */
const NAMED = /\b(plane|cylinder|cone|sphere|torus|face) (?:Ø[\d.]+|[\d.,]+ mm²) at \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/g

/** The faces the engine names in a sentence, of a body's as it tells them (reverse_body_describe): their places in the list. */
export function facesNamed(text, faces) {
  const out = new Set()
  for (const [, kind, ...at] of String(text ?? '').matchAll(NAMED)) {
    let best = null
    faces.forEach((f, i) => {
      if (f.kind !== (kind === 'face' ? 'other' : kind)) return
      const far = Math.max(...f.centroid.map((x, k) => Math.abs(x - at[k])))
      // Its middle is said to a tenth of a millimetre.
      if (far < 0.051 + 1e-6 && !(best?.far <= far)) best = { i, far }
    })
    if (best) out.add(best.i)
  }
  return [...out]
}

/** What the engine is asked: body, its id; rest, how its faces are held; held: a Map of those held otherwise, by their places in faces; more: { tolerance, toleranceDeg, reach, minCover }, each null where it is the engine's own. */
export function featureFor({ body, rest, held, faces, more = {} }) {
  const holds = ['tight', 'loose', 'left'].flatMap((hold) => {
    const some = [...held].filter(([i, h]) => h === hold && h !== rest && faces[i]?.fingerprint).map(([i]) => faces[i].fingerprint)
    return some.length ? [{ faces: some, hold }] : []
  })
  return { kind: 'refitBody', body, hold: rest, ...(holds.length ? { holds } : {}), ...Object.fromEntries(Object.entries(more).filter(([, v]) => Number.isFinite(v))) }
}
/** The change that makes a refit as it stands into another: what is left out of the new one goes back to the engine's own. */
export function changeTo(was, feature) {
  const set = {}
  for (const k of ['body', 'hold', 'holds', 'tolerance', 'toleranceDeg', 'reach', 'minCover']) {
    const [a, b] = [was[k] ?? null, feature[k] ?? null]
    if (JSON.stringify(a) !== JSON.stringify(b)) set[k] = b ?? USUAL[k] ?? null
  }
  return set
}
/** The faces a refit holds otherwise, as a Map by their places in faces: a print is the face of its kind nearest to it. */
export function heldIn(holds, faces) {
  const out = new Map()
  for (const { faces: prints, hold } of holds ?? [])
    for (const p of prints) {
      const near = faces.map((f, i) => ({ i, far: f.kind === p.kind && Array.isArray(p.centroid) ? Math.hypot(...f.centroid.map((x, k) => x - p.centroid[k])) : Infinity })).sort((a, b) => a.far - b.far)[0]
      if (near?.far < 1) out.set(near.i, hold)
    }
  return out
}

/** The engine's answer (result.refit) as rows: [{ i, face (its place among the body's as it came, or null), kind, area, at, hold, moved, why, shift, turn, radius, half, scanned, before, after }]. */
export function rowsOf(refit, faces) {
  return (refit?.faces ?? []).map((f, i) => {
    const [face = null] = facesNamed(f.face, faces)
    const kind = /^\w+/.exec(f.face)?.[0] ?? 'face'
    return { i, face, kind: kind === 'face' ? 'other' : kind, area: face === null ? null : faces[face].area, at: f.at, hold: f.hold, moved: f.moved, why: f.why ?? '', shift: f.shift ?? 0, turn: f.turnDeg ?? 0, radius: f.radius ?? null, half: f.halfAngleDeg ?? null, scanned: f.scannedPct ?? 0, before: f.before ?? null, after: f.after ?? null, unlike: Boolean(f.unlike) }
  })
}

/**
 * A refusal read: { why: what broke, in a sentence; at: the faces it names as breaking there, their places in faces }. A
 * corner said to pass itself by nothing tells no one anything, nor does what to do, which the box has as buttons.
 */
export function brokenAt(said, faces) {
  const m = /^(.*?)(?: It breaks at (.*?)\.)? Leave (?:that face|one of them) where it is, or hold it loosely\.$/s.exec(said)
  const before = m?.[1] ?? said
  const named = m ? m[2] : /\bthe round (.*?) does not go back on\b/.exec(said)?.[1]
  return { why: before.replace(/ The \d+ faces that met in the corner at \([^)]*\) pass one another there by 0\.00 mm\./, ''), at: facesNamed(named, faces) }
}

/** A face of less than this, mm², is a sliver: a body that breaks at one breaks at the next one too. */
export const SLIVER = 1
/**
 * What is to be left for a refit that breaks at a face: it, and the faces it meets; at a sliver, every sliver of the body and
 * what they meet. Left alone it breaks as before: it is between its neighbours that nothing is left of it. faces, edges: the
 * body's, as the engine tells them; isLeft(i): whether a face is left already, which is passed over.
 */
export function roundIt(face, { faces, edges }, isLeft) {
  const these = new Set(faces[face].area < SLIVER ? faces.flatMap((f, i) => (f.area < SLIVER ? [i] : [])) : [face])
  const near = edges.filter((e) => e.faces?.some((i) => these.has(i))).flatMap((e) => e.faces)
  return [...new Set([...these, ...near])].filter((i) => !isLeft(i))
}

// ---- held against the scan

/** Which face of the view each place lies on: its number, or null further off than half a millimetre. read: the view's { positions, index }; faces: its [{ tris }]; only: the numbers of those it may be, the body's own: another body may touch it there. */
export function facesAt(places, read, faces, only = null) {
  if (!read || !faces.length) return places.map(() => null)
  const own = (only ?? faces.map((_, n) => n)).filter((n) => faces[n])
  const count = own.reduce((s, n) => s + faces[n].tris[1], 0)
  if (!count) return places.map(() => null)
  const soup = new Float32Array(9 * count)
  const of = new Int32Array(count)
  let t = 0
  for (const n of own)
    for (let i = faces[n].tris[0]; i < faces[n].tris[0] + faces[n].tris[1]; i++, t++) {
      of[t] = n
      for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) soup[9 * t + 3 * c + k] = read.positions[3 * (read.index ? read.index[3 * i + c] : 3 * i + c) + k]
    }
  const tree = triangleTree(soup)
  return places.map((p) => {
    // A round face's triangles are chords of it: a place on the face lies a little off them.
    const hit = p && nearestOn(tree, p, null, 0.5)
    return hit ? of[hit.triangle] : null
  })
}

/** Two faces' ways at a place they share are one, less than a degree apart. */
const RUNS_ON = Math.cos(Math.PI / 180)
/**
 * The other pieces of a row's face: a file has a round face in two halves and a flat one cut in pieces, which the engine
 * moves as one and tells once. Gives each row views, every face of the view that is its own. read: the view's
 * { positions, normals, indices, faces }; only: the numbers of the body's own faces (all, where not given), beyond which
 * nothing is taken. Answers those of no row.
 */
export function takeAll(rows, read, only = null) {
  const at = (v) => [0, 1, 2].map((k) => Math.round(1000 * read.positions[3 * v + k])).join()
  const corners = (i) => {
    const out = new Map()
    const [from, n] = read.faces[i].tris
    for (let c = 3 * from; c < 3 * (from + n); c++) out.set(at(read.indices[c]), read.indices[c])
    return out
  }
  const runsOn = (a, b) => {
    const there = corners(b)
    let met = 0
    for (const [k, v] of corners(a)) {
      if (!there.has(k)) continue
      met++
      let dot = 0
      for (let j = 0; j < 3; j++) dot += read.normals[3 * v + j] * read.normals[3 * there.get(k) + j]
      if (dot < RUNS_ON) return false
    }
    return met > 1
  }
  const of = new Map()
  for (const r of rows) {
    r.views = r.view === null ? [] : [r.view]
    if (r.view !== null && !of.has(r.view)) of.set(r.view, r)
  }
  const queue = [...of.keys()]
  const own = new Set(only ?? read.faces.map((_, i) => i))
  for (const i of queue)
    for (const j of read.faces[i].meets)
      if (own.has(j) && !of.has(j) && read.faces[j].kind === read.faces[i].kind && runsOn(i, j)) {
        of.set(j, of.get(i))
        of.get(i).views.push(j)
        queue.push(j)
      }
  return [...own].filter((i) => !of.has(i))
}

/** Places on each face of the view, to be held against the scan: { P, N, from: each face's first place, and one past the last }. */
export function placesOn(read, faces, each = 160) {
  const [P, N, from] = [[], [], [0]]
  for (const f of faces) {
    const s = samplesOf(read, [f.tris], each)
    for (const x of s.P) P.push(x)
    for (const x of s.N) N.push(x)
    from.push(P.length / 3)
  }
  return { P, N, from }
}

/** Less of a face than this seen by the scan, and how the rest of it lies is not known. */
const SEEN = 0.25
/** More of what is seen of it than this further off than the tolerance, and the face stands off the scan; less will do where that part lies twice as far, which no noise does. */
const OFF = 0.25
const PART_OFF = 0.1
export const standsOff = (fit, T) => fit.seen >= SEEN && (fit.within < 1 - OFF || (fit.within < 1 - PART_OFF && fit.most > 2 * T))
/** How a face lies to the scan: { seen: the share of it with scan near, within: how much of that is in the tolerance, mid: how far off half of it lies at most, mm, most: how far nine tenths }. d: each place's distance, NaN where there is none near. */
export function lies(d, T) {
  const near = [...d].filter((x) => !Number.isNaN(x)).map(Math.abs).sort((a, b) => a - b)
  const at = (p) => near[Math.min(near.length - 1, Math.floor(p * near.length))] ?? NaN
  return { seen: near.length / (d.length || 1), within: near.filter((x) => x <= T).length / (near.length || 1), mid: at(0.5), most: at(0.9) }
}

/**
 * What became of a face: 'off' the scan lies further from it than the tolerance over a good part of it (standsOff), however
 * it was moved; 'left' as asked; 'bare' there is too little scan to say; 'stayed' it was to move and did not; 'on' it lies
 * on the scan. fit: lies(), or null where it was not read: then the engine's own numbers.
 */
export function stateOf(row, fit, T) {
  const off = fit ? standsOff(fit, T) : (row.after?.rms ?? 0) > T
  if (off) return 'off'
  if (row.hold === 'left') return 'left'
  if (fit ? fit.seen < SEEN : row.scanned < 100 * SEEN) return 'bare'
  return !row.moved && row.why ? 'stayed' : 'on'
}

export const STATES = ['off', 'stayed', 'bare', 'left', 'on']
/** The rows by what became of them, each list with what is most worth seeing first. */
export function sorted(rows) {
  const by = { off: (r) => -(r.fit?.most ?? r.after?.rms ?? 0), on: (r) => -r.shift }
  return Object.fromEntries(STATES.map((s) => [s, rows.filter((r) => r.state === s).sort((a, b) => (by[s] ? by[s](a) - by[s](b) : 0) || a.i - b.i)]))
}

// ---- said

const deg = (v) => `${num(v, 2)}°`
const few = 0.0005

/** What a face did, in a line: "moved 0.21 mm, turned 0.03°, Ø 5.96 → 6.02 mm". */
export function didSaid(row) {
  const size = row.radius && Math.abs(row.radius[1] - row.radius[0]) > few ? t('Ø {was} → {is}', { was: lenText(2 * row.radius[0], 3), is: lenText(2 * row.radius[1], 3) }) : row.half && Math.abs(row.half[1] - row.half[0]) > 0.005 ? t('leans {was} → {is}', { was: deg(row.half[0]), is: deg(row.half[1]) }) : ''
  const went = row.shift > few ? t('moved {mm}', { mm: lenText(row.shift, 3) }) : ''
  const turned = row.turn > 0.005 ? t('turned {deg}', { deg: deg(row.turn) }) : ''
  const did = [went, turned, size].filter(Boolean).join(', ')
  if (row.hold === 'round') return did ? t('a round put back, {did}', { did }) : t('a round put back')
  return did || (row.moved || !row.why ? t('lay right already') : t('not moved'))
}
/** How it lies now: "90 % of it within ±0.1 mm, 0.02 mm off as a rule". */
export function liesSaid(row, T) {
  const { fit } = row
  if (fit) return fit.seen < 0.02 ? t('no scan there') : [t('{share} % of it within ±{T}, half of it within {mid}, most within {most}', { share: Math.floor(100 * fit.within), T: lenText(T), mid: lenText(fit.mid, 3), most: lenText(fit.most, 2) }), fit.seen < 0.9 ? t('{n} % of it is scanned', { n: Math.round(100 * fit.seen) }) : ''].filter(Boolean).join('; ')
  return row.after ? t('{rms} off the scan (RMS)', { rms: lenText(row.after.rms, 3) }) : t('no scan there')
}

/** The engine's reasons a face stayed, or moved in part only; a wall's or a distance's numbers may follow. */
const REASONS = [
  [/^a torus is left where it is/, () => t('A ring-shaped face is never moved')],
  [/^a freeform face is left where it is/, () => t('A freeform face is never moved')],
  [/^it runs on smoothly from a face that stays/, () => t('It runs on smoothly from a face that stays')],
  [/^it runs on smoothly into a face beside it, and[^;]*/, () => t('It runs on smoothly into a face beside it, and such a pair is not moved')],
  [/^the scan under it does not settle where it lies/, () => t('The scan there does not tell where it lies')],
  [/^the scan under it does not settle its [^;,]*, which it keeps/, (said) => (/direction/.test(said) ? t('The scan there does not tell which way it faces: it moved, and kept its direction') : t('The scan there does not tell its size, which it keeps'))],
  [/^what the scan has there is no such face/, () => t('The scan has no such face there')],
  [/^too little scan under it/, () => t('Too little scan close to it')],
]
/** The engine's reason in the app's words, or as it says it; '' for none, and for one left as asked. */
export function reasonSaid(row) {
  if (row.hold === 'left') return /goes with the faces/.test(row.why) ? t('It went along with the faces it runs on from') : ''
  if (!row.why) return ''
  const [is, say] = REASONS.find(([re]) => re.test(row.why)) ?? []
  const [first, ...rest] = (is ? row.why.replace(is, say) : row.why).split('; ')
  return [first, ...rest.map((x) => saySizes(plainly(x)))].join('; ').replace(/^./, (c) => c.toUpperCase())
}
/** Why a face stands as it does and what to do, in the engine's reason and the app's own. */
export function whySaid(row) {
  const why = reasonSaid(row)
  const said = why ? `${why}.` : ''
  if (row.state !== 'off') return said
  const what = row.hold === 'left' ? t('It is left where it was, as you asked, and the scan lies elsewhere.') : row.moved || !row.why || row.unlike ? t('The scan has another shape there than this face can take: the model lacks something, or has something the part has not.') : ''
  return [said, what].filter(Boolean).join(' ')
}

const RELATIONS = {
  parallel: () => t('parallel to'),
  square: () => t('square to'),
  'same axis': () => t('on one axis with'),
  'same plane': () => t('in one plane with'),
  'same radius': () => t('of one radius with'),
  smooth: () => t('running on smoothly into'),
  corner: () => t('meeting in one corner with'),
}
const inDegrees = new Set(['parallel', 'square'])
const inMm = new Set(['same radius', 'corner'])
/** Whether two faces are no longer what they were to each other, so that it can be read: among faces left as they are the engine keeps none to it, moved or not. */
const lost = (r) => !r.kept && r.off > (inDegrees.has(r.kind) ? 0.02 : 0.005)
/** What a face was to others on the body as it came, [{ words, others: their rows, kept, off: in words or '' }], those let go first. */
export function relationsOf(row, refit) {
  return (refit?.relations ?? []).flatMap((r) => {
    const [of, to] = [r.of ?? [], r.to ?? null]
    const others = of.includes(row.i) ? (to ?? of.filter((i) => i !== row.i)) : to?.includes(row.i) ? of : null
    if (!others?.length) return []
    const off = !lost(r) ? '' : inDegrees.has(r.kind) ? deg(r.off) : inMm.has(r.kind) ? lenText(r.off, 3) : ''
    return [{ words: RELATIONS[r.kind]?.() ?? r.kind, others, kept: !lost(r), off }]
  }).sort((a, b) => a.kept - b.kept)
}

/** All of it in a sentence or two. fit: whether the rows were held against the scan; T: the tolerance. */
export function totalSaid(rows, refit, T) {
  const n = (s) => rows.filter((r) => r.state === s).length
  const moved = rows.filter((r) => r.moved && r.hold !== 'round').length
  const most = Math.max(0, ...rows.filter((r) => r.moved).map((r) => r.shift))
  const gone = (refit?.relations ?? []).filter(lost).length
  return [
    moved ? tn(moved, '{n} of {all} faces moved, {mm} at most.', '{n} of {all} faces moved, by {mm} at most.', { all: rows.filter((r) => r.hold !== 'round').length, mm: lenText(most, most < 0.01 ? 3 : 2) }) : t('No face moved.'),
    n('off') ? tn(n('off'), 'One face still stands off the scan by more than {T}: the part has a shape there that this model lacks, or the face was left.', '{n} faces still stand off the scan by more than {T}: the part has shapes there that this model lacks, or they were left.', { T: lenText(T) }) : t('No face that was scanned stands off it by more than {T}.', { T: lenText(T) }),
    gone ? tn(gone, 'One pair of faces is no longer square, parallel or in line as it was: the scan has it otherwise.', '{n} groups of faces are no longer square, parallel or in line as they were: the scan has them otherwise.') : '',
  ].filter(Boolean).join(' ')
}

/** What of the engine's warning is about the whole body, not its faces: another unit, or lying elsewhere. '' for none. */
export function headsUp(refit, warning) {
  const unit = /The scan is about [^:]+:[^.]*(?:\.\d[^.]*)?\./.exec(warning ?? '')?.[0] ?? ''
  const away = Number.isFinite(refit?.coverPct) && refit.coverPct < 50 ? t('Only {n} % of the body has scan near it: does it lie where the scan does? Lay the scan on it first, with Align the scan, On a CAD part or scan.', { n: refit.coverPct }) : ''
  // What another program may make of the body's STEP: as it is said of every feature.
  const step = /Written as STEP and read back: .*?\)\.(?= [A-Z]|$)/.exec(warning ?? '')?.[0] ?? ''
  return [unit ? saySizes(plainly(unit)) : '', away, step ? folded(plainly(step)).head : ''].filter(Boolean).join(' ')
}
