// SPDX-License-Identifier: AGPL-3.0-only
// The page that works on the graphics card for the cloud work (GPU.md GP15,
// GP17): served to a hidden page of the browser the app has (cardhost.js), it
// takes a piece of work at a time and answers it in parts. WebGPU, so the same
// page runs on every maker's card. It only says what is near enough to be the
// answer: the answers themselves are the processor's, in doubles (card.js,
// cardwind.js).
//
// 'near', the points near each: the search is Grid.knn's (grid.js): the same
// hashed cells, the same rings out to `reach`. It keeps a few more than the k
// asked for (keep), so what single precision puts in the wrong order is still
// among them.
//
// 'wind', the winding number at the nodes of a grid (closecloud.js): the same
// tree walked the same way. With each reading goes how far off it can be; one
// that may be further off than CLOSE, or that turned on a cluster just at the
// limit of being far, is left to the processor (UNSURE).
/* global document, GPUBufferUsage, GPUMapMode */

/** An answer's place with no neighbour in it. */
export const NONE = 0xffffffff

/** The kernel for `keep` neighbours a point (an array's size is fixed when it is compiled). */
export const knnShader = (keep) => /* wgsl */ `
const KEEP: u32 = ${keep}u;
struct Params { cell: f32, mask: u32, first: u32, count: u32, k: u32, reach: i32, listed: u32, offset: u32 }
@group(0) @binding(0) var<storage, read> pos: array<f32>;       // x y z a point, the points sorted cell by cell
@group(0) @binding(1) var<storage, read> slotOf: array<u32>;    // each sorted point's table slot
@group(0) @binding(2) var<storage, read> table: array<i32>;     // a slot: kx ky kz start len (start -1: empty)
@group(0) @binding(3) var<storage, read> list: array<u32>;      // the points asked about, where not all of them
@group(0) @binding(4) var<storage, read_write> out: array<u32>; // KEEP a point, nearest first, as sorted places
@group(0) @binding(5) var<uniform> params: Params;

fn hashOf(x: i32, y: i32, z: i32) -> u32 {
  return bitcast<u32>((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & params.mask;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= params.count) { return; }
  let at = params.offset + gid.x;
  var t = params.first + gid.x;
  if (params.listed == 1u) { t = list[t]; }
  let p = vec3f(pos[t * 3u], pos[t * 3u + 1u], pos[t * 3u + 2u]);
  let s0 = slotOf[t] * 5u;
  let cx = table[s0]; let cy = table[s0 + 1u]; let cz = table[s0 + 2u];
  var d2: array<f32, KEEP>;
  var near: array<u32, KEEP>;
  for (var a = 0u; a < KEEP; a++) { d2[a] = 3.4e38; near[a] = ${NONE}u; }
  var found = 0u;
  for (var r = 0; r <= params.reach; r++) {
    for (var dz = -r; dz <= r; dz++) {
      for (var dy = -r; dy <= r; dy++) {
        // Only the ring's shell: inside it, the two ends of a row alone.
        let step = select(max(2 * r, 1), 1, abs(dz) == r || abs(dy) == r);
        for (var dx = -r; dx <= r; dx += step) {
          let x = cx + dx; let y = cy + dy; let z = cz + dz;
          var s = hashOf(x, y, z);
          var start = -1;
          var len = 0;
          loop {
            let b = s * 5u;
            let st = table[b + 3u];
            if (st < 0) { break; }
            if (table[b] == x && table[b + 1u] == y && table[b + 2u] == z) { start = st; len = table[b + 4u]; break; }
            s = (s + 1u) & params.mask;
          }
          if (start < 0) { continue; }
          for (var u = u32(start); u < u32(start + len); u++) {
            if (u == t) { continue; }
            let q = vec3f(pos[u * 3u], pos[u * 3u + 1u], pos[u * 3u + 2u]) - p;
            let d = dot(q, q);
            if (d >= d2[KEEP - 1u]) { continue; }
            var i = min(found, KEEP - 1u);
            while (i > 0u && d2[i - 1u] > d) { d2[i] = d2[i - 1u]; near[i] = near[i - 1u]; i--; }
            d2[i] = d; near[i] = u;
            if (found < KEEP) { found++; }
          }
        }
      }
    }
    // Done once the k-th is nearer than a further ring could hold, by more than single precision's rounding.
    let ring = f32(r) * params.cell;
    if (found >= params.k && d2[params.k - 1u] <= ring * ring * 0.9999) { break; }
  }
  for (var a = 0u; a < KEEP; a++) { out[at * KEEP + a] = near[a]; }
}
`

