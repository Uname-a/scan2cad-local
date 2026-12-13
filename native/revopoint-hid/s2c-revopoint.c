// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// s2c-revopoint: the Revopoint scanner add-on's way to the scanner's control
// channel (its USB HID interface 4; docs/capture-usb.md). It does two things
// only, both agreed with the user on 3 December 2026 (CAPTURE.md Y7, Y88):
// it listens, and it asks for the temperature with exactly the query Revo Scan
// sends once a minute. It can send nothing else.
//
//   s2c-revopoint run
//
// Lines out (stdout), one each:
//   ready                      the scanner's channel is open
//   temp <v1> <v2> ...         an answer to the temperature query: its values in thousandths of a degree
//   calib <json>               the calibration's temperature file, when Revo Scan reads it from the scanner
//   none                       no scanner; the program ends (exit 2)
//   denied <path>              Linux: the scanner is there, but this user may not open it (no udev rule; exit 4)
//   gone                       the scanner went; the program ends (exit 3)
// Lines in (stdin):
//   temp                       send the temperature query
//   quit, or the end of input  end
//
// Everything else the scanner sends is dropped here and never leaves this
// program: the files Revo Scan reads, its activation file and serial among
// them. Nothing is written to the scanner but the query.
//
// Built by scripts/build-revopoint-hid.mjs. Windows: tried on a MetroY Ultra.
// Linux (hidraw): compiled clean with gcc -Wall -Wextra, not yet tried on a scanner; the scanner needs
// desktop/build/linux/70-scan2cad-revopoint.rules for anyone but root to open it.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

#define REPORT 1024

static uint32_t u32(const unsigned char *p) { return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }

/** The query, as Revo Scan sends it: 5a5a5a5a, 06 05 00 00, zeros, 256 at byte 40, then 0x13 and 1 as u32. */
static void query(unsigned char *m /* REPORT + 1, report number 0 first */) {
  memset(m, 0, REPORT + 1);
  unsigned char *r = m + 1;
  r[0] = r[1] = r[2] = r[3] = 0x5a;
  r[4] = 0x06; r[5] = 0x05;
  r[40] = 0x00; r[41] = 0x01;          /* 256 */
  r[44] = 0x13;                        /* the temperature */
  r[48] = 0x01;
}

/** One report from the scanner: printed only when it is a temperature answer or the calibration's temperature file. */
static void take(const unsigned char *r, size_t n) {
  if (n < 48 || r[0] != 0x5a || r[1] != 0x5a || r[2] != 0x5a || r[3] != 0x5a) return;
  uint32_t len = u32(r + 40);
  const unsigned char *p = r + 44;
  size_t have = n - 44;
  if (r[4] == 0x06 && r[5] == 0x05 && have >= 12 && u32(p) == 0x13) {
    uint32_t count = u32(p + 8);
    if (count == 0 || count > 8 || have < 12 + 4 * (size_t)count) return;
    char line[160];
    int at = snprintf(line, sizeof line, "temp");
    for (uint32_t i = 0; i < count; i++) {
      uint32_t v = u32(p + 12 + 4 * i);
      if (v > 200000) return;            /* not a temperature */
      at += snprintf(line + at, sizeof line - at, " %u", v);
    }
    printf("%s\n", line);
    fflush(stdout);
    return;
  }
  if (r[4] == 0x00 && r[5] == 0x05 && len > 0 && len <= have && len < 900) {
    static const char head[] = "{\"date\":\"";
    if (memcmp(p, head, sizeof head - 1) != 0) return;
    char text[900];
    for (uint32_t i = 0; i < len; i++) {
      if (p[i] < 0x20 || p[i] > 0x7e) return;
      text[i] = (char)p[i];
    }
    text[len] = 0;
    if (!strstr(text, "\"scanner\":")) return;
    printf("calib %s\n", text);
    fflush(stdout);
  }
}

#ifdef _WIN32
#include <windows.h>
#include <setupapi.h>
#include <hidsdi.h>
#pragma comment(lib, "setupapi.lib")
#pragma comment(lib, "hid.lib")

static HANDLE dev = INVALID_HANDLE_VALUE;

