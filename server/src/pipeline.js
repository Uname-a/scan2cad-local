// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// One job, scan in, STEP out:
//   ingest → engine → open → inspect → repair → align → model → review → export → verify → report
// Model is the LLM agent when one is set up, and the deterministic profile
// route otherwise — or when the agent fails to leave a solid behind. Every
// stage writes what it read into the job folder, and the report states the
// target, the score reached and every inferred or skipped region: no
// rounding up.

import fs from 'node:fs'
import path from 'node:path'
import { classifyInputs, meshPointCloud } from './meshprep.js'
import { checkStl } from './verify.js'
import { runAgent } from './agent.js'
import { createLlm } from './llm.js'
import { writeReport } from './report.js'
import { PROVIDERS } from './providers.js'
import { detectHardware } from './hardware.js'
import { prepareLocalModel } from './localModels.js'

const AXES = [
  { axis: 'x', plane: 'YZ', i: 0 },
  { axis: 'y', plane: 'XZ', i: 1 },
  { axis: 'z', plane: 'XY', i: 2 },
]

export function safeName(s) {
  const base = path.basename(String(s || 'part').replace(/\\/g, '/'))
  return base.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'part'
}

/** T from the user, the settings, or the scan: sheet metal 0.2, else 3 σ of the scan, at least 0.1. */
export function chooseTolerance({ jobTolerance, defaultTolerance, qa }) {
  const given = Number(jobTolerance) || Number(defaultTolerance)
  if (given > 0) return { T: given, why: 'given' }
  if (qa?.sheet) return { T: 0.2, why: 'sheet metal (scan_qa found two skins at a constant gauge)' }
  const noise = Number(qa?.noise?.median) || 0
  const T = Math.max(0.1, Math.round(3 * noise * 100) / 100)
  return { T, why: `3 σ of the scan's noise (${noise} mm), at least 0.1` }
}

function writeJson(dir, name, data) {
  fs.writeFileSync(path.join(dir, name), JSON.stringify(data, null, 2))
}

/** A cloud model as set up, or null. Local models go through configureLlm. */
export function llmConfigured(settings) {
  const s = settings.get()
  if (!s.pipeline.useLlm) return null
  try {
    return createLlm({
      provider: s.llm.provider,
      apiKey: settings.keyFor(s.llm.provider),
      baseUrl: settings.baseUrlFor(s.llm.provider),
      model: s.llm.model,
      vision: s.llm.vision,
      effort: s.llm.effort,
      maxOutputTokens: s.llm.maxOutputTokens,
    })
  } catch {
    return null
  }
}

/**
 * The model for a job: a cloud model, or a local one started at the context
 * this computer can hold. Returns { llm, contextTokens } or null; a local model
 * that cannot start leaves a warning and no model (the profile route runs).
 */
export async function configureLlm(settings, { log = () => {}, warn = () => {} } = {}) {
  const s = settings.get()
  if (!s.pipeline.useLlm) return null
  if (!PROVIDERS[s.llm.provider]?.local) {
    const llm = llmConfigured(settings)
    return llm ? { llm, contextTokens: null } : null
  }
  try {
    const hw = await detectHardware()
    const local = await prepareLocalModel(settings, hw, log)
    const llm = createLlm({
      provider: s.llm.provider === 'local' ? 'custom' : s.llm.provider,
      baseUrl: local.baseUrl,
      model: local.model,
      vision: s.llm.vision && local.vision,
      maxOutputTokens: Math.min(s.llm.maxOutputTokens || 8000, Math.round(local.contextTokens / 4)),
    })
    llm.label = `${local.name} on this computer`
    return { llm, contextTokens: local.contextTokens }
  } catch (err) {
    warn(`The local model could not start: ${err.message}`)
    return null
  }
}

function reviewerConfigured(settings) {
  const s = settings.get()
  if (!s.reviewer.enabled) return null
  try {
    return createLlm({
      provider: s.reviewer.provider,
      apiKey: settings.keyFor(s.reviewer.provider),
      baseUrl: settings.baseUrlFor(s.reviewer.provider),
      model: s.reviewer.model,
      vision: s.reviewer.vision,
      maxOutputTokens: 4000,
    })
  } catch {
    return null
  }
}

