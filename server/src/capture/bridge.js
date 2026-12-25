// SPDX-License-Identifier: AGPL-3.0-only
// The scanner add-ons in the service (addons.js, CAPTURE.md Y11 and Y13): for
// each brand switched on, its program's projects watched (watch.js), their
// scans listed for the window with each project's picture, and a scan taken
// into a part (cleaned, modelled or inspected) by copying it into a new job.
// The program's projects are only ever read. The same code serves every brand;
// a brand brings only its reader (brands/<id>/).
//
// Each add-on is off until switched on in Settings › Add-ons (addons.<id>):
// while off nothing of its brand is watched, the window shows nothing of it,
// and its routes refuse.
//
// Taken with fuse: { spacing } (Y19), the scan is made again from the frames
// its program saved, fused here at the point distance asked (fuse.js, on the
// graphics card where there is one): each point keeps how many frames saw it,
// from what angle and how far they disagreed (Y20). Only for a brand that reads
// its program's frames (openFrames) and a project that kept them.
//
// Before it is fused again, a project's frames can be checked (Y71, mend.js): those that land on nothing
// the others saw, or lie off them (placed wrongly), are found and proposed as steps, to leave them out or
// place them again. The check is kept for the project as it stands; the take names the steps switched on
// (fuse.mend), and fusion takes only those. A step switched off is a step undone.
//
// On top of the check, frames can be left out or put back by hand (Y119, byhand.js): picked along the
// scanner's path, which the check gives, or by a stretch of numbers. The choice is kept for the project in a
// file of the app's (handFile), so it stands after a restart, and every fusion of the project takes it with
// the steps named: a frame left out by hand is left out, one put back is fused as its program placed it.
//
// The one click from the frames (CLEANUP.md K78): a scan taken to be cleaned
// unattended with a preset, or pressed whole (Y41), from a project that kept its
// frames, starts from them: the frames checked and every step the check
// proposes taken (Y71), the marker layout checked where it was scanned on
// markers (Y66, said in the report), then fused again at the point distance the
// preset names (fuseMm: none, the scan's own; 0, the scan as its program fused
// it), kept where the program's own scan has points (its owner may have cut it
// down to the item there), and cleaned. Where a check cannot be made it is left out and said; where
// the fusion fails, the scan is taken as its program fused it. { frames: false }
// takes the scan as it is.
//
// A scan taken carries what it was made with (capture.js keptCapture): its
// point distance, its marker stickers' size, the scan's mode and the program's
// settings for the report, and its scanner's own calibration and that
// calibration's last cleanup preset.
//
// "Scan with …" (Y12) starts the brand's own program, as a person would, and
// the app waits beside it for the scan the person is making. When a scan of
// the kind wanted lands (any, to clean; a mesh, to model), the window comes
// forward with it, or, set to 'always' (scanners.<id>.go), it is taken
// straight in with the details given when the button was pressed. The
// program is only started: never sent a key, never driven.
//
// Pressed whole (Simple, Y41: { whole: true }), the wait takes the next scan
// fused there whatever its kind, straight in whatever the setting says, and
// a scan for a part is cleaned before it is modelled (job.cleanFirst): the
// app cleans, meshes and models it by the choices already made. To check
// against a part, the window asks for its STEP at the press and takes the
// scan with it when it lands.
//
// Several scans one after another (Y83): with { keep: true } the wait stays
// after each scan and takes every next one straight in, or scans made before
// are given at once ({ each: [...] }). Either way they stand in a line
// (takeline.js), copied or fused one behind the other, and each job waits its
// turn in the app's queue. The mesh a program makes of a cloud taken already
// is the same scan, and passed over.
//
//   GET  /api/scanners                            { addons: [each brand's status], scans: [the enabled brands' scans] }
//   GET  /api/scanners/compute                    what fusion runs on (Y55): { compute: 'auto', 'gpu' or 'cpu' (settings
//                                                  capture.compute), card: its name or null, why: no card, in words }
//   POST /api/scanners/markers                    { size: [length, width, height], markerMm } → where the markers go (Y95,
//                                                  planmarkers.js planMarkers), with say: [{ key, vars }]
//   PUT  /api/scanners/markers?name=<x.step>      the same from the part's STEP, the body
//   POST /api/scanners/fault                      { what, scanner, serial, names } → a fault report, one text file (Y97)
//   GET  /api/scanners/markerframes               the marker frames kept by name (Y80): { frames: [{ id, name, made, from, count }] }
//   POST /api/scanners/markerframes               { addon, project, name } → a project's markers kept: the frame, with markers: [{ p, n }]
//   GET  /api/scanners/markerframes/<id>          a frame; POST { name, drop, origin } → it changed; DELETE → it forgotten
//   GET  /api/scanners/<brand>/preview/<project>  the project's picture
//   POST /api/scanners/<brand>/take               { project, rel, start, ...the details a dropped scan has } → the job;
//                                                  { pieces: [{ project, rel }], ... }: several scans of one part (Y14);
//                                                  { each: [{ project, rel }], ... }: several, each a part of its own, one
//                                                  after another (Y83) → { inLine: how many };
//                                                  { fuse: { spacing }, ... }: fused again from its frames (Y19);
//                                                  fuse.mend: [step ids], by the project's last check (Y71);
//                                                  fuse.fine: { spacing, places: [{ at: [x, y, z], r }] }, finer there (Y21)
//   POST /api/scanners/<brand>/check              { project } → its frames checked: { project, frames, spreadMm, offLimitMm,
//                                                  markers: { placed, of, apartMm } | null (placed by their markers too),
//                                                  steps: [{ id, kind, by?, count, first, last, frames, why, say }],
//                                                  path: [[id, camera x, y, z, looked-at x, y, z]], hand: as below }
//   GET  /api/scanners/<brand>/hand/<project>     its frames left out and put back by hand (Y119): { project, out, kept,
//                                                  left, back, at }: out and kept as stretches [[first, last]], left and back
//                                                  how many frames each holds
//   POST /api/scanners/<brand>/hand               { project, leave?: stretches, back?: stretches, clear?: true } → the same,
//                                                  changed: clear first, then leave, then back
//   POST /api/scanners/<brand>/layout             { project } → its marker layout checked (Y66): { project, frames, reach, markerMm,
//                                                  markers: { count, good, fair, poor, unseen },
//                                                  findings: [{ kind, dots, at, add?, frames?, fewest?, apartMm?, together?,
//                                                  rivalAt?, ids, rivalIds?, say }], dots: [[x, y, z, grade]] }: each marker
//                                                  where it is, graded 0 well, 1 fairly, 2 poorly, 3 not to say; ids its dots
//   GET  /api/scanners/<brand>/points/<project>?rel=  the scan's points thinned to show the layout on (Y66): float32
//                                                  x, y, z, then nx, ny, nz (0 where it has none), X-Count header
//   POST /api/scanners/<brand>/seen               { project, rel } → what that scan still lacks (Y42, seen.js): { project, rel,
//                                                  lacks: [{ kind, …, say }], cad: against the CAD part kept (Y78): null, or
//                                                  { name, faces, unseen, partly, unseenList, partlyList, share, scans, fits, alike, dots } }
//   PUT  /api/scanners/<brand>/cad?name=<x.step>  the CAD part each scan is laid on as it lands, its STEP the body: { name, faces }
//   DELETE /api/scanners/<brand>/cad              kept no more, and with it what its scans saw
//   POST /api/scanners/<brand>/scan               { details: what a take would be given, whole } → its program started, waited for;
//                                                  { addTo: a job } → its next scan added to that part (Y91);
//                                                  keep: true, every next scan until stopped, one after another (Y83)
//   POST /api/scanners/<brand>/scan/keep          a wait under way made one for every next scan (Y83)
//   POST /api/scanners/<brand>/scan/stop          the waiting stopped
//   POST /api/scanners/<brand>/live               { mode?: one of the brand's camera modes, else the likely one } →
//                                                  its camera read live as its program left it, nothing sent (Y108, Y109)
//   GET  /api/scanners/<brand>/live               the stream's state, null when none ran
//   GET  /api/scanners/<brand>/live/preview       the newest preview: 8-bit grey bytes, X-Width and X-Height headers; 204 when none yet
//   POST /api/scanners/<brand>/live/record        { seconds } → a few seconds recorded whole: { file, frames, skipped, bytes }
//   POST /api/scanners/<brand>/live/stop          the stream stopped, and the laser with it
//
// A scan that lands is told to the window as { type: 'scan-landed', scan, wanted?, job?, error?, quiet?, putOff? }, quiet for one
// of several taken one after another, which the window does not come forward for; putOff: the measuring plan it waits for,
// which takes none now (Y16); the waiting started
// or stopped as { type: 'scanner-waiting', addon }; what a scan that landed still lacks as { type: 'scan-seen', scan,
// seen }, as the route seen answers it; a fusion's progress as { type: 'scan-fusing', addon, project,
// done, total }, ended by one with end: true; a check's the same, with checking: true. A live stream's start and end
// as { type: 'scanner-live', addon, live }, and each button pressed on the scanner as { type: 'scanner-button', addon,
// button }. Reading the state or the preview keeps a stream going: one not looked at for 10 s is stopped (live.js).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { checkRoom } from '../disk.js'
import { BRANDS } from './addons.js'
import { DRIFT_C } from './capture.js'
import { cardState, chooseCells, withFallback } from './compute.js'
import { MAX_SPACING, MIN_SPACING, finerOf, fuseFrames, fusedPly, keptNear } from './fuse.js'
import { openLive } from './live.js'
import { checkFrames, mendingOf } from './mend.js'
import { changeHand, checkStretches, countOf, handMending, handStore } from './byhand.js'
import { findingSay, layoutOfFrames } from './layout.js'
import { piecePairsByMarkers } from './pieces.js'
import { readPointCloud, thin } from '../pointcloud.js'
import { findProgram, isRunning, openProgram } from './program.js'
import { ProjectWatch } from './watch.js'
import { presetNamed } from '../cloud/cleanpresets.js'
import { framesStamp, writeCaptureSource } from './frametexture.js'
import { ADDED } from '../addscan.js'
import { apart } from '../cloud/work.js'
import { stepFacesApart } from '../scanwork.js'
import { makeSeen, takeStep } from './seenkept.js'
import { planSay } from './planmarkers.js'
import { frameFile, markerFrames, movePly, writeStartPoses } from './markerframes.js'
import { Busy, TakeLine } from './takeline.js'
import { KEEP_LINES, faultText, lastLines } from './faultreport.js'

