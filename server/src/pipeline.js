// SPDX-License-Identifier: AGPL-3.0-only
// One job, scan in, STEP out:
//   ingest → engine → open → inspect → repair → align → model → review → export → verify → report
// Model is the LLM agent when one is set up, and the deterministic profile
// route otherwise — or when the agent fails to leave a solid behind. Every
// stage writes what it read into the job folder, and the report states the
// target, the score reached and every inferred or skipped region: no
// rounding up.

import fs from 'node:fs'
import path from 'node:path'
import { classifyInputs, ext } from './meshprep.js'
import { skinsOf } from '../public/places.js'
import { leftByCut, mendSkins } from './finmend.js'
import { ENGINE_UNREAD, meshAsPly } from './cloud/meshread.js'
import { checkStlApart, closeCloudApart, cloudToSplatsApart, stretchScanApart } from './cloudwork.js'
import { ROUTE_REACH, SNAP_DEG, TURNED_PERHAPS, closeOpenChains, compareScore, levelParameterPlan, missedFeatures, overhangWords, profileCombos, regionPicks, slabCuts, slabExtent, snapSummary, solidRegions } from './profile.js'
import { closeTurned, closingWords } from './turnedclose.js'
import { snapLog, snapPart, snapSketch, squareShort } from './snap.js'
import { sweepBars, tracedBars } from './bars.js'
import { draftPockets } from './pockets.js'
import { drillScanHoles, fitWithHoles } from './scanholes.js'
import { drilledAfter } from './holeregions.js'
import { exportClosed } from './meshout.js'
import { LOOSER_FACTOR, looserCap, looserTolerance } from './looser.js'
import { ownRegions, partBetter, partScore, regionsShort } from './ownregions.js'
import { halveSketches, mirrorPart, wholeByMirror } from './mirror.js'
import { BAR_GAIN, FREEFORM_BELOW, FREEFORM_GAIN, freeformOnto, inPiece, pastFace, pieceWords } from './freeform.js'
import { buildRounds, cornerArcs, readRounds, roundWords, sharpen } from './rounds.js'
import { whole, wholeAnswer } from './spilled.js'
import { cutOpenings, gearFaces, gearFields, gearsOnBest, gearTurn, holesOffTeeth, onTeeth, readGears, snappedTeeth, teethApart, teethWords } from './gears.js'
import { SPLINE_FITS, splinesOnto } from './splines.js'
import { draftSlabs, draftWalls, pickDrafted } from './walldraft.js'
import { buildLeaning, fitsOver, isTurned, LEANING_LEAST, leaningParameters, standOnRoof, standsAlone, standsBefore } from './leaningsolid.js'
import { boxesWords, buildBoxes, readBoxes } from './mouldedboxes.js'
import { buildShell, MOULDED_FITS, MOULDED_GAIN, readOtherwise, readShell, settleRibs, shellParameters, shellWords } from './moulded.js'
import { noisySummary, scanAdvice, unseenSides } from './scanadvice.js'
import { askAgain } from './scanagain.js'
import { chamferEdges, closedCuts, cutThreads, cutsNote, drilledPatternItems, exactPatterns, FINISH_FROM, holePatternFeatures, holePatterns, patternWords, readBevels, roundsOrBevels, sketchPatternItems, surfaceBody, surfacesTry, worthFinishing } from './details.js'
import { bringBodies } from './bringbodies.js'
import { cadScripts, readTree } from './cadscript.js'
import { LATE_MOST, fitLimitOf, fitOutline, isLate, limited } from './outlinefit.js'
import { angleCheckApart, bandSharesApart, shareOutsideApart, finsApart, localScatterApart, markPointsApart, openScanApart, openSurenessApart, stepFacesApart, strayPiecesApart } from './scanwork.js'
import { FIN_HAIR_MM, FIN_MM, finCause, finCauseWords, finProbed, finSame, finWords, ownWall } from './fins.js'
import { surenessWarnings, unsureLimit } from './sureness.js'
import { removeStrays } from './strays.js'
import { ANGLE_LIMIT_DEG, arcsForRows, curveRows, elementWords, elementsOf, lineOfFace, otherWords, rowOfWall, rowsOfSketch, turnOfLine } from './angles.js'
import { copyFileAtomic, writeFileAtomic } from './atomic.js'
import { removeMarkerDots } from './markers.js'
import { ENGINE_UNITS, MM_PER, chooseUnits, unitsHint } from './units.js'
import { caliperReferences, describeScale } from './caliper.js'
import { appliedCalibration, calibrationStep } from './calibration.js'
import { toTwenty, twentyStep } from './parttemp.js'
import { trialOf } from './capture/capture.js'
import { stretchCloud } from './scanfile.js'
import { bandsFor, referenceOf, placeOnReference, errorWith, inspectVerdict, scannerCheck } from './inspect.js'
import { mostlyFreeform, readRegions, regionsNote } from './regions.js'
import { correctedByHand, fellByHand } from './handfaces.js'
import { frameOf, hintFacts, hintsInRun, ignoreRegions, toRun } from './hints.js'
import { fillScanHoles } from './holes.js'
import { dimensionGuarded } from './dimensions.js'
import { dropEmptyWork, dropWorkFile, partProvenance } from './provenance.js'
import { PIECE_BODY, WHOLE_BODY, brokenBrief } from './broken.js'
import { photosBrief, photosFor } from './photos.js'
import { photosToSend } from './photopage.js'
import { withPrintClearance } from './printable.js'
import { SMOOTH, boxCuts, boxInRun, describeBox, smoothWords } from './prepare.js'
import { describeMarked, forgetScanPoints, leaveOutMarked, noteScanPoints, scanPrint } from './marks.js'
import { checkScan } from './scancheck.js'
import { describePieces, mergePieces, piecesOf } from './pieces.js'
import { apart } from './cloud/work.js'
import { describeCleaned } from './cloud/beforerun.js'
import { changedByHand, cleanWhole, describeWhole } from './cloud/wholeclean.js'
import { leftOutOf, leftOutWords } from './cloud/onlyscanned.js'
import { densifySparse } from './densify.js'
import { standardSizes } from './standards.js'
import { datumArgs, describe as describeAxes, isIdentity, isOblique, valid as validAxes } from './axes.js'
import { askewOf, turnedAlign } from './askew.js'
import { markCarried } from './pastbreak.js'
import { languageNote, runAgent, systemPrompt } from './agent.js'
import { isGone, orElse, throughFreeze, stallsIn } from './afresh.js'
import { runExternalAgent } from './external.js'
import { createLlm, fallbackFor, runsHere } from './llm.js'
import { writeReport } from './report.js'
import { chosenIn } from './chosen.js'
import { writeInspection } from './inspection.js'
import { writeDrawing } from './drawing.js'
import { printedFields } from './partfields.js'
import { toRunMatrix, withScanFrame } from './scanframe.js'
import { partFaces } from './stepfaces.js'
import { cutSections, cutterSection, cutterDxf } from './sections.js'
import { flatPattern, flatWords } from './flatpattern.js'
import { PROVIDERS } from './providers.js'
import { detectHardware } from './hardware.js'
import { prepareLocalModel } from './localModels.js'
import { MADE_FILE, keepMakers } from './makers.js'
import { applyEdits, planEdits, readModel, brokenBy, brokenWords } from './model.js'
import { needsWords } from './treestate.js'
import { languageOf, languageName, sizesOf } from './locale.js'
import { clearHalf, dropHandWork, handSteps, waitByHand } from './byhand.js'
import { dropMesh, keptMesh, meshAsBuilt, meshSaid, MESH_FILES, nextMesh, takeMesh } from './studiomesh.js'
import { dropRenamed, outputBase, stlInches, stepSchema } from './exportnames.js'
import { describeReduction, largeScanNote, reduceTolerance } from './reduction.js'
import { addScanTo, addedStep, mergeAdded } from './addscan.js'
import { fingerprint, filesOf, recordName, recordOf, writeRecord } from './record.js'
import { reportBrand } from './settings.js'
import { readPinned } from './pinned.js'
import { isPointsList, readPointsList } from './points.js'
import { planPartWrong } from './plans.js'
import { measureCheck } from './measurerun.js'
import { withList } from './measureset.js'
import { runClock, stoppedWords } from './runclock.js'

const AXES = [
  { axis: 'x', plane: 'YZ', i: 0 },
  { axis: 'y', plane: 'XZ', i: 1 },
  { axis: 'z', plane: 'XY', i: 2 },
]

/** Names Windows keeps for devices: no file may be called so, whatever its extension. */
const RESERVED_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i

/**
 * A part's name as the stem of its files: letters and digits of any script kept (Gehäuse, 部品), anything else
 * as _, 60 characters at most, never a name Windows keeps for a device (PLAN BUG-2).
 */
export function safeName(s) {
  const base = path.basename(String(s || 'part').replace(/\\/g, '/')).normalize('NFC')
  const stem = base.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '')
  // Cut by characters, not by UTF-16 units: a letter outside the basic plane is never split in two.
  const cut = [...stem].slice(0, 60).join('').replace(/_+$/, '')
  if (!cut) return 'part'
  return RESERVED_NAME.test(cut) ? `${cut}_` : cut
}

/** The files a run makes in input/ from a point cloud for the engine: its triangles to wrap, and the skin closed by its normals. */
export function cloudMadeFiles(inputDir, cloudFile) {
  const stem = safeName(cloudFile)
  return [path.join(inputDir, `${stem}-points.stl`), path.join(inputDir, `${stem}-closed.stl`)]
}

/** The engineer's bands (AUDIT Q3): ±0.1 mm ideal, ±0.25 mm tolerable (what printing holds). */
export const IDEAL_T = 0.1
export const TOLERABLE_T = 0.25

/**
 * Whether scan_qa's two skins are sheet metal: an even gauge no thicker than
 * 3 mm (scan_qa says "Thin walls" otherwise), on a scan, not a CAD export —
 * a printed or moulded part's thin walls read as two skins too. Returns the
 * gauge (p50, mm) or null.
 */
export function sheetMetal(qa) {
  if (qa?.tessellation?.cad) return null
  const noise = Number(qa?.noise?.median) || 0
  const g = qa?.sheet?.gauge
  if (g?.p50 > 0) {
    const even = g.p95 <= 1.5 * g.p5 + 2 * noise && g.p50 <= 3
    return even ? g.p50 : null
  }
  // Banana Scan's scan_qa now reads the wall's thickness along the way most of the surface faces
  // (thickness: p5, p50, and over, the share of the part off the most common thickness): a bent
  // sheet is the same thickness over most of its faces — its other leg reads as the part's height,
  // so p95 says nothing — and no more than 3 mm thick.
  const t = qa?.thickness
  if (!(t?.p50 > 0) || !(t.p5 > 0)) return null
  const even = Math.abs(t.p50 - t.p5) <= 0.05 * t.p50 + 2 * noise && t.p50 <= 3 + 2 * noise && (t.over ?? 100) <= 50
  return even ? t.p50 : null
}

/**
 * T from the user, the settings, or the scan: ±0.1 mm, the ideal, unless the
 * scan's own scatter is wider (3 σ of its noise, rounded up to 0.01 mm): then
 * that, and said. A sheet-metal guess widens nothing by itself. A scan fused
 * from a scanner's frames (sureness: sureness.js surenessOf, CAPTURE.md Y20)
 * gives its scatter as the frames that saw each point disagreed, read rather
 * than guessed from the mesh's roughness: that is taken where there is one.
 */
export function chooseTolerance({ jobTolerance, defaultTolerance, qa, sureness = null }) {
  const given = Number(jobTolerance) || Number(defaultTolerance)
  if (given > 0) return { T: given, why: 'given' }
  const fromFrames = Number.isFinite(sureness?.medianMm) && sureness.medianMm !== null
  const noise = fromFrames ? sureness.medianMm : Number(qa?.noise?.median) || 0
  const three = Math.ceil(Number((3 * noise * 100).toFixed(6))) / 100
  const own = fromFrames ? "the scan's own scatter, as the frames that saw each point disagreed, is" : "the scan's own scatter is"
  const gauge = sheetMetal(qa)
  const skins = qa?.sheet?.gauge?.p50
  const sheet = gauge
    ? `sheet metal, ${Number(gauge.toFixed(2))} mm gauge`
    : skins > 0
      ? `the scan's two skins ${Number(skins.toFixed(2))} mm apart are thin walls, not sheet metal (${qa?.tessellation?.cad ? 'a CAD export' : 'an uneven or thick gauge'})`
      : ''
  if (three > IDEAL_T) {
    return { T: three, widened: true, why: `wider than the ideal ±${IDEAL_T} mm: ${own} ${Number(noise.toFixed(4))} mm (3 σ = ${three} mm), more than ±${IDEAL_T} mm can hold${sheet ? `; ${sheet}` : ''}`, ...(fromFrames ? { fromFrames: true } : {}) }
  }
  return { T: IDEAL_T, why: `the ideal ±${IDEAL_T} mm; the scan's scatter${fromFrames ? ', as the frames that saw each point disagreed,' : ''} (3 σ = ${three} mm) needs no more${sheet ? `; ${sheet}` : ''}`, ...(fromFrames ? { fromFrames: true } : {}) }
}

/** A JSON file the run wrote, or null. */
function readJsonIf(dir, name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
  } catch {
    return null
  }
}

function writeJson(dir, name, data) {
  writeFileAtomic(path.join(dir, name), JSON.stringify(data, null, 2))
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
      price: settings.priceFor?.(s.llm.provider, s.llm.model) ?? null,
    })
  } catch {
    return null
  }
}

/** The token limit per run in tokens (settings llm.maxRunMTokens, in millions), less what a run picked up already read and wrote; 0 for none. */
export function tokenLimit(s, before = null) {
  const limit = Number(s.llm?.maxRunMTokens) > 0 ? Math.round(Number(s.llm.maxRunMTokens) * 1e6) : 0
  if (!limit) return 0
  const used = (before?.input ?? 0) + (before?.output ?? 0)
  return Math.max(Math.round(0.2 * limit), limit - used)
}

/**
 * What a model on this computer is created with, once its runner is up (local: prepareLocalModel's answer). Under its
 * own provider, the app's built-in runner ('local') too: a local provider's calls cost $0, known, so the spend limit
 * applies, and wait the hour a slow local model needs (llm.js CALL_TIMEOUT_MS). Created as "custom", it cost an
 * unknown amount and had the cloud's 15 minutes (AUDIT-2026-11-30 M4).
 */
export function localLlmConfig(s, local) {
  return {
    provider: s.llm.provider,
    baseUrl: local.baseUrl,
    model: local.model,
    vision: s.llm.vision && local.vision,
    maxOutputTokens: Math.min(s.llm.maxOutputTokens || LOCAL_TURN_TOKENS, LOCAL_TURN_TOKENS, Math.round(local.contextTokens / 4)),
    ...(local.runtime === 'builtin' ? { sampling: RUNNER_SAMPLING } : {}),
  }
}

/**
 * A local model's turn, written at most. No sound turn on this computer wrote more than 3,425 tokens (Qwen3 30B A3B
 * with its thinking 2,263; Gemma 4 12B 3,425; 30 Nov–1 Dec), while a turn caught in a loop ("Wait, I'll use … /
 * Actually, I'll just call it." over and over) ran to the 16,000 of the setting: five minutes each at Gemma's 55
 * tokens a second, six to eight a part. Cut at 6,000, a loop costs a third of that.
 */
export const LOCAL_TURN_TOKENS = 6000

/**
 * llama-server's DRY sampler for the built-in runner: a run of tokens that repeats what came just before is made
 * less likely the longer it runs, which breaks a model's loop before the cap. The values its author suggests;
 * only the last 1,024 tokens looked at, so the scan's figures and the JSON of earlier answers are not held against it.
 */
export const RUNNER_SAMPLING = { dry_multiplier: 0.8, dry_base: 1.75, dry_allowed_length: 2, dry_penalty_last_n: 1024 }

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
    const llm = createLlm(localLlmConfig(s, local))
    llm.label = runsHere(settings, s.llm.provider, s.llm.model) ? `${local.name} on this computer` : `${local.name} in Ollama's cloud`
    return { llm, contextTokens: local.contextTokens }
  } catch (err) {
    warn(`The local model could not start: ${err.message}`)
    return null
  }
}

/**
 * Why a cloud model as set up cannot be called, in plain words, or null (AUDIT Q4): no key set for its provider —
 * none saved, none in the environment — a key saved that this computer's key store cannot open, or what else
 * creating it refuses (no model chosen). A model on this computer needs no key: null.
 */
export function keyProblem(settings, { provider, model, vision }) {
  const info = PROVIDERS[provider]
  if (!info || info.local) return null
  const label = info.label ?? provider
  if (info.needsKey && !settings.keyFor(provider)) {
    return settings.keyStorage?.(provider) === 'locked'
      ? `The key for ${label} is saved, but this computer's key store could not open it: set it again in Settings → AI model.`
      : `No key is set for ${label}: set one in Settings → AI model.`
  }
  try {
    createLlm({ provider, apiKey: settings.keyFor(provider), baseUrl: settings.baseUrlFor(provider), model, vision })
  } catch (err) {
    return `${String(err.message).replace(/\.$/, '')} (${label}): set it in Settings → AI model.`
  }
  return null
}

/**
 * The AI model switched on and a cloud model that cannot be called (keyProblem): the run stops before it starts,
 * the last run's files and any checkpoint left as they are — never the built-in route in the model's place.
 * Nothing when the AI model is off: the built-in route was chosen.
 */
export function requireModel(settings, log = () => {}) {
  const s = settings.get()
  if (!s.pipeline?.useLlm) return
  // The person's own AI agent (external.js) needs no key of the app's.
  if (s.llm.provider === 'external') return
  const problem = keyProblem(settings, { provider: s.llm.provider, model: s.llm.model, vision: s.llm.vision })
  if (!problem) return
  const message = `${problem} To build with the built-in route instead, switch the AI model off.`
  log(`Stopped: ${message}`)
  throw Object.assign(new Error(message), { code: 'no-key' })
}

/** The second-opinion model as set up, or null; one that cannot be called is said (warn), not dropped without a word. */
export function reviewerConfigured(settings, warn = () => {}) {
  const s = settings.get()
  if (!s.reviewer.enabled) return null
  const label = PROVIDERS[s.reviewer.provider]?.label ?? s.reviewer.provider
  const problem = keyProblem(settings, { provider: s.reviewer.provider, model: s.reviewer.model, vision: s.reviewer.vision })
  try {
    if (problem) throw new Error(problem)
    return createLlm({
      provider: s.reviewer.provider,
      apiKey: settings.keyFor(s.reviewer.provider),
      baseUrl: settings.baseUrlFor(s.reviewer.provider),
      model: s.reviewer.model,
      vision: s.reviewer.vision,
      maxOutputTokens: 4000,
      price: settings.priceFor?.(s.reviewer.provider, s.reviewer.model) ?? null,
    })
  } catch (err) {
    warn(`The second-opinion model (${s.reviewer.model || label}) was not asked: ${err.message}`)
    return null
  }
}

/**
 * ctx: { engine, settings, log(msg), event(obj), stage(name, progress), signal }
 * job: { id, dir, name, description, tolerance, sprayMm, units, orientation, checkAxes, axesConfirmed }
 * Returns the result object written to result.json.
 */
export async function runPipeline(job, ctx) {
  // The run's result and its clock, as runJob makes them: for a run that ends with no result (below).
  const run = {}
  try {
    // Again, from its checkpoint, where the engine's page froze under it (afresh.js).
    const checkpoint = { read: readCheckpoint, write: writeCheckpoint, added: addedUsage }
    return await throughFreeze(job, ctx, (c) => (run.clock?.stop(), runJob(job, c, run)), checkpoint)
  } catch (err) {
    // Failed or cancelled, the run writes no result: the log says where its seconds went (runclock.js, GPU.md GP2 —
    // a scan of 4.4 million triangles stopped after 45 minutes left nothing to read its time from).
    run.clock?.stop()
    const words = stoppedWords(run.result?.clock)
    if (words) ctx.log?.(words)
    throw err
  } finally {
    // A run that failed or was cancelled before the wrap leaves no triangles made for the engine behind: twice the cloud's size.
    removeCloudMade(path.join(job.dir, 'input'))
  }
}

/** The files made from the point clouds in input/ (cloudMadeFiles), gone. */
function removeCloudMade(inputDir) {
  let files
  try {
    files = fs.readdirSync(inputDir).map((f) => path.join(inputDir, f)).filter((f) => fs.statSync(f).isFile())
  } catch {
    return []
  }
  const made = classifyInputs(files).clouds.flatMap((c) => cloudMadeFiles(inputDir, c)).filter((f) => files.includes(f))
  for (const f of made) fs.rmSync(f, { force: true })
  return made
}

/** What a scan corrected per axis (calibration.js) is called beside it, and the folder of its other pieces. */
const CALIBRATED = 's2c-calibrated-'
/** What a scan cleaned before modelling (cloud/beforerun.js) is called beside it, and the folder it is cleaned in. */
const CLEANED = 's2c-cleaned-'

/** A file a run made beside the scans (a corrected or a cleaned copy): not one of the scans as given. */
export const madeByRun = (name) => name.startsWith(CALIBRATED) || name.startsWith(CLEANED)

/** The corrected and cleaned copies a run made of its scans, gone: the engine holds what it opened. */
function removeCalibrated(dir) {
  const input = path.join(dir, 'input')
  for (const f of fs.existsSync(input) ? fs.readdirSync(input) : []) if (madeByRun(f)) fs.rmSync(path.join(input, f), { force: true })
  fs.rmSync(path.join(dir, CALIBRATED), { recursive: true, force: true })
  fs.rmSync(path.join(dir, `${CLEANED}work`), { recursive: true, force: true })
  fs.rmSync(path.join(dir, `${CLEANED}pieces`), { recursive: true, force: true })
}