/**
 * ctx: { engine, settings, log(msg), event(obj), stage(name, progress), signal }
 * job: { id, dir, name, description, tolerance }
 * Returns the result object written to result.json.
 */
export async function runPipeline(job, ctx) {
  const { engine, settings, log, stage, signal } = ctx
  const event = ctx.event ?? (() => {})
  const s = settings.get()
  const inputDir = path.join(job.dir, 'input')
  const outDir = path.join(job.dir, 'out')
  fs.mkdirSync(outDir, { recursive: true })
  const base = safeName(job.name)
  const result = { id: job.id, name: job.name, started: new Date().toISOString(), stages: {}, prep: [], warnings: [] }
  const call = (tool, args) => engine.call(tool, args, { signal })
  const tryCall = async (tool, args, { quiet = false } = {}) => {
    try {
      return await call(tool, args)
    } catch (err) {
      if (err.code === 'cancelled') throw err
      if (!quiet) result.warnings.push(`${tool}: ${err.message}`)
      log(`${tool} refused: ${err.message}`)
      return null
    }
  }

  // ---- ingest
  stage('ingest', 2)
  const files = fs.readdirSync(inputDir).filter((f) => fs.statSync(path.join(inputDir, f)).isFile()).map((f) => path.join(inputDir, f))
  const picked = classifyInputs(files)
  let scanFile = picked.mesh
  if (!scanFile && picked.cloud) {
    log(`Point cloud: ${path.basename(picked.cloud)} — meshing it first`)
    scanFile = await meshPointCloud(picked.cloud, path.join(inputDir, `${safeName(picked.cloud)}-mesh.ply`), { python: s.pythonPath, log, signal })
    result.prep.push({ step: 'mesh point cloud', from: path.basename(picked.cloud) })
  }
  if (!scanFile) throw new Error('No scan in the job: drop an STL, PLY, OBJ or 3MF exported from Revo Scan.')
  result.scanFile = path.basename(scanFile)
  log(`Scan: ${result.scanFile}`)

  // ---- engine
  stage('engine', 5)
  await engine.ensurePage()

  // ---- open
  stage('open', 8)
  await call('session_reset', { discard: true })
  const opened = await call('scan_open', { path: scanFile, discard: true, units: 'mm' })
  result.scan = opened.json?.scan ?? null
  log(`Opened: ${result.scan?.triangles ?? '?'} triangles, size ${result.scan?.size?.toFixed?.(1) ?? '?'} mm`)

  // ---- inspect
  stage('inspect', 12)
  const qa = (await call('scan_qa', {})).json
  writeJson(job.dir, 'qa.json', qa)
  const inspect = (await tryCall('mesh_inspect', {}))?.json ?? null
  if (inspect) writeJson(job.dir, 'inspect.json', inspect)
  result.qa = { noise: qa?.noise, rims: qa?.rims?.count, sheet: qa?.sheet?.gauge?.p50 ?? null, tiltDeg: qa?.thickness?.tiltDeg, notes: qa?.notes }

  // ---- repair: the scan's own defects, before any measuring
  stage('repair', 16)
  let edited = false
  if (s.pipeline.removeIslands && (inspect?.islands?.islands ?? 0) > 0) {
    const r = await tryCall('mesh_remove_islands', {})
    if (r) {
      edited = true
      result.prep.push({ step: 'removed floating specks', islands: inspect.islands.islands })
    }
  }
  if (s.pipeline.fillHolesUnderMm > 0 && (inspect?.holes?.holes ?? 0) > 0) {
    const r = await tryCall('mesh_fill_holes', { size: s.pipeline.fillHolesUnderMm, patch: 'curved' })
    if (r) {
      edited = true
      result.prep.push({ step: `filled scan holes under ${s.pipeline.fillHolesUnderMm} mm`, holes: inspect.holes.holes, note: 'missing data patched on the mesh only; the model infers larger gaps from the part itself' })
    }
  }
  if (edited) await tryCall('mesh_use_edited', {})

  // ---- align
  stage('align', 20)
  const align = (await call('align_auto', { level: 'settled' })).json
  writeJson(job.dir, 'align.json', align)
  result.align = { note: align?.note, largestTiltDeg: align?.square?.largest?.tiltDeg }

  const tri = result.scan?.triangles ?? 0
  if (tri > s.pipeline.maxTriangles) {
    const r = await tryCall('mesh_reduce', { maxTriangles: s.pipeline.maxTriangles })
    if (r && (await tryCall('mesh_apply_reduced', {})) && (await tryCall('mesh_use_edited', {}))) {
      result.prep.push({ step: `reduced ${tri} → ≤ ${s.pipeline.maxTriangles} triangles`, held: r.json?.within ?? r.json?.tolerance ?? null })
    }
  }
  if (result.prep.length) {
    const qa2 = (await tryCall('scan_qa', {}))?.json
    if (qa2?.noise?.median && qa?.noise?.median && qa2.noise.median > 2 * qa.noise.median) {
      result.warnings.push(`Repairs doubled the scan's noise (${qa.noise.median} → ${qa2.noise.median} mm): read the fit numbers with care.`)
    }
  }
  const state = (await call('session_state', {})).json
  const bounds = state?.scan?.bounds
  await tryCall('project_save', { path: path.join(outDir, `${base}_prep.bananascan`) })

  const tol = chooseTolerance({ jobTolerance: job.tolerance, defaultTolerance: s.pipeline.defaultTolerance, qa })
  result.tolerance = tol

  // ---- model
  stage('model', 25)
  const chosen = await configureLlm(settings, { log, warn: (w) => (result.warnings.push(w), log(w)) })
  const llm = chosen?.llm ?? null
  let route = 'profile'
  if (llm) {
    route = 'agent'
    log(`Modelling with ${llm.label}${chosen.contextTokens ? ` (${Math.round(chosen.contextTokens / 1024)}k context)` : ''}`)
    const reviewer = reviewerConfigured(settings)
    const agent = await runAgent({
      engine,
      llm,
      reviewer,
      job,
      maxSteps: s.llm.maxSteps,
      contextTokens: chosen.contextTokens,
      signal,
      log,
      onEvent: (e) => {
        event({ ...e, type: 'agent', subtype: e.type })
        if (e.type === 'usage') stage('model', Math.min(85, 25 + Math.round((60 * e.usage.turns) / s.llm.maxSteps)))
      },
      context: openingMessage({ job, result, qa, inspect, align, bounds, tol, maxSteps: s.llm.maxSteps }),
    })
    result.agent = { model: llm.label, usage: agent.usage, finish: agent.finish, error: agent.error ?? null }
    if (agent.error) {
      result.warnings.push(`The model stopped: ${agent.error}`)
      log(`Agent stopped: ${agent.error}`)
    }
  } else {
    log('No LLM set up: using the deterministic profile route')
  }

  let check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
  const hasBody = () => (check?.bodies ?? []).some((b) => b.closed && b.solids >= 1)
  if (!hasBody()) {
    if (route === 'agent') result.warnings.push('The model left no closed solid; the profile route built one instead.')
    route = route === 'agent' ? 'agent+profile' : 'profile'
    await profileRoute({ engine, bounds, T: tol.T, call, tryCall, log, result, signal })
    check = (await tryCall('reverse_body_check', {}))?.json
  }
  result.route = route
  result.bodyCheck = (check?.bodies ?? []).map((b) => ({ name: b.name, valid: b.valid, closed: b.closed, solids: b.solids, voids: b.voids, volume: b.volume, faces: b.faces }))
  if (!hasBody()) throw new Error('No closed solid could be built from this scan.')

  // ---- review
  stage('review', 88)
  const review = await tryCall('reverse_body_review', { tolerance: tol.T, picture: true, inline: true, places: 8 })
  if (review) {
    writeJson(job.dir, 'review.json', review.json)
    review.images.forEach((img, i) => fs.writeFileSync(path.join(outDir, `${base}_deviation${i ? `-${i}` : ''}.png`), Buffer.from(img.data, 'base64')))
    result.review = {
      withinT: review.json?.score?.withinT ?? null,
      rms: review.json?.score?.rms ?? null,
      p95: review.json?.score?.p95 ?? null,
      missing: review.json?.volume?.missing ?? null,
      excess: review.json?.volume?.excess ?? null,
      target: review.json?.target ?? null,
      places: (review.json?.places ?? []).slice(0, 8),
    }
  }

  // ---- export
  stage('export', 92)
  const stepFile = path.join(outDir, `${base}.step`)
  const stlFile = path.join(outDir, `${base}.stl`)
  const step = await call('reverse_export_step', { path: stepFile, verify: true })
  result.step = { file: path.basename(stepFile), verify: step.json?.verify ?? step.json?.readBack ?? null }
  if (s.pipeline.exportStl) {
    await call('reverse_export_stl', { path: stlFile, resolution: 'normal' })
    // ---- verify, independently of the engine
    stage('verify', 95)
    const v = checkStl(stlFile)
    const bodyVolume = result.bodyCheck.filter((b) => b.closed).reduce((n, b) => n + (b.volume || 0), 0)
    v.volumeDelta = bodyVolume ? Math.abs(v.volume - bodyVolume) / bodyVolume : null
    v.bodyVolume = bodyVolume
    result.stl = { file: path.basename(stlFile), ...v }
    if (!v.manifold) result.warnings.push(`The STL is not watertight (${v.boundaryEdges} open, ${v.nonManifoldEdges} non-manifold edges).`)
    else if (v.volumeDelta !== null && v.volumeDelta > 0.005) result.warnings.push(`The STL's volume is ${(v.volumeDelta * 100).toFixed(2)} % off the solid's.`)
  }
  const views = await tryCall('view_render', { views: ['iso', 'top', 'front', 'right'], width: 1600, height: 1000 })
  views?.images?.forEach((img) => fs.writeFileSync(path.join(outDir, `${base}_views.png`), Buffer.from(img.data, 'base64')))
  await tryCall('project_save', { path: path.join(outDir, `${base}.bananascan`) })

  // ---- verdict
  const finish = result.agent?.finish
  const met = route === 'agent' ? finish?.status === 'met' && result.review?.target?.met !== false : false
  result.status = met ? 'done' : 'not_done'
  result.finished = new Date().toISOString()
  stage('report', 98)
  writeJson(job.dir, 'result.json', result)
  writeReport(path.join(outDir, `${base}_REPORT.md`), result)
  return result
}