/** A marker's grade in a layout view's dots (Y66): its place in this list; 3 for one too seldom in view to say. */
const GRADES = ['good', 'fair', 'poor', null]
/** The points a scan is thinned to, to show its marker layout on (Y66). */
const SHOWN_POINTS = 300000
/** Scans given at once to be taken one after another (Y83). */
const MANY = 100

const offWords = (brand) => `The ${brand.name} add-on is off: switch it on in Settings → Add-ons.`

/**
 * settings: the app's (addons, scanners, calibration, cleaning); jobs: the job store; makeJob(body, extra): a draft job
 * from the details a dropped scan has, as POST /api/jobs makes one, with extra (source, capture) given to the store
 * as they are (throws { status, message } when refused); broadcast(msg); log(line). brands, folders, program and
 * cells, card: for tests (other add-ons; { id: folder } in place of each program's own; { find, running, open } in place
 * of program.js; the binning fusion uses, compute.js chooseCells by default; the graphics card, its cardState). handFile: where the frames left out by hand
 * are kept (Y119); null, in memory only. framesFile: the marker frames kept by name (Y80), the same. look, readStep: what reads a scan and a STEP, each in a worker of its own. about: the
 * versions, the computer and the app's log, for a fault report (Y97): async () → { versions, computer, log (its text), scrub }.
 */
