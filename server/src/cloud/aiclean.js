// SPDX-License-Identifier: AGPL-3.0-only
// The AI model's help with a cleanup (CLEANUP.md phase 4). Phases 1 to 3 work
// with no model; this adds judgement where rules run out, and only ever
// proposes lines in the list of steps — checked as any step is, shown, and
// kept by the person (Simple keeps what the rules and the model agree on and
// are sure of). The model is the one set up in the app; pictures of the scan
// go to it only where it can see, and to the cloud only where it runs there,
// which the page says. Each call's spend is counted as a run's is.
//
// - Which of these is the part? (K33): the pieces lettered on pictures, the
//   rules' table beside them, the person's description; the model labels each.
// - Ask in words (K34): an instruction made into steps.
// - A second look (K36): doubtful dots and open holes, close up.
// - The assistant (K35): the steps as tools, within the turn and spend limits.

import { readCloud } from './store.js'
import { resultFile } from './clean.js'
import { components, scorePieces } from './clusters.js'
import { eigen3, gridFor, localFits, spacingOf } from './grid.js'
import { findDotsOffBase } from './dots.js'
import { OPS, checkStep } from './ops.js'
import { MESH_OPS, checkMeshStep } from './meshops.js'
import { letterOf, picturesOf } from './pictures.js'

/** What a piece can be, as the model is asked. */
export const KINDS = ['part', 'table', 'clamp', 'hand', 'putty', 'background', 'fixture', 'marker', 'loose', 'unknown']
/** The model at least this sure, and the rules saying the same (RULES_SURE): Simple applies it without asking. */
export const SURE = 0.7
/** The rules' own sureness that counts as an opinion beside a sure model: a fixture's (0.5), not 'unknown' (0.3). */
export const RULES_SURE = 0.5
/** At most this many pieces lettered: the rest are specks, listed together. */
const LETTERED = 20

const r1 = (v) => +Number(v).toFixed(1)
const b64 = (buf) => Buffer.from(buf).toString('base64')

/** What the model is told the operations are, with their numbers: a line each. */
const OP_SCHEMA = {
  delete: 'selection — take away the points a selection holds',
  keep: 'selection — keep only the points a selection holds',
  strays: 'strength: light | medium | strong, hair (true: also the strands smeared off the open edges of a surface) — points far from their neighbours',
  isolate: 'gap (mm), rate (%), keep: [points], remove: [points] — loose pieces',
  base: 'tolerance (mm), above (mm) — the table it stood on, found by itself',
  overlap: 'distance (mm) — a surface seen twice, a little apart',
  markers: 'sizes: [inner diameters, mm], offset (mm), fill, reject: [centres], add: [{ centre, d }] — marker dots',
  smooth: 'strength (0–1), limit (mm), keepEdges, selection (optional: only there) — the points evened out',
  far: 'distance (mm), keep: [a point on the part] — walls and background further than that from the part',
  scale: 'factor, or factors: [x, y, z]; about: centre | origin — the scan made larger or smaller',
  place: 'flat: a point on a flat face (it goes onto XY, the part above), line (optional): { flat: a point on a side face } (X along where it meets the flat, the part on +Y) or { from, to } (X along two points of an edge), origin: a point (it goes to 0, 0, 0; with a line, to x = 0 along it) — the part\'s axes, 3-2-1',
  simplify: 'method: uniform | geometric, ratio (share removed) or spacing (mm)',
  merge: 'cell (mm) — scans placed on one another, the better seen kept where they overlap',
}
const MESH_SCHEMA = {
  fillHoles: 'size (mm) or perimeter (mm, the holes round under it) or holes: [rim numbers] or at: point; patch: tangent | curved | flat',
  bridge: 'from, to: points on a hole\'s rim',
  smooth: 'size, limit, keepEdges, spheres: [{ centre, radius }]',
  simplify: 'ratio or tolerance (mm) or triangles',
  islands: 'size (mm) — small pieces of the mesh',
  repair: 'Mesh Doctor\'s repair',
  cut: 'plane: XY | YZ | XZ, offset, keep: plus | minus, cap; or point, normal (the side the normal points to stays), cap',
  delete: 'selection (as for the points, but never scan or item), fill (true: the holes it leaves are closed), patch: tangent | curved | flat — the triangles selected taken away',
  keep: 'selection (as for the points, but never scan or item) — all but the triangles selected taken away',
  onto: 'selection (as for delete, one face of the mesh), shape: plane | cylinder — those triangles laid on the flat or round face that fits them, only when the person asks for it',
  mirror: 'plane, offset, mode: whole | symmetric, keep',
  flip: '— every triangle turned over',
  clearance: 'distance (mm), direction: shrink | expand — every face moved in or out',
  hollow: 'thickness (mm of wall), mode: hollow | thicken',
  stretch: 'along: X | Y | Z, amount (mm, negative takes out), at (mm)',
  repeat: 'count (units of a repeating part put in, negative takes out), along: X | Y | Z',
  bore: 'at: point on a round hole or boss\'s axis, diameter (mm), current (mm, its diameter now), mode: move | boolean',
  body: 'file (one the person sent with the cleanup), how: subtract | add | intersect, shift: [x, y, z] mm',
  scaled: 'factor, minWall, minTopBottom (mm) — a copy at another scale beside the mesh, only when the person asks for one',
}
const SELECTIONS = `A selection (for delete, keep, and smooth to smooth only there) is one of: { kind: "box", min: [x,y,z], max: [x,y,z] }; { kind: "sphere", centre: [x,y,z], radius }; { kind: "plane", point, normal } (the side the normal points to); { kind: "piece", point } (the piece a point on it is in, as the pieces are lettered: give the piece's "point on it", never its box's centre, which may be in the air); { kind: "item", point } (the item a point is on, whole: its piece with what only hangs off it, a strip of table or a sheet of flare joined to it, cut away where they meet; "keep" with it keeps the part and nothing else); { kind: "scan", scan: k }; { kind: "many", parts: [selection …], op: "or" }; any may carry invert: true. Places are points in mm, never point numbers.`