/** How far off a winding number read on the card may be, at most. */
export const CLOSE = 1e-4
/** The place of a reading left to the processor. */
export const UNSURE = 1e30
/** Words of four bytes a node of the tree, and a point of its leaves, take on the card. */
export const WIND_NODE = 12
export const WIND_POINT = 6

/**
 * The kernel for the winding number. Places are counted in the grid's own steps from its corner, whole numbers, and a
 * node's middle and a leaf's points kept from the grid's node nearest them: the way from a place to them is then as
 * exact near by as far off, wherever on the part it is.
 */
export const windShader = /* wgsl */ `
struct Params { step: f32, nodes: u32, first: u32, count: u32, nx: u32, ny: u32, times: i32, offset: u32, listed: u32, close: f32 }
// A node: the grid's node by it x y z, where to go on past it; its middle from there x y z, how near it is no longer
// far (squared); its dipole x y z, its points (the first × 32 + how many; 0 where it has children: the next node).
@group(0) @binding(0) var<storage, read> nodes: array<u32>;
@group(0) @binding(1) var<storage, read> points: array<f32>;     // x y z from the leaf's grid node, its normal × its area
@group(0) @binding(2) var<storage, read> list: array<u32>;       // the grid's nodes asked about, where not all of them
@group(0) @binding(3) var<storage, read_write> out: array<f32>;
@group(0) @binding(4) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= params.count) { return; }
  var t = params.first + gid.x;
  if (params.listed == 1u) { t = list[t]; }
  let at = vec3i(vec3u(t % params.nx, (t / params.nx) % params.ny, t / (params.nx * params.ny))) * params.times;
  var w = 0.0;     // the sum, times 4 pi
  var all = 0.0;   // its terms' sizes
  var off = 0.0;   // how much of them the grid node's distance leaves unsure
  var seen = 0.0;
  var tied = false;
  var q = 0u;
  loop {
    if (q >= params.nodes) { break; }
    let o = q * ${WIND_NODE}u;
    let away = vec3f(bitcast<vec3i>(vec3u(nodes[o], nodes[o + 1u], nodes[o + 2u])) - at) * params.step;
    let e = away + bitcast<vec3f>(vec3u(nodes[o + 4u], nodes[o + 5u], nodes[o + 6u]));
    let d2 = dot(e, e);
    let near = bitcast<f32>(nodes[o + 7u]);
    let back = length(away);
    if (abs(d2 - near) <= 1e-5 * (near + back * sqrt(d2))) { tied = true; break; }
    if (d2 > near) {
      let d = sqrt(d2);
      let v = dot(bitcast<vec3f>(vec3u(nodes[o + 8u], nodes[o + 9u], nodes[o + 10u])), e) / (d2 * d);
      w += v; all += abs(v); off += abs(v) * back / d; seen += 1.0;
      q = nodes[o + 3u];
      continue;
    }
    let own = nodes[o + 11u];
    if (own == 0u) { q++; continue; }
    let end = (own >> 5u) + (own & 31u);
    for (var u = own >> 5u; u < end; u++) {
      let p = u * ${WIND_POINT}u;
      let g = away + vec3f(points[p], points[p + 1u], points[p + 2u]);
      let g2 = max(dot(g, g), 1e-18);
      let d = sqrt(g2);
      let v = dot(vec3f(points[p + 3u], points[p + 4u], points[p + 5u]), g) / (g2 * d);
      w += v; all += abs(v); off += abs(v) * back / d;
    }
    seen += f32(own & 31u);
    q = nodes[o + 3u];
  }
  const FOUR_PI = 12.566370614359172;
  let most = (all * (5e-6 + seen * 6e-8) + off * 2e-6) / FOUR_PI;
  out[params.offset + gid.x] = select(${UNSURE}, w / FOUR_PI, !tied && most < params.close);
}
`

/**
 * The kinds of work: what is kept on the card of a cloud, by name in the kernel's order (the list, the answers and the
 * numbers come after); the kernel, by what it is compiled for; and its numbers for `m` places from `from` on, the
 * first's answer at place `at`.
 */
