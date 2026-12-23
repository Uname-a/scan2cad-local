// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// GPU.md GP14: the k nearest of every point on the card, mirroring the service's Grid.knn (server/src/cloud/grid.js):
// the same hashed cells, the same rings out to `reach`, the same stop rule, the same order within a cell. The card
// finds which neighbours; the mean distance is worked out after, in doubles.
export const K = 8
export const REACH = 4
export const CHUNK = 1 << 20

export const WGSL = /* wgsl */ `
const K: u32 = ${K}u;
const REACH: i32 = ${REACH};
struct Params { lo: vec3f, cell: f32, mask: u32, count: u32, first: u32, pad: u32 }
@group(0) @binding(0) var<storage, read> pos: array<f32>;      // sorted by cell, xyz
@group(0) @binding(1) var<storage, read> orig: array<u32>;     // each sorted point's index in the cloud
@group(0) @binding(2) var<storage, read> slotOf: array<u32>;   // each sorted point's table slot
@group(0) @binding(3) var<storage, read> table: array<i32>;    // per slot: kx ky kz start len (start -1: empty)
@group(0) @binding(4) var<storage, read_write> out: array<u32>; // K per point of the chunk, in the cloud's indices
@group(0) @binding(5) var<uniform> params: Params;

fn hashOf(x: i32, y: i32, z: i32) -> u32 {
  return u32((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & params.mask;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let local = gid.x;
  if (local >= params.count) { return; }
  let t = params.first + local;
  let me = orig[t];
  let p = vec3f(pos[t * 3u], pos[t * 3u + 1u], pos[t * 3u + 2u]);
  let s0 = slotOf[t] * 5u;
  let cx = table[s0]; let cy = table[s0 + 1u]; let cz = table[s0 + 2u];
  var d2: array<f32, K>;
  var idx: array<u32, K>;
  for (var a = 0u; a < K; a++) { d2[a] = 3.4e38; idx[a] = 0xffffffffu; }
  var found = 0u;
  for (var r = 0; r <= REACH; r++) {
    for (var dz = -r; dz <= r; dz++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (max(max(abs(dx), abs(dy)), abs(dz)) != r) { continue; }
          let x = cx + dx; let y = cy + dy; let z = cz + dz;
          var s = hashOf(x, y, z);
          loop {
            let b = s * 5u;
            if (table[b + 3u] < 0) { s = 0xffffffffu; break; }
            if (table[b] == x && table[b + 1u] == y && table[b + 2u] == z) { break; }
            s = (s + 1u) & params.mask;
          }
          if (s == 0xffffffffu) { continue; }
          let st = u32(table[s * 5u + 3u]);
          let en = st + u32(table[s * 5u + 4u]);
          for (var u = st; u < en; u++) {
            let j = orig[u];
            if (j == me) { continue; }
            let q = vec3f(pos[u * 3u], pos[u * 3u + 1u], pos[u * 3u + 2u]) - p;
            let d = dot(q, q);
            if (d >= d2[K - 1u]) { continue; }
            var at = min(found, K - 1u);
            while (at > 0u && d2[at - 1u] > d) { d2[at] = d2[at - 1u]; idx[at] = idx[at - 1u]; at--; }
            d2[at] = d; idx[at] = j;
            if (found < K) { found++; }
          }
        }
      }
    }
    let ring = f32(r) * params.cell;
    if (found == K && d2[K - 1u] <= ring * ring) { break; }
  }
  for (var a = 0u; a < K; a++) { out[local * K + a] = select(0xffffffffu, idx[a], a < found); }
}
`

/**
 * What the card needs, from the service's Grid: the points sorted by cell, each one's index in the cloud and its slot,
 * and a table of the occupied cells only (rehashed small), each cell's run of points left as Grid ordered it.
 */
