// SPDX-License-Identifier: AGPL-3.0-only
// What the kernels (s2c-capture.cu) and the program that runs them
// (s2c-capture.cpp) must agree on: the table of cells and the settings passed
// to the card, laid out alike by both compilers.
#ifndef S2C_CAPTURE_H
#define S2C_CAPTURE_H

typedef unsigned long long u64;
static const u64 EMPTY = ~0ull;
static const int BIAS = 1 << 20; // 21 bits a coordinate, as fuse.js's LIMIT

/** The table on the card: its pointers are the card's own, never followed by the program. */
struct Table {
  u64 cap;       // slots, a power of two
  u64* key;      // packed cell coordinates, EMPTY where free
  double* w;     // [cap]
  double* sum;   // [3 cap]
  double* q;     // [6 cap]
  double* v;     // [3 cap]
  unsigned* frames;
  int* last;
};

struct Pose { double m[12]; };

// Laser line centres (centres.js's twin).
static const int MAXC = 192; // ridges kept a row; more is said (status 3) and the service finds them itself
static const int RISE = 3;   // as centres.js

struct CentreOpts {
  int width, height, rowFrom, rowTo, step, minPeak, minContrast, reach, maxWidth;
  double level;
};

#endif