// ---------------------------------------------------------------- what the cloud holds

/**
 * The result's pieces as the model sees them: { cloud (an even sample of at most `sample`), base, pieces: [{ k,
 * letter, count, size, centre, at (a point on it), kind, sure }] the largest lettered, specks: { count, points },
 * spacing, labels (for the sample) }.
 */
export function piecesForAi(jobDir, { sample = 400000 } = {}) {
  const whole = readCloud(resultFile(jobDir))
  const s = scorePieces(whole)
  const n = Math.min(whole.count, sample)
  const cloud = { count: n, positions: whole.positions.subarray(0, n * 3), colors: whole.colors?.subarray(0, n * 3) ?? null }
  // A point on each piece: the first of its points (the cloud is an even sample, so anywhere on it).
  const at = new Map()
  for (let i = 0; i < whole.count && at.size < s.pieces.length; i++) {
    const k = s.labels[i]
    if (k >= 0 && !at.has(k)) at.set(k, [whole.positions[3 * i], whole.positions[3 * i + 1], whole.positions[3 * i + 2]].map((v) => +v.toFixed(3)))
  }
  const partCount = s.pieces[0]?.count ?? 0
  const big = s.pieces.filter((p, i) => i === 0 || p.count >= Math.max(30, 0.002 * partCount)).slice(0, LETTERED)
  const shown = new Set(big.map((p) => p.k))
  const specks = s.pieces.filter((p) => !shown.has(p.k))
  return {
    cloud,
    base: s.base ? { point: s.base.point, normal: s.base.normal, tolerance: s.base.tolerance } : null,
    pieces: big.map((p, i) => ({ k: p.k, letter: letterOf(i), count: p.count, size: p.max.map((v, a) => r1(v - p.min[a])), min: p.min, max: p.max, centre: p.centre, at: at.get(p.k) ?? p.centre, kind: p.kind, ...(p.mat ? { mat: true } : {}), sure: p.sure })),
    specks: { count: specks.length, points: specks.reduce((a, p) => a + p.count, 0), at: specks.slice(0, 200).map((p) => at.get(p.k) ?? p.centre) },
    spacing: s.spacing,
    labels: s.labels.subarray(0, n),
    lettered: new Map(big.map((p, i) => [p.k, i])),
  }
}

/** The sheet of six views (or of the views given) with the pieces coloured and lettered, and a close-up of focus: [{ name, png }]. */
function piecePictures(facts, focus = null, views = undefined) {
  const relabel = new Int32Array(facts.labels.length)
  for (let i = 0; i < relabel.length; i++) {
    const k = facts.labels[i]
    relabel[i] = k < 0 ? -1 : (facts.lettered.get(k) ?? 7)
  }
  // The views fitted to the lettered pieces with a margin, not to the table under them.
  const lo = [0, 1, 2].map((a) => Math.min(...facts.pieces.map((p) => p.min[a])))
  const hi = [0, 1, 2].map((a) => Math.max(...facts.pieces.map((p) => p.max[a])))
  const m = 0.12 * Math.max(...hi.map((v, a) => v - lo[a]), 1)
  const fit = facts.pieces.length ? { min: lo.map((v) => v - m), max: hi.map((v) => v + m) } : null
  return picturesOf(facts.cloud, { pieces: { labels: relabel, pieces: facts.pieces.map((p, i) => ({ k: i, at: p.at })) }, focus, spacing: facts.spacing, fit, views })
}

