// SPDX-License-Identifier: AGPL-3.0-only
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
// Built by scripts/build-capture-helper.mjs with an ordinary C++ compiler. The
// kernels (s2c-capture.cu) come already compiled, as s2c-capture.ptx, put into
// the program as they are; the card's driver compiles them for the card that is
// there and keeps the result. So nothing of NVIDIA's is needed to build this
// program and nothing of NVIDIA's goes with it: NVIDIA's own CUDA run-time may
// not be put under an open-source licence, which this program is under. The
// driver's library (nvcuda.dll, libcuda.so.1), which comes with the card's
// driver, is looked for when the program runs; the few calls used of it are
// declared here as its documentation gives them.

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cstdint>
#include <string>
#include <type_traits>
#include <vector>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#else
#include <dlfcn.h>
#endif
#include "s2c-capture.h"

// s2c-capture.ptx as bytes, ended by a 0: written by the build script.
static const unsigned char KERNELS[] = {
#include "build/kernels.inc"
};

// ------------------------------------------------------------------ the driver's library

#ifdef _WIN32
#define CUAPI __stdcall
#else
#define CUAPI
#endif

typedef void* Handle; // a context, a module, a kernel, a stream
enum { CU_CORES = 16, CU_MAJOR = 75, CU_MINOR = 76 };      // CUdevice_attribute
enum { CU_LOG = 5, CU_LOG_BYTES = 6 };                     // CUjit_option: the error log and its size
enum { CU_BAD_PTX = 218, CU_NEW_PTX = 222, CU_OLD_CARD = 209 }; // CUresult: PTX refused, newer than the driver, no code for this card

struct Driver {
  int(CUAPI* Init)(unsigned);
  int(CUAPI* DriverGetVersion)(int*);
  int(CUAPI* DeviceGetCount)(int*);
  int(CUAPI* DeviceGet)(int*, int);
  int(CUAPI* DeviceGetName)(char*, int, int);
  int(CUAPI* DeviceGetAttribute)(int*, int, int);
  int(CUAPI* DevicePrimaryCtxRetain)(Handle*, int);
  int(CUAPI* CtxSetCurrent)(Handle);
  int(CUAPI* CtxSynchronize)();
  int(CUAPI* ModuleLoadDataEx)(Handle*, const void*, unsigned, int*, void**);
  int(CUAPI* ModuleGetFunction)(Handle*, Handle, const char*);
  int(CUAPI* MemGetInfo)(size_t*, size_t*);
  int(CUAPI* MemAlloc)(u64*, size_t);
  int(CUAPI* MemFree)(u64);
  int(CUAPI* MemAllocHost)(void**, size_t);
  int(CUAPI* MemFreeHost)(void*);
  int(CUAPI* MemcpyHtoD)(u64, const void*, size_t);
  int(CUAPI* MemcpyDtoH)(void*, u64, size_t);
  int(CUAPI* MemsetD8)(u64, unsigned char, size_t);
  int(CUAPI* LaunchKernel)(Handle, unsigned, unsigned, unsigned, unsigned, unsigned, unsigned, unsigned, Handle, void**, void**);
  int(CUAPI* GetErrorString)(int, const char**);
};
static Driver cu;

static std::string lastErrorText;
static const char* lastError = "No NVIDIA card could be used.";
static void failed(const std::string& why) {
  lastErrorText = why;
  lastError = lastErrorText.c_str();
}
/** Whether a call of the driver's went well; its own words kept where it did not. */
static bool ok(int result) {
  if (result == 0) return true;
  const char* s = nullptr;
  if (cu.GetErrorString && cu.GetErrorString(result, &s) == 0 && s) failed(s);
  else failed("the card's driver answered " + std::to_string(result));
  return false;
}