export function makeScannerBridge({ settings, jobs, makeJob, broadcast = () => {}, log: say = () => {}, brands = BRANDS, folders = {}, intervalMs, program = { find: findProgram, running: isRunning, open: openProgram }, cells = (compute) => chooseCells(compute), card = () => cardState(), devices = true, recordingsDir = path.join(os.tmpdir(), 'scan2cad-recordings'), live: liveOpen = openLive, handFile = null, framesFile = null, look = apart, readStep = stepFacesApart, plans = null, about = async () => ({}) } = {}) {
  /** What was noted of the scanners since the start, for a fault report. */
  const noted = lastLines()
  /** Every project and CAD part known since the start: what a fault report leaves out unless asked for. */
  const named = { scans: new Set(), parts: new Set() }
  let watching = false
  const log = (line) => {
    noted.add(line)
    rememberNames()
    say(line)
  }
  const byId = new Map(brands.map((brand) => [brand.id, brand]))
  const enabled = (id) => settings.get().addons?.[id] === true
  const own = (id) => settings.get().scanners?.[id] ?? {}
  const defaultOf = (brand) => (brand.id in folders ? folders[brand.id] : brand.defaultFolder())
  const folderOf = (brand) => own(brand.id).folder || defaultOf(brand)
  const watches = new Map(
    brands.map((brand) => [
      brand.id,
      new ProjectWatch({
        brand,
        folder: folderOf(brand),
        log,
        intervalMs,
        onScan: ({ project, scan }) => landed(brand, project, scan),
      }),
    ]),
  )
  watching = true
  function rememberNames() {
    if (!watching) return
    for (const w of watches.values()) for (const { project } of w.projects.values()) named.scans.add(project.name).add(project.id)
  }
  /** Each project's frames left out and put back by hand (Y119): `${brand}/${project}` → { out, kept, at }. */
  const hand = handStore(handFile, { log })
  /** Marker frames kept by name, for the scans made on them (Y80). */
  const kept = markerFrames(framesFile, { log })
  /**
   * Brands waited for after "Scan with …": id → { since, details, whole, agreed }. One scan each; pressed again to wait
   * again. agreed: the paid models named at the press (jobs.js wouldPay), all its scan may be modelled with unasked.
   * keep: every next scan until stopped (Y83), taken: how many so far, clouds: the projects one was a cloud of.
   */
  const waits = new Map()
  /** The projects a cloud of which was measured unasked, by the name kept with a plan (Y16): `${brand}/${project}`. */
  const measured = new Set()
  /** Scans put off while their measuring plan takes none: [{ brand, said, details, how }], in the order they came. */
  let held = []
  /** Scans taken one after another (Y83), each brand's in a line of its own. */
  const line = new TakeLine({ onChange: (id) => broadcast({ type: 'scanner-waiting', addon: id }) })
  /** Each brand's program found or not, looked for when its add-on is on and again on each press: id → { exe, dir } | null. */
  const found = new Map()
  const lookFor = async (brand) => {
    const p = brand.program ? await program.find(brand.program).catch(() => null) : null
    found.set(brand.id, p)
    return p
  }

  /** What each landed scan still lacks, and which faces of the CAD part kept no scan has seen (Y42, Y78). */
  const seen = makeSeen({ look, readStep, log })
  /** What a scan listed still lacks: as the window is given it. */
  async function seenOf(brand, body) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    const got = watches.get(brand.id).find(body?.project, body?.rel)
    if (!got) throw Object.assign(new Error(`That scan is no longer in ${brand.software}'s projects.`), { status: 404 })
    return seen.of(brand, got.project, got.scan)
  }
  /** A scan that landed read for what it lacks, and the window told: never in the way of the scan itself. */
  const tellSeen = (brand, project, scan, said) =>
    seen.of(brand, project, scan).then(
      (r) => enabled(brand.id) && broadcast({ type: 'scan-seen', scan: said, seen: r }),
      (err) => log(`${brand.software}: what ${project.name} still lacks could not be read: ${err.message}`),
    )

  /**
   * The kind of scan a wait is for: any, to clean (or when nothing was said), or pressed whole (the app meshes it); a mesh
   * to model, the next step after fusing.
   */
  const wants = (w, scan) => w.whole || Boolean(w.details?.plan) || Boolean(w.addTo) || !w.details?.purpose || w.details.purpose === 'clean' || scan.kind === 'mesh'
  /** Whether a wait's scan is taken straight in: set so, pressed whole, or one of several, or by a measuring plan, which has the CAD part (Y49); else to check against a part, never (its STEP is the window's). */
  const goes = (brand, w) => Boolean(w?.details?.plan) || Boolean(w?.details) && w.details.purpose !== 'inspect' && (w.whole || w.keep || own(brand.id).go === 'always')
  /** Whether a wait can be one for every next scan (Y83): where each is taken in, here or by the window with the STEP it holds. */
  const mayKeep = (w) => Boolean(w?.details) && !w.addTo && (w.whole || Boolean(w.details.plan) || w.details.purpose !== 'inspect')
  /** The mesh made of a cloud this wait took already: the same scan. */
  const again = (w, project, scan) => scan.kind === 'mesh' && w.clouds.has(project.id)

  /** A scan that landed: said to the window; the one waited for brought forward, or taken straight in when set so. */
  async function landed(brand, project, scan) {
    const said = saidOf(brand, project, scan)
    // The mesh made of a cloud adds nothing to what the cloud showed.
    if (enabled(brand.id) && scan.kind === 'cloud') tellSeen(brand, project, scan, said)
    const w = waits.get(brand.id)
    if (w && enabled(brand.id) && again(w, project, scan)) return broadcast({ type: 'scan-landed', scan: said })
    if (!w || !enabled(brand.id) || !wants(w, scan)) return byName(brand, project, scan, said)
    if (w.keep) {
      w.taken++
      if (scan.kind === 'cloud') w.clouds.add(project.id)
    } else waits.delete(brand.id)
    if (w.addTo) return addLanded(brand, w, said, scan)
    // Checking against a part waits for its STEP, picked in the window: never taken straight in.
    if (!goes(brand, w)) return broadcast({ type: 'scan-landed', scan: said, wanted: true, ...(w.whole ? { whole: true } : {}), ...(w.keep ? { quiet: true } : {}) })
    await takeInLine(brand, said, w.details, { cleanFirst: w.whole, agreed: w.agreed, quiet: w.keep })
  }

  /**
   * A scan nothing waits for: measured by the plan its name is kept with (Y16), nothing clicked, or only told of. One
   * scan of a project: the mesh made of a cloud measured is the same scan.
   */
  function byName(brand, project, scan, said) {
    const plan = enabled(brand.id) ? plans?.forScan(project.name) : null
    const key = `${brand.id}/${project.id}`
    if (!plan || (scan.kind === 'mesh' && measured.has(key))) return broadcast({ type: 'scan-landed', scan: said })
    if (scan.kind === 'cloud') measured.add(key)
    log(`${brand.software}: ${project.name} is measured by the plan "${plan.name}", by its name`)
    return takeInLine(brand, said, { purpose: 'inspect', plan: plan.id }, { agreed: [], quiet: true })
  }

  /** The scans put off, each tried again in its turn: a plan was let go on, or its last part has ended. */
  function retryHeld() {
    const them = held
    held = []
    for (const x of them) if (enabled(x.brand.id)) takeInLine(x.brand, x.said, x.details, { ...x.how, told: true })
  }

  /**
   * A scan taken in behind those in line (Y83), and the window told. details: as a take has them; agreed: the paid
   * models its press named; quiet: one of several. A serial number is one part's, not several scans'. One of several for
   * a measuring plan that takes none now (stopped, or its last part not ended) is put off till it does; told: said so.
   */
  const takeInLine = (brand, said, details, { cleanFirst = false, agreed, quiet = false, told = false }) =>
    line.add(brand.id, said.project.name, async () => {
      const plan = quiet && details.plan ? plans?.get(details.plan) : null
      if (plan && !plans.ready(plan)) {
        held.push({ brand, said, details, how: { cleanFirst, agreed, quiet } })
        if (!told) {
          log(`${brand.software}: ${said.project.name} waits for the measuring plan "${plan.name}", ${plan.held ? 'which stopped at a part that did not pass' : 'till the part it measures now has ended'}`)
          broadcast({ type: 'scan-landed', scan: said, putOff: plan.name })
        }
        return
      }
      const msg = { type: 'scan-landed', scan: said, wanted: true, ...(quiet ? { quiet: true } : {}) }
      try {
        // Another scan of the brand's being fused or checked from the window: behind that too.
        await fusing.free(brand.id)
        const job = await take(brand, { ...details, ...(quiet ? { serial: '' } : {}), project: said.project.id, rel: said.rel }, { cleanFirst, go: { agreed } })
        broadcast({ ...msg, job: jobs.summary(job) })
      } catch (err) {
        log(`${brand.software}: ${said.project.name} could not be taken: ${err.message}`)
        broadcast({ ...msg, error: err.message })
      }
    })

  /** Scans listed already, each taken as a part of its own, one after another (Y83). { inLine }. */
  function takeEach(brand, { each, ...details }) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    if (!Array.isArray(each) || !each.length || each.length > MANY) throw Object.assign(new Error(`One to ${MANY} scans to take one after another.`), { status: 400 })
    const got = each.map((x) => watches.get(brand.id).find(x?.project, x?.rel))
    if (got.some((g) => !g)) throw Object.assign(new Error(`One of those scans is no longer in ${brand.software}'s projects.`), { status: 404 })
    if (details.purpose === 'inspect' && !planOf(details)) throw Object.assign(new Error('To check several scans against a CAD part, choose a measuring plan, which has it.'), { status: 400 })
    const agreed = jobs.wouldPay?.(null) ?? []
    for (const { project, scan } of got) takeInLine(brand, saidOf(brand, project, scan), details, { agreed, quiet: true })
    log(`${brand.software}: ${got.length} scans to be taken one after another`)
    return { inLine: got.length }
  }
  /** The measuring plan a take or a wait is for (Y49), or null for none; one that is not there is refused. */
  const planOf = (details) => {
    if (!details?.plan) return null
    const plan = plans?.get(details.plan)
    if (!plan) throw Object.assign(new Error('No such measuring plan.'), { status: 404 })
    return plan
  }
  /** A scan as the window is told of it. */
  const saidOf = (brand, project, scan) => ({ addon: brand.id, software: brand.software, project: { id: project.id, name: project.name }, kind: scan.kind, name: scan.name, rel: scan.rel })

  /** The scan waited for, of the places a part was scanned badly at, added to that part (addscan.js, Y91). */
  async function addLanded(brand, w, said, scan) {
    try {
      jobs.takesScan(w.addTo)
      const id = crypto.randomBytes(4).toString('hex')
      const file = path.basename(scan.file)
      const dir = path.join(jobs.dirOf(w.addTo), ADDED, id)
      checkRoom(jobs.dirOf(w.addTo), 3 * fs.statSync(scan.file).size, { what: 'another scan of this part' })
      fs.mkdirSync(dir, { recursive: true })
      let job
      try {
        await fs.promises.copyFile(scan.file, path.join(dir, file))
        job = jobs.addScan(w.addTo, { id, file }, { agreed: w.agreed })
      } catch (err) {
        fs.rmSync(dir, { recursive: true, force: true })
        throw err
      }
      log(`${brand.software}: ${said.project.name} · ${scan.name} added to job ${job.id}`)
      broadcast({ type: 'scan-landed', scan: said, wanted: true, job: jobs.summary(job) })
    } catch (err) {
      log(`${brand.software}: the scan waited for could not be added to the part: ${err.message}`)
      broadcast({ type: 'scan-landed', scan: said, wanted: true, error: err.message })
    }
  }

  /** Each brand's scanner read while its add-on is on (Y88): id → the brand's DeviceLink. */
  const links = new Map()
  const linkFor = (brand) => {
    if (devices && enabled(brand.id) && brand.device && !links.has(brand.id)) links.set(brand.id, brand.device.open({ running: () => (brand.program ? program.running(brand.program.file) : Promise.resolve(false)), log }))
    else if (!enabled(brand.id) && links.has(brand.id)) {
      links.get(brand.id).stop()
      links.delete(brand.id)
    }
  }
  /**
   * The scanner's state for the window: connected, its temperature now and at calibration (°C), or null; denied while
   * it is plugged in but this user may not open it (Linux with no udev rule), with allow, the command that lets them.
   */
  const deviceOf = (brand) => {
    const s = links.get(brand.id)?.state()
    if (!s) return null
    const now = s.reading?.scanner ?? null
    const calibrated = s.calibration?.scanner ?? null
    return { connected: s.connected, denied: !!s.denied, allow: s.denied ? (s.allow ?? null) : null, temperature: now, chip: s.reading?.chip ?? null, at: s.reading?.at ?? null, calibrated, calibratedOn: s.calibration?.date ?? null, drift: now !== null && calibrated !== null ? Math.round((now - calibrated) * 10) / 10 : null, limit: DRIFT_C }
  }

  /** Each brand's camera stream, while one runs or until another starts: id → { live, last } (live.js). */
  const streams = new Map()
  const liveOf = (brand) => {
    const s = streams.get(brand.id)
    return s ? { ...(s.live ? s.live.state() : s.last), name: brand.camera.MODES[(s.live?.state() ?? s.last).mode]?.name ?? null } : null
  }
  /** The brand's camera opened in a mode, with nothing sent; refused while its program has the camera (Y104). */
  async function startLive(brand, body) {
    if (!brand.camera) throw Object.assign(new Error(`The ${brand.name} add-on cannot read its scanner's camera.`), { status: 400 })
    if (brand.program && (await program.running(brand.program.file).catch(() => false))) throw Object.assign(new Error(`${brand.software} has the scanner's camera while it is open: close it first. The scanner keeps the mode ${brand.software} set.`), { status: 409 })
    const had = streams.get(brand.id)?.live
    if (had && !had.state().ended) {
      if (body?.mode && body.mode !== had.state().mode) throw Object.assign(new Error('The scanner is streaming in another mode: stop it first.'), { status: 409 })
      return had.state()
    }
    const newest = [...watches.get(brand.id).projects.values()].map((p) => p.project).sort((a, b) => (b.edited ?? 0) - (a.edited ?? 0))[0] ?? null
    const mode = body?.mode ?? brand.camera.likelyMode(newest)
    if (!brand.camera.MODES[mode]) throw Object.assign(new Error(`No such mode: ${mode}.`), { status: 400 })
    const entry = { live: null, last: null }
    entry.live = liveOpen({
      camera: brand.camera,
      mode,
      log,
      onButton: (button) => broadcast({ type: 'scanner-button', addon: brand.id, button }),
      onEnd: (state) => {
        entry.last = state
        entry.live = null
        log(`${brand.software}: the scanner's stream stopped (${state.ended}): ${state.frames} frames, ${state.dropped} dropped`)
        broadcast({ type: 'scanner-live', addon: brand.id, live: liveOf(brand) })
      },
    })
    streams.set(brand.id, entry)
    log(`${brand.software}: the scanner's camera opened as ${brand.software} left it (${mode}${body?.mode ? '' : ', the likely mode'}); nothing is sent to the scanner`)
    broadcast({ type: 'scanner-live', addon: brand.id, live: liveOf(brand) })
    return entry.live.state()
  }
  const stopLive = (brand) => streams.get(brand.id)?.live?.stop()

  /** A fault report's text (Y97; faultreport.js), of the add-ons that are on. */
  async function faultOf({ what, scanner, serial, names }) {
    const on = brands.filter((b) => enabled(b.id))
    if (!on.length) throw Object.assign(new Error('No scanner add-on is on: switch one on in Settings → Add-ons.'), { status: 403 })
    const line = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max)
    const { versions = [], computer = [], log: past = null, scrub } = await about()
    const own = on.map((brand) => {
      const projects = [...watches.get(brand.id).projects.values()].map((x) => x.project)
      const newest = projects.sort((a, b) => (b.edited ?? 0) - (a.edited ?? 0))[0] ?? null
      return { name: brand.name, software: brand.software, version: newest?.version || null, serial: serial === true && newest ? (brand.serialOf?.(newest) ?? null) : null, device: deviceOf(brand), live: liveOf(brand), scans: projects.length }
    })
    rememberNames()
    const ofScanners = new RegExp(`scanner|${on.map((b) => b.software.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}`, 'i')
    const lines = names === true && past ? past.split(/\r?\n/).filter((l) => ofScanners.test(l)).slice(-KEEP_LINES) : noted.lines()
    const compute = on.some((b) => b.openFrames) ? await card().then((c) => ({ compute: settings.get().capture?.compute ?? 'auto', card: c.card?.name ?? null, why: c.why }), (err) => ({ compute: 'auto', card: null, why: err.message })) : null
    return faultText({ said: { what: line(what, 2000), scanner: line(scanner, 120) }, versions, computer, brands: own, compute, lines, names: names === true ? null : { scans: [...named.scans], parts: [...named.parts] }, scrub })
  }

  /** Settings as they are now: each brand's folder followed, its watching started or stopped. */
  const apply = () => {
    for (const brand of brands) {
      linkFor(brand)
      const watch = watches.get(brand.id)
      const folder = folderOf(brand)
      if (folder !== watch.folder) watch.setFolder(folder)
      if (enabled(brand.id) && own(brand.id).watch !== false && folder) watch.start()
      else watch.stop()
      if (!watch.running) waits.delete(brand.id)
      if (!enabled(brand.id)) {
        stopLive(brand)
        line.drop(brand.id)
        held = held.filter((x) => x.brand !== brand)
      }
      if (enabled(brand.id) && brand.program && !found.has(brand.id)) lookFor(brand)
    }
  }

  /** Each brand's add-on, on or off, where it watches and whether it can: for the app's state and Settings. */
  const status = () =>
    brands.map((brand) => {
      const watch = watches.get(brand.id)
      const w = waits.get(brand.id)
      return {
        id: brand.id,
        name: brand.name,
        software: brand.software,
        about: brand.about,
        enabled: enabled(brand.id),
        // Whether its scans can be fused again here, which the graphics card does where there is one (Y55).
        fuses: Boolean(brand.openFrames),
        folder: watch.folder,
        defaultFolder: defaultOf(brand),
        found: watch.found,
        watching: watch.running,
        // Projects of a kind this app does not know yet, passed over (Y17).
        strange: watch.running ? watch.strange() : null,
        // Its program, for "Scan with …": null where the brand names none; found, once looked for.
        program: brand.program ? { name: brand.program.name, found: found.has(brand.id) ? Boolean(found.get(brand.id)) : null } : null,
        // The CAD part its scans are laid on as they land (Y78).
        cad: seen.cadOf(brand.id),
        waiting: w ? { since: w.since, purpose: w.details?.purpose ?? null, go: goes(brand, w), whole: w.whole, keep: w.keep ? { taken: w.taken } : mayKeep(w) ? false : null, ...(w.details?.plan ? { plan: plans?.get(w.details.plan)?.name ?? null } : {}), ...(w.addTo ? { addTo: w.addTo, part: w.part } : {}) } : null,
        // Its scans being taken one after another (Y83): { now, next }, or null.
        line: line.of(brand.id),
        // Its scans put off till their measuring plan takes the next, their names (Y16).
        held: held.filter((x) => x.brand === brand).map((x) => x.said.project.name),
        // The scanner itself, where the brand reads it (Y88): null while off or where it does not.
        device: deviceOf(brand),
        // Its camera, where the brand reads it live (Y108): its modes, and the stream while one runs or the last one.
        camera: brand.camera ? { modes: Object.entries(brand.camera.MODES).map(([id, m]) => ({ id, name: m.name })), live: liveOf(brand) } : null,
      }
    })

  /**
   * The scans of every brand switched on and watched, newest first, each with its add-on's id and program, and whether
   * it can be fused again from its project's frames (fusable), and the frames left out and put back by hand there (byHand:
   * { out, kept }, how many; where there are any).
   */
  const scans = ({ limit = 30 } = {}) =>
    brands
      .filter((brand) => enabled(brand.id) && watches.get(brand.id).running)
      .flatMap((brand) => watches.get(brand.id).list({ limit }).map((s) => ({ ...s, addon: brand.id, software: brand.software, fusable: Boolean(brand.openFrames && s.project.frames), ...byHandOf(brand, s) })))
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit)
  const view = () => ({ addons: status(), scans: scans() })
  const byHandOf = (brand, s) => {
    const h = brand.openFrames && s.project.frames ? hand.get(`${brand.id}/${s.project.id}`) : null
    return h ? { byHand: { out: countOf(h.out), kept: countOf(h.kept) } } : {}
  }

  /**
   * The scanner's calibration for a scan (Y13): the one kept for its scanner; else the one asked for (or new scans'
   * own), kept for this scanner from then on when it belongs to none; another scanner's is left out. To clean, the
   * preset last used with that calibration. { calibration, cleanPreset, how }.
   */
  function forScanner(brand, key, body) {
    const s = settings.get()
    const list = s.calibration?.list ?? []
    const preset = (cal) => (body.purpose === 'clean' && cal ? ((s.cleaning?.lastFor ?? []).find((x) => x.scanner.toLowerCase() === cal.name.toLowerCase())?.preset ?? body.cleanPreset) : body.cleanPreset)
    if (!key) return { calibration: body.calibration, cleanPreset: body.cleanPreset, how: null }
    const kept = list.find((c) => c.scanner === key)
    if (kept) {
      log(`${brand.software}: the scan's scanner has its own calibration, "${kept.name}"`)
      return { calibration: kept.id, cleanPreset: preset(kept), how: 'kept' }
    }
    const said = typeof body.calibration === 'string' ? body.calibration : null
    const chosen = said === 'none' ? null : list.find((c) => c.id === (said ?? s.calibration?.use))
    if (!chosen) return { calibration: said, cleanPreset: body.cleanPreset, how: null }
    if (chosen.scanner) {
      log(`${brand.software}: the calibration "${chosen.name}" is another scanner's: this scan is not corrected by it`)
      return { calibration: 'none', cleanPreset: body.cleanPreset, how: 'another' }
    }
    settings.update({ calibration: { list: list.map((c) => (c.id === chosen.id ? { ...c, scanner: key } : c)) } })
    log(`${brand.software}: the calibration "${chosen.name}" kept for this scan's scanner from now on`)
    return { calibration: chosen.id, cleanPreset: preset(chosen), how: 'learnt' }
  }

  /**
   * "Scan with …": the brand's program started (unless it is running already) and its next scan waited for. details:
   * what a take would be given, kept for a scan taken straight in; whole: the scan taken all the way to a part (Y41).
   * { opened, waiting }.
   */
  async function startScan(brand, body) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    if (!brand.program) throw Object.assign(new Error(`${brand.software} cannot be started from this app.`), { status: 404 })
    if (!watches.get(brand.id).running) throw Object.assign(new Error(`Switch on "Show ${brand.software}'s new scans" in Settings → Add-ons first: the app learns of a scan there.`), { status: 409 })
    const part = body?.addTo ? jobs.takesScan(String(body.addTo)) : null
    planOf(body?.details)
    const p = await lookFor(brand)
    if (!p) throw Object.assign(new Error(`${brand.program.name} is not installed on this computer, or not where its installer put it.`), { status: 404 })
    const running = await program.running(brand.program.file).catch(() => false)
    if (!running) program.open(p)
    const details = body?.details && typeof body.details === 'object' && !Array.isArray(body.details) ? body.details : null
    const whole = body?.whole === true
    const w = { since: Date.now(), details, whole, keep: false, taken: 0, clouds: new Set(), agreed: jobs.wouldPay?.(part) ?? [], ...(part ? { addTo: part.id, part: part.name } : {}) }
    waits.set(brand.id, w)
    if (body?.keep === true && mayKeep(w)) w.keep = true
    log(`${brand.software}: ${running ? 'already open' : 'started'}; waiting for its next scan${w.keep ? 's, one after another' : ''}${part ? `, to add to job ${part.id}` : ''}${details?.purpose ? ` (${details.purpose}${whole ? ', all the way' : ''})` : ''}`)
    broadcast({ type: 'scanner-waiting', addon: brand.id })
    return { opened: !running, waiting: status().find((a) => a.id === brand.id).waiting }
  }
  /** The wait under way made one for every next scan, until it is stopped (Y83): its press is this one's too, the models it would pay named again. */
  function keepWaiting(brand) {
    const w = waits.get(brand.id)
    if (!w) throw Object.assign(new Error(`No scan of ${brand.software}'s is waited for.`), { status: 409 })
    if (!mayKeep(w)) throw Object.assign(new Error('Only scans each taken in as a part of its own can be taken one after another.'), { status: 409 })
    if (!w.keep) log(`${brand.software}: every next scan taken in, one after another, until stopped`)
    Object.assign(w, { keep: true, agreed: jobs.wouldPay?.(null) ?? [] })
    broadcast({ type: 'scanner-waiting', addon: brand.id })
    return { waiting: status().find((a) => a.id === brand.id).waiting }
  }
  const stopWaiting = (brand) => {
    waits.delete(brand.id)
    broadcast({ type: 'scanner-waiting', addon: brand.id })
  }

  /** A project's markers or its own marker frame, or null where they cannot be read. */
  const readMarkers = (fn, project) => {
    try {
      return fn?.(project) ?? null
    } catch {
      return null
    }
  }
  /** The kept marker frame these scans of brand's lie on (Y80), or null; one its program measured for a project goes before it. scans: [{ as, project }]. */
  function keptFrameOf(brand, list) {
    if (!kept.list().length || list.some((g) => readMarkers(brand.frameOf, g.project)?.length >= 3)) return null
    return kept.matching(list.map((g) => ({ as: g.as, markers: readMarkers(brand.markersOf, g.project) })))
  }
  /**
   * Scans taken to clean placed on the kept frame they were made on: the frame's file beside them, and where each begins.
   * One taken to model: its copy in the job moved there, so that its own coordinates are the frame's. One to check is
   * laid on its CAD part, and pieces to model are placed by their markers' pairs: neither is moved.
   */
  async function placeOnFrame(brand, job, list) {
    const clean = job.purpose === 'clean'
    if (!clean && (job.purpose === 'inspect' || list.length > 1)) return
    try {
      const on = keptFrameOf(brand, list)
      if (!on) return
      if (clean) {
        const [name, bytes] = frameFile(on.frame)
        fs.writeFileSync(jobs.inputPath(job.id, name), bytes)
        writeStartPoses(jobs.dirOf(job.id), on.placed)
      } else if (!(await movePly(jobs.inputPath(job.id, on.placed[0].as), on.placed[0].T))) return log(`${brand.software}: ${on.placed[0].as} is no binary PLY, so it was not moved onto the marker frame "${on.frame.name}"`)
      if (job.capture) job.capture = { ...job.capture, onFrame: { name: on.frame.name, markers: Math.min(...on.placed.map((x) => x.matched)) } }
      for (const x of on.placed) log(`${brand.software}: ${x.as} placed on the marker frame "${on.frame.name}" by ${x.matched} markers, ${x.rms} mm RMS`)
    } catch (err) {
      log(`${brand.software}: not placed on a kept marker frame (${err.message})`)
    }
  }

  /**
   * A brand's scan made into a job: its file and the brand's companions copied in; started unless start is false.
   * cleanFirst: cleaned before it is modelled whatever Settings say (a scan taken whole, Y41).
   * go: how it is started (jobs.js start): asked for by the person here, or on what was agreed to as they pressed "Scan with …".
   */
  async function take(brand, body, { cleanFirst = false, go = { asked: true } } = {}) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    if (Array.isArray(body.pieces)) return takePieces(brand, body, { go })
    const found = watches.get(brand.id).find(body.project, body.rel)
    if (!found) throw Object.assign(new Error(`That scan is no longer in ${brand.software}'s projects.`), { status: 404 })
    const { project, scan } = found
    if (body.fuse != null) return takeFused(brand, project, scan, body, { cleanFirst, go })
    const fromFrames = scan.raw ? null : framesFor(brand, project, scan, body, { cleanFirst })
    if (fromFrames) {
      const job = await takeFromFrames(brand, project, scan, body, { cleanFirst, spacing: fromFrames, go })
      if (job) return job
    }
    const name = `${project.name} · ${scan.name}`
    const cal = forScanner(brand, project.scanner, body)
    const job = makeJob({ ...body, name, calibration: cal.calibration, cleanPreset: cal.cleanPreset }, { source: 'scanner', capture: captureOf(brand, project, scan, cal), cleanFirst: cleanFirst === true })
    await copyIn(brand, job, [[scan.file, path.basename(scan.file)], ...brand.companions(project, scan, job.purpose)], 'the scan')
    recordSource(brand, project, job, path.basename(scan.file))
    await placeOnFrame(brand, job, [{ as: path.basename(scan.file), project }])
    log(`${brand.software}: ${name} taken into job ${job.id}${job.purpose ? ` (${job.purpose})` : ''}`)
    return body.start === false ? job : jobs.start(job.id, go)
  }

  /** A fusion or a check running for each brand: one at a time, since each copies its project's frames and fills the memory. */
  const fusing = new Busy()
  /** Each project's last check (Y71): `${brand}/${project}` → { stamp, result }, good while the project stands as it was. */
  const checks = new Map()
  const stampOf = (brand, project) => `${watches.get(brand.id).projects.get(project.id)?.stampMtime ?? ''}/${project.framesBytes}`
  const projectOf = (brand, id) => watches.get(brand.id).project(id)
  /** A check as the window is given it: the steps without their poses, the scanner's path and the hand choice (Y119). */
  const checkView = (brand, project, r) => ({
    project: project.id,
    frames: r.frames,
    spreadMm: r.spreadMm,
    offLimitMm: r.offLimitMm,
    markers: r.markers ?? null,
    steps: r.steps.map((s) => ({ id: s.id, kind: s.kind, ...(s.by ? { by: s.by } : {}), count: s.frames.length, first: s.frames[0], last: s.frames.at(-1), frames: s.frames, why: s.why, say: s.say })),
    path: r.path ?? [],
    hand: handView(brand, project),
  })

  /**
   * A project's frames checked (Y71) before it is fused again: each frame against what the others saw, read from a copy
   * in the system's temporary folder, deleted after. Kept for the take; asked again of a project unchanged, the same.
   */
  async function checkProject(brand, body) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    const project = projectOf(brand, body?.project)
    if (!project) throw Object.assign(new Error(`That project is no longer in ${brand.software}'s projects.`), { status: 404 })
    if (!brand.openFrames) throw Object.assign(new Error(`This app cannot read the frames ${brand.software} saves.`), { status: 400 })
    if (!project.framesBytes) throw Object.assign(new Error(`${project.name} kept no frames to check: ${brand.software} keeps them only while the project's cache is kept.`), { status: 400 })
    const key = `${brand.id}/${project.id}`
    const stamp = stampOf(brand, project)
    const had = checks.get(key)
    if (had?.stamp === stamp) return checkView(brand, project, had.result)
    if (fusing.has(brand.id)) throw Object.assign(new Error(`A scan of ${brand.software}'s is being fused or checked already: wait for it to finish.`), { status: 409 })
    fusing.add(brand.id)
    const say = (msg) => broadcast({ type: 'scan-fusing', addon: brand.id, project: project.name, checking: true, ...msg })
    let workDir = null
    try {
      workDir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-check-'))
      let told = 0
      say({ done: 0, total: null })
      log(`${brand.software}: checking ${project.name}'s frames`)
      const r = await checkFrames(project.dir, {
        open: brand.openFrames,
        workDir,
        onProgress: ({ done, total }) => {
          if (Date.now() - told < 1000) return
          told = Date.now()
          say({ done, total })
        },
      })
      const left = r.steps.filter((s) => s.kind === 'leave-out').reduce((n, s) => n + s.frames.length, 0)
      const placed = r.steps.filter((s) => s.kind === 'place-again').reduce((n, s) => n + s.frames.length, 0)
      log(`${brand.software}: ${project.name}: ${r.frames} frames checked, spread ${r.spreadMm} mm; ${r.steps.length ? `${r.steps.length} steps proposed, ${left} frames to leave out, ${placed} to place again` : 'every frame lies on the others'}${r.markers ? `; by their markers ${r.markers.placed} of ${r.markers.of} frames placed, ${r.markers.apartMm} mm from ${brand.software}'s places` : ''}`)
      checks.set(key, { stamp, result: r })
      return checkView(brand, project, r)
    } catch (err) {
      throw err.status ? err : Object.assign(new Error(err.code === 'disk-full' ? err.message : `The frames could not be checked: ${err.message}`), { status: err.code === 'disk-full' ? 507 : ['mend-refused', 'frames-unreadable'].includes(err.code) ? 400 : 500 })
    } finally {
      if (workDir) fs.rmSync(workDir, { recursive: true, force: true })
      say({ end: true })
      fusing.delete(brand.id)
    }
  }

  /** A project's hand choice as the window is given it (Y119): { project, out, kept, left, back, at }. */
  function handView(brand, project) {
    const h = hand.get(`${brand.id}/${project.id}`) ?? { out: [], kept: [], at: null }
    return { project: project.id, out: h.out, kept: h.kept, left: countOf(h.out), back: countOf(h.kept), at: h.at }
  }

  /** A project whose frames can be picked by hand: listed, of a brand that reads its frames, and one that kept them. */
  function framedProject(brand, body) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    const project = projectOf(brand, body?.project)
    if (!project) throw Object.assign(new Error(`That project is no longer in ${brand.software}'s projects.`), { status: 404 })
    if (!brand.openFrames) throw Object.assign(new Error(`This app cannot read the frames ${brand.software} saves.`), { status: 400 })
    if (!project.framesBytes) throw Object.assign(new Error(`${project.name} kept no frames: ${brand.software} keeps them only while the project's cache is kept.`), { status: 400 })
    return project
  }

  /**
   * A project's frames left out or put back by hand (Y119): body { project, leave, back, clear } as the route takes it.
   * Where the project stands as it was checked, frames it does not have are passed over, and a frame the check leaves
   * out put back is kept. Kept in the file; returns the hand view.
   */
  function changeHandOf(brand, body) {
    const project = framedProject(brand, body)
    const leave = checkStretches(body.leave, 'frames to leave out')
    const back = checkStretches(body.back, 'frames to put back')
    const key = `${brand.id}/${project.id}`
    const had = checks.get(key)
    const fresh = had && had.stamp === stampOf(brand, project) ? had.result : null
    const checkOut = new Set(fresh ? fresh.steps.filter((s) => s.kind === 'leave-out').flatMap((s) => s.frames) : [])
    const known = fresh?.path ? new Set(fresh.path.map((p) => p[0])) : null
    const was = hand.get(key)
    const now = hand.set(key, changeHand(was, { leave, back, clear: body.clear === true }, { checkOut, known }))
    const v = handView(brand, project)
    if (countOf(was?.out) !== v.left || countOf(was?.kept) !== v.back) log(`${brand.software}: ${project.name}: ${v.left} frames left out by hand, ${v.back} put back where the check leaves them out`)
    return { ...v, at: now.at }
  }

  /** Each project's last marker layout check (Y66): `${brand}/${project}` → { stamp, view }, as checks above. */
  const layouts = new Map()
  /** The last scan thinned to show a layout on (Y66): { key, stamp, body }. One kept: they are megabytes. */
  let shownPoints = null

  /**
   * A project's scan, its points thinned to SHOWN_POINTS, to show its marker layout on (Y66): float32 x, y, z, then
   * nx, ny, nz (0 where it has none). Read afresh only when the scan's file has changed.
   */
  function pointsOf(brand, projectId, rel) {
    const found = watches.get(brand.id).find(projectId, rel)
    if (!found || found.scan.kind !== 'cloud') throw Object.assign(new Error(`That scan is no longer in ${brand.software}'s projects.`), { status: 404 })
    const { scan } = found
    const key = `${brand.id}/${projectId}/${rel}`
    const stamp = `${scan.mtime}/${scan.bytes}`
    if (shownPoints?.key === key && shownPoints.stamp === stamp) return shownPoints
    let cloud
    try {
      cloud = thin(readPointCloud(scan.file), SHOWN_POINTS)
    } catch (err) {
      throw Object.assign(new Error(`${scan.name} could not be read: ${err.message}`), { status: 400 })
    }
    const n = cloud.count
    const out = new Float32Array(6 * n)
    out.set(cloud.positions.subarray(0, 3 * n))
    if (cloud.normals) out.set(cloud.normals.subarray(0, 3 * n), 3 * n)
    shownPoints = { key, stamp, count: n, body: Buffer.from(out.buffer) }
    return shownPoints
  }

  /**
   * A project's marker layout checked (Y66): the markers its scan saw, with what its frames saw of them, read from a
   * copy in the system's temporary folder, deleted after. Asked again of a project unchanged, the same.
   */
  async function checkLayoutOf(brand, body) {
    if (!enabled(brand.id)) throw Object.assign(new Error(offWords(brand)), { status: 403 })
    const project = projectOf(brand, body?.project)
    if (!project) throw Object.assign(new Error(`That project is no longer in ${brand.software}'s projects.`), { status: 404 })
    if (!brand.openFrames || !brand.markerDotsOf) throw Object.assign(new Error(`This app cannot read the markers ${brand.software} saves.`), { status: 400 })
    if (!project.framesBytes) throw Object.assign(new Error(`${project.name} kept no frames to check: ${brand.software} keeps them only while the project's cache is kept.`), { status: 400 })
    const dots = brand.markerDotsOf(project)
    if (!dots?.length) throw Object.assign(new Error(`${project.name} has no list of markers: it was not scanned on markers.`), { status: 400 })
    const key = `${brand.id}/${project.id}`
    const stamp = stampOf(brand, project)
    const had = layouts.get(key)
    if (had?.stamp === stamp) return had.view
    if (fusing.has(brand.id)) throw Object.assign(new Error(`A scan of ${brand.software}'s is being fused or checked already: wait for it to finish.`), { status: 409 })
    fusing.add(brand.id)
    const say = (msg) => broadcast({ type: 'scan-fusing', addon: brand.id, project: project.name, checking: true, ...msg })
    let workDir = null
    try {
      workDir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-layout-'))
      say({ done: 0, total: null })
      const markerSize = brand.markerSize(project) ?? 6
      const r = await layoutOfFrames(project.dir, { open: brand.openFrames, markers: dots, markerSize, workDir, onProgress: ({ done, total }) => say({ done, total }) })
      const count = (q) => r.markers.filter((m) => m.quality === q).length
      const view = {
        project: project.id,
        frames: r.frames,
        reach: r.reach,
        markerMm: markerSize,
        markers: { count: r.markers.length, good: count('good'), fair: count('fair'), poor: count('poor'), unseen: count(null) },
        findings: r.findings.map((f) => ({ kind: f.kind, dots: f.dots.length, ids: f.dots, ...(f.rivalDots ? { rivalIds: f.rivalDots } : {}), at: f.at, ...(f.add ? { add: f.add } : {}), ...(f.frames ? { frames: f.frames } : {}), ...(f.fewest !== undefined ? { fewest: f.fewest } : {}), ...(f.apartMm !== undefined ? { apartMm: f.apartMm } : {}), ...(f.together !== undefined ? { together: f.together } : {}), ...(f.rivalAt ? { rivalAt: f.rivalAt } : {}), say: findingSay(f) })),
        dots: r.markers.map((m) => [...m.p.map((v) => Math.round(v * 100) / 100), GRADES.indexOf(m.quality)]),
      }
      const kinds = {}
      for (const f of r.findings) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1
      log(`${brand.software}: ${project.name}: ${view.markers.count} markers checked over ${r.frames} frames; ${r.findings.length ? Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ') : 'nothing in the layout to change'}; read well ${view.markers.good}, fairly ${view.markers.fair}, poorly ${view.markers.poor}`)
      layouts.set(key, { stamp, view })
      return view
    } catch (err) {
      throw err.status ? err : Object.assign(new Error(err.code === 'disk-full' ? err.message : `The markers could not be checked: ${err.message}`), { status: err.code === 'disk-full' ? 507 : err.code === 'frames-unreadable' ? 400 : 500 })
    } finally {
      if (workDir) fs.rmSync(workDir, { recursive: true, force: true })
      say({ end: true })
      fusing.delete(brand.id)
    }
  }

  /**
   * The point distance a one-click take is fused again at from its project's frames (K78), or null where it is taken
   * as it is: not a one-click take (cleaned with a preset, or pressed whole), { frames: false }, a brand that cannot
   * read the frames, a project that kept none, or a preset that says 0. The preset's fuseMm, else the scan's own
   * distance (a mesh's project's cloud's).
   */
  function framesFor(brand, project, scan, body, { cleanFirst }) {
    if (body.frames === false || !brand.openFrames || !project.framesBytes) return null
    const oneClick = cleanFirst === true || (body.purpose === 'clean' && typeof body.cleanPreset === 'string' && body.cleanPreset.trim())
    if (!oneClick) return null
    const s = settings.get()
    // The preset as forScanner will choose it, read without its changes: the one last used with the scanner's own calibration.
    const kept = project.scanner ? (s.calibration?.list ?? []).find((c) => c.scanner === project.scanner) : null
    const last = kept ? (s.cleaning?.lastFor ?? []).find((x) => x.scanner.toLowerCase() === kept.name.toLowerCase())?.preset : null
    const preset = presetNamed(s.cleaning?.presets, last ?? body.cleanPreset) ?? presetNamed(s.cleaning?.presets, s.cleaning?.preset) ?? presetNamed([], 'standard')
    if (preset?.fuseMm === 0) return null
    const own = scan.kind === 'cloud' ? scan.spacing : project.scans?.find((x) => x.kind === 'cloud')?.spacing
    const mm = Number(preset?.fuseMm || own)
    return mm >= MIN_SPACING && mm <= MAX_SPACING ? mm : null
  }

  /**
   * The one click from a project's frames (K78): its frames checked and every step proposed taken, its marker layout
   * checked, then fused again at spacing mm (takeFused), kept near the program's own scan. A check that cannot be made is left out and said. Returns the
   * job, or null where it could not be fused: the scan is then taken as its program fused it.
   */
  async function takeFromFrames(brand, project, scan, body, { cleanFirst, spacing, go }) {
    let mend = []
    try {
      const c = await checkProject(brand, { project: project.id })
      mend = c.steps.map((x) => x.id)
    } catch (err) {
      log(`${brand.software}: ${project.name}'s frames not checked (${err.message}): fused as they are`)
    }
    let layout = null
    if (project.markers && brand.markerDotsOf) {
      try {
        const v = await checkLayoutOf(brand, { project: project.id })
        layout = { markers: v.markers.count, poor: v.markers.poor, findings: v.findings.length }
      } catch (err) {
        log(`${brand.software}: ${project.name}'s marker layout not checked (${err.message})`)
      }
    }
    try {
      return await takeFused(brand, project, scan, { ...body, fuse: { spacing, mend } }, { cleanFirst, layout, near: true, go })
    } catch (err) {
      log(`${brand.software}: ${project.name} could not be fused again from its frames (${err.message}): the scan taken as ${brand.software} fused it`)
      return null
    }
  }

  /**
   * The steps a take names (fuse.mend), from the project's check as it stands, with the frames left out and put back by
   * hand (Y119): { skip, poses, left, placed, byHand }, or null where nothing changes.
   */
  function mendingFor(brand, project, ids) {
    return handMending(stepsFor(brand, project, ids), hand.get(`${brand.id}/${project.id}`))
  }

  /** The steps a take names (fuse.mend), from the project's check as it stands: { skip, poses }, or null for none. */
  function stepsFor(brand, project, ids) {
    if (ids == null) return null
    if (!Array.isArray(ids) || ids.length > 10000 || ids.some((x) => typeof x !== 'string')) throw Object.assign(new Error('The steps to mend by, as the check named them.'), { status: 400 })
    if (!ids.length) return null
    const had = checks.get(`${brand.id}/${project.id}`)
    if (!had || had.stamp !== stampOf(brand, project)) throw Object.assign(new Error(`Check ${project.name}'s frames again: ${brand.software}'s project has changed since, or was not checked.`), { status: 409 })
    const want = new Set(ids)
    const chosen = had.result.steps.filter((s) => want.has(s.id))
    if (chosen.length !== want.size) throw Object.assign(new Error('A step named is not one the check proposed.'), { status: 400 })
    return mendingOf(chosen)
  }

  /**
   * A project's scan made again from the frames its program saved (Y19), fused at fuse.spacing mm, and taken in as a
   * cloud that keeps how sure each point is (Y20). The project is only read: the brand's reader works from a copy in
   * the job's folder, deleted after. The draft is taken away again where the fusion fails.
   */
  async function takeFused(brand, project, scan, body, { cleanFirst, layout = null, near = false, go }) {
    const spacing = Number(body.fuse?.spacing)
    if (!(spacing >= MIN_SPACING && spacing <= MAX_SPACING)) throw Object.assign(new Error(`A point distance from ${MIN_SPACING} to ${MAX_SPACING} mm, to fuse the scan again.`), { status: 400 })
    if (!brand.openFrames) throw Object.assign(new Error(`This app cannot read the frames ${brand.software} saves.`), { status: 400 })
    if (!project.framesBytes) throw Object.assign(new Error(`${project.name} kept no frames to fuse again: ${brand.software} keeps them only while the project's cache is kept.`), { status: 400 })
    const mending = mendingFor(brand, project, body.fuse?.mend)
    if (fusing.has(brand.id)) throw Object.assign(new Error(`A scan of ${brand.software}'s is being fused or checked already: wait for it to finish.`), { status: 409 })
    fusing.add(brand.id)
    const mm = Number(spacing.toPrecision(3))
    let fine
    try {
      fine = finerOf(body.fuse?.fine, mm)
    } catch (err) {
      fusing.delete(brand.id)
      throw err
    }
    // Named with its own point distance, as Revo Scan names a cloud, "(0.2mm)": the scan's, which a name is read for, left out.
    const own = path.basename(scan.file, path.extname(scan.file)).replace(/\s*\(\s*\d+(?:\.\d+)?\s*mm\s*\)/gi, '').trim()
    const stem = `${own || project.name} again (${mm}mm)`.replace(/[^\w .()-]/g, '_')
    const name = `${project.name} · fused at ${mm} mm${fine ? `, ${fine.spacing} mm in places` : ''}${mending ? ', mended' : ''}`
    let job = null
    try {
      const cal = forScanner(brand, project.scanner, body)
      const { fuse: _fuse, frames: _frames, ...rest } = body
      const fused = { ...scan, kind: 'cloud', file: `${stem}.ply`, spacing: mm }
      job = makeJob({ ...rest, name, calibration: cal.calibration, cleanPreset: cal.cleanPreset }, { source: 'scanner', capture: { ...captureOf(brand, project, fused, cal), fused: true, ...(mending ? { mended: { left: mending.left, placed: mending.placed } } : {}), ...(fine ? { fine: { spacing: fine.spacing, places: fine.places.length } } : {}), ...(layout ? { layout } : {}) }, cleanFirst: cleanFirst === true })
      checkRoom(jobs.dirOf(job.id), project.framesBytes, { what: "a copy of the scan's frames" })
      const compute = settings.get().capture?.compute ?? 'auto'
      const use = await cells(compute)
      let told = 0
      const say = (msg) => broadcast({ type: 'scan-fusing', addon: brand.id, project: project.name, ...msg })
      log(`${brand.software}: fusing ${project.name}'s frames at ${mm} mm, on the ${use.where === 'gpu' ? 'graphics card' : 'processor'}${mending ? `, ${mending.left} frames left out${mending.byHand ? ` (${mending.byHand} by hand)` : ''} and ${mending.placed} placed again` : ''}`)
      const workDir = path.join(jobs.dirOf(job.id), 'fusing')
      let out
      try {
        say({ done: 0, total: null })
        const run = (makeCells) =>
          fuseFrames(project.dir, {
            open: brand.openFrames,
            spacing: mm,
            workDir,
            makeCells,
            fine,
            ...(mending ? { skip: mending.skip, poses: mending.poses } : {}),
            onProgress: ({ done, total }) => {
              if (Date.now() - told < 1000) return
              told = Date.now()
              say({ done, total })
            },
          })
        out = await withFallback(use, compute, run, (err) => log(`${brand.software}: the graphics card could not fuse it (${err.message}) Fusing it on the processor instead.`))
      } finally {
        fs.rmSync(workDir, { recursive: true, force: true })
        say({ end: true })
      }
      let { cloud } = out
      const { info } = out
      // The one click (K78): kept where the program's own scan has points, which its owner may have cut down to the item.
      if (near) {
        try {
          const r = keptNear(cloud, readPointCloud(scan.file), { spacing: mm })
          if (r.cloud.count < cloud.count) log(`${brand.software}: ${(cloud.count - r.cloud.count).toLocaleString('en')} of ${cloud.count.toLocaleString('en')} points fused again lie off ${scan.name} as ${brand.software} kept it (over ${r.reach} mm): left out`)
          if (r.cloud.count) cloud = r.cloud
        } catch (err) {
          log(`${brand.software}: ${scan.name} could not be read to keep the fused points near it (${err.message}): all kept`)
        }
      }
      fs.writeFileSync(jobs.inputPath(job.id, `${stem}.ply`), fusedPly(cloud))
      recordSource(brand, project, job, `${stem}.ply`, mending)
      for (const w of info.warnings) log(`${brand.software}: ${w}`)
      log(`${brand.software}: ${info.frames} frames, ${info.points.toLocaleString('en')} points, fused into ${cloud.count.toLocaleString('en')} at ${mm} mm${fine ? `, ${info.fine.toLocaleString('en')} of them at ${fine.spacing} mm in ${fine.places.length} marked place${fine.places.length > 1 ? 's' : ''},` : ''} in ${(info.ms / 1000).toFixed(1)} s`)
      // The marker list goes with it under the fused file's name, as with the scan's own (companions).
      const companions = brand.companions(project, { ...scan, file: path.join(project.dir, `${stem}.ply`) }, job.purpose)
      if (companions.length) await copyIn(brand, job, companions, 'the scan')
      await placeOnFrame(brand, job, [{ as: `${stem}.ply`, project }])
    } catch (err) {
      if (job) {
        try {
          jobs.remove(job.id)
        } catch {
          /* the draft's folder stays; nothing runs */
        }
      }
      throw err.status ? err : Object.assign(new Error(err.code === 'disk-full' ? err.message : `The scan could not be fused again: ${err.message}`), { status: err.code === 'disk-full' ? 507 : ['fuse-too-fine', 'fuse-refused', 'frames-unreadable', 'card-unavailable'].includes(err.code) ? 400 : 500 })
    } finally {
      fusing.delete(brand.id)
    }
    log(`${brand.software}: ${name} taken into job ${job.id}${job.purpose ? ` (${job.purpose})` : ''}`)
    return body.start === false ? job : jobs.start(job.id, go)
  }

  /**
   * The scanner's temperature when the scan was made (its file's time), and at its calibration, where read (Y88): over
   * the cable, else as the program's project has them.
   */
  const temperatureOf = (brand, project, scan) => {
    const link = links.get(brand.id)
    const r = link?.at(scan.mtime)
    return r ? { scanner: r.scanner, calibrated: link.state().calibration?.scanner ?? null } : (project.temperature ?? null)
  }

  /**
   * The project a scan was taken from, recorded in its job's folder where the project kept its frames (CLEANUP.md K63):
   * a texture is made from its colour pictures when the mesh is written, the frames placed as they were fused.
   */
  function recordSource(brand, project, job, file, mending = null) {
    if (!brand.openFrames || !project.framesBytes) return
    try {
      writeCaptureSource(jobs.dirOf(job.id), { brand: brand.id, dir: project.dir, project: project.name, file, stamp: framesStamp(project.dir), skip: [...(mending?.skip ?? [])], poses: [...(mending?.poses ?? [])] })
    } catch (err) {
      log(`${brand.software}: where ${file} came from not recorded (${err.message}): no texture from its colour pictures`)
    }
  }

  /** What a job keeps of the scan it was taken from (capture.js keptCapture does the checking). */
  const captureOf = (brand, project, scan, cal) => ({
    temperature: temperatureOf(brand, project, scan),
    from: brand.id,
    software: brand.software,
    version: project.version || null,
    kind: scan.kind,
    spacing: scan.kind === 'cloud' ? scan.spacing : null,
    edge: scan.kind === 'mesh' ? scan.spacing : null,
    raw: scan.raw === true,
    ...project.settings,
    markers: Boolean(project.markers),
    markerMm: brand.markerSize(project),
    calibration: cal.how,
  })

  /** Files copied into a draft job, [from, as]; the draft taken away again where they cannot be. */
  async function copyIn(brand, job, files, what) {
    try {
      checkRoom(jobs.dirOf(job.id), files.reduce((s, [f]) => s + fs.statSync(f).size, 0), { what: `a copy of ${what}` })
      for (const [f, as] of files) await fs.promises.copyFile(f, jobs.inputPath(job.id, as))
    } catch (err) {
      try {
        jobs.remove(job.id)
      } catch {
        /* the draft's folder stays; nothing runs */
      }
      throw Object.assign(new Error(err.code === 'disk-full' ? err.message : `${what === 'the scan' ? 'The scan' : 'The scans'} could not be copied from ${brand.software}'s project: ${err.message}`), { status: err.code === 'disk-full' ? 507 : 500 })
    }
  }

  /**
   * Several scans of one part made into one job (CAPTURE.md Y14), body.pieces: [{ project, rel }], two to eight. To
   * clean, all of them in one cleanup with each one's markers (and a marker frame), to be aligned there (K27). To make a
   * part, a pieces job (pieces.js): merged before it is modelled, each placed on the largest by the markers they share
   * or the frame both fit, by shape where neither (capture/pieces.js); a cloud as its project's mesh, since pieces are
   * merged as meshes. The calibration and capture are the largest's.
   */
  async function takePieces(brand, body, { go }) {
    const list = body.pieces
    if (list.length < 2 || list.length > 8) throw Object.assign(new Error('Two to eight scans to take as the pieces of one part.'), { status: 400 })
    const watch = watches.get(brand.id)
    const got = list.map((x) => watch.find(x?.project, x?.rel))
    if (got.some((g) => !g)) throw Object.assign(new Error(`One of those scans is no longer in ${brand.software}'s projects.`), { status: 404 })
    const clean = body.purpose === 'clean'
    // To make a part, pieces are merged as meshes: a cloud stands for its project's mesh, the same scan in the same frame.
    if (!clean) {
      for (const [i, g] of got.entries()) {
        if (g.scan.kind !== 'cloud') continue
        const mesh = g.project.scans.find((x) => x.kind === 'mesh')
        if (!mesh) throw Object.assign(new Error(`${g.project.name} has no mesh yet: make one in ${brand.software}, or clean the scans together first (the cleanup places clouds by their markers).`), { status: 400 })
        got[i] = { ...g, scan: mesh }
      }
    }
    const keys = new Set(got.map((g) => `${g.project.id}/${g.scan.rel}`))
    if (keys.size < got.length) throw Object.assign(new Error('The same scan was given twice.'), { status: 400 })
    // The largest first: the one the run opens and places the others on (pieces.js piecesOf).
    got.sort((a, b) => b.scan.bytes - a.scan.bytes)
    // Each under a name of its own, the stem told apart: the run tells pieces by it.
    const stems = new Set()
    const named = got.map((g) => {
      const base = path.basename(g.scan.file)
      let as = base
      for (let i = 2; stems.has(path.parse(as).name.toLowerCase()); i++) as = `${g.project.name.replace(/[^\w .()-]/g, '_').slice(0, 40)}${i > 2 ? ` ${i - 1}` : ''} ${base}`
      stems.add(path.parse(as).name.toLowerCase())
      return { ...g, as }
    })
    const first = named[0]
    const projects = [...new Set(named.map((g) => g.project.name))]
    const name = `${projects.slice(0, 3).join(' + ')}${projects.length > 3 ? ' …' : ''} · ${named.length} pieces`
    const cal = forScanner(brand, first.project.scanner, body)
    const job = makeJob({ ...body, pieces: !clean, name, calibration: cal.calibration, cleanPreset: cal.cleanPreset }, { source: 'scanner', capture: captureOf(brand, first.project, first.scan, cal) })
    // A companion named after its scan's file is renamed with it; the others (a frame) go once.
    const files = []
    const given = new Set()
    for (const g of named) {
      const stem = path.parse(path.basename(g.scan.file)).name
      files.push([g.scan.file, g.as])
      for (const [f, as] of clean ? brand.companions(g.project, g.scan, 'clean') : []) {
        const own = as.startsWith(stem) ? `${path.parse(g.as).name}${as.slice(stem.length)}` : as
        if (!given.has(own.toLowerCase())) files.push([f, own])
        given.add(own.toLowerCase())
      }
    }
    await copyIn(brand, job, files, 'the scans')
    await placeOnFrame(brand, job, named)
    if (!clean) {
      const frame = named.map((g) => readMarkers(brand.frameOf, g.project)).find((f) => f?.length >= 3) ?? keptFrameOf(brand, named)?.frame.markers.map((m) => m.p) ?? null
      const { pairs, placed } = piecePairsByMarkers(named.map((g) => ({ name: g.as, project: g.project.id, markers: readMarkers(brand.markersOf, g.project) })), frame)
      if (pairs) jobs.setPiecePairs(job.id, pairs)
      const how = { first: 'the one the others are placed on', project: 'in the same project, placed as its file stands', markers: 'placed by its markers', frame: 'placed by the marker frame', shape: 'to be placed by shape' }
      for (const p of placed) log(`${brand.software}: ${p.name}: ${how[p.by]}${p.matched ? ` (${p.matched} markers, ${p.rms} mm RMS)` : ''}`)
    }
    log(`${brand.software}: ${named.length} scans taken into job ${job.id} as the pieces of one part${job.purpose ? ` (${job.purpose})` : ''}`)
    return body.start === false ? job : jobs.start(job.id, go)
  }

  /** The routes: true when answered. send(res, status, body) and readJson(req) as the service has them. */
  async function route(req, res, url, { send, readJson }) {
    const p = url.pathname
    if (p === '/api/scanners' && req.method === 'GET') {
      // Programs not yet looked for are looked for first, so the window knows whether to offer "Scan with …".
      await Promise.all(brands.filter((b) => enabled(b.id) && b.program && !found.has(b.id)).map(lookFor))
      send(res, 200, view())
      return true
    }
    if (p === '/api/scanners/compute' && req.method === 'GET') {
      // The card is asked only once an add-on that fuses is on: until then nothing of it runs.
      if (!brands.some((b) => b.openFrames && enabled(b.id))) {
        send(res, 403, { error: 'No scanner add-on that fuses scans is on: switch one on in Settings → Add-ons.' })
        return true
      }
      const { card: found, why } = await card()
      send(res, 200, { compute: settings.get().capture?.compute ?? 'auto', card: found?.name ?? null, why })
      return true
    }
    if (p === '/api/scanners/fault' && req.method === 'POST') {
      try {
        const body = await readJson(req)
        const text = Buffer.from(await faultOf(body ?? {}), 'utf8')
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': text.length, 'Cache-Control': 'no-store' })
        res.end(text)
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (p === '/api/scanners/markerframes' || p.startsWith('/api/scanners/markerframes/')) {
      try {
        const id = p.split('/')[4]
        if (req.method === 'GET') send(res, 200, id ? kept.get(id) : { frames: kept.list() })
        else if (req.method === 'DELETE' && id) send(res, 200, (kept.remove(id), { ok: true }))
        else if (req.method === 'POST' && id) send(res, 200, kept.change(id, (await readJson(req)) ?? {}))
        else if (req.method === 'POST') {
          const body = (await readJson(req)) ?? {}
          const brand = byId.get(body.addon)
          if (!brand || !enabled(brand.id)) throw Object.assign(new Error(brand ? offWords(brand) : 'No such scanner add-on.'), { status: brand ? 403 : 404 })
          const project = projectOf(brand, body.project)
          if (!project) throw Object.assign(new Error(`That project is no longer in ${brand.software}'s projects.`), { status: 404 })
          // The program's own frame where it measured one, which holds every marker; else those this scan saw.
          const own = readMarkers(brand.frameOf, project)
          const markers = own?.length >= 3 ? own.map((q) => ({ p: q, n: null })) : (readMarkers(brand.markerDotsOf, project) ?? readMarkers(brand.markersOf, project)?.map((q) => ({ p: q, n: null })))
          if (!markers?.length) throw Object.assign(new Error(`${project.name} has no list of markers: it was not scanned on markers.`), { status: 400 })
          send(res, 200, kept.keep({ name: body.name, markers, from: project.name }))
        } else return false
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (p === '/api/scanners/markers' && (req.method === 'POST' || req.method === 'PUT')) {
      if (!brands.some((b) => enabled(b.id))) {
        send(res, 403, { error: 'No scanner add-on is on: switch one on in Settings → Add-ons.' })
        return true
      }
      let cad = null
      try {
        const q = new URL(req.url, 'http://x').searchParams
        const body = req.method === 'POST' ? await readJson(req) : { markerMm: q.get('markerMm') }
        if (req.method === 'PUT') cad = await takeStep(q.get('name'), req, readStep)
        const markerSize = Number(body.markerMm) >= 1 && Number(body.markerMm) <= 25 ? Number(body.markerMm) : 6
        const r = await look('planMarkers', { size: body.size ?? null, faces: cad?.faces ?? null, markerSize }, { log })
        send(res, 200, { ...r, say: planSay(r) })
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      } finally {
        if (cad) fs.rmSync(cad.dir, { recursive: true, force: true })
      }
      return true
    }
    const m = p.match(/^\/api\/scanners\/([^/]+)\/(.+)$/)
    if (!m) return false
    const brand = byId.get(m[1])
    if (!brand) {
      send(res, 404, { error: 'No such scanner add-on.' })
      return true
    }
    // The add-on off: nothing of its program's given out.
    if (!enabled(brand.id)) {
      send(res, 403, { error: offWords(brand) })
      return true
    }
    const pm = m[2].match(/^preview\/([\w.-]+)$/)
    if (pm && req.method === 'GET') {
      // Only a project the watcher has read, and only the picture its brand named.
      const picture = !pm[1].startsWith('.') ? watches.get(brand.id).projects.get(pm[1])?.project?.preview : null
      let st = null
      try {
        st = picture && fs.statSync(picture)
      } catch {
        /* none */
      }
      if (!st?.isFile() || st.size > 8 * 1024 * 1024) {
        send(res, 404, { error: 'This project has no picture.' })
        return true
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': st.size, 'Cache-Control': 'private, max-age=300' })
      fs.createReadStream(picture).pipe(res)
      return true
    }
    if (m[2] === 'take' && req.method === 'POST') {
      try {
        const body = await readJson(req)
        send(res, 200, body?.each !== undefined ? takeEach(brand, body) : jobs.summary(await take(brand, body)))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    const sp = m[2].match(/^points\/([\w.-]+)$/)
    if (sp && req.method === 'GET') {
      try {
        const got = pointsOf(brand, sp[1], new URL(req.url, 'http://x').searchParams.get('rel'))
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': got.body.length, 'X-Count': String(got.count), 'Cache-Control': 'no-store' })
        res.end(got.body)
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'layout' && req.method === 'POST') {
      try {
        send(res, 200, await checkLayoutOf(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    const hp = m[2].match(/^hand\/([\w.-]+)$/)
    if (hp && req.method === 'GET') {
      try {
        send(res, 200, handView(brand, framedProject(brand, { project: hp[1] })))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'hand' && req.method === 'POST') {
      try {
        send(res, 200, changeHandOf(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'check' && req.method === 'POST') {
      try {
        send(res, 200, await checkProject(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'seen' && req.method === 'POST') {
      try {
        send(res, 200, await seenOf(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 500, { error: err.message })
      }
      return true
    }
    if (m[2] === 'cad' && req.method === 'PUT') {
      try {
        const cadName = new URL(req.url, 'http://x').searchParams.get('name')
        if (cadName) named.parts.add(cadName)
        send(res, 200, await seen.setCad(brand, cadName, req))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'cad' && req.method === 'DELETE') {
      seen.clearCad(brand.id)
      send(res, 200, { cad: null })
      return true
    }
    if (m[2] === 'scan' && req.method === 'POST') {
      try {
        send(res, 200, await startScan(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'scan/keep' && req.method === 'POST') {
      try {
        send(res, 200, keepWaiting(brand))
      } catch (err) {
        send(res, err.status ?? 400, { error: err.message })
      }
      return true
    }
    if (m[2] === 'scan/stop' && req.method === 'POST') {
      stopWaiting(brand)
      send(res, 200, { waiting: null })
      return true
    }
    if (m[2] === 'live' && req.method === 'POST') {
      try {
        send(res, 200, await startLive(brand, await readJson(req)))
      } catch (err) {
        send(res, err.status ?? 500, { error: err.message })
      }
      return true
    }
    if (m[2] === 'live' && req.method === 'GET') {
      streams.get(brand.id)?.live?.touch()
      send(res, 200, liveOf(brand))
      return true
    }
    if (m[2] === 'live/preview' && req.method === 'GET') {
      const live = streams.get(brand.id)?.live
      live?.touch()
      const pic = live?.preview()
      // None yet (the stream opening, or none running): nothing, which the window simply waits on.
      if (!pic) {
        res.writeHead(204, { 'Cache-Control': 'no-store' })
        res.end()
        return true
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': pic.data.length, 'X-Width': pic.width, 'X-Height': pic.height, 'Cache-Control': 'no-store' })
      res.end(pic.data)
      return true
    }
    if (m[2] === 'live/record' && req.method === 'POST') {
      const live = streams.get(brand.id)?.live
      if (!live) {
        send(res, 409, { error: 'The scanner is not streaming.' })
        return true
      }
      try {
        const body = await readJson(req)
        const st = live.state()
        fs.mkdirSync(recordingsDir, { recursive: true })
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
        const file = path.join(recordingsDir, `${brand.id}-${st.mode}-${stamp}.raw`)
        const mode = brand.camera.MODES[st.mode]
        checkRoom(recordingsDir, Math.ceil(((Math.min(4, Number(body.seconds) || 1) * 1000) / mode.periodMs) * mode.size[0] * mode.size[1] * 2), { what: 'a recording of the scanner' })
        const r = await live.record(body.seconds, file)
        // What reads it back needs the type: written beside it.
        fs.writeFileSync(`${file}.json`, JSON.stringify({ brand: brand.id, mode: st.mode, format: mode.format, width: mode.size[0], height: mode.size[1], frameBytes: r.frames ? Math.round(r.bytes / r.frames) : 0, ...r, at: new Date().toISOString() }, null, 1))
        log(`${brand.software}: ${r.frames} frames recorded into ${file}${r.skipped ? `, ${r.skipped} left out as the disk fell behind` : ''}`)
        send(res, 200, { file, ...r })
      } catch (err) {
        send(res, err.status ?? (err.code === 'disk-full' ? 507 : 500), { error: err.message })
      }
      return true
    }
    if (m[2] === 'live/stop' && req.method === 'POST') {
      stopLive(brand)
      send(res, 200, liveOf(brand))
      return true
    }
    send(res, 404, { error: 'Unknown API' })
    return true
  }

  return { watches, apply, status, view, take: (id, body) => take(byId.get(id), body), takeEach: (id, body) => takeEach(byId.get(id), body), keep: (id) => keepWaiting(byId.get(id)), retryHeld, check: (id, body) => checkProject(byId.get(id), body), hand: (id, body) => changeHandOf(byId.get(id), body), handOf: (id, project) => handView(byId.get(id), framedProject(byId.get(id), { project })), layout: (id, body) => checkLayoutOf(byId.get(id), body), points: (id, project, rel) => pointsOf(byId.get(id), project, rel), scan: (id, body) => startScan(byId.get(id), body), landed, route, seen: (id, body) => seenOf(byId.get(id), body), stop: () => {
    seen.stop()
    watches.forEach((w) => w.stop())
    links.forEach((l) => l.stop())
    links.clear()
    streams.forEach((s) => s.live?.stop())
    brands.forEach((b) => line.drop(b.id))
  } }
}