async function runJob(job, ctx, run = {}) {
  const { engine, settings, log, signal } = ctx
  const event = ctx.event ?? (() => {})
  let s = settings.get()
  // Spent before the engine was started afresh (afresh.js): off what the month's limit had left as the run began.
  if (ctx.spent > 0 && s.llm?.monthLeftUsd > 0) s = { ...s, llm: { ...s.llm, monthLeftUsd: Math.max(0.01, s.llm.monthLeftUsd - ctx.spent) } }
  // A cloud model chosen with no key to call it (AUDIT Q4): stopped before anything is done or cleared. Not a check
  // against a CAD part: it models nothing, so it needs no model.
  if (job.purpose !== 'inspect') requireModel(settings, log)
  const inputDir = path.join(job.dir, 'input')
  const outDir = path.join(job.dir, 'out')
  fs.mkdirSync(outDir, { recursive: true })
  // Picked up where the app's stopping cut it short: from the checkpoint that run left (checkpoint.json).
  const stopped = job.resume ? readCheckpoint(job.dir) : null
  const again = preparesAgain(stopped, { job, useLlm: s.pipeline?.useLlm })
  const resume = again ? null : stopped
  if (again) log('Nothing of the part was built yet: its scan is prepared again, so that the part comes out as in a run that was not cut short')
  // The second half of a part modelled by hand (byhand.js): never begun afresh, which would clear what the person drew on.
  if (job.handed && !resume) throw new Error('The prepared scan is gone: prepare it again.')
  // A run starts clean: nothing the last run made may pass for this one's.
  if (!resume) {
    clearRun(job.dir)
    // A checkpoint an earlier run kept (cancelled) is not this run's to pick up from.
    dropCheckpoint(job.dir)
  }
  const base = safeName(job.name)
  const result = { id: job.id, name: job.name, started: new Date().toISOString(), prep: [], warnings: [] }
  // Where the run's seconds go (runclock.js, GPU.md GP1): each stage's, and the app's own calls to the engine.
  const clock = runClock(result)
  Object.assign(run, { result, clock })
  const stage = (name, progress) => {
    clock.stage(name)
    ctx.stage(name, progress)
  }
  // What a scan taken through a scanner add-on was made with (CAPTURE.md Y13), for the report.
  if (job.capture) result.capture = job.capture
  if (trialOf(job.capture)) log("A trial: the scan's points were put together here from the scanner's saved frames, and how accurate that is has not been shown yet; its reports say so")
  const call = async (tool, args, { timeoutMs } = {}) => clock.engine(tool, async () => whole(await engine.call(tool, args, { signal, ...(timeoutMs ? { timeoutMs } : {}) })))
  const tryCall = async (tool, args, { quiet = false, refused = null, timeoutMs } = {}) => {
    try {
      return await call(tool, args, { timeoutMs })
    } catch (err) {
      if (err.code === 'cancelled' || err.code === 'page_lost') throw err
      refused?.(err)
      if (!quiet || err.code === 'timeout') result.warnings.push(`${tool}: ${err.message}`)
      log(`${tool} refused: ${err.message}`)
      return null
    }
  }

  if (resume) {
    Object.assign(result, resume.result, { started: result.started, resumed: { savedAt: resume.savedAt ?? null, turns: resume.turns ?? 0 } })
    // The clock goes on from what the run cut short had counted.
    clock.from(resume.result?.clock)
    stage('engine', 5)
    await engine.ensurePage()
    await call('session_reset', { discard: true })
    await call('project_load', { path: job.handed ? path.join(job.dir, job.handed.project) : resume.project, discard: true })
    if (job.handed) {
      delete result.resumed
      // The scan's mesh edited there (studiomesh.js): the project has the scan as opened, which the part is checked against.
      result.meshEdited = meshSaid(nextMesh(job.dir)) ?? undefined
      log('The part modelled by hand in Studio: to be checked, measured and exported')
    } else log(`Picked up where the last run stopped: the checkpoint saved ${resume.turns ? `after ${resume.turns} turns of modelling` : resume.modelled ? 'once the part was built' : 'before modelling'}`)
    // Hints, caliper readings or the scan's preparation changed while it was paused: the run goes on with those it began
    // with, and says so rather than dropping them without a word (jobs.js, AUDIT-2026-11-30 J10).
    const unused = changedWords(job.changedSince)
    if (unused) {
      const said = `The ${unused} changed since this run began are not used by it: it was picked up from its checkpoint. Run it again from the start to use them.`
      result.warnings.push(said)
      log(said)
    }
    let kept = false
    try {
      const done = await modelAndFinish({ engine, settings, s, job, result, call, tryCall, log, stage, clock, event, signal, qa: resume.qa, inspect: resume.inspect, align: resume.align, bounds: resume.bounds, tol: resume.tol, base, outDir, resume, froze: ctx.froze })
      if (job.handed) {
        takeMesh(job.dir)
        dropHandWork(job.dir, [job.handed.project, job.handed.note, ...(job.handed.also ?? [])])
      }
      return done
    } catch (err) {
      kept = Boolean(job.handed) || keepsCheckpoint(err)
      if (job.handed) {
        // Back to the scan waiting to be modelled, what the person drew untouched (jobs.js).
        clearHalf(job.dir)
        writeJson(job.dir, 'result.json', { ...resume.result, status: 'byhand', bounds: resume.bounds })
      }
      throw err
    } finally {
      // The engine's own folder, made beside the project it was given.
      if (job.handed) dropEmptyWork(job.dir)
      // Cancelled, or stopped by a refused key: the checkpoint stays, so the turns paid for can be picked up (jobs.js offers it).
      if (!signal?.aborted && !kept) dropCheckpoint(job.dir)
    }
  }

  // ---- ingest
  stage('ingest', 2)
  // Triangles an earlier run made from a point cloud and did not get to remove (the app was
  // stopped partway): the cloud is meshed again, and they are not taken for a mesh the user dropped.
  removeCloudMade(inputDir)
  removeCalibrated(job.dir)
  const dropped = fs.readdirSync(inputDir).filter((f) => fs.statSync(path.join(inputDir, f)).isFile()).map((f) => path.join(inputDir, f))
  // Measured by a plan (plans.js, CAPTURE.md Y49): only against the CAD part it was made on.
  const wrong = job.plan && job.inspect !== false ? await planPartWrong(job.plan, dropped.filter((f) => /\.(step|stp)$/i.test(f))) : null
  if (wrong) throw new Error(wrong)
  // A list of named points (points.js, CAPTURE.md Y48) is not a scan: kept apart, read once the scan lies on the CAD part.
  const lists = dropped.filter(isPointsList)
  // A glTF, GLB or FBX (CLEANUP.md K61): written as a PLY in its own units for the engine, which does not open them.
  const files = dropped.filter((f) => !lists.includes(f)).map((f) => {
    if (!ENGINE_UNREAD.has(ext(f))) return f
    const u = chooseUnits(f, job.units)
    log(`${path.basename(f)} read as a PLY for the engine (${u.units}: ${u.from})`)
    return meshAsPly(f, path.join(job.dir, 'converted', `${path.parse(f).name}.ply`), u.units)
  })
  // A STEP beside the scan is the part as drawn: the scan is checked against it, not modelled (inspect.js).
  const ref = job.inspect === false ? null : referenceOf(files, (f) => fs.statSync(f).size)
  if (job.plan && job.inspect !== false && !ref) throw new Error(`There is no scan in this job for the plan “${job.plan.name}” to measure.`)
  const picked = classifyInputs(ref ? ref.rest : files)
  let namedPoints = null
  if (ref) {
    result.inspect = { reference: path.basename(ref.reference) }
    log(`Checking the scan against ${result.inspect.reference}, the CAD part dropped with it`)
    if (ref.others.length) result.warnings.push(`More than one STEP came with the scan: checked against ${result.inspect.reference}, the largest; ${ref.others.join(', ')} left out.`)
    if (lists.length) {
      const list = readPointsList(fs.readFileSync(lists[0], 'utf8'))
      namedPoints = { file: path.basename(lists[0]), sha256: await fingerprint(lists[0]), points: list.points }
      log(`${list.points.length} named points to read, from ${namedPoints.file}${list.skipped.length ? `; ${list.skipped.length} lines left out (line ${list.skipped[0].line}: ${list.skipped[0].why})` : ''}`)
      if (list.skipped.length) result.warnings.push(`${list.skipped.length} lines of ${namedPoints.file} were left out: line ${list.skipped[0].line}, ${list.skipped[0].why}${list.skipped.length > 1 ? ', and others' : ''}.`)
      if (lists.length > 1) result.warnings.push(`More than one list of points came with the scan: ${namedPoints.file} read, ${lists.slice(1).map((f) => path.basename(f)).join(', ')} left out.`)
    }
  } else if (lists.length) result.warnings.push(`${lists.map((f) => path.basename(f)).join(', ')} left out: named points are read only against a CAD part, dropped with the scan as a STEP.`)
  let scanFile = picked.mesh
  // A part scanned in pieces: the largest opened, the others merged into it (pieces.js).
  const pieces = job.pieces && picked.meshes.length > 1 ? piecesOf(picked.meshes) : []
  if (pieces.length > 1) scanFile = pieces[0]
  // The scan's own files, which marks made on it belong to (marks.js): before any copy of them is made.
  const markFiles = picked.cloud && !picked.mesh ? [picked.cloud] : pieces.length > 1 ? [...pieces] : [scanFile]
  let pieceWarnings = []
  let cloud = null
  // Cleaned before it is modelled, where Settings ask (CLEANUP.md decision 5, cloud/beforerun.js) or the scan was taken
  // whole from a scanner's program (job.cleanFirst, CAPTURE.md Y41): only what is not
  // the part taken away; a part in pieces, each piece before they are merged. A STEP is a drawing. The copy, in mm, is
  // what is opened or merged; a piece's copy keeps its name, by which it is told and its pairs are found.
  let cloudFile = picked.cloud
  let cleanedUnits = null
  /** A cleaned copy's file name → the piece's own, and its units as read. */
  const cleanedAs = new Map()
  const pieceName = (file) => cleanedAs.get(path.basename(file))?.name ?? path.basename(file)
  const cleanFirst = s.cleaning?.beforeRuns === true || job.cleanFirst === true
  // What a cleanup's mesh had made up, left out of the scan modelled (cloud/onlyscanned.js, CLEANUP.md K48).
  let madeUp = leftOutOf(job.dir, scanFile)
  let toClean = cleanFirst && job.purpose !== 'clean' ? (pieces.length > 1 ? pieces : [scanFile ?? picked.cloud]).filter((f) => f && !/\.(step|stp)$/i.test(f)) : []
  // A raw capture takes the whole one click instead (CLEANUP.md K80, cloud/wholeclean.js), and is modelled from the
  // mesh it ends in; so does a cleanup of this part changed by hand, whatever Settings say now. Not a check against a
  // CAD part, whose scan is measured as it was taken, nor pieces placed by the person's own points.
  if ((toClean.length || changedByHand(job.dir)) && !ref && !job.piecePairs && job.purpose !== 'clean') {
    const clouds = job.pieces && !picked.mesh ? piecesOf(picked.clouds) : []
    const files = (clouds.length > 1 ? clouds : pieces.length > 1 ? pieces : [scanFile ?? picked.cloud]).filter((f) => f && !/\.(step|stp)$/i.test(f))
    stage('cleanfirst', 3)
    try {
      const w = files.length ? await cleanWhole({ job, files }, { engine, settings, log, signal }) : { whole: false, why: 'no scan to clean' }
      if (w.whole) {
        // Beside the scans, as every copy a run makes: the engine keeps its work folder where the scan it opened lies.
        const copy = path.join(inputDir, `${CLEANED}${path.parse(files[0]).name}.stl`)
        fs.copyFileSync(w.file, copy)
        if (!scanFile) cloudFile = w.cloud
        scanFile = copy
        cleanedUnits = { units: 'mm', from: 'put in mm when it was cleaned' }
        toClean = []
        // Aligned and merged by the cleanup: one scan from here.
        pieces.length = 0
        result.whole = { ...w.summary, by: w.by, at: w.at }
        result.cleaned = [{ file: files.map((f) => path.basename(f)).join(', '), points: w.summary.points, kept: w.summary.kept, steps: w.summary.steps, found: w.summary.found }]
        result.prep.push(describeWhole(w.summary, w.by))
        madeUp = w.left
        log(`Cleaned whole before modelling: ${(w.summary.points - w.summary.kept).toLocaleString('en')} of ${w.summary.points.toLocaleString('en')} points taken away`)
      } else log(`Not cleaned whole before modelling: ${w.why}`)
    } catch (err) {
      // A cleanup the person changed or answered is what the part is to be made of: not modelled without it.
      if (err.code === 'cancelled' || signal?.aborted || changedByHand(job.dir)) throw err
      const said = `The scan could not be cleaned whole before modelling (${err.message}): only what is surely not the part is taken away.`
      result.warnings.push(said)
      log(said)
    }
  }
  if (toClean.length) {
    stage('cleanfirst', 3)
    result.cleaned = []
    for (const [i, file] of toClean.entries()) {
      const mesh = file === scanFile || pieces.length > 1
      const name = path.basename(file)
      const stem = path.parse(file).name
      // The first (the scan opened) beside the scans; the others in a folder each, under the piece's own name.
      const out = i ? path.join(job.dir, `${CLEANED}pieces`, String(i), `${stem}.stl`) : path.join(inputDir, `${CLEANED}${stem}.${mesh ? 'stl' : 'ply'}`)
      if (i) fs.mkdirSync(path.dirname(out), { recursive: true })
      const what = pieces.length > 1 ? name : 'the scan'
      try {
        const r = await apart('forRun', { file, workDir: path.join(job.dir, `${CLEANED}work`), out, units: job.units ?? null, mesh }, { log, signal })
        // Points picked to place the pieces are in their files' units: a piece read in others keeps them, as it came.
        if (r.used && pieces.length > 1 && r.units !== 'mm' && job.piecePairs) {
          fs.rmSync(out, { force: true })
          log(`Not cleaned before modelling, ${name}: it is in ${r.units}, and the points picked to place the pieces are in their files' units`)
          continue
        }
        if (!r.used) {
          log(`Not cleaned before modelling${pieces.length > 1 ? `, ${name}` : ''}: ${r.why}`)
          continue
        }
        const units = { units: 'mm', from: r.units === 'mm' ? r.unitsFrom : `${r.units} (${r.unitsFrom}), put in mm when it was cleaned` }
        if (pieces.length > 1) {
          pieces[i] = out
          cleanedAs.set(path.basename(out), { name, units })
        }
        if (i === 0) {
          if (mesh) scanFile = out
          else cloudFile = out
          cleanedUnits = units
        }
        result.cleaned.push({ file: name, points: r.points, kept: r.kept, steps: r.steps, found: r.found, ...(r.triangles ? { triangles: r.triangles } : {}) })
        result.prep.push(describeCleaned(r, pieces.length > 1 ? name : null))
        log(`Cleaned before modelling${pieces.length > 1 ? `, ${name}` : ''}: ${(r.points - r.kept).toLocaleString('en')} of ${r.points.toLocaleString('en')} points taken away`)
      } catch (err) {
        if (err.code === 'cancelled' || signal?.aborted) throw err
        const said = `${what === 'the scan' ? 'The scan' : what} could not be cleaned before modelling (${err.message}): it is modelled as it was scanned.`
        result.warnings.push(said)
        log(said)
      }
    }
  }
  if (madeUp) {
    result.madeUp = madeUp
    result.prep.push(leftOutWords(madeUp))
    log(`${leftOutWords(madeUp).step[0].toUpperCase()}${leftOutWords(madeUp).step.slice(1)}`)
  }
  if (!scanFile && cloudFile) {
    // Points only: each becomes a small triangle in its tangent plane, wrapped into one skin after opening.
    // In a worker (cloudwork.js): seconds to minutes of arithmetic the service's thread stays free of.
    cloud = await cloudToSplatsApart(cloudFile, cloudMadeFiles(inputDir, cloudFile)[0], { log, signal })
    scanFile = cloud.file
    result.cloud = { from: path.basename(picked.cloud), points: cloud.points, read: cloud.read, normals: cloud.normals, spacing: cloud.spacing }
  }
  if (!scanFile) throw new Error('No scan in the job: drop an STL, PLY, OBJ or 3MF exported from Revo Scan.')
  result.scanFile = path.basename(scanFile)
  log(`Scan: ${result.scanFile}`)

  // The scanner's own scale error (calibration.js): a scale per axis goes into a copy of the files, before
  // anything opens them; one scale for every direction goes in with scan_scale, once the scan is whole.
  if (job.calibrationMissing) result.warnings.push('The scanner calibration chosen for this scan is no longer in Settings: the scan is at the size the file says.')
  let calibration = job.calibration ?? null
  if (calibration && /\.(step|stp)$/i.test(scanFile)) {
    log('A STEP is a drawing, not a scan: no scanner calibration applied')
    calibration = null
  }
  let stretch = null
  if (calibration?.apply === 'axes') {
    const k = calibration.axes.factors
    const made = async (file, i) => {
      // The scan's copy beside the scan: the engine keeps its work folder where the scan it opened lies. A piece's keeps its name.
      const out = i ? path.join(job.dir, CALIBRATED, String(i), path.basename(file)) : path.join(inputDir, `${CALIBRATED}${path.basename(file)}`)
      await stretchScanApart(file, out, k, { signal })
      return out
    }
    try {
      if (cloud) {
        fs.renameSync(await made(cloud.file, 0), cloud.file)
        stretchCloud(cloud.data, k)
        const b = cloud.bounds
        if (b) cloud.bounds = Object.fromEntries(Object.entries(b).map(([n, v]) => [n, v.map((x, i) => x * k[i])]))
      } else if (pieces.length > 1) {
        const all = []
        for (const [i, f] of pieces.entries()) all.push(await made(f, i))
        pieces.splice(0, pieces.length, ...all)
        scanFile = pieces[0]
      } else scanFile = await made(scanFile, 0)
      stretch = k
    } catch (err) {
      if (err.code === 'cancelled' || signal?.aborted) throw err
      result.warnings.push(`The scanner calibration "${calibration.name}" could not be applied (${err.message}): the scan is at the size the file says.`)
      calibration = null
    }
  }

  // ---- engine
  stage('engine', 5)
  await engine.ensurePage()

  // ---- open
  stage('open', 8)
  await call('session_reset', { discard: true })
  // The file's units: chosen, said in its header, or millimetres (units.js).
  const units = cleanedUnits ?? chooseUnits(cloud ? picked.cloud : scanFile, job.units)
  result.units = units
  if (units.units !== 'mm') log(`Units: ${units.units} (${units.from}); scaled to millimetres on opening`)
  if (cloud) cloudInMm(cloud, units.units)
  // A file in units the engine does not read (feet) is opened as a copy in inches, beside the scan as a calibrated one is and gone with it.
  const opens = async (file, u) => {
    if (ENGINE_UNITS.includes(u)) return { path: file, units: u }
    const out = path.join(inputDir, `${CALIBRATED}${u}-${path.basename(file).replace(CALIBRATED, '')}`)
    const k = MM_PER[u] / MM_PER.in
    await stretchScanApart(file, out, [k, k, k], { signal })
    return { path: out, units: 'in' }
  }
  const opened = await call('scan_open', { ...(await opens(scanFile, units.units)), discard: true })
  result.scan = opened.json?.scan ?? null
  log(`Opened: ${result.scan?.triangles ?? '?'} triangles, size ${result.scan?.size?.toFixed?.(1) ?? '?'} mm`)
  // A copy at another scale made to print (scaledcopy.js): said in the log and the report, as nothing else tells it from the part.
  if (job.copyScale) {
    const said = `This scan is a copy at ${+(100 * job.copyScale).toFixed(2)} % of the part's size, made to print: every size here is the copy's.`
    result.warnings.push(said)
    log(said)
  }
  const large = largeScanNote(result.scan?.triangles)
  if (large) {
    result.warnings.push(large)
    log(large)
  }
  if (pieces.length > 1) {
    stage('merge', 10)
    // A cleaned piece (above) is in mm, and told by its own name: in the log, the report and the pairs picked on it.
    const done = await mergePieces({ others: pieces.slice(1), unitsOf: (file) => cleanedAs.get(path.basename(file))?.units ?? chooseUnits(file, job.units), nameOf: pieceName, opened: opens, call, tryCall, log, pairsOf: (name) => job.piecePairs?.[name] ?? null })
    result.pieces = done
    const told = describePieces(done)
    if (told.prep) result.prep.push(told.prep)
    pieceWarnings = told.warnings
    const added = done.reduce((n, d) => n + (d.added ?? 0), 0)
    if (result.scan && added) result.scan = { ...result.scan, triangles: (result.scan.triangles ?? 0) + added }
  }
  if (cloud) {
    stage('wrap', 10)
    let w
    const [splatFile, closedFile] = cloudMadeFiles(inputDir, cloudFile)
    try {
      w = await wrapCloud({ cloud, call, tryCall, log })
    } catch (err) {
      // A side never scanned (the end it stood on) lets the wrap's ball inside. With the
      // file's normals the cloud is closed here instead (closecloud.js), across that side.
      // By the file's normals, or the estimated ones turned to face out (pointcloud.js orientNormals).
      if (!['file', 'estimated'].includes(cloud.normals) || isGone(err) || signal?.aborted) throw err
      log(`${err.message.split(':')[0]}. Closing it by its normals instead`)
      const closed = await closeCloudApart(cloud.data, closedFile, { log, signal })
      const reopened = await call('scan_open', { ...(await opens(closedFile, units.units)), discard: true })
      const mm = MM_PER[units.units] ?? 1
      w = { closed: true, triangles: closed.triangles, cell: Number((closed.cell * mm).toFixed(3)), inferred: Number((closed.inferredArea * mm * mm).toFixed(0)), open: Number((closed.openArea * mm * mm).toFixed(0)) }
      result.scan = reopened.json?.scan ?? result.scan
      result.scanFile = path.basename(closedFile)
      log(`Meshed the point cloud by its normals: ${w.triangles.toLocaleString('en')} triangles${w.open > 0 ? `, left open over the ${w.open} mm² that were never scanned` : `, ${w.inferred} mm² drawn where there were no points`}`)
    } finally {
      // The engine holds the wrapped (or closed) skin now: the triangles made for it, twice the
      // cloud's size, go. The cloud stays, for a run again; the report names the file only.
      for (const f of [splatFile, closedFile]) fs.rmSync(f, { force: true })
    }
    // The points were for the wrap and the close: not held through the hours of modelling after.
    cloud.data = null
    result.cloud.wrap = w
    result.scan = { ...result.scan, triangles: w.triangles }
    result.prep.push(
      w.closed
        ? {
            step: `meshed the point cloud (${cloud.points.toLocaleString('en')} points, normals ${cloud.normals === 'file' ? 'from the file' : 'estimated, turned to face out'}) by its normals, on a ${w.cell} mm grid`,
            note: w.open > 0 ? `left open over ${w.open} mm² where the scan had no points — a side never scanned, such as the one it lay on: the part's surface there is inferred` : w.inferred > 0 ? `${w.inferred} mm² closed over where the scan had no points — a side never scanned, such as the end it stood on: inferred surface` : undefined,
          }
        : {
            step: `meshed the point cloud (${cloud.points.toLocaleString('en')} points, normals ${cloud.normals === 'file' ? 'from the file' : 'estimated'}) by wrapping it, gaps under ${w.gap} mm bridged`,
            note: w.bridged > 0 ? `${w.bridged.toFixed(0)} mm² bridged where the scan had no points: inferred surface` : undefined,
          },
    )
  }

  // The scan at the size the calipers read (caliper.js), before anything is read off it. From here
  // the file's units stand for mmPer millimetres: the cut areas and the run's frame follow the scale.
  let mmPer = MM_PER[units.units] ?? 1
  if (job.calipers?.length) {
    const r = await tryCall('scan_scale', { references: caliperReferences(job.calipers, mmPer, stretch) })
    const told = r ? describeScale(r.json, job.calipers) : null
    if (told) {
      mmPer *= told.factor
      result.scaled = { factor: told.factor, pct: told.pct, readings: told.readings, spreadPct: told.spreadPct, size: told.size }
      result.prep.push(told.step)
      if (told.warning) result.warnings.push(told.warning)
      log(`Calipers: ${told.step.step}`)
      if (result.scan && told.size?.after) result.scan = { ...result.scan, size: told.size.after }
    } else result.warnings.push('The scan could not be scaled from the caliper readings: it is at the size the file says. Check the readings in Measure.')
  }
  // One scale from the scanner's calibration: the calipers' own, taken on this very part, goes before it.
  if (calibration) {
    let applied = Boolean(stretch)
    if (!stretch && !result.scaled) {
      const factor = calibration.uniform.factor
      const r = await tryCall('scan_scale', { factor })
      if (r) {
        applied = true
        mmPer *= factor
        if (result.scan && r.json?.size?.after) result.scan = { ...result.scan, size: r.json.size.after }
      } else result.warnings.push(`The scanner calibration "${calibration.name}" could not be applied: the scan is at the size the file says.`)
    }
    if (applied || result.scaled) {
      result.calibration = appliedCalibration(calibration, { calipers: Boolean(result.scaled) })
      if (applied) {
        const told = calibrationStep(result.calibration)
        result.prep.push(told)
        log(`Calibration: ${told.step}`)
      } else log(`Calibration: "${calibration.name}" left out, the caliper readings set the scale`)
    }
  }
  removeCalibrated(job.dir)
  // A check of a part measured warm or cold: the scan brought back to 20 °C, what a drawing's sizes are at (parttemp.js).
  if (job.purpose === 'inspect' && !/\.(step|stp)$/i.test(scanFile)) {
    const twenty = toTwenty(job.fields, result.scan?.size)
    if (twenty?.unknown) result.warnings.push(`The part was at ${twenty.c} °C, and how much "${twenty.material ?? 'no material'}" grows is not known here: its sizes are not brought back to 20 °C. Write its growth behind the material's name, such as "24 ppm".`)
    else if (twenty) {
      const r = await tryCall('scan_scale', { factor: twenty.factor })
      if (r) {
        mmPer *= twenty.factor
        if (result.scan && r.json?.size?.after) result.scan = { ...result.scan, size: r.json.size.after }
        const told = twentyStep(twenty)
        result.prep.push(told)
        log(`Temperature: ${told.step}`)
      } else {
        twenty.unknown = true
        result.warnings.push('The scan could not be brought back to 20 °C: its sizes are those at the temperature it was measured at.')
      }
    }
    if (twenty) result.twenty = twenty
  }

  // What the person brushed away (marks.js): gone before anything is read off the scan, measured against or modelled.
  const left = await leaveOutMarked({ dir: job.dir, files: markFiles, prepare: job.prepare, mmPer, stretch, triangles: result.scan?.triangles, call, tryCall, log, signal, work: markPointsApart })
  if (left?.dropped) {
    result.marksDropped = true
    result.warnings.push(left.dropped)
    log(left.dropped)
  } else if (left?.points) {
    result.marked = left
    result.prep.push(describeMarked(left))
    if (result.scan && left.left) result.scan = { ...result.scan, triangles: left.left }
  }

  // The scan's print, which marks made on the points it leaves are bound to (marks.js makeMarkPoints).
  result.scanPrint = scanPrint(markFiles)

  // The scans added to the part once it was built (addscan.js, ROADMAP.md B8), where they were placed then.
  if (job.added?.length) {
    stage('merge', 11)
    const added = await mergeAdded({ job, units: units.units, scale: mmPer / (MM_PER[units.units] ?? 1), stretch, settings: s, call, tryCall, log, signal, warn: (w) => result.warnings.push(w) })
    if (added.length) {
      result.addedScans = added
      for (const a of added) result.prep.push(addedStep({ ...a, source: 'kept' }))
      if (result.scan) result.scan = { ...result.scan, triangles: (result.scan.triangles ?? 0) + added.reduce((n, a) => n + a.added, 0) }
    }
  }

  // ---- inspect
  stage('inspect', 12)
  const qa = (await call('scan_qa', {})).json
  writeJson(job.dir, 'qa.json', qa)
  // Specks: pieces under a hundredth of the scan across, as the engine starts its panel. Said each time: a size given to
  // mesh.remove_islands stays the panel's (strays.js gives one), past this scan to the next opened in the same page.
  const speck = result.scan?.size > 0 ? { pieceSize: Math.round(result.scan.size * 10) / 1000 } : {}
  const inspect = (await tryCall('mesh_inspect', speck))?.json ?? null
  if (inspect) writeJson(job.dir, 'inspect.json', inspect)
  result.qa = { noise: qa?.noise, rims: qa?.rims?.count, sheet: sheetMetal(qa), tiltDeg: qa?.thickness?.tiltDeg, notes: qa?.notes }

  // ---- repair: the scan's own defects, before any measuring
  stage('repair', 16)
  let edited = false
  // The areas the person said to ignore (hints.js): cut out first, so nothing
  // after reads them as part. The scan is in its file's frame until aligned.
  const ignored = []
  for (const g of ignoreRegions(job.hints, mmPer, stretch)) {
    const cut = await tryCall('mesh_delete_marked', { region: { sphere: g.sphere } }, { quiet: true })
    if (cut) ignored.push(g.id)
  }
  if (ignored.length) {
    edited = true
    result.prep.push({ step: `cut out ${ignored.length} area${ignored.length === 1 ? '' : 's'} marked to ignore`, note: 'marked in the 3D view as not the part: omitted' })
    log(`Hints: ${ignored.length} area${ignored.length === 1 ? '' : 's'} to ignore cut out of the scan`)
  }
  // A box drawn on the scan as its file has it, before any run (look.js, jobs.js setPrepare): cut here, in the file's
  // own axes, where it is the box that was drawn. Squared to the run's axes it would be the box round its turned
  // corners, the larger, and what it left out (a turntable, the table) would be partly back; and the alignment below
  // then reads the part alone.
  if (job.prepare?.boxFrame === 'file' && job.prepare.box?.length) {
    const fileBox = boxInRun(job.prepare, { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: mmPer, ...(stretch ? { stretch } : {}) })
    const b = (await tryCall('session_state', {}))?.json?.scan?.bounds
    let cut = 0
    for (const c of boxCuts(fileBox, b)) if (await tryCall('mesh_cut', c, { quiet: true })) cut++
    if (cut) {
      edited = true
      result.clipFile = fileBox
      result.prep.push({ step: `kept only the scan inside the box ${describeBox(fileBox)}, as the scan lay in its file`, note: 'the rest cut away before the scan was aligned, as drawn on it before the run: omitted, not part of the part' })
      log(`Prepare: the scan cut to the box ${describeBox(fileBox)} in its file's axes (${cut} side${cut === 1 ? '' : 's'})`)
    }
  }
  // MetroY's marker dots first, while the scan is as scanned: each a small
  // disc proud of the surface, which every fit would take for the part.
  if (s.pipeline.removeMarkers !== false) {
    const dots = await removeMarkerDots({ dir: job.dir, call, tryCall, log })
    if (dots.removed.length) {
      edited = true
      const by = (d) => dots.removed.filter((x) => x.diameter === d).length
      result.prep.push({
        step: `removed ${dots.removed.length} MetroY marker dot${dots.removed.length === 1 ? '' : 's'} (${by(6)} × 6 mm, ${by(3)} × 3 mm)`,
        note: 'cut out and filled to the surface round each: omitted, not part of the part',
      })
      result.markers = dots.removed.map(({ center, diameter, height, filled }) => ({ center, diameter, height, filled }))
    }
  }
  // A sprayed part scans fat by the coat: the whole surface moved in by it.
  if (job.sprayMm > 0) {
    const r = await tryCall('mesh_offset', { direction: 'shrink', distance: job.sprayMm })
    if (r) {
      edited = true
      result.prep.push({ step: `shrank the scan ${job.sprayMm} mm for the scanning spray`, note: 'the thickness given for the coat, taken off every face' })
      log(`Scanning spray: the scan shrunk by ${job.sprayMm} mm`)
    }
  }
  if (s.pipeline.removeIslands && (inspect?.islands?.islands ?? 0) > 0) {
    const r = await tryCall('mesh_remove_islands', speck.pieceSize ? { size: speck.pieceSize } : {})
    if (r) {
      edited = true
      result.prep.push({ step: 'removed floating specks', islands: inspect.islands.islands })
    }
  }
  // Loose sheets of scan lying over the surface, too large to be specks (strays.js): read on the scan as it stands, a
  // piece of the part the scan left apart kept.
  if (s.pipeline.removeIslands && (inspect?.islands?.pieces ?? 2) > 1) {
    const strays = await removeStrays({ dir: job.dir, edited, tryCall, read: (file) => strayPiecesApart(file, { signal }), log }).catch((err) => {
      if (isGone(err) || signal?.aborted) throw err
      log(`Strays: not read (${err.message})`)
      return null
    })
    if (strays) {
      edited = true
      const n = strays.strays.length
      result.prep.push({ step: `removed ${n} loose sheet${n === 1 ? '' : 's'} of scan lying over the surface`, sheets: strays.strays, note: `each within ${strays.near} mm of a surface whole beneath it: a second skin, not part of the part` })
    }
  }
  // The holes to fill: the job's own size (Prepare the scan), else the settings'.
  const fillUnder = job.prepare?.fillHolesMm ?? s.pipeline.fillHolesUnderMm
  if (fillUnder > 0 && (inspect?.holes?.holes ?? 0) > 0) {
    // The open end of a bore is left open (holes.js): a patch there domes up the bore and out of its face.
    const r = await fillScanHoles({ dir: job.dir, size: fillUnder, tryCall, log })
    if (r?.filled) {
      edited = true
      result.prep.push({ step: `filled scan holes under ${fillUnder} mm`, holes: r.filled, note: 'missing data patched on the mesh only; the model infers larger gaps from the part itself' })
    }
    if (r?.bores.length) {
      const n = r.bores.length
      result.prep.push({ step: `left ${n} open end${n === 1 ? '' : 's'} of bores open`, note: "where the face a bore ends in was not scanned, its rim is a small hole: filled, it would cap the bore and dome up out of it" })
    }
  }
  // Smoothing the scan's scatter (Prepare the scan): sharp edges kept, each point moved a little at most.
  const smooth = SMOOTH[job.prepare?.smooth ?? 'none']
  if (smooth) {
    const r = await tryCall('mesh_smooth', smooth)
    if (r) {
      edited = true
      result.prep.push(smoothWords(job.prepare.smooth))
    }
  }
  if (edited) await tryCall('mesh_use_edited', {})

  // The tolerance the run will hold to, from the first reading of the scan:
  // the reduction holds a share of it, and the scan checks weigh what they find against it.
  // A cloud fused from a scanner's frames keeps how sure each point is (sureness.js, CAPTURE.md Y20): read off the
  // service's thread, for the tolerance here and, once the part's axes are known, where the scan is unsure.
  const sure = await openSurenessApart(cloudFile, { signal }).catch((err) => {
    if (err.code === 'cancelled' || signal?.aborted) throw err
    log(`How sure the scan is could not be read: ${err.message}`)
    return null
  })
  const tol = chooseTolerance({ jobTolerance: job.tolerance, defaultTolerance: s.pipeline.defaultTolerance, qa, sureness: sure })
  // Where the frames disagree by more than a third of the tolerance, in the scan's own coordinates until the axes are known.
  let unsureAt = null
  if (sure) {
    try {
      unsureAt = await sure.places(unsureLimit(tol.T))
    } finally {
      sure.close()
    }
  }
  // Reduced after the repairs (the marker dots and holes are read on the scan as
  // scanned) and before the alignment, which then votes the faces of the light
  // mesh, not millions of triangles (reduction.js, AUDIT O2, O4).
  const tri = result.scan?.triangles ?? 0
  if (tri > s.pipeline.maxTriangles) {
    const t0 = Date.now()
    const r = await tryCall('mesh_reduce', { maxTriangles: s.pipeline.maxTriangles, tolerance: reduceTolerance(tol.T) })
    if (r && (await tryCall('mesh_apply_reduced', {})) && (await tryCall('mesh_use_edited', {}))) {
      const told = describeReduction(r.json?.reduced ?? r.json, { fromTriangles: tri, T: tol.T, maxTriangles: s.pipeline.maxTriangles })
      result.prep.push({ ...told.step, seconds: Math.round((Date.now() - t0) / 100) / 10 })
      if (told.warning) result.warnings.push(told.warning)
      log(`${told.step.step}${told.step.note ? `: ${told.step.note}` : ''}`)
    }
  }

  // ---- align
  stage('align', 20)
  const align = (await call('align_auto', { level: 'settled' })).json
  writeJson(job.dir, 'align.json', align)
  result.align = { note: align?.note, largestTiltDeg: align?.square?.largest?.tiltDeg }
  // The person's axes (axes.js), relative to align_auto's pose: levelled on the
  // bottom in their up direction, the long side laid on +X.
  result.axes = { up: '+z', x: '+x', words: describeAxes(null) }
  let pose = align
  if (validAxes(job.orientation) && !isIdentity(job.orientation)) {
    const b = (await call('session_state', {})).json?.scan?.bounds
    const turned = b ? await tryCall('align_datum', datumArgs(job.orientation, b)) : null
    if (turned) {
      result.axes = { ...job.orientation, words: describeAxes(job.orientation) }
      pose = turned.json
      // Turned by less or more than a quarter, the box it was levelled under is not the part's own: set down on its lowest point.
      const low = isOblique(job.orientation) ? (await call('session_state', {})).json?.scan?.bounds?.min?.[2] : 0
      if (Math.abs(low) > 1e-3) pose = (await tryCall('align_datum', { origin: { point: [0, 0, low] } }))?.json ?? pose
      log(`Axes ${result.axes.words}`)
    }
  }
  // Where the file's coordinates now lie (hints.js): the hints, placed in any
  // earlier run's axes, follow the part into these.
  result.frame = frameOf(pose, mmPer, stretch)
  if (sure) {
    // How sure the scan is, its unsure places in these axes.
    const { places: _p, close: _c, ...sum } = sure
    const unsure = unsureAt && { ...unsureAt, places: unsureAt.places.map((p) => ({ ...p, at: toRun(p.at, result.frame).map((v) => Number(v.toFixed(1))) })) }
    result.sureness = { ...sum, unsure }
    log(`How sure the scan is: ${sum.onePct} % seen by one frame only; the others' frames disagree by ${sum.medianMm ?? '—'} mm at the median${unsure ? `, by more than ${unsure.limitMm} mm over ${unsure.pct} % of it` : ''}`)
  }
  result.hints = hintsInRun(job.hints, result.frame).map((h) => ({ ...h, used: h.kind === 'ignore' ? ignored.includes(h.id) : null }))
  // Keep only the scan inside the box (Prepare the scan), in these axes: a turntable, putty or the table cut away.
  const box = boxInRun(job.prepare, result.frame)
  // Cut already, in the file's own axes: the box is said as it lies in these, and nothing is cut twice.
  if (box && result.clipFile) result.clip = box
  else if (box) {
    const b = (await call('session_state', {})).json?.scan?.bounds
    let cut = 0
    for (const c of boxCuts(box, b)) if (await tryCall('mesh_cut', c, { quiet: true })) cut++
    if (cut && (await tryCall('mesh_use_edited', {}))) {
      result.clip = box
      result.prep.push({ step: `kept only the scan inside the box ${describeBox(box)}`, note: 'the rest cut away in Prepare the scan: omitted, not part of the part' })
      log(`Prepare: the scan cut to the box ${describeBox(box)} (${cut} side${cut === 1 ? '' : 's'})`)
    }
  }

  // A sparse CAD export (densify.js): points added inside its faces, so the sections the model is read from close.
  const dense = await densifySparse({ qa, maxTriangles: s.pipeline.maxTriangles, tryCall, log })
  if (dense) result.prep.push(dense)
  // No second scan_qa to compare noise: on a reduced mesh its two-ring fits span millimetres
  // of curved surface and read the curve as scatter. The reduction says what it moved, above.
  const state = (await call('session_state', {})).json
  const bounds = state?.scan?.bounds
  // A part this small with no unit stated may be in inches: said, never changed by itself.
  const hint = bounds ? unitsHint(bounds.max.map((v, i) => v - bounds.min[i]), units) : null
  if (hint) {
    result.unitsHint = hint
    result.warnings.push(`This part is ${hint.sizeMm.join(' × ')} mm, read as millimetres because the file does not say. If the file is in inches, it is ${hint.ifInches.join(' × ')} mm: run it again in inches.`)
  }
  await tryCall('project_save', { path: path.join(outDir, `${base}_prep.bananascan`) })
  // Scan check warnings (scancheck.js), before anything is modelled: a doubled
  // skin from the scan's points and normals, faces out of parallel, a bowed face.
  forgetScanPoints(job.dir, { marked: Boolean(result.marked) })
  result.scanChecks = await checkScan({ dir: job.dir, qa, T: tol.T, tryCall, log })
  for (const w of surenessWarnings(result.sureness)) {
    log(`Scan check: ${w.text}`)
    result.scanChecks.push(w)
  }
  if (!result.marked && fs.existsSync(path.join(job.dir, 'scan-points.ply'))) noteScanPoints(job.dir, { frame: result.frame, scan: result.scanPrint })
  // The scan's faces (regions.js): flat and round, for the 3D view's Regions tool and the model's brief.
  // Those a person corrected in Studio stand in place of what is read there (handfaces.js).
  const regions = correctedByHand(job.dir, await readRegions({ tryCall, log }), result.frame, log)
  if (regions) {
    writeJson(job.dir, 'regions.json', regions)
    result.regions = { faces: regions.faces.length, rounds: regions.rounds.length, freeform: regions.freeform.length, ...(regions.byHand ? { byHand: regions.byHand } : {}) }
    // Whether the scan lies askew as a whole, told from walls that lean by a draft (askew.js; STUDIO.md W44).
    result.align.askew = askewOf(regions)
  }
  // The engine's own words and tilt are of its alignment, before the turn: said of the part as laid, and so to the model.
  if (result.axes.words !== describeAxes(null)) {
    const { askew } = result.align
    result.align = { ...turnedAlign(regions, result.axes.words), ...(askew !== undefined ? { askew } : {}) }
  }
  // Faces that read noisy, said with their likely cause on the results page (scanadvice.js): each candidate's
  // scatter read on the scan's points, where a shallow curve does not count, against the largest other faces' read so.
  let noisy = null
  if (regions?.noisy?.faces?.length) {
    const boxes = [...regions.noisy.faces, ...(regions.noisy.others ?? [])].map((f) => f.box)
    const scatters = await localScatterApart(path.join(job.dir, 'scan-points.ply'), boxes).catch(() => [])
    noisy = noisySummary(regions.noisy, scatters, qa?.noise?.median)
  }
  result.scanAdvice = scanAdvice({ noisy, sprayMm: job.sprayMm })
  if (noisy) log(`Scan advice: ${noisy.faces} face${noisy.faces === 1 ? ' reads' : 's read'} noisy, scattered ${noisy.sigma} mm against ${noisy.rest} mm on the rest — shiny, dark or clear surfaces; a light coat of spray helps`)
  // A piece of the part left out, or merged doubtfully, is said before modelling too.
  result.scanChecks.push(...pieceWarnings.map((text) => ({ kind: 'pieces', text })))
  for (const c of result.scanChecks) result.warnings.push(c.text)
  // Asked to check the axes before modelling: stop here, the scan's points
  // written for the 3D view, until the person confirms or turns them. So does a scan cleaned whole where the cleanup
  // is unsure of what it took (CLEANUP.md K80), until the person goes on or changes the cleanup.
  const unsure = result.whole?.by === 'app' && result.whole.unsure.length > 0 && job.cleanConfirmed !== result.whole.at
  if ((job.checkAxes && !job.axesConfirmed) || unsure) {
    result.waitFor = unsure ? 'cleaned' : 'axes'
    await tryCall('export_cloud', { format: 'ply', path: path.join(job.dir, 'scan-points.ply') }, { quiet: true })
    result.status = 'waiting'
    result.bounds = bounds
    clock.stop()
    writeJson(job.dir, 'result.json', result)
    log(unsure ? `Waiting: the cleanup is unsure of ${result.whole.unsure.length} place${result.whole.unsure.length === 1 ? '' : 's'}; go on as it is, or open the cleanup` : 'Waiting: check the axes in the 3D view, then model')
    return result
  }

  result.tolerance = tol
  if (ref) return inspectAndFinish({ engine, s, job, result, call, tryCall, log, stage, clock, tol, base, outDir, refFile: ref.reference, namedPoints, froze: ctx.froze })
  // The checkpoint: what the run knows so far and the prepared scan's project, to pick up from if the app stops.
  writeCheckpoint(job.dir, { result, qa, inspect, align, bounds, tol, turns: 0, usage: null }, path.join(outDir, `${base}_prep.bananascan`))
  // Modelled by the person in Studio (byhand.js): the run ends here, its checkpoint kept for them to go on from.
  if (job.byHand) {
    await waitByHand({ dir: job.dir, result, bounds, tryCall })
    clock.stop()
    writeJson(job.dir, 'result.json', result)
    log('The scan is ready: model it in Studio')
    return result
  }
  let kept = false
  try {
    return await modelAndFinish({ engine, settings, s, job, result, call, tryCall, log, stage, clock, event, signal, qa, inspect, align, bounds, tol, base, outDir, resume: null, froze: ctx.froze })
  } catch (err) {
    kept = keepsCheckpoint(err)
    throw err
  } finally {
    // Cancelled, or stopped by a refused key: the checkpoint stays, so the turns paid for can be picked up (jobs.js offers it).
    if (!signal?.aborted && !kept) dropCheckpoint(job.dir)
  }
}

/**
 * The scan checked against the CAD part dropped with it (inspect.js): fitted onto it and moved into its
 * coordinates, the part brought in as the body, then the run's own review and reports, without exports
 * of the part (it is the person's own). Pass or fail at the tolerance.
 */
async function inspectAndFinish({ engine, s, job, result, call, tryCall, log, stage, clock = null, tol, base, outDir, refFile, namedPoints = null, froze = [] }) {
  stage('model', 40)
  const placed = await placeOnReference({ refFile, T: tol.T, call, tryCall, log })
  result.inspect = { ...result.inspect, fit: placed.fit, bounds: placed.bounds }
  result.route = 'inspect'
  // What the engine said of the scan squared to its own axes is not of it as it lies now (askew.js).
  result.align = { note: ontoCadPart(result.inspect.reference) }
  const check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
  result.bodyCheck = (check?.bodies ?? []).map((b) => ({ name: b.name, valid: b.valid, closed: b.closed, solids: b.solids, voids: b.voids, volume: b.volume, faces: b.faces }))
  if (!result.bodyCheck.length) throw new Error(`${result.inspect.reference} holds no solid to check the scan against.`)
  if (placed.fit.ambiguous) result.warnings.push('More than one way round fits the scan onto the CAD part nearly as well (a symmetric part): check the deviation map is not of the part turned.')
  return finishPart({
    dir: job.dir,
    job,
    outDir,
    base,
    T: tol.T,
    result,
    call,
    printPdf: (file) => engine.printPdf(file),
    tryCall,
    log,
    stage,
    clock,
    lang: languageOf(s),
    sizes: sizesOf(s),
    inspectOnly: true,
    namedPoints,
    froze,
    isMet: () => false,
  })
}

/** How a scan checked against a CAD part lies, for the report's Alignment. */
const ontoCadPart = (reference) => `Fitted onto the CAD part, ${reference}, and in its coordinates.`

/** A run stopped by a refused key (AUDIT Q4) keeps its checkpoint: Run again picks up once a new key is set. */
export const keepsCheckpoint = (err) => err?.code === 'key-refused' || err?.code === 'page_lost'

/** The plain words for a refused key: what happened, and what to do. */
export function keyRefusedMessage(model, error) {
  const said = String(error ?? '').split('\n')[0].slice(0, 200)
  return `The AI provider refused the key for ${model}${said ? ` (${said})` : ''}. Set a new key in Settings → AI model, then run it again: it picks up where it stopped.`
}

/** Turns of modelling between checkpoints. */
export const CHECKPOINT_EVERY = 4

/** The run's checkpoint: { ...state, project, savedAt }, or null when there is none whole. */
export function readCheckpoint(dir) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'checkpoint.json'), 'utf8'))
    const project = path.join(dir, 'checkpoint.bananascan')
    return fs.existsSync(project) && c.result && c.tol ? { ...c, project } : null
  } catch {
    return null
  }
}

/**
 * Whether a run picked up from its checkpoint (cp, readCheckpoint) prepares its scan again instead: one of the built-in
 * route that had built nothing yet. The engine puts the middle of a scan aligned in its session elsewhere than that of
 * the same scan opened from a project; a cut's axes start there, and outlines fitted from another start come out
 * otherwise. So a part came out one way or the other by whether the engine's page had frozen: one capture's levels
 * fitted 0.3 % of it or 22.2, another's revolve 45.9 or 39 (CLEANUP.md K80). The preparing takes half a minute. Not
 * with an AI model, whose turns are paid for and never the same, nor where what the run began with has changed since.
 */
export const preparesAgain = (cp, { job = {}, useLlm = false } = {}) => Boolean(cp) && !useLlm && !job.handed && !cp.modelled && !cp.turns && !cp.usage && !job.changedSince?.length

/** The checkpoint written: the state as JSON, and the project — copied from a saved one, when given. */
export function writeCheckpoint(dir, state, fromProject = null) {
  // Each written whole or not at all: a crash mid-write leaves the last one, never half a file.
  if (fromProject && fs.existsSync(fromProject)) copyFileAtomic(fromProject, path.join(dir, 'checkpoint.bananascan'))
  writeFileAtomic(path.join(dir, 'checkpoint.json'), JSON.stringify({ ...state, savedAt: new Date().toISOString() }))
}

export function dropCheckpoint(dir) {
  for (const f of ['checkpoint.json', 'checkpoint.bananascan']) fs.rmSync(path.join(dir, f), { force: true })
}

/**
 * The part modelled and finished, from the prepared scan: a run's own, or a
 * checkpoint's (resume: what the cut-short run had spent and built). While
 * the AI model works, the project is saved every few turns as the checkpoint.
 */
