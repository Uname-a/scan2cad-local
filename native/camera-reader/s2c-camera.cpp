// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// s2c-camera: a scanner's camera read as an ordinary camera, with nothing sent
// to the scanner (CAPTURE.md Y108). Windows: Media Foundation, as
// scripts/capture-camera-probe.ps1 found it works (docs/capture-usb.md, "Opened
// as cameras"). Linux: V4L2. Nothing in here knows a brand: which camera, which
// picture type and which part of a frame to show are given on the command line
// by the add-on that runs it (server/src/capture/brands/<id>/camera.js).
//
//   s2c-camera list --vid 2207 --pid 110c --iface 0
//   s2c-camera run  --vid 2207 --pid 110c --iface 0 --format YUY2 --size 1600x1200
//                   [--head 32] [--preview-at 0 --preview-size 1600x1200 --preview-step 4 --preview-ms 200]
//
// Out (stdout), one line each:
//   type <i> <fourcc> <w>x<h>                 list: each picture type the camera offers
//   open <fourcc> <w> <h>                     run: the type is set; frames follow
//   first <ms>                                the first frame came, this long after the type was set
//   f <us> <bytes> <hex>                      every frame: the computer's clock (µs), its size, its first --head bytes
//   p <w> <h> <base64>                        every --preview-ms: one picture of the frame, made smaller (the brightest
//                                             pixel of each step × step block, so a thin laser line stays seen)
//   rec <frames> <skipped> <bytes>            a recording asked for is written: frames kept, frames left out because
//                                             the disk fell behind, bytes written
//   lost <n>                                  n frames' lines not said: whoever reads this had stopped reading (64 MB
//                                             waiting). Previews are let go sooner, unsaid, past 4 MB.
//   end <why>                                 quit, stalled, gone, or read <hex> (a read failed); then the program ends
//   none                                      no such camera (exit 2)
//   notype                                    the camera offers no such type (exit 3)
//   busy <hex>                                another program has the camera (exit 5)
//   denied <hex | path>                       the system keeps the camera from this program (exit 4): Windows' camera
//                                             privacy switch, or a Linux device node this user may not open
//   error <hex> <what>                        anything else (exit 1)
// In (stdin):
//   record <frames> <path>                    write the next <frames> frames whole into <path>, one after another
//   quit, or the end of input                 stop: the stream is closed, which puts the scanner's laser out (seen at
//                                             once on the MetroY Ultra, 3 December)
//
// The stream is never left running without this program: when the service
// goes, stdin ends and this stops; if it is killed, the system closes the
// camera. A frame not come within 20 s of opening, or 5 s of the last, ends
// it ("stalled").
//
// Built by scripts/build-camera-reader.mjs.

