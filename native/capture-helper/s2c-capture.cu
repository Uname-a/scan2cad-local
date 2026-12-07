// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// s2c-capture: the sums of CAPTURE.md's scanning work on an NVIDIA card (Y55).
// Its first user is fusion (Y19): the binning half of server/src/capture/fuse.js,
// the same sums cell by cell, which the service holds to its own (the
// processor's) in server/test/compute.test.js.
//
//   s2c-capture info      one line of JSON: the card, its memory, the CUDA versions
//   s2c-capture fuse      frames in on stdin, the cells' sums out on stdout
//   s2c-capture centres   camera pictures in on stdin, the laser lines' centres row by row out on stdout (Y106,
//                         Y54): server/src/capture/centres.js's lineCentres, held to it in test/compute.test.js
//
// The fuse stream (little-endian):
//   in:  "S2CF" u32 version=1 f64 spacing u32 maxCells
//        then per frame: u32 1, i32 frameNo, u32 n, u32 hasWeights, f64 pose[12] (row-major, 3 × 4),
//                        f32 points[3n], f32 weights[n] if hasWeights
//        then u32 2 (the end)
//   out: "S2CR" u32 status (0 done, 1 too many cells, 2 card error) u32 count
//        then, cell by cell in the order of their keys (x, then y, then z), i32 key[3·count] f64 w[count] f64 sum[3·count] f64 q[6·count] f64 v[3·count] u32 frames[count]
//   A status other than 0 is said in plain words on stderr too.
//
// The centres stream (little-endian):
//   in:  "S2CL" u32 version=1 u32 width u32 height u32 rowFrom u32 rowTo u32 step u32 minPeak u32 minContrast
//        u32 reach u32 maxWidth f64 level
//        then per frame: u32 1, u32 pictures, then pictures × width × height bytes, row by row; then u32 2 (the end)
//   out, per frame: "S2CC" u32 status (0 done, 2 card error, 3 a row with more ridges than the helper keeps) u32 n,
//        then u16 count[pictures × height] (0xFFFF for a row not looked at), f64 x[n], u8 width[n]: the centres of
//        each picture's rows in turn, left to right
//
// Built by scripts/build-capture-helper.mjs with -fmad=false, so each point is
// placed and binned with the same arithmetic as the processor's (no fused
// multiply-add): a point on a cell's edge falls in the same cell either way.

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cstdint>
#include <cmath>
#include <vector>
#include <cuda_runtime.h>
#include <thrust/device_ptr.h>
#include <thrust/sort.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

typedef unsigned long long u64;
static const u64 EMPTY = ~0ull;
static const int BIAS = 1 << 20; // 21 bits a coordinate, as fuse.js's LIMIT

// ------------------------------------------------------------------ the table on the card

struct Table {
  u64 cap = 0;            // slots, a power of two
  u64* key = nullptr;     // packed cell coordinates, EMPTY where free
  double* w = nullptr;    // [cap]
  double* sum = nullptr;  // [3 cap]
  double* q = nullptr;    // [6 cap]
  double* v = nullptr;    // [3 cap]
  unsigned* frames = nullptr;
  int* last = nullptr;
};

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

__global__ void clearTable(Table t) {
  u64 i = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (i >= t.cap) return;
  t.key[i] = EMPTY;
  t.w[i] = 0;
  for (int a = 0; a < 3; a++) t.sum[3 * i + a] = 0, t.v[3 * i + a] = 0;
  for (int a = 0; a < 6; a++) t.q[6 * i + a] = 0;
  t.frames[i] = 0;
  t.last[i] = -1;
}

struct Pose { double m[12]; };

