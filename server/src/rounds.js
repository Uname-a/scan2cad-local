// SPDX-License-Identifier: AGPL-3.0-only
// The built-in route's rounds, read off the scan on the edges its profiles
// left sharp (ROADMAP A7): one radius along an edge, or one that runs evenly
// from one end of it to the other — a casting's corner, a rib blended into a
// plate — where the scan bears that out.
//
// Banana Scan reads a round in cuts across the edge (reverse.body.fillet_read).
// Every edge is read at a few places first; one whose places do not agree is
// read again at more. Its radius runs along it only where a line through the
// places explains them far better than one number and the two ends differ by
// more than a drawing would leave unsaid; else it is the places' median, as
// before. Each running round is a feature of its own with a radius for each
// end, so that one the kernel will not build costs no other its round: that
// edge then gets the one radius.

/** Places read along an edge whose first places do not agree (the engine reads 9 at most). */
export const PLACES = 9
/** The ends differ by this at least, mm, and by this share of the mean: less is one radius. */
const RUN_MM = 0.4
const RUN_SHARE = 0.2
/** The line leaves at most this share of what one number leaves, and no more than this, mm, or this share of the mean. */
const LEFT_SHARE = 0.4
const LEFT_MM = 0.08
const LEFT_OF_MEAN = 0.08
/** Places that must have read, and how much of the edge they span. */
const MIN_READ = 5
const MIN_SPAN = 0.35
/** Ends of running rounds within this of each other are one end, mm. */
const SAME_END = 0.01
/** A radius at least, mm: under it the end is left to the one radius. */
const MIN_R = 0.1

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** A radius as built: to the half millimetre where the reading lies by it, else to 0.05 mm. */
export function roundSize(r, within = 0.1) {
  const half = Math.round(r * 2) / 2
  if (half > 0 && Math.abs(half - r) <= within) return half
  return Math.max(0.05, Math.round(r * 20) / 20)
}

/** The line through an edge's places, as radius over t (0 at its first end): { a, b, rms, oneRms, n, span }, or null with too few. */
export function radiusLine(stations, radii) {
  const read = (stations ?? []).map((s, i) => ({ t: Number(s.t), r: radii?.[i] })).filter((x) => Number.isFinite(x.t) && Number.isFinite(x.r))
  const n = read.length
  if (n < 3) return null
  const fit = (pts) => {
    const tm = pts.reduce((s, x) => s + x.t, 0) / pts.length
    const rm = pts.reduce((s, x) => s + x.r, 0) / pts.length
    const tt = pts.reduce((s, x) => s + (x.t - tm) ** 2, 0)
    const k = tt > 1e-9 ? pts.reduce((s, x) => s + (x.t - tm) * (x.r - rm), 0) / tt : 0
    return (t) => rm + k * (t - tm)
  }
  // A chip or a blob at one place of many does not decide it: the worst is left out where five others stand.
  let pts = read
  if (n > MIN_READ) {
    const at = fit(read)
    const worst = read.reduce((w, x) => (Math.abs(x.r - at(x.t)) > Math.abs(w.r - at(w.t)) ? x : w))
    pts = read.filter((x) => x !== worst)
  }
  const at = fit(pts)
  const sorted = pts.map((x) => x.r).sort((p, q) => p - q)
  const median = sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
  const rmsOf = (f) => Math.sqrt(pts.reduce((s, x) => s + (x.r - f(x.t)) ** 2, 0) / pts.length)
  const ts = read.map((x) => x.t)
  return { a: at(0), b: at(1), median, rms: rmsOf(at), oneRms: rmsOf(() => median), n, span: Math.max(...ts) - Math.min(...ts) }
}

/** Whether a radius runs along its edge: [first end, other], as read, or null where one number says it. */
export function runsAlong(line) {
  if (!line || line.n < MIN_READ || line.span < MIN_SPAN) return null
  const mean = (line.a + line.b) / 2
  if (!(line.a > MIN_R && line.b > MIN_R)) return null
  if (Math.abs(line.b - line.a) < Math.max(RUN_MM, RUN_SHARE * mean)) return null
  if (line.rms > LEFT_SHARE * line.oneRms || line.rms > Math.max(LEFT_MM, LEFT_OF_MEAN * mean)) return null
  return [line.a, line.b]
}

/**
 * What the readings come to: { running: [{ mid, radius: [first end, other], ends, plain }], one: [{ mid, radius }] }.
 * first: the edges as read at a few places; more: the same edges read at PLACES, by their middle. endsOf(mid): the
 * edge's ends, or null.
 */