#ifdef _WIN32
#define _CRT_SECURE_NO_WARNINGS
#endif
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace {

struct Args {
  std::string cmd;
  unsigned vid = 0, pid = 0;
  int iface = -1;
  std::string format;  // YUY2, Y16, …: four letters at most
  int width = 0, height = 0;
  int head = 32;
  long previewAt = -1;
  int previewW = 0, previewH = 0, previewStep = 4, previewMs = 200;
};

// What is said goes out on a thread of its own, so the camera's thread never waits on whoever reads it: a service
// slow to read once cost frames (3 December, 5 of 653). Late previews are let go first (past OUT_SOFT queued); frame
// lines only when the reader of them has stopped reading for a long while (past OUT_HARD), said by "lost <n>".
std::mutex outLock;
std::condition_variable outCv;
std::deque<std::string> outQ;
size_t outQueued = 0;   // bytes waiting
size_t outPending = 0;  // lines not yet written out
unsigned long long outLost = 0;
const size_t OUT_SOFT = 4u << 20, OUT_HARD = 64u << 20;

void writer() {
  for (;;) {
    std::string s;
    bool more;
    {
      std::unique_lock<std::mutex> g(outLock);
      outCv.wait(g, [] { return !outQ.empty(); });
      s.swap(outQ.front());
      outQ.pop_front();
      outQueued -= s.size();
      more = !outQ.empty();
    }
    fwrite(s.data(), 1, s.size(), stdout);
    if (!more) fflush(stdout);
    std::lock_guard<std::mutex> g(outLock);
    outPending--;
    outCv.notify_all();
  }
}

void say(const char *fmt, ...) {
  va_list a, b;
  va_start(a, fmt);
  va_copy(b, a);
  int n = vsnprintf(nullptr, 0, fmt, a);
  va_end(a);
  std::string s(n > 0 ? (size_t)n + 1 : 1, '\n');
  if (n > 0) vsnprintf(&s[0], (size_t)n + 1, fmt, b);
  va_end(b);
  s.back() = '\n';
  std::lock_guard<std::mutex> g(outLock);
  if (fmt[0] == 'p' && outQueued > OUT_SOFT) return;
  if (fmt[0] == 'f' && fmt[1] == ' ' && outQueued > OUT_HARD) {
    outLost++;
    return;
  }
  if (outLost) {
    std::string lost = "lost " + std::to_string(outLost) + "\n";
    outLost = 0;
    outQueued += lost.size();
    outPending++;
    outQ.push_back(std::move(lost));
  }
  outQueued += s.size();
  outPending++;
  outQ.push_back(std::move(s));
  outCv.notify_all();
}

/** Waits, up to ms, for everything said to be written out: before the program ends. */
void drainOut(int ms) {
  std::unique_lock<std::mutex> g(outLock);
  outCv.wait_for(g, std::chrono::milliseconds(ms), [] { return outPending == 0; });
}

uint64_t nowUs() {
  return (uint64_t)std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

bool parseSize(const char *s, int &w, int &h) { return sscanf(s, "%dx%d", &w, &h) == 2 && w > 0 && h > 0 && w <= 16384 && h <= 16384; }

bool parse(int argc, char **argv, Args &a) {
  if (argc < 2) return false;
  a.cmd = argv[1];
  for (int i = 2; i + 1 < argc; i += 2) {
    std::string k = argv[i];
    const char *v = argv[i + 1];
    if (k == "--vid") a.vid = (unsigned)strtoul(v, nullptr, 16);
    else if (k == "--pid") a.pid = (unsigned)strtoul(v, nullptr, 16);
    else if (k == "--iface") a.iface = atoi(v);
    else if (k == "--format") a.format = v;
    else if (k == "--size") { if (!parseSize(v, a.width, a.height)) return false; }
    else if (k == "--head") a.head = atoi(v);
    else if (k == "--preview-at") a.previewAt = atol(v);
    else if (k == "--preview-size") { if (!parseSize(v, a.previewW, a.previewH)) return false; }
    else if (k == "--preview-step") a.previewStep = atoi(v);
    else if (k == "--preview-ms") a.previewMs = atoi(v);
    else return false;
  }
  if (a.head < 0 || a.head > 256 || a.previewStep < 1 || a.previewStep > 64 || a.previewMs < 20) return false;
  if (a.cmd == "list") return a.vid && a.iface >= 0;
  if (a.cmd == "run") return a.vid && a.iface >= 0 && !a.format.empty() && a.format.size() <= 4 && a.width > 0;
  return false;
}

// ------------------------------------------------------------------ what is done with each frame, on any system

const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
std::string base64(const std::vector<uint8_t> &b) {
  std::string s;
  s.reserve((b.size() + 2) / 3 * 4);
  size_t i = 0;
  for (; i + 2 < b.size(); i += 3) {
    uint32_t v = (uint32_t)b[i] << 16 | (uint32_t)b[i + 1] << 8 | b[i + 2];
    s += B64[v >> 18]; s += B64[(v >> 12) & 63]; s += B64[(v >> 6) & 63]; s += B64[v & 63];
  }
  if (i < b.size()) {
    uint32_t v = (uint32_t)b[i] << 16 | (i + 1 < b.size() ? (uint32_t)b[i + 1] << 8 : 0);
    s += B64[v >> 18]; s += B64[(v >> 12) & 63];
    s += i + 1 < b.size() ? B64[(v >> 6) & 63] : '=';
    s += '=';
  }
  return s;
}

/** A recording: frames handed over by the reading thread, written by its own thread, so the disk never holds the stream up. */
struct Recorder {
  std::mutex m;
  std::condition_variable cv;
  std::deque<std::vector<uint8_t>> queue;
  FILE *file = nullptr;
  int wanted = 0, taken = 0, skipped = 0;
  uint64_t bytes = 0;
  bool closing = false;
  std::thread worker;
  static const size_t MAX_QUEUED = 48;

  bool start(int frames, const std::string &path) {
    std::lock_guard<std::mutex> g(m);
    if (file || frames <= 0) return false;
    file = fopen(path.c_str(), "wb");
    if (!file) return false;
    wanted = frames; taken = 0; skipped = 0; bytes = 0; closing = false;
    if (worker.joinable()) worker.join();
    worker = std::thread([this] { run(); });
    return true;
  }
  /** Called with each frame: kept while the recording wants frames, left out (and counted) when the disk is behind. */
  void offer(const uint8_t *p, size_t n) {
    std::lock_guard<std::mutex> g(m);
    if (!file || closing) return;
    if (queue.size() >= MAX_QUEUED) skipped++;
    else queue.emplace_back(p, p + n);
    if (++taken >= wanted) closing = true;
    cv.notify_one();
  }
  void run() {
    for (;;) {
      std::vector<uint8_t> f;
      {
        std::unique_lock<std::mutex> g(m);
        cv.wait(g, [this] { return !queue.empty() || closing; });
        if (queue.empty() && closing) break;
        f.swap(queue.front());
        queue.pop_front();
      }
      if (fwrite(f.data(), 1, f.size(), file) == f.size()) bytes += f.size();
    }
    std::lock_guard<std::mutex> g(m);
    fclose(file);
    file = nullptr;
    say("rec %d %d %llu", taken - skipped, skipped, (unsigned long long)bytes);
  }
  void finish() {
    {
      std::lock_guard<std::mutex> g(m);
      closing = true;
      cv.notify_one();
    }
    if (worker.joinable()) worker.join();
  }
};

Recorder recorder;
std::atomic<bool> quitting{false};
std::atomic<uint64_t> lastFrameUs{0};
uint64_t openedUs = 0;
uint64_t lastPreviewUs = 0;
bool sawFirst = false;

void frame(const Args &a, const uint8_t *p, size_t n) {
  uint64_t t = nowUs();
  lastFrameUs = t;
  if (!sawFirst) {
    sawFirst = true;
    say("first %llu", (unsigned long long)((t - openedUs) / 1000));
  }
  char hex[2 * 256 + 1];
  size_t h = (size_t)a.head < n ? (size_t)a.head : n;
  for (size_t i = 0; i < h; i++) snprintf(hex + 2 * i, 3, "%02x", p[i]);
  hex[2 * h] = 0;
  say("f %llu %zu %s", (unsigned long long)t, n, hex);
  recorder.offer(p, n);
  if (a.previewAt >= 0 && a.previewW > 0 && t - lastPreviewUs >= (uint64_t)a.previewMs * 1000) {
    const int s = a.previewStep, w = a.previewW / s, hh = a.previewH / s;
    if ((size_t)a.previewAt + (size_t)a.previewW * a.previewH <= n) {
      lastPreviewUs = t;
      std::vector<uint8_t> out((size_t)w * hh);
      const uint8_t *pic = p + a.previewAt;
      for (int y = 0; y < hh; y++)
        for (int x = 0; x < w; x++) {
          uint8_t m = 0;
          for (int dy = 0; dy < s; dy++) {
            const uint8_t *row = pic + (size_t)(y * s + dy) * a.previewW + (size_t)x * s;
            for (int dx = 0; dx < s; dx++) m = row[dx] > m ? row[dx] : m;
          }
          out[(size_t)y * w + x] = m;
        }
      say("p %d %d %s", w, hh, base64(out).c_str());
    }
  }
}

/** stdin: "record <frames> <path>" and "quit"; the end of input is a quit. */
void listen() {
  char line[4200];
  while (fgets(line, sizeof line, stdin)) {
    size_t l = strlen(line);
    while (l && (line[l - 1] == '\n' || line[l - 1] == '\r')) line[--l] = 0;
    if (strncmp(line, "quit", 4) == 0) break;
    int frames = 0, at = 0;
    if (sscanf(line, "record %d %n", &frames, &at) == 1 && at > 0 && line[at]) {
      if (!recorder.start(frames, line + at)) say("rec 0 0 0");
    }
  }
  quitting = true;
}

/** Ends the program if the stream stops coming, or if a quit is not obeyed within 2 s (a read that never returns). */
void watchdog() {
  uint64_t quitAt = 0;
  for (;;) {
    std::this_thread::sleep_for(std::chrono::milliseconds(200));
    uint64_t t = nowUs();
    if (quitting) {
      if (!quitAt) quitAt = t;
      if (t - quitAt > 2000000) {
        say("end quit");
        drainOut(500);
        _Exit(0);
      }
      continue;
    }
    uint64_t last = lastFrameUs;
    if (openedUs && ((!last && t - openedUs > 20000000) || (last && t - last > 5000000))) {
      say("end stalled");
      drainOut(500);
      _Exit(6);
    }
  }
}

}  // namespace

#ifdef _WIN32
// ------------------------------------------------------------------ Windows: Media Foundation
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mf.lib")
#pragma comment(lib, "mfreadwrite.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "ole32.lib")

namespace {

std::string fourcc(const GUID &g) {
  char s[5] = {(char)(g.Data1 & 0xff), (char)((g.Data1 >> 8) & 0xff), (char)((g.Data1 >> 16) & 0xff), (char)((g.Data1 >> 24) & 0xff), 0};
  for (int i = 0; i < 4; i++) if (s[i] < 32 || s[i] > 126) return "?";
  std::string r = s;
  while (!r.empty() && r.back() == ' ') r.pop_back();
  return r;
}

bool busyCode(HRESULT hr) {
  return hr == (HRESULT)0xC00D3704 /* MF_E_HW_MFT_FAILED_START_STREAMING */ || hr == HRESULT_FROM_WIN32(ERROR_BUSY) || hr == HRESULT_FROM_WIN32(ERROR_SHARING_VIOLATION) ||
         hr == (HRESULT)0xC00DABE4 /* MF_E_VIDEO_RECORDING_DEVICE_LOCKED */ || hr == (HRESULT)0xC00DABE5 /* MF_E_VIDEO_RECORDING_DEVICE_PREEMPTED */;
}

int fail(HRESULT hr, const char *what) {
  if (hr == E_ACCESSDENIED) { say("denied %08lx", (unsigned long)hr); return 4; }
  if (busyCode(hr)) { say("busy %08lx", (unsigned long)hr); return 5; }
  say("error %08lx %s", (unsigned long)hr, what);
  return 1;
}

/** The camera whose symbolic link names the vid, pid and interface: activated as a media source, or null. */
IMFMediaSource *openCamera(const Args &a, HRESULT &why) {
  why = S_OK;
  IMFAttributes *q = nullptr;
  if (FAILED(why = MFCreateAttributes(&q, 1))) return nullptr;
  q->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID);
  IMFActivate **all = nullptr;
  UINT32 n = 0;
  why = MFEnumDeviceSources(q, &all, &n);
  q->Release();
  if (FAILED(why)) return nullptr;
  char want[64];
  snprintf(want, sizeof want, "vid_%04x&pid_%04x&mi_%02d", a.vid, a.pid, a.iface);
  IMFMediaSource *src = nullptr;
  for (UINT32 i = 0; i < n; i++) {
    WCHAR *link = nullptr;
    UINT32 len = 0;
    if (!src && SUCCEEDED(all[i]->GetAllocatedString(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, &link, &len))) {
      std::string low;
      for (UINT32 k = 0; k < len; k++) low += (char)towlower(link[k]);
      if (low.find(want) != std::string::npos) {
        why = all[i]->ActivateObject(IID_PPV_ARGS(&src));
        if (FAILED(why)) src = nullptr;
      }
      CoTaskMemFree(link);
    }
    all[i]->Release();
  }
  CoTaskMemFree(all);
  return src;
}

int run(const Args &a) {
  HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (FAILED(hr = MFStartup(MF_VERSION, MFSTARTUP_LITE))) return fail(hr, "MFStartup");
  IMFMediaSource *src = openCamera(a, hr);
  if (!src) {
    if (FAILED(hr)) return fail(hr, "open");
    say("none");
    return 2;
  }
  IMFAttributes *ra = nullptr;
  MFCreateAttributes(&ra, 1);
  ra->SetUINT32(MF_READWRITE_DISABLE_CONVERTERS, TRUE);
  IMFSourceReader *r = nullptr;
  hr = MFCreateSourceReaderFromMediaSource(src, ra, &r);
  ra->Release();
  if (FAILED(hr)) { src->Shutdown(); return fail(hr, "source reader"); }
  const DWORD S = (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM;
  IMFMediaType *chosen = nullptr;
  for (DWORD i = 0;; i++) {
    IMFMediaType *t = nullptr;
    if (FAILED(r->GetNativeMediaType(S, i, &t))) break;
    GUID st = {};
    UINT32 w = 0, h = 0;
    t->GetGUID(MF_MT_SUBTYPE, &st);
    MFGetAttributeSize(t, MF_MT_FRAME_SIZE, &w, &h);
    if (a.cmd == "list") say("type %lu %s %ux%u", (unsigned long)i, fourcc(st).c_str(), w, h);
    if (!chosen && fourcc(st) == a.format && (int)w == a.width && (int)h == a.height) { chosen = t; continue; }
    t->Release();
  }
  int code = 0;
  if (a.cmd == "run") {
    if (!chosen) { say("notype"); code = 3; }
    else if (FAILED(hr = r->SetCurrentMediaType(S, nullptr, chosen))) code = fail(hr, "set type");
    else {
      say("open %s %d %d", a.format.c_str(), a.width, a.height);
      openedUs = nowUs();
      std::thread(listen).detach();
      std::thread(watchdog).detach();
      while (!quitting) {
        DWORD actual = 0, flags = 0;
        LONGLONG ts = 0;
        IMFSample *s = nullptr;
        hr = r->ReadSample(S, 0, &actual, &flags, &ts, &s);
        if (FAILED(hr)) {
          if (!sawFirst && (busyCode(hr) || hr == E_ACCESSDENIED)) code = fail(hr, "read");
          else { say("end read %08lx", (unsigned long)hr); code = 1; }
          break;
        }
        if (flags & (MF_SOURCE_READERF_ERROR | MF_SOURCE_READERF_ENDOFSTREAM)) { say("end gone"); break; }
        if (!s) continue;
        IMFMediaBuffer *b = nullptr;
        if (SUCCEEDED(s->ConvertToContiguousBuffer(&b))) {
          BYTE *p = nullptr;
          DWORD max = 0, cur = 0;
          if (SUCCEEDED(b->Lock(&p, &max, &cur))) {
            frame(a, p, cur);
            b->Unlock();
          }
          b->Release();
        }
        s->Release();
      }
      if (quitting) say("end quit");
    }
    if (chosen) chosen->Release();
  }
  recorder.finish();
  r->Release();
  src->Shutdown();
  src->Release();
  MFShutdown();
  return code;
}

}  // namespace

#else
// ------------------------------------------------------------------ Linux: V4L2
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <unistd.h>
#include <linux/videodev2.h>

namespace {

std::string readText(const std::string &f) {
  FILE *h = fopen(f.c_str(), "r");
  if (!h) return "";
  char b[256] = {0};
  size_t n = fread(b, 1, sizeof b - 1, h);
  fclose(h);
  std::string s(b, n);
  while (!s.empty() && (s.back() == '\n' || s.back() == ' ')) s.pop_back();
  return s;
}

std::string fourcc(uint32_t f) {
  char s[5] = {(char)(f & 0xff), (char)((f >> 8) & 0xff), (char)((f >> 16) & 0xff), (char)((f >> 24) & 0xff), 0};
  std::string r = s;
  while (!r.empty() && r.back() == ' ') r.pop_back();
  if (r == "YUYV") return "YUY2";  // the same layout under Windows' name, so the add-on gives one name for both
  return r;
}

int xioctl(int fd, unsigned long req, void *arg) {
  int r;
  do r = ioctl(fd, req, arg); while (r < 0 && errno == EINTR);
  return r;
}

/** The video node of the scanner's camera: its USB interface is <iface>, its device <vid>:<pid>, and it captures. */
int openCamera(const Args &a, std::string &denied) {
  DIR *d = opendir("/sys/class/video4linux");
  if (!d) return -1;
  int fd = -1;
  struct dirent *e;
  char want[16];
  snprintf(want, sizeof want, ":1.%d", a.iface);
  while (fd < 0 && (e = readdir(d))) {
    if (strncmp(e->d_name, "video", 5) != 0) continue;
    std::string base = std::string("/sys/class/video4linux/") + e->d_name + "/device";
    char link[PATH_MAX];
    ssize_t l = readlink(base.c_str(), link, sizeof link - 1);
    if (l <= 0) continue;
    link[l] = 0;
    std::string ln = link;
    if (ln.size() < strlen(want) || ln.compare(ln.size() - strlen(want), strlen(want), want) != 0) continue;
    if (strtoul(readText(base + "/../idVendor").c_str(), nullptr, 16) != a.vid) continue;
    if (a.pid && strtoul(readText(base + "/../idProduct").c_str(), nullptr, 16) != a.pid) continue;
    std::string node = std::string("/dev/") + e->d_name;
    int f = open(node.c_str(), O_RDWR | O_NONBLOCK);
    if (f < 0) {
      if (errno == EACCES || errno == EPERM) denied = node;
      continue;
    }
    v4l2_capability cap = {};
    if (xioctl(f, VIDIOC_QUERYCAP, &cap) == 0 && (cap.device_caps & V4L2_CAP_VIDEO_CAPTURE) && (cap.device_caps & V4L2_CAP_STREAMING)) fd = f;
    else close(f);
  }
  closedir(d);
  return fd;
}

int run(const Args &a) {
  std::string denied;
  int fd = openCamera(a, denied);
  if (fd < 0) {
    if (!denied.empty()) { say("denied %s", denied.c_str()); return 4; }
    say("none");
    return 2;
  }
  bool have = false;
  uint32_t pix = 0;
  v4l2_fmtdesc fd_ = {};
  fd_.type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
  for (fd_.index = 0; xioctl(fd, VIDIOC_ENUM_FMT, &fd_) == 0; fd_.index++) {
    v4l2_frmsizeenum fs = {};
    fs.pixel_format = fd_.pixelformat;
    for (fs.index = 0; xioctl(fd, VIDIOC_ENUM_FRAMESIZES, &fs) == 0; fs.index++) {
      if (fs.type != V4L2_FRMSIZE_TYPE_DISCRETE) break;
      int i = (int)(fd_.index * 100 + fs.index);
      if (a.cmd == "list") say("type %d %s %ux%u", i, fourcc(fd_.pixelformat).c_str(), fs.discrete.width, fs.discrete.height);
      if (!have && fourcc(fd_.pixelformat) == a.format && (int)fs.discrete.width == a.width && (int)fs.discrete.height == a.height) { have = true; pix = fd_.pixelformat; }
    }
  }
  if (a.cmd == "list") { close(fd); return 0; }
  if (!have) { say("notype"); close(fd); return 3; }
  v4l2_format f = {};
  f.type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
  f.fmt.pix.width = a.width;
  f.fmt.pix.height = a.height;
  f.fmt.pix.pixelformat = pix;
  f.fmt.pix.field = V4L2_FIELD_NONE;
  if (xioctl(fd, VIDIOC_S_FMT, &f) < 0) {
    int c = errno == EBUSY ? 5 : 1;
    if (c == 5) say("busy %08x", errno); else say("error %08x set type", errno);
    close(fd);
    return c;
  }
  v4l2_requestbuffers rb = {};
  rb.count = 4;
  rb.type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
  rb.memory = V4L2_MEMORY_MMAP;
  if (xioctl(fd, VIDIOC_REQBUFS, &rb) < 0 || rb.count < 2) {
    int c = errno == EBUSY ? 5 : 1;
    if (c == 5) say("busy %08x", errno); else say("error %08x buffers", errno);
    close(fd);
    return c;
  }
  std::vector<void *> maps(rb.count);
  std::vector<size_t> lens(rb.count);
  for (unsigned i = 0; i < rb.count; i++) {
    v4l2_buffer b = {};
    b.type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
    b.memory = V4L2_MEMORY_MMAP;
    b.index = i;
    if (xioctl(fd, VIDIOC_QUERYBUF, &b) < 0) { say("error %08x buffer", errno); close(fd); return 1; }
    lens[i] = b.length;
    maps[i] = mmap(nullptr, b.length, PROT_READ | PROT_WRITE, MAP_SHARED, fd, b.m.offset);
    if (maps[i] == MAP_FAILED) { say("error %08x map", errno); close(fd); return 1; }
    xioctl(fd, VIDIOC_QBUF, &b);
  }
  v4l2_buf_type type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
  if (xioctl(fd, VIDIOC_STREAMON, &type) < 0) {
    int c = errno == EBUSY ? 5 : 1;
    if (c == 5) say("busy %08x", errno); else say("error %08x stream", errno);
    close(fd);
    return c;
  }
  say("open %s %d %d", a.format.c_str(), a.width, a.height);
  openedUs = nowUs();
  std::thread(listen).detach();
  std::thread(watchdog).detach();
  int code = 0;
  while (!quitting) {
    pollfd p = {fd, POLLIN, 0};
    int r = poll(&p, 1, 200);
    if (r < 0 && errno != EINTR) { say("end read %08x", errno); code = 1; break; }
    if (r <= 0) continue;
    if (p.revents & (POLLERR | POLLHUP)) { say("end gone"); break; }
    v4l2_buffer b = {};
    b.type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
    b.memory = V4L2_MEMORY_MMAP;
    if (xioctl(fd, VIDIOC_DQBUF, &b) < 0) {
      if (errno == EAGAIN) continue;
      if (errno == ENODEV) say("end gone"); else say("end read %08x", errno);
      code = errno == ENODEV ? 0 : 1;
      break;
    }
    if (!(b.flags & V4L2_BUF_FLAG_ERROR)) frame(a, (const uint8_t *)maps[b.index], b.bytesused);
    xioctl(fd, VIDIOC_QBUF, &b);
  }
  if (quitting) say("end quit");
  xioctl(fd, VIDIOC_STREAMOFF, &type);
  recorder.finish();
  for (unsigned i = 0; i < rb.count; i++) munmap(maps[i], lens[i]);
  close(fd);
  return code;
}

}  // namespace
#endif

int main(int argc, char **argv) {
  Args a;
  if (!parse(argc, argv, a)) {
    fprintf(stderr,
            "usage: s2c-camera list --vid <hex> --pid <hex> --iface <n>\n"
            "       s2c-camera run  --vid <hex> --pid <hex> --iface <n> --format <fourcc> --size <w>x<h> [--head <n>]\n"
            "                       [--preview-at <byte> --preview-size <w>x<h> --preview-step <n> --preview-ms <ms>]\n");
    return 1;
  }
  std::thread(writer).detach();
  int code = run(a);
  drainOut(2000);
  // Not a return: the writer still waits on its lock, which the end of main would take apart under it.
  fflush(stdout);
  _Exit(code);
}