async function modelAndFinish({ engine, settings, s, job, result, call, tryCall, log, stage, clock, event, signal, qa, inspect, align, bounds, tol, base, outDir, resume, froze = [] }) {
  // ---- model
  stage('model', 25)
  // Asked to pause (jobs.js pause) before modelling began: stopped here, the checkpoint saved before modelling kept.
  if (job.pause?.requested()) {
    job.pause.now()
    throw Object.assign(new Error('Paused'), { code: 'cancelled' })
  }
  // The person's own AI agent (external.js), through the app's MCP server: no model of the app's own is called.
  const external = s.llm?.provider === 'external' && s.pipeline?.useLlm !== false
  // Its model, or the built-in route, had finished when the run was cut short: nothing of it is made again (saved so, below).
  const modelled = resume?.modelled === true
  const chosen = external || modelled ? null : await configureLlm(settings, { log, warn: (w) => (result.warnings.push(w), log(w)) })
  const llm = chosen?.llm ?? null
  let route = 'profile'
  // The built-in route's part as the model's start (settings pipeline.seedFromRoute): not for a run picked up, nor a broken part.
  // What the app reads off the scan by itself, for the model to check rather than find (scanFacts); a reading that fails is left out.
  const regionsRead = (external || llm) && !resume ? readJsonIf(job.dir, 'regions.json') : null
  // A mostly freeform scan: where its slabs can be cut, read beforehand (three section stacks, a second or two).
  const cutsText = regionsRead && mostlyFreeform(regionsRead) && bounds ? cutsNote(await closedCuts({ tryCall, bounds })) : ''
  const regionsText = [regionsRead ? regionsNote(regionsRead) : '', cutsText].filter(Boolean).join('\n')
  const facts = (external || llm) && !resume ? await scanFacts({ dir: job.dir, bounds, signal, tol: qa?.tessellation?.cad ? tol.T : null }).catch((err) => (err.code === 'cancelled' ? Promise.reject(err) : (log(`The scan's readings for the model failed: ${err.message}`), null))) : null
  const factsNote = [scanFactsNote(facts), regionsText].filter(Boolean).join('\n\n')
  // The person's photos (photos.js, ROADMAP.md A10): for whoever models the part and can look at them, and said where nobody can.
  const given = photosFor(job.photos)
  const photos = (external || llm) && given.length ? await photosToSend({ jobDir: job.dir, photos: given, small: Boolean(chosen?.contextTokens && chosen.contextTokens < 128000), sees: external || llm.vision, log }) : null
  if (!modelled) result.photos = given.length && !job.handed ? { given: given.map(({ shows, note }) => ({ shows, note })), seen: (photos?.pictures ?? []).flatMap((p, k) => (p ? [k + 1] : [])) } : undefined
  if (given.length && !job.handed && !modelled && !result.photos.seen.length)
    result.warnings.push(`${given.length === 1 ? 'The photo was' : `The ${given.length} photos were`} not looked at: ${!external && !llm ? 'the built-in route models from the scan alone' : photos?.pictures.length ? 'they could not be read' : 'the AI model is set up without vision'}.`)
  const seedNote = (external || llm) && !resume && !job.broken && s.pipeline?.seedFromRoute === true ? await seedFromRoute({ engine, bounds, T: tol.T, call, tryCall, log, result, signal, dir: job.dir, cadExport: Boolean(qa?.tessellation?.cad) }) : ''
  if (job.handed) {
    // The person modelled it, in Studio: taken as it stands, nothing of it snapped, mended or tried against the
    // built-in route's part.
    route = 'hand'
    result.hand = { did: handSteps(job.handed.did) }
    await waitForBodies(call, { log, signal, solidMs: 10000 }).catch((err) => (err.code === 'no_solid' ? null : Promise.reject(err)))
  } else if (modelled) {
    route = resume.route ?? 'agent'
    log(`${route === 'agent' ? 'The model had finished the part' : 'The part was built already'}: it is checked, measured and exported from there`)
    await waitForBodies(call, { log, signal, solidMs: 10000, busyMs: REOPEN_LIMIT_MS }).catch((err) => (err.code === 'no_solid' ? null : Promise.reject(err)))
  } else if (external) {
    route = 'agent'
    const opening = [openingMessage({ job, result, qa, inspect, align, bounds, tol, maxSteps: s.llm.maxSteps, seedNote, factsNote, photos: given }), photosBrief(photos?.list, { seen: result.photos?.seen.length ?? 0 })].filter(Boolean).join('\n\n')
    // The brief the app's own model gets, its system prompt then the opening message: one text for the agent to read first.
    const brief = `${systemPrompt({ maxSteps: s.llm.maxSteps })}${languageNote(languageName(languageOf(s)))}

---

${resume ? `${opening}

${resumeNote(resume)}` : opening}`
    const before = resume?.usage ?? null
    let agentCalls = 0
    const ext = await runExternalAgent({
      engine,
      job,
      brief,
      photos,
      // Names kept out of what the person's own agent reads too, as from the app's model (AUDIT-2026-11-30 S13).
      hideNames: job.hideNames ?? s.privacy?.hideNames === true,
      signal,
      log,
      onEvent: (e) => {
        event({ ...e, type: 'agent', subtype: e.type })
        // The bar moves with the agent's calls, as it does with the app's model's turns (about two calls a turn).
        if (e.type === 'tool') stage('model', Math.min(85, 25 + Math.round((60 * ++agentCalls) / (2 * s.llm.maxSteps))))
      },
      // Asked to pause (jobs.js pause): the checkpoint saved before the agent's next call, then the run stopped.
      // And every few calls, as the app's own model's turns are (about two calls a turn).
      onCall: async (n) => {
        const pausing = job.pause?.requested() === true
        if (!pausing && n % (2 * CHECKPOINT_EVERY)) return
        const saved = await tryCall('project_save', { path: path.join(job.dir, 'checkpoint.bananascan') }, { quiet: true })
        if (saved) writeCheckpoint(job.dir, { result, qa, inspect, align, bounds, tol, turns: (before?.turns ?? 0) + n, usage: before })
        if (!pausing) return
        if (saved) job.pause.now()
        throw Object.assign(new Error('Paused'), { code: 'cancelled' })
      },
    })
    result.agent = { model: 'Your AI agent', external: true, usage: { turns: (before?.turns ?? 0) + ext.calls }, finish: ext.finish, error: ext.error ?? null, stoppedBy: null, fallback: null }
    if (ext.error) {
      result.warnings.push(`${ext.error}: the part is as it left it.`)
      log(`Agent stopped: ${ext.error}`)
    }
  } else if (llm) {
    route = 'agent'
    log(`Modelling with ${llm.label}${chosen.contextTokens ? ` (${Math.round(chosen.contextTokens / 1024)}k context)` : ''}`)
    const reviewer = reviewerConfigured(settings, (w) => (result.warnings.push(w), log(w)))
    // A second model to carry on with when this one fails for good (F6).
    const fb = fallbackFor(settings)
    // What the cut-short run spent counts against this run's limits.
    const before = resume?.usage ?? null
    const maxSteps = Math.max(15, s.llm.maxSteps - (before?.turns ?? 0))
    const maxCost = resumedCostLimit(s.llm, before)
    const opening = openingMessage({ job, result, qa, inspect, align, bounds, tol, maxSteps: s.llm.maxSteps, seedNote, factsNote, photos: llm.vision ? given : [] })
    const agent = await runAgent({
      engine,
      llm,
      photos,
      reviewer,
      fallback: fb?.llm ?? null,
      fallbackRefused: fb?.refused ?? null,
      job,
      maxSteps,
      maxCost,
      maxTokens: tokenLimit(s, before),
      // The scan's overhangs, for a finish sent back: the review's worst places on them named (agent.js overhangPlaces).
      overhangs: facts?.overhangs ?? [],
      // The app's angle check under the model's reviews once the score reaches the target (agent.js anglesNote).
      angles: async () => (stallsIn(froze, COMPARE) ? null : anglesMidRun({ dir: job.dir, T: tol.T, call, log })),
      curves: () => sketchCurves({ T: tol.T, get: async (tool, args) => (await call(tool, args))?.json ?? null }),
      language: languageName(languageOf(s)),
      // The part's and its files' names kept out of what the model reads (F9): the job's choice, else the settings'.
      hideNames: job.hideNames ?? s.privacy?.hideNames === true,
      onTurnEnd: async (u) => {
        // Asked to pause (jobs.js pause): the checkpoint saved at this turn's end, whatever its count, then the run stopped
        // as a cancel stops it (the checkpoint kept). Not saved: the next turn's end tries again.
        const pausing = job.pause?.requested() === true
        if (!pausing && u.turns % CHECKPOINT_EVERY) return
        const saved = await tryCall('project_save', { path: path.join(job.dir, 'checkpoint.bananascan') }, { quiet: true })
        if (saved) writeCheckpoint(job.dir, { result, qa, inspect, align, bounds, tol, turns: (before?.turns ?? 0) + u.turns, usage: addedUsage(before, u) })
        if (pausing && saved) job.pause.now()
      },
      // A pause asked while a failed call waits to be tried again stops the run there, not after the wait (jobs.js, AUDIT-2026-11-30 L6).
      pauseSignal: () => job.pause?.signal ?? null,
      // The model's waits and its tool calls' seconds, into the run's clock as they are counted.
      onClock: clock.agent(),
      contextTokens: chosen.contextTokens,
      signal,
      log,
      onEvent: (e) => {
        event({ ...e, type: 'agent', subtype: e.type })
        if (e.type === 'usage') stage('model', Math.min(85, 25 + Math.round((60 * e.usage.turns) / s.llm.maxSteps)))
      },
      context: resume ? `${opening}\n\n${resumeNote(resume)}` : opening,
    })
    // The engine's page gone under it: the run's to deal with (afresh.js), not a model that failed.
    if (agent.lost) throw agent.lost
    result.agent = { model: llm.label, usage: addedUsage(before, agent.usage), finish: agent.finish, error: agent.error ?? null, stoppedBy: agent.stoppedBy ?? null, fallback: agent.fallback ?? null }
    if (agent.fallback) result.warnings.push(`${agent.fallback.from} failed at turn ${agent.fallback.turn} (${agent.fallback.reason}: ${agent.fallback.error}): the fallback model, ${agent.fallback.to}, carried on from there${photos && llm.vision && fb?.llm?.vision === false ? ', without the photos, as it is set up without vision' : ''}.`)
    spendWarnings(result, agent, s.llm.maxCostUsd)
    // The second opinion's key refused: the part finished without it, and the report says so (AUDIT Q4).
    if (agent.reviewer?.error) result.warnings.push(agent.reviewer.error)
    // A refused key (AUDIT Q4) stops the job: never the built-in route quietly in the model's place. The fallback
    // model, set up and allowed, has had its turn already (agent.js askModel, said in the log). The checkpoint is
    // saved as the model left the part, so Run again picks up from there with the new key.
    if (agent.keyRefused) {
      const turns = (before?.turns ?? 0) + (agent.usage?.turns ?? 0)
      const saved = await tryCall('project_save', { path: path.join(job.dir, 'checkpoint.bananascan') }, { quiet: true })
      if (saved) writeCheckpoint(job.dir, { result, qa, inspect, align, bounds, tol, turns, usage: addedUsage(before, agent.usage) })
      const message = keyRefusedMessage(agent.model ?? llm.label, agent.error)
      log(`Stopped: ${message}`)
      throw Object.assign(new Error(message), { code: 'key-refused' })
    }
    if (agent.error) {
      result.warnings.push(`The model stopped: ${agent.error}`)
      log(`Agent stopped: ${agent.error}`)
    }
    // Its best closed part put back where it ended on none or a worse one (agent.js keepBest).
    if (agent.best) await keepBestOfRun({ tryCall, call, best: agent.best, result, log, signal })
  } else {
    log('No LLM set up: using the deterministic profile route')
  }
  // What the model made is paid for: saved, so that a run cut short from here on does not ask it again.
  if (route === 'agent' && !modelled && !result.agent?.error) {
    const saved = await tryCall('project_save', { path: path.join(job.dir, 'checkpoint.bananascan') }, { quiet: true })
    if (saved) writeCheckpoint(job.dir, { result, qa, inspect, align, bounds, tol, turns: result.agent?.usage?.turns ?? 0, usage: result.agent?.usage ?? null, modelled: true })
  }

  if (route === 'agent' && !(await keepBetterOfSeed({ tryCall, call, signal, T: tol.T, result, log }))) {
    const routeArgs = { engine, bounds, call, signal, dir: job.dir, broken: job.broken, cadExport: Boolean(qa?.tessellation?.cad) }
    if (await keepBetterOfRoute({ tryCall, T: tol.T, result, log, routeArgs })) route = 'agent+profile'
  }
  let check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
  const hasBody = () => (check?.bodies ?? []).some((b) => b.closed && b.solids >= 1)
  if (route === 'hand' && !hasBody()) throw new Error('There is no closed solid to make the part of: open it in Studio again and close it.')
  if (!hasBody()) {
    if (route === 'agent') result.warnings.push(await clearUnfinished({ tryCall, outDir, base, log }))
    route = route === 'agent' ? 'agent+profile' : 'profile'
    const told = (result.hints ?? []).filter((h) => h.kind !== 'ignore').length
    if (told) result.warnings.push(`${told} hint${told === 1 ? '' : 's'} on the scan ${told === 1 ? 'is' : 'are'} read by an AI model only: the built-in route used the areas to ignore alone. Set up a model, then run again.`)
    await profileRoute({ engine, bounds, T: tol.T, call, tryCall, log, result, signal, dir: job.dir, broken: job.broken, cadExport: Boolean(qa?.tessellation?.cad) })
    // A broken part the built-in route made whole by its mirror (mirror.js); else it is as scanned, break and all.
    // A gear's snapped teeth are whole on the gear too (gears.js).
    if (job.broken && !result.profile?.whole && (job.broken.mode === 'piece' || !(result.profile?.gears ?? []).some((g) => snappedTeeth(g).length)))
      result.warnings.push(
        job.broken.mode === 'piece'
          ? 'A replacement piece is made by an AI model only: the built-in route modelled the part as scanned. Set up a model, then run again.'
          : 'The built-in route found no plane the part is the mirror of itself across to make it whole by: it is modelled as scanned, break and all. An AI model rebuilds it otherwise: set one up, then run again.',
      )
    check = (await tryCall('reverse_body_check', {}))?.json
    // The route's part saved as a model's is: minutes of work, and made again it need not come out the same.
    if (hasBody()) {
      const saved = await tryCall('project_save', { path: path.join(job.dir, 'checkpoint.bananascan') }, { quiet: true })
      if (saved) writeCheckpoint(job.dir, { result, qa, inspect, align, bounds, tol, turns: result.agent?.usage?.turns ?? 0, usage: result.agent?.usage ?? null, modelled: true, route })
    }
  }
  // A small closed body the model left beside its part — a piece a cut split off — set aside before the snaps, the
  // angles, the review and the exports read it as part of the part (setAsideLeftovers). Not a replacement piece's two
  // bodies, which are meant.
  let hidden = []
  if (route === 'agent' && hasBody() && !signal?.aborted && job.broken?.mode !== 'piece') {
    // What the model hid itself is in no file: not one of the part's bodies. Not where that would leave no solid —
    // the part hidden by mistake is still the part.
    const shown = await shownBodies({ check, tryCall })
    if (shown.hidden.length && closedSolid(shown.check)) {
      hidden = shown.hidden
      const solids = hidden.filter((b) => b.closed && b.solids >= 1)
      if (solids.length) log(`Hidden by the model, in none of the files: ${solids.map((b) => `“${b.name}” (${Number(Number(b.volume).toFixed(2))} mm³)`).join(', ')}`)
    }
    const lo = await setAsideLeftovers({ check: hidden.length ? shown.check : check, T: tol.T, tryCall, log })
    if (lo?.set.length) result.leftovers = lo
    if (lo?.kept.length) {
      const names = lo.kept.map((b) => `“${b.name}” (${Number(Number(b.volume).toFixed(1))} mm³)`).join(', ')
      result.warnings.push(`The model left ${lo.kept.length === 1 ? 'a second closed body' : `${lo.kept.length} more closed bodies`} beside the part: ${names}. ${lo.kept.length === 1 ? 'It is' : 'They are'} exported with it, each a solid of its own: check the STEP before using it.`)
      log(`The part came out as ${lo.kept.length + 1} closed bodies: ${names} beside ${lo.part ?? 'the part'}; all exported`)
    }
  }
  if (route === 'hand') {
    // What the person hid is in no file, as after a change made in Studio.
    const shown = await shownBodies({ check, tryCall })
    if (closedSolid(shown.check)) hidden = shown.hidden
  }
  // What the model built, its faces snapped to the part's axes and to each
  // other within ±0.5° as the built-in route's are, kept only where the part
  // fits the scan as well after (snap.js, AUDIT Q1).
  if (route === 'agent' && hasBody() && !signal?.aborted) {
    // A snap that leaves a fin on the part is taken back by itself (snap.js): the part's bodies meshed and read
    // before the first snap and after each that holds. No scan readings yet: every thin wall counts, before and after.
    const solid = new Set(partBodies(check, result.leftovers, hidden).filter((b) => b.closed && b.solids >= 1).map((b) => b.name))
    const fins = async (known) => {
      try {
        return (await partFins({ stl: path.join(job.dir, 'fins-snap.stl'), T: tol.T, wanted: solid, tryCall, known }))?.list ?? null
      } catch (err) {
        if (err.code === 'cancelled' || err.code === 'page_lost') throw err
        return null
      }
    }
    const sp = await snapPart({ T: tol.T, tryCall, ...(solid.size ? { fins } : {}) })
    if (sp) {
      result.snapped = { snaps: sp.snaps, refused: sp.refused, ...(sp.undone ? { undone: sp.undone } : {}) }
      if (sp.snaps.length) log(`Snapped what the model built: ${snapSummary(sp.snaps)}; ${sp.after?.withinT} % within ±${tol.T} mm after, ${sp.before?.withinT} % before`)
      if (sp.undone) log(`${sp.undone.snaps} snaps taken back: ${sp.undone.why}`)
      for (const r of sp.refused) log(`${r.sketch}: a face ${r.offDeg}° off ${r.words} left as fitted: ${r.why}${r.fin ? '' : `, past ±${tol.T} mm`}`)
    }
  }
  // Walls the model left leaning against the scan, leaned to it by a draft where the part and its fit hold (mendAngles).
  if (route === 'agent' && hasBody() && !signal?.aborted && !job.broken && !stallsIn(froze, COMPARE)) {
    const md = await mendAngles({ dir: job.dir, T: tol.T, call, log })
    if (md?.mended.length) {
      result.anglesMended = md
      check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json ?? check
    }
  }
  // Holes a cut left closed by a skin, a hair short of the face: the cut carried on (finmend.js). By hand, only told of.
  if (route !== 'hand' && hasBody() && !signal?.aborted && !stallsIn(froze, COMPARE)) {
    const wanted = new Set(partBodies(check, result.leftovers, hidden).filter((b) => b.closed && b.solids >= 1).map((b) => b.name))
    const read = () => partFins({ stl: path.join(job.dir, 'fins-mend.stl'), T: tol.T, wanted, tryCall, hairs: true })
    // Its own failure is no run's: the part is as it was, and what is thin is told of by the check of the finished part.
    const ms = wanted.size
      ? await mendSkins({ tryCall, read, log }).catch((err) => {
          if (isGone(err) || signal?.aborted) throw err
          log(`Skins: not looked for (${err.message})`)
          return null
        })
      : null
    if (ms) result.skinsMended = ms
    if (ms?.mended.length) check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json ?? check
  }
  result.route = route
  if (route.includes('profile') && result.photos?.seen.length) result.warnings.push("The part is the built-in route's, which does not look at photos: what only they show is not in it.")
  result.bodyCheck = partBodies(check, result.leftovers, hidden)
  if (!hasBody()) throw new Error('No closed solid could be built from this scan.')
  // The built-in route makes one part: more solids than one, or a hollow inside, is a piece cut off or sealed in — said, never passed quietly.
  if (route === 'profile') {
    const pieces = result.bodyCheck.reduce((n, b) => n + (Number(b.solids) || 1), 0)
    const hollows = result.bodyCheck.reduce((n, b) => n + (Number(b.voids) || 0), 0)
    if (pieces > 1) result.warnings.push(`The part came out as ${pieces} solids, not one: a piece of it is cut off from the rest. Check the STEP before using it.`)
    if (hollows > 0) result.warnings.push(`The part has ${hollows === 1 ? 'a hollow' : `${hollows} hollows`} sealed inside it. Check the STEP before using it.`)
  }

  // A broken part made as a replacement piece: both bodies there, named as the model was told (broken.js).
  result.broken = job.broken && route !== 'hand' ? { ...job.broken } : null
  if (job.broken?.mode === 'piece' && route === 'agent') {
    const named = result.agent?.finish?.bodies ?? {}
    const whole = named.whole || WHOLE_BODY
    const piece = named.piece || PIECE_BODY
    const both = (await tryCall('reverse_body_set', { body: whole, name: WHOLE_BODY }, { quiet: true })) && (await tryCall('reverse_body_set', { body: piece, name: PIECE_BODY, color: 'orange' }, { quiet: true }))
    if (both) Object.assign(result.broken, { whole: WHOLE_BODY, piece: PIECE_BODY })
    else result.warnings.push('The model left no replacement piece beside the whole part: the whole part is exported.')
  }

  // The agent's verdict counts only when the score agrees with it.
  return finishPart({
    dir: job.dir,
    job,
    outDir,
    base,
    T: tol.T,
    givenT: tol.why === 'given',
    froze,
    result,
    call,
    printPdf: (file) => engine.printPdf(file),
    tryCall,
    log,
    stage,
    clock,
    exportStl: s.pipeline.exportStl,
    printOptions: { export3mf: s.pipeline.export3mf !== false || job.purpose === 'print', clearanceMm: s.pipeline.printClearanceMm ?? 0.15, stlInches: s.pipeline.exportStlInches === true, stepSchema: s.pipeline.stepSchema, kFactor: s.pipeline.kFactor },
    cad: outputBase(s.pipeline.fileNames, job, base),
    purpose: job.purpose,
    inScanFrame: job.scanFrame ?? s.pipeline.keepScanFrame === true,
    lang: languageOf(s),
    sizes: sizesOf(s),
    // Met only where the review said so: with no review there is no verdict to claim (AUDIT-2026-11-30 V3).
    isMet: (target) => builtMet(result, target),
  })
}

/**
 * Whether a part as built may claim the plan's verdict: modelled by the AI model (result.route 'agent'), its finish
 * "met", and the review saying so (AUDIT-2026-11-30 V3). The build's rule, and "Back to the part as built"'s: the same
 * part judged the same way (AUDIT-2026-11-30 J10).
 */
export function builtMet(result, target) {
  return result?.route === 'agent' && result.agent?.finish?.status === 'met' && target?.met === true
}

/**
 * The spend limit of a run picked up from its checkpoint (before: what the cut-short run spent). The run's own limit
 * has that spend taken off, at least a fifth of it left; what the month has left (llm.monthLeftUsd, jobs.js) had it
 * taken off already, counted as the cut-short run stopped, so it is not taken off twice (AUDIT-2026-11-30 M5).
 * llm: the run's settings — maxCostUsd, the limit it is held to (the smaller of the run's and the month's), and with a
 * monthly limit runLimitUsd, the run's own as set. 0: no limit.
 */
export function resumedCostLimit(llm, before) {
  const cap = Number(llm?.maxCostUsd) || 0
  if (!(cap > 0) || !before?.costKnown) return cap
  const month = Number.isFinite(llm.monthLeftUsd) && llm.monthLeftUsd > 0 ? llm.monthLeftUsd : null
  const own = month != null ? Number(llm.runLimitUsd) || 0 : cap
  const ownLeft = own > 0 ? Math.max(0.2 * own, own - (before.cost ?? 0)) : Infinity
  return Math.min(ownLeft, month ?? Infinity)
}

/** Two runs' model usage added up (a resumed run and the one cut short). */
export function addedUsage(a, b) {
  if (!a) return b
  if (!b) return a
  const sum = { input: a.input + b.input, output: a.output + b.output, cost: (a.cost ?? 0) + (b.cost ?? 0), costKnown: Boolean(a.costKnown && b.costKnown), turns: a.turns + b.turns }
  // What each model spent (F6), over both runs.
  if (a.byModel || b.byModel) {
    sum.byModel = structuredClone(a.byModel ?? {})
    for (const [who, u] of Object.entries(b.byModel ?? {})) sum.byModel[who] = addedUsage(sum.byModel[who], u)
  }
  return sum
}

/** What changed of a part since its run began, in words ("hints and caliper readings"), or '' for nothing. */
export function changedWords(kinds = []) {
  const words = { hints: 'hints', calipers: 'caliper readings', prepare: "scan's preparation" }
  const list = (Array.isArray(kinds) ? kinds : []).map((k) => words[k]).filter(Boolean)
  if (!list.length) return ''
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}

/** What a resumed model is told: where it stands, and to carry on rather than start over. */
export function resumeNote(resume) {
  const turns = resume.turns ?? 0
  return [
    `RESUMED: this run was cut short${turns ? `, after ${turns} turns of modelling` : ', before any modelling was kept'}.`,
    turns
      ? 'The session you are in is the project saved then: the scan prepared and aligned as above, and the features, bodies and plan you had built (reverse_feature_list, reverse_plan, session_state). Read them first, review the part against the scan, and carry on from where it stood — do not start over unless what is there is wrong.'
      : 'The session you are in is the prepared scan, as above: model it from the start.',
  ].join(' ')
}

/**
 * What the spend limit did, as warnings: it stopped the model, or it could
 * not apply because the provider does not say what a call costs.
 */
export function spendWarnings(result, agent, maxCostUsd) {
  const limit = Number(maxCostUsd)
  if (!(limit > 0)) return
  if (agent.stoppedBy === 'spend') {
    result.warnings.push(`The spend limit ($${limit.toFixed(2)} a run) stopped the model at $${agent.usage.cost.toFixed(2)}: the part is as it stood then. Raise the limit in Settings → AI model to let it go further.`)
  } else if (agent.stoppedBy === 'tokens') {
    const used = (agent.usage?.input ?? 0) + (agent.usage?.output ?? 0)
    result.warnings.push(`The token limit stopped the model at ${(used / 1e6).toFixed(1)} million tokens: the part is as it stood then. Raise it in Settings → AI model to let it go further.`)
  } else if (agent.usage && agent.usage.costKnown === false && agent.usage.turns > 0) {
    result.warnings.push(`The spend limit ($${limit.toFixed(2)} a run) could not apply: this provider does not say what a call costs. Give the model's price in Settings → AI model, or set a token limit there.`)
  }
}

/** What a run makes in the job folder, beside out/ — written again by every run. */
export const RUN_FILES = ['result.json', 'review.json', 'model.json', MADE_FILE, 'qa.json', 'inspect.json', 'align.json', 'scan-points.ply', 'deviation-scan.ply', 'deviation-reference.ply', 'markers-scan.ply', 'provenance.json', 'sections.json', 'angles.json', ...MESH_FILES]

/**
 * Clear what the last run made before a new one: every file in out/ (the
 * STEP, STL, pictures, report, the project and the copy as built) and the
 * run's files beside it. Otherwise a run that fails leaves the last one's
 * results looking like its own, and "Back to the part as built" opens the
 * last run's part. The input, the job record, its log and the model's
 * transcripts stay.
 */
export function clearRun(dir) {
  const out = path.join(dir, 'out')
  if (fs.existsSync(out)) for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f), { recursive: true, force: true })
  for (const f of RUN_FILES) fs.rmSync(path.join(dir, f), { force: true })
}

/**
 * The project a finished job saved, and the copy kept of it as first built. Found by the part's name as its files
 * are named now; else the one project in out/ — a part renamed since it was built, or built before names kept
 * letters outside a–z (Gehäuse's files are Geh_use) — so a change and "Back to the part as built" still find it,
 * and write their files under the name they had.
 */
export function projectFiles(dir, name) {
  let base = safeName(name)
  const out = path.join(dir, 'out')
  if (!fs.existsSync(path.join(out, `${base}.bananascan`))) {
    let projects = []
    try {
      projects = fs.readdirSync(out).filter((f) => f.endsWith('.bananascan') && !/_(prep|as-built)\.bananascan$/.test(f))
    } catch {
      /* no out folder yet */
    }
    if (projects.length === 1) base = projects[0].slice(0, -'.bananascan'.length)
  }
  return { base, project: path.join(out, `${base}.bananascan`), asBuilt: path.join(out, `${base}_as-built.bananascan`) }
}

/** A profile is tried with its corners sharp, their rounds read along them, where it fits this much of the scan as it is, %. */
const SHARP_FROM = 50
const SHARP_MOST = 99.5

/** How long the page may stay busy building the part before a change gives up. */
export const SETTLE_LIMIT_MS = 5 * 60 * 1000

export const closedSolid = (check) => (check?.bodies ?? []).some((b) => b.closed && b.solids >= 1)

/**
 * project_load and a change to the tree answer before the page has rebuilt
 * the bodies — on a cold engine the CAD kernel may still be starting — so
 * what runs next (the check, the review, the export) can find none. Wait
 * until the page is idle, at most busyMs, then until a closed solid stands,
 * at most solidMs of idle time. Returns the reverse_body_check answer; throws
 * { code: 'busy' } or { code: 'no_solid', check } with a plain message.
 */
export async function waitForBodies(call, { log = () => {}, signal, busyMs = SETTLE_LIMIT_MS, solidMs = 30000, pauseMs = 1000, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const start = now()
  let said = false
  let idleSince = null
  let check
  let refused
  for (;;) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    const left = busyMs - (now() - start)
    const w = (await call('bananascan_wait', { for: 'idle', timeoutSeconds: Math.max(1, Math.min(40, Math.ceil(left / 1000))) }))?.json ?? {}
    if (w.state === 'running') {
      idleSince = null
      if (!said) log(`Waiting for the page to build the part${w.busy ? ` (${w.busy})` : ''}`)
      said = true
      if (now() - start >= busyMs) {
        throw Object.assign(new Error(`The page was still building the part after ${Math.round(busyMs / 1000)} s${w.busy ? ` (${w.busy})` : ''}: the part was left as it was. Try again.`), { code: 'busy' })
      }
    } else {
      idleSince ??= now()
      try {
        check = (await call('reverse_body_check', {}))?.json
        refused = null
      } catch (err) {
        if (err.code === 'cancelled' || err.code === 'page_lost') throw err
        check = null
        refused = err.message
      }
      if (closedSolid(check)) {
        // The idle wait itself holds until the page is done (up to 40 s), so a short build is only seen in the time.
        const took = now() - start
        if (said || took >= 2000) log(`The page finished building the part (${Math.round(took / 1000)} s)`)
        return check
      }
      if (now() - idleSince >= solidMs) {
        const n = (check?.bodies ?? []).length
        const found = refused ?? (n ? `${n} bod${n === 1 ? 'y' : 'ies'}, none a closed solid` : 'no bodies')
        throw Object.assign(new Error(`No closed solid was built (${found}).`), { code: 'no_solid', check, found })
      }
    }
    await sleep(pauseMs)
  }
}

/** Model turns an instruction may take, at most (and never more than the settings' budget). */
export const INSTRUCTION_STEPS = 25

/** What the model is told with a person's instruction: their words, the part as it stands, and what was done before. */
export function instructionMessage({ job, result, tree, instruction, maxSteps }) {
  const r = result.review ?? {}
  const finish = result.agent?.finish
  const features = (tree?.features ?? [])
    .map((f) => `- ${f.id} ${f.name} (${f.kind}${f.status !== 'ok' ? `, ${f.status}` : ''})${f.value !== undefined ? ` ${f.label} ${f.value} ${f.unit}${f.expr ? ` = ${f.expr}` : ''}` : ''}${f.dimensions?.length ? `; dimensions: ${f.dimensions.map((d) => `${d.id} ${d.label} ${d.value} ${d.unit}${d.expr ? ` = ${d.expr}` : ''}`).join(', ')}` : ''}`)
    .join('\n')
  const params = (tree?.parameters ?? []).map((p) => `- ${p.name} = ${p.expression} (${p.value} ${p.unit ?? ''})`).join('\n')
  return [
    `The person asks: "${instruction}"`,
    // "Point at the part" on the results page writes "at (x, y, z) mm" (in the person's language): a place they clicked.
    /\(\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*\)/.test(instruction)
      ? 'A point written (x, y, z) is a place the person clicked on the part in the 3D view, in mm, in the part\'s own axes as the project holds them: find the face, edge or feature there (reverse_body_describe, reverse_body_probe) before changing it.'
      : '',
    '',
    `Part: ${job.name}${job.description ? ` — the person's description: ${job.description}` : ''}`,
    `Tolerance T: ±${result.tolerance?.T ?? '?'} mm. Last review: ${r.withinT ?? '?'} % of the scan within ±T, rms ${r.rms ?? '?'} mm${r.target ? `; plan target ${r.target.target} %, got ${r.target.got} %` : ''}.`,
    `Built by: ${result.route ?? '?'}.${finish?.summary ? ` The model's summary then: ${String(finish.summary).slice(0, 800)}` : ''}`,
    finish?.inferred?.length ? `Inferred then (not seen by the scanner): ${finish.inferred.map((i) => `${i.region} (${i.evidence})`).join('; ').slice(0, 1200)}` : '',
    hintFacts(result.hints),
    result.edits?.length ? `Changed by hand since: ${result.edits.map((e) => (e.instruction ? `"${e.instruction}" → ${(e.changes ?? []).join('; ')}` : (e.changes ?? []).join('; '))).join(' | ').slice(0, 1500)}` : '',
    '',
    'Feature tree now:',
    features || '- (not read)',
    params ? `\nParameters:\n${params}` : '',
    '',
    `Budget: about ${maxSteps} turns. Make the change asked for, check it, and finish with what you changed.`,
  ]
    .filter((l) => l !== '')
    .join('\n')
}

/**
 * Change a finished part: open its project, make the edits (parameters,
 * features' numbers, sketch dimensions — model.js) or have the model make a
 * change the person describes in words, and finish it as a run does —
 * reviewed, exported, checked, reported. request: { edits }, { instruction }
 * or { revert: true }, back to the part as first built. The first change
 * keeps the project as built beside it, which revert opens.
 */
/** The part as edited by hand in Banana Scan's own window, saved in the job's folder until it is measured and exported. */
export const ENGINE_EDIT_FILE = 'engine-edit.bananascan'

/** What was done in Studio, in the change's note, at most. */
const NOTE_CHARS = 400
/** The change's one line in the part's history and its version: what was done, shortened. */
export function studioNote(did) {
  const lines = (did ?? []).map(String).filter((l, i, all) => l && l !== all[i - 1])
  if (!lines.length) return 'Edited in Studio'
  let text = ''
  for (const [i, l] of lines.entries()) {
    const next = text ? `${text}; ${l}` : l
    if (next.length > NOTE_CHARS) {
      if (!text) return `Edited in Studio: ${l.slice(0, NOTE_CHARS)}…`
      return `Edited in Studio: ${text}; and ${lines.length - i} more`
    }
    text = next
  }
  return `Edited in Studio: ${text}`
}

/** A change tried first (runEdit with request.preview): only numbers and features added by hand, which cost nothing. */
export const previewable = (request) => Boolean(request?.edits?.length) && !request.instruction && !request.revert && !request.fromEngine

/** What the model has made of a change so far, in the job's folder while it is at it: gone with the change. */
export const EDIT_SAVE = 'edit-save.bananascan'

/** What a model is told whose change was cut short, on the part as it had it then. */
export const editResumeNote = (turns) => `RESUMED: this change was cut short after ${turns} turns. The part you are in is the one saved then, with what you had changed in it, and the feature tree above is as it stands now. See first what of the change is made (reverse_feature_list), do what is still missing and nothing twice, check it, and finish with all you changed, before and after. The undo history does not reach back past this point.`

/** The change made (editOnce). The engine's page frozen under it (afresh.js): once more on a fresh one, from the part as it stood, or as its model had it when last saved. */
export async function runEdit(job, request, ctx) {
  const file = path.join(job.dir, EDIT_SAVE)
  // { turns, usage, project (the file, once there is one), made (the model's work done: its lines and its record) }.
  // There from the first where a model is asked: it is asked again only for what it had not come to save.
  let saved = request.instruction ? { turns: 0, usage: null } : null
  const kept = { file, at: () => saved, keep: (at) => (saved = { ...at, project: file }), finishing: false }
  const steps = { read: () => saved && { ...saved, modelled: Boolean(saved.made) }, write: (_dir, at) => (saved = { ...saved, usage: at.usage }), added: addedUsage }
  let again = false
  try {
    // Not the job itself: whether that is picked up from a checkpoint is its run's.
    return await throughFreeze({ dir: job.dir }, ctx, async (c) => {
      // Its files may be half replaced by the change's: put back first.
      if (again && kept.finishing && !ctx.asItStood) throw new Error('The engine stopped answering while the part was exported, and the part as it stood was not kept as a version: the change is not made again.')
      if (again) ctx.asItStood?.()
      again = true
      return editOnce(job, request, c, kept)
    }, steps, 'change')
  } finally {
    fs.rmSync(file, { force: true })
  }
}