/**
 * What the model is shown of a cleanup, worked out in a worker (work.js): { facts: { pieces, specks, base, spacing },
 * sheet (PNG bytes: six views, the pieces lettered), closeups: { letter: PNG } for the lettered pieces but the first }.
 */
export function prepareForAi(jobDir, { closeups = true } = {}) {
  const facts = piecesForAi(jobDir)
  const sheet = piecePictures(facts)[0].png
  const close = {}
  if (closeups) {
    for (const p of facts.pieces.slice(1, 8)) {
      const pad = Math.max(...p.size) * 0.4 + 5 * facts.spacing
      close[p.letter] = piecePictures(facts, { min: p.min, max: p.max, pad, labels: [{ text: p.letter, at: p.at }] }, [])[0].png
    }
  }
  const { pieces, specks, base, spacing } = facts
  return { facts: { pieces, specks, base, spacing }, sheet, closeups: close }
}

/** Pictures of the cleaned cloud for the assistant (cleanup_render): the lettered sheet, and a close-up of focus. */
export function renderForAi(jobDir, focus = null) {
  const facts = piecesForAi(jobDir)
  const pics = piecePictures(facts, focus && Array.isArray(focus.min) && Array.isArray(focus.max) ? { min: focus.min.map(Number), max: focus.max.map(Number), pad: 0 } : null)
  return { lines: pieceLines(facts), pngs: pics.map((p) => p.png) }
}

/** The rules' table of pieces, as lines for the model. */
function pieceLines(facts) {
  const lines = facts.pieces.map((p) => `${p.letter}: ${p.count.toLocaleString('en')} points, ${p.size.join(' × ')} mm, its box's centre (${p.centre.map(r1).join(', ')}), a point on it (${p.at.map(r1).join(', ')}); the rules say ${p.kind === 'marker' ? (p.mat ? 'the marker mat (a piece of it)' : 'a marker block') : p.kind} (sure ${+Number(p.sure).toFixed(2)})`)
  if (facts.specks.count) lines.push(`Not lettered: ${facts.specks.count} specks, ${facts.specks.points.toLocaleString('en')} points together.`)
  lines.push(facts.base ? `Grey: a flat the rules found under it all, taken for the table (normal ${facts.base.normal.map((v) => v.toFixed(2)).join(', ')}).` : 'The rules found no table under it.')
  return lines
}

// ---------------------------------------------------------------- talking to the model

/** One call of the model, the answer's tool call (by name) or its text read as JSON; usage added to spend. */
async function askModel(llm, { system, text, images = [], tool, signal }, spend) {
  const content = [{ type: 'text', text }]
  if (llm.vision) for (const im of images) content.push({ type: 'image', mime: 'image/png', data: b64(im.png) })
  const r = await llm.chat({ system, messages: [{ role: 'user', content }], tools: [tool], signal })
  spend(r.usage)
  const call = r.toolCalls?.find((c) => c.name === tool.name)
  if (call) return call.args ?? {}
  const m = /\{[\s\S]*\}/.exec(r.text ?? '')
  if (m) {
    try {
      return JSON.parse(m[0])
    } catch {
      /* not JSON */
    }
  }
  throw new Error('The AI model did not answer in the form asked.')
}

/** What a model can and cannot do here, said once in its system text. */
const seeing = (llm) => (llm.vision ? 'You are shown pictures of the scan: six views, the pieces coloured and lettered, and a scale bar.' : 'You cannot see pictures here: judge from the figures given.')

// ---------------------------------------------------------------- K33: which is the part?

const LABEL_TOOL = {
  name: 'label_pieces',
  description: 'Say what each lettered piece of the scan is.',
  parameters: {
    type: 'object',
    properties: {
      pieces: {
        type: 'array',
        items: {
          type: 'object',
          properties: { letter: { type: 'string' }, kind: { type: 'string', enum: KINDS }, sure: { type: 'number', description: '0 to 1' }, why: { type: 'string' } },
          required: ['letter', 'kind', 'sure'],
        },
      },
      tableIsTable: { type: 'boolean', description: 'The grey flat the rules found is the table or turntable the part stood on (not a face of the part).' },
    },
    required: ['pieces'],
  },
}

/**
 * Which of these is the part (K33): the model labels each lettered piece, and its answer is set beside the rules'.
 * Returns { pieces: [{ letter, k, at, count, rules, rulesSure, model, sure, why, agree }], base: { rules, model, agree
 * }, steps (what to apply: agreed and sure), ask (pieces where they differ, or either is unsure, large enough to
 * matter), pictures }.
 */
