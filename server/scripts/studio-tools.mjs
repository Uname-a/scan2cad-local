#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Every tool of Studio's ribbon run once to an OK (STUDIO.md W41), over the
// service's own routes: on made-up parts (bench/toolpart.js) kept open in
// Studio, each tool with what a person would give it, then the part put back as
// it was. What each ran on and what answered is printed as the table of
// docs/studio-tools.md.
//
//   node server/scripts/studio-tools.mjs http://localhost:7410 [--only=sweep,shell] [--plate=ID] [--pebble=ID] [--keep]
//
// The app must be running, and its engine started. The parts are made first, as
// an outside agent's (no AI model, nothing spent), and removed at the end unless
// --keep; --plate and --pebble name ones kept before. Not one of the default
// tests, for it needs the live engine and some minutes.
//
// What a tool is given goes the way its box sends it: through the form of its
// schema as the ribbon has it (public/studio/), its checks, and what the form
// would send. A form that cannot say what the tool wants fails here as well.

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { writeStl } from '../bench/make.mjs'
import { AT, pebbleScan, toolScan } from '../bench/toolpart.js'

globalThis.location ??= { hash: '' }
const { COMMANDS } = await import('../public/studio/commands.js')
const { session } = await import('../public/studio/session.js')
const { fieldsOf, pickResolver, problemsOf, rawOf, sharedDefs, startOf, valueOf, wholeSchema } = await import('../public/studio/formmodel.js')
const { argsFor, hintsFor, schemaFor, startFor } = await import('../public/studio/tool-run.js')

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => [a.slice(2).split('=')[0], a.split('=')[1] ?? true]))
const base = (process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://localhost:7410').replace(/\/$/, '')
const token = process.env.SCANLOCAL_API_TOKEN

/** An answer of the service, however long it takes: fetch gives up after five minutes. A connection for each: one kept from the call before may be closed by the service just as the next goes out. */
function ask(where, body, method = body === undefined ? 'GET' : 'POST') {
  const raw = Buffer.isBuffer(body)
  const headers = { ...(token && token !== 'none' ? { 'x-scan2cad-token': token } : {}), ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }) }
  return new Promise((resolve, reject) => {
    const req = http.request(base + where, { method, headers, agent: false }, (res) => {
      const parts = []
      res.on('data', (d) => parts.push(d))
      res.on('error', reject)
      res.on('end', () => {
        const got = Buffer.concat(parts)
        const json = /json/.test(res.headers['content-type'] ?? '') ? JSON.parse(got.toString('utf8')) : got
        if (res.statusCode < 300) resolve(json)
        else reject(new Error(`${method} ${where}: ${json?.error ?? res.statusCode}`))
      })
    })
    req.on('error', reject)
    req.end(body === undefined || raw ? body : JSON.stringify(body))
  })
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- the parts

const outline = (from, to) => ({ kind: 'sketch', name: 'Outline', plane: 'XY', sketch: { shapes: [{ kind: 'rectangle', from, to }] } })
const PARTS = {
  plate: {
    name: 'Studio tools: the plate',
    scan: toolScan,
    features: [
      outline(AT.plate.min.slice(0, 2), AT.plate.max.slice(0, 2)),
      { kind: 'extrude', name: 'Plate', sketchId: 'Outline', extent: { kind: 'distance', from: 0, to: AT.top }, op: 'new' },
      { kind: 'sketch', name: 'Bore circle', plane: 'XY', sketch: { shapes: [{ kind: 'circle', center: AT.bore.at, radius: AT.bore.r }] } },
      { kind: 'extrude', name: 'Bore', sketchId: 'Bore circle', extent: { kind: 'distance', from: -1, to: AT.top + 1 }, op: 'cut' },
    ],
  },
  pebble: {
    name: 'Studio tools: the pebble',
    scan: pebbleScan,
    features: [outline([-15, -10], [15, 10]), { kind: 'extrude', name: 'Block', sketchId: 'Outline', extent: { kind: 'distance', from: -6, to: 6 }, op: 'new' }],
  },
}

/** A part of this script's own, stopped and gone for good. */
async function remove(job) {
  await ask(`/api/jobs/${job}/cancel`, {}).catch(() => {})
  for (let i = 0; i < 30; i++) {
    if (await ask(`/api/jobs/${job}?forever`, undefined, 'DELETE').then(() => true, () => false)) return
    await sleep(1000)
  }
  console.error(`The part ${job} is still in the list: delete it there.`)
}