async function editOnce(job, request, ctx, kept) {
  const { engine, settings, log, stage, signal } = ctx
  const resume = kept.at()?.project ? kept.at() : null
  const event = ctx.event ?? (() => {})
  const outDir = path.join(job.dir, 'out')
  const { base, project, asBuilt } = projectFiles(job.dir, job.name)
  const result = JSON.parse(fs.readFileSync(path.join(job.dir, 'result.json'), 'utf8'))
  // Edited by hand in Banana Scan's own window (service.js /banana) or in Studio (studio.js, request.studio: what was done there): the project as the person left it.
  const from = request.revert ? asBuilt : request.fromEngine ? path.join(job.dir, ENGINE_EDIT_FILE) : project
  if (!fs.existsSync(from)) throw new Error(request.revert ? 'This part has not been changed: there is no earlier version to go back to.' : request.fromEngine ? `The part as edited in ${request.studio ? 'Studio' : 'Banana Scan'} was not saved: open it there again.` : 'This job has no Banana Scan project to change.')
  result.warnings = runWarnings(result.warnings)
  const call = async (tool, args, { timeoutMs } = {}) => whole(await engine.call(tool, args, { signal, ...(timeoutMs ? { timeoutMs } : {}) }))
  const tryCall = async (tool, args, { quiet = false, refused = null, timeoutMs } = {}) => {
    try {
      return await call(tool, args, { timeoutMs })
    } catch (err) {
      if (err.code === 'cancelled' || err.code === 'page_lost') throw err
      refused?.(err)
      if (!quiet || err.code === 'timeout') result.warnings.push(`${tool}: ${err.message}`)
      log(`${tool} refused: ${err.message}`)
      return null
    }
  }
  stage('engine', 5)
  await engine.ensurePage()
  stage('open', 10)
  await call('session_reset', { discard: true })
  await call('project_load', { path: resume?.project ?? from, discard: true })
  // The edit, review and export need the bodies the project builds.
  try {
    await waitForBodies(call, { log, signal, ...(resume ? { solidMs: 10000 } : {}) })
  } catch (err) {
    // Saved half way through a change, it may have none yet.
    if (err.code === 'no_solid' && resume) log('The part as the model had it has no closed solid yet')
    else if (err.code === 'no_solid') throw new Error(`The saved project opened but built no closed solid (${err.found}): nothing was changed.`, { cause: err })
    else throw err
  }
  let changes
  // The tree before a change of numbers: what it must not break.
  let edited = null
  let planned = null
  let instructionRecord = null
  if (request.revert) {
    changes = ['back to the part as first built']
    log('Opened the part as first built')
  } else if (resume?.made) {
    if (!fs.existsSync(asBuilt)) fs.copyFileSync(project, asBuilt)
    changes = resume.made.changes
    instructionRecord = resume.made.record
    log('The model had made the change: it is checked, measured and exported from there')
  } else if (request.instruction) {
    // The person's words, made by the model: the same agent, told to change only what was asked.
    stage('model', 20)
    requireModel(settings, log)
    const chosen = await configureLlm(settings, { log, warn: (w) => log(w) })
    if (!chosen) throw new Error('No AI model is set up: choose one in Settings → AI model.')
    let s = settings.get()
    // Spent before the engine was started afresh: off what the month's limit had left as the change began (runJob).
    if (ctx.spent > 0 && s.llm?.monthLeftUsd > 0) s = { ...s, llm: { ...s.llm, monthLeftUsd: Math.max(0.01, s.llm.monthLeftUsd - ctx.spent) } }
    // What it was paid before a freeze counts against this change's limits: turns, tokens and dollars.
    const before = kept.at().usage
    const allSteps = Math.max(5, Math.min(INSTRUCTION_STEPS, s.llm.maxSteps || INSTRUCTION_STEPS))
    const maxSteps = Math.max(5, allSteps - (before?.turns ?? 0))
    const tree = await readModel(call).catch(orElse(null))
    if (!fs.existsSync(asBuilt)) fs.copyFileSync(project, asBuilt)
    log(`Asking ${chosen.llm.label}: "${request.instruction}"`)
    const fb = fallbackFor(settings)
    const photos = await photosToSend({ jobDir: job.dir, photos: photosFor(job.photos, request.photos ?? []), small: Boolean(chosen.contextTokens && chosen.contextTokens < 128000), sees: chosen.llm.vision, log })
    if (photos && !photos.pictures.some(Boolean)) result.warnings.push(`The photo${photos.list.length === 1 ? '' : 's'} given with the change ${photos.list.length === 1 ? 'was' : 'were'} not looked at: ${chosen.llm.vision ? 'they could not be read' : 'the AI model is set up without vision'}.`)
    const agent = await runAgent({
      engine,
      llm: chosen.llm,
      photos,
      fallback: fb?.llm ?? null,
      fallbackRefused: fb?.refused ?? null,
      job: { id: job.id, dir: job.dir, name: job.name },
      hideNames: job.hideNames ?? s.privacy?.hideNames === true,
      maxSteps,
      maxCost: resumedCostLimit(s.llm, before),
      maxTokens: tokenLimit(s, before),
      language: languageName(languageOf(s)),
      contextTokens: chosen.contextTokens,
      signal,
      log,
      instruction: true,
      onEvent: (e) => {
        event({ ...e, type: 'agent', subtype: e.type })
        if (e.type === 'usage') stage('model', Math.min(80, 20 + Math.round((60 * e.usage.turns) / allSteps)))
      },
      // Every few turns, as a run's checkpoint: what a freeze costs of the model's work.
      onTurnEnd: async (u) => {
        if (u.turns % CHECKPOINT_EVERY) return
        if (await tryCall('project_save', { path: kept.file }, { quiet: true })) kept.keep({ turns: (resume?.turns ?? 0) + u.turns, usage: addedUsage(before, u) })
      },
      context: [instructionMessage({ job, result, tree, instruction: request.instruction, maxSteps }), resume ? editResumeNote(resume.turns) : ''].filter(Boolean).join('\n\n'),
    })
    if (agent.lost) throw agent.lost
    const usage = addedUsage(before, agent.usage)
    if (agent.keyRefused) throw Object.assign(new Error(keyRefusedMessage(agent.model ?? chosen.llm.label, agent.error).replace(/then run it again: it picks up where it stopped.$/, 'then ask again.')), { code: 'key-refused' })
    if (agent.error) throw new Error(`The model stopped: ${agent.error}`)
    const fin = agent.finish
    if (!fin && agent.stoppedBy === 'tokens') throw new Error(`The token limit (${Number(s.llm.maxRunMTokens)} million a run) stopped the model before it finished: nothing was changed. Raise it in Settings → AI model to go further.`)
    if (!fin && agent.stoppedBy === 'spend') throw new Error(`The spend limit ($${Number(s.llm.maxCostUsd).toFixed(2)} a run) stopped the model at $${usage.cost.toFixed(2)} before it finished: nothing was changed. Raise it in Settings → AI model to go further.`)
    if (!fin) throw new Error(`The model used its ${allSteps} turns without finishing: nothing was changed.`)
    // Nothing made: the part stays as it was, files and all.
    if (fin.status !== 'met' && !fin.changes?.length) throw new Error(`the model found no way to make it — ${String(fin.summary ?? 'it gave no reason').slice(0, 400)}`)
    changes = fin.changes?.length ? fin.changes.map(String) : [String(fin.summary ?? 'no change described').slice(0, 300)]
    instructionRecord = { instruction: request.instruction, ...(photos ? { photos: photos.list.map(({ shows, note }) => ({ shows, note })) } : {}), ...(fin.inferred?.length ? { inferred: fin.inferred } : {}), status: fin.status, summary: String(fin.summary ?? '').slice(0, 1500), model: chosen.llm.label, ...(agent.fallback ? { fallback: agent.fallback } : {}), usage, assumptions: fin.assumptions ?? [], ...(request.choice ? { choice: request.choice } : {}) }
    for (const c of changes) log(`Changed: ${c}`)
    if (fin.status !== 'met') log(`The model could not fully make the change: ${String(fin.summary ?? '').slice(0, 400)}`)
    // Paid for: saved, so that a freeze from here on does not ask the model again.
    if (await tryCall('project_save', { path: kept.file }, { quiet: true })) kept.keep({ turns: usage.turns, usage, made: { changes, record: instructionRecord } })
  } else if (request.addScan) {
    // Another scan of it: its features stay, what they are measured against grows (addscan.js).
    await addScanTo({ job, request, result, changed: fs.existsSync(asBuilt), settings: settings.get(), call, tryCall, log, stage, signal })
  } else if (request.fromEngine) {
    if (!fs.existsSync(asBuilt)) fs.copyFileSync(project, asBuilt)
    changes = [request.studio ? studioNote(request.studio) : 'edited by hand in Banana Scan']
    log(`Opened the part as edited in ${request.studio ? 'Studio' : 'Banana Scan'}`)
  } else {
    stage('edit', 30)
    // Planned against the tree as it stands now, not as last saved.
    const tree = await readModel(call)
    const plan = planEdits(tree, request.edits)
    // Tried first (ROADMAP C2): the part measured against the scan before and after, and nothing kept.
    const T = result.tolerance?.T
    const score = async () => compareScore((await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json)
    const was = request.preview ? await score() : null
    if (!request.preview && !fs.existsSync(asBuilt)) fs.copyFileSync(project, asBuilt)
    changes = await applyEdits(call, plan)
    for (const c of changes) log(`${request.preview ? 'Tried' : 'Changed'}: ${c}`)
    if (request.preview) {
      let built = null
      try {
        built = await waitForBodies(call, { log, signal, solidMs: 5000 })
      } catch (err) {
        if (err.code !== 'no_solid') throw err
      }
      const broken = built && closedSolid(built) ? await brokenBy(call, tree, plan) : []
      const now = built && closedSolid(built) && !broken.length ? await score() : null
      log(broken.length ? `Tried: ${brokenWords(broken)} cannot be built after the change; nothing kept` : now ? `Tried: ${was?.withinT ?? '?'} % → ${now.withinT} % of the scan within ±${T} mm; nothing kept` : 'Tried: no closed solid after the change; nothing kept')
      return { status: 'preview', preview: { edits: request.edits, changes, T, before: was ? { withinT: was.withinT, rms: was.rms } : null, after: now ? { withinT: now.withinT, rms: now.rms } : null, solid: Boolean(now), ...(broken.length ? { broken } : {}), at: new Date().toISOString() } }
    }
    edited = tree
    planned = plan
  }
  // The change rebuilds the part, and may still be at it.
  let check
  try {
    check = await waitForBodies(call, { log, signal, solidMs: 5000 })
  } catch (err) {
    if (err.code !== 'no_solid') throw err
    check = err.check
  }
  // What is hidden — by the model, or a leftover set aside when the part was built — stays so through a change: not
  // one of the part's bodies still (shownBodies; not where that would leave no solid).
  const lo = leftoversNow(check, result.leftovers)
  if (lo) result.leftovers = lo
  else delete result.leftovers
  const shown = closedSolid(check) && !result.broken?.piece ? await shownBodies({ check, tryCall }) : null
  result.bodyCheck = partBodies(check, lo, shown && closedSolid(shown.check) ? shown.hidden : [])
  if (!closedSolid(check)) throw new Error('After the change there is no closed solid: nothing was exported. Try another value.')
  // Nor a solid without a feature it had: the change is refused, the reason said.
  const broken = edited ? await brokenBy(call, edited, planned) : []
  const needs = broken.length ? needsWords(broken, planned?.states) : ''
  if (needs) throw new Error(`Nothing was exported: ${needs}.`)
  if (broken.length) throw new Error(`After the change ${brokenWords(broken)} cannot be built: nothing was exported. Try another value.`)
  // Back to the part as first built, its project holds only the scans added before its first change (addscan.js).
  if (request.revert && result.addedScans?.some((a) => a.afterChange)) {
    for (const a of result.addedScans.filter((x) => x.afterChange)) result.warnings.push(`The scan added after the part was first changed, ${a.file}, is not in the part as first built: add it again.`)
    result.addedScans = result.addedScans.filter((a) => !a.afterChange)
    forgetScanPoints(job.dir, { marked: Boolean(result.marked) })
  }
  if (request.forScan) for (const a of result.addedScans ?? []) if (a.id === request.forScan) a.rebuilt = true
  // The scan's mesh edited in Studio (studiomesh.js), kept from before the first change: the part as built had it too.
  const built = request.revert && meshAsBuilt(job.dir, result.edits)
  if (!request.addScan) result.edits = request.revert ? [] : [...(result.edits ?? []), { at: new Date().toISOString(), changes, ...(instructionRecord ?? {}) }]
  if (request.revert) result.reverted = new Date().toISOString()
  // A change by hand can claim the plan's verdict only where the review says so. Back to the part as built, it is
  // judged as the build judged it (builtMet): the built-in route's part never claims it (AUDIT-2026-11-30 J10).
  const isMet = request.revert || (request.addScan && !result.edits?.length) ? (target) => builtMet(result, target) : (target) => target?.met === true
  kept.finishing = true
  // That mesh is beside the part, whose project has the scan as opened: gone with what was changed since, or for a scan that grew.
  const anew = (request.revert && !built) || request.addScan
  if (request.addScan && keptMesh(job.dir)) result.warnings.push('The edits made to the scan’s mesh in Studio were of the scan without the one added now: they are not kept. The part itself stays as it was modelled.')
  if (request.studio || anew) result.meshEdited = (anew ? null : meshSaid(nextMesh(job.dir))) ?? undefined
  const done = await finishPart({ dir: job.dir, job, outDir, base, T: result.tolerance?.T, givenT: result.tolerance?.why === 'given', result, call, tryCall, log, stage, printPdf: (file) => engine.printPdf(file), exportStl: settings.get().pipeline.exportStl, printOptions: { export3mf: settings.get().pipeline.export3mf !== false || job.purpose === 'print', clearanceMm: settings.get().pipeline.printClearanceMm ?? 0.15, stlInches: settings.get().pipeline.exportStlInches === true, stepSchema: settings.get().pipeline.stepSchema, kFactor: settings.get().pipeline.kFactor }, purpose: job.purpose, cad: outputBase(settings.get().pipeline.fileNames, job, base), inScanFrame: job.scanFrame ?? settings.get().pipeline.keepScanFrame === true, lang: languageOf(settings.get()), sizes: sizesOf(settings.get()), isMet, froze: ctx.froze })
  if (anew) dropMesh(job.dir)
  else if (request.studio) takeMesh(job.dir)
  return done
}

/**
 * The end of every run, and of every edit: review the part against the scan,
 * export STEP and STL and check the STL on its own, the pictures, the project,
 * the deviation readings and the feature tree, then the verdict and the
 * report. isMet(target) says whether the plan's whole verdict may be claimed.
 */
/**
 * The AI model may re-align the part while it models it (align_datum, a
 * symmetry plane): the model is then in new axes, and the run's frame and
 * the scan's points saved before it would put hints, the prepare box and the
 * points in the 3D view where the part no longer is. The engine's alignment
 * now is read back; when it moved, the frame follows it and the points are
 * exported again (finishPart does, finding them gone).
 */
export async function followRealignment({ dir, result, tryCall, log = () => {} }) {
  if (!result.frame) return false
  const now = (await tryCall('session_state', {}, { quiet: true }))?.json?.scan?.appliedAlignment
  if (!now) return false
  const f = frameOf({ appliedAlignment: now }, result.frame.mmPerUnit, result.frame.stretch)
  const moved = f.rotation.some((r, i) => Math.abs(r - result.frame.rotation[i]) > 1e-5) || f.translation.some((t, i) => Math.abs(t - result.frame.translation[i]) > 1e-4)
  if (!moved) return false
  result.frame = f
  result.realigned = true
  // What was read of it before says nothing of the axes it has now (askew.js, the engine's note).
  // A scan checked against a CAD part was moved onto it by the app: its note says so already.
  if (!result.inspect) result.align = { note: 'Laid anew in axes of its own while it was modelled, after the app had aligned it.' }
  forgetScanPoints(dir, { marked: Boolean(result.marked) })
  log(result.inspect ? 'The scan moved onto the CAD part: its axes, and the scan shown, follow' : 'The part was re-aligned while it was modelled: its axes, and the scan shown with it, follow')
  return true
}

/** Seconds the review at the model’s looser T may spend on its volume compare: only its target is read there. */
const LOOSER_VOLUME_S = 30
/** The same for the review of the model's last part against its best, at the run's end (keepBestOfRun). */
const BEST_VOLUME_S = 30

export async function finishPart({ dir, outDir, base, cad = base, T, givenT = false, result, call, tryCall, log, stage, clock = null, exportStl = true, printOptions = {}, isMet, printPdf = null, inScanFrame = false, lang = 'en', sizes = 'mm', inspectOnly = false, purpose = null, job = null, namedPoints = null, froze = [] }) {
  // A replacement piece (broken.js): the whole part is what is held against
  // the scan; the piece is exported as the part, the whole beside it.
  const pc = result.broken?.piece ? result.broken : null
  const show = async (body, visible) => pc && tryCall('reverse_body_set', { body, visible }, { quiet: true })
  await followRealignment({ dir, result, tryCall, log })
  // The coordinate systems named beside the part's own: what its STEP can be written in (steproutes.js).
  const { systems } = (await tryCall('session_state', {}, { quiet: true }))?.json?.scan ?? {}
  if (systems?.length) result.systems = systems
  else delete result.systems
  // ---- review
  stage('review', 88)
  const review = await tryCall('reverse_body_review', { tolerance: T, picture: true, inline: true, places: 8, ...(pc ? { bodies: [pc.whole] } : {}) })
  if (review) {
    writeJson(dir, 'review.json', review.json)
    // Past its time the engine's volume compare is given up on (300 s) and the review answers without it.
    if (review.json?.volumeWhy) log(review.json.volumeWhy)
    review.images.forEach((img, i) => fs.writeFileSync(path.join(outDir, `${base}_deviation${i ? `-${i}` : ''}.png`), Buffer.from(img.data, 'base64')))
    result.review = {
      withinT: review.json?.score?.withinT ?? null,
      rms: review.json?.score?.rms ?? null,
      p95: review.json?.score?.p95 ?? null,
      missing: review.json?.volume?.missing ?? null,
      excess: review.json?.volume?.excess ?? null,
      target: review.json?.target ?? null,
      // Where a broken part was carried on past its scan (pastbreak.js): no fault, and said so wherever places are.
      places: markCarried((review.json?.places ?? []).slice(0, 8), result),
      // The plan's regions at their own T, each against its share there (SR6): the report says which fell short.
      ...(ownRegions(review.json).length ? { regions: ownRegions(review.json) } : {}),
    }
    const short = regionsShort(result.review.regions)
    const fell = fellByHand(result, T)
    if (fell) {
      result.warnings.push(fell)
      log(fell)
    }
    // Said of the run alone, not of what is changed on the part after it.
    delete result.regions?.byHand?.was
    if (short.length) log(`Regions short of their share at their own T: ${short.map((r) => `${r.name} ${r.got ?? '—'} % of ${r.target} at ±${r.tolerance} mm`).join('; ')}`)
  } else if (!inspectOnly) {
    // No review: the score of the part before a change must not stand for the changed one (AUDIT-2026-11-30 V3).
    result.review = { withinT: null, rms: null, p95: null, missing: null, excess: null, target: null, places: [] }
    result.warnings.push('The check against the scan did not answer: the part is not judged. Build it again to have it measured.')
  }

  // ---- export (a check against the person's CAD part exports nothing of it: the part is theirs)
  if (!inspectOnly) {
    stage('export', 92)
    // The STEP, STL and 3MF named by the settings' pattern (exportnames.js); the pictures, report and project by the part.
    const stepFile = path.join(outDir, `${cad}.step`)
    const stlFile = path.join(outDir, `${cad}.stl`)
    const madeBefore = [result.step?.file, result.stl?.file, result.threeMf?.file, result.stlInches?.file, result.broken?.files?.step, result.broken?.files?.stl]
    const only = (body) => (pc ? { bodies: [body] } : {})
    // The files in the scan's own coordinates when asked (scanframe.js): the bodies moved there for the exports alone.
    const bodies = [...new Set((result.bodyCheck ?? []).map((b) => b.name).filter(Boolean))]
    const writeFiles = async () => {
      const step = await call('reverse_export_step', { path: stepFile, verify: true, ...stepSchema(printOptions.stepSchema), ...only(pc?.piece) })
      result.step = { file: path.basename(stepFile), verify: step.json?.verify ?? step.json?.readBack ?? null }
      let ws = null
      if (pc) {
        // The whole part beside the piece, as built before it was cut.
        ws = await tryCall('reverse_export_step', { path: path.join(outDir, `${cad}_whole.step`), ...stepSchema(printOptions.stepSchema), ...only(pc.whole) })
      }
      // The printable files: threads loosened by the print clearance for them alone (printable.js).
      const printing = { export3mf: true, clearanceMm: 0.15, ...printOptions }
      result.printable = await withPrintClearance({ tryCall, clearanceMm: printing.clearanceMm, log }, async () => {
        if (pc) {
          const wholeStl = path.join(outDir, `${cad}_whole.stl`)
          const wl = exportStl ? await tryCall('reverse_export_stl', { path: wholeStl, resolution: 'normal', ...only(pc.whole) }) : null
          pc.files = { step: ws ? `${cad}_whole.step` : null, stl: wl ? path.basename(wholeStl) : null }
        }
        // The STL first: where its mesh is open, as fine as it closes at, and the 3MF as fine (meshout.js).
        let resolution = 'normal'
        let stalled = null
        if (exportStl) ({ resolution, stalled } = await exportClosed({ file: stlFile, write: (r) => call('reverse_export_stl', { path: stlFile, resolution: r, ...only(pc?.piece) }), check: checkStlApart, log }))
        // A kernel that did not answer works on yet: a 3MF asked for now would wait behind it and fail in turn.
        if (stalled) result.warnings.push(`The STL's mesh is open, and the CAD kernel did not answer it at the ${stalled} resolution: the STL is the normal one${printing.export3mf ? ', and no 3MF was written' : ''}.`)
        if (printing.export3mf && !stalled) {
          const f3 = path.join(outDir, `${cad}.3mf`)
          const r3 = await tryCall('reverse_export_stl', { path: f3, format: '3mf', resolution, ...only(pc?.piece) })
          result.threeMf = r3 && fs.existsSync(f3) ? { file: path.basename(f3) } : null
        }
      })
    }
    result.exportFrame = inScanFrame ? await withScanFrame({ tryCall, frame: result.frame, bodies, log }, writeFiles) : (await writeFiles(), 'run')
    if (inScanFrame && result.exportFrame === 'scan') log("Exported in the scanner's coordinates: the files line up with the scan as Revo Scan wrote it")
    else if (inScanFrame) result.warnings.push("The part could not be moved to the scanner's coordinates: its files are in the run's axes.")
    // An STL in inches beside it, when asked (exportnames.js): every vertex / 25.4.
    result.stlInches = exportStl && printOptions.stlInches && fs.existsSync(stlFile) ? stlInches(stlFile, path.join(outDir, `${cad}_inches.stl`)) : null
    if (result.stlInches) log(`An STL in inches beside it: ${result.stlInches.file}`)
    // The feature tree as scripts that build the part again, editable, in FreeCAD and in Fusion (cadscript.js):
    // in the axes the part was squared to. A tree that cannot be read leaves them out, never the part.
    result.cadScripts = null
    try {
      const tree = await bringBodies({ tree: await readTree(call), call, dir, log, stopped: isGone })
      // Kept with the job: the scripts can be written again from it.
      writeFileAtomic(path.join(dir, 'cad-tree.json'), JSON.stringify(tree))
      const s = cadScripts(cad, tree, { asScanned: result.exportFrame === 'scan' })
      if (s.steps) {
        fs.writeFileSync(path.join(outDir, `${cad}_freecad.FCMacro`), s.freecad)
        fs.writeFileSync(path.join(outDir, `${cad}_fusion.py`), s.fusion)
        fs.writeFileSync(path.join(outDir, `${cad}_solidworks.bas`), s.solidworks)
        result.cadScripts = { freecad: `${cad}_freecad.FCMacro`, fusion: `${cad}_fusion.py`, solidworks: `${cad}_solidworks.bas`, steps: s.steps, missed: s.missed, brought: s.brought, solidworksMissed: s.solidworksMissed }
        log(`Scripts for FreeCAD, Fusion and SOLIDWORKS: ${s.steps} steps of the feature tree${s.brought.length ? `; brought in as bodies in FreeCAD and Fusion, or the one named: ${s.brought.slice(0, 6).join('; ')}${s.brought.length > 6 ? ' …' : ''}` : ''}${s.missed.length ? `; not in them (the STEP has it): ${s.missed.slice(0, 6).join('; ')}${s.missed.length > 6 ? ' …' : ''}` : ''}`)
      }
    } catch (err) {
      if (isGone(err)) throw err
      log(`The feature tree could not be written for FreeCAD and Fusion: ${err.message}`)
    }
    dropRenamed(outDir, madeBefore, [path.basename(stepFile), exportStl && path.basename(stlFile), result.threeMf?.file, result.stlInches?.file, pc?.files?.step, pc?.files?.stl, result.cadScripts?.freecad, result.cadScripts?.fusion, result.cadScripts?.solidworks])
    if (exportStl) {
      // ---- verify, independently of the engine
      stage('verify', 95)
      const v = await checkStlApart(stlFile, { toRun: result.exportFrame === 'scan' && result.frame ? toRunMatrix(result.frame) : null })
      // The bodies' volume to hold the STL against: all of them — not the piece's
      // alone, nor with threads loosened to print, which the bodies are not.
      const bodyVolume = pc || result.printable?.threads ? 0 : (result.bodyCheck ?? []).filter((b) => b.closed).reduce((n, b) => n + (b.volume || 0), 0)
      if (pc) pc.volume = Number(v.volume.toFixed(1))
      v.volumeDelta = bodyVolume ? Math.abs(v.volume - bodyVolume) / bodyVolume : null
      v.bodyVolume = bodyVolume
      result.stl = { file: path.basename(stlFile), ...v }
      if (!v.manifold) result.warnings.push(`The STL is not watertight (${v.boundaryEdges} open, ${v.nonManifoldEdges} non-manifold edges) at any of the resolutions tried: look it over in your slicer before printing it. The STEP is the solid itself.`)
      else if (v.volumeDelta !== null && v.volumeDelta > 0.005) result.warnings.push(`The STL's volume is ${(v.volumeDelta * 100).toFixed(2)} % off the solid's.`)
    } else delete result.stl // What an earlier export wrote is gone with it.
  }
  // The model alone from every side — front and back, top and bottom — so it is
  // plain whether the whole part was modelled, not one side of it; then the
  // model on the scan. A replacement piece is pictured alone, then on the scan where it goes.
  await show(pc?.whole, false)
  // Where the bodies are drawn: a model that compared its part in the Deviation workspace last left that one on screen, and these pictures empty.
  await tryCall('workspace_set', { workspace: 'reverse' }, { quiet: true })
  const model = await tryCall('view_render', { views: ['iso', 'iso-rear-left', 'front', 'rear', 'top', 'bottom'], width: 1800, height: 1200, show: { scan: false, elements: false, sections: false, planes: false } })
  model?.images?.forEach((img) => fs.writeFileSync(path.join(outDir, `${base}_model.png`), Buffer.from(img.data, 'base64')))
  // The scan's points in the pose the model was built in, for the results page's 3D view.
  if (!fs.existsSync(path.join(dir, 'scan-points.ply')) && (await tryCall('export_cloud', { format: 'ply', path: path.join(dir, 'scan-points.ply') }, { quiet: true })) && !result.marked) noteScanPoints(dir, { frame: result.frame, scan: result.scanPrint })
  const views = await tryCall('view_render', { views: ['iso', 'top', 'front', 'right'], width: 1600, height: 1000, show: { elements: false, sections: false } })
  views?.images?.forEach((img) => fs.writeFileSync(path.join(outDir, `${base}_views.png`), Buffer.from(img.data, 'base64')))
  await show(pc?.whole, true)
  await tryCall('project_save', { path: path.join(outDir, `${base}.bananascan`) })
  // The feature tree as built, for the results page's editor.
  const tree = await readModel(call).catch((err) => {
    if (isGone(err)) throw err
    log(`The feature tree could not be read: ${err.message}`)
    return null
  })
  if (tree) writeJson(dir, 'model.json', tree)
  // The sizes its sketches were given that no scan said (chosen.js).
  result.chosen = await chosenIn(dir, tryCall)
  if (!result.chosen.length) delete result.chosen
  // Which feature made each face, for the 3D view (makers.js).
  await keepMakers(call, dir)
  // Reading by reading, for the results page's deviation colours: after the
  // save, so the project is as the model left it.
  // A replacement piece: the readings are the whole part's, the piece hidden meanwhile.
  await show(pc?.piece, false)
  const stalled = stallsIn(froze, COMPARE)
  result.deviationMap = await deviationReadings({ dir, T, tryCall, log, stalled })
  if (stalled) result.warnings.push('The engine could not compare the scan with this part point by point: the colours on the part are left out, and what is read from them, its angles against the scan among it. The part and its files are whole.')
  // Each face: measured, partial or inferred, from those readings (provenance.js).
  result.provenance = result.deviationMap?.reference ? await partProvenance({ dir, T, result, tryCall, log, faces: () => partFaces(dir, result, { read: stepFacesApart, matrix: result.exportFrame === 'scan' && result.frame ? toRunMatrix(result.frame) : null }) }) : null
  // Much of the part with no scan near it: said with the likely cause, the sides not scanned among them (scanadvice.js).
  const missing = scanAdvice({ inferredPct: result.provenance?.inferredPct, unseen: result.unseen })
  result.scanAdvice = [...(result.scanAdvice ?? []).filter((a) => a.kind !== 'missing'), ...missing]
  for (const a of missing) log(`Scan advice: ${a.pct} % of the part has no scan near it${a.unseen.length ? ` (not scanned: ${a.unseen.join(', ')})` : ''}`)
  // Where the part and the scan part company for want of scan, to be scanned again (scanagain.js, CAPTURE.md Y91).
  await askAgain({ dir, T, result, whole: pc?.whole ?? null, tryCall, log })
  // The engineer's two bands (AUDIT Q3) on the same readings: ±0.1 mm ideal, ±0.25 mm tolerable.
  result.bands = await toleranceBands({ dir, T, log })
  // A broken part carried on past its scan: the share again, without the scan at the break, beside the review's own.
  const carried = (result.review?.places ?? []).filter((p) => p.pastBreak).map((p) => p.box)
  const readings = path.join(dir, 'deviation-scan.ply')
  if (carried.length && fs.existsSync(readings)) {
    result.review.thisSide = await shareOutsideApart(readings, carried, T).catch((err) => {
      log(`The share without the break could not be read: ${err.message}`)
      return null
    })
    const own = result.review.thisSide
    if (own) log(`The part was carried on past the break, where the scan ends: without the scan there (${own.leftOutPct} % of it) ${own.withinT} % is within ±${T} mm`)
  }
  // Each flat face and axis against the scan, and the pairs meant parallel, square or coaxial (angles.js, AUDIT Q2).
  result.angles = await checkAngles({ dir, T, result, tryCall, log })
  // Walls of the part a hair thick that the scan does not have (fins.js): a cut that stops just short of an edge.
  result.fins = await checkFins({ dir, T, result, tryCall, log })
  result.warnings.push(...finsWarnings(result.fins))
  // Each hole and boss beside the nearest standard size (standards.js); a replacement piece still hidden.
  result.standards = await standardSizes({ tryCall, T, inspect: Boolean(result.inspect), log })
  // Sections across X, Y and Z (sections.js): the outline over the scan, for the results page, the report and CAD.
  const scanBounds = (await tryCall('session_state', {}, { quiet: true }))?.json?.scan?.bounds
  const sections = await cutSections({ tryCall, bounds: scanBounds, T, log })
  if (sections.length) fs.writeFileSync(path.join(dir, 'sections.json'), JSON.stringify(sections))
  result.sections = sections.map((x) => ({ plane: x.plane, level: x.level, offset: x.offset, ...x.stats }))
  // To cut from sheet (ROADMAP C1, D4): the outline halfway through the part's thinnest way, ready for a laser or waterjet.
  result.cutDxf = null
  result.flatPattern = null
  if (purpose === 'sheet' && !inspectOnly) {
    const cs = cutterSection(sections, scanBounds)
    // Bent from flat (ROADMAP A4): its skin laid out to the blank, bend lines drawn (flatpattern.js), where the scan shows bends.
    const regions = readJsonIf(dir, 'regions.json')
    const t = result.qa?.sheet ?? null
    const flat = regions && t > 0 ? await flatPattern({ tryCall, dir, outDir, file: `${cad}_flat.dxf`, regions, t, noise: regions.noise, K: printOptions.kFactor ?? null, log }) : null
    if (flat?.file) {
      result.flatPattern = { ...flat, ...(printOptions.kFactor ? { kFactor: printOptions.kFactor } : {}) }
      log(`The flat pattern: ${flat.file}, ${flatWords(flat)}`)
      if (!flat.blank && flat.bends.length > 1) result.warnings.push(`The bend lines are not parallel, so the flat pattern is the ${flat.bends[0].skin} skin as it lies: ${flat.bends.map((b) => `bend ${b.n} wants ${b.correction > 0 ? '+' : ''}${b.correction} mm for the blank`).join(', ')}.`)
      if (flat.unplaced) result.warnings.push(`${flat.unplaced} bend${flat.unplaced === 1 ? ' is' : 's are'} not on the skin laid out: the flat pattern leaves ${flat.unplaced === 1 ? 'it' : 'them'} out.`)
    } else if (flat?.refused) log(`No flat pattern: ${flat.refused}`)
    if (flat?.file) {
      // The section of a bent part is no blank: the flat pattern is the file to cut.
    } else if (cs) {
      const made = cutterDxf(cs.section)
      const file = `${cad}_cut.dxf`
      fs.writeFileSync(path.join(outDir, file), made.dxf)
      result.cutDxf = { file, plane: cs.plane, thickness: cs.thickness, flat: cs.flat, openings: made.openings, area: made.outlineArea }
      log(`The outline to cut: ${file}, ${made.openings} opening${made.openings === 1 ? '' : 's'}, the part ${cs.thickness} mm thick${cs.flat ? '' : ' — not the same all the way through'}`)
      if (!cs.flat) result.warnings.push(`The part's outline changes through its ${cs.thickness} mm: the DXF to cut is the section halfway through. A bent sheet needs its flat pattern, which could not be made from this scan${flat?.refused ? ` (${flat.refused})` : ''}.`)
    } else result.warnings.push('No outline to cut could be read off the part.')
  }

  await show(pc?.piece, true)

  // ---- verdict
  // Three outcomes, never rounded up: met (the plan's whole verdict), target
  // reached (the score meets the plan's target, and the verdict lists what is
  // still open — said in the report), or not done.
  // A face or a pair further off than ±0.5° (angles.js) keeps the part from "met": the score may still reach its target.
  let target = result.review?.target
  // The model's own looser T, where it counts (looser.js): up to 1.5× the run's, the STL watertight.
  result.judgedAt = null
  const modelT = result.agent?.finish?.tolerance
  const looser = inspectOnly ? null : looserTolerance({ T, given: givenT, modelT, stl: result.stl })
  if (looser?.refused) {
    result.warnings.push(`Judged at the run's ±${T} mm: ${looser.refused}.`)
    log(`Judged at ±${T} mm: ${looser.refused}`)
  } else if (looser) {
    // Only its target is read: the volume compare, measured already above, not waited for long.
    const again = await tryCall('reverse_body_review', { tolerance: looser.T, picture: false, places: 1, limit: LOOSER_VOLUME_S, ...(pc ? { bodies: [pc.whole] } : {}) }, { quiet: true })
    if (again?.json?.target) {
      target = again.json.target
      result.judgedAt = { T: looser.T, withinT: again.json.score?.withinT ?? null, modelT: Number(modelT), cut: looser.cut, target }
      log(`Judged at ±${looser.T} mm, the model's own T${looser.cut ? ` (it chose ±${modelT} mm; held to ${LOOSER_FACTOR}× the run's)` : ''}, the STL watertight: ${result.judgedAt.withinT} % within it`)
    } else log(`Judged at ±${T} mm: the review at the model's ±${looser.T} mm did not answer`)
  }
  const reached = Boolean(target && Number(target.got) >= Number(target.target))
  const anglesOff = result.angles?.off > 0
  // Nor is a part with a hole closed by a skin: its files are not the part.
  result.status = isMet(target) && !anglesOff && !skinsOf(result.fins).length ? 'done' : reached ? 'target_reached' : 'not_done'
  // A check against a CAD part: pass or fail at the tolerance (inspect.js), said as done or not done. The scanner's
  // last check and its error said with it; a verdict its error, or the ± of a part brought back to 20 °C (Y88), could
  // turn either way, "cannot be told" (Y89).
  if (inspectOnly) {
    const box = (await tryCall('session_state', {}, { quiet: true }))?.json?.scan?.bounds
    const across = box ? Math.max(...[0, 1, 2].map((i) => box.max[i] - box.min[i])) : null
    const check = scannerCheck(result.calibration, across)
    const error = errorWith(check, result.twenty, across)
    let shares = null
    if (error?.errorMm > 0) {
      const at = bandsFor(T, error.errorMm)
      const file = path.join(dir, 'deviation-scan.ply')
      const got = fs.existsSync(file) ? await bandSharesApart(file, at).catch(() => null) : null
      if (got?.measured) shares = { low: T - error.errorMm > 0 ? got.within[at[0]] : 0, high: got.within[at.at(-1)] }
    }
    result.inspect = { ...result.inspect, check, verdict: inspectVerdict({ review: result.review, T, check: error, shares }) }
    // Named points, chosen faces and sizes (measurerun.js, Y48): each read off the scan and judged by its own tolerance
    // and its own ±; one outside fails the part, one that cannot be told leaves a pass untold. CSVs beside the report.
    await measureCheck({ dir, outDir, base, result, measure: withList(job?.measure, namedPoints), plan: job?.plan ?? null, T, call, log })
    result.status = result.inspect.verdict?.pass ? 'done' : 'not_done'
    log(check ? `The scanner's last check: its calibration "${check.name}" of ${check.date}, an error of about ±${check.errorMm} mm over this part` : 'No check of the scanner on record: the verdict takes it to read true')
    if (error?.tempMm) log(`Temperature: bringing the part back to 20 °C leaves about ±${error.tempMm} mm over it, counted in the verdict and in each value's ±`)
    if (result.inspect.verdict?.untold) log(result.inspect.verdict.words)
  }
  if (anglesOff && !inspectOnly) result.warnings.push(`${anglesWords(result.angles)}: the part is not met until they are within ±${result.angles.limitDeg}°.`)
  // Changed after the build, by hand or in words: the person's changes outrank
  // the scan, so the part is "changed", not judged by a scan its changes leave
  // on purpose. What the scan check reads now is kept beside it.
  if (result.edits?.length) {
    result.scanVerdict = result.status
    result.status = 'changed'
  } else delete result.scanVerdict
  result.finished = new Date().toISOString()
  // The part's own fields and what it was described as, for the head of its papers (partfields.js).
  if (job) result.fields = printedFields(job)
  stage('report', 98)
  // What was pinned in Studio (pinned.js, PARITY.md X31), read on the part as it is now.
  try {
    const readings = await readPinned({ dir, result, tryCall })
    if (readings) result.readings = readings
    else delete result.readings
  } catch (err) {
    log(`The readings pinned in Studio could not be taken: ${err.message}`)
  }
  // The inspection report on paper (inspection.js): the colour map and its callouts, the verdict, the sizes.
  result.inspection = await writeInspection({ result, outDir, base, printPdf, log, sections, lang, sizes })
  // A drawing of the part with its sizes, on one sheet (drawing.js, ROADMAP.md D8): of its STEP, not of the scan.
  result.drawing = await writeDrawing({ result, dir, outDir, base, printPdf, log, lang, sizes })
  // The engine's work folder, made in out/ while a change has the project open there, gone when empty: not one of
  // the part's files (AUDIT-2026-11-30 R5).
  dropEmptyWork(outDir)
  // The run's clock stops here (runclock.js): what follows writes the result it is part of. A change to a finished
  // part has none of its own, and the result keeps the run's.
  clock?.stop()
  writeJson(dir, 'result.json', result)
  writeReport(path.join(outDir, `${base}_REPORT.md`), result, { lang, sizes })
  await writeRunRecord({ job, dir, outDir, base, result, tryCall, log })
  return result
}

/** The app's version, as its package says. */
const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version ?? null
  } catch {
    return null
  }
})()

/** The engine commit the app is pinned to (engine.json beside the checkout or the installed app), or null. */
function enginePin() {
  for (const at of ['../../engine.json', '../../ENGINE.json']) {
    try {
      return JSON.parse(fs.readFileSync(new URL(at, import.meta.url), 'utf8')).commit ?? null
    } catch {
      /* the next */
    }
  }
  return null
}

/**
 * The record behind the reports (record.js, CAPTURE.md Y107): <base>_record.json beside them, with the job's own
 * files fingerprinted, the report's too. Said in the log where it cannot be written; the run goes on.
 */
async function writeRunRecord({ job, dir, outDir, base, result, tryCall, log }) {
  try {
    const input = path.join(dir, 'input')
    const own = (fs.existsSync(input) ? fs.readdirSync(input) : []).filter((f) => !madeByRun(f) && !f.startsWith('.')).map((f) => path.join(input, f)).filter((f) => fs.statSync(f).isFile())
    const reportFile = path.join(outDir, `${base}_REPORT.md`)
    const status = (await tryCall('bananascan_status', {}, { quiet: true }))?.json
    const record = recordOf({
      job: job ?? {},
      result,
      files: await filesOf(own),
      report: { file: path.basename(reportFile), sha256: await fingerprint(reportFile) },
      versions: { app: APP_VERSION, engine: { pin: enginePin(), page: status?.page?.version ?? null } },
      who: reportBrand()?.company || null,
    })
    writeRecord(path.join(outDir, recordName(base)), record)
    log(`The record behind the report: ${recordName(base)}, ${record.files.length} file${record.files.length === 1 ? '' : 's'} fingerprinted`)
  } catch (err) {
    log(`The record behind the report could not be written: ${err.message}`)
  }
}