export async function whichIsPart({ llm, prep, description = '', signal, spend = () => {} }) {
  const facts = prep.facts
  const pictures = [{ name: 'views', png: prep.sheet }]
  const a = await askModel(
    llm,
    {
      system: `You help clean a 3D scan before it is modelled in CAD. ${seeing(llm)} Each lettered piece is one connected group of points. Say what each is: the part being scanned (one piece, or a few if it is in parts), or what is not the part — the table or turntable, a clamp, a hand, putty or wax holding it, the background, a fixture, a marker block (a small many-sided block with tracking stickers on its faces, set round the part; a few may be joined by bits of the mat under them), a loose speck. Be sure only where it is plain; a piece the rules call loose may still be a small feature of the part.`,
      text: [`The part, in the person's words: ${description.trim() || '(not described)'}`, 'The pieces as the rules see them:', ...pieceLines(facts), 'Call label_pieces once, a line for each letter.'].join('\n'),
      images: pictures,
      tool: LABEL_TOOL,
      signal,
    },
    spend,
  )
  const said = new Map((Array.isArray(a.pieces) ? a.pieces : []).map((p) => [String(p.letter ?? '').toUpperCase(), p]))
  const isPart = (kind) => kind === 'part'
  const partCount = facts.pieces[0]?.count ?? 1
  const pieces = facts.pieces.map((p) => {
    const m = said.get(p.letter)
    const model = KINDS.includes(m?.kind) ? m.kind : 'unknown'
    const sure = Math.max(0, Math.min(1, Number(m?.sure) || 0))
    // The rules' 'unknown' has no opinion: it never agrees; the model's alone never removes a piece without asking.
    const agree = p.kind !== 'unknown' && model !== 'unknown' && isPart(p.kind) === isPart(model)
    return { letter: p.letter, k: p.k, at: p.at, count: p.count, size: p.size, rules: p.kind, rulesSure: p.sure, model, sure, why: String(m?.why ?? '').slice(0, 300), agree }
  })
  // The rules give a fixture 0.5 and a speck near 1: either, set beside a sure model saying the same, is enough.
  const gone = pieces.filter((p) => p.agree && !isPart(p.model) && p.sure >= SURE && p.rulesSure >= RULES_SURE)
  const steps = []
  if (gone.length) {
    const parts = gone.map((p) => ({ kind: 'piece', point: p.at }))
    steps.push({ op: 'delete', params: { selection: parts.length === 1 ? parts[0] : { kind: 'many', parts: parts.slice(0, 50), op: 'or' }, note: `Not the part, by the rules and the AI model: ${gone.map((p) => `${p.letter} (${p.model})`).join(', ')}` } })
  }
  const base = { rules: Boolean(facts.base), model: a.tableIsTable === true, agree: Boolean(facts.base) && a.tableIsTable === true }
  if (base.agree) steps.unshift({ op: 'base', params: { note: 'The table, by the rules and the AI model' } })
  // Asked once, with a picture: where they differ or either is unsure, for a piece of some size.
  const ask = pieces.filter((p) => !gone.includes(p) && !(p.agree && isPart(p.model) && p.sure >= SURE) && p.count >= 0.01 * partCount).slice(0, 6)
  for (const q of ask) if (prep.closeups[q.letter]) q.picture = b64(prep.closeups[q.letter])
  return { pieces, base, steps, ask, pictures: pictures.map((p) => ({ name: p.name, data: b64(p.png) })) }
}

// ---------------------------------------------------------------- K34: ask in words

const STEPS_TOOL = {
  name: 'propose_steps',
  description: 'The steps that do what was asked, in order, for the person to look at and keep.',
  parameters: {
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: { list: { type: 'string', enum: ['cloud', 'mesh'] }, op: { type: 'string' }, params: { type: 'object' }, note: { type: 'string', description: 'What it does, in a few words, for the list.' } },
          required: ['op', 'params'],
        },
      },
      answer: { type: 'string', description: 'A sentence for the person: what these do, or why nothing can.' },
    },
    required: ['steps', 'answer'],
  },
}

/**
 * The cleanup as the model is told it: its scans, steps, the result's size, the mesh's holes. hideNames: each scan
 * named "scan k", not by its file (Settings' "Keep names out of what the AI model reads").
 */