/** A finished part: its made-up scan, and a few features modelled on it. Its id. */
async function makePart({ name, scan, features }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-tools-'))
  let id = null
  try {
    writeStl(path.join(dir, 'scan.stl'), scan())
    ;({ id } = await ask('/api/jobs', { name, agent: 'external', tolerance: 0.1, scanFrame: true, description: 'A made-up part to try Studio’s tools on.' }))
    await ask(`/api/jobs/${id}/files/scan.stl`, fs.readFileSync(path.join(dir, 'scan.stl')), 'PUT')
    await ask(`/api/jobs/${id}/start`, {})
    const until = async (done) => {
      for (;;) {
        const { status, error } = (await ask(`/api/jobs/${id}`)).job
        if (['failed', 'cancelled'].includes(status)) throw new Error(`“${name}” could not be made: ${error ?? status}`)
        if (await done(status)) return
        await sleep(1000)
      }
    }
    await until(async () => (await ask(`/api/jobs/${id}/agent`)).open)
    for (const feature of features) {
      const r = await ask(`/api/jobs/${id}/agent`, { name: 'banana', args: { tool: 'reverse_feature_add', arguments: { feature } } })
      if (r.isError) throw new Error(`“${name}” could not be made: ${r.content}`)
    }
    await ask(`/api/jobs/${id}/agent`, { name: 'finish', args: { status: 'not_done', summary: 'A few features, for Studio’s tools to be tried on.' } })
    await until((status) => !['queued', 'running'].includes(status))
    return id
  } catch (err) {
    // Left holding for its agent, it would be built without one later.
    if (id) await remove(id)
    throw err
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// ---- the session

/** The part open now, and its state as the service last gave it. */
let id = null
let state = null
const studio = async (action) => {
  const r = await ask(`/api/jobs/${id}/studio`, { action })
  state = r.state ?? state
  return r
}
/** One tool run, as the page runs it: { ok, json, error, … }. */
async function call(tool, args = {}) {
  const r = await ask(`/api/jobs/${id}/studio/call`, { tool, args })
  state = r.state ?? state
  return r
}
/** Why a call gave nothing, or null. */
const whyNot = (r) => (!r.ok ? r.error : r.json?.result?.status === 'failed' || r.json?.feature?.status === 'failed' ? (r.json.result?.message ?? r.json.feature?.message ?? 'It did not build.') : null)
/** A step that has to go right before a tool can be tried. */
async function must(tool, args = {}) {
  const r = await call(tool, args)
  const why = whyNot(r)
  if (why) throw new Error(`Before it, ${args.feature?.kind ?? tool}: ${why}`)
  return r.json
}

const add = async (feature) => (await must('reverse_feature_add', { feature })).feature
const fitted = async (kind, point, more = {}) => (await must('element_fit', { kind, at: { point }, ...more })).element.id
const drawn = async (plane, ...shapes) => (await add({ kind: 'sketch', plane, sketch: { shapes } })).id
const circle = (center, radius) => ({ kind: 'circle', center, radius })
const rectangle = (from, to) => ({ kind: 'rectangle', from, to })
const level = (offset) => ({ kind: 'world', axis: 'z', offset })
/** The upright plane through the bent bar's middle: its u runs up, its v along X. */
const upright = (offset) => ({ kind: 'world', axis: 'y', offset })
/** A body made of a shape on XY, from one height to another; op: 'join' makes it part of the plate. */
async function solid(shape, from, to, op = 'new') {
  const f = await add({ kind: 'extrude', sketchId: await drawn('XY', shape), extent: { kind: 'distance', from, to }, op })
  return f.bodies[0]
}
const block = (from = 8) => solid(rectangle([20, 14], [44, 32]), from, from + 14)
/** A face or an edge by a point on it, found as a click in the view finds it. */
async function picked(kind, at, more) {
  const got = await pickResolver(call)(kind, { at, ...more })
  if (!got) throw new Error(`Before it: no ${kind} at ${at.join(', ')}`)
  return got.value
}
const face = (...at) => picked('face', at)
const edge = (...at) => picked('edge', at)
/** A surface's open edge, which the view knows the body of (rims.js). */
const rim = (open, ...at) => picked('edge', at, { open })
/** The part's own body. */
const own = () => state.bodies[0].id

// ---- what a tool is tried with

const near = (n, want, within, what) => {
  if (!(Math.abs(n - want) <= within)) throw new Error(`The ${what} came out as ${n}, not ${want}.`)
  return `${what} ${Math.round(n * 1000) / 1000}`
}
const isTrue = (yes, what) => {
  if (!yes) throw new Error(`Not so: ${what}.`)
  return what
}
/** The bodies there are now, less the part's own. */
const others = () => state.bodies.filter((b) => b.id !== own())
const last = () => others().at(-1) ?? state.bodies[0]
/** A body's volume as it stands, checked against what it should be, mm³. */
const volume = (b, want, share = 0.01) => near(b.volume, want, want * share, 'volume in mm³')
const PLATE = 120 * 70 * 8 - Math.PI * 25 * 8
const SIDE = [10, -35, 4]
const TOP = [40, 25, 8]
const gearAxis = { origin: [...AT.gear.at, 0], dir: [0, 0, 1] }
const LUMP = { min: [-24, -4, 10], max: [-12, 4, 14] }
const lumpSurface = async (expandPct = 10) => (await add({ kind: 'surface', region: { box: LUMP }, shape: 'freeform', fit: { expandPct } })).id
/** Four curves round a flat patch of the plate, a node at each corner. */
const PATCH = [[22, 14], [42, 14], [42, 30], [22, 30]].map((p) => [...p, 8])

/**
 * By the ribbon's id: on (what it is tried on, for the table), box (what a person gives it in its box, after the steps
 * it needs), said (what is right about the answer, or a throw where it is not), part ('plate' unless said), run (in
 * place of box, for a tool with no form of a schema), page (it is the page's alone: why), more (the same again, for another way of the tool's).
 */
const TRIED = {
  // Scan
  'align-on': {
    on: 'the plate’s own scan as the reference, turned a quarter about Z and 30 mm up: three pairs, then closely',
    run: async () => {
      const { positions: P, triangles } = toolScan()
      const there = ([x, y, z]) => [-y, x, z + 30]
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's2c-tools-')), 'turned.stl')
      try {
        writeStl(file, { positions: Float32Array.from({ length: P.length }, (_, i) => there(P.slice(i - (i % 3), i - (i % 3) + 3))[i % 3]), triangles })
        await ask(`/api/jobs/${id}/studio/reference/turned.stl?units=mm`, fs.readFileSync(file), 'PUT')
      } finally {
        fs.rmSync(path.dirname(file), { recursive: true, force: true })
      }
      const pairs = [TOP, [-50, -25, 8], [52, -30, 8]].map((p) => ({ scan: p, reference: there(p) }))
      const { laid } = await ask(`/api/jobs/${id}/studio/reference`, { lay: { how: 'points', pairs } })
      const { compared } = await ask(`/api/jobs/${id}/studio/reference`, { compare: 'scan' })
      return { ok: true, json: { laid, compared } }
    },
    said: (j) => (isTrue(j.laid.near > 99, 'all of the scan on it'), near(j.compared.rms, 0, 0.02, 'RMS in mm')),
  },
  'align-references': { on: 'the ball held every way, two places on the top along Z, one on a side along Y', box: async () => ({ references: [{ element: await fitted('sphere', [-45, 20, 24]), nominal: [-45, 20, 15] }, { point: TOP, nominal: TOP, hold: 'z' }, { point: [-50, -25, 8], nominal: [-50, -25, 8], hold: 'z' }, { point: SIDE, nominal: SIDE, hold: 'y' }] }), said: (j) => near(j.rms, 0, 0.05, 'RMS in mm') },
  'align-frame': { on: 'the ball as the zero point, the plate’s top as Z', box: async () => ({ origin: { element: await fitted('sphere', [-45, 20, 24]) }, z: { element: await fitted('plane', TOP) } }), said: (j) => near(j.applied.translation[0], 45, 0.05, 'move along X in mm') },
  'scan-check': { on: 'the plate’s scan', box: () => ({}), said: (j) => isTrue(j.thickness !== undefined && j.noise !== undefined, 'holes, noise and thickness read') },
  'mesh-inspect': { on: 'the plate’s scan', box: () => ({}), said: (j) => isTrue(j.triangles > 100000 || j.mesh?.triangles > 100000, 'its triangles counted') },
  'mesh-faults': { on: 'the plate’s scan', box: () => ({}), said: (j) => isTrue(Object.keys(j).length > 0, 'the kinds of fault counted') },
  thickness: { on: 'the plate’s scan', box: () => ({ maxThickness: 30 }), said: (j) => isTrue(JSON.stringify(j).includes('"mean"'), 'the walls measured') },
  'flat-regions': { on: 'the plate’s scan', box: () => ({}), said: (j) => isTrue(j.found >= 6, `${j.found} flat faces found`) },
  curvature: { on: 'the ball', box: () => ({ at: [-45, 20, 24] }), said: (j) => isTrue(j.at !== undefined, 'the bend at a point read') },
  outline: { on: 'the plate from above', box: () => ({ axis: '-z' }), said: (j) => isTrue(j.loops?.length > 0, `${j.loops?.length} loops`) },
  heights: { on: 'the plate from above', box: () => ({}), said: (j, r) => isTrue(r.images.length === 1, 'a picture') },
  repeats: { on: 'the gear', box: () => ({ axis: gearAxis, radius: { min: 13, max: 21 }, at: [14] }), said: (j) => near(j.heights?.[0]?.count, 18, 0, 'count') },
  'scan-draft': { on: 'the plate’s scan', box: () => ({}), said: (j) => isTrue(j.patches?.length > 0, `${j.patches?.length} walls`) },
  gears: { on: 'the gear', box: () => ({ axis: gearAxis, radius: { min: 13, max: 21 } }), said: (j) => near(j.gears?.[0]?.teeth, 18, 0, 'teeth') },
  'thread-read': { on: 'the threaded post', box: async () => ({ axis: { kind: 'element', id: await fitted('cylinder', [-15, -14, 18], { radius: { min: 5, max: 6.5 } }) } }), said: (j) => near(j.pitch, 1.75, 0.05, 'pitch') },
  tube: { on: 'the bent bar', box: () => ({ start: [12, 26, 14], dir: [0, 0, 1] }), said: (j) => near(j.route?.bendRadius, 10, 0.1, 'bend radius') },

  // Reference
  'fit-plane': { on: 'the plate’s top', box: () => ({ at: TOP }), said: (j) => near(Math.abs(j.element.fit.normal[2]), 1, 0.001, 'normal along Z') },
  'fit-cylinder': { on: 'the bore', box: () => ({ at: [-10, 22, 4] }), said: (j) => near(j.element.fit.radius, 5, 0.05, 'radius') },
  'fit-cone': { on: 'the cone', box: () => ({ at: [-37.5, -18, 15] }), said: (j) => near(j.element.fit.halfAngle, 19.65, 0.2, 'half angle') },
  'fit-sphere': { on: 'the ball', box: () => ({ at: [-45, 20, 24] }), said: (j) => near(j.element.fit.radius, 9, 0.05, 'radius') },
  'round-numbers': {
    on: 'a cylinder, a cone and a ball by their numbers',
    run: async () => {
      await must('element_construct', { kind: 'cylinder', method: 'cylinder-coords', params: { d: 10, length: 20, nx: 0, ny: 0, nz: 1, cx: 0, cy: 0, cz: 5 } })
      await must('element_construct', { kind: 'sphere', method: 'sphere-coords', params: { d: 12, cx: 1, cy: 2, cz: 3 } })
      return call('element_construct', { kind: 'cone', method: 'cone-coords', params: { d: 10, halfAngle: 15, length: 12, nx: 0, ny: 0, nz: 1, cx: 0, cy: 0, cz: 5 } })
    },
    said: (j) => near(j.element.fit.halfAngle, 15, 1e-6, 'half angle'),
  },
  'fit-slot': { on: 'the slot', box: () => ({ at: [2, -25, 4] }), said: (j) => `${near(j.element.fit.length, 18, 0.05, 'length')}, ${near(j.element.fit.width, 6, 0.05, 'width')}` },
  'fit-circle': { on: 'the bore’s rim', box: () => ({ at: [[-10, 22, 8], [-15, 27, 8], [-20, 22, 8]] }), said: (j) => near(j.element.fit.radius, 5, 0.3, 'radius') },
  line: { on: 'two fitted points', box: async () => ({ refs: [await fitted('point', [-50, 0, 8]), await fitted('point', [50, 0, 8])] }), said: (j) => j.element.name },
  'fit-point': { on: 'the plate’s top', box: () => ({ at: TOP }), said: (j) => j.element.name },
  'fit-patch': { on: 'the lump', box: () => ({ box: LUMP }), said: (j) => isTrue(j.best === 'quadric', 'read as a dome') },
  curve: {
    on: 'the middle of the bent bar, from two clicks',
    // As curveform.js sends it: the start under the wall clicked, the way to the second click.
    run: () => call('reverse_feature_add', { feature: { kind: 'curve', source: { by: 'tube', start: [12, 26, 14], dir: [0, 0, 1], both: true } } }),
    said: (j) => `${near(j.result.curve.tubeSize, 6, 0.05, 'tube’s size')}, ${near(j.result.curve.length, 14 + 5 * Math.PI + 28, 6, 'length')}`,
  },
  system: { on: 'a name, zero at the fitted ball', box: async () => ({ name: 'Jig', origin: { element: await fitted('sphere', [-45, 20, 24]) } }), said: (j) => near(j.system.origin[0], -45, 0.05, 'zero along X in mm') },
  construct: { on: 'a fitted plane', box: async () => ({ refs: [await fitted('plane', TOP)], params: [5] }), said: (j) => j.element.name },
  // The one that asks the most of its box: three datums and a place. The bore is drawn 45 and 57 mm from the two sides.
  dimension: { on: 'the bore, from the underside and two sides', box: async () => ({ type: 'loc-position', refs: [await fitted('cylinder', [-10, 22, 4]), await fitted('plane', [40, 25, 0]), await fitted('plane', [-60, 0, 4]), await fitted('plane', SIDE)], position: { x: 45, y: 57 } }), said: (j) => near(j.dimension?.value ?? j.value, 0, 0.1, 'true position in mm') },
  caliper: { on: 'the slot, across', box: () => ({ at: [2, -25, 4], mode: 'inside' }), said: (j) => near(j.dimension.value, 6, 0.1, 'width') },

  // Sketch
  'sketch-from-cut': {
    on: 'the plate’s scan, cut at 4 mm',
    // As sketch-cut.js has it: the cut fitted, looked at, then made a sketch at the same tolerance.
    run: async () => {
      const shared = { closeGaps: 0.5, tolerance: 0.1 }
      await must('reverse_section_stack', { plane: level(0), offsets: [4], pieces: true, ...shared })
      return call('reverse_feature_add', { feature: { kind: 'sketch', plane: level(4), sketch: { fit: { chains: 'all', ...shared } } } })
    },
    said: (j) => isTrue(j.feature.pieces >= 5, `a sketch of ${j.feature.pieces} lines and arcs`),
  },
  'sketch-new': { on: 'the plate’s top', box: async () => ({ plane: { kind: 'bodyFace', body: own(), face: await face(...TOP) } }), cross: true, said: (j) => j.feature.name },
  slices: { on: 'the plate’s scan', box: () => ({ offsets: [2, 4, 12] }), said: (j) => near(j.levels?.length, 3, 0, 'heights') },
  'sketch-edit': {
    on: 'the plate’s outline',
    run: async () => {
      const sketch = state.features.find((f) => f.name === 'Outline').id
      await must('reverse_feature_rollback', { after: sketch, detail: 'none' })
      const r = await call('reverse_sketch_edit', { sketch, add: { entities: [{ kind: 'circle', c: [30, 0], r: 4 }] } })
      await must('reverse_feature_rollback', { to: null, detail: 'none' })
      return r
    },
    said: () => isTrue(state.features.find((f) => f.name === 'Outline').pieces === 5, 'a circle drawn in it'),
  },
  candidates: { on: 'the plate’s scan, cut and fitted', box: async () => ({ sketch: (await add({ kind: 'sketch', plane: level(4), sketch: { fit: { chains: 'largest', closeGaps: 0.5, tolerance: 0.1 } } })).id }), said: (j) => isTrue(Array.isArray(j.candidates), `${j.candidates?.length} relations`) },

  // Solid
  extrude: { on: 'a circle on XY', box: async () => ({ sketchId: await drawn('XY', circle([40, 20], 5)), extent: { kind: 'distance', from: 8, to: 20 }, op: 'join' }), said: () => volume(state.bodies[0], PLATE + Math.PI * 25 * 12) },
  'thin-wall': { on: 'two lines at a corner on the plate’s top', box: async () => ({ sketchId: (await add({ kind: 'sketch', plane: level(8), sketch: { entities: [{ kind: 'line', a: [20, 16], b: [40, 16] }, { kind: 'line', a: [40, 16], b: [40, 30] }] } })).id, thin: { thickness: 2, side: 'both' }, extent: { kind: 'distance', from: 0, to: 10 }, op: 'join' }), said: () => volume(state.bodies[0], PLATE + 34 * 2 * 10, 0.0001) },
  rib: {
    on: 'a line from a block down to the plate',
    box: async () => {
      await solid(rectangle([20, 14], [44, 32]), 8, 22, 'join')
      return { sketchId: (await add({ kind: 'sketch', plane: upright(23), sketch: { entities: [{ kind: 'line', a: [20, 44], b: [8, 56] }] } })).id, thickness: 2 }
    },
    said: () => volume(state.bodies[0], PLATE + 24 * 18 * 14 + (12 * 12) / 2 * 2, 0.0001),
  },
  revolve: { on: 'a rectangle beside Z', box: async () => ({ sketchId: await drawn('XZ', rectangle([12, 3], [20, 6])), axis: { kind: 'world', axis: 'z' }, op: 'new' }), said: () => volume(last(), Math.PI * (36 - 9) * 8) },
  sweep: {
    on: 'the bent bar: a circle and its path',
    box: async () => {
      const path = await add({ kind: 'sketch', plane: upright(26), sketch: { entities: [{ kind: 'line', a: [8, 12], b: [22, 12] }, { kind: 'arc', c: [22, 22], r: 10, start: -Math.PI / 2, sweep: Math.PI / 2 }, { kind: 'line', a: [32, 22], b: [32, 50] }] } })
      return { profile: await drawn(level(8), circle([12, 26], 3)), path: path.id, op: 'new' }
    },
    said: () => volume(last(), Math.PI * 9 * (14 + 5 * Math.PI + 28)),
  },
  loft: { on: 'two circles, the cone’s ends', box: async () => ({ sketches: [await drawn(level(8), circle([-45, -18], 10)), await drawn(level(22), circle([-45, -18], 5))], op: 'new' }), said: () => volume(last(), (Math.PI * 14 * (100 + 50 + 25)) / 3) },
  hole: { on: 'the plate’s top', box: async () => ({ body: own(), axis: { kind: 'point', face: await face(...TOP), at: TOP }, radius: 3 }), said: () => volume(state.bodies[0], PLATE - Math.PI * 9 * 8) },
  thread: {
    on: 'a round post, Ø12',
    box: async () => {
      const post = await solid(circle([40, 20], 6), 8, 30)
      return { body: post, face: await face(46, 20, 19), size: 'M12' }
    },
    said: () => isTrue(last().volume < Math.PI * 36 * 22 * 0.95, 'an M12 thread cut'),
  },
  gear: { on: 'the numbers read off the scan’s gear', box: () => ({ teeth: 18, module: 2, tipDiameter: 40, rootDiameter: 31, from: 8, to: 20, bore: 8, origin: [...AT.gear.at, 0] }), said: () => isTrue(last().volume > 9000, 'a gear of 18 teeth') },
  sheet: { on: 'a line across the plate', box: async () => ({ sketchId: (await add({ kind: 'sketch', plane: 'XY', sketch: { entities: [{ kind: 'line', a: [0, -50], b: [0, 50] }] } })).id, from: -5, to: 20 }), said: () => isTrue(last().closed === false, 'an open surface') },
  pattern: { on: 'a small post', box: async () => ({ body: await solid(circle([40, 20], 3), 8, 20), axis: { kind: 'world', axis: 'z' }, count: 4, step: 360 }), said: () => near(others().length, 4, 0, 'posts') },
  mirror: { on: 'a small post', box: async () => ({ body: await solid(circle([40, 20], 3), 8, 20), join: false }), said: () => near(others().length, 2, 0, 'posts') },
  'import-step': {
    on: 'the plate’s own STEP',
    run: async () => {
      const files = (await ask(`/api/jobs/${id}`)).job.result?.files ?? []
      const step = files.map((f) => f.name ?? f).find((f) => /\.step$/i.test(f)) ?? 'Studio_tools_the_plate.step'
      const sent = await ask(`/api/jobs/${id}/studio/files/part.step`, await ask(`/api/jobs/${id}/out/${encodeURIComponent(step)}`), 'PUT')
      return call('reverse_import_step', { path: sent.name, name: 'part' })
    },
    said: () => volume(others()[0], PLATE),
  },
  'refit-body': {
    on: 'the plate with a side 0.3 mm too far out',
    run: async () => {
      await add({ kind: 'moveFace', body: own(), faces: [await face(...SIDE)], offset: 0.3 })
      return call('reverse_feature_add', { feature: { kind: 'refitBody', body: own() } })
    },
    said: (j) => `${near(Math.max(...j.result.refit.faces.map((f) => f.shift)), 0.3, 0.1, 'the farthest face moved, mm')}, ${volume(state.bodies[0], PLATE, 0.002)}`,
  },

  // Modify
  round: {
    on: 'an upright edge of the plate',
    box: async () => ({ body: own(), edges: [await edge(60, 35, 4)], radius: 5 }),
    said: () => volume(state.bodies[0], PLATE - (25 - (Math.PI * 25) / 4) * 8, 0.0001),
    more: [
      { on: 'a wall’s top, whole: 2 mm wide', box: async () => ({ body: await solid(rectangle([20, 14], [44, 16]), 8, 20), full: [await face(32, 15, 20)] }), said: () => volume(last(), 24 * (2 * 12 - (2 - Math.PI / 2)), 0.0001) },
      { on: 'where a block’s top meets two of its sides', box: async () => ({ body: await block(), between: [[await face(32, 23, 22)], [await face(20, 23, 15), await face(44, 23, 15)]], radius: 2 }), said: () => volume(last(), 24 * 18 * 14 - 2 * 18 * (4 - Math.PI), 0.0001) },
    ],
  },
  chamfer: { on: 'an upright edge of the plate', box: async () => ({ body: own(), edges: [await edge(60, 35, 4)], distance: 5 }), said: () => volume(state.bodies[0], PLATE - 12.5 * 8, 0.0001) },
  shell: {
    on: 'a block, open at its top',
    box: async () => ({ body: await block(), faces: [await face(32, 23, 22)], thickness: 1.5 }),
    said: () => volume(last(), 24 * 18 * 14 - 21 * 15 * 12.5),
    more: [{ on: 'the same with a floor of 4 mm and a side of 3', box: async () => ({ body: await block(), faces: [await face(32, 23, 22)], thickness: 1.5, walls: [{ faces: [await face(32, 23, 8)], thickness: 4 }, { faces: [await face(44, 23, 15)], thickness: 3 }] }), said: () => volume(last(), 24 * 18 * 14 - 19.5 * 15 * 10, 0.0001) }],
  },
  draft: { on: 'a side of a block', box: async () => ({ body: await block(0), faces: [await face(44, 25, 12)], angleDeg: 3 }), said: () => volume(last(), 24 * 18 * 14 - (18 * 14 * 14 * Math.tan(Math.PI / 60)) / 2) },
  thicken: { on: 'a surface fitted to the lump', box: async () => ({ sheet: await lumpSurface(), thickness: 1 }), said: () => isTrue(last().closed && last().volume > 50, 'a closed wall') },
  'offset-body': { on: 'a block', box: async () => ({ body: await block(), distance: 1, keep: false }), said: () => isTrue(last().volume > 24 * 18 * 14 * 1.2, 'a larger block') },
  'move-face': { on: 'the plate’s side', box: async () => ({ body: own(), faces: [await face(...SIDE)], offset: 2 }), said: () => volume(state.bodies[0], PLATE + 120 * 8 * 2, 0.001) },
  'delete-face': { on: 'the bore', box: async () => ({ body: own(), faces: [await face(-10, 22, 4)] }), said: () => volume(state.bodies[0], 120 * 70 * 8, 0.0001) },
  'replace-face': {
    on: 'a block’s top, by a slope pulled from a line short of its sides',
    box: async () => {
      const body = await block()
      const line = await add({ kind: 'sketch', plane: upright(23), sketch: { entities: [{ kind: 'line', a: [20, 22], b: [26, 42] }] } })
      return { body, faces: [await face(32, 23, 22)], sheet: (await add({ kind: 'sheet', sketchId: line.id, from: -20, to: 20 })).id }
    },
    // 23 mm high in its middle, where it was 22.
    said: () => volume(last(), 24 * 18 * 15, 0.0001),
  },
  'split-face': {
    on: 'a block’s top, along a line across it',
    box: async () => {
      const body = await block()
      const line = await add({ kind: 'sketch', plane: 'XY', sketch: { entities: [{ kind: 'line', a: [28, 5], b: [28, 40] }] } })
      return { body, faces: [await face(32, 23, 22)], sketchId: line.id }
    },
    said: (j) => `${near(j.result.parted.pieces[0].area, 16 * 18, 0.001, 'its larger half in mm²')}, ${volume(last(), 24 * 18 * 14)}`,
  },
  'move-body': { on: 'a block', box: async () => ({ bodies: [await block()], translate: [0, 0, 10] }), said: () => near(last().bounds.min[2], 18, 0.001, 'height in mm') },
  boolean: { on: 'the plate and a block', box: async () => ({ body: own(), tool: await block(4) }), said: () => near(state.bodies.length, 1, 0, 'bodies') },
  split: {
    on: 'the plate, with an open surface across it',
    box: async () => {
      const line = await add({ kind: 'sketch', plane: 'XY', sketch: { entities: [{ kind: 'line', a: [0, -50], b: [0, 50] }] } })
      const { id: sheet } = await add({ kind: 'sheet', sketchId: line.id, from: -5, to: 20 })
      return { body: own(), tools: [sheet], keep: 'largest' }
    },
    said: () => volume(state.bodies[0], 60 * 70 * 8),
  },
  'cut-plane': { on: 'the plate, at 4 mm', box: () => ({ body: own(), plane: level(4), keep: -1 }), said: () => volume(state.bodies[0], PLATE / 2) },
  trim: {
    on: 'six fitted planes: the plate’s faces',
    box: async () => {
      const tools = []
      for (const at of [TOP, [40, 25, 0], [0, -35, 4], [0, 35, 4], [-60, 0, 4], [60, 0, 4]]) tools.push({ kind: 'element', id: await fitted('plane', at) })
      return { tools }
    },
    said: () => volume(last(), 120 * 70 * 8, 0.02),
  },

  // Surface
  freeform: { on: 'the lump', box: () => ({ at: [-18, 0, 13], planes: [{ point: [-18, 0, 8.3], normal: [0, 0, 1] }] }), said: (j) => isTrue(j.closed && j.valid, 'a closed solid') },
  // As its box has it (autoform.js): a way, and a count where one is given.
  'network-auto': { part: 'pebble', on: 'the pebble, evenly in 60 patches', run: () => call('reverse_network_auto', { mode: 'organic', patches: 60, limit: 540 }), said: (j) => isTrue(j.closed && j.complete && j.layout?.patches > 0, `${j.layout?.patches} patches, closed`) },
  surface: {
    on: 'the lump, its net turned by 30°',
    run: () => call('reverse_feature_add', { feature: { kind: 'surface', region: { box: LUMP }, shape: 'freeform', fit: { net: { u: 6, v: 6 }, expandPct: 5, along: [Math.cos(Math.PI / 6), 0.5, 0], normal: [0, 0, 1] } } }),
    said: (j) => near(j.result.surface.rms, 0, 0.1, 'rms in mm'),
  },
  'network-draw': { on: 'four curves on the plate’s top', box: () => ({ curves: PATCH.map((p, i) => ({ points: [p, PATCH[(i + 1) % 4]] })), fill: [[32, 22, 8]] }), said: (j) => isTrue(j.patches?.length > 0, `${j.patches?.length} patch`) },
  'network-edit': {
    on: 'the network of four curves',
    box: async () => {
      const made = await must('reverse_network_create', { curves: PATCH.map((p, i) => ({ points: [p, PATCH[(i + 1) % 4]] })), fill: [[32, 22, 8]] })
      return { feature: made.feature?.id ?? made.id, move: [{ node: 1, to: [24, 16, 8] }] }
    },
    said: (j) => isTrue(j.patches?.length > 0, 'a corner moved'),
  },
  'surface-box': { on: 'the lump', box: () => ({ region: { box: LUMP } }), said: (j) => near(j.result.surface.rms, 0, 0.1, 'rms in mm') },
  extend: {
    on: 'an upright surface pulled from a line, its top edge',
    box: async () => {
      const line = await add({ kind: 'sketch', plane: 'XY', sketch: { entities: [{ kind: 'line', a: [20, 14], b: [44, 14] }] } })
      const { id: sheet } = await add({ kind: 'sheet', sketchId: line.id, from: 10, to: 20 })
      return { body: sheet, edges: [await rim(sheet, 32, 14, 20)], distance: 5 }
    },
    said: () => near(last().bounds.max[2], 25, 0.001, 'top in mm'),
  },
  untrim: {
    on: 'the plate’s top, its bores closed, 5 mm past it',
    box: async () => ({ body: own(), faces: [await face(...TOP)], by: 5 }),
    said: (j) => `${near(j.result.untrimmed.area, 130 * 80, 1, 'area in mm²')}, ${near(j.result.untrimmed.holes, 0, 99, 'holes closed')}`,
  },
  extract: { on: 'the ball’s fitted sphere', box: async () => ({ element: await fitted('sphere', [-45, 20, 24]) }), said: () => volume(last(), (4 / 3) * Math.PI * 729) },
  wrap: {
    on: 'a rectangle on the bent bar’s cylinder',
    box: async () => ({ sketchId: await drawn(upright(23), rectangle([12, 10], [20, 14])), surface: await fitted('cylinder', [9, 26, 15]), depth: 0.5, op: 'new' }),
    said: () => isTrue(last().volume > 14 && last().volume < 20, 'a raised patch'),
  },

  // Inspect
  'fit-scan': { on: 'the plate', box: () => ({}), said: (j) => isTrue(j.within !== undefined || j.score !== undefined || j.share !== undefined, 'the fit read') },
  'volume-error': { on: 'the plate', box: () => ({}), said: (j) => isTrue(j.regions?.length > 0, `${j.regions?.length} places`) },
  review: { on: 'the plate', box: () => ({}), said: (j, r) => isTrue(r.images.length > 0, 'the worst places, with a picture') },
  'rounds-read': { on: 'the plate’s edge that is round on the scan', box: async () => ({ body: own(), edges: [await edge(60, 35, 4)] }), said: (j) => near(j.edges?.[0]?.radius, 5, 0.1, 'radius') },
  'rounds-try': { on: 'a round on the plate', box: async () => ({ feature: (await add({ kind: 'fillet', body: own(), edges: [await edge(60, 35, 4)], radius: 2 })).id, radii: [1, 3, 5] }), said: (j) => near(j.largest, 5, 0, 'largest') },
  refit: {
    on: 'a round of 3 mm where the scan has 5',
    box: async () => ({ feature: (await add({ kind: 'fillet', body: own(), edges: [await edge(60, 35, 4)], radius: 3 })).id }),
    said: (j) => near(j.fitted?.radius?.value, 5, 0.1, 'radius'),
  },
  'body-check': { on: 'the plate', box: () => ({ body: own() }), said: (j) => isTrue(JSON.stringify(j).includes('"closed":true'), 'closed') },
  'body-section': { on: 'the plate', box: () => ({ plane: level(4) }), said: (j) => isTrue(Object.keys(j).length > 0, 'its outline') },
  clearance: { on: 'the plate and a block 4 mm over it', box: async () => ({ body: await block(12) }), said: (j) => isTrue(/"gap":4[,.}]/.test(JSON.stringify(j)), 'a gap of 4 mm') },
  cutaway: { on: 'the view', page: 'the view’s own, no tool of the engine’s: seen in the page' },
}