/** The scanner's control channel: a HID interface whose path names VID 2207, PID 110C and interface 4. */
static HANDLE openScanner(void) {
  GUID g;
  HidD_GetHidGuid(&g);
  HDEVINFO set = SetupDiGetClassDevsA(&g, NULL, NULL, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
  if (set == INVALID_HANDLE_VALUE) return INVALID_HANDLE_VALUE;
  SP_DEVICE_INTERFACE_DATA d;
  d.cbSize = sizeof d;
  HANDLE h = INVALID_HANDLE_VALUE;
  for (DWORD i = 0; h == INVALID_HANDLE_VALUE && SetupDiEnumDeviceInterfaces(set, NULL, &g, i, &d); i++) {
    DWORD need = 0;
    SetupDiGetDeviceInterfaceDetailA(set, &d, NULL, 0, &need, NULL);
    if (!need) continue;
    SP_DEVICE_INTERFACE_DETAIL_DATA_A *det = (SP_DEVICE_INTERFACE_DETAIL_DATA_A *)malloc(need);
    if (!det) break;
    det->cbSize = sizeof *det;
    if (SetupDiGetDeviceInterfaceDetailA(set, &d, det, need, NULL, NULL)) {
      char low[1024];
      size_t k = 0;
      for (; det->DevicePath[k] && k < sizeof low - 1; k++) low[k] = (char)(det->DevicePath[k] >= 'A' && det->DevicePath[k] <= 'Z' ? det->DevicePath[k] + 32 : det->DevicePath[k]);
      low[k] = 0;
      if (strstr(low, "vid_2207&pid_110c") && strstr(low, "&mi_04"))
        h = CreateFileA(det->DevicePath, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, NULL);
    }
    free(det);
  }
  SetupDiDestroyDeviceInfoList(set);
  return h;
}

static DWORD WINAPI reader(LPVOID unused) {
  (void)unused;
  unsigned char buf[REPORT + 1];
  OVERLAPPED o;
  HANDLE ev = CreateEventA(NULL, TRUE, FALSE, NULL);
  for (;;) {
    memset(&o, 0, sizeof o);
    o.hEvent = ev;
    ResetEvent(ev);
    DWORD got = 0;
    if (!ReadFile(dev, buf, sizeof buf, NULL, &o) && GetLastError() != ERROR_IO_PENDING) break;
    if (!GetOverlappedResult(dev, &o, &got, TRUE)) break;
    if (got > 1) take(buf + 1, got - 1);   /* report number first */
  }
  printf("gone\n");
  fflush(stdout);
  ExitProcess(3);
  return 0;
}

static int sendQuery(void) {
  unsigned char m[REPORT + 1];
  query(m);
  OVERLAPPED o;
  memset(&o, 0, sizeof o);
  o.hEvent = CreateEventA(NULL, TRUE, FALSE, NULL);
  DWORD done = 0;
  BOOL ok = WriteFile(dev, m, sizeof m, NULL, &o) || GetLastError() == ERROR_IO_PENDING;
  if (ok) ok = GetOverlappedResult(dev, &o, &done, TRUE);
  CloseHandle(o.hEvent);
  return ok && done == sizeof m;
}

int main(int argc, char **argv) {
  if (argc < 2 || strcmp(argv[1], "run") != 0) {
    fprintf(stderr, "usage: s2c-revopoint run\n");
    return 1;
  }
  dev = openScanner();
  if (dev == INVALID_HANDLE_VALUE) {
    printf("none\n");
    return 2;
  }
  printf("ready\n");
  fflush(stdout);
  CreateThread(NULL, 0, reader, NULL, 0, NULL);
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    if (strncmp(line, "quit", 4) == 0) break;
    if (strncmp(line, "temp", 4) == 0 && !sendQuery()) {
      printf("gone\n");
      fflush(stdout);
      return 3;
    }
  }
  CloseHandle(dev);
  return 0;
}

#else
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <unistd.h>
#include <pthread.h>

static int dev = -1;
/* The scanner's node when it is there but this user may not open it (root only, with no udev rule). */
static char denied[512];

/** The scanner's control channel: the hidraw node whose device is 2207:110C on USB interface 4. */
static int openScanner(void) {
  DIR *d = opendir("/sys/class/hidraw");
  if (!d) return -1;
  struct dirent *e;
  int fd = -1;
  while (fd < 0 && (e = readdir(d))) {
    if (strncmp(e->d_name, "hidraw", 6) != 0) continue;
    char p[512], text[4096], link[1024];
    snprintf(p, sizeof p, "/sys/class/hidraw/%s/device/uevent", e->d_name);
    FILE *f = fopen(p, "r");
    if (!f) continue;
    size_t n = fread(text, 1, sizeof text - 1, f);
    fclose(f);
    text[n] = 0;
    for (size_t i = 0; i < n; i++) if (text[i] >= 'a' && text[i] <= 'z') text[i] -= 32;
    if (!strstr(text, "HID_ID=0003:00002207:0000110C")) continue;
    snprintf(p, sizeof p, "/sys/class/hidraw/%s/device", e->d_name);
    ssize_t l = readlink(p, link, sizeof link - 1);
    if (l <= 0) continue;
    link[l] = 0;
    if (!strstr(link, ":1.4/")) continue;
    snprintf(p, sizeof p, "/dev/%s", e->d_name);
    fd = open(p, O_RDWR);
    if (fd < 0 && (errno == EACCES || errno == EPERM)) snprintf(denied, sizeof denied, "%s", p);
  }
  closedir(d);
  return fd;
}

static void *reader(void *unused) {
  (void)unused;
  unsigned char buf[REPORT];
  for (;;) {
    ssize_t got = read(dev, buf, sizeof buf);   /* no report number on hidraw reads */
    if (got <= 0) break;
    take(buf, (size_t)got);
  }
  printf("gone\n");
  fflush(stdout);
  _exit(3);
  return NULL;
}

static int sendQuery(void) {
  unsigned char m[REPORT + 1];
  query(m);
  return write(dev, m, sizeof m) == (ssize_t)sizeof m;
}

int main(int argc, char **argv) {
  if (argc < 2 || strcmp(argv[1], "run") != 0) {
    fprintf(stderr, "usage: s2c-revopoint run\n");
    return 1;
  }
  dev = openScanner();
  if (dev < 0 && denied[0]) {
    printf("denied %s\n", denied);
    return 4;
  }
  if (dev < 0) {
    printf("none\n");
    return 2;
  }
  printf("ready\n");
  fflush(stdout);
  pthread_t t;
  pthread_create(&t, NULL, reader, NULL);
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    if (strncmp(line, "quit", 4) == 0) break;
    if (strncmp(line, "temp", 4) == 0 && !sendQuery()) {
      printf("gone\n");
      fflush(stdout);
      return 3;
    }
  }
  close(dev);
  return 0;
}
#endif