const KINDS = {
  near: {
    keeps: ['pos', 'slotOf', 'table'],
    key: (job) => `near ${job.keep}`,
    shader: (job) => knnShader(job.keep),
    params(job, from, at, m) {
      const p = new DataView(new ArrayBuffer(32))
      p.setFloat32(0, job.cell, true)
      p.setUint32(4, job.mask, true)
      p.setUint32(8, from, true)
      p.setUint32(12, m, true)
      p.setUint32(16, job.k, true)
      p.setInt32(20, job.reach, true)
      p.setUint32(24, job.listed ? 1 : 0, true)
      p.setUint32(28, at, true)
      return p.buffer
    },
  },
  wind: {
    keeps: ['nodes', 'points'],
    key: () => 'wind',
    shader: () => windShader,
    params(job, from, at, m) {
      const p = new DataView(new ArrayBuffer(48))
      p.setFloat32(0, job.step, true)
      p.setUint32(4, job.nodes, true)
      p.setUint32(8, from, true)
      p.setUint32(12, m, true)
      p.setUint32(16, job.nx, true)
      p.setUint32(20, job.ny, true)
      p.setInt32(24, job.times, true)
      p.setUint32(28, at, true)
      p.setUint32(32, job.listed ? 1 : 0, true)
      p.setFloat32(36, CLOSE, true)
      return p.buffer
    },
  },
}

/** How long one piece of work is let hold the card, ms: a slow card still draws the desktop between, and Windows resets a driver after 2 s. */
const PIECE_MS = 40

/** The work on a WebGPU device: the last cloud kept there, so a second search of it sends nothing again. */
export class CardSearch {
  constructor(device) {
    this.device = device
    this.pipelines = new Map()
    this.cloud = null
    /** Places a piece, by kernel: found as it goes, for this card. */
    this.pieces = new Map()
  }

  buffer(size, usage) {
    return this.device.createBuffer({ size: Math.max(16, Math.ceil(size / 4) * 4), usage })
  }

  /** A buffer on the card, filled a part at a time as `parts` (an async iterable of Uint8Array) brings it. */
  async fill(size, parts) {
    const { STORAGE, COPY_DST } = GPUBufferUsage
    const limit = Math.min(this.device.limits.maxStorageBufferBindingSize, this.device.limits.maxBufferSize)
    if (size > limit) throw new Error(`the cloud needs a buffer of ${Math.ceil(size / 2 ** 20)} MB, over the card's ${Math.floor(limit / 2 ** 20)}`)
    const b = this.buffer(size, STORAGE | COPY_DST)
    let at = 0
    let rest = new Uint8Array(0)
    for await (const part of parts) {
      // Written four bytes at a time: what is left over waits for the next part.
      let bytes = part
      if (rest.length) {
        bytes = new Uint8Array(rest.length + part.length)
        bytes.set(rest)
        bytes.set(part, rest.length)
      }
      const whole = bytes.length - (bytes.length % 4)
      if (whole) this.device.queue.writeBuffer(b, at, bytes, 0, whole)
      at += whole
      rest = bytes.slice(whole)
    }
    if (at !== size) throw new Error(`the cloud came short: ${at} of ${size} bytes`)
    return b
  }

  /** The cloud put on the card: read(name) gives a buffer's bytes. */
  async load(job, read) {
    if (this.cloud?.id === job.cloud) return
    this.drop()
    const c = { id: job.cloud, kept: {} }
    this.cloud = c
    for (const name of KINDS[job.kind].keeps) c.kept[name] = await this.fill(job.sizes[name], await read(name))
  }

  drop() {
    for (const b of Object.values(this.cloud?.kept ?? {})) b.destroy()
    this.cloud = null
  }