static bool loadDriver() {
#ifdef _WIN32
  HMODULE lib = LoadLibraryExA("nvcuda.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
#define FIND(name) (void*)GetProcAddress(lib, name)
#else
  void* lib = dlopen("libcuda.so.1", RTLD_NOW);
#define FIND(name) dlsym(lib, name)
#endif
  if (!lib) {
    failed("There is no NVIDIA driver on this computer.");
    return false;
  }
  bool all = true;
  auto take = [&](auto& call, const char* name) {
    call = reinterpret_cast<std::decay_t<decltype(call)>>(FIND(name));
    if (!call) all = false;
  };
  take(cu.Init, "cuInit");
  take(cu.DriverGetVersion, "cuDriverGetVersion");
  take(cu.DeviceGetCount, "cuDeviceGetCount");
  take(cu.DeviceGet, "cuDeviceGet");
  take(cu.DeviceGetName, "cuDeviceGetName");
  take(cu.DeviceGetAttribute, "cuDeviceGetAttribute");
  take(cu.DevicePrimaryCtxRetain, "cuDevicePrimaryCtxRetain");
  take(cu.CtxSetCurrent, "cuCtxSetCurrent");
  take(cu.CtxSynchronize, "cuCtxSynchronize");
  take(cu.ModuleLoadDataEx, "cuModuleLoadDataEx");
  take(cu.ModuleGetFunction, "cuModuleGetFunction");
  take(cu.MemGetInfo, "cuMemGetInfo_v2");
  take(cu.MemAlloc, "cuMemAlloc_v2");
  take(cu.MemFree, "cuMemFree_v2");
  take(cu.MemAllocHost, "cuMemAllocHost_v2");
  take(cu.MemFreeHost, "cuMemFreeHost");
  take(cu.MemcpyHtoD, "cuMemcpyHtoD_v2");
  take(cu.MemcpyDtoH, "cuMemcpyDtoH_v2");
  take(cu.MemsetD8, "cuMemsetD8_v2");
  take(cu.LaunchKernel, "cuLaunchKernel");
  take(cu.GetErrorString, "cuGetErrorString");
  if (!all) failed("The NVIDIA driver on this computer is too old for this helper.");
  return all;
}

enum Kernel { CLEAR_TABLE, BIN_FRAME, MOVE_TABLE, LIST_FILLED, COMPACT, ROW_CENTRES, PACK_CENTRES, KERNEL_COUNT };
static const char* const NAMES[KERNEL_COUNT] = {"clearTable", "binFrame", "moveTable", "listFilled", "compact", "rowCentres", "packCentres"};
static Handle kernels[KERNEL_COUNT];
static int cardCount = 0, card = 0;

/** The first card made ready with the kernels on it; false, with the reason kept, where it cannot be. */
static bool openCard() {
  if (!loadDriver()) return false;
  if (cu.Init(0) != 0 || cu.DeviceGetCount(&cardCount) != 0 || cardCount == 0) {
    cardCount = 0;
    failed("No NVIDIA card could be used.");
    return false;
  }
  Handle context = nullptr;
  if (!ok(cu.DeviceGet(&card, 0)) || !ok(cu.DevicePrimaryCtxRetain(&context, card)) || !ok(cu.CtxSetCurrent(context))) return false;
  char log[2048] = "";
  int options[] = {CU_LOG, CU_LOG_BYTES};
  void* values[] = {log, (void*)(uintptr_t)sizeof log};
  Handle module = nullptr;
  const int r = cu.ModuleLoadDataEx(&module, KERNELS, 2, options, values);
  if (r == CU_NEW_PTX) failed("The NVIDIA driver on this computer is too old for this helper.");
  else if (r == CU_BAD_PTX || r == CU_OLD_CARD) failed("This NVIDIA card is too old for this helper (it takes the GTX 16 and RTX 20 series and newer).");
  else ok(r);
  if (r != 0) {
    log[sizeof log - 1] = 0;
    if (log[0]) fprintf(stderr, "%s\n", log);
    return false;
  }
  for (int i = 0; i < KERNEL_COUNT; i++)
    if (!ok(cu.ModuleGetFunction(&kernels[i], module, NAMES[i]))) return false;
  return true;
}

template <class T> static bool alloc(T*& p, size_t n) { return ok(cu.MemAlloc((u64*)&p, n * sizeof(T))); }
template <class T> static void release(T*& p) {
  if (p) cu.MemFree((u64)p);
  p = nullptr;
}
template <class T> static bool zero(T* p, size_t n) { return ok(cu.MemsetD8((u64)p, 0, n * sizeof(T))); }
template <class T> static bool toCard(T* to, const T* from, size_t n) { return ok(cu.MemcpyHtoD((u64)to, from, n * sizeof(T))); }
template <class T> static bool fromCard(T* to, const T* from, size_t n) { return ok(cu.MemcpyDtoH(to, (u64)from, n * sizeof(T))); }
static bool settle() { return ok(cu.CtxSynchronize()); }
/** A kernel started over blocks × threads, its arguments of exactly the types s2c-capture.cu declares. */
template <class... A> static bool run(Kernel k, u64 blocks, unsigned threads, A... args) {
  void* at[] = {(void*)&args...};
  return ok(cu.LaunchKernel(kernels[k], (unsigned)blocks, 1, 1, threads, 1, 1, 0, nullptr, at, nullptr));
}

// ------------------------------------------------------------------ fusion

static bool makeTable(Table& t, u64 cap) {
  t.cap = cap;
  return alloc(t.key, cap) && alloc(t.w, cap) && alloc(t.sum, 3 * cap) && alloc(t.q, 6 * cap) && alloc(t.v, 3 * cap) && alloc(t.frames, cap) && alloc(t.last, cap) &&
         run(CLEAR_TABLE, (cap + 255) / 256, 256, t);
}
static void freeTable(Table& t) {
  release(t.key); release(t.w); release(t.sum); release(t.q); release(t.v); release(t.frames); release(t.last);
  t = Table();
}
static const u64 BYTES_PER_SLOT = 8 + 8 + 24 + 48 + 24 + 4 + 4;

/** Slots put in the order of their keys, keys sorted with them: a byte at a time from the lowest, 63 bits in all. */
static void sortByKey(std::vector<u64>& keys, std::vector<u64>& slots) {
  const size_t n = keys.size();
  std::vector<u64> k2(n), s2(n);
  for (int shift = 0; shift < 64; shift += 8) {
    size_t at[257] = {0};
    for (size_t i = 0; i < n; i++) at[((keys[i] >> shift) & 255) + 1]++;
    bool one = false; // every key has the same byte here: nothing to move
    for (int b = 1; b <= 256; b++) one = one || at[b] == n;
    if (one) continue;
    for (int b = 1; b <= 256; b++) at[b] += at[b - 1];
    for (size_t i = 0; i < n; i++) {
      const size_t to = at[(keys[i] >> shift) & 255]++;
      k2[to] = keys[i];
      s2[to] = slots[i];
    }
    keys.swap(k2);
    slots.swap(s2);
  }
}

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
  const bool usable = openCard();
  int driver = 0;
  if (cu.DriverGetVersion) cu.DriverGetVersion(&driver);
  char name[256] = "";
  int major = 0, minor = 0, cores = 0;
  size_t freeB = 0, totalB = 0;
  if (cardCount) {
    cu.DeviceGetName(name, sizeof name - 1, card);
    cu.DeviceGetAttribute(&major, CU_MAJOR, card);
    cu.DeviceGetAttribute(&minor, CU_MINOR, card);
    cu.DeviceGetAttribute(&cores, CU_CORES, card);
  }
  for (char* c = name; *c; c++) if (*c == '"' || *c == '\\' || (unsigned char)*c < 32) *c = ' ';
  if (!usable || !ok(cu.MemGetInfo(&freeB, &totalB))) {
    std::string why = lastError;
    for (char& c : why) if (c == '"' || c == '\\' || (unsigned char)c < 32) c = ' ';
    printf("{\"cards\":0,\"name\":\"%s\",\"why\":\"%s\",\"driver\":%d}\n", name, why.c_str(), driver);
    return 0;
  }
  printf("{\"cards\":%d,\"name\":\"%s\",\"compute\":\"%d.%d\",\"processors\":%d,\"totalBytes\":%zu,\"freeBytes\":%zu,\"driver\":%d}\n",
         cardCount, name, major, minor, cores, totalB, freeB, driver);
  return 0;
}