function openingMessage({ job, result, qa, inspect, align, bounds, tol, maxSteps }) {
  const lines = [
    `Part: ${job.name}`,
    `Scan file: ${result.scanFile} (opened; ${result.scan?.triangles ?? '?'} triangles, size ${result.scan?.size ?? '?'} mm)`,
    job.description ? `The user's description of the part (trust it over defaults): ${job.description}` : 'The user gave no description of the part.',
    job.tolerance ? `The user's tolerance T: ±${job.tolerance} mm.` : `No tolerance given: choose T as the guide says. The pipeline's own estimate was ±${tol.T} mm (${tol.why}).`,
    `Budget: about ${maxSteps} turns.`,
    '',
    'Repairs already done on the mesh:',
    result.prep.length ? result.prep.map((p) => `- ${p.step}${p.note ? ` (${p.note})` : ''}`).join('\n') : '- none',
    '',
    `Scan bounds after align_auto: ${JSON.stringify(bounds)}`,
    `align_auto note: ${align?.note ?? ''}`,
    '',
    `scan_qa: ${JSON.stringify(qa).slice(0, 5000)}`,
    '',
    `mesh_inspect: ${JSON.stringify(inspect).slice(0, 2500)}`,
    '',
    'Start by reading the guides.',
  ]
  return lines.join('\n')
}