export function roundsRead(first, more, { skip = () => false, endsOf = () => null } = {}) {
  const at = (mid) => more.find((e) => Array.isArray(e.mid) && dist(e.mid, mid) < 1e-3)
  const running = []
  const one = []
  for (const e of first) {
    if (!Array.isArray(e.mid) || skip(e.mid)) continue
    const again = at(e.mid)
    const run = again?.stations ? runsAlong(radiusLine(again.stations, again.radii)) : null
    if (run) {
      // plain: the one radius the edge has where the running round will not build, as it is read without it.
      running.push({ mid: e.mid, radius: run.map((r) => roundSize(r)), ends: endsOf(e.mid), plain: e.round ? Number(e.nominal ?? e.radius) || null : null })
      continue
    }
    if (!e.round) continue
    const r = Number(e.nominal ?? e.radius)
    if (r > 0) one.push({ mid: e.mid, radius: r })
  }
  meet(running, one, endsOf)
  return { running, one }
}

/** Ends of running rounds that lie on each other take one radius: on a tangent chain it cannot jump. A plain round ending there gives it its own. */
function meet(running, one, endsOf) {
  const plain = one.flatMap((o) => (endsOf(o.mid) ?? []).map((p) => ({ p, r: o.radius })))
  const ends = running.flatMap((e) => (e.ends ?? []).map((p, k) => ({ e, k, p })))
  for (const x of ends) {
    const beside = ends.filter((y) => dist(x.p, y.p) < SAME_END)
    const held = plain.find((q) => dist(q.p, x.p) < SAME_END && Math.abs(q.r - x.e.radius[x.k]) <= 0.35)
    const r = held ? held.r : beside.length > 1 ? roundSize(beside.reduce((s, y) => s + y.e.radius[y.k], 0) / beside.length) : null
    if (r) for (const y of beside) if (Math.abs(y.e.radius[y.k] - r) <= 0.6) y.e.radius[y.k] = r
  }
}

/** The edges worth a closer look: a round whose few places spread, or one read at some places only. */
export const unsure = (edges) =>
  edges.filter((e) => {
    const r = (e.radii ?? []).filter(Number.isFinite)
    if (r.length < 2) return false
    const spread = Math.max(...r) - Math.min(...r)
    return spread > Math.max(0.15, 0.08 * (r.reduce((s, x) => s + x, 0) / r.length))
  })

/** The rounds the scan shows on a body's sharp edges: { running, one } (roundsRead). */
export async function readRounds({ tryCall, body, exclude = null, where = null, skip = () => false }) {
  const pick = { sharp: true, ...(where ?? {}), ...(exclude ? { exclude } : {}) }
  const read = (await tryCall('reverse_body_fillet_read', { body, edges: [pick] }))?.json?.edges ?? []
  const look = unsure(read).filter((e) => Array.isArray(e.mid) && !skip(e.mid))
  let more = []
  let ends = new Map()
  if (look.length) {
    more = (await tryCall('reverse_body_fillet_read', { body, edges: look.map((e) => ({ through: { at: e.mid } })), stations: PLACES }, { quiet: true }))?.json?.edges ?? []
    ends = await edgeEnds(tryCall, body)
  }
  return roundsRead(read, more, { skip, endsOf: (mid) => ends.get(key(mid)) ?? null })
}

/**
 * Those rounds built: [{ radius, edges, feature }] for those of one radius and [{ variable: [first end, other], edges: 1,
 * feature }] for those that run, first. taken: names the tree has already (added to). built: filled with the features
 * that built, as they were asked for (putBack).
 */