/** One frame's points placed and binned: the same arithmetic as Cells.add in fuse.js. */
__global__ void binFrame(Table t, const float* pts, const float* wts, int n, Pose p, double s, int frameNo, unsigned* count) {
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
__global__ void moveTable(Table from, Table to, unsigned* count) {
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
__global__ void listFilled(Table t, unsigned* at, u64* keys, u64* slots) {
  u64 i = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (i >= t.cap || t.key[i] == EMPTY) return;
  const unsigned j = atomicAdd(at, 1u);
  keys[j] = t.key[i];
  slots[j] = i;
}

/** The filled slots packed in the order of their keys (x, then y, then z) for the trip home: neighbours stay near. */
__global__ void compact(Table t, unsigned count, const u64* slots, int* key, double* w, double* sum, double* q, double* v, unsigned* frames) {
  const u64 j = blockIdx.x * (u64)blockDim.x + threadIdx.x;
  if (j >= count) return;
  const u64 i = slots[j];
  unpack(t.key[i], &key[3 * j], &key[3 * j + 1], &key[3 * j + 2]);
  w[j] = t.w[i];
  for (int a = 0; a < 3; a++) sum[3 * j + a] = t.sum[3 * i + a], v[3 * j + a] = t.v[3 * i + a];
  for (int a = 0; a < 6; a++) q[6 * j + a] = t.q[6 * i + a];
  frames[j] = t.frames[i];
}

// ------------------------------------------------------------------ the host's side

static const char* lastError = nullptr;
#define CK(call) do { cudaError_t e_ = (call); if (e_ != cudaSuccess) { lastError = cudaGetErrorString(e_); return false; } } while (0)

static bool makeTable(Table& t, u64 cap) {
  t.cap = cap;
  CK(cudaMalloc(&t.key, cap * sizeof(u64)));
  CK(cudaMalloc(&t.w, cap * sizeof(double)));
  CK(cudaMalloc(&t.sum, 3 * cap * sizeof(double)));
  CK(cudaMalloc(&t.q, 6 * cap * sizeof(double)));
  CK(cudaMalloc(&t.v, 3 * cap * sizeof(double)));
  CK(cudaMalloc(&t.frames, cap * sizeof(unsigned)));
  CK(cudaMalloc(&t.last, cap * sizeof(int)));
  clearTable<<<(unsigned)((cap + 255) / 256), 256>>>(t);
  CK(cudaGetLastError());
  return true;
}
static void freeTable(Table& t) {
  cudaFree(t.key); cudaFree(t.w); cudaFree(t.sum); cudaFree(t.q); cudaFree(t.v); cudaFree(t.frames); cudaFree(t.last);
  t = Table();
}
static const u64 BYTES_PER_SLOT = 8 + 8 + 24 + 48 + 24 + 4 + 4;

static bool readAll(void* p, size_t n) {
  char* c = (char*)p;
  while (n) {
    size_t k = fread(c, 1, n, stdin);
    if (!k) return false;
    c += k; n -= k;
  }
  return true;
}
static bool writeAll(const void* p, size_t n) { return fwrite(p, 1, n, stdout) == n; }

static int answer(unsigned status, const char* why) {
  if (why) fprintf(stderr, "%s\n", why);
  const unsigned zero = 0;
  writeAll("S2CR", 4);
  writeAll(&status, 4);
  writeAll(&zero, 4);
  fflush(stdout);
  return status == 0 ? 0 : 10 + (int)status;
}

static int info() {
  int rt = 0, dr = 0, n = 0;
  cudaRuntimeGetVersion(&rt);
  cudaDriverGetVersion(&dr);
  if (cudaGetDeviceCount(&n) != cudaSuccess || n == 0) {
    printf("{\"cards\":0,\"runtime\":%d,\"driver\":%d}\n", rt, dr);
    return 0;
  }
  cudaDeviceProp p;
  cudaGetDeviceProperties(&p, 0);
  size_t freeB = 0, totalB = 0;
  cudaMemGetInfo(&freeB, &totalB);
  printf("{\"cards\":%d,\"name\":\"%s\",\"compute\":\"%d.%d\",\"processors\":%d,\"totalBytes\":%zu,\"freeBytes\":%zu,\"runtime\":%d,\"driver\":%d}\n",
         n, p.name, p.major, p.minor, p.multiProcessorCount, totalB, freeB, rt, dr);
  return 0;
}

static int fuse() {
  char magic[4];
  unsigned version = 0, maxCells = 0;
  double s = 0;
  if (!readAll(magic, 4) || memcmp(magic, "S2CF", 4) || !readAll(&version, 4) || version != 1 || !readAll(&s, 8) || !readAll(&maxCells, 4) || !(s > 0))
    return answer(2, "The fusion stream did not begin as this helper knows it.");

  // What the card may take: the table may grow while two tables fit in 60% of its free memory.
  size_t freeB = 0, totalB = 0;
  if (cudaMemGetInfo(&freeB, &totalB) != cudaSuccess) return answer(2, "No NVIDIA card could be used.");
  u64 capLimit = 1;
  while ((capLimit * 2) * BYTES_PER_SLOT * 3 <= (u64)(freeB * 0.6)) capLimit *= 2; // old + new (twice as big) while growing
  const u64 cellLimit = (u64)maxCells < capLimit / 2 ? (u64)maxCells : capLimit / 2;

  Table t;
  if (!makeTable(t, 1ull << 20)) return answer(2, lastError);
  unsigned* dCount = nullptr;
  if (cudaMalloc(&dCount, sizeof(unsigned)) != cudaSuccess || cudaMemset(dCount, 0, sizeof(unsigned)) != cudaSuccess) return answer(2, "The card's memory could not be had.");
  unsigned cells = 0;
  float* dPts = nullptr;
  float* dW = nullptr;
  size_t room = 0;
  std::vector<float> pts, wts;

  for (;;) {
    unsigned tag = 0;
    if (!readAll(&tag, 4)) return answer(2, "The fusion stream ended before its end.");
    if (tag == 2) break;
    if (tag != 1) return answer(2, "The fusion stream holds something this helper does not know.");
    int frameNo = 0;
    unsigned n = 0, hasW = 0;
    Pose pose;
    if (!readAll(&frameNo, 4) || !readAll(&n, 4) || !readAll(&hasW, 4) || !readAll(pose.m, 96)) return answer(2, "A frame was cut short.");
    pts.resize((size_t)n * 3);
    wts.resize(hasW ? n : 0);
    if (n && !readAll(pts.data(), (size_t)n * 12)) return answer(2, "A frame was cut short.");
    if (hasW && n && !readAll(wts.data(), (size_t)n * 4)) return answer(2, "A frame was cut short.");
    if (!n) continue;

    // Room for every point to be a new cell, at half the table at most.
    while ((u64)cells + n > t.cap / 2) {
      if (t.cap * 2 > capLimit) break;
      Table bigger;
      if (!makeTable(bigger, t.cap * 2)) return answer(2, lastError);
      if (cudaMemset(dCount, 0, sizeof(unsigned)) != cudaSuccess) return answer(2, "The card failed.");
      moveTable<<<(unsigned)((t.cap + 255) / 256), 256>>>(t, bigger, dCount);
      if (cudaGetLastError() != cudaSuccess || cudaDeviceSynchronize() != cudaSuccess) return answer(2, "The card failed while the table grew.");
      freeTable(t);
      t = bigger;
    }
    // A table that cannot grow must still have a free slot for every point, or a search would never end.
    if ((u64)cells + n >= t.cap) return answer(1, "Too many cells for the card's memory.");
    if (n > room) {
      cudaFree(dPts); cudaFree(dW);
      room = n;
      if (cudaMalloc(&dPts, room * 12) != cudaSuccess || cudaMalloc(&dW, room * 4) != cudaSuccess) return answer(2, "The card's memory could not hold a frame.");
    }
    if (cudaMemcpy(dPts, pts.data(), (size_t)n * 12, cudaMemcpyHostToDevice) != cudaSuccess) return answer(2, "A frame could not be sent to the card.");
    if (hasW && cudaMemcpy(dW, wts.data(), (size_t)n * 4, cudaMemcpyHostToDevice) != cudaSuccess) return answer(2, "A frame could not be sent to the card.");
    binFrame<<<(n + 255) / 256, 256>>>(t, dPts, hasW ? dW : nullptr, (int)n, pose, s, frameNo, dCount);
    if (cudaGetLastError() != cudaSuccess) return answer(2, "The card could not bin a frame.");
    if (cudaMemcpy(&cells, dCount, sizeof(unsigned), cudaMemcpyDeviceToHost) != cudaSuccess) return answer(2, "The card failed while binning.");
    if (cells > cellLimit || cells > t.cap * 3 / 4) return answer(1, "Too many cells for the memory there is.");
  }

  // Home: the filled slots packed, then sent in the order the service reads them.
  const unsigned count = cells;
  int* dKey; double *dWs, *dSum, *dQ, *dV; unsigned *dFr, *dAt; u64 *dKeys, *dSlots;
  if (cudaMalloc(&dKey, (size_t)count * 12 + 12) != cudaSuccess || cudaMalloc(&dWs, (size_t)count * 8 + 8) != cudaSuccess ||
      cudaMalloc(&dSum, (size_t)count * 24 + 24) != cudaSuccess || cudaMalloc(&dQ, (size_t)count * 48 + 48) != cudaSuccess ||
      cudaMalloc(&dV, (size_t)count * 24 + 24) != cudaSuccess || cudaMalloc(&dFr, (size_t)count * 4 + 4) != cudaSuccess ||
      cudaMalloc(&dAt, 4) != cudaSuccess || cudaMemset(dAt, 0, 4) != cudaSuccess ||
      cudaMalloc(&dKeys, (size_t)count * 8 + 8) != cudaSuccess || cudaMalloc(&dSlots, (size_t)count * 8 + 8) != cudaSuccess)
    return answer(2, "The card's memory could not hold the result.");
  listFilled<<<(unsigned)((t.cap + 255) / 256), 256>>>(t, dAt, dKeys, dSlots);
  if (cudaGetLastError() != cudaSuccess || cudaDeviceSynchronize() != cudaSuccess) return answer(2, "The card failed while packing the result.");
  try {
    thrust::sort_by_key(thrust::device_ptr<u64>(dKeys), thrust::device_ptr<u64>(dKeys + count), thrust::device_ptr<u64>(dSlots));
  } catch (...) {
    return answer(2, "The card failed while sorting the result.");
  }
  compact<<<(count + 255) / 256, 256>>>(t, count, dSlots, dKey, dWs, dSum, dQ, dV, dFr);
  if (cudaGetLastError() != cudaSuccess || cudaDeviceSynchronize() != cudaSuccess) return answer(2, "The card failed while packing the result.");
  const unsigned status = 0;
  writeAll("S2CR", 4);
  writeAll(&status, 4);
  writeAll(&count, 4);
  struct Part { void* d; size_t bytes; } parts[] = {
    {dKey, (size_t)count * 12}, {dWs, (size_t)count * 8}, {dSum, (size_t)count * 24},
    {dQ, (size_t)count * 48}, {dV, (size_t)count * 24}, {dFr, (size_t)count * 4},
  };
  std::vector<char> buf;
  for (const Part& p : parts) {
    buf.resize(p.bytes);
    if (p.bytes && cudaMemcpy(buf.data(), p.d, p.bytes, cudaMemcpyDeviceToHost) != cudaSuccess) return answer(2, "The result could not be brought back from the card.");
    if (!writeAll(buf.data(), p.bytes)) return 12;
  }
  fflush(stdout);
  return 0;
}

// ------------------------------------------------------------------ laser line centres (centres.js's twin)

static const int MAXC = 192; // ridges kept a row; more is said (status 3) and the service finds them itself
static const int RISE = 3;   // as centres.js

struct CentreOpts {
  int width, height, rowFrom, rowTo, step, minPeak, minContrast, reach, maxWidth;
  double level;
};

__global__ void rowCentres(const unsigned char* pix, int pictures, CentreOpts o, double* xs, unsigned char* ws, unsigned short* counts, unsigned* over) {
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

__global__ void packCentres(int rows, const unsigned short* counts, const unsigned* at, const double* xs, const unsigned char* ws, double* outX, unsigned char* outW) {
  const int idx = blockIdx.x * blockDim.x + threadIdx.x;
  if (idx >= rows || counts[idx] == 0xFFFF) return;
  for (int i = 0; i < counts[idx]; i++) {
    outX[at[idx] + i] = xs[(size_t)idx * MAXC + i];
    outW[at[idx] + i] = ws[(size_t)idx * MAXC + i];
  }
}

static int centresAnswer(unsigned status, const char* why) {
  if (why) fprintf(stderr, "%s\n", why);
  const unsigned zero = 0;
  writeAll("S2CC", 4);
  writeAll(&status, 4);
  writeAll(&zero, 4);
  fflush(stdout);
  return status == 0 ? 0 : 10 + (int)status;
}

static int centres() {
  char magic[4];
  unsigned version = 0, u[9];
  double level = 0;
  if (!readAll(magic, 4) || memcmp(magic, "S2CL", 4) || !readAll(&version, 4) || version != 1 || !readAll(u, 36) || !readAll(&level, 8))
    return centresAnswer(2, "The centres stream did not begin as this helper knows it.");
  CentreOpts o = {(int)u[0], (int)u[1], (int)u[2], (int)u[3], (int)u[4], (int)u[5], (int)u[6], (int)u[7], (int)u[8], level};
  if (o.width < 16 || o.height < 1 || o.width > 16384 || o.height > 16384 || o.step < 1 || o.reach < 1 || o.maxWidth < 1 || o.maxWidth > 250)
    return centresAnswer(2, "The centres stream asks for a picture this helper does not take.");
  int cards = 0;
  if (cudaGetDeviceCount(&cards) != cudaSuccess || cards == 0) return centresAnswer(2, "No NVIDIA card could be used.");
  const size_t picBytes = (size_t)o.width * o.height;
  unsigned char *hPix = nullptr, *dPix = nullptr, *dW = nullptr, *dOutW = nullptr;
  double *dX = nullptr, *dOutX = nullptr;
  unsigned short* dCounts = nullptr;
  unsigned *dAt = nullptr, *dOver = nullptr;
  int room = 0; // pictures the buffers hold
  std::vector<unsigned short> counts;
  std::vector<unsigned> at;
  std::vector<double> xs;
  std::vector<unsigned char> ws;
  for (;;) {
    unsigned tag = 0, pictures = 0;
    if (!readAll(&tag, 4)) return centresAnswer(2, "The centres stream ended before its end.");
    if (tag == 2) break;
    if (tag != 1 || !readAll(&pictures, 4) || pictures < 1 || pictures > 4) return centresAnswer(2, "The centres stream holds something this helper does not know.");
    const int k = (int)pictures, rows = k * o.height;
    if (k > room) {
      cudaFreeHost(hPix); cudaFree(dPix); cudaFree(dX); cudaFree(dW); cudaFree(dCounts); cudaFree(dAt); cudaFree(dOver); cudaFree(dOutX); cudaFree(dOutW);
      room = k;
      if (cudaMallocHost(&hPix, picBytes * k) != cudaSuccess || cudaMalloc(&dPix, picBytes * k) != cudaSuccess ||
          cudaMalloc(&dX, (size_t)rows * MAXC * 8) != cudaSuccess || cudaMalloc(&dW, (size_t)rows * MAXC) != cudaSuccess ||
          cudaMalloc(&dCounts, (size_t)rows * 2) != cudaSuccess || cudaMalloc(&dAt, (size_t)rows * 4) != cudaSuccess ||
          cudaMalloc(&dOver, 4) != cudaSuccess || cudaMalloc(&dOutX, (size_t)rows * MAXC * 8) != cudaSuccess ||
          cudaMalloc(&dOutW, (size_t)rows * MAXC) != cudaSuccess)
        return centresAnswer(2, "The card's memory could not hold a frame.");
    }
    if (!readAll(hPix, picBytes * k)) return centresAnswer(2, "A frame was cut short.");
    if (cudaMemcpy(dPix, hPix, picBytes * k, cudaMemcpyHostToDevice) != cudaSuccess || cudaMemset(dOver, 0, 4) != cudaSuccess)
      return centresAnswer(2, "A frame could not be sent to the card.");
    rowCentres<<<(rows + 127) / 128, 128>>>(dPix, k, o, dX, dW, dCounts, dOver);
    counts.resize(rows);
    unsigned over = 0;
    if (cudaGetLastError() != cudaSuccess || cudaMemcpy(counts.data(), dCounts, (size_t)rows * 2, cudaMemcpyDeviceToHost) != cudaSuccess ||
        cudaMemcpy(&over, dOver, 4, cudaMemcpyDeviceToHost) != cudaSuccess)
      return centresAnswer(2, "The card failed while finding the lines.");
    unsigned status = over ? 3 : 0, n = 0;
    at.resize(rows);
    for (int i = 0; i < rows; i++) {
      at[i] = n;
      if (counts[i] != 0xFFFF) n += counts[i];
    }
    xs.resize(n);
    ws.resize(n);
    if (n) {
      if (cudaMemcpy(dAt, at.data(), (size_t)rows * 4, cudaMemcpyHostToDevice) != cudaSuccess) return centresAnswer(2, "The card failed.");
      packCentres<<<(rows + 127) / 128, 128>>>(rows, dCounts, dAt, dX, dW, dOutX, dOutW);
      if (cudaGetLastError() != cudaSuccess || cudaMemcpy(xs.data(), dOutX, (size_t)n * 8, cudaMemcpyDeviceToHost) != cudaSuccess ||
          cudaMemcpy(ws.data(), dOutW, n, cudaMemcpyDeviceToHost) != cudaSuccess)
        return centresAnswer(2, "The centres could not be brought back from the card.");
    }
    if (over) fprintf(stderr, "%u rows held more than %d ridges.\n", over, MAXC);
    if (!writeAll("S2CC", 4) || !writeAll(&status, 4) || !writeAll(&n, 4) || !writeAll(counts.data(), (size_t)rows * 2) ||
        (n && (!writeAll(xs.data(), (size_t)n * 8) || !writeAll(ws.data(), n))))
      return 12;
    fflush(stdout);
  }
  return 0;
}

int main(int argc, char** argv) {
#ifdef _WIN32
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  if (argc >= 2 && !strcmp(argv[1], "info")) return info();
  if (argc >= 2 && !strcmp(argv[1], "fuse")) return fuse();
  if (argc >= 2 && !strcmp(argv[1], "centres")) return centres();
  fprintf(stderr, "usage: s2c-capture info | fuse | centres\n");
  return 2;
}