export function stateLines(state, { hideNames = false } = {}) {
  const lines = []
  const b = state.current?.bounds
  lines.push(`Scans: ${state.scans.map((s) => `${s.k}: ${hideNames ? `scan ${s.k}` : s.name}, ${s.count.toLocaleString('en')} points`).join('; ')}.`)
  if (b) lines.push(`The cleaned cloud: ${state.current.count.toLocaleString('en')} points, from (${b.min.map(r1).join(', ')}) to (${b.max.map(r1).join(', ')}) mm.`)
  lines.push(state.steps.length ? 'Its steps:' : 'No steps yet.')
  const did = new Map((state.current?.steps ?? []).map((s) => [s.id, s]))
  for (const s of state.steps) {
    const d = did.get(s.id)
    lines.push(`- ${s.id} ${s.op}${s.enabled ? '' : ' (off)'} ${JSON.stringify(s.params)}${d ? `: ${d.error ? `not applied (${d.error})` : `${d.before - d.after} points taken`}` : ''}`)
  }
  const holes = state.mesh?.current?.holes?.list ?? []
  if (state.mesh?.current) lines.push(`The mesh: ${state.mesh.current.triangles} triangles, ${state.mesh.current.closed ? 'closed' : `${holes.length} open rims`}.`)
  for (const h of holes.slice(0, 20)) lines.push(`- hole ${h.number}: ${r1(h.across)} mm across at (${h.centre.map(r1).join(', ')})${h.fill ? ', filled' : ''}`)
  // What the one click was unsure of (CLEANUP.md K81), where the view has it: each to be answered.
  if (state.findings?.length) {
    lines.push(`Unsure of, ${state.findings.filter((f) => !f.answered).length} of ${state.findings.length} still open:`)
    for (const f of state.findings) lines.push(`- ${f.id}: ${f.words}${f.at ? `, at (${f.at.map(r1).join(', ')})` : ''}: ${f.answered ? `answered ${f.answered}` : `answers: ${f.answers.join(', ')}${f.tool ? ` (or by steps of your own)` : ''}`}`)
  }
  if (state.mesh?.steps?.length) lines.push(`Mesh steps: ${state.mesh.steps.map((s) => `${s.op} ${JSON.stringify(s.params)}`).join('; ')}.`)
  return lines
}

const OPS_TEXT = () =>
  [
    'Cloud steps (list "cloud"):',
    ...Object.keys(OPS).map((op) => `- ${op}: ${OP_SCHEMA[op] ?? ''}`),
    'Mesh steps (list "mesh", for a mesh made from the cloud):',
    ...Object.keys(MESH_OPS).map((op) => `- ${op}: ${MESH_SCHEMA[op] ?? ''}`),
    SELECTIONS,
  ].join('\n')

/** Steps checked as the list checks them: { ok: [{ list, op, params }], refused: [{ op, why }] }. */
export function checkProposed(list) {
  const ok = []
  const refused = []
  for (const s of Array.isArray(list) ? list.slice(0, 20) : []) {
    const where = s?.list === 'mesh' ? 'mesh' : 'cloud'
    const params = { ...(s?.params && typeof s.params === 'object' ? s.params : {}), ...(s?.note ? { note: String(s.note) } : {}) }
    try {
      const checked = where === 'mesh' ? checkMeshStep(String(s?.op), params) : checkStep(String(s?.op), params)
      ok.push({ list: where, op: String(s.op), params: checked })
    } catch (err) {
      refused.push({ op: String(s?.op ?? '?'), why: err.message })
    }
  }
  return { ok, refused }
}

/**
 * Ask in words (K34): an instruction ("take off the clamp on the left", "that hole at the top is real, leave it open")
 * made into steps by the model, checked. Returns { steps, refused, answer }.
 */
export async function askInWords({ llm, prep, state, text, signal, spend = () => {}, hideNames = false }) {
  const facts = prep.facts
  const a = await askModel(
    llm,
    {
      system: `You turn a person's words about cleaning a 3D scan into steps in its list. ${seeing(llm)} Only steps from the list below; places in mm, as the pieces' points and the views show them (z is up). Where nothing in the list does what is asked, propose no step and say so in the answer. A hole asked to be left open: no step fills it — say that the mesh's fill leaves it, if it is over the size filled.\n\n${OPS_TEXT()}`,
      text: [`The person asks: ${String(text).slice(0, 2000)}`, '', ...stateLines(state, { hideNames }), '', 'Its pieces:', ...pieceLines(facts), 'Call propose_steps once.'].join('\n'),
      images: [{ png: prep.sheet }],
      tool: STEPS_TOOL,
      signal,
    },
    spend,
  )
  const { ok, refused } = checkProposed(a.steps)
  return { steps: ok, refused, answer: String(a.answer ?? '').slice(0, 1000) }
}

// ---------------------------------------------------------------- K36: a second look