export const DEVIATION_LIMIT_MS = 10 * 60 * 1000
/** The call behind the colours, the angle check and the fin check. */
const COMPARE = 'reverse_body_compare_in_deviation'

/**
 * The finished part against the scan, as readings the results page colours:
 * Banana Scan measures the scan against the bodies (Compare in Deviation, in
 * the scan's frame, no best fit) and both ways are written out —
 * deviation-scan.ply, a signed distance per scan vertex, positive where the
 * scan stands outside the part; deviation-reference.ply, a reading per sample
 * on the part, positive where the part stands outside the scan. Returns what
 * the page needs to read them, or null when the engine could not measure.
 * stalled: this comparison held the engine's page past every limit earlier in
 * this run (afresh.js stallsIn). It is not made again: each time costs the page,
 * the part built and exported anew, and the fourth the whole run.
 */
export async function deviationReadings({ dir, T, tryCall, log = () => {}, stalled = false }) {
  // What a part before this one was read as is not this one's.
  for (const side of ['scan', 'reference']) fs.rmSync(path.join(dir, `deviation-${side}.ply`), { force: true })
  if (stalled) {
    log('Deviation colours: the engine did not come to the end of comparing the scan with the part earlier in this run; left out')
    return null
  }
  // A part of freeform bodies (millions of triangles) once took 35 min here: past the limit the colours are left out.
  let late = false
  const refused = (e) => (late ||= e?.code === 'timeout')
  const compared = await tryCall(COMPARE, { tolerance: T }, { quiet: true, refused, timeoutMs: DEVIATION_LIMIT_MS })
  if (late) log(`Deviation colours: the scan against the part took past ${DEVIATION_LIMIT_MS / 60000} min; left out`)
  if (!compared) return null
  const out = { tolerance: T }
  for (const side of ['scan', 'reference']) {
    const file = `deviation-${side}.ply`
    const r = await tryCall('deviation_export', { side, format: 'ply', path: path.join(dir, file) }, { quiet: true })
    const j = r?.json
    if (!j || !fs.existsSync(path.join(dir, file))) continue
    out[side] = { file, readings: j.readings, measured: j.measured, withinTolerancePct: j.withinTolerancePct, searchDistance: j.searchDistance }
  }
  if (!out.scan && !out.reference) return null
  if (out.scan) log(`Deviation readings: ${out.scan.measured} on the scan, ${out.scan.withinTolerancePct} % within ±${T} mm`)
  return out
}

/**
 * The share of the scan within the ideal band, the tolerable band and T,
 * from the scan-side readings deviationReadings wrote — and the same of the
 * part's surface, from the part-side readings, spread evenly over it (a CAD
 * export's vertices crowd its curves, so its share of the scan leans on them):
 * { measured, ideal: { mm, pct }, tolerable: { mm, pct }, T: { mm, pct },
 * part: { measured, ideal, tolerable } | null }, or null.
 */