  async pipeline(job) {
    const { key, shader } = KINDS[job.kind]
    const name = key(job)
    if (!this.pipelines.has(name)) {
      const module = this.device.createShaderModule({ code: shader(job) })
      this.pipelines.set(name, await this.device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } }))
    }
    return this.pipelines.get(name)
  }

  /**
   * One piece of work: job { kind, cloud, sizes, count, listed, part, each (an answer's bytes), and its kind's own
   * numbers }, its answers handed to give(part, bytes) `part` places at a time. Answers the ms the card worked.
   */
  async run(job, read, give) {
    const { STORAGE, COPY_DST, COPY_SRC, UNIFORM, MAP_READ } = GPUBufferUsage
    const d = this.device
    d.pushErrorScope('out-of-memory')
    d.pushErrorScope('validation')
    let scopes = 2
    /** What setting up went wrong with, both scopes closed whatever happened. */
    const wrong = async () => {
      let first = null
      for (; scopes; scopes--) first = (await d.popErrorScope()) ?? first
      return first
    }
    const mine = []
    const own = (b) => {
      mine.push(b)
      return b
    }
    let worked = 0
    try {
      await this.load(job, read)
      const kind = KINDS[job.kind]
      const name = kind.key(job)
      const pipeline = await this.pipeline(job)
      const list = own(job.listed ? await this.fill(job.sizes.list, await read('list')) : this.buffer(16, STORAGE | COPY_DST))
      const { each } = job
      const out = own(this.buffer(Math.min(job.part, job.count) * each, STORAGE | COPY_SRC))
      const back = own(this.buffer(Math.min(job.part, job.count) * each, MAP_READ | COPY_DST))
      const params = own(this.buffer(kind.params(job, 0, 0, 0).byteLength, UNIFORM | COPY_DST))
      const kept = kind.keeps.map((k) => this.cloud.kept[k])
      const bind = d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [...kept, list, out, params].map((buffer, binding) => ({ binding, resource: { buffer } })) })
      const err = await wrong()
      if (err) throw new Error(err.message || 'the card has no memory left for the cloud')
      let piece = this.pieces.get(name) ?? 16384
      for (let part = 0; part * job.part < job.count; part++) {
        const from = part * job.part
        const n = Math.min(job.part, job.count - from)
        for (let at = 0; at < n; ) {
          const m = Math.min(piece, n - at)
          d.queue.writeBuffer(params, 0, kind.params(job, from + at, at, m))
          const t = performance.now()
          const enc = d.createCommandEncoder()
          const pass = enc.beginComputePass()
          pass.setPipeline(pipeline)
          pass.setBindGroup(0, bind)
          pass.dispatchWorkgroups(Math.ceil(m / 64))
          pass.end()
          d.queue.submit([enc.finish()])
          await d.queue.onSubmittedWorkDone()
          const took = performance.now() - t
          worked += took
          at += m
          // At most 65,535 groups of 64 in one go.
          if (took < PIECE_MS / 2 && m === piece) piece = Math.min(65535 * 64, piece * 2)
          else if (took > PIECE_MS * 2) piece = Math.max(1024, Math.ceil(piece / 128) * 64)
          this.pieces.set(name, piece)
        }
        const enc = d.createCommandEncoder()
        enc.copyBufferToBuffer(out, 0, back, 0, n * each)
        d.queue.submit([enc.finish()])
        await back.mapAsync(GPUMapMode.READ, 0, n * each)
        // Copied out of the card's memory, which is let go before the answer has been taken.
        const bytes = back.getMappedRange(0, n * each).slice(0)
        back.unmap()
        if ((await give(part, bytes)) === false) break
      }
    } finally {
      await wrong().catch(() => {})
      for (const b of mine) b.destroy()
    }
    return worked
  }
}

/** A response's body, a part at a time. */
async function* partsOf(response) {
  if (response.status !== 200) throw new Error(`the service let the cloud go (${response.status})`)
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    yield value
  }
}

/** The page: says what card it has, then takes searches until the service lets it go. */
export async function serve() {
  const post = (where, body) => fetch(where, { method: 'POST', body })
  const say = (where, o) => post(where, JSON.stringify(o))
  let device = null
  let info = null
  let why = null
  try {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) why = 'the browser offered no WebGPU adapter'
    else if (adapter.info?.isFallbackAdapter) why = 'the browser draws in software'
    else {
      const { maxStorageBufferBindingSize, maxBufferSize } = adapter.limits
      device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize, maxBufferSize } })
      info = { vendor: adapter.info?.vendor || null, architecture: adapter.info?.architecture || null }
    }
  } catch (e) {
    why = String(e?.message ?? e)
  }
  await say('hello', { info, why })
  if (!device) return
  let lost = null
  device.lost.then((l) => (lost = `the card was lost (${l.message || l.reason})`))
  const search = new CardSearch(device)
  for (;;) {
    const r = await fetch('next')
    if (r.status === 204) continue
    if (r.status !== 200) return
    const job = await r.json()
    try {
      const ms = await search.run(
        job,
        async (name) => partsOf(await fetch(`data/${job.id}/${name}`)),
        async (part, bytes) => (await post(`answer/${job.id}/${part}`, bytes)).status === 200,
      )
      if (lost) throw new Error(lost)
      await say(`done/${job.id}`, { ms })
    } catch (e) {
      search.drop()
      await say(`failed/${job.id}`, { why: lost ?? String(e?.message ?? e), lost: Boolean(lost) })
      if (lost) return
    }
  }
}

if (typeof document !== 'undefined') serve().catch(() => {})