const LOOK_TOOL = {
  name: 'judge',
  description: 'Say what each numbered close-up shows.',
  parameters: {
    type: 'object',
    properties: { items: { type: 'array', items: { type: 'object', properties: { n: { type: 'number' }, is: { type: 'string' }, sure: { type: 'number' }, why: { type: 'string' } }, required: ['n', 'is'] } } },
    required: ['items'],
  },
}

/**
 * The places a second look is for (K36), worked out in a worker: marker dots the finder doubted, and the mesh's open
 * holes not filled, each with a close-up. Returns { items: [{ what ('dot' | 'hole'), at, d?, number?, across? }],
 * images: [PNG] }.
 */
/**
 * Patches both smooth and noisy (CLEANUP.md K36): where the points scatter off their local plane well past the scan's
 * own noise, over an area — an edge or a corner scatters too, but along a line round nothing, and is left out. Each
 * is a texture of the part (leave it) or the scanner's noise (smooth only there): for the model to say. On the first
 * `sample` points (an even sample). Returns [{ at (its middle), radius, points }], the largest first, at most `max`.
 */
export function roughPatches(cloud, { sample = 200000, max = 3 } = {}) {
  const n = Math.min(cloud.count, sample)
  if (n < 2000) return []
  const c = { count: n, positions: cloud.positions.subarray(0, n * 3) }
  const sp = spacingOf(c.positions, n)
  const fits = localFits(c, gridFor(c, sp), 12)
  const sc = Array.from(fits.scatter).filter(Number.isFinite).sort((a, b) => a - b)
  const median = sc[Math.floor(sc.length / 2)] ?? 0
  const over = Math.max(3 * median, 0.03)
  const rough = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (fits.scatter[i] > over && Number.isFinite(fits.scatter[i])) rough[i] = 1
  const comp = components(c, 3 * sp, rough)
  const P = c.positions
  const out = []
  for (let k = 0; k < comp.sizes.length && out.length < max; k++) {
    if (comp.sizes[k] < 150) break
    const idx = []
    for (let i = 0; i < n; i++) if (comp.labels[i] === k) idx.push(i)
    const m = [0, 0, 0]
    for (const i of idx) for (let a = 0; a < 3; a++) m[a] += P[3 * i + a] / idx.length
    // Filled, not hollow: seen across its own plane, a patch covers most of its footprint, where an edge or an outline
    // covers a band round an empty middle. Cells two spacings wide, against the ellipse its points span; a patch from
    // 60 % of it.
    const cov = [0, 0, 0, 0, 0, 0]
    for (const i of idx) {
      const d = [P[3 * i] - m[0], P[3 * i + 1] - m[1], P[3 * i + 2] - m[2]]
      cov[0] += d[0] * d[0]
      cov[1] += d[0] * d[1]
      cov[2] += d[0] * d[2]
      cov[3] += d[1] * d[1]
      cov[4] += d[1] * d[2]
      cov[5] += d[2] * d[2]
    }
    const { vectors } = eigen3(cov)
    // The two widest directions (eigenvalues ascending: the last two vectors).
    const ax = vectors[2]
    const ay = vectors[1]
    const cell = 2 * sp
    const cells = new Set()
    let lo = [Infinity, Infinity]
    let hi = [-Infinity, -Infinity]
    let r = 0
    for (const i of idx) {
      const d = [P[3 * i] - m[0], P[3 * i + 1] - m[1], P[3 * i + 2] - m[2]]
      const u = d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]
      const v = d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2]
      cells.add(`${Math.floor(u / cell)},${Math.floor(v / cell)}`)
      lo = [Math.min(lo[0], u), Math.min(lo[1], v)]
      hi = [Math.max(hi[0], u), Math.max(hi[1], v)]
      r = Math.max(r, Math.hypot(...d))
    }
    const footprint = (Math.PI / 4) * Math.max(cell, hi[0] - lo[0]) * Math.max(cell, hi[1] - lo[1])
    if (cells.size * cell * cell < 0.6 * footprint) continue
    // And points round its middle, which a small ring (a bore's rim) has none of: within a third of its narrower half.
    const near = 0.35 * Math.min(hi[0] - lo[0], hi[1] - lo[1]) / 2
    let mid = 0
    for (const i of idx) {
      const d = [P[3 * i] - m[0], P[3 * i + 1] - m[1], P[3 * i + 2] - m[2]]
      if (Math.hypot(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2], d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2]) < near) mid++
    }
    if (mid < 0.03 * idx.length) continue
    out.push({ at: m.map((v) => +v.toFixed(2)), radius: +r.toFixed(2), points: idx.length })
  }
  return out
}