export async function buildRounds({ tryCall, body, running, one, taken = new Set(), built = [], log = () => {} }) {
  const free = (name) => {
    for (let k = 1; ; k++) {
      const n = k > 1 ? `${name} (${k})` : name
      if (!taken.has(n)) return taken.add(n) && n
    }
  }
  const made = []
  const fallen = []
  for (const e of running) {
    const feature = free(`Round R${e.radius[0]}–R${e.radius[1]}`)
    const f = { kind: 'fillet', name: feature, body, edges: [{ edge: { through: { at: e.mid } }, radius: e.radius }] }
    const ok = await add(tryCall, f)
    if (ok) {
      built.push(f)
      made.push({ variable: e.radius, edges: 1, feature })
    } else {
      log(`${feature} would not build on the part: ${e.plain > 0 ? 'one radius along that edge instead' : 'left off'}`)
      if (e.plain > 0) fallen.push({ mid: e.mid, radius: e.plain })
    }
  }
  const groups = new Map()
  for (const o of [...one, ...fallen]) {
    const k = o.radius.toFixed(2)
    if (!groups.has(k)) groups.set(k, [])
    // By a point on the edge, not its index: each fillet renumbers the edges.
    groups.get(k).push({ through: { at: o.mid } })
  }
  for (const [r, edges] of groups) {
    const feature = free(`Round R${r}`)
    // A round the kernel will not build (faces beside it too narrow, a corner it cannot close) is taken off, not left failed in the tree.
    const f = { kind: 'fillet', name: feature, body, edges, radius: Number(r) }
    const ok = await add(tryCall, f)
    if (ok) {
      built.push(f)
      made.push({ radius: Number(r), edges: edges.length, feature })
    }
    // Not tried on fewer of its edges: where the kernel refuses one, the reading is as often a bevel taken for a round, and
    // the rounds that do build keep the chamfer from its edges (the bench's block: 92.5 % with its chamfers, 88.1 % so).
    else if (ok === false) log(`Round R${r} would not build on the part: left off`)
  }
  if (made.length) {
    const runs = made.filter((m) => m.variable)
    log(`Added ${made.length} round${made.length === 1 ? '' : 's'} read off the scan${runs.length ? `, ${runs.length} of them running along ${runs.length === 1 ? 'its edge' : 'their edges'}: ${runs.map((m) => `R${m.variable[0]} to R${m.variable[1]}`).join(', ')}` : ''}`)
  }
  return made
}

// ---- A profile's corners left sharp -----------------------------------------

const CORNER_DEG = [20, 160]
const TANGENT_DEG = 10

/** The arcs of a sketch that round a corner between two lines: [{ arc, r, ends: [{ entity, at }, { entity, at }] }], the lines' ends they join. */
export function cornerArcs(sketch) {
  const of = new Map((sketch?.entities ?? []).map((e) => [e.id, e]))
  const at = (e, k) => (e.kind === 'line' ? e[k] : [e.c[0] + e.r * Math.cos(e.start + (k === 'b' ? e.sweep : 0)), e.c[1] + e.r * Math.sin(e.start + (k === 'b' ? e.sweep : 0))])
  const out = []
  for (const e of of.values()) {
    if (e.kind !== 'arc' || e.construction || e.projected) continue
    const sweep = (Math.abs(e.sweep) * 180) / Math.PI
    if (sweep < CORNER_DEG[0] || sweep > CORNER_DEG[1]) continue
    const ends = ['a', 'b'].map((k) => {
      const joins = (sketch.constraints ?? []).flatMap((c) => (c.kind !== 'coincident' ? [] : c.p.entity === e.id && c.p.at === k ? [c.q] : c.q.entity === e.id && c.q.at === k ? [c.p] : []))
      const line = joins.length === 1 ? of.get(joins[0].entity) : null
      if (line?.kind !== 'line' || line.construction || line.projected || !['a', 'b'].includes(joins[0].at)) return null
      // The line runs into the arc square to its radius there.
      const p = at(e, k)
      const d = [line.b[0] - line.a[0], line.b[1] - line.a[1]]
      const u = [p[0] - e.c[0], p[1] - e.c[1]]
      const off = Math.abs(d[0] * u[0] + d[1] * u[1]) / ((Math.hypot(...d) || 1) * (Math.hypot(...u) || 1))
      return off <= Math.sin((TANGENT_DEG * Math.PI) / 180) ? { entity: line.id, at: joins[0].at } : null
    })
    if (ends[0] && ends[1] && ends[0].entity !== ends[1].entity) out.push({ arc: e.id, r: e.r, ends })
  }
  return out
}

/** A line this short, mm, between two walls is a bevel noise left the fit in a corner's place; two lines within this many degrees, and this near one line, mm, are one wall. */
const BEVEL_MM = 1.5
const ONE_WALL_DEG = 1.5
const ONE_WALL_MM = 0.15
/** A line under this, mm, has no direction to go by. */
const SPECK_MM = 0.5

/**
 * The corners of one closed outline as a noisy scan leaves its fit: walked round from wall to wall, all there is between
 * two — an arc, one in two pieces, a sliver of a line, a wall's own line broken in two — is the corner they make. As
 * cornerArcs gives them, with what else goes (rest: [ids]); [] where the sketch is no one loop. A longer bevel, a bend past
 * CORNER_DEG and a curved wall are left as they are.
 */