/**
 * The deterministic route: a profile fitted on a mid-section across each
 * axis (tangent arcs and squared lines accepted within 2 σ), extruded over
 * the part's span, the best of the three kept — the route that reproduced an
 * extruded sheet-metal channel within ±0.2 mm. Then the rounds the scan shows
 * on the remaining sharp edges, read and added at their nominal radii.
 */
export async function profileRoute({ engine, bounds, T, call, tryCall, log, result, signal }) {
  if (!bounds) throw new Error('No scan bounds to build from.')
  const tried = []
  for (const a of AXES) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    const mid = (bounds.min[a.i] + bounds.max[a.i]) / 2
    const span = bounds.max[a.i] - bounds.min[a.i]
    const sec = await tryCall('section_cut', { across: a.plane, offset: mid, name: `Profile ${a.axis}` })
    const secId = sec?.json?.section?.id
    if (!secId) continue
    const sk = await tryCall('reverse_feature_add', {
      feature: { kind: 'sketch', name: `Sketch ${a.axis}`, plane: { kind: 'section', id: secId }, sketch: { fit: { chains: 'largest', closeGaps: 0.5, accept: { sigmas: 2, kinds: ['tangent', 'horizontal', 'vertical'] } } } },
      detail: 'none',
    })
    if (!sk) continue
    const ex = await tryCall('reverse_feature_add', {
      feature: { kind: 'extrude', name: `Body ${a.axis}`, sketchId: `Sketch ${a.axis}`, regions: 'all', extent: { kind: 'symmetric', total: span }, op: 'new' },
      detail: 'none',
    })
    if (!ex) {
      await tryCall('reverse_feature_remove', { feature: `Sketch ${a.axis}`, detail: 'none' })
      continue
    }
    const rv = await tryCall('reverse_body_review', { tolerance: T, bodies: [`Body ${a.axis}`], picture: false, places: 1 })
    const score = rv?.json?.score?.withinT ?? -1
    log(`Profile across ${a.axis.toUpperCase()}: ${score}% of the scan within ±${T} mm`)
    tried.push({ axis: a.axis, withinT: score })
  }
  if (!tried.length) throw new Error('The profile route found no closed profile on any axis.')
  tried.sort((p, q) => q.withinT - p.withinT)
  const best = tried[0]
  let keep = new Set([best.axis])
  let combined = null
  // Two views of a prismatic part intersected — a side profile through an end profile —
  // often hold what either alone misses. Kept only when the scan says it is better.
  if (tried.length > 1) {
    const second = tried[1]
    const b = await tryCall('reverse_feature_add', { feature: { kind: 'boolean', name: 'Profiles intersected', op: 'intersect', body: `Body ${best.axis}`, tool: `Body ${second.axis}` }, detail: 'none' }, { quiet: true })
    if (b) {
      const rv = await tryCall('reverse_body_review', { tolerance: T, bodies: ['Profiles intersected'], picture: false, places: 1 }, { quiet: true })
      const chk = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
      const score = rv?.json?.score?.withinT ?? -1
      const oneSolid = (chk?.bodies ?? []).filter((x) => x.visible !== false && x.closed).length >= 1 && (chk?.bodies ?? []).every((x) => (x.solids ?? 1) <= 1)
      log(`Profiles ${best.axis.toUpperCase()} ∩ ${second.axis.toUpperCase()}: ${score}% within ±${T} mm`)
      if (score > best.withinT + 0.5 && oneSolid) {
        combined = { axes: [best.axis, second.axis], withinT: score }
        keep = new Set([best.axis, second.axis])
      } else await tryCall('reverse_feature_remove', { feature: 'Profiles intersected', detail: 'none' }, { quiet: true })
    }
  }
  for (const t of tried) {
    if (keep.has(t.axis)) continue
    await tryCall('reverse_feature_remove', { feature: `Body ${t.axis}`, detail: 'none' })
    await tryCall('reverse_feature_remove', { feature: `Sketch ${t.axis}`, detail: 'none' })
  }
  result.profile = { tried, kept: best.axis, combined }

  // Rounds on the edges the profile left sharp, where the scan shows one round along the edge.
  const bodyName = combined ? 'Profiles intersected' : `Body ${best.axis}`
  const read = await tryCall('reverse_body_fillet_read', { body: bodyName, edges: [{ sharp: true }] })
  const groups = new Map()
  for (const e of read?.json?.edges ?? []) {
    if (!e.round) continue
    const r = Number(e.nominal ?? e.radius)
    if (!(r > 0)) continue
    const key = r.toFixed(2)
    if (!groups.has(key)) groups.set(key, [])
    // By a point on the edge, not its index: each fillet renumbers the edges.
    if (Array.isArray(e.mid)) groups.get(key).push({ through: { at: e.mid } })
  }
  const fillets = []
  for (const [r, edges] of groups) {
    if (!edges.length) continue
    const f = await tryCall('reverse_feature_add', { feature: { kind: 'fillet', name: `Round R${r}`, body: bodyName, edges, radius: Number(r) }, detail: 'none' })
    if (f) fillets.push({ radius: Number(r), edges: edges.length })
  }
  result.profile.fillets = fillets
  if (fillets.length) log(`Added ${fillets.length} round(s) read off the scan`)
  return result.profile
}