static int fuse() {
  char magic[4];
  unsigned version = 0, maxCells = 0;
  double s = 0;
  if (!readAll(magic, 4) || memcmp(magic, "S2CF", 4) || !readAll(&version, 4) || version != 1 || !readAll(&s, 8) || !readAll(&maxCells, 4) || !(s > 0))
    return answer(2, "The fusion stream did not begin as this helper knows it.");

  // What the card may take: the table may grow while two tables fit in 60% of its free memory.
  if (!openCard()) return answer(2, lastError);
  size_t freeB = 0, totalB = 0;
  if (!ok(cu.MemGetInfo(&freeB, &totalB))) return answer(2, lastError);
  u64 capLimit = 1;
  while ((capLimit * 2) * BYTES_PER_SLOT * 3 <= (u64)(freeB * 0.6)) capLimit *= 2; // old + new (twice as big) while growing
  const u64 cellLimit = (u64)maxCells < capLimit / 2 ? (u64)maxCells : capLimit / 2;

  Table t;
  if (!makeTable(t, 1ull << 20)) return answer(2, lastError);
  unsigned* dCount = nullptr;
  if (!alloc(dCount, 1) || !zero(dCount, 1)) return answer(2, "The card's memory could not be had.");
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
      if (!zero(dCount, 1)) return answer(2, "The card failed.");
      if (!run(MOVE_TABLE, (t.cap + 255) / 256, 256, t, bigger, dCount) || !settle()) return answer(2, "The card failed while the table grew.");
      freeTable(t);
      t = bigger;
    }
    // A table that cannot grow must still have a free slot for every point, or a search would never end.
    if ((u64)cells + n >= t.cap) return answer(1, "Too many cells for the card's memory.");
    if (n > room) {
      release(dPts); release(dW);
      room = n;
      if (!alloc(dPts, room * 3) || !alloc(dW, room)) return answer(2, "The card's memory could not hold a frame.");
    }
    if (!toCard(dPts, pts.data(), (size_t)n * 3)) return answer(2, "A frame could not be sent to the card.");
    if (hasW && !toCard(dW, wts.data(), n)) return answer(2, "A frame could not be sent to the card.");
    if (!run(BIN_FRAME, ((u64)n + 255) / 256, 256, t, (const float*)dPts, (const float*)(hasW ? dW : nullptr), (int)n, pose, s, frameNo, dCount)) return answer(2, "The card could not bin a frame.");
    if (!fromCard(&cells, dCount, 1)) return answer(2, "The card failed while binning.");
    if (cells > cellLimit || cells > t.cap * 3 / 4) return answer(1, "Too many cells for the memory there is.");
  }

  // Home: the filled slots packed, then sent in the order the service reads them.
  const unsigned count = cells;
  int* dKey = nullptr; double *dWs = nullptr, *dSum = nullptr, *dQ = nullptr, *dV = nullptr; unsigned *dFr = nullptr, *dAt = nullptr; u64 *dKeys = nullptr, *dSlots = nullptr;
  if (!alloc(dKey, (size_t)count * 3 + 3) || !alloc(dWs, (size_t)count + 1) || !alloc(dSum, (size_t)count * 3 + 3) || !alloc(dQ, (size_t)count * 6 + 6) ||
      !alloc(dV, (size_t)count * 3 + 3) || !alloc(dFr, (size_t)count + 1) || !alloc(dAt, 1) || !zero(dAt, 1) || !alloc(dKeys, (size_t)count + 1) || !alloc(dSlots, (size_t)count + 1))
    return answer(2, "The card's memory could not hold the result.");
  std::vector<u64> keys(count), slots(count);
  if (!run(LIST_FILLED, (t.cap + 255) / 256, 256, t, dAt, dKeys, dSlots) || (count && (!fromCard(keys.data(), dKeys, count) || !fromCard(slots.data(), dSlots, count))))
    return answer(2, "The card failed while packing the result.");
  sortByKey(keys, slots);
  if (count && (!toCard(dSlots, slots.data(), count) || !run(COMPACT, ((u64)count + 255) / 256, 256, t, count, (const u64*)dSlots, dKey, dWs, dSum, dQ, dV, dFr) || !settle()))
    return answer(2, "The card failed while packing the result.");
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
    if (p.bytes && !fromCard(buf.data(), (char*)p.d, p.bytes)) return answer(2, "The result could not be brought back from the card.");
    if (!writeAll(buf.data(), p.bytes)) return 12;
  }
  fflush(stdout);
  return 0;
}