export async function toleranceBands({ dir, T, log = () => {} }) {
  const file = path.join(dir, 'deviation-scan.ply')
  if (!fs.existsSync(file)) return null
  try {
    const { measured, within } = await bandSharesApart(file, [IDEAL_T, TOLERABLE_T, T])
    if (!measured) return null
    const out = { measured, ideal: { mm: IDEAL_T, pct: within[IDEAL_T] }, tolerable: { mm: TOLERABLE_T, pct: within[TOLERABLE_T] }, T: { mm: T, pct: within[T] }, part: null }
    const partFile = path.join(dir, 'deviation-reference.ply')
    if (fs.existsSync(partFile)) {
      const p = await bandSharesApart(partFile, [IDEAL_T, TOLERABLE_T])
      if (p.measured) out.part = { measured: p.measured, ideal: p.within[IDEAL_T], tolerable: p.within[TOLERABLE_T] }
    }
    log(`Bands: ${out.ideal.pct} % of the scan within ±${IDEAL_T} mm (ideal), ${out.tolerable.pct} % within ±${TOLERABLE_T} mm (tolerable)${out.part ? `; of the part's surface ${out.part.ideal} % and ${out.part.tolerable} %` : ''}`)
    return out
  } catch (err) {
    log(`The bands could not be read: ${err.message}`)
    return null
  }
}

/** The angle check's outcome in a phrase: "2 faces and 1 pair off by more than ±0.5°". */
export function anglesWords(a) {
  const parts = []
  if (a.faces.off) parts.push(`${a.faces.off} face${a.faces.off === 1 ? '' : 's'} tilted against the scan`)
  if (a.pairs.off) parts.push(`${a.pairs.off} pair${a.pairs.off === 1 ? '' : 's'} meant parallel, square or coaxial`)
  return `${parts.join(' and ')} off by more than ±${a.limitDeg}°`
}

/**
 * The angle check (angles.js) after the deviation readings: the part's
 * planes and axes read from reverse.body.describe, measured against the
 * part-side readings in a worker, written to angles.json. Returns the
 * summary with the lists cut short for result.json, or null.
 */
export async function checkAngles({ dir, T, result, tryCall, log = () => {} }) {
  const t0 = Date.now()
  // The bodies held against the scan: a replacement piece's whole part, else every closed solid.
  const wanted = new Set(result.broken?.whole ? [result.broken.whole] : (result.bodyCheck ?? []).filter((b) => b.closed && b.solids >= 1).map((b) => b.name))
  const { elements, teeth } = await partElements({ dir, wanted, tryCall, gears: result.profile?.gears })
  if (!elements.length) {
    log('Angle check: no flat face or axis to read')
    return null
  }
  const file = path.join(dir, 'deviation-reference.ply')
  const scanFile = path.join(dir, 'angles-scan.stl')
  let a
  try {
    const scanStl = fs.existsSync(file) ? await scanFacets({ file: scanFile, elements, call: tryCall }) : null
    a = await angleCheckApart(fs.existsSync(file) ? file : null, elements, { T, limit: ANGLE_LIMIT_DEG, scanStl })
  } catch (err) {
    if (isGone(err)) throw err
    log(`Angle check: not read (${err.message})`)
    return null
  } finally {
    fs.rmSync(scanFile, { force: true })
  }
  if (teeth) a.teeth = teeth
  // The faces off that are flats of a curve the sketch draws as lines, marked for the report; the others' lines in their sketches.
  if (a.off) {
    const get = treeOnce(async (tool, args) => (await tryCall(tool, args, { quiet: true }))?.json ?? null)
    rowsUnder(a, await sketchCurves({ T, get }).catch(orElse([])))
    await linesUnder(a, get).catch(orElse(null))
  }
  fs.writeFileSync(path.join(dir, 'angles.json'), JSON.stringify(a, null, 1))
  const said = a.off ? anglesWords(a) : `all within ±${a.limitDeg}°`
  log(`Angle check: ${a.faces.read} of ${a.faces.checked} planes and axes read against the scan, ${a.pairs.checked - a.pairs.exact} pairs not exactly parallel, square or coaxial; ${said}${coarseWords(a)}${teethLeft(a)} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  return { ...a, elements: a.elements.slice(0, 40), pairList: a.pairList.slice(0, 40) }
}

/** Rays the engine reads in one call (reverse_body_probe), at most. */
const PROBE_RAYS = 200

/**
 * The part's fins (fins.js): the bodies named meshed by the engine beside
 * the part (stl, taken away after), read in a worker for patches thinner
 * than FIN_MM between skins facing opposite ways, against the part-side
 * deviation readings in file (the scan on both skins: the part's own thin
 * wall, no fin). Each found is then read exactly by the engine's own rays
 * through it (reverse_body_probe) — its thickness, and the two faces it
 * stands between with the features that made them — and one the engine does
 * not find thin is the mesh's doing and dropped. hairs: only those too thin
 * to be any wall (fins.js FIN_HAIR_MM) and no part's own (ownWall). Returns { T, limitMm,
 * list: [fin, with cause { cut, short } where the later feature of the two
 * is known] }, or null where the part could not be meshed or read.
 */
export async function partFins({ stl, file, T, wanted, tryCall, known = [], hairs = false }) {
  fs.mkdirSync(path.dirname(stl), { recursive: true })
  try {
    const bodies = [...(wanted ?? [])]
    const made = await tryCall('reverse_export_stl', { path: stl, resolution: 'normal', wait: true, ...(bodies.length ? { bodies } : {}) }, { quiet: true })
    if (!made || !fs.existsSync(stl)) return null
    const found = (await finsApart(stl, file && fs.existsSync(file) ? file : null, { T, ...(hairs ? { limit: FIN_HAIR_MM } : {}) }))?.filter((f) => !hairs || f.hair)
    if (!found) return null
    // One known from a reading before (the snaps' check): as it was read then, not measured again.
    const knownAs = found.map((fin) => known.find((k) => finSame(k, fin)))
    // The rest read in as few calls as their rays allow: a plate has a skin over each of its holes.
    const answers = new Map()
    const unread = found.filter((_, i) => !knownAs[i])
    while (unread.length) {
      const now = []
      while (unread.length && now.reduce((n, f) => n + f.rays.length, 0) + unread[0].rays.length <= PROBE_RAYS) now.push(unread.shift())
      const answer = wholeAnswer((await tryCall('reverse_body_probe', { rays: now.flatMap((f) => f.rays), ...(bodies.length ? { bodies } : {}) }, { quiet: true }))?.json)?.rays ?? []
      for (const f of now) answers.set(f, answer.splice(0, f.rays.length))
    }
    const list = []
    let features = null
    let tree = null
    for (const [i, whole] of found.entries()) {
      if (knownAs[i]) {
        list.push(knownAs[i])
        continue
      }
      const { rays: _, ...fin } = whole
      const answer = answers.get(whole)
      const f = finProbed(fin, answer)
      // The engine read the rays and found no thin wall on any: the mesh's own doing.
      if (answer?.length && !f.probed) continue
      // A part as thin itself, a foil: its own wall, asked of the tree only where it may be.
      if (ownWall(f, { cut: false })) {
        tree ??= wholeAnswer((await tryCall('reverse_feature_list', { detail: 'full' }, { quiet: true }))?.json)?.features ?? []
        if (ownWall(f, { cut: leftByCut(tree, f.faces) })) continue
      }
      if (f.faces?.length === 2) {
        features ??= ((await tryCall('reverse_feature_list', { detail: 'brief' }, { quiet: true }))?.json?.features ?? []).map((x) => x.name)
        const cause = finCause(f, features)
        if (cause) f.cause = cause
      }
      list.push(f)
    }
    return { T, limitMm: hairs ? FIN_HAIR_MM : FIN_MM, list }
  } finally {
    fs.rmSync(stl, { force: true })
  }
}

/** The fins in a phrase for the log: "1 fin (8.6 × 2.2 mm, 0.006–0.122 mm thick, at …)", "none". */
export function finsWords(fins) {
  const n = fins?.list.length ?? 0
  if (!n) return 'none'
  return `${n} fin${n === 1 ? '' : 's'} (${fins.list.slice(0, 3).map((f) => finWords(f, { T: fins.T })).join('; ')}${n > 3 ? `; and ${n - 3} more` : ''})`
}

/** What the check and the export of a finished part warn of, by how each begins; the angles by how it ends. */
const OF_THE_EXPORT = [/^The STL/, /^The engine could not compare the scan with this part/, /^The part has (a fin|\d+ fins): /, /^The part has (a skin|\d+ skins) /, /^The bend lines are not parallel/, /^\d+ bends? (is|are) not on the skin laid out/, /^The part's outline changes through its /, /^No outline to cut could be read/, /^Judged at the run's ±/, /off by more than ±[\d.]+°: the part is not met/]

/** A finished part's warnings as a change to it begins: the run's own stay; those of the check and the export go, for they are made again. */
export const runWarnings = (list) => (list ?? []).filter((w) => !OF_THE_EXPORT.some((is) => is.test(w)))

/**
 * The warnings a finished part's fins leave in its result: those too thin to be any wall (fins.js hair) apart, for a hole
 * under one is closed in the files whatever the scan says; the rest by finsWarning.
 */
export function finsWarnings(fins) {
  const list = fins?.list ?? []
  const skins = list.filter((f) => f.hair)
  const rest = list.filter((f) => !f.hair)
  const n = skins.length
  const said = skins.slice(0, 4).map((f) => `${finWords(f, { T: fins.T, bare: true })}${f.cause ? ` — ${finCauseWords(f)}` : ''}`)
  return [
    ...(n ? [`The part has ${n === 1 ? 'a skin' : `${n} skins`} under ${FIN_HAIR_MM} mm thick, too thin to be made: ${said.join('; ')}${n > said.length ? `; and ${n - said.length} more` : ''}. A cut that stops a hair short of a face leaves one: a hole there is closed in the STEP and the STL, and a slicer or a CAD program takes it so. Carry the cut on past the face before using them.`] : []),
    ...(rest.length ? [finsWarning({ ...fins, list: rest })] : []),
  ]
}

/** The warning of fins the scan does not have: each, with the cut that left it. */
export function finsWarning(fins) {
  const n = fins.list.length
  const said = fins.list.slice(0, 4).map((f) => `${finWords(f, { T: fins.T })}${f.cause ? ` — ${finCauseWords(f)}` : ''}`)
  return `The part has ${n === 1 ? 'a fin' : `${n} fins`}: ${n === 1 ? 'a wall' : 'walls'} under ${fins.limitMm} mm thick that the scan does not have (${said.join('; ')}${n > said.length ? `; and ${n - said.length} more` : ''}). A cut that ends on an edge, or a hair short of it, leaves one: the solid is valid, but no mill or printer makes it. Check the STEP before using it.`
}

/**
 * The fin check on the finished part (partFins), after the deviation
 * readings: written to the result and warned of. null where it could not be
 * made — nothing is said then.
 */
export async function checkFins({ dir, T, result, tryCall, log = () => {} }) {
  const t0 = Date.now()
  const wanted = new Set(result.broken?.whole ? [result.broken.whole] : (result.bodyCheck ?? []).filter((b) => b.closed && b.solids >= 1).map((b) => b.name))
  if (!wanted.size) return null
  try {
    const fins = await partFins({ stl: path.join(dir, 'fins-part.stl'), file: path.join(dir, 'deviation-reference.ply'), T, wanted, tryCall })
    if (!fins) return null
    log(`Fin check: ${fins.list.length ? `${finsWords(fins)} — under ${FIN_MM} mm thick, and the scan has no such wall${fins.list.some((f) => f.hair) ? ` (or under ${FIN_HAIR_MM} mm: a skin, no part's own)` : ''}` : `no wall of the part under ${FIN_MM} mm thick that the scan does not have`} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
    return fins
  } catch (err) {
    if (err.code === 'cancelled' || err.code === 'page_lost') throw err
    log(`Fin check: not made (${err.message})`)
    return null
  }
}

/**
 * What an angle check made of the scan's own facets, for the log: the round walls left unread for them — "; 1 round wall
 * left unread, the scan's facets under it too coarse to show its angle" — and the flat faces read by their corners —
 * "; 2 flat faces read by the corners of the scan's facets", "; 1 round wall read by the corners of the scan's
 * facets" — or nothing. And, of the faces off, those so far off
 * that the scan has another surface there (angles.js OTHER_SURFACE_DEG): "; 1 of the faces off stands where the scan
 * has another surface (P19 43.49°)".
 */
export function coarseWords(a) {
  const n = a?.coarse?.length ?? 0
  const w = (a?.byCorners ?? []).filter((e) => e.kind === 'axis').length
  const c = (a?.byCorners?.length ?? 0) - w
  const o = (a?.elements ?? []).filter((e) => e.verdict === 'off' && e.other && !e.row && !e.strip)
  return `${n ? `; ${n} round wall${n === 1 ? '' : 's'} left unread, the scan's facets under ${n === 1 ? 'it' : 'them'} too coarse to show ${n === 1 ? 'its angle' : 'their angles'}` : ''}${c ? `; ${c} flat face${c === 1 ? '' : 's'} read by the corners of the scan's facets` : ''}${w ? `; ${w} round wall${w === 1 ? '' : 's'} read by the corners of the scan's facets` : ''}${o.length ? `; ${o.length} of the faces off stand${o.length === 1 ? 's' : ''} where the scan has another surface (${o.slice(0, 4).map((e) => `${e.id} ${e.tiltDeg}°`).join(', ')}${o.length > 4 ? ', …' : ''})` : ''}`
}

/** What an angle check left out as a gear's own (gears.js teethApart), for the log: "; not judged, …", or nothing. */
const teethLeft = (a) => (a?.teeth ? `; not judged, no face of the scan's: ${teethWords(a.teeth)}` : '')

/** The sketches read for rows of short lines, the latest of the tree. */
const SKETCHES_READ = 16

/**
 * The curves the part's sketches draw as rows of short lines (angles.js
 * rowsOfSketch, curveRows at T), each with the one edit that redraws its
 * rows as arcs: [{ sketch, frame, sweeps (the features made from it), rows,
 * edit }], sketches without any left out. For the model as it draws
 * (agent.js opts.curves) and for the angle check, which names the walls
 * standing on them. get: (tool, args) → the answer's json, or null.
 */
export async function sketchCurves({ T, get }) {
  const features = (await get('reverse_feature_list', {}))?.features ?? []
  const out = []
  for (const f of features.filter((x) => x.kind === 'sketch').slice(-SKETCHES_READ)) {
    const full = await get('reverse_feature_list', { feature: f.name, detail: 'full' })
    const rows = curveRows(rowsOfSketch(full?.sketch?.entities), T)
    if (!rows.length || !Number.isInteger(full.sketch.nextId)) continue
    out.push({ sketch: f.name, frame: full.frame ?? null, sweeps: features.filter((x) => (x.uses ?? []).includes(f.id)).map((x) => x.name), rows, edit: arcsForRows(rows, full.sketch.nextId) })
  }
  return out
}

/**
 * The angle check's flat faces that stand on such a row, marked: row
 * { sketch, pieces, lines, radius }. A flat wall along a curve reads tilted
 * where the curve itself is true, and no draft mends it (mendAngles leaves
 * it; the note and the report say what it is).
 */
export function rowsUnder(a, curves) {
  for (const e of a?.elements ?? []) {
    if (e.kind !== 'plane') continue
    for (const s of curves ?? []) {
      if (!s.frame || !(e.features ?? []).some((n) => s.sweeps.includes(n))) continue
      const w = rowOfWall(e, s.rows, s.frame)
      if (w) e.row = { sketch: s.sketch, pieces: w.row.pieces, lines: w.row.pieces.length, radius: Number(w.row.arc.r.toFixed(2)) }
    }
  }
  return a
}

/** A reader of the tree that asks for the feature list once: the curves and the lines of one angle check both read it. */
const treeOnce = (get) => {
  let list = null
  return async (tool, args) => (tool === 'reverse_feature_list' && !Object.keys(args ?? {}).length ? (list ??= await get(tool, args)) : get(tool, args))
}

/** The relations that hold a line's direction: taken out with its turn. Held by one of the others, it is left as drawn. */
const LINE_HELD = ['horizontal', 'vertical', 'parallel', 'perpendicular', 'angle', 'collinear']
const LINE_BOUND = ['tangent', 'symmetric']

/**
 * The angle check's flat faces off the scan, each with the line of its
 * sketch it is swept from (angles.js lineOfFace) and its lean and turn
 * split about the sweep, not about the part's axis most nearly in the face
 * (turnOfLine): line { sketch, piece, lineDeg, tiltDeg, held (the relations
 * on the line that hold its direction, by id and kind), bound (a relation
 * it cannot turn under, by kind) or edit (the reverse_sketch_edit that
 * turns it to the scan's about the face's middle) }. A face of one feature,
 * an extrude of a sketch on a plane of the part's axes; not a flat of a
 * curve drawn as lines, nor one with a strip off along an edge, nor one so
 * far off that the scan has another surface there.
 * get: (tool, args) → the answer's json, or null.
 */
export async function linesUnder(a, get) {
  const off = (a?.elements ?? []).filter((e) => e.kind === 'plane' && e.verdict === 'off' && !e.row && !e.strip && !e.other && Array.isArray(e.scanDir) && e.features?.length === 1)
  if (!off.length) return a
  const features = (await get('reverse_feature_list', {}))?.features ?? []
  const read = new Map()
  for (const e of off) {
    const f = features.find((x) => x.name === e.features[0])
    const s = f?.kind === 'extrude' ? features.find((x) => x.kind === 'sketch' && ((f.uses ?? []).includes(x.id) || f.sketchId === x.id)) : null
    if (!s) continue
    if (!read.has(s.id)) read.set(s.id, await get('reverse_feature_list', { feature: s.name, detail: 'full' }))
    const full = read.get(s.id)
    const line = lineOfFace(e, full?.sketch?.entities, full?.frame)
    const turn = turnOfLine(e, line, full?.frame)
    if (!turn) continue
    const on = (full.sketch.constraints ?? []).filter((c) => c.entity === line.piece || c.a === line.piece || c.b === line.piece)
    const held = on.filter((c) => LINE_HELD.includes(c.kind) && Number.isInteger(c.id)).map((c) => ({ id: c.id, kind: c.kind }))
    const bound = on.find((c) => LINE_BOUND.includes(c.kind))?.kind
    e.lean = { axis: 'XYZ'[turn.about], deg: Number(turn.leanDeg.toFixed(2)) }
    e.turnDeg = Number(turn.turnDeg.toFixed(2))
    e.line = {
      sketch: s.name,
      piece: line.piece,
      lineDeg: Number(turn.lineDeg.toFixed(2)),
      tiltDeg: Number(turn.tiltDeg.toFixed(3)),
      held,
      ...(bound ? { bound } : { edit: { sketch: s.name, ...(held.length ? { remove: { constraints: held.map((c) => c.id) } } : {}), set: { [line.piece]: turn.set } } }),
    }
  }
  return a
}

/**
 * The planes and axes (angles.js elementsOf) of the bodies named, read from
 * reverse.body.describe — with the edges, which give each face its outline:
 * a face is read by the readings within it. A gear's flat feet and the faces
 * of its teeth made whole are left out, and said (teeth, gears.js
 * teethApart). gears: those read off the scan (result.profile.gears).
 */
async function partElements({ dir, wanted, tryCall, gears = [] }) {
  const r = await tryCall('reverse_body_describe', { edges: true }, { quiet: true })
  let json = r?.json
  // A long answer is saved whole beside the part, and the answer says where: read there, then taken away.
  if (json?.truncated && typeof json.file === 'string' && path.resolve(json.file).startsWith(path.resolve(dir) + path.sep)) {
    try {
      json = JSON.parse(fs.readFileSync(json.file, 'utf8'))
    } catch {
      json = null
    }
    // Its folder too, once empty (AUDIT-2026-11-30 R5).
    dropWorkFile(r.json.file, dir)
  }
  const bodies = (json?.bodies ?? []).filter((b) => wanted.has(b.name))
  const apart = teethApart(bodies, await treeGears({ bodies, tryCall }), gears)
  return { elements: elementsOf(apart.bodies), teeth: apart.teeth }
}

/** The faces of the smallest gear, six teeth: two flanks, a tip and a root each. */
const GEAR_FACES = 24

/** The gear features in the part's tree, their numbers as they stand: a change may have moved them since they were read off the scan. The tree is asked only where some feature made a gear's many faces. */
async function treeGears({ bodies, tryCall }) {
  const made = new Map()
  for (const f of bodies.flatMap((b) => b.faceList ?? [])) made.set(f.madeBy?.name, (made.get(f.madeBy?.name) ?? 0) + 1)
  if (![...made].some(([name, n]) => name && n >= GEAR_FACES)) return []
  const list = (await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []
  const out = []
  for (const f of list.filter((x) => x.kind === 'gear')) {
    const g = (await tryCall('reverse_feature_list', { feature: f.name, detail: 'full' }, { quiet: true }))?.json
    if (g?.kind === 'gear' && Array.isArray(g.origin) && Array.isArray(g.dir)) out.push({ ...g, name: f.name })
  }
  return out
}

/**
 * The scan as the engine holds it, in the part's pose, written to file for
 * the angle check's own look at its triangles (angles.js facetsUnder,
 * cornersUnder): a round wall on flat facets too coarse to show its angle
 * is left unread, a flat face on a few facets reaching across it read by
 * their corners. Only where a face has its outline to be judged by; null
 * where none has, or the engine gives no mesh (a point cloud), and the
 * check reads as it did — nothing said of it. The caller takes the file away.
 */
async function scanFacets({ file, elements, call }) {
  if (!elements.some((e) => e.outline?.length)) return null
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    return (await call('export_stl', { format: 'stl', path: file }, { quiet: true })) && fs.existsSync(file) ? file : null
  } catch (err) {
    if (err.code === 'cancelled' || err.code === 'page_lost') throw err
    return null
  }
}

/** How long the comparison behind a mid-run angle check may take: past it the run goes on without the check. */
export const ANGLES_MID_RUN_MS = 2 * 60 * 1000

/**
 * The angle check on the part as it stands while the model builds it, for the
 * model (agent.js opts.angles): the visible closed solids compared in
 * Deviation as the model's own compare_in_deviation does, their part-side
 * readings written beside the transcript and read as checkAngles reads the
 * finished part's. The app's report held the lock-side scale of 11 Dec at
 * "target reached" for 15 angles off that the model never heard of: a wall
 * leaning 1° moves 0.03 mm over 2 mm, inside any score at ±0.1 mm. Returns
 * the check (angles.js angleCheck), or null where it could not be made;
 * nothing is warned of and nothing is written to the result.
 */
export async function anglesMidRun({ dir, T, call, log = () => {} }) {
  const t0 = Date.now()
  const quiet = async (tool, args, opts) => {
    try {
      return await call(tool, args, opts)
    } catch (err) {
      if (err.code === 'cancelled' || err.code === 'page_lost') throw err
      log(`Angle check for the model: ${tool} refused (${err.message})`)
      return null
    }
  }
  // The part's bodies: not one the model has hidden (shownBodies).
  const check = (await shownBodies({ check: (await quiet('reverse_body_check', {}))?.json, tryCall: quiet })).check
  const wanted = new Set((check?.bodies ?? []).filter((b) => b.closed && b.solids >= 1).map((b) => b.name))
  if (!wanted.size) return null
  if (!(await quiet(COMPARE, { tolerance: T }, { timeoutMs: ANGLES_MID_RUN_MS }))) return null
  const file = path.join(dir, 'agent', 'angles-reference.ply')
  const scanFile = path.join(dir, 'agent', 'angles-scan.stl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    if (!(await quiet('deviation_export', { side: 'reference', format: 'ply', path: file })) || !fs.existsSync(file)) return null
    const { elements, teeth } = await partElements({ dir, wanted, tryCall: quiet })
    if (!elements.length) return null
    const a = await angleCheckApart(file, elements, { T, limit: ANGLE_LIMIT_DEG, scanStl: await scanFacets({ file: scanFile, elements, call }) })
    if (teeth) a.teeth = teeth
    // The walls off that are flats of a curve drawn as lines, and the edit that redraws it (sketchCurves).
    if (a.off) {
      const get = treeOnce(async (tool, args) => (await quiet(tool, args))?.json ?? null)
      a.curves = await sketchCurves({ T, get })
      rowsUnder(a, a.curves)
      // The others' lines in their sketches, and their lean and turn split about the sweep (linesUnder).
      await linesUnder(a, get)
    }
    const onRows = a.elements.filter((e) => e.verdict === 'off' && e.row).length
    log(`Angle check for the model: ${a.faces.read} of ${a.faces.checked} planes and axes read, ${a.off ? anglesWords(a) : `all within ±${a.limitDeg}°`}${onRows ? `, ${onRows} of the faces on a curve drawn as lines` : ''}${coarseWords(a)}${teethLeft(a)} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
    // The part's fins with it (fins.js), on the same readings: a wall a hair thick that the scan does not have.
    const t1 = Date.now()
    // Where the engine cannot mesh or probe the part, nothing is said of it.
    const silent = (tool, args, opts) => call(tool, args, opts).catch((err) => (err.code === 'cancelled' || err.code === 'page_lost' ? Promise.reject(err) : null))
    const fins = await partFins({ stl: path.join(dir, 'agent', 'fins-part.stl'), file, T, wanted, tryCall: silent }).catch((err) => (err.code === 'cancelled' || err.code === 'page_lost' ? Promise.reject(err) : null))
    if (fins) {
      a.fins = fins
      if (fins.list.length) log(`Fin check for the model: ${finsWords(fins)} (${((Date.now() - t1) / 1000).toFixed(1)} s)`)
    }
    return a
  } catch (err) {
    if (err.code === 'cancelled' || err.code === 'page_lost') throw err
    log(`Angle check for the model: not read (${err.message})`)
    return null
  } finally {
    fs.rmSync(file, { force: true })
    fs.rmSync(scanFile, { force: true })
  }
}

/** The walls the app's own angle mending tries, the time it may take in all, and one draft's build. */
export const MEND_TRIES = 8
export const MEND_MS = 8 * 60 * 1000
const MEND_STEP_MS = 3 * 60 * 1000
/** How far under a wall's middle the plane it is leaned about lies, mm. */
const MEND_UNDER = 0.02
/** The most of the scan's share within T a mended wall may cost, percentage points: a rounding step. */
export const MEND_LOSS = 0.2
/** A round wall is leaned only where the scan leans this much of one draft, degrees: under it, it is a twist no draft answers. */
const MEND_ROUND_MIN = 0.1

/**
 * The part's leaning walls leaned to the scan, after the model: each flat
 * face the angle check finds off by a lean (angles.js leanOf — not a turn,
 * which is its line in the sketch) gets a draft at the scan's own angle
 * about a plane through its middle, so nothing but its angle moves. First as
 * the last feature; where the faces cut later cannot follow it (a bevel
 * split off a fitted surface), inserted right after the feature that made
 * the wall, the rest built again on it. Each is kept only where the part is
 * the same closed solids after, fits the scan as well (MEND_LOSS), the wall
 * itself reads within the limit, fewer faces are off, no more angles are off
 * in all and the wall stands off no face that itself reads true; otherwise
 * it is undone. A wall leaned to the scan no longer stands parallel to one
 * still wrong, a pair the check counts off until that one is mended too:
 * the worst wall is tried first. The lock-side scale of 11 Dec:
 * the model named two walls 1.1° and 0.61° off in its finish and left them,
 * 12 turns from its budget's end; the first took a draft as it stood, the
 * second only after the outline's extrude. A flat of a curve the sketch
 * draws as a row of short lines is left alone: what reads as its lean is
 * the curve (the run of 12 Dec: an end wall read 0.84° where the mesh's
 * facets lean 0.00°). A round wall that leans — a short arc of a large
 * round — takes a draft the same way, by the lean the check read (the
 * engine fits a draft on flat faces only), and is read after as the cone it
 * has become; the kernel leans none that runs tangent into the faces
 * beside it (the lock-side scale's rear rim of 12 Dec, R 298 between two
 * rounds: refused alone, with its neighbours and with the whole chain), and
 * that one is left as built.
 * Returns { mended: [{ id, feature, at, wasDeg, angleDeg, way }], left,
 * before, seconds } or null where nothing was off or nothing could be read.
 * read: the angle check as anglesMidRun makes it (for a test).
 */
export async function mendAngles({ dir, T, call, log = () => {}, read = () => anglesMidRun({ dir, T, call }), clock = Date.now }) {
  const t0 = clock()
  let a = await read()
  if (!a?.off) return null
  const before = a.off
  const quiet = async (tool, args, opts) => {
    try {
      return await call(tool, args, opts)
    } catch (err) {
      if (err.code === 'cancelled' || err.code === 'page_lost') throw err
      return { refused: String(err.message ?? err) }
    }
  }
  // The part as it stands: its closed solids, and the scan's share within T.
  const state = async () => {
    const bodies = (await quiet('reverse_body_check', {}))?.json?.bodies
    const withinT = compareScore((await quiet('reverse_body_compare', { tolerance: T, detail: 'score' }))?.json)?.withinT
    if (!Array.isArray(bodies) || !Number.isFinite(withinT)) return null
    return { withinT, solids: JSON.stringify(bodies.filter((b) => b.closed).map((b) => [b.name, b.solids, b.valid !== false])) }
  }
  let was = await state()
  if (!was) return null
  const facesOff = (x) => (x.elements ?? []).filter((y) => y.verdict === 'off').length
  // Kept: the wall reads true after — the flat face whose middle is where its middle was (the check numbers its
  // faces anew) — fewer faces are off, no more angles in all, and the wall stands off no face that itself reads
  // true. A pair with a wall still wrong is that wall's, but it counts: a wall leaned to the scan beside one 3.9°
  // off that takes no draft traded one face for three pairs (the run of 12 Dec), and the report's count rose.
  const better = (x, y, e) => {
    // A round wall leaned is a cone, which the check reads as the wall it is (angles.js WALL_CONE_DEG).
    const w = (y.elements ?? []).find((f) => f.kind === e.kind && Math.hypot(f.at[0] - e.at[0], f.at[1] - e.at[1], f.at[2] - e.at[2]) < 0.5)
    if (w?.verdict !== 'ok' || facesOff(y) >= facesOff(x) || y.off > x.off) return false
    const off = new Set(y.elements.filter((f) => f.verdict === 'off').map((f) => f.id))
    return !(y.pairList ?? []).some((p) => p.verdict === 'off' && (p.a?.id === w.id || p.b?.id === w.id) && !off.has(p.a?.id) && !off.has(p.b?.id))
  }
  const mended = []
  const tried = new Set()
  const key = (e) => e.at.map((x) => Math.round(x)).join(',')
  const done = () => ({ mended, left: a.off, before, seconds: Math.round((clock() - t0) / 1000) })
  for (const e of a.elements.filter((x) => x.verdict === 'off' && x.strip))
    log(`Angle mending: ${elementWords(e)} at ${e.at.map((x) => Number(x.toFixed(1))).join(', ')}, ${e.tiltDeg}° off, is flat to the scan (${e.strip.flatTiltDeg}°) but for a ${e.strip.widthMm} mm strip along its edge toward ${e.strip.toward}, ${Math.abs(e.strip.offMm)} mm ${e.strip.offMm > 0 ? 'outside' : 'inside'} the scan: its edge is misplaced, no lean to draft; left as built`)
  // Nor a flat face so far off that the scan has another surface there (angles.js OTHER_SURFACE_DEG): the lock-side
  // scale of 12 Dec had an upright strip where the scan has its 45° bevel, 43.5° off, and a draft was tried on it.
  for (const e of a.elements.filter((x) => x.verdict === 'off' && x.other && !x.row && !x.strip))
    log(`Angle mending: ${elementWords(e)} at ${e.at.map((x) => Number(x.toFixed(1))).join(', ')}, ${e.tiltDeg}° off, does not lean: the scan has another surface there (${otherWords(e.other)}), no draft or turn of a line sets that right; left as built`)
  for (let n = 0; n < MEND_TRIES && a.off > 0 && clock() - t0 < MEND_MS; n++) {
    // Not a flat of a curve drawn as lines (rowsUnder): its lean is the curve's reading, and a draft would lean a wall
    // that stands true. Nor a flat true to the scan with a strip along one edge off it (angles.js stripOf): its edge is
    // in the wrong place, and the handle-tip wall of 12 Dec took a kernel's five minutes to refuse the draft.
    // A lean takes a draft; a turn, its line in the sketch turned (linesUnder) — a bevel cut by a drafted extrude
    // from a line drawn level where the scan's ran on 3.5° turned stood 1.1° off, and no draft brought it in.
    const turns = (x) => Boolean(x.line?.edit) && x.line.tiltDeg > Math.abs(x.lean?.deg ?? 0)
    const leans = (x) => x.lean && Math.abs(x.lean.deg) > (x.line ? x.line.tiltDeg : Math.abs(x.turnDeg ?? 0))
    // A round wall — a short arc of a large round, along one of the part's axes — leans as a flat one does, and takes
    // a draft: where one draft answers it, the scan leaning much the same all along the arc (the lean is midway
    // between the least and the most along it, and what is left after is the wall's tilt less that). One that
    // already has a draft is left: its lean is the draft's to set right.
    const rounds = (x) => x.kind === 'axis' && Array.isArray(x.wall) && x.lean && x.draftDeg === undefined && Math.abs(x.lean.deg) >= MEND_ROUND_MIN && x.tiltDeg - Math.abs(x.lean.deg) <= ANGLE_LIMIT_DEG
    const e = a.elements.find((x) => x.verdict === 'off' && (rounds(x) || (x.kind === 'plane' && !x.row && !x.strip && !x.other && (leans(x) || turns(x)))) && x.faceList?.length === 1 && !tried.has(key(x)))
    if (!e) break
    tried.add(key(e))
    const round = e.kind === 'axis'
    const byLine = !round && turns(e)
    const k = 'XYZ'.indexOf(e.lean.axis)
    // The plane the wall turns about: through its middle, so nothing but its angle moves — a hair under it, for the
    // kernel leans a face by the side of the plane its middle lies on, and one lying in the plane went either way (a
    // wall 0.64° off came back 1.31° off).
    const neutral = { kind: 'world', axis: 'xyz'[k], offset: Number((e.at[k] - MEND_UNDER).toFixed(3)) }
    const said = `${elementWords(e)} at ${e.at.map((x) => Number(Number(x).toFixed(1))).join(', ')}`
    let kept = null
    for (const way of byLine ? ['line'] : e.features?.length === 1 ? ['end', 'after'] : ['end']) {
      const mark = (await quiet('history_checkpoint', {}))?.json?.checkpoint
      if (mark === undefined) return done()
      // As the last feature the face is picked by its number; inserted, as the plane whose middle lies nearest where it is now.
      const faces = way === 'end' ? [e.faceList[0].index] : [{ near: { at: e.at, radius: Math.max(3, Math.sqrt(e.area ?? 0)) }, kind: round ? 'cylinder' : 'plane' }]
      const add = (angleDeg) => quiet('reverse_feature_add', { feature: { kind: 'draft', body: e.faceList[0].body, neutral, faces, angleDeg }, ...(way === 'after' ? { after: e.features[0] } : {}), detail: 'none' }, { timeoutMs: MEND_STEP_MS })
      // The line turned about the point under the face's middle, the relations that held its direction taken out with it.
      // A round wall by the lean the check read: the engine's own fit reads flat faces only.
      let r = byLine ? await quiet('reverse_sketch_edit', { ...e.line.edit, detail: 'brief' }, { timeoutMs: MEND_STEP_MS }) : await add(round ? e.lean.deg : 'fit')
      // Too little scan inside the face's outline for the engine's own fit: the lean the check read.
      if (!byLine && r?.refused && /cannot be fitted/i.test(r.refused)) r = await add(e.lean.deg)
      let after = null
      let b = null
      const built = byLine ? r?.json?.feature?.status === 'ok' && r.json.solve?.ok !== false : r?.json?.status === 'ok' && (way === 'end' || r.json.picked?.[0]?.faces?.length === 1)
      if (built) {
        after = await state()
        if (after && after.solids === was.solids && after.withinT >= was.withinT - MEND_LOSS) b = await read()
      }
      if (b && better(a, b, e)) {
        kept = { id: e.id, feature: e.features?.[0] ?? null, at: e.at, wasDeg: e.tiltDeg, angleDeg: byLine ? e.line.lineDeg : Number(Number(r.json.fitted?.angleDeg?.value ?? e.lean.deg).toFixed(2)), way, ...(byLine ? { sketch: e.line.sketch, piece: e.line.piece } : {}) }
        a = b
        was = after
        break
      }
      // Not kept: undone. A draft that failed is no step of the history and stays in the tree after it (the lock-side
      // scale's second wall): taken out by name. Where it will not go, the part is left alone from here.
      await quiet('history_restore', { checkpoint: mark })
      if (!byLine && r?.json?.id !== undefined) {
        const still = ((await quiet('reverse_feature_list', {}))?.json?.features ?? []).some((f) => f.id === r.json.id)
        if (still && !(await quiet('reverse_feature_remove', { feature: r.json.id }))?.json) {
          log(`Angle mending: a draft on ${said} could not be taken back; nothing more is tried`)
          return done()
        }
      }
    }
    if (kept) {
      mended.push(kept)
      log(`Angle mended: ${said} ${kept.way === 'line' ? `turned ${Math.abs(kept.angleDeg)}° to the scan by its line in ${kept.sketch} (piece ${kept.piece}; it stood ${kept.wasDeg}° off)` : `leaned ${Math.abs(kept.angleDeg)}° to the scan (it stood ${kept.wasDeg}° off)`}${kept.way === 'after' ? `, the draft put right after ${kept.feature}` : ''}; ${a.off ? `${facesOff(a)} face${facesOff(a) === 1 ? '' : 's'} and ${a.off - facesOff(a)} pair${a.off - facesOff(a) === 1 ? '' : 's'} off left` : `every angle within ±${a.limitDeg}° now`}, ${was.withinT} % within ±${T} mm`)
    } else log(`Angle mending: ${said}, ${e.tiltDeg}° off, takes no ${byLine ? `turn of its line in ${e.line.sketch} (piece ${e.line.piece}, ${Math.abs(e.line.lineDeg)}°)` : 'draft'} that keeps the part and its fit; left as built`)
  }
  return done()
}

/**
 * Wrap the opened triangles of a point cloud into one closed skin. The wrap's
 * ball must not get inside the part: through a hole in the scan wider than the
 * gap it does, and carves material away (a 1.3 mm sheet came out hollowed at a
 * 1.4 mm gap). So the gap widens until the wrap stops changing — the narrowest
 * gap whose enclosed volume is within 7 % of the next wider one's — and that
 * one is kept, provided it is one closed skin spanning the whole cloud.
 */
export async function wrapCloud({ cloud, call, tryCall, log }) {
  // cloud.spacing and cloud.bounds in millimetres (cloudInMm), as the engine answers.
  const g0 = Math.max(0.5, 10 * cloud.spacing)
  const gaps = [1, 2, 3, 5, 8].map((m) => Number((m * g0).toFixed(2)))
  const tries = []
  for (const gap of gaps) {
    const w = (await tryCall('mesh_wrap', { gap, preview: true }, { quiet: true }))?.json
    const r = w?.report ?? w?.wrap ?? w?.edit ?? {}
    const t = { gap, shells: r.shells ?? w?.edit?.shells ?? null, volume: r.volume ?? 0, bridged: r.bridgedArea ?? w?.edit?.bridged ?? 0 }
    tries.push(t)
    log(`Wrap with a ${gap} mm gap: ${t.shells ?? '?'} piece(s), ${t.volume.toFixed(0)} mm³`)
    const prev = tries[tries.length - 2]
    if (prev && prev.shells === 1 && prev.volume > 0 && prev.volume >= 0.93 * t.volume) break
  }
  // The narrowest single skin whose volume the next wider gap barely changes.
  let pick = null
  for (let i = 0; i + 1 < tries.length; i++) {
    const t = tries[i]
    if (t.shells === 1 && t.volume > 0 && t.volume >= 0.93 * tries[i + 1].volume) {
      pick = t
      break
    }
  }
  if (!pick) {
    log(`The wrap did not settle: ${tries.map((t) => `${t.gap} mm → ${t.volume.toFixed(0)} mm³`).join(', ')}`)
    throw new Error('The point cloud could not be wrapped into one closed skin that holds still: it may be too sparse or have large holes. Mesh it in Revo Scan and export STL, PLY or OBJ instead.')
  }
  await call('mesh_wrap', { gap: pick.gap, preview: false })
  const ins = (await call('mesh_inspect', {})).json
  const want = cloud.bounds.size
  const spans = ins?.bounds && [0, 1, 2].every((a) => ins.bounds.max[a] - ins.bounds.min[a] >= 0.9 * want[a])
  if (!spans || ins.open !== 0) throw new Error('The wrapped point cloud does not span the whole scan. Mesh it in Revo Scan and export STL, PLY or OBJ instead.')
  await call('mesh_use_edited', {})
  log(`Wrapped the point cloud: one closed skin, ${ins.triangles} triangles, gaps under ${pick.gap} mm bridged`)
  return { gap: pick.gap, tries, triangles: ins.triangles, volume: ins.volume, bridged: pick.bridged }
}

/**
 * A point cloud's spacing and box, read in the file's units, in millimetres:
 * the wrap's gaps and the engine's bounds are. Its points (cloud.data) stay in
 * the file's units, as the file closed from them is opened in those. A cloud
 * in metres (every PTX) had its box compared in metres with the wrap's in
 * millimetres, and any wrap passed for spanning it.
 */
export function cloudInMm(cloud, units) {
  const mm = MM_PER[units] ?? 1
  cloud.spacing *= mm
  const b = cloud.bounds
  if (b) cloud.bounds = { min: b.min.map((v) => v * mm), max: b.max.map((v) => v * mm), size: b.size.map((v) => v * mm) }
  return cloud
}

/**
 * The instruction that has the AI model improve a part the built-in route made
 * (the results page's "Improve with an AI model"): from the part as it stands,
 * its numbers kept, what the scan shows and it lacks added.
 */
export function improveInstruction(r) {
  const T = r?.tolerance?.T
  const within = r?.review?.withinT
  const p = r?.profile ?? {}
  const made = [p.kept ? `profiles (${p.kept})` : 'profiles', p.holes?.kept && p.holes.drilled ? `${p.holes.drilled} hole${p.holes.drilled === 1 ? '' : 's'} read off the scan` : '', p.fillets?.length ? `${p.fillets.length} round${p.fillets.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')
  return [
    `Improve how well this part fits the scan. The app's built-in route made it, with no AI model: ${made}${Number.isFinite(within) && T ? `, ${within} % of the scan within ±${T} mm` : ''}.`,
    'Review it against the scan first (reverse_body_review and the deviation hotspots). Then model what the scan shows and the part lacks or has wrong: chamfers, threads, pockets, ribs, bosses, draft, holes the sections missed, rounds left sharp.',
    'Keep what already fits, and its dimensions and parameters: change or add features, never start the part over unless what is there cannot be mended.',
  ].join(' ')
}

/**
 * After a run that started from the built-in route's part (seedFromRoute): the better of the model's part and the
 * one it was given. A weaker model can spend its turns and leave less than it started from — features refused, the
 * seed cleared and nothing built (Qwen3 30B A3B, 30 Nov) — and its part was exported all the same. The model's part
 * is kept when it fits the scan within ±T at least as well; else the seed is put back (markPart) and said so.
 * Returns whether the seed was put back.
 */
export async function keepBetterOfSeed({ tryCall, call, signal, T, result, log }) {
  const seed = result.seeded
  if (!seed?.mark) return false
  try {
    return await seedOrModel({ tryCall, call, signal, T, result, log, seed })
  } finally {
    dropMark(seed.mark)
  }
}

async function seedOrModel({ tryCall, call, signal, T, result, log, seed }) {
  const check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
  const body = (check?.bodies ?? []).some((b) => b.closed && b.solids >= 1)
  const within = body ? (compareScore((await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json)?.withinT ?? -1) : -1
  if (body && within >= seed.withinT) return false
  if (!(await backToMark(seed.mark, { tryCall, call, log, signal }))) return false
  result.seedKept = { model: body && within >= 0 ? within : null, seed: seed.withinT }
  const why = body && within >= 0 ? `fits ${within} % of the scan within ±${T} mm, the built-in route's part it started from ${seed.withinT} %` : `left no closed solid`
  log(`The model's part ${why}: the built-in route's part is kept`)
  result.warnings.push(`The AI model's part ${why}: the built-in route's part it started from is kept.`)
  return true
}

/**
 * After a model's run: its best closed part (agent.js keepBest, the best a
 * review of its scored) put back where the run ended with no closed solid,
 * or one fitting the scan more than margin points worse at the best's
 * tolerance. The second lock-side run of 11 Dec reached 90.4 % in a closed
 * solid and ended with none; the built-in route's stepped part was exported.
 * Where the plan has regions at their own T, the parts are ranked by those
 * met first (ownregions.js partBetter, as agent.js kept the best). The best's
 * saved project is removed after. Returns whether it was put back.
 */
export async function keepBestOfRun({ tryCall, call, best, result, log = () => {}, signal, margin = 1 }) {
  try {
    const check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
    const closed = (check?.bodies ?? []).some((b) => b.closed && b.solids >= 1)
    // Where the plan has regions at their own T, the last part's are read as the best's were, by a review (SR6).
    const last = !closed ? null : best.regions ? partScore((await tryCall('reverse_body_review', { tolerance: best.T ?? undefined, picture: false, places: 1, limit: BEST_VOLUME_S }, { quiet: true }))?.json) : null
    const now = !closed ? null : last ? last.withinT : compareScore((await tryCall('reverse_body_compare', { tolerance: best.T ?? undefined, detail: 'score' }, { quiet: true }))?.json)?.withinT
    if (closed && (!Number.isFinite(now) || !partBetter(best, last ?? { withinT: now, ...(best.regions ? { regions: { met: 0, of: best.regions.of } } : {}) }, margin))) return false
    if (!(await backToMark(best, { tryCall, call, log, signal }))) {
      log(`The model's best closed part (${best.withinT} % at turn ${best.turn}) could not be put back`)
      return false
    }
    const T = Number.isFinite(best.T) ? ` within ±${best.T} mm` : ' within T'
    const met = (s) => (s?.regions ? `, ${s.regions.met} of ${s.regions.of} regions at their own T met` : '')
    const said = closed ? `The model's last part fitted ${now} % of the scan${T}${met(last)}, ${last ? 'worse' : 'less'} than its best` : 'The model left no closed solid at the end'
    log(`${said}: its best closed part, ${best.withinT} %${T}${met(best)} at turn ${best.turn}, put back`)
    result.warnings.push(`${said}; its best closed part, ${best.withinT} % of the scan${T}${met(best)} at turn ${best.turn}, is exported in its place.`)
    result.bestKept = { turn: best.turn, withinT: best.withinT, last: closed ? now : null }
    return true
  } finally {
    if (best.file) fs.rmSync(best.file, { force: true })
  }
}

/** A closed body beside the part is looked at as a leftover only under this share of the part's volume. */
export const LEFTOVER_SHARE = 0.01
/** The most of the scan's share within T the part may lose without it, percentage points: a rounding step. */
export const LEFTOVER_LOSS = 0.05
/** The bodies tried, smallest first. */
const LEFTOVER_TRIES = 6

/**
 * A check's bodies without those hidden in the session. The engine's check
 * lists a hidden body with the rest, though it is in no picture, comparison
 * or file: the lock-side scale of 11 Dec, a sliver of 4.5 mm³ a cut split
 * off under the cove ("Discarded cove cutter remnant", hidden by the model
 * as it is told to), counted among the part's bodies — the report's solid
 * volume 12 184 mm³ for a STEP and an STL of 12 182, its six faces among the
 * angle check's unread ones. Which are hidden the session's own list says.
 * Returns { check, hidden }: the check as given where nothing is hidden or
 * the list does not answer.
 */
export async function shownBodies({ check, tryCall }) {
  const listed = (await tryCall('session_state', {}, { quiet: true }))?.json?.plugins?.reverse?.bodies
  const hid = new Set((Array.isArray(listed) ? listed : []).filter((b) => b.visible === false && b.id !== undefined).map((b) => b.id))
  const bodies = check?.bodies ?? []
  const hidden = bodies.filter((b) => b.id !== undefined && hid.has(b.id))
  return hidden.length ? { check: { ...check, bodies: bodies.filter((b) => !hidden.includes(b)) }, hidden } : { check, hidden: [] }
}

/**
 * Small closed bodies a model left visible beside its part, set aside before
 * the review and the exports, which take every visible solid: a piece a cut
 * split off goes out with the part, a second solid in the STEP, the STL and
 * the 3MF. check: the visible bodies (shownBodies).
 * The rule, both halves: the body is under LEFTOVER_SHARE (1 %) of the
 * largest closed body's volume, and the scan fits the part no worse without
 * it (within LEFTOVER_LOSS) — none of the scan lies on it. Such a body is
 * hidden, not removed: out of the view, the pictures, the comparison and the
 * exports, still in the project with the feature that made it. A body the
 * scan needs, or one of a size with the part, is a part of several bodies:
 * left as built, and named in `kept` for the pipeline to say.
 * Returns { part, set: [{ name, volume, faces }], kept: [{ name, volume }],
 * withinT } or null where the part is one closed body.
 */
export async function setAsideLeftovers({ check, T, tryCall, log = () => {} }) {
  const all = check?.bodies ?? []
  const closed = all.filter((b) => b.closed && b.solids >= 1 && Number.isFinite(b.volume) && b.volume > 0)
  if (closed.length < 2) return null
  const part = closed.reduce((a, b) => (b.volume > a.volume ? b : a))
  const others = closed.filter((b) => b !== part)
  // By its id where the engine gives one: two bodies can carry one name.
  const ref = (b) => b.id ?? b.name
  const small = others.filter((b) => b.volume < LEFTOVER_SHARE * part.volume && ref(b) !== undefined && ref(b) !== '').sort((a, b) => a.volume - b.volume)
  // The scan's share within T against the visible bodies, percent, unrounded: a leftover is told by counts, not by a
  // tenth of a percent.
  const score = async () => {
    const c = (await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json
    const n = (x) => (typeof x === 'number' ? x : (x?.count ?? 0))
    const all = c && Number.isFinite(c.within) && Number.isFinite(c.read) ? c.read + (c.far?.count ?? n(c.far?.inside) + n(c.far?.outside)) : 0
    return all > 0 ? (100 * c.within) / all : null
  }
  const pct = (x) => Math.round(x * 10) / 10
  const set = []
  let withinT = small.length ? await score() : null
  if (Number.isFinite(withinT)) {
    for (const b of small.slice(0, LEFTOVER_TRIES)) {
      if (!(await tryCall('reverse_body_set', { body: ref(b), visible: false }, { quiet: true }))) continue
      const without = await score()
      if (Number.isFinite(without) && without >= withinT - LEFTOVER_LOSS) {
        set.push({ ...(b.id !== undefined ? { id: b.id } : {}), name: b.name ?? String(ref(b)), volume: b.volume, faces: b.faces ?? null })
        log(`A leftover body set aside, not exported: “${b.name ?? ref(b)}”, ${Number(b.volume.toFixed(2))} mm³ beside a part of ${Math.round(part.volume)} mm³ (${Number(((100 * b.volume) / part.volume).toFixed(2))} % of it); the scan fits as well without it (${pct(without)} % within ±${T} mm, ${pct(withinT)} % with it). Hidden in the project, not removed`)
        withinT = without
      } else {
        // The scan lies on it: part of the part, shown again.
        await tryCall('reverse_body_set', { body: ref(b), visible: true }, { quiet: true })
      }
    }
  }
  const kept = others.filter((b) => !set.some((s) => isLeftover(s, b))).map((b) => ({ name: b.name ?? String(ref(b)), volume: b.volume }))
  return { part: part.name ?? null, set, kept, withinT: Number.isFinite(withinT) ? pct(withinT) : null }
}

/** Whether a body of a check is the one set aside: by its id where both carry one, else by its name. */
const isLeftover = (s, b) => (s.id !== undefined && b.id !== undefined ? s.id === b.id : s.name === (b.name ?? String(b.id)))

/**
 * The bodies of a check as the result keeps them, without those hidden — by
 * the model (shownBodies) or set aside as leftovers (setAsideLeftovers): the
 * result's bodies are what the STL's volume and the angle check are held
 * against.
 */
export function partBodies(check, leftovers = null, hidden = []) {
  const aside = [...(leftovers?.set ?? []), ...hidden]
  return (check?.bodies ?? []).filter((b) => !aside.some((s) => isLeftover(s, b))).map((b) => ({ name: b.name, valid: b.valid, closed: b.closed, solids: b.solids, voids: b.voids, volume: b.volume, faces: b.faces }))
}

/** After a change to the part: the leftovers still there, as they are now; none left, none said. */
export function leftoversNow(check, leftovers = null) {
  if (!leftovers?.set?.length) return null
  const set = leftovers.set.flatMap((s) => {
    const b = (check?.bodies ?? []).find((x) => isLeftover(s, x))
    return b ? [{ ...s, volume: b.volume ?? s.volume, faces: b.faces ?? s.faces }] : []
  })
  return set.length ? { ...leftovers, set } : null
}

/**
 * A model's run that left no closed solid, its bodies made ready for the
 * built-in route's: saved to <base>_model-unfinished.bananascan in out/, then
 * its features cleared. Built on instead, the route's extrudes joined them or
 * lay beside them and both were exported — the lock-side scale of 11 Dec, two
 * overlapping pieces, its STL open (28 open edges). Returns the warning.
 */
export async function clearUnfinished({ tryCall, outDir, base, log = () => {} }) {
  const kept = path.join(outDir, `${base}_model-unfinished.bananascan`)
  const saved = Boolean(await tryCall('project_save', { path: kept }, { quiet: true }))
  const cleared = Boolean(await tryCall('reverse_feature_clear', {}, { quiet: true }))
  if (!cleared) log("The model's features could not be cleared: the built-in route builds beside them")
  return `The model left no closed solid; the profile route built one instead.${cleared ? ` The model's unfinished work ${saved ? `is in ${path.basename(kept)}` : 'was cleared, not saved'}.` : " Its unfinished bodies could not be cleared and are exported with the route's part."}`
}

/** The model's own part fitting less of the scan than this within ±T, %: the built-in route's part is built too, and the better kept. */
export const MODEL_POOR = 50

/**
 * After a run the model started from the scan alone: where its part fits the scan poorly, the built-in route's part
 * is built in its place and the better kept. Gemma 4 12B left a closed solid of three boxes on the M12 adapter, 1.1 %
 * of the scan within ±0.1 mm, and it was exported, where the built-in route makes 97.7 % of the same scan (1 Dec);
 * only a run with no closed solid fell back to the route. The model's part is checkpointed first and restored when
 * the route does no better. routeArgs: profileRoute's own (engine, bounds, call, signal, dir, broken, cadExport).
 * Returns whether the route's part was kept.
 */
export async function keepBetterOfRoute({ tryCall, T, result, log, routeArgs }) {
  if (result.seeded) return false
  const check = (await tryCall('reverse_body_check', {}, { quiet: true }))?.json
  if (!(check?.bodies ?? []).some((b) => b.closed && b.solids >= 1)) return false
  const model = compareScore((await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json)?.withinT
  if (!Number.isFinite(model) || model >= MODEL_POOR) return false
  const mark = await markPart({ tryCall, dir: routeArgs.dir, name: 'model-part' })
  if (!mark) return false
  log(`The model's part fits ${model} % of the scan within ±${T} mm: building the built-in route's part to compare`)
  const scratch = { warnings: [] }
  let profile = null
  try {
    try {
      if (await tryCall('reverse_feature_clear', {}, { quiet: true })) profile = await profileRoute({ ...routeArgs, tryCall, log, T, result: scratch })
    } catch (err) {
      if (isGone(err)) throw err
      log(`The built-in route made no part to compare: ${err.message}`)
    }
    const route = profile ? (compareScore((await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json)?.withinT ?? -1) : -1
    if (!(route > model)) {
      if (await backToMark(mark, { tryCall, call: routeArgs.call, log, signal: routeArgs.signal })) {
        log(`The built-in route's part fits ${route < 0 ? 'no better' : `${route} %`}: the model's part is kept`)
        return false
      }
      // Neither the history nor the saved project brought it back: what the route left stands, and is said to.
      log(`The model's part (${model} %) could not be put back: the built-in route's part${route < 0 ? '' : ` (${route} %)`} stands in its place`)
      result.warnings.push(`The AI model's part fitted ${model} % of the scan within ±${T} mm but could not be put back after the built-in route's was built to compare; the route's part${route < 0 ? '' : `, ${route} %,`} is exported in its place.`)
      result.routeKept = { model, route, lost: true }
      if (profile) Object.assign(result, (({ warnings, ...made }) => made)(scratch))
      return true
    }
    const { warnings, ...made } = scratch
    Object.assign(result, made)
    result.warnings.push(...warnings)
    result.routeKept = { model, route }
    log(`The built-in route's part fits ${route} % of the scan within ±${T} mm, the model's ${model} %: the route's part is kept`)
    result.warnings.push(`The AI model's part fitted ${model} % of the scan within ±${T} mm: the built-in route's part, ${route} %, is kept in its place.`)
    return true
  } finally {
    dropMark(mark)
  }
}

/**
 * A place in the session to come back to after a run of changes: a history checkpoint, and the project saved beside it
 * in the job's folder. The engine's undo history holds 64 steps (Banana Scan historyStore LIMIT) and the built-in route
 * or a model's turns make more, so a checkpoint alone was gone by the time it was wanted: on the moulded cap of 1 Dec the
 * model's part (11.7 %) was lost and the route's (2.4 %) exported, the log saying the model's was kept.
 * { checkpoint, file } or null when neither could be made.
 */
export async function markPart({ tryCall, dir, name }) {
  const checkpoint = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  const file = dir ? path.join(dir, `${name}.bananascan`) : null
  const saved = file ? Boolean(await tryCall('project_save', { path: file }, { quiet: true })) : false
  if (checkpoint === undefined && !saved) return null
  return { checkpoint, file: saved ? file : null }
}

/** Back to a mark: by the history while it still reaches, else its saved project opened again. Whether it is back. */
export async function backToMark(mark, { tryCall, call, log = () => {}, signal }) {
  if (mark.checkpoint !== undefined && (await tryCall('history_restore', { checkpoint: mark.checkpoint }, { quiet: true }))) return true
  if (!mark.file || !call) return false
  try {
    await call('session_reset', { discard: true })
    await call('project_load', { path: mark.file, discard: true })
  } catch (err) {
    if (isGone(err)) throw err
    log(`The project saved before could not be opened again: ${err.message}`)
    return false
  }
  // Opened: the part is back, though its features build again — freeform bodies are fitted to the scan anew, minutes
  // each (the moulded cap's took past 5 min, 1 Dec, and the route's part was said to stand while the model's was built).
  try {
    await waitForBodies(call, { log, signal, busyMs: REOPEN_LIMIT_MS })
    log('Put back from the project saved before (the undo history no longer reached that far)')
  } catch (err) {
    if (isGone(err)) throw err
    log(`Put back from the project saved before, its part still building: ${err.message}`)
  }
  return true
}

/** How long a part opened again from its saved project may take to build, ms. */
export const REOPEN_LIMIT_MS = 15 * 60 * 1000

/** A mark's saved project removed once it is no longer wanted. */
export function dropMark(mark) {
  if (mark?.file) fs.rmSync(mark.file, { force: true })
}

/**
 * The built-in route's part as the AI model's start (settings
 * pipeline.seedFromRoute): built in the model's own session before its first
 * turn, its warnings kept apart (they speak of a run with no model), and taken
 * off again where it fits too little of the scan to help. Returns the note the
 * model's opening message carries, '' when there is no part to start from.
 */
export async function seedFromRoute({ tryCall, log, result, T, signal, ...rest }) {
  const mark = await markPart({ tryCall, dir: rest.dir, name: 'before-seed' })
  const scratch = { warnings: [] }
  let profile = null
  try {
    profile = await profileRoute({ ...rest, tryCall, log, T, signal, result: scratch, seed: true })
  } catch (err) {
    if (isGone(err)) throw err
    log(`The built-in route made no part to start the model from: ${err.message}`)
  }
  const score = profile ? compareScore((await tryCall('reverse_body_compare', { tolerance: T, detail: 'score' }, { quiet: true }))?.json) : null
  const within = score?.withinT ?? -1
  if (!profile || profile.beyond || within < SEED_MIN) {
    // Taken off whole: put back by the mark, else cleared, so the model is never told it starts from the scan alone
    // with the route's part still in the tree.
    if (profile && !(mark && (await backToMark(mark, { tryCall, call: rest.call, log, signal })))) await tryCall('reverse_feature_clear', {}, { quiet: true })
    dropMark(mark)
    if (profile) log(`The built-in route's part fits ${within} % of the scan within ±${T} mm: the model starts from the scan alone`)
    return ''
  }
  dropMark(mark)
  const holes = profile.holes?.kept ? (profile.holes.drilled ?? 0) : 0
  const rounds = profile.fillets?.length ?? 0
  result.seeded = { kept: profile.kept, withinT: within, holes, rounds, parameters: profile.dimensions?.parameters?.length ?? 0 }
  // Where to come back to when the model leaves less than it was given (keepBetterOfSeed): not written with the result.
  const seedMark = await markPart({ tryCall, dir: rest.dir, name: 'seed-part' })
  if (seedMark) Object.defineProperty(result.seeded, 'mark', { value: seedMark, enumerable: false })
  log(`The model starts from the built-in route's part: ${profile.kept}, ${within} % of the scan within ±${T} mm`)
  return [
    `The part's tree already holds the app's built-in route's part (no AI model): ${profile.kept}${holes ? `, ${holes} hole${holes === 1 ? '' : 's'} drilled` : ''}${rounds ? `, ${rounds} round${rounds === 1 ? '' : 's'}` : ''}, its sketches dimensioned and its lengths as parameters — ${within} % of the scan within ±${T} mm.`,
    'Start from it: review it against the scan (reverse_body_review), keep what fits, and change or add what it lacks — chamfers, threads, pockets, ribs, draft, features off its sections. Take it off (reverse_feature_clear) only if a fresh start is clearly better.',
  ].join(' ')
}

/**
 * What the app reads off the scan by itself, in a few seconds and at no cost
 * (the built-in route's readings, scanwork.js): the part's extent between the
 * end faces the scanner saw, whether it is turned and about which axis, the
 * levels of a stacked part, the round holes with their axes, sizes and
 * depths, and its overhangs (profile.js overhangs: where it faces down above
 * its floor). Given to the AI model in its opening message (and to the
 * person's own agent in its brief) as measurements to check, not facts. null
 * when the scan's points are not to hand. tol: the run's T for a CAD export,
 * whose levels lie exactly at their heights: two faces further apart than it
 * are two levels however near (axisLevels) — the lock-side scale's ledge
 * 0.45 mm over a step was left out at the 0.5 mm a scan's levels keep apart.
 */
export async function scanFacts({ dir, bounds, signal, tol = null }) {
  const file = dir && path.join(dir, 'scan-points.ply')
  if (!bounds || !file || !fs.existsSync(file)) return null
  const scan = await openScanApart(file, { signal })
  try {
    const ends = await scan.faceExtents(bounds)
    const turn = await scan.turnedAxis()
    const seen = await scan.scanHoles()
    const levels = []
    for (const a of AXES) {
      const { levels: at, slabs } = await scan.axisLevels(a.i, ends[a.i].lo, ends[a.i].hi, { holes: seen, tol })
      if (slabs.length >= 2) levels.push({ axis: a.axis, at: at.slice(1, -1) })
    }
    const holes = seen.slice(0, 24)
    // Down Z, the way the part stands (align_auto); not for a part turned about a level axis, whose lower half all faces
    // down — its revolve's profile has what lies there.
    const over = turn && turn.axis !== 2 ? [] : await scan.overhangs(2, ends[2].lo, { holes: seen })
    // One over most of the part each way across Z is a shell's inside or the part's whole underside: wide, said so, and
    // no review place laid on it (agent.js overhangPlaces) — every one would be.
    for (const o of over) o.wide = [0, 1].every((i) => o.box.max[i] - o.box.min[i] >= 0.8 * (ends[i].hi - ends[i].lo))
    return { ends, turn, levels, holes, overhangs: over }
  } finally {
    scan.close()
  }
}

/**
 * Whether a cut is no outline of the part: along a face, through the scan's own scatter, it falls into hundreds of
 * bits, and the fit of them holds the engine for as long as it likes (473 of them, over seven minutes; a plate with
 * 160 real holes takes 22 s).
 */
export const MAX_CHAINS = 300
export const shattered = (section) => (section?.chains ?? 0) > MAX_CHAINS

/** scanFacts as the lines the AI model reads. */
export function scanFactsNote(f) {
  if (!f) return ''
  const r = (v) => Math.round(v * 100) / 100
  const p = (v) => `[${v.map(r).join(', ')}]`
  const names = ['X', 'Y', 'Z']
  const lines = ['What the app read off the scan by itself (measurements to check, not facts; the guides say how to confirm each):']
  lines.push(`- Extent between the end faces the scanner saw: ${f.ends.map((e, i) => `${names[i]} ${r(e.lo)} to ${r(e.hi)}`).join(', ')} mm.`)
  if (f.turn) {
    const others = [(f.turn.axis + 1) % 3, (f.turn.axis + 2) % 3]
    lines.push(`- Turned: its sides' normals${f.turn.over ? `, averaged over ${r(f.turn.over)} mm,` : ''} run ${Math.round(100 * f.turn.share)} % through one axis along ${names[f.turn.axis]}, at ${names[others[0]]} ${r(f.turn.center[0])}, ${names[others[1]]} ${r(f.turn.center[1])} — a revolve may model it.`)
  }
  for (const l of f.levels) lines.push(`- Stacked across ${l.axis.toUpperCase()}: flat faces at ${l.at.map(r).join(', ')} mm, each slab between two of them an outline of its own.`)
  if (f.holes.length) {
    lines.push(`- Round holes (wall seen at least two-thirds of the way round), largest wall first:`)
    for (const h of f.holes) {
      const depth = Math.hypot(h.end[0] - h.start[0], h.end[1] - h.start[1], h.end[2] - h.start[2])
      lines.push(`  - Ø${r(2 * h.radius)} mm, axis ${p(h.dir)}, wall from ${p(h.start)} to ${p(h.end)} (${r(depth)} mm), rms ${r(h.rms)}`)
    }
  }
  const pats = holePatterns(f.holes)
  if (pats.length) lines.push(`- Holes in a pattern: ${pats.map(patternWords).join('; ')} — one hole and a pattern feature model them, its count and spacing as numbers.`)
  if (f.overhangs?.length) lines.push(overhangsNote(f.overhangs))
  if (lines.length === 2 && !f.holes.length && !f.turn && !f.levels.length) lines.push('- No turned axis, levels or round holes found.')
  return lines.join('\n')
}

/** The scan's overhangs (scanFacts) as lines of the brief: each one, then how to build and check them. */
export function overhangsNote(list) {
  return [
    `- Overhangs — the scan facing down above its floor, ${list.length === 1 ? 'one place' : `${list.length} places`}, largest first:`,
    ...list.map((o) => `  - ${overhangWords(o)}`),
    '  Seen from above the part covers these places, lower down it does not: an outline drawn at one height and extruded from the floor fills them or runs a straight wall through them, and the review shows them only as a missing or excess patch. Before building the wall there, cut a section square to it through the place (section_cut, section_render) and read its profile; build it so — its own slab or a cut from below for a ledge, the profile drawn into the wall\'s sketch and extruded or swept along the wall for a lip over a cove — and check it with the same section afterwards.',
  ].join('\n')
}

/** Under this share within ±T the built-in route's part is no start for the model: it would mislead more than help. */
export const SEED_MIN = 50

function openingMessage({ job, result, qa, inspect, align, bounds, tol, maxSteps, seedNote = '', factsNote = '', photos = [] }) {
  const lines = [
    `Part: ${job.name}`,
    `Scan file: ${result.scanFile} (opened; ${result.scan?.triangles ?? '?'} triangles, size ${result.scan?.size ?? '?'} mm)`,
    job.description ? `The user's description of the part (trust it over defaults): ${job.description}` : 'The user gave no description of the part.',
    job.tolerance ? `The user's tolerance T: ±${job.tolerance} mm.` : `No tolerance given: choose T as the guide says. The pipeline's own estimate was ±${tol.T} mm (${tol.why}). Your T may be looser, but the app judges the part at it only up to ±${looserCap(tol.T)} mm (${LOOSER_FACTOR}× that), and only when the part's STL comes out watertight; else at ±${tol.T} mm.`,
    `Budget: about ${maxSteps} turns.`,
    'Faces within ±0.5° of square, parallel or 30, 45 or 60° to the part’s axes or to each other are meant so (an engineer’s bar): hold them so in the sketches (reverse.sketch.candidates; accept horizontal, vertical, parallel, perpendicular and angle). After you finish, the app snaps any left within ±0.5°, where the part still fits the scan.',
    '',
    result.cloud ? (result.cloud.wrap?.closed ? `This scan came as a point cloud (${result.cloud.points} points) ${result.cloud.wrap.open > 0 ? `with a side never scanned (about ${result.cloud.wrap.open} mm²); it was meshed by its normals and left open there: that side is inferred, modelled from the part's form.` : `and was meshed by its normals into one closed skin, ${result.cloud.wrap.inferred} mm² drawn across gaps between its points.`}` : `This scan came as a point cloud (${result.cloud.points} points); it was wrapped into one closed skin, gaps under ${result.cloud.wrap?.gap} mm bridged — so narrow grooves and the insides of tight bends may be filled over: treat them as uncertain.`) : '',
    'Repairs already done on the mesh:',
    result.prep.length ? result.prep.map((p) => `- ${p.step}${p.note ? ` (${p.note})` : ''}`).join('\n') : '- none',
    '',
    `Scan bounds after align_auto: ${JSON.stringify(bounds)}`,
    hintFacts(result.hints),
    brokenBrief(job.broken, photos),
    `align_auto note: ${result.align?.note ?? align?.note ?? ''}`,
    '',
    `scan_qa: ${JSON.stringify(qa).slice(0, 5000)}`,
    '',
    `mesh_inspect: ${JSON.stringify(inspect).slice(0, 2500)}`,
    '',
    ...(factsNote ? [factsNote, ''] : []),
    ...(seedNote ? [seedNote, ''] : []),
    'Start by reading the guides.',
  ]
  return lines.join('\n')
}

/** A turned profile fitted again in finer pieces, each tried in turn (the engine's sketch fit: detail 0–1, 0.5 by default; tolerance, mm). */
const TURNED_FINER = (T) => [{ detail: 0.75 }, { detail: 1, tolerance: Number((T / 2).toFixed(4)) }]
/** A finer turned profile is kept where the part fits the scan this much better, points of %. */
const TURNED_FINER_GAIN = 0.3
const finerWords = (f) => [`detail ${f.detail}`, ...(f.tolerance ? [`within ${f.tolerance} mm`] : [])].join(', ')

/**
 * The deterministic route: a profile fitted on a mid-section across each
 * axis (tangent arcs and squared lines accepted within 2 σ), extruded over
 * the part's span, and — for a turned part — half its profile revolved about
 * its axis; a stacked part read level by level, each slab between two of
 * its flat faces extruded from its own outline (AUDIT Q5); each profile's
 * faces snapped square, parallel or to a standard angle within ±0.5° (AUDIT
 * Q1); the best of these, or of them combined, kept. It reproduced an
 * extruded sheet-metal channel within ±0.2 mm. Then the rounds the scan shows
 * on the remaining sharp edges, read and added at their nominal radii.
 */
export async function profileRoute(args) {
  if (!args.bounds) throw new Error('No scan bounds to build from.')
  // The scan's points read once, and every reading of them made, in a worker of
  // their own (scanwork.js): on the service's thread the readings below held
  // every request back for seconds (AUDIT O11). The same code, the same results.
  const file = args.dir && fs.existsSync(path.join(args.dir, 'scan-points.ply')) ? path.join(args.dir, 'scan-points.ply') : null
  const scan = await openScanApart(file, { signal: args.signal })
  try {
    return await profileRouteOn(scan, args)
  } finally {
    scan.close()
  }
}

/** A bent bar is looked for where the profiles fit less of the scan than this, %: past it there is nothing of one to gain. */
const BARS_BELOW = 98
/** A gear read at its rim alone and fitting worse than this, the profile passed over for it is tried too, %. */
const RIM_GEAR_BELOW = 95

/**
 * The solids a comparison refused a body for being several of, as the engine lists them ("Body x made 2 bodies — give 2
 * for all its pieces in a boolean, or one of: 2 (Solid 1), 2.0009765625 (Solid 2)."): their ids, or null.
 */
export function solidsInRefusal(message) {
  const m = /\b(?:made|is) \d+ bodies\b[\s\S]*?one of: ([\s\S]*)$/.exec(String(message ?? ''))
  if (!m) return null
  const ids = [...m[1].matchAll(/(?:^|, )(-?\d+(?:\.\d+)?) \(/g)].map((x) => Number(x[1]))
  return ids.length > 1 ? ids : null
}

/**
 * A candidate body read against the scan: its share within ±T and its RMS, from the comparison alone. A body of several
 * solids (a profile the holes cut in two), which the comparison refuses by its name, is read with its pieces together.
 * A refusal is the candidate's, not the part's: logged, kept out of the part's warnings (AUDIT-2026-11-30 V10).
 */
export async function scoreBody(tryCall, body, T, { sharp = 0 } = {}) {
  let pieces = null
  const ask = (bodies) => tryCall('reverse_body_compare', { tolerance: T, bodies, detail: 'score' }, { quiet: true, refused: (e) => (pieces = solidsInRefusal(e?.message)) })
  let got = await ask([body])
  const several = !got && pieces ? pieces.length : 0
  if (several) got = await ask(pieces)
  const score = compareScore(got?.json)
  const missed = missedFeatures(got?.json, T, { sharp })
  return score ? { ...score, ...(missed ? { missed } : {}), ...(several ? { several } : {}) } : { withinT: -1, rms: Infinity }
}

async function profileRouteOn(scan, { bounds, T, call, tryCall, log, result, signal, dir, broken = null, cadExport = false, seed = false }) {
  // How long one outline's fit may take, on an engine that keeps the time (outlinefit.js).
  const limitS = await fitLimitOf(tryCall)
  // How far the part runs along each axis: from the end faces the scanner saw (profile.js), not the extremes of its noise.
  const ends = await scan.faceExtents(bounds)
  // The sides no scan shows as a face, for the scan advice (scanadvice.js).
  result.unseen = unseenSides(ends)
  // A side the scanner did not see leaves a section open, and an open chain
  // makes no region: its ends bridged across a gap and closed along the
  // scan's extent, on the side the scan's normals put the part (profile.js).
  const closeSketch = async (name, boxOf, opts = {}) => {
    const listed = (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json
    if (!listed?.open?.length || !listed.frame) return listed
    const samples = await scan.sketchSamples(listed.frame, { minU: opts.only ? 0 : -Infinity })
    // A half profile to revolve: the closing that makes up the least surface, where the plain one would make up a wall (turnedclose.js, CLEANUP.md K80).
    const c = (opts.only ? closeTurned : closeOpenChains)(listed.sketch?.entities, boxOf(listed.frame), { ...opts, samples })
    if (!c.closed && !c.bridged) return listed
    const edit = { sketch: name, detail: 'none' }
    if (c.drop.length) edit.remove = { pieces: c.drop }
    if (Object.keys(c.set).length) edit.set = c.set
    if (c.add.length) edit.add = { entities: c.add }
    if (!(await tryCall('reverse_sketch_edit', edit, { quiet: true }))) return listed
    const said = [c.closed ? 'closed along the scan where a side was not scanned' : '', c.bridged ? `${c.bridged} gap${c.bridged === 1 ? '' : 's'} in the scan bridged` : '']
    if (c.other) said.push(closingWords(c.other))
    log(`${name}: ${said.filter(Boolean).join('; ')}`)
    return (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json ?? listed
  }
  // The scan's extent, end face to end face, on a sketch's plane.
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const extentOn = (frame) => {
    const uv = []
    for (const x of [ends[0].lo, ends[0].hi]) for (const y of [ends[1].lo, ends[1].hi]) for (const z of [ends[2].lo, ends[2].hi]) {
      const d = [x - frame.origin[0], y - frame.origin[1], z - frame.origin[2]]
      uv.push([dot(d, frame.basisU), dot(d, frame.basisV)])
    }
    return { min: [Math.min(...uv.map((p) => p[0])), Math.min(...uv.map((p) => p[1]))], max: [Math.max(...uv.map((p) => p[0])), Math.max(...uv.map((p) => p[1]))] }
  }
  // A body read against the scan: its share within ±T and its RMS, from the comparison alone (profile.js) —
  // a full review adds a volume comparison of a minute or two on a large scan, kept for the part as finished. A body of
  // several solids read with its pieces together; a refusal kept out of the part's warnings (scoreBody). Such a body is
  // noted: kept alone, it would be a part of several solids, so it comes after every candidate of one.
  const severalSolids = new Set()
  const scoreOf = async (body, opts) => {
    const r = await scoreBody(tryCall, body, T, opts)
    if (r.several) severalSolids.add(body)
    else severalSolids.delete(body)
    return r
  }
  // A CAD export's cut lies exactly on its facets: left to the chain's own scatter (nil), the fit's tolerance would take
  // a round's facets for lines or not, as the cut happens to cross the mesh — the fulcrum's slab, cut a millimetre apart,
  // came out in 23 pieces or 189, or crossing itself. A third of T: every round an arc, every piece well within T. A
  // slab whose outline so fitted makes no face (a round peg in two arcs, their centres 0.02 mm apart: the M12's) is
  // fitted again plain.
  const FIT_PLAIN = { chains: 'all', closeGaps: 0.5, accept: { sigmas: 2, kinds: ['tangent', 'horizontal', 'vertical'] } }
  const FIT = { ...FIT_PLAIN, ...(cadExport ? { tolerance: Math.round((T / 3) * 1000) / 1000 } : {}) }
  // Each profile's faces snapped to the part's axes, square, parallel or at a
  // standard angle to each other, within ±0.5°, before anything is built on
  // it — each snap kept while the outline stays within T of where the scan
  // put it (snap.js, AUDIT Q1). Snapped later, on the part as kept, an edit
  // can change which of a sketch's regions an extrude keeps, and a stacked
  // part's slabs come apart.
  const snapsBy = new Map()
  const snap = async (name) => {
    const r = await snapSketch({ sketch: name, T, tryCall })
    snapsBy.set(name, r)
    return r
  }
  // A sketch fitted to every chain of a section, closed where a side was not scanned, snapped; its listing after.
  const fitProfile = async (name, secId, opts = {}) => {
    // A fit whose chain crosses itself is refused accept: fitted again without it, as fitted, unless the caller tries another cut first.
    const { made, late } = await fitOutline({ tryCall, feature: { kind: 'sketch', name, plane: { kind: 'section', id: secId } }, fit: opts.chains ? { chains: opts.chains, accept: FIT.accept, ...(FIT.tolerance && !opts.plain ? { tolerance: FIT.tolerance } : {}) } : opts.plain ? FIT_PLAIN : FIT, limitS: limitS && opts.limitS ? Math.min(limitS, opts.limitS) : limitS, strict: opts.strict, quiet: opts.quiet })
    if (late) opts.late?.()
    if (!made) return null
    await closeSketch(name, extentOn)
    await snap(name)
    return (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json ?? null
  }
  // The features each body was made of, to take off those not kept.
  const madeOf = new Map()
  const takeOff = async (names) => {
    for (const feature of [...names].reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
  }
  const tried = []
  // Each profile's section, to fit it again with its corners left sharp (below).
  const sectionOf = new Map()
  // A gear is turned about its own axis: its hub and web, its teeth put on after (gears.js).
  let gearsRead = signal?.aborted ? null : await readGears({ tryCall, T, spans: Object.fromEntries(AXES.map((a) => [a.axis, [ends[a.i].lo, ends[a.i].hi]])), log })
  // A spline likewise (splines.js), where there is no gear.
  const splineRead = gearsRead?.splines?.length ? gearsRead : null
  if (gearsRead?.notInvolute?.length) result.gearsLeft = gearsRead.notInvolute.map((g) => ({ teeth: g.teeth, from: g.from, to: g.to, flankRms: g.flankRms }))
  // A turned part — its sides' normals all running through one axis — is a
  // revolve: half its profile, on the side of the axis that shows it best
  // (a cross hole or a flat on the other), closed along the axis, turned.
  const buildTurned = async (perhaps = undefined) => {
    const toothed = gearsRead?.gears.length ? gearsRead : splineRead
    const turn = signal?.aborted ? null : toothed ? gearTurn({ axis: toothed.axis, gears: toothed.splines ?? toothed.gears }) : await scan.turnedAxis(perhaps)
    if (!turn) return 'none'
    const { lo, hi } = ends[turn.axis]
    const at = (h) => {
      const p = [0, 0, 0]
      p[turn.axis] = h
      p[(turn.axis + 1) % 3] = turn.center[0]
      p[(turn.axis + 2) % 3] = turn.center[1]
      return p.map((v) => Number(v.toFixed(4)))
    }
    const { angles, radius } = await scan.profileAngle(turn, lo, hi, gearsRead?.rim ? { fullest: true } : {})
    const p0 = (await tryCall('element_construct', { kind: 'point', method: 'point-coords', params: at(lo), name: 'Turned axis start' }, { quiet: true }))?.json?.element?.id
    const p1 = (await tryCall('element_construct', { kind: 'point', method: 'point-coords', params: at(hi), name: 'Turned axis end' }, { quiet: true }))?.json?.element?.id
    const axisId = p0 && p1 ? (await tryCall('element_construct', { kind: 'line', method: 'line-two-points', refs: [p0, p1], name: 'Turned axis' }, { quiet: true }))?.json?.element?.id : null
    const sketch = 'Sketch turned'
    let made = null
    let body = null
    let late = false
    let fitUsed = null
    // The best angle first; the next where its fit will not close into a region (the scan's noise along an unseen end can cross itself).
    for (const angleDeg of axisId ? angles : []) {
      const plane = { kind: 'radial', axis: { kind: 'element', id: axisId }, angleDeg: Number(angleDeg.toFixed(1)) }
      const frame = (await tryCall('reverse_plane_describe', { plane }, { quiet: true }))?.json
      if (!frame?.basisV) break
      // On the sketch: u out from the axis, v along it; the half section on the u side only.
      const v = (h) => dot([at(h)[0] - frame.origin[0], at(h)[1] - frame.origin[1], at(h)[2] - frame.origin[2]], frame.basisV)
      const half = { min: [0, Math.min(v(lo), v(hi))], max: [radius, Math.max(v(lo), v(hi))] }
      const pad = 0.02 * (half.max[1] - half.min[1])
      if (made) await tryCall('reverse_feature_remove', { feature: sketch, detail: 'none' }, { quiet: true })
      const within = { min: [0, half.min[1] - pad], max: [radius + pad, half.max[1] + pad] }
      made = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: sketch, plane, sketch: { fit: limited({ ...FIT, within }, limitS) } }, detail: 'none' }, { quiet: true, refused: (e) => { late = isLate(e) } })
      if (late) log(`Turned: half its profile was not fitted in time`)
      const listed = made ? await closeSketch(sketch, () => half, { only: 'longest' }) : null
      if (listed?.regions?.length) {
        await snap(sketch)
        body = await tryCall('reverse_feature_add', { feature: { kind: 'revolve', name: 'Body turned', sketchId: sketch, regions: 'largest', axis: { kind: 'element', id: axisId }, op: 'new' }, detail: 'none' })
      }
      if (body) fitUsed = { plane, within, half }
      if (body || late) break
    }
    if (body) {
      let { withinT: score, rms, missed } = await scoreOf('Body turned')
      // A turned profile's grooves and small rounds: the profile fitted again in finer pieces, kept where the part fits the scan better.
      // The engine's default cut takes a groove with its rounds for one wide arc (the Artec gear's hub, 0.66 mm off its section at most).
      for (const finer of signal?.aborted || late || !fitUsed ? [] : TURNED_FINER(T)) {
        const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
        if (!mark) break
        const snapsWere = snapsBy.get(sketch)
        await tryCall('reverse_feature_remove', { feature: 'Body turned', detail: 'none' }, { quiet: true })
        await tryCall('reverse_feature_remove', { feature: sketch, detail: 'none' }, { quiet: true })
        const again = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: sketch, plane: fitUsed.plane, sketch: { fit: limited({ ...FIT, ...finer, within: fitUsed.within }, limitS) } }, detail: 'none' }, { quiet: true })
        const listed = again ? await closeSketch(sketch, () => fitUsed.half, { only: 'longest' }) : null
        let turned = null
        if (listed?.regions?.length) {
          await snap(sketch)
          turned = await tryCall('reverse_feature_add', { feature: { kind: 'revolve', name: 'Body turned', sketchId: sketch, regions: 'largest', axis: { kind: 'element', id: axisId }, op: 'new' }, detail: 'none' }, { quiet: true })
        }
        const now = turned ? await scoreOf('Body turned') : { withinT: -1 }
        if (now.withinT >= score + TURNED_FINER_GAIN) {
          log(`Turned: its profile fitted in finer pieces (${finerWords(finer)}): ${now.withinT}% within ±${T} mm, against ${score}%`)
          score = now.withinT
          rms = now.rms
          missed = now.missed
        } else {
          await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
          snapsBy.set(sketch, snapsWere)
        }
      }
      log(`Turned about ${AXES[turn.axis].axis.toUpperCase()} (${turn.share === null ? `its ${splineRead ? "splines'" : "gear's"} axis` : `its sides' normals${turn.over ? `, averaged over ${Number(turn.over.toFixed(2))} mm,` : ''} ${Math.round(100 * turn.share)} % through one axis`}), half its profile revolved: ${score}% of the scan within ±${T} mm`)
      tried.push({ axis: 'turned', withinT: score, span: hi - lo, revolve: true, rms, ...(missed ? { missed } : {}) })
      for (const element of [p0, p1, axisId]) await tryCall('element_set_visible', { element, visible: false }, { quiet: true })
    } else {
      if (made) await tryCall('reverse_feature_remove', { feature: sketch, detail: 'none' }, { quiet: true })
      if (p0) await tryCall('element_remove', { element: p0 }, { quiet: true })
      if (p1) await tryCall('element_remove', { element: p1 }, { quiet: true })
      log(`Turned, by its ${turn.share === null ? 'gear' : 'sides'}, but its profile could not be revolved: left to the extruded profiles`)
    }
  }
  // With its teeth a gear, a part is turned and its gear put on: the outline
  // across the gear's axis and the levels of every axis, all through teeth,
  // take minutes to fit and draw nothing the gear does not, so they are tried
  // only where it did not come out turned.
  let turnedBuilt = false
  if (gearsRead?.gears.length) {
    turnedBuilt = true
    await buildTurned()
  }
  const gearTurned = () => Boolean(gearsRead?.gears.length) && tried.some((t) => t.axis === 'turned')
  // Its teeth put on at once: where the part then fits, no profile is tried, for each would be minutes of outline through
  // the teeth; where it does not, it is one candidate beside them.
  let gearsMade = null
  if (splineRead && !signal?.aborted) {
    turnedBuilt = true
    await buildTurned()
    const host = tried.find((t) => t.axis === 'turned')
    if (host) {
      const i = 'xyz'.indexOf(splineRead.axis)
      const levels = scan.read ? (await scan.axisLevels(i, ends[i].lo, ends[i].hi)).levels : []
      const splines = []
      for (const gear of splineRead.splines) splines.push(await gearFaces({ tryCall, gear, levels }))
      const put = await splinesOnto({ tryCall, body: 'Body turned', read: { axis: splineRead.axis, splines }, T, withinT: host.withinT, score: async () => (await scoreOf('Body turned')).withinT, log })
      if (put.made.length) {
        host.withinT = put.withinT
        madeOf.set('turned', [...(madeOf.get('turned') ?? ['Sketch turned', 'Body turned']), ...put.made.flatMap((m) => m.features)])
        gearsMade = { axis: splineRead.axis, host: 'turned', made: put.made, splines: true }
      }
    }
  }
  const splineFits = () => Boolean(gearsMade) && tried.some((t) => t.axis === 'turned' && t.withinT >= SPLINE_FITS)
  // The scan's round holes, read once: their walls are no level, and a slab is cut clear of them where it can be; those
  // no outline can make — leaning, or shut inside the slab — are left solid in it (holeregions.js). They are drilled
  // after (scanholes.js).
  let holesRead = null
  const scanHolesOnce = async () => (holesRead ??= await scan.scanHoles())
  // One profile: the part's section halfway from lo to hi across an axis, extruded between them, under a key of its own.
  const buildSingle = async (a, lo, hi, key = a.axis) => {
    const mid = (lo + hi) / 2
    const span = hi - lo
    const sec = await tryCall('section_cut', { across: a.plane, offset: mid, name: `Profile ${key}` })
    const secId = sec?.json?.section?.id
    if (!secId) return
    if (shattered(sec.json.section)) {
      log(`Profile across ${a.axis.toUpperCase()}${key === a.axis ? '' : ' of the base'}: left out, the cut runs along the scan's own scatter (${sec.json.section.chains} outlines)`)
      return
    }
    // Every chain of the section: its outlines and the holes in them.
    const listed = await fitProfile(`Sketch ${key}`, secId, { late: () => log(`Profile across ${a.axis.toUpperCase()}${key === a.axis ? '' : ' of the base'}: left out, its outline was not fitted in time (${sec.json.section.chains ?? '?'} outlines)`) })
    if (!listed) return
    // The solid regions only: a hole's own region left unpicked stays a hole.
    const solid = solidRegions(listed?.regions)
    solid.push(...drilledAfter({ regions: listed.regions, solid, frame: listed.frame, i: a.i, lo, hi, holes: scan.read ? await scanHolesOnce() : null }))
    const holes = (listed?.regions ?? []).length - solid.length
    const ex = await tryCall('reverse_feature_add', {
      feature: { kind: 'extrude', name: `Body ${key}`, sketchId: `Sketch ${key}`, regions: solid.length ? solid : 'all', extent: { kind: 'symmetric', total: span }, op: 'new' },
      detail: 'none',
    })
    if (ex && holes > 0) log(`Profile across ${a.axis.toUpperCase()}${key === a.axis ? '' : ' of the base'}: ${solid.length} outline${solid.length === 1 ? '' : 's'}, ${holes} hole${holes === 1 ? '' : 's'}`)
    if (!ex) {
      await tryCall('reverse_feature_remove', { feature: `Sketch ${key}`, detail: 'none' })
      return
    }
    madeOf.set(key, [`Sketch ${key}`, `Body ${key}`])
    sectionOf.set(key, secId)
    const { withinT: score, rms } = await scoreOf(`Body ${key}`)
    log(`Profile across ${a.axis.toUpperCase()}${key === a.axis ? '' : ' of the base'}: ${score}% of the scan within ±${T} mm`)
    tried.push({ axis: key, withinT: score, span, rms })
  }
  // The names of the makings' rounds, one set for all: the engine refuses a feature under a name the tree has.
  const roundNames = new Set()
  // A moulded cover: its outside as a solid, hollowed to its wall, its ribs put in (moulded.js); one more candidate, and
  // the only one where it fits this well: no profile makes an inside.
  let moulded = null
  if (scan.read && dir && !gearsRead?.gears.length && !splineFits() && !signal?.aborted) {
    let faces = null
    let roundFaces = []
    let own = null
    try {
      const read = JSON.parse(fs.readFileSync(path.join(dir, 'regions.json'), 'utf8'))
      faces = read.faces
      roundFaces = read.rounds ?? []
      own = read.own ?? null
    } catch {
      // No faces read: nothing to tell a moulded part by.
    }
    const walls = faces ? await scan.roundWalls(ends) : []
    const shellOf = (planes, rounds) => readShell(planes, ends, [...rounds.filter((c) => !walls.some((w) => w.side === c.side && Math.abs(w.radius - c.radius) < 1)), ...walls])
    let shell = faces ? shellOf(faces, roundFaces) : null
    // Regions corrected by hand (handfaces.js): where another part is read off them, what would have been is told.
    if (own) {
      const otherwise = readOtherwise(shell, shellOf(own.faces, own.rounds))
      if (otherwise) log(otherwise)
    }
    if (shell?.ribs.length || shell?.bosses?.length) shell = await settleRibs(shell, scan.sketchSamples)
    const made = shell ? await buildShell({ shell, ends, faces, tryCall, fitProfile, log, name: 'Body shell' }) : null
    if (made) {
      let { withinT: score, rms } = await scoreOf(made.body)
      log(`Moulded: ${shellWords(shell)}${made.roof === 'freeform' ? ', a freeform roof' : ''}: ${score}% of the scan within ±${T} mm`)
      // What stands on its roof, joined to it (leaningsolid.js).
      const standing = made.roofAt === undefined || signal?.aborted ? null : await standOnRoof({ tryCall, scan, i: shell.i, roofAt: made.roofAt, endAt: shell.open < 0 ? ends[shell.i].hi : ends[shell.i].lo, holes: await scanHolesOnce(), fitProfile, body: made.body, taken: new Set(made.features), withinT: score, score: async () => (await scoreOf(made.body)).withinT, log })
      if (standing) {
        log(`Moulded: with ${standing.items.length} outline${standing.items.length === 1 ? '' : 's'} standing on its roof: ${standing.withinT}% of the scan within ±${T} mm`)
        made.features.push(...standing.features)
        made.rounds.push(...standing.rounds)
        ;({ withinT: score, rms } = await scoreOf(made.body))
      }
      for (const n of made.features) roundNames.add(n)
      moulded = { ...made, standing, shell, key: 'shell', gain: MOULDED_GAIN, words: shellWords(shell) }
      madeOf.set('shell', made.features)
      tried.push({ axis: 'shell', withinT: score, rms, rounds: made.rounds })
    }
    // Or of several hollow boxes, none of them the part's outline (mouldedboxes.js).
    const boxes = made || !faces || signal?.aborted ? null : readBoxes(faces, ends)
    const hollow = boxes ? await buildBoxes({ boxes, tryCall, log, name: 'Body boxes' }) : null
    if (hollow) {
      const { withinT: score, rms } = await scoreOf(hollow.body)
      log(`Moulded: ${boxesWords(boxes)}: ${score}% of the scan within ±${T} mm`)
      // Kept where it fits as well: a few dozen faces, hollow, against a stack of slabs.
      moulded = { ...hollow, boxes, key: 'boxes', gain: 0, words: boxesWords(boxes) }
      madeOf.set('boxes', hollow.features)
      tried.push({ axis: 'boxes', withinT: score, rms, rounds: hollow.rounds })
    }
  }
  // A solid moulded or cast part, its walls leaning: its outlines cut clear of its rounds, drafted, its edges rounded last
  // (leaningsolid.js). One more candidate, and the only one where it fits this well: its wall, draft and rounds are
  // numbers of their own, which a profile through it draws into one outline. A turned part is left to its revolve, where that fits.
  let leaning = null
  // Its holes are drilled after the choice: what it fits with them, and its rival too, is what is weighed.
  const withHoles = async (body, fit) => (signal?.aborted ? fit : fitWithHoles({ holes: await scanHolesOnce(), body, T, ...fit, tryCall }))
  const outlined = scan.read && dir && !gearsRead?.gears.length && !splineFits() && !tried.some((t) => t.axis === 'shell' && t.withinT >= MOULDED_FITS) && !signal?.aborted
  // Its revolve first, then: its diameters and lengths are what a turned part is drawn by.
  let turnedRead
  if (outlined && !turnedBuilt) {
    turnedBuilt = true
    turnedRead = await buildTurned()
  }
  if (outlined && !isTurned(tried)) {
    leaning = await buildLeaning({ tryCall, scan, ends, bounds, holes: await scanHolesOnce(), fitProfile, body: 'Body moulded', taken: roundNames, score: async () => (await scoreOf('Body moulded')).withinT, best: Math.max(0, ...tried.map((t) => t.withinT)), log })
    if (leaning) {
      const { withinT: score, rms, missed } = await scoreOf(leaning.body, { sharp: leaning.sharp })
      const whole = await withHoles(leaning.body, { withinT: score, rms, missed, sharp: leaning.sharp })
      leaning.whole = whole
      log(`${leaning.items.some((o) => o.drafts.length) ? 'Moulded solid' : 'Solid by its outlines'}, ${leaning.words}: ${score}% of the scan within ±${T} mm${whole.withinT > score ? `, ${whole.withinT}% with its holes drilled` : ''}`)
      if (whole.withinT >= LEANING_LEAST) {
        madeOf.set('moulded', leaning.features)
        tried.push({ axis: 'moulded', withinT: score, rms, rounds: leaning.rounds })
      } else {
        await takeOff(leaning.features)
        leaning = null
      }
    }
  }
  const shellFits = () => tried.some((t) => (t.axis === 'shell' && t.withinT >= MOULDED_FITS) || (t.axis === 'moulded' && leaning && standsAlone(leaning.whole)))
  for (const a of AXES) {
    if (shellFits() || splineFits()) break
    if (gearTurned() && a.axis === gearsRead.axis) continue
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    await buildSingle(a, ends[a.i].lo, ends[a.i].hi)
  }

  // A part made of slabs — a plate on a lower plinth, pegs standing on it —
  // has an outline of its own at each level, which a section through the
  // middle misses: the levels read off the scan's flat faces across each
  // axis (profile.js axisLevels), each slab's outline fitted at its middle
  // and extruded between its levels, the slabs joined (AUDIT Q5).
  // stand: pieces left out of every slab, made freeform after (freeform.js).
  const buildLevels = async (a, lo, hi, key = `${a.axis} levels`, stand = null) => {
    const holes = await scanHolesOnce()
    const { levels, slabs } = await scan.axisLevels(a.i, lo, hi, { holes, tol: cadExport ? T : null }, stand)
    if (slabs.length < 2) return
    const pre = key.replace(/ levels$/, '')
    const body = `Body ${key}`
    const made = []
    const built = []
    let late = 0
    for (const [k, slab] of slabs.entries()) {
      if (late >= LATE_MOST) break
      if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
      const sketch = `Sketch ${pre} level ${k + 1}`
      // Cut at the slab's middle; where the fit there crosses itself (a cut
      // grazing a round or a step), a little off it, and only then fitted as it comes.
      // A CAD export's slab cut off a slope where its middle is on one (a chamfer reaching past it): the outline its upright walls draw.
      const lean = cadExport ? await scan.leanBins(a.i, slab.lo, slab.hi, {}, stand) : null
      const cuts = slabCuts(slab, holes, a.i, { lean, margin: T })
      if (lean && cuts[0] !== slabCuts(slab, holes, a.i)[0]) log(`Levels across ${a.axis.toUpperCase()}${pre === a.axis ? '' : ' of the base'}: slab ${k + 1} cut at ${Math.round((slab.lo + cuts[0] * (slab.hi - slab.lo)) * 100) / 100} mm, off a slope across its middle`)
      let listed = null
      let fittedOn = null
      for (const [i, at] of cuts.entries()) {
        const sec = (await tryCall('section_cut', { across: a.plane, offset: slab.lo + at * (slab.hi - slab.lo), name: `Level ${pre} ${k + 1}${i ? ` (${i + 1})` : ''}` }, { quiet: true }))?.json?.section
        if (shattered(sec)) {
          if (i === 3) log(`Levels across ${a.axis.toUpperCase()}${pre === a.axis ? '' : ' of the base'}: slab ${k + 1} left out, the cut runs along the scan's own scatter (${sec.chains} outlines)`)
          continue
        }
        const was = late
        listed = sec?.id ? await fitProfile(sketch, sec.id, { quiet: true, strict: i < 3, late: () => late++ }) : null
        if (listed) fittedOn = { id: sec.id, strict: i < 3 }
        if (late > was) log(`Levels across ${a.axis.toUpperCase()}${pre === a.axis ? '' : ' of the base'}: slab ${k + 1} left out, its outline was not fitted in time (${sec.chains ?? '?'} outlines)`)
        if (listed || late > was) break
      }
      if (!listed) continue
      const name = `Body ${pre} level ${k + 1}`
      // Slivers a fit leaves where it crosses itself, under 2 mm², are no part of the slab: fused, they wreck the join.
      // No share of the largest: a slab's small region is a column under a plate as often as a speck — the M12's
      // connector, 25 mm² beside 2,831 mm², left out cut the connector off the part, a solid of its own.
      const inside = stand ? inPiece(stand) : null
      const extrudeSlab = async () => {
        const of = listed.frame
        const solid = solidRegions(inside && of ? (listed.regions ?? []).filter((r) => !inside([0, 1, 2].map((k) => (k === a.i ? slab.mid : of.origin[k] + r.inside[0] * of.basisU[k] + r.inside[1] * of.basisV[k])))) : listed.regions, { minArea: 2, minShare: 0 })
        solid.push(...drilledAfter({ regions: listed.regions, solid, frame: of, i: a.i, lo: slab.lo, hi: slab.hi, holes }))
        if (inside && !solid.length) {
          await takeOff([sketch])
          return { left: true }
        }
        // Each slab a body of its own (a slab of two bosses is two solids), joined below in one boolean.
        // From the slab's lower level to its upper, wherever between them it was cut (profile.js slabExtent).
        const o = listed.frame ? listed.frame.origin[a.i] : slab.mid
        const sg = Math.sign(listed.frame?.normal?.[a.i] ?? 1) || 1
        const extent = slabExtent({ lo: slab.lo, hi: slab.hi, o, sg })
        // The regions by a point inside each: the sketch dimensioned later takes the same ones again.
        const regions = solid.length ? regionPicks(listed.regions, solid) : 'all'
        const ex = listed.regions?.length ? await tryCall('reverse_feature_add', { feature: { kind: 'extrude', name, sketchId: sketch, regions, extent, op: 'new' }, detail: 'none' }, { quiet: true }) : null
        if (!ex || (ex.json?.status ?? 'ok') !== 'ok' || !Number.isFinite(ex.json?.id)) {
          await takeOff([sketch, ...(ex ? [name] : [])])
          return null
        }
        return { id: ex.json.id, o, sg }
      }
      let ex = await extrudeSlab()
      // A CAD export's outline fitted to a third of T that makes no face: fitted again plain, at the same cut.
      if (!ex && FIT.tolerance && fittedOn) {
        listed = await fitProfile(sketch, fittedOn.id, { quiet: true, strict: fittedOn.strict, plain: true })
        ex = listed ? await extrudeSlab() : null
        if (ex) log(`Levels across ${a.axis.toUpperCase()}${pre === a.axis ? '' : ' of the base'}: slab ${k + 1}: its outline fitted to a third of ±${T} mm made no face, so it was fitted again as before`)
      }
      if (!ex || ex.left) continue
      const { o, sg } = ex
      made.push(sketch, name)
      built.push({ feature: name, id: ex.id, sketch, level: k + 1, value: slab.hi - slab.lo, lo: slab.lo, hi: slab.hi, o, sg })
    }
    if (late >= LATE_MOST) {
      log(`Levels across ${a.axis.toUpperCase()}${pre === a.axis ? '' : ' of the base'}: given up, ${late} outlines were not fitted in time`)
      await takeOff(made)
      return
    }
    // By the extrudes' ids: each slab with all its solids.
    const joined = built.length >= 2 ? await tryCall('reverse_feature_add', { feature: { kind: 'boolean', name: body, op: 'join', body: built[0].id, tool: built.slice(1).map((x) => x.id) }, detail: 'none' }, { quiet: true }) : null
    if (!joined || (joined.json?.status ?? 'ok') !== 'ok') {
      await takeOff([...made, ...(joined ? [body] : [])])
      return
    }
    made.push(body)
    madeOf.set(key, made)
    const { withinT: score, rms } = await scoreOf(body)
    log(`Levels across ${a.axis.toUpperCase()}${pre === a.axis ? '' : ' of the base'} at ${levels.slice(1, -1).map((h) => Math.round(h * 100) / 100).join(', ')} mm: ${built.length} slabs, each its own outline: ${score}% of the scan within ±${T} mm`)
    tried.push({ axis: key, withinT: score, span: hi - lo, rms, slabs: built, levels })
  }
  for (const a of scan.read && !gearTurned() && !shellFits() && !splineFits() ? AXES : []) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    await buildLevels(a, ends[a.i].lo, ends[a.i].hi)
  }

  // A profile whose corners' radii run along the part — a casting's, a rib's
  // blended into a plate — is one outline with its corners sharp, and rounds
  // read along the edges they leave (rounds.js, ROADMAP A7): drawn as arcs,
  // they are right at one place only, and cut into levels they step. Tried
  // where the profile fits well as it is, and only kept as one of the
  // candidates where a corner's radius is read to run.
  for (const t of gearsRead?.gears.length ? [] : tried.filter((x) => x.axis.length === 1 && x.withinT >= SHARP_FROM && x.withinT < SHARP_MOST)) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    const secId = sectionOf.get(t.axis)
    const was = (await tryCall('reverse_feature_list', { feature: `Sketch ${t.axis}`, detail: 'full' }, { quiet: true }))?.json
    if (!secId || !cornerArcs(was?.sketch).length) continue
    const key = `${t.axis} rounds`
    const [sketch, body] = [`Sketch ${key}`, `Body ${key}`]
    const listed = await fitProfile(sketch, secId, { quiet: true })
    const sharp = listed ? await sharpen(tryCall, sketch, cornerArcs(listed.sketch)) : 0
    const regions = sharp ? (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json?.regions : null
    const solid = solidRegions(regions)
    const ex = solid?.length ? await tryCall('reverse_feature_add', { feature: { kind: 'extrude', name: body, sketchId: sketch, regions: solid, extent: { kind: 'symmetric', total: t.span }, op: 'new' }, detail: 'none' }, { quiet: true }) : null
    if (!ex || (ex.json?.status ?? 'ok') !== 'ok') {
      await takeOff([sketch, ...(ex ? [body] : [])])
      continue
    }
    const read = await readRounds({ tryCall, body })
    if (!read.running.length) {
      await takeOff([sketch, body])
      continue
    }
    const rounds = await buildRounds({ tryCall, body, ...read, taken: roundNames })
    const made = [sketch, body, ...rounds.map((r) => r.feature)]
    if (!rounds.some((r) => r.variable)) {
      await takeOff(made)
      continue
    }
    madeOf.set(key, made)
    const { withinT: score, rms } = await scoreOf(body)
    log(`Profile across ${t.axis.toUpperCase()}, its corners sharp and their rounds read along them (${rounds.map(roundWords).join(', ')}): ${score}% of the scan within ±${T} mm`)
    tried.push({ axis: key, withinT: score, span: t.span, rms, rounds })
  }

  if (!shellFits()) {
    if (!turnedBuilt) turnedRead = await buildTurned()
    // Where nothing fits well, a part that fewer of its sides say is turned is tried so too: one more candidate.
    if (turnedRead === 'none' && tried.every((t) => surfacesTry(t.withinT))) await buildTurned(TURNED_PERHAPS)
  }
  if (!tried.length) throw new Error('The profile route found no closed profile on any axis.')
  tried.sort((p, q) => q.withinT - p.withinT)

  // Gears (gears.js): the teeth built as the gear they are, before the
  // profiles are weighed, so that teeth no profile draws do not make the part
  // look beyond the route: on the turned body or the best of the profiles,
  // whichever the part comes out better on.
  if (gearsRead?.gears.length && !signal?.aborted) {
    const hosts = [...new Set([tried.find((t) => t.axis === 'turned'), tried[0]])].filter(Boolean)
    const across = AXES.find((a) => a.axis === gearsRead.axis)
    const levels = scan.read ? (await scan.axisLevels(across.i, ends[across.i].lo, ends[across.i].hi)).levels : []
    const faced = []
    for (const gear of gearsRead.gears) faced.push(await gearFaces({ tryCall, gear, levels }))
    const put = await gearsOnBest({ tryCall, hosts, read: { ...gearsRead, gears: faced }, T, scoreOf: async (body) => (await scoreOf(body)).withinT, log })
    if (put) {
      const host = put.host
      host.withinT = put.withinT
      madeOf.set(host.axis, [...(madeOf.get(host.axis) ?? [`Sketch ${host.axis}`, `Body ${host.axis}`]), ...put.made.flatMap((m) => m.features)])
      tried.sort((p, q) => q.withinT - p.withinT)
      gearsMade = { axis: gearsRead.axis, host: host.axis, made: put.made }
      // The windows between its spokes and its bore's keyway, which a turned hub does not have.
      const openings = signal?.aborted
        ? null
        : await cutOpenings({
            tryCall,
            body: `Body ${host.axis}`,
            gear: faced[0],
            across,
            ends: ends[across.i],
            withinT: put.withinT,
            scoreOf: async (body) => (await scoreOf(body)).withinT,
            fit: (name, sec, chains) => fitProfile(name, sec, { quiet: true, chains }),
            picks: (regions) => regionPicks(regions, regions.map((r) => r.key)),
            log,
          })
      if (openings) {
        gearsMade.openings = { windows: openings.windows, keyway: openings.keyway, words: openings.words }
        host.withinT = openings.withinT
        madeOf.set(host.axis, [...madeOf.get(host.axis), ...openings.features])
        tried.sort((p, q) => q.withinT - p.withinT)
      }
    }
  }
  // A gear read at its rim alone, its openings not made out: the profile passed over for it draws them, and may be the better part.
  if (gearsMade && gearsRead.rim && gearsMade.host === 'turned' && tried[0].withinT < RIM_GEAR_BELOW && !signal?.aborted) {
    const a = AXES.find((x) => x.axis === gearsRead.axis)
    await buildSingle(a, ends[a.i].lo, ends[a.i].hi)
    tried.sort((x, y) => y.withinT - x.withinT)
  }
  // No gear came of the teeth read: the profiles passed over for it are tried, as on any part.
  if (gearsRead?.gears.length && !gearsMade && !signal?.aborted) {
    const skipped = AXES.find((a) => gearTurned() && a.axis === gearsRead.axis)
    if (skipped) {
      log('The teeth read make no gear on this part: the profiles passed over for it are tried')
      await buildSingle(skipped, ends[skipped.i].lo, ends[skipped.i].hi)
      for (const a of scan.read ? AXES : []) {
        if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
        await buildLevels(a, ends[a.i].lo, ends[a.i].hi)
      }
      tried.sort((p, q) => q.withinT - p.withinT)
    }
    gearsRead = null
  }
  // Nothing after reads a round, a chamfer or a hole on the teeth: they are the gear's.
  const teethAt = () => (gearsMade ? onTeeth(gearsMade.made.map((m) => m.gear)) : () => false)
  // Nor on a freeform piece, whose edges are its patches'.
  const notAt = () => {
    const [teeth, piece] = [teethAt(), freeform ? pastFace(freeform) : () => false]
    return (p) => teeth(p) || piece(p)
  }
  const madeApart = () => (gearsMade ? { madeBy: gearsMade.made[0].name } : freeform?.made.some((m) => !m.turned && !m.bar) ? { madeBy: freeform.made.find((m) => !m.turned && !m.bar).name } : null)

  // One profile extruded models one view of the part: a channel's walls, or
  // its folded ends, not both. Profiles from different axes joined (one adds
  // what the other lacks) or intersected (one trims the other) often model the
  // whole part; each is read against the scan, and the best of everything —
  // one profile or a combination — is kept. Ties go to the simpler body.
  // (A single profile's figures come from its one review above.)
  const reviewOf = async (body) => {
    // The check first: a combination that is not one closed solid is not reviewed at all.
    const chk = (await tryCall('reverse_body_check', { body }, { quiet: true }))?.json
    // Refused: the combination fell apart into several bodies.
    const one = Boolean(chk) && (chk.bodies ?? []).every((x) => x.closed !== false && (x.solids ?? 1) <= 1)
    if (!one) return { withinT: -1, rms: Infinity, one }
    return { ...(await scoreOf(body)), one }
  }
  const labelOf = (x) => (x === 'turned' ? 'Revolved' : x === 'shell' ? 'Moulded shell' : x === 'boxes' ? 'Moulded boxes' : x === 'moulded' ? (leaning?.items.some((o) => o.drafts.length) === false ? 'Solid by its outlines' : 'Moulded solid') : / (levels|rounds|base)$/.test(x) ? `${x[0].toUpperCase()}${x.slice(1)}` : x.toUpperCase())
  const options = tried.map((t) => ({ kind: 'single', axes: [t.axis], withinT: t.withinT, rms: t.rms, label: labelOf(t.axis), ...(severalSolids.has(`Body ${t.axis}`) ? { several: true } : {}) }))
  // Where the best profile fits little of the scan, only the combinations that could bring it over (profile.js).
  const { combos } = profileCombos(tried)
  for (const c of combos) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
    const [first, ...rest] = c.axes
    const name = 'Profiles combined'
    const f = await tryCall('reverse_feature_add', { feature: { kind: 'boolean', name, op: c.op, body: `Body ${first}`, tool: rest.length === 1 ? `Body ${rest[0]}` : rest.map((x) => `Body ${x}`) }, detail: 'none' }, { quiet: true })
    if (!f) continue
    const r = await reviewOf(name)
    const label = c.axes.map(labelOf).join(c.op === 'join' ? ' ∪ ' : ' ∩ ')
    log(r.one ? `Profiles ${label}: ${r.withinT}% within ±${T} mm` : `Profiles ${label}: not one solid, left out`)
    if (r.one) options.push({ kind: c.op, axes: c.axes, withinT: r.withinT, rms: r.rms, label })
    await tryCall('reverse_feature_remove', { feature: name, detail: 'none' }, { quiet: true })
  }
  // A part none of them fits is beyond this route.
  const best = Math.max(...options.map((x) => x.withinT))
  let beyond = best < ROUTE_REACH
  if (beyond) {
    log(`The best profile fits ${best}% of the scan within ±${T} mm: this part is beyond the built-in route; its holes are not tried`)
    result.warnings?.push(`This part is beyond the built-in route (no AI model): its best profile fits ${best} % of the scan within ±${T} mm. The built-in route suits extruded and turned parts — profiles, their rounds and holes; teeth, ribs and cast or moulded shapes need an AI model: set one up in Settings and run it again.`)
  }
  // Ties go to the simpler body (fewer profiles), then to the one nearer the scan. A profile of several solids after
  // every one of one solid: its score is read with its pieces together, but kept alone it is no one part (V10).
  options.sort((p, q) => Number(Boolean(p.several)) - Number(Boolean(q.several)) || q.withinT - p.withinT || p.axes.length - q.axes.length || p.rms - q.rms)
  const combine = (o, name) => {
    const [first, ...rest] = o.axes
    return { feature: { kind: 'boolean', name, op: o.kind, body: `Body ${first}`, tool: rest.length === 1 ? `Body ${rest[0]}` : rest.map((x) => `Body ${x}`) }, detail: 'none' }
  }
  // A part made in slabs along one axis has its walls drafted slab by slab, where the scan leans them (walldraft.js draftSlabs).
  const slabsDrafted = async ({ axes, ...opts }) => {
    const stacks = axes.map((x) => [x, tried.find((t) => t.axis === x)?.slabs]).filter(([, s]) => s?.length)
    if (stacks.length !== 1) return null
    const [[key, slabs]] = stacks
    return draftSlabs({ tryCall, i: 'xyz'.indexOf(key[0]), slabs, T, ...opts })
  }
  // Drafted to see, between checkpoints (walldraft.js pickDrafted); with its edges rounded too where rounded is asked.
  const drafted = async (o, rounded = false) => {
    if (signal?.aborted) return -1
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) return -1
    const body = o.kind === 'single' ? `Body ${o.axes[0]}` : 'Profiles drafted'
    const there = o.kind === 'single' || (await tryCall('reverse_feature_add', combine(o, body), { quiet: true }))
    const score = async () => (await scoreOf(body)).withinT
    const d = there ? ((await slabsDrafted({ axes: o.axes, withinT: o.withinT, score })) ?? (await draftWalls({ tryCall, body, ends, T, withinT: o.withinT, score }))) : null
    const at = d?.withinT ?? o.withinT
    // Not looked at, it is not said to lack nothing.
    let whole = { withinT: at, missed: 1 }
    if (there && rounded) {
      await buildRounds({ tryCall, body, ...(await readRounds({ tryCall, body })), taken: new Set(roundNames) })
      const now = await scoreOf(body)
      whole = await withHoles(body, { ...now, withinT: Math.max(at, now.withinT) })
    }
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    return rounded ? whole : at
  }
  // A solid with its walls leaned and its edges rounded is weighed against the best of the others with that done to them
  // too: kept where it fits the scan as well. Beside a moulded shell, whose wall is a number, or a revolve it is wanted only
  // where it fits clearly better than that.
  const dropMade = async (key) => {
    await takeOff(madeOf.get(key))
    for (const list of [tried, options]) list.splice(list.findIndex((x) => x.axis === key || x.axes?.[0] === key), 1)
  }
  const dropLeaning = async () => {
    await dropMade('moulded')
    leaning = null
  }
  if (leaning && moulded) {
    const of = (key) => tried.find((t) => t.axis === key).withinT
    if (!fitsOver(of('moulded'), of(moulded.key))) await dropLeaning()
    else {
      log(`${labelOf(moulded.key)} not kept: it fits ${of(moulded.key)}% of the scan, the moulded solid ${of('moulded')}%`)
      await dropMade(moulded.key)
      moulded = null
    }
  }
  if (leaning && options.length > 1) {
    const mine = options.find((o) => o.axes[0] === 'moulded')
    const others = options.filter((o) => o !== mine)
    // The best of the others, and the revolve where that is not it: a turned part's own.
    for (const rival of new Set([others[0], others.find((o) => o.axes[0] === 'turned')])) {
      if (!rival || !leaning) continue
      const other = leaning.whole.withinT < rival.withinT ? { withinT: rival.withinT } : await drafted(rival, true)
      if (!standsBefore(leaning.whole, other, { turned: rival.axes.includes('turned') })) continue
      log(`Moulded solid not kept: ${rival.label} fits ${other.withinT}% of the scan, its walls drafted and its edges rounded, against ${leaning.whole.withinT}%${leaning.whole.missed && !other.missed ? ', and has what that lacks' : ''}`)
      await dropLeaning()
    }
    if (leaning) options.sort((p, q) => Number(q === mine) - Number(p === mine))
  }
  // Profiles where they fit, a freeform body over each piece of the scan standing on one of their flat faces that none of
  // them makes (freeform.js, ROADMAP A6): the base below that face built as a part of its own, the pieces joined to it.
  // The moulded shell, where it fits the scan clearly better than every profile; else taken off.
  if (moulded && (options[0].axes[0] !== moulded.key || options[0].withinT < (options[1]?.withinT ?? 0) + moulded.gain)) {
    await takeOff(madeOf.get(moulded.key))
    for (const list of [tried, options]) list.splice(list.findIndex((x) => x.axis === moulded.key || x.axes?.[0] === moulded.key), 1)
    moulded = null
  }
  let freeform = null
  const bentBars = scan.read && dir && !moulded && !gearsRead?.gears.length && options[0].withinT < BARS_BELOW && !signal?.aborted ? await tracedBars({ tryCall }) : []
  if (scan.read && dir && !moulded && !gearsRead?.gears.length && (options[0].withinT < FREEFORM_BELOW || bentBars.length) && !signal?.aborted) {
    const stand = await (async () => {
      const probe = path.join(dir, 'freeform-probe.stl')
      try {
        const { faces } = JSON.parse(fs.readFileSync(path.join(dir, 'regions.json'), 'utf8'))
        if (!(await tryCall('reverse_export_stl', { path: probe, resolution: 'normal', bodies: [`Body ${tried[0].axis}`] }, { quiet: true }))) return null
        return await scan.standing({ stl: probe, faces, T, bars: bentBars })
      } catch (err) {
        if (isGone(err)) throw err
        return null
      } finally {
        fs.rmSync(probe, { force: true })
      }
    })()
    if (stand?.slanted) {
      // A piece on a sloping face: the best profile cut off at the face, the piece's surface on it (freeform.js).
      const base = tried[0]
      const body = `Body ${base.axis}`
      const r1 = (v) => Math.round(v * 100) / 100
      log(`${stand.pieces.length} piece${stand.pieces.length === 1 ? '' : 's'} of the scan stand${stand.pieces.length === 1 ? 's' : ''} on the sloping face through (${stand.point.map(r1).join(', ')}) facing (${stand.normal.map(r1).join(', ')}) that no profile makes (${Math.round(100 * stand.pieces.reduce((n, p) => n + p.missed, 0) / scan.count)} % of it): the ${labelOf(base.axis)} profile cut off at the face, the piece${stand.pieces.length === 1 ? '' : 's'} on it`)
      const cut = `${body} cut at the slope`
      const c = await tryCall('reverse_feature_add', { feature: { kind: 'cutPlane', name: cut, body, plane: { kind: 'oriented', point: stand.point, normal: stand.normal }, keep: -1 }, detail: 'none' }, { quiet: true })
      const made = c && (c.json?.status ?? 'ok') === 'ok' && !signal?.aborted ? await freeformOnto({ tryCall, body, stand, T, log }) : []
      const now = made.length ? await scoreOf(body) : null
      if (made.length) log(`The ${labelOf(base.axis)} profile with ${made.length} piece${made.length === 1 ? '' : 's'} on its sloping face (${made.map(pieceWords).join('; ')}): ${now.withinT}% within ±${T} mm, against ${options[0].withinT}%`)
      if (now && now.withinT >= options[0].withinT + FREEFORM_GAIN) {
        freeform = { stand, made, threads: [], axis: base.axis, withinT: now.withinT }
        madeOf.set(base.axis, [...madeOf.get(base.axis), cut, ...made.flatMap((m) => m.features)])
        tried[0] = { ...base, withinT: now.withinT, rms: now.rms }
        options.unshift({ kind: 'single', axes: [base.axis], withinT: now.withinT, rms: now.rms, label: `${labelOf(base.axis)} with ${made.length} freeform piece${made.length === 1 ? '' : 's'}` })
        if (beyond) {
          beyond = false
          if (result.warnings) result.warnings = result.warnings.filter((w) => !/^This part is beyond the built-in route/.test(w))
        }
      } else await takeOff([cut, ...made.flatMap((m) => m.features)])
    } else if (stand) {
      const a = AXES.find((x) => x.i === stand.axis)
      const [lo, hi] = stand.sign > 0 ? [ends[a.i].lo, stand.at] : [stand.at, ends[a.i].hi]
      log(`${stand.pieces.length} piece${stand.pieces.length === 1 ? '' : 's'} of the scan stand${stand.pieces.length === 1 ? 's' : ''} on the face at ${a.axis.toUpperCase()} ${Math.round(stand.at * 100) / 100} mm that no profile makes (${Math.round(100 * stand.pieces.reduce((n, p) => n + p.missed, 0) / scan.count)} % of it): the base below built by itself, the piece${stand.pieces.length === 1 ? '' : 's'} on it`)
      const had = tried.length
      // Below the face alone; or, where the profiles make something else past it, over the whole height with the pieces left out.
      if (!stand.keeps) {
        await buildSingle(a, lo, hi, `${a.axis} base`)
        await buildLevels(a, lo, hi, `${a.axis} base levels`)
      } else await buildLevels(a, ends[a.i].lo, ends[a.i].hi, `${a.axis} base levels`, stand)
      const bases = tried.splice(had).sort((p, q) => q.withinT - p.withinT || p.rms - q.rms)
      for (const b of bases.slice(1)) await takeOff(madeOf.get(b.axis))
      const base = bases[0]
      const made = base && !signal?.aborted ? await freeformOnto({ tryCall, body: `Body ${base.axis}`, stand, T, log }) : []
      // A turned piece with its thread, where it has one: bare, it would be weighed as what it is not.
      const threads = made.some((m) => m.turned) && !signal?.aborted ? await cutThreads({ tryCall, body: `Body ${base.axis}`, log }) : []
      const now = made.length ? await scoreOf(`Body ${base.axis}`) : null
      if (made.length) log(`The base with ${made.length} piece${made.length === 1 ? '' : 's'} on it (${made.map(pieceWords).join('; ')}): ${now.withinT}% within ±${T} mm, against ${options[0].withinT}%`)
      const bars = made.filter((m) => m.bar)
      if (now && now.withinT >= options[0].withinT + (bars.length ? BAR_GAIN : FREEFORM_GAIN)) {
        freeform = { stand, made, threads, axis: base.axis, withinT: now.withinT }
        madeOf.set(base.axis, [...madeOf.get(base.axis), ...made.flatMap((m) => m.features), ...threads.map((t) => t.feature)])
        tried.unshift({ ...base, withinT: now.withinT, rms: now.rms })
        options.unshift({ kind: 'single', axes: [base.axis], withinT: now.withinT, rms: now.rms, label: `${labelOf(base.axis)} with ${made.length} ${made.every((m) => m.bar) ? 'bent-bar ' : made.every((m) => m.turned) ? 'turned ' : made.some((m) => m.turned || m.bar) ? '' : 'freeform '}piece${made.length === 1 ? '' : 's'}` })
        if (beyond) {
          beyond = false
          if (result.warnings) result.warnings = result.warnings.filter((w) => !/^This part is beyond the built-in route/.test(w))
        }
      } else if (base) await takeOff([...madeOf.get(base.axis), ...made.flatMap((m) => m.features), ...threads.map((t) => t.feature)])
    }
  }
  // A part the profiles make little of — cast, moulded, freeform — laid out in surfaces over the whole scan (details.js):
  // kept where the cells close into a solid that fits the scan better than every profile (surfacesTry); else taken off.
  // Not for a part an AI model starts from: a skin is no start for it (seedFromRoute).
  const surfaces = seed || (!beyond && (freeform || moulded || leaning || gearsMade)) ? null : surfacesTry(beyond ? 0 : options[0].withinT)
  if (surfaces && !signal?.aborted) {
    const surf = await surfaceBody({ tryCall, scoreOf, T, at: bounds.min.map((v, k) => (v + bounds.max[k]) / 2), bounds, log, budgetMs: surfaces.budgetMs, against: options[0].withinT + surfaces.gain })
    if (surf.body && surf.withinT > options[0].withinT + surfaces.gain) {
      for (const t of tried) {
        if (madeOf.has(t.axis)) await takeOff(madeOf.get(t.axis))
        else {
          await tryCall('reverse_feature_remove', { feature: `Body ${t.axis}`, detail: 'none' })
          await tryCall('reverse_feature_remove', { feature: `Sketch ${t.axis}`, detail: 'none' })
        }
        if (t.axis === 'turned') for (const element of ['Turned axis start', 'Turned axis end']) await tryCall('element_remove', { element }, { quiet: true })
      }
      log(`Kept the surfaces: ${surf.withinT}% within ±${T} mm, against ${options[0].withinT}% for the best profile`)
      if (!beyond) result.warnings?.push(`The built-in route made this part of surfaces laid over the scan, ${surf.withinT} % of it within ±${T} mm, as its best profile fits ${options[0].withinT} %: it has no sizes to change. An AI model can make it of features: set one up in Settings and run it again.`)
      result.profile = {
        tried: tried.map(({ slabs, ...t }) => t),
        options: [{ label: 'Surfaces', withinT: surf.withinT, kind: 'surface' }, ...options.map(({ label, withinT, kind }) => ({ label, withinT, kind }))],
        kept: 'Surfaces',
        combined: null,
        surfaces: { cells: surf.cells, withinT: surf.withinT },
        beyond: true,
      }
      return result.profile
    }
    if (surf.body && surfaces.gain) log(`The profiles are kept: the surfaces' ${surf.withinT}% is not ${Math.round(10 * surfaces.gain) / 10} points over their ${options[0].withinT}%`)
    if (surf.body) for (const feature of surf.features ?? [surf.feature]) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    result.surfacesTried = surf.body ? { withinT: surf.withinT, cells: surf.cells, ...(surf.slabs ? { slabs: surf.slabs } : {}) } : { why: surf.why }
  }
  const pick = beyond || freeform || moulded || leaning || gearsMade || options[0].axes.includes('turned') ? options[0] : await pickDrafted({ options, drafted, log })
  // One that a freeform piece on another body fitted better than is not the part.
  if (leaning && !pick.axes.includes('moulded')) leaning = null
  let bodyName = `Body ${pick.axes[0]}`
  if (pick.kind !== 'single') {
    bodyName = 'Profiles combined'
    await call('reverse_feature_add', combine(pick, bodyName))
  }
  for (const t of tried) {
    if (pick.axes.includes(t.axis)) continue
    if (madeOf.has(t.axis)) await takeOff(madeOf.get(t.axis))
    else {
      await tryCall('reverse_feature_remove', { feature: `Body ${t.axis}`, detail: 'none' })
      await tryCall('reverse_feature_remove', { feature: `Sketch ${t.axis}`, detail: 'none' })
    }
    if (t.axis === 'turned') for (const element of ['Turned axis start', 'Turned axis end']) await tryCall('element_remove', { element }, { quiet: true })
  }
  log(`Kept ${pick.label}: ${pick.withinT}% within ±${T} mm`)
  // Gears put on a body not kept went with it; their parameters go too.
  if (gearsMade && !pick.axes.includes(gearsMade.host)) {
    for (const m of gearsMade.made) for (const parameter of m.parameters) await tryCall('reverse_parameter_remove', { parameter }, { quiet: true })
    log(`The ${gearsMade.splines ? 'splines' : 'gears'} went with ${labelOf(gearsMade.host)}, not kept`)
    gearsMade = null
  }
  // The sketches the part is built on: what was snapped on them, and what was left as fitted, said (AUDIT Q1).
  const keptSketches = pick.axes.flatMap((a) => (a === 'turned' ? ['Sketch turned'] : (madeOf.get(a) ?? [`Sketch ${a}`]).filter((n) => n.startsWith('Sketch '))))
  const snapped = keptSketches.flatMap((n) => snapsBy.get(n)?.snaps ?? [])
  const unsnapped = keptSketches.flatMap((n) => snapsBy.get(n)?.refused ?? [])
  for (const n of keptSketches) for (const line of snapLog(n, snapsBy.get(n) ?? { snaps: [], refused: [] }, T, snapSummary)) log(line)
  // A run of edits on the part as kept, read against the scan after and
  // taken back whole (history.restore) where the part fits it worse by more
  // than half a point.
  const guarded = async (what, was, edits) => {
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    await edits()
    if (!mark) return { kept: true }
    const now = await scoreOf(bodyName)
    if (now.withinT >= was - 0.5) return { kept: true, withinT: now.withinT }
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    log(`${what} taken back: the part would fit the scan less well, ${now.withinT}% within ±${T} mm against ${was}%`)
    return { kept: false, withinT: now.withinT }
  }
  result.profile = {
    tried: tried.map(({ slabs, ...t }) => ({ ...t, ...(slabs ? { levels: slabs.map((x) => ({ level: x.level, thickness: Math.round(x.value * 1000) / 1000 })) } : {}) })),
    options: options.map(({ label, withinT, kind }) => ({ label, withinT, kind })),
    kept: pick.label,
    combined: pick.kind === 'single' ? null : { axes: pick.axes, op: pick.kind, withinT: pick.withinT },
    ...(beyond ? { beyond: true } : {}),
    ...(moulded?.boxes ? { moulded: { boxes: moulded.boxes.map((b) => ({ wall: b.wall, axis: 'xyz'[b.i], open: -b.up })), words: moulded.words } } : moulded ? { moulded: { wall: moulded.wall, axis: 'xyz'[moulded.shell.i], open: moulded.shell.open, draftDeg: Math.abs(moulded.shell.leanDeg), roof: moulded.roof, ribs: moulded.ribs, bosses: moulded.bosses ?? 0, ...(moulded.standing ? { standing: moulded.standing.items.length } : {}), words: shellWords(moulded.shell) } } : {}),
    ...(leaning ? { leaning: { axis: 'xyz'[leaning.i], words: leaning.words, draftDeg: [...new Set(leaning.items.flatMap((x) => x.drafts.flatMap((d) => d.deg.map(Math.abs))))].sort((p, q) => p - q), hollows: leaning.items.filter((x) => x.hollow).length, bosses: leaning.items.filter((x) => !x.hollow && !x.step).length - 1 } } : {}),
    ...(freeform ? { freeform: { axis: 'xyz'[freeform.stand.axis], at: Math.round(freeform.stand.at * 100) / 100, ...(freeform.stand.slanted ? { slanted: { point: freeform.stand.point.map((v) => Math.round(v * 100) / 100), normal: freeform.stand.normal } } : {}), pieces: freeform.made.filter((m) => !m.bar).map(({ name, faces, withinT, turned }) => ({ name, ...(turned ? { turned } : { faces, withinT }) })) } } : {}),
    ...(freeform?.made.some((m) => m.bar) ? { bars: freeform.made.filter((m) => m.bar).map(({ bar }) => ({ diameter: bar.diameter, bends: bar.turns, bendRadius: bar.bendRadius, points: bar.points })) } : {}),
  }
  if (gearsMade?.splines) result.profile.splines = gearsMade.made.map(({ name, words, withinT }) => ({ name, words, withinT, axis: gearsMade.axis }))
  else if (gearsMade) result.profile.gears = gearsMade.made.map(({ name, words, gear, withinT, parameters }) => ({ name, words, withinT, parameters, axis: gearsMade.axis, ...(gearsMade.openings ? { openings: gearsMade.openings.words } : {}), ...gearFields(gear) }))
  const untried = keptSketches.reduce((n, s) => n + (snapsBy.get(s)?.untried ?? 0), 0)
  result.snapped = { snaps: snapped, refused: unsnapped, ...(untried ? { untried } : {}) }
  if (snapped.length) log(`Snapped on the part as kept: ${snapSummary(snapped)}`)
  // Short sides squared, walls drafted and chamfers only on a part that lies on the scan well enough for them to be read
  // off it (details.js FINISH_FROM); under it its rounds alone, put on once.
  let finish = worthFinishing(pick.withinT)
  // Its short sides, squared where the part still fits and its mesh still closes (snap.js squareShort).
  const squareSides = async () => {
    if (!keptSketches.length || !dir || beyond || gearsMade || freeform || moulded || leaning || signal?.aborted) return
    const closed = async () => {
      const probe = path.join(dir, 'short-probe.stl')
      try {
        if (!(await tryCall('reverse_export_stl', { path: probe, resolution: 'normal', bodies: [bodyName] }, { quiet: true }))) return false
        return (await checkStlApart(probe)).manifold === true
      } catch (err) {
        if (isGone(err)) throw err
        return false
      } finally {
        fs.rmSync(probe, { force: true })
      }
    }
    const squared = await squareShort({ sketches: keptSketches, T, tryCall, score: async () => (await scoreOf(bodyName)).withinT, closed, log })
    if (squared) {
      result.snapped.snaps = [...snapped, ...squared.snaps]
      log(`Short sides: ${snapSummary(squared.snaps)}`)
    }
  }
  if (finish) await squareSides()
  if (unsnapped.length) result.warnings?.push(`${unsnapped.length} face${unsnapped.length === 1 ? ' was' : 's were'} left as fitted, within ±${SNAP_DEG}° of square, parallel or a standard angle: snapping ${unsnapped.length === 1 ? 'it' : 'them'} would have moved the part more than ±${T} mm off the scan.`)

  // Holes the middle sections did not cross, read off the scan (scanholes.js) and drilled to the depth it shows them.
  const holesSeen = scan.read && !beyond && !signal?.aborted ? holesOffTeeth(await scanHolesOnce(), gearsMade ? gearsMade.made.map((m) => m.gear) : []) : []
  if (holesSeen.length) result.profile.holes = await drillScanHoles({ holes: holesSeen, body: bodyName, T, withinT: pick.withinT, tryCall, log })
  // The hole patterns that go as deep as an extrude (dimensions.js depthUpdates).
  let holeDepths = []
  // Circles of the kept sketches that repeat — a bolt circle, a row, a grid — made an exact pattern where the part fits as well (details.js).
  if (!beyond && !signal?.aborted) {
    const withinNow = result.profile.holes?.withinT ?? pick.withinT
    const exact = await exactPatterns({ tryCall, sketches: keptSketches, body: bodyName, T, withinT: withinNow, score: async () => compareScore((await tryCall('reverse_body_compare', { tolerance: T, bodies: [bodyName], detail: 'score' }, { quiet: true }))?.json)?.withinT ?? -1, log })
    if (exact.length) result.profile.exact = exact.map(({ sketch, words, kind, count, withinT }) => ({ sketch, words, kind, count, withinT }))
    // Each exact pattern, and each pattern of the holes drilled, drawn as one hole and a pattern feature, its count and spacing parameters (details.js).
    const fromSketches = exact.length ? await sketchPatternItems({ tryCall, exact }) : { items: [], skipped: [] }
    for (const s of fromSketches.skipped) log(s)
    const items = [...fromSketches.items, ...drilledPatternItems({ tryCall, holes: holesSeen, drilled: result.profile.holes?.kept ? result.profile.holes.holes : [] })]
    if (items.length && !signal?.aborted) {
      const score = async () => compareScore((await tryCall('reverse_body_compare', { tolerance: T, bodies: [bodyName], detail: 'score' }, { quiet: true }))?.json)?.withinT ?? -1
      const pf = await holePatternFeatures({ tryCall, body: bodyName, items, T, withinT: exact.reduce((m, e) => Math.max(m, e.withinT), withinNow), score, log })
      holeDepths = pf.made.flatMap((m) => m.depth ?? [])
      if (pf.made.length) {
        result.profile.patternFeatures = pf.made.map(({ name, from, words, count, withinT }) => ({ name, from, words, count, withinT }))
        if (pf.parameters.length) result.profile.patternParameters = pf.parameters
      }
    }
  }
  // Holes that repeat — a bolt circle, a row — named in the report (details.js).
  const patterns = holePatterns(holesSeen)
  if (patterns.length) {
    result.profile.patterns = patterns
    log(`Holes in a pattern: ${patterns.map(patternWords).join('; ')}`)
  }

  // A part under the floor as kept, read again with its holes and patterns: they can bring it over.
  if (!finish && !signal?.aborted) {
    const { withinT } = await scoreOf(bodyName)
    finish = worthFinishing(withinT)
    if (finish) await squareSides()
    else log(`Short sides, leaning walls and chamfers not tried: only ${withinT}% of the scan lies within ±${T} mm of the part, too little to read them off it (under ${FINISH_FROM}%)`)
  }

  // Walls drafted where the scan shows them leaned — a moulded or cast part's — before their edges are rounded (walldraft.js); not a turned part, nor a gear (a draft on a body with its teeth held the kernel for 300 s), nor a moulded shell, drafted as it was made.
  if (finish && !beyond && !signal?.aborted && !pick.axes.includes('turned') && !gearsMade && !freeform && !moulded && !leaning) {
    const was = (await scoreOf(bodyName)).withinT
    const score = async () => compareScore((await tryCall('reverse_body_compare', { tolerance: T, bodies: [bodyName], detail: 'score' }, { quiet: true }))?.json)?.withinT ?? -1
    const d = (await slabsDrafted({ axes: pick.axes, withinT: was, score, log })) ?? (await draftWalls({ tryCall, body: bodyName, ends, T, withinT: was, score, log }))
    if (d) result.profile.walls = d
  }

  // Rounds on the edges the profile left sharp, where the scan shows one round along the edge, or one that runs (rounds.js).
  // Those a kept profile brought with its corners left sharp (above) are the part's already.
  const brought = pick.axes.flatMap((a) => tried.find((t) => t.axis === a)?.rounds ?? [])
  const detailed = !beyond && !signal?.aborted
  const withChamfers = detailed && finish
  const roundsAndChamfers = async (bevelled) => {
    let added = []
    let read = []
    const built = { rounds: [], chamfers: [] }
    const before = (await scoreOf(bodyName)).withinT
    const roundsRun = await guarded('The rounds', before, async () => {
      const off = notAt()
      const found = await readRounds({ tryCall, body: bodyName, exclude: madeApart(), skip: (p) => off(p) || bevelled(p) })
      read = [...found.running, ...found.one].map((e) => e.mid)
      added = await buildRounds({ tryCall, body: bodyName, ...found, taken: new Set(brought.map((r) => r.feature)), built: built.rounds, log })
    })
    const rounds = roundsRun.kept ? added : []
    if (!roundsRun.kept) built.rounds = []
    if (!withChamfers) return { read, rounds, chamfers: [], withinT: roundsRun.kept ? (roundsRun.withinT ?? before) : before, built: built.rounds }
    // Chamfers on the edges left sharp, read off the scan (details.js): taken back where the part fits the scan worse.
    const was = (await scoreOf(bodyName)).withinT
    let chamfers = []
    const c = await guarded('The chamfers', was, async () => {
      chamfers = await chamferEdges({ tryCall, body: bodyName, skip: notAt(), exclude: madeApart(), built: built.chamfers, log })
    })
    return { read, rounds, chamfers: c.kept ? chamfers : [], withinT: c.kept ? (c.withinT ?? was) : was, built: [...built.rounds, ...(c.kept ? built.chamfers : [])] }
  }
  // A moulded shell's were read on its outside before it was hollowed (moulded.js); its inside's dozens of edges at ribs and a freeform roof took the engine past its time.
  const bevels = withChamfers && !moulded ? await readBevels({ tryCall, body: bodyName, skip: notAt(), exclude: madeApart() }) : []
  const edged = moulded ? { rounds: [], chamfers: [], withinT: (await scoreOf(bodyName)).withinT } : await roundsOrBevels({ tryCall, bevels, run: roundsAndChamfers, log })
  const fillets = [...brought, ...edged.rounds]
  result.profile.fillets = fillets.map(({ radius, variable, edges }) => ({ ...(variable ? { variable } : { radius }), edges }))

  // Threads on the round faces, read off the scan (details.js), taken back where the part fits the scan worse.
  if (detailed) {
    if (edged.chamfers.length) result.profile.chamfers = edged.chamfers.map(({ distance, edges }) => ({ distance, edges }))
    let threads = []
    const th = await guarded('The threads', edged.withinT, async () => {
      threads = await cutThreads({ tryCall, body: bodyName, had: freeform?.threads ?? [], log })
    })
    threads = [...(freeform?.threads ?? []), ...(th.kept ? threads : [])]
    if (threads.length) result.profile.threads = threads.map(({ size, standard, internal }) => ({ size, standard, internal }))
  }

  // A symmetric part as half and its mirror, where it fits the scan as well (mirror.js); not a turned part, nor a gear.
  // A broken part made whole: the side that did not break mirrored across the plane the part is the mirror of itself across.
  if (!beyond && !signal?.aborted && !pick.axes.includes('turned') && !gearsMade && !freeform && !moulded) {
    const was = (await scoreOf(bodyName)).withinT
    const score = async (within) => compareScore((await tryCall('reverse_body_compare', { tolerance: T, bodies: [bodyName], detail: 'score', ...(within ? { within } : {}) }, { quiet: true }))?.json)?.withinT ?? -1
    if (broken?.mode === 'whole') {
      const m = await wholeByMirror({ tryCall, body: bodyName, scan: bounds, T, withinT: was, score, log })
      if (m) result.profile.whole = { axis: m.axis, keep: m.keep, at: m.at, gain: m.gain, matched: m.matched, withinT: m.withinT, was }
    } else if (!leaning) {
      // (A moulded solid stays as it was drawn: its outlines, drafts and rounds, not half of them.)
      const m = await mirrorPart({ tryCall, body: bodyName, ends, T, withinT: was, score, holes: scan.read ? await scanHolesOnce() : [], log })
      if (m) {
        result.profile.mirror = { axis: m.axis, keep: m.keep, at: m.at, withinT: m.withinT, was }
        // The half from the start: the sketches the mirror plane stands square to drawn as halves, closed along it.
        const i = ['x', 'y', 'z'].indexOf(m.axis)
        const plane = { point: [0, 1, 2].map((k) => (k === i ? m.at : 0)), normal: [0, 1, 2].map((k) => (k === i ? 1 : 0)) }
        const h = await halveSketches({ tryCall, body: bodyName, sketches: keptSketches.filter((n) => n !== 'Sketch turned'), plane, keep: m.keep, withinT: m.withinT, score, log })
        if (h) Object.assign(result.profile.mirror, { halved: h.sketches, withinT: h.withinT })
      }
    }
  }

  // Numbers to change on the results page: the kept sketches dimensioned, the extrudes' lengths and the rounds' radii parameters.
  const dimsWas = (await scoreOf(bodyName)).withinT
  result.profile.dimensions = await dimensionGuarded({
    guarded: async (what, edits) => (await guarded(what, dimsWas, edits)).kept,
    tryCall,
    log,
    // The revolved half profile is left as fitted: closed along the axis and the scan's bounds, dimensions on it moved it off the scan (the bench's flange, 0.9 mm).
    // A level's sketch is dimensioned like any other: its slab picks its regions by a point inside each, and takes the same ones again.
    sketches: keptSketches.filter((n) => n !== 'Sketch turned'),
    // Two of a moulded part's outlines that share a wall keep it one.
    laid: leaning?.shared ?? moulded?.standing?.shared ?? [],
    extrudes: pick.axes.filter((a) => a !== 'turned' && a !== 'shell' && a !== 'boxes' && a !== 'moulded').flatMap((a) => {
      const t = tried.find((x) => x.axis === a)
      // A stacked part's slabs follow its levels (below), not thicknesses of their own.
      if (t?.slabs) return []
      return [{ feature: `Body ${a}`, axis: a[0], value: t?.span }]
    }),
    fillets,
    // A stacked part's levels as parameters, each slab between two of them: rounded to 0.01 mm, two slabs meeting at a level still meet (profile.js).
    also: pick.axes.flatMap((a) => {
      if (a === 'shell') return [shellParameters(moulded, moulded.shell.i, moulded.standing)]
      if (a === 'moulded') return [leaningParameters(leaning)]
      if (a === 'boxes') return []
      const t = tried.find((x) => x.axis === a)
      return t?.slabs ? [levelParameterPlan({ axis: a[0], levels: t.levels, slabs: t.slabs })] : []
    }),
    depths: holeDepths,
  })

  // A slab's pockets whose walls lean (a chamfered recess): read off the
  // scan's walls in the band, filled and cut again from their mouths at the
  // lean the scan shows, in place of the slab's upright walls; taken back
  // where the part fits worse (pockets.js, AUDIT Q5).
  for (const key of signal?.aborted || beyond ? [] : pick.axes.filter((x) => x.endsWith(' levels'))) {
    const t = tried.find((x) => x.axis === key)
    const ax = AXES.find((x) => x.axis === key[0])
    if (!t?.slabs?.length || !ax) continue
    const pockets = await draftPockets({ tryCall, scan, i: ax.i, a: ax.axis, slabs: t.slabs.map((x) => ({ feature: x.feature, sketch: x.sketch, lo: x.lo, hi: x.hi })), body: bodyName, T, scoreOf, log })
    if (pockets.length) result.profile.pockets = [...(result.profile.pockets ?? []), ...pockets]
  }

  // Bent round bars — a hook, a handle — swept along their centrelines in
  // place of the slabs that step round them; taken back where the part fits
  // the scan worse (bars.js, AUDIT Q5). After the dimensions: a slab's
  // extent then follows the part's levels, and one with a bar's region taken
  // out still meets the slabs beside it (taken out before, the join came apart).
  // Only a stacked part's slabs can be told apart from the bar: an extruded profile's one region is the whole part.
  const slabsKept = pick.axes.flatMap((a) => tried.find((t) => t.axis === a)?.slabs ?? []).map((x) => ({ feature: x.feature, sketch: x.sketch }))
  if (!beyond && slabsKept.length && !signal?.aborted) {
    const bars = await sweepBars({ tryCall, body: bodyName, slabs: slabsKept, rounds: fillets.map((f) => f.feature), T, scoreOf, log })
    if (bars.length) result.profile.bars = [...(result.profile.bars ?? []), ...bars.map((b) => ({ diameter: Math.round(2000 * b.r) / 1000, bends: b.turns, bendRadius: b.bendRadius, points: b.points }))]
  }

  return result.profile
}