export function lookItems(jobDir, state) {
  const whole = readCloud(resultFile(jobDir))
  const items = []
  try {
    for (const d of findDotsOffBase(whole).dots.filter((x) => x.doubtful).slice(0, 6)) items.push({ what: 'dot', at: d.centre, d: d.d, half: Math.max(4, d.d * 1.5) })
  } catch {
    /* no dots to doubt */
  }
  for (const h of (state.mesh?.current?.holes?.list ?? []).filter((x) => !x.fill).slice(0, 8 - items.length)) items.push({ what: 'hole', at: h.centre, number: h.number, across: h.across, half: Math.max(3, h.across * 0.8) })
  for (const r of roughPatches(whole, { max: Math.max(0, Math.min(3, 10 - items.length)) })) items.push({ what: 'rough', at: r.at, radius: r.radius, half: Math.max(4, r.radius * 1.3) })
  const n = Math.min(whole.count, 600000)
  const cloud = { count: n, positions: whole.positions.subarray(0, n * 3), colors: whole.colors?.subarray(0, n * 3) ?? null }
  const images = items.map((it, i) => picturesOf(cloud, { views: [], focus: { min: it.at.map((v) => v - it.half), max: it.at.map((v) => v + it.half), labels: [{ text: String(i + 1), at: it.at }] } }).find((p) => p.name === 'close').png)
  return { items, images }
}

/**
 * A second look at doubtful places (K36): the model sees each close up and says which it is and why; each answer is
 * a suggestion with the step it would add. look: lookItems'. Returns { items: [{ n, what, at, reach (how far round it
 * goes, mm), number, is, sure, why, step }] }.
 */
export async function secondLook({ llm, look, signal, spend = () => {} }) {
  const { items, images } = look
  if (!items.length) return { items: [] }
  const lines = items.map((it, i) =>
    it.what === 'dot'
      ? `${i + 1}: a round mark ${it.d} mm across at (${it.at.map(r1).join(', ')}) — a scanner's marker dot (is: "marker") or a feature of the part (is: "feature")?`
      : it.what === 'rough'
        ? `${i + 1}: a patch about ${r1(2 * it.radius)} mm across at (${it.at.map(r1).join(', ')}) where the points scatter more than round it — a texture of the part, knurling or a cast or printed surface, to leave (is: "texture"), or the scanner's noise, to smooth there only (is: "noise")?`
        : `${i + 1}: an open hole in the mesh, ${r1(it.across)} mm across at (${it.at.map(r1).join(', ')}) — a gap the scan missed, to fill (is: "fill"), or a real opening of the part (is: "open")?`,
  )
  const a = await askModel(
    llm,
    {
      system: `You take a second look at places in a 3D scan the rules could not decide. ${seeing(llm)} Close-up ${items.length === 1 ? 'picture' : 'pictures'} in the order numbered, each from three sides.`,
      text: [...lines, 'Call judge once, an answer for each number.'].join('\n'),
      images: images.map((png) => ({ png })),
      tool: LOOK_TOOL,
      signal,
    },
    spend,
  )
  const said = new Map((Array.isArray(a.items) ? a.items : []).map((x) => [Number(x.n), x]))
  return {
    items: items.map((it, i) => {
      const m = said.get(i + 1) ?? {}
      const is = String(m.is ?? '').toLowerCase()
      let step = null
      if (it.what === 'dot') step = is === 'marker' ? { list: 'cloud', op: 'markers', params: { add: [{ centre: it.at, d: it.d }] } } : is === 'feature' ? { list: 'cloud', op: 'markers', params: { reject: [it.at] } } : null
      else if (it.what === 'rough') step = is === 'noise' ? { list: 'cloud', op: 'smooth', params: { strength: 0.7, selection: { kind: 'sphere', centre: it.at, radius: it.radius }, note: 'scanner noise there' } } : null
      else if (is === 'fill') step = { list: 'mesh', op: 'fillHoles', params: { holes: [it.number], patch: 'tangent' } }
      return { n: i + 1, what: it.what, at: it.at, reach: it.radius ?? (it.d ?? it.across) / 2, number: it.number ?? null, is: is || 'unknown', sure: Math.max(0, Math.min(1, Number(m.sure) || 0)), why: String(m.why ?? '').slice(0, 300), step }
    }),
  }
}

// ---------------------------------------------------------------- K35: the assistant