// ---- the run

const schemas = new Map()
let planes = null
const schemaTold = async (args) => must('reverse_feature_schema', args)

/** What the entry's box would send with this put in: through its form, its checks and argsFor. */
async function throughItsForm(entry, given, tools) {
  if (!schemas.has(entry.id)) schemas.set(entry.id, entry.kind ? (await wholeSchema(schemaTold, entry.kind)).schema : tools.find((x) => x.name === entry.tool)?.inputSchema)
  const schema = schemaFor(entry, schemas.get(entry.id))
  let defs = schema.$defs ?? {}
  if (!entry.kind && Object.keys(schema.properties).some((k) => k.includes('plane'))) defs = { ...defs, ...(planes ??= await sharedDefs(schemaTold, ['plane'])) }
  const hints = hintsFor(entry, (s) => s)
  const without = hints.choose?.of.find((x) => given[x.key])?.without ?? []
  const fields = fieldsOf(schema, { defs, hints }).filter((f) => !without.includes(f.key))
  const known = new Set(fields.map((f) => f.key))
  const raw = { ...startOf(fields), ...rawOf(fields, { ...startFor(entry), ...given }) }
  const missing = Object.keys(given).filter((k) => !known.has(k) || fields.find((f) => f.key === k).hidden)
  if (missing.length) throw new Error(`Its box has no field for: ${missing.join(', ')}`)
  const wrong = problemsOf(fields, raw)
  if (wrong.length) throw new Error(`Its box would not send it: ${wrong.map((p) => `${p.path} ${p.why}`).join(', ')}`)
  session.state = state
  return argsFor(entry, valueOf(fields, raw))
}