export function outlineCorners(sketch) {
  const of = new Map((sketch?.entities ?? []).filter((e) => (e.kind === 'line' || e.kind === 'arc') && !e.construction && !e.projected).map((e) => [e.id, e]))
  if (of.size < 3 || of.size !== (sketch.entities ?? []).filter((e) => !e.construction && !e.projected).length) return []
  const mates = new Map()
  for (const c of sketch.constraints ?? [])
    if (c.kind === 'coincident' && of.has(c.p.entity) && of.has(c.q.entity) && [c.p.at, c.q.at].every((k) => k === 'a' || k === 'b'))
      for (const [p, q] of [[c.p, c.q], [c.q, c.p]]) mates.set(`${p.entity} ${p.at}`, [...(mates.get(`${p.entity} ${p.at}`) ?? []), q])
  // Each piece in turn round the loop, with the end it is come in at.
  const loop = []
  let at = { entity: of.keys().next().value, at: 'a' }
  do {
    loop.push(at)
    const next = mates.get(`${at.entity} ${at.at === 'a' ? 'b' : 'a'}`)
    if (next?.length !== 1) return []
    at = next[0]
  } while (at.entity !== loop[0].entity && loop.length <= of.size)
  if (loop.length !== of.size) return []
  const pieces = loop.map(({ entity, at: from }) => {
    const e = of.get(entity)
    const way = e.kind === 'line' ? (Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]) * 180) / Math.PI + (from === 'a' ? 0 : 180) : null
    return { e, from, to: from === 'a' ? 'b' : 'a', way, long: e.kind === 'line' ? dist([...e.a, 0], [...e.b, 0]) : 0 }
  })
  const turn = (a, b) => ((((b - a) % 360) + 540) % 360) - 180
  let walls = pieces.filter((p) => p.long > BEVEL_MM)
  // Of the lines of one wall the longest is the wall.
  for (let k = 0; walls.length > 2 && k < walls.length; ) {
    const next = walls[(k + 1) % walls.length]
    if (Math.abs(turn(walls[k].way, next.way)) > ONE_WALL_DEG || aside(walls[k], next) > ONE_WALL_MM || between(walls[k], next).some((p) => p.e.kind === 'arc' && Math.abs(p.e.sweep) > CORNER_DEG[0] * (Math.PI / 180))) k++
    else walls = walls.filter((w) => w !== (walls[k].long < next.long ? walls[k] : next))
  }
  // How far the second line's middle lies off the first's, mm.
  function aside({ e: p, long }, { e: q }) {
    const [x, y] = [0, 1].map((j) => (q.a[j] + q.b[j]) / 2 - p.a[j])
    return Math.abs(x * (p.b[1] - p.a[1]) - y * (p.b[0] - p.a[0])) / long
  }
  function between(a, b) {
    const out = []
    for (let k = (pieces.indexOf(a) + 1) % pieces.length; pieces[k] !== b; k = (k + 1) % pieces.length) out.push(pieces[k])
    return out
  }
  if (walls.length < 3) return []
  return walls.flatMap((a, k) => {
    const b = walls[(k + 1) % walls.length]
    const run = between(a, b)
    const bend = Math.abs(turn(a.way, b.way))
    if (!run.length || bend < CORNER_DEG[0] || bend > CORNER_DEG[1]) return []
    // An arc that goes further round than the walls turn is a feature of its own: an ear, a relief.
    if (run.some((p) => p.e.kind === 'arc' && (Math.abs(p.e.sweep) * 180) / Math.PI > bend + TANGENT_DEG)) return []
    const arcs = run.filter((p) => p.e.kind === 'arc').sort((p, q) => Math.abs(q.e.sweep) - Math.abs(p.e.sweep))
    // A line in it goes round with the corner: a step in the wall does not.
    const way = Math.sign(turn(a.way, b.way))
    if (run.some((p) => p.long > SPECK_MM && (turn(a.way, p.way) * way < -ONE_WALL_DEG || turn(p.way, b.way) * way < -ONE_WALL_DEG))) return []
    // The round the corner takes the place of, by how far the two walls stop short of one another, their own broken-off lines counted to them.
    const on = (p, wall) => p.long > SPECK_MM && Math.abs(turn(p.way, wall.way)) <= ONE_WALL_DEG
    const core = run.slice(run.findIndex((p) => !on(p, a)))
    while (core.length > 1 && on(core.at(-1), b)) core.pop()
    const end = ({ e }, k) => (e.kind === 'line' ? e[k] : [e.c[0] + e.r * Math.cos(e.start + (k === 'b' ? e.sweep : 0)), e.c[1] + e.r * Math.sin(e.start + (k === 'b' ? e.sweep : 0))])
    const [p, q] = [end(core[0], core[0].from), end(core.at(-1), core.at(-1).to)]
    const r = Math.round((Math.hypot(p[0] - q[0], p[1] - q[1]) / (2 * Math.sin((bend * Math.PI) / 360))) * 1000) / 1000
    const [first, ...rest] = [...arcs, ...run.filter((p) => p.e.kind === 'line')].map((p) => p.e.id)
    return [{ arc: first, r, ends: [{ entity: a.e.id, at: a.to }, { entity: b.e.id, at: b.from }], ...(rest.length ? { rest } : {}) }]
  })
}