export function cardGrid(grid) {
  const { P, n, cell, lo, order } = grid
  const size = grid.start.length
  let occupied = 0
  for (let s = 0; s < size; s++) if (grid.start[s] !== -1) occupied++
  let T = 1024
  while (T < occupied * 2) T *= 2
  const mask = T - 1
  const table = new Int32Array(T * 5)
  for (let s = 0; s < T; s++) table[s * 5 + 3] = -1
  const hash = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
  const slotOfOld = new Int32Array(size)
  for (let s = 0; s < size; s++) {
    if (grid.start[s] === -1) continue
    let t = hash(grid.kx[s], grid.ky[s], grid.kz[s]) >>> 0
    while (table[t * 5 + 3] !== -1) t = (t + 1) & mask
    table.set([grid.kx[s], grid.ky[s], grid.kz[s], grid.start[s], grid.len[s]], t * 5)
    slotOfOld[s] = t
  }
  const pos = new Float32Array(n * 3)
  const slotOf = new Uint32Array(n)
  // Each sorted point's slot: the cell it lies in, from Grid's own cell of it (ci), so a point on a cell's border is
  // in the cell the CPU puts it in.
  for (let s = 0; s < size; s++) {
    if (grid.start[s] === -1) continue
    const st = grid.start[s], en = st + grid.len[s]
    for (let t = st; t < en; t++) slotOf[t] = slotOfOld[s]
  }
  for (let t = 0; t < n; t++) {
    const i = order[t]
    pos[t * 3] = P[i * 3]; pos[t * 3 + 1] = P[i * 3 + 1]; pos[t * 3 + 2] = P[i * 3 + 2]
  }
  return { pos, orig: order, slotOf, table, mask, cell, lo, n }
}

/** The mean distance to the k found, in doubles, from the card's indices: Infinity where fewer than K were found. */
export function meanDistances(P, n, nbrs) {
  const md = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0, ok = true
    for (let a = 0; a < K; a++) {
      const j = nbrs[i * K + a]
      if (j === 0xffffffff) { ok = false; break }
      s += Math.sqrt((P[3 * j] - P[3 * i]) ** 2 + (P[3 * j + 1] - P[3 * i + 1]) ** 2 + (P[3 * j + 2] - P[3 * i + 2]) ** 2)
    }
    md[i] = ok ? s / K : Infinity
  }
  return md
}

/** The kernel run on a WebGPU device: the same code in a page and in Node. Answers K indices a point, in cloud order. */
export async function runOnDevice(device, g, now = () => performance.now()) {
  const STORAGE = 0x80, COPY_DST = 0x08, COPY_SRC = 0x04, UNIFORM = 0x40, MAP_READ = 0x01
  const t = { upload: 0, compute: 0, readback: 0 }
  let a = now()
  const upload = (data) => {
    const b = device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage: STORAGE | COPY_DST })
    device.queue.writeBuffer(b, 0, data.buffer, data.byteOffset, data.byteLength)
    return b
  }
  const bufs = [upload(g.pos), upload(g.orig), upload(g.slotOf), upload(g.table)]
  const span = Math.min(CHUNK, g.n)
  const out = device.createBuffer({ size: span * K * 4, usage: STORAGE | COPY_SRC })
  const read = device.createBuffer({ size: span * K * 4, usage: MAP_READ | COPY_DST })
  const params = device.createBuffer({ size: 32, usage: UNIFORM | COPY_DST })
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: WGSL }), entryPoint: 'main' } })
  const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [...bufs, out, params].map((buffer, binding) => ({ binding, resource: { buffer } })) })
  await device.queue.onSubmittedWorkDone()
  t.upload = now() - a
  const sorted = new Uint32Array(g.n * K)
  for (let first = 0; first < g.n; first += span) {
    const count = Math.min(span, g.n - first)
    const pr = new ArrayBuffer(32)
    new Float32Array(pr, 0, 4).set([g.lo[0], g.lo[1], g.lo[2], g.cell])
    new Uint32Array(pr, 16, 4).set([g.mask, count, first, 0])
    device.queue.writeBuffer(params, 0, pr)
    a = now()
    const enc = device.createCommandEncoder()
    const pass = enc.beginComputePass()
    pass.setPipeline(pipeline); pass.setBindGroup(0, bind); pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end()
    enc.copyBufferToBuffer(out, 0, read, 0, count * K * 4)
    device.queue.submit([enc.finish()])
    await device.queue.onSubmittedWorkDone()
    t.compute += now() - a
    a = now()
    await read.mapAsync(MAP_READ, 0, count * K * 4)
    sorted.set(new Uint32Array(read.getMappedRange(0, count * K * 4)), first * K)
    read.unmap()
    t.readback += now() - a
  }
  for (const b of [...bufs, out, read, params]) b.destroy()
  // Back into the cloud's order.
  a = now()
  const nbrs = new Uint32Array(g.n * K)
  for (let s = 0; s < g.n; s++) nbrs.set(sorted.subarray(s * K, s * K + K), g.orig[s] * K)
  t.reorder = now() - a
  return { nbrs, t }
}