// ------------------------------------------------------------------ laser line centres (centres.js's twin)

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
  if (!openCard()) return centresAnswer(2, lastError);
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
      if (hPix) cu.MemFreeHost(hPix);
      hPix = nullptr;
      release(dPix); release(dX); release(dW); release(dCounts); release(dAt); release(dOver); release(dOutX); release(dOutW);
      room = k;
      if (!ok(cu.MemAllocHost((void**)&hPix, picBytes * k)) || !alloc(dPix, picBytes * k) || !alloc(dX, (size_t)rows * MAXC) || !alloc(dW, (size_t)rows * MAXC) ||
          !alloc(dCounts, rows) || !alloc(dAt, rows) || !alloc(dOver, 1) || !alloc(dOutX, (size_t)rows * MAXC) || !alloc(dOutW, (size_t)rows * MAXC))
        return centresAnswer(2, "The card's memory could not hold a frame.");
    }
    if (!readAll(hPix, picBytes * k)) return centresAnswer(2, "A frame was cut short.");
    if (!toCard(dPix, hPix, picBytes * k) || !zero(dOver, 1))
      return centresAnswer(2, "A frame could not be sent to the card.");
    counts.resize(rows);
    unsigned over = 0;
    if (!run(ROW_CENTRES, (rows + 127) / 128, 128, (const unsigned char*)dPix, k, o, dX, dW, dCounts, dOver) || !fromCard(counts.data(), dCounts, rows) || !fromCard(&over, dOver, 1))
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
      if (!toCard(dAt, at.data(), rows)) return centresAnswer(2, "The card failed.");
      if (!run(PACK_CENTRES, (rows + 127) / 128, 128, rows, (const unsigned short*)dCounts, (const unsigned*)dAt, (const double*)dX, (const unsigned char*)dW, dOutX, dOutW) ||
          !fromCard(xs.data(), dOutX, n) || !fromCard(ws.data(), dOutW, n))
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