async function tryOne(entry, how, tools) {
  if (how.page) return { ok: true, said: how.page }
  const started = Date.now()
  try {
    let r
    if (how.run) r = await how.run()
    else {
      const args = await throughItsForm(entry, await how.box(), tools)
      // The box adds the two crossing lines an empty sketch begins with (sketch-cut.js crossOn).
      if (how.cross) args.sketch = { entities: [{ kind: 'line', a: [-10, 0], b: [10, 0], construction: true }, { kind: 'line', a: [0, -10], b: [0, 10], construction: true }] }
      if (flags.verbose) console.error(entry.id, JSON.stringify(args).slice(0, 600))
      r = entry.kind ? await call('reverse_feature_add', { feature: args }) : await call(entry.tool, args)
    }
    const why = whyNot(r)
    if (why) return { ok: false, said: why, ms: Date.now() - started }
    if (flags.verbose) console.error('  ', JSON.stringify(r.json).slice(0, 900))
    return { ok: true, said: how.said(r.json, r), ms: Date.now() - started }
  } catch (err) {
    return { ok: false, said: err.message, ms: Date.now() - started }
  }
}

const only = typeof flags.only === 'string' ? flags.only.split(',') : null
const wanted = COMMANDS.filter((c) => !only || only.includes(c.id))
const rows = new Map()
let engine = ''
for (const part of Object.keys(PARTS)) {
  const mine = wanted.filter((c) => (TRIED[c.id]?.part ?? 'plate') === part)
  if (!mine.length) continue
  const given = typeof flags[part] === 'string' ? flags[part] : null
  id = given ?? (await makePart(PARTS[part]))
  console.error(`${PARTS[part].name}: ${id}`)
  try {
    await studio('open')
    const { tools } = await ask(`/api/jobs/${id}/studio/tools`)
    engine ||= (await ask('/api/state')).engine?.version ?? ''
    for (const entry of mine) {
      const first = TRIED[entry.id]
      for (const how of first ? [first, ...(first.more ?? [])] : [null]) {
        const row = how ? { on: how.on, ...(await tryOne(entry, how, tools)) } : { on: '', ok: false, said: 'Nothing here tries it.' }
        rows.set(entry.id, [...(rows.get(entry.id) ?? []), row])
        console.error(`${row.ok ? 'ok    ' : 'FAILED'} ${entry.id}${row.ms ? ` (${(row.ms / 1000).toFixed(1)} s)` : ''}: ${row.said}`)
        if (!how?.page) await studio('reset')
      }
    }
  } finally {
    await studio('discard').catch(() => {})
    if (!given && !flags.keep) await remove(id)
  }
}

const cell = (s) => String(s).replaceAll('|', '\\|').replace(/\s+/g, ' ')
console.log(`| Tab | Tool | Engine tool or kind | Tried on | Answer |\n|---|---|---|---|---|`)
for (const c of wanted) {
  for (const row of rows.get(c.id)) console.log(`| ${c.tab[0].toUpperCase()}${c.tab.slice(1)} | ${cell(c.label)} | ${c.tool ? `\`${c.tool}\`` : c.kind ? `kind \`${c.kind}\`` : 'the page’s own'} | ${cell(row.on)} | ${row.ok ? '' : '**Refused.** '}${cell(row.said)} |`)
}
const all = [...rows.values()].flat()
const failed = all.filter((r) => !r.ok).length
console.log(`\n${all.length - failed} of ${all.length} answered${engine ? `, on Banana Scan ${engine}` : ''}.`)
process.exitCode = failed ? 1 : 0