/** The cleanup's tools for a model: what it can read and change. */
export function cleanupTools() {
  return [
    { name: 'cleanup_state', description: 'The cleanup as it stands: its scans, its steps and what each did, the cleaned cloud\'s size, the mesh and its holes.', parameters: { type: 'object', properties: {} } },
    {
      name: 'cleanup_render',
      description: 'Pictures of the cleaned cloud: six views, its pieces coloured and lettered with their table; with focus, a close-up of that box from three sides.',
      parameters: { type: 'object', properties: { focus: { type: 'object', properties: { min: { type: 'array', items: { type: 'number' } }, max: { type: 'array', items: { type: 'number' } } } } } },
    },
    {
      name: 'cleanup_apply',
      description: `Add a step to the list, played at once; answers with what it did. ${OPS_TEXT()}`,
      parameters: { type: 'object', properties: { list: { type: 'string', enum: ['cloud', 'mesh'] }, op: { type: 'string' }, params: { type: 'object' }, note: { type: 'string' } }, required: ['op', 'params'] },
    },
    { name: 'cleanup_undo', description: 'Take back the last change to the list.', parameters: { type: 'object', properties: {} } },
    { name: 'cleanup_finish', description: 'Done: say in a few sentences what was cleaned and what was left, and why.', parameters: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] } },
  ]
}

/**
 * The cleanup assistant (K35): the model works the list with the tools, until it finishes or a limit is reached —
 * turns (maxTurns), spend (maxCost, $; 0 for none). on: { state(), render(focus) → { text, images }, apply(step) →
 * text, undo() → text }. Returns { summary, turns, stoppedBy: null | 'turns' | 'spend', changes }.
 */
export async function runAssistant({ llm, ask = '', description = '', on, maxTurns = 30, maxCost = 0, signal, spend = () => {}, log = () => {} }) {
  const system = `You clean a 3D scan before it is modelled in CAD, with the tools given. ${llm.vision ? 'cleanup_render shows you pictures.' : 'You cannot see pictures here: use the figures.'} Look first (cleanup_state, cleanup_render), then add steps one at a time and check what each did; undo a step that took the part. Take away only what is plainly not the part — the table, clamps, hands, putty, background, loose specks, doubled layers, marker dots — and leave the part's own surface, holes and edges. Then call cleanup_finish.`
  const messages = [{ role: 'user', content: [{ type: 'text', text: [`The part, in the person's words: ${description.trim() || '(not described)'}`, ask.trim() ? `The person asks: ${ask.trim().slice(0, 2000)}` : 'Clean it as it needs.'].join('\n') }] }]
  let cost = 0
  let changes = 0
  const tools = cleanupTools()
  for (let turn = 1; turn <= maxTurns; turn++) {
    const r = await llm.chat({ system, messages, tools, signal })
    spend(r.usage)
    cost += Number(r.usage?.cost) || 0
    messages.push({ role: 'assistant', text: r.text ?? '', toolCalls: r.toolCalls ?? [], raw: r.raw })
    if (!r.toolCalls?.length) return { summary: (r.text ?? '').trim() || 'The AI model stopped without a word.', turns: turn, stoppedBy: null, changes }
    const results = []
    const images = []
    let finished = null
    for (const c of r.toolCalls) {
      let content
      try {
        if (c.name === 'cleanup_state') content = await on.state()
        else if (c.name === 'cleanup_render') {
          const p = await on.render(c.args?.focus ?? null)
          content = p.text
          images.push(...p.images)
        } else if (c.name === 'cleanup_apply') {
          content = await on.apply({ list: c.args?.list === 'mesh' ? 'mesh' : 'cloud', op: String(c.args?.op ?? ''), params: { ...(c.args?.params ?? {}), ...(c.args?.note ? { note: String(c.args.note) } : {}) } })
          changes++
        } else if (c.name === 'cleanup_undo') {
          content = await on.undo()
          changes++
        } else if (c.name === 'cleanup_finish') {
          finished = String(c.args?.summary ?? '').trim()
          content = 'Finished.'
        } else content = `No tool ${c.name}.`
      } catch (err) {
        content = `Refused: ${err.message}`
      }
      log(`${c.name}${c.name === 'cleanup_apply' ? ` ${c.args?.op}` : ''}: ${String(content).split('\n')[0].slice(0, 200)}`)
      results.push({ id: c.id, content: String(content) })
    }
    messages.push({ role: 'tool', results, images: llm.vision ? images.map((png) => ({ mime: 'image/png', data: b64(png) })) : [] })
    if (finished !== null) return { summary: finished || 'Finished.', turns: turn, stoppedBy: null, changes }
    if (maxCost > 0 && cost >= maxCost) return { summary: `Stopped at the spend limit ($${maxCost.toFixed(2)}) after ${turn} turns.`, turns: turn, stoppedBy: 'spend', changes }
  }
  return { summary: `Stopped after ${maxTurns} turns, the limit.`, turns: maxTurns, stoppedBy: 'turns', changes }
}
