// SPDX-License-Identifier: AGPL-3.0-only
// The kernels of s2c-capture (s2c-capture.cpp), the scanning sums on an NVIDIA card (CAPTURE.md Y55): fusion's binning
// (Y19, the same sums cell by cell as server/src/capture/fuse.js) and the laser lines' centres (Y106, Y54, as
// server/src/capture/centres.js finds them). Compiled to s2c-capture.ptx, which is kept beside this file, by
//   node scripts/build-capture-helper.mjs --kernels
// with NVIDIA's compiler: needed only after a change here or in s2c-capture.h (server/test/capturehelper.test.js
// holds the two together). Nothing of NVIDIA's is linked in; the card's own driver compiles the PTX for the card.
//
// Compiled with -fmad=false, so each point is placed and binned with the same arithmetic as the processor's (no fused
// multiply-add): a point on a cell's edge falls in the same cell either way.

#include "s2c-capture.h"

__host__ __device__ inline u64 pack(int x, int y, int z) {
  return ((u64)(x + BIAS) << 42) | ((u64)(y + BIAS) << 21) | (u64)(z + BIAS);
}
__host__ __device__ inline void unpack(u64 k, int* x, int* y, int* z) {
  *x = (int)((k >> 42) & 0x1FFFFF) - BIAS;
  *y = (int)((k >> 21) & 0x1FFFFF) - BIAS;
  *z = (int)(k & 0x1FFFFF) - BIAS;
}
__device__ inline u64 hashOf(u64 k) {
  k ^= k >> 33;
  k *= 0xff51afd7ed558ccdull;
  k ^= k >> 33;
  k *= 0xc4ceb9fe1a85ec53ull;
  k ^= k >> 33;
  return k;
}

/** The slot of key k, made when new (counting it in *count). */
__device__ u64 slotOf(const Table& t, u64 k, unsigned* count) {
  u64 h = hashOf(k) & (t.cap - 1);
  for (;;) {
    u64 old = atomicCAS(&t.key[h], EMPTY, k);
    if (old == EMPTY) {
      atomicAdd(count, 1u);
      return h;
    }
    if (old == k) return h;
    h = (h + 1) & (t.cap - 1);
  }
}

extern "C" __global__ void clearTable(Table t) {
  u64 i = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (i >= t.cap) return;
  t.key[i] = EMPTY;
  t.w[i] = 0;
  for (int a = 0; a < 3; a++) t.sum[3 * i + a] = 0, t.v[3 * i + a] = 0;
  for (int a = 0; a < 6; a++) t.q[6 * i + a] = 0;
  t.frames[i] = 0;
  t.last[i] = -1;
}

/** One frame's points placed and binned: the same arithmetic as Cells.add in fuse.js. */
extern "C" __global__ void binFrame(Table t, const float* pts, const float* wts, int n, Pose p, double s, int frameNo, unsigned* count) {
  int i = blockIdx.x * blockDim.x + threadIdx.x;
  if (i >= n) return;
  const double px = pts[3 * i], py = pts[3 * i + 1], pz = pts[3 * i + 2];
  const double* m = p.m;
  const double x = m[0] * px + m[1] * py + m[2] * pz + m[3];
  const double y = m[4] * px + m[5] * py + m[6] * pz + m[7];
  const double z = m[8] * px + m[9] * py + m[10] * pz + m[11];
  const double fx = floor(x / s), fy = floor(y / s), fz = floor(z / s);
  if (!(fabs(fx) < BIAS && fabs(fy) < BIAS && fabs(fz) < BIAS)) return; // NaN or absurd
  const double wt = wts ? (double)wts[i] : 1.0;
  if (!(wt > 0)) return;
  const int ix = (int)fx, iy = (int)fy, iz = (int)fz;
  const u64 h = slotOf(t, pack(ix, iy, iz), count);
  const double ox = x - (ix + 0.5) * s, oy = y - (iy + 0.5) * s, oz = z - (iz + 0.5) * s;
  atomicAdd(&t.w[h], wt);
  atomicAdd(&t.sum[3 * h], wt * ox);
  atomicAdd(&t.sum[3 * h + 1], wt * oy);
  atomicAdd(&t.sum[3 * h + 2], wt * oz);
  atomicAdd(&t.q[6 * h], wt * ox * ox);
  atomicAdd(&t.q[6 * h + 1], wt * ox * oy);
  atomicAdd(&t.q[6 * h + 2], wt * ox * oz);
  atomicAdd(&t.q[6 * h + 3], wt * oy * oy);
  atomicAdd(&t.q[6 * h + 4], wt * oy * oz);
  atomicAdd(&t.q[6 * h + 5], wt * oz * oz);
  const double vx = m[3] - x, vy = m[7] - y, vz = m[11] - z;
  double vl = sqrt(vx * vx + vy * vy + vz * vz);
  if (vl == 0) vl = 1;
  atomicAdd(&t.v[3 * h], vx / vl);
  atomicAdd(&t.v[3 * h + 1], vy / vl);
  atomicAdd(&t.v[3 * h + 2], vz / vl);
  if (atomicExch(&t.last[h], frameNo) != frameNo) atomicAdd(&t.frames[h], 1u);
}