/** Those arcs taken out of a sketch and the lines carried on to meet, each on its own: how many are sharp now. */
export async function sharpen(tryCall, sketch, corners) {
  let n = 0
  for (const c of corners) {
    const r = await tryCall('reverse_sketch_edit', { sketch, remove: { pieces: [c.arc, ...(c.rest ?? [])] }, add: { constraints: [{ kind: 'coincident', p: c.ends[0], q: c.ends[1] }], infer: false }, detail: 'none' }, { quiet: true })
    if (r) n++
  }
  return n
}

/**
 * Seconds a round or a chamfer may take to build (SCANRULER-0.15.md SR4). The longest on the bench's parts took 26 s;
 * the engine's own limit is 300 s a step, and a round over edges that run into earlier rounds can take all of it.
 */
export const EDGE_LIMIT_S = 90

/**
 * A round or a chamfer added with that limit: { answer } as the engine gave it; { stopped: true } where its build was
 * stopped, at the limit or the engine's own — the engine then fails the call and leaves the feature in the tree,
 * suppressed, the part built without it: taken off here, as one the kernel will not build; {} where the call was
 * refused and nothing added. tryCall says in the log what the engine said: the earlier rounds its edges ran into.
 */
export async function addEdgeFeature(tryCall, feature, { quiet = false, limit = EDGE_LIMIT_S } = {}) {
  return limitedCall(tryCall, 'reverse_feature_add', { feature, detail: 'none', limit }, feature.name, { quiet })
}

/**
 * Seconds a surface body may take, its layouts tried and then its build each (reverse_freeform_body,
 * reverse_network_auto: SCANRULER-0.15.md SR10). On a moulded tray scanned open each ran the engine's whole 600 s; a
 * freeform slab that builds takes under a minute on its own, four on a loaded machine.
 */
export const SURFACE_LIMIT_S = 180

/**
 * A call that adds the feature `name` and takes `limit` in its input: { answer }; { stopped: true } where the engine
 * stopped the build past it and left `name` in the tree suppressed — taken off here; {} where it was refused, the error
 * given to refused.
 */
export async function limitedCall(tryCall, tool, input, name, { quiet = false, refused } = {}) {
  const answer = await tryCall(tool, input, { quiet, ...(refused ? { refused } : {}) })
  if (answer) return { answer }
  const left = (await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features?.find((f) => f.name === name)
  if (left?.status !== 'suppressed') return {}
  await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
  return { stopped: true }
}

/** A feature added: true; taken off again where it did not build, or did not within its time: false; refused: null. */
async function add(tryCall, feature) {
  const { answer: f, stopped } = await addEdgeFeature(tryCall, feature)
  if (stopped) return false
  if (!f) return null
  if ((f.json?.status ?? 'ok') === 'ok') return true
  await tryCall('reverse_feature_remove', { feature: feature.name, detail: 'none' }, { quiet: true })
  return false
}

/**
 * Features that built once (buildRounds, chamferEdges: built), put again in their order on the body as it was before
 * them, their edges not read again and what would not build not tried again: the same part. Whether all of them built.
 */
export async function putBack(tryCall, built) {
  for (const feature of built) {
    const { answer } = await addEdgeFeature(tryCall, feature, { quiet: true })
    if (!answer || (answer.json?.status ?? 'ok') !== 'ok') return false
  }
  return true
}

const key = (p) => p.map((v) => Number(v).toFixed(3)).join()

/** The ends of a body's edges, by their middle: first, other — as a running round takes its radii. */
async function edgeEnds(tryCall, body) {
  const edges = ((await tryCall('reverse_body_describe', { body }, { quiet: true }))?.json?.bodies ?? []).flatMap((b) => b.edgeList ?? [])
  return new Map(edges.filter((e) => Array.isArray(e.mid) && Array.isArray(e.ends) && e.ends.length === 2).map((e) => [key(e.mid), e.ends]))
}

/** A round in words: "R2 ×4", "R2 to R6". */
export const roundWords = (x) => (x.variable ? `R${x.variable[0]} to R${x.variable[1]} along ${x.edges === 1 ? 'its edge' : `${x.edges} edges`}` : `R${x.radius} ×${x.edges}`)