/** Every filled slot of `from` moved into `to` (a larger table): keys are unique, so no sums meet. */
extern "C" __global__ void moveTable(Table from, Table to, unsigned* count) {
  u64 i = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (i >= from.cap || from.key[i] == EMPTY) return;
  const u64 h = slotOf(to, from.key[i], count);
  to.w[h] = from.w[i];
  for (int a = 0; a < 3; a++) to.sum[3 * h + a] = from.sum[3 * i + a], to.v[3 * h + a] = from.v[3 * i + a];
  for (int a = 0; a < 6; a++) to.q[6 * h + a] = from.q[6 * i + a];
  to.frames[h] = from.frames[i];
  to.last[h] = from.last[i];
}

/** The filled slots listed (in no set order): their keys and where they are, to be sorted by key. */
extern "C" __global__ void listFilled(Table t, unsigned* at, u64* keys, u64* slots) {
  u64 i = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (i >= t.cap || t.key[i] == EMPTY) return;
  const unsigned j = atomicAdd(at, 1u);
  keys[j] = t.key[i];
  slots[j] = i;
}

/** The filled slots packed in the order of their keys (x, then y, then z) for the trip home: neighbours stay near. */
extern "C" __global__ void compact(Table t, unsigned count, const u64* slots, int* key, double* w, double* sum, double* q, double* v, unsigned* frames) {
  const u64 j = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (j >= count) return;
  const u64 i = slots[j];
  unpack(t.key[i], &key[3 * j], &key[3 * j + 1], &key[3 * j + 2]);
  w[j] = t.w[i];
  for (int a = 0; a < 3; a++) sum[3 * j + a] = t.sum[3 * i + a], v[3 * j + a] = t.v[3 * i + a];
  for (int a = 0; a < 6; a++) q[6 * j + a] = t.q[6 * i + a];
  frames[j] = t.frames[i];
}

// ------------------------------------------------------------------ laser line centres (centres.js's twin)

extern "C" __global__ void rowCentres(const unsigned char* pix, int pictures, CentreOpts o, double* xs, unsigned char* ws, unsigned short* counts, unsigned* over) {
  const int idx = blockIdx.x * blockDim.x + threadIdx.x;
  if (idx >= pictures * o.height) return;
  const int y = idx % o.height;
  if (y < o.rowFrom || y >= o.rowTo || (y - o.rowFrom) % o.step) {
    counts[idx] = 0xFFFF;
    return;
  }
  const unsigned char* p = pix + (size_t)(idx / o.height) * o.width * o.height + (size_t)y * o.width;
  double* rx = xs + (size_t)idx * MAXC;
  unsigned char* rw = ws + (size_t)idx * MAXC;
  const int W = o.width;
  int n = 0;
  for (int x = o.reach; x < W - o.reach; x++) {
    const int v = p[x];
    if (v < o.minPeak || v < p[x - 1] || v <= p[x + 1]) continue;
    int lo = 255;
    for (int d = -o.reach; d <= o.reach; d++) lo = min(lo, (int)p[x + d]);
    if (v - lo < o.minContrast) continue;
    const double floorV = lo + (v - lo) * o.level;
    int a = x, b = x;
    while (a > 0 && x - a < o.maxWidth && p[a - 1] > floorV && p[a - 1] <= p[a] + RISE) a--;
    while (b < W - 1 && b - a < o.maxWidth && p[b + 1] > floorV && p[b + 1] <= p[b] + RISE) b++;
    if (b - a >= o.maxWidth || a == 0 || b == W - 1) {
      while (b < W - 1 && p[b + 1] > floorV) b++;
      x = b;
      continue;
    }
    double s = 0, sx = 0;
    for (int i = a; i <= b; i++) {
      const double w = p[i] - floorV;
      s += w;
      sx += w * i;
    }
    if (n < MAXC) {
      rx[n] = s > 0 ? sx / s : (double)x;
      rw[n] = (unsigned char)(b - a + 1);
    }
    n++;
    x = b;
  }
  if (n > MAXC) {
    atomicAdd(over, 1u);
    n = MAXC;
  }
  counts[idx] = (unsigned short)n;
}

extern "C" __global__ void packCentres(int rows, const unsigned short* counts, const unsigned* at, const double* xs, const unsigned char* ws, double* outX, unsigned char* outW) {
  const int idx = blockIdx.x * blockDim.x + threadIdx.x;
  if (idx >= rows || counts[idx] == 0xFFFF) return;
  for (int i = 0; i < counts[idx]; i++) {
    outX[at[idx] + i] = xs[(size_t)idx * MAXC + i];
    outW[at[idx] + i] = ws[(size_t)idx * MAXC + i];
  }
}

