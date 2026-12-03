#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Phase 0 probe for CAPTURE.md item Y6 (docs/capture-frames-file.md): reads a Revo Scan 6 project's frames file
// (cache/frames.dataset) and checks that each frame, placed by its stored pose, lands on Revo Scan's own fused cloud.
// A probe, not the reader of Y18: it is not shipped and nothing in the app uses it.
//
//   node scripts/capture-frames-probe.mjs <project folder> [--every N] [--sample N]
//
// The project folder is only read. The frames file is copied to a temporary file and the copy opened, because the
// file is SQLite with its first 16 bytes renamed. Give it a copy of a project, as the plan asks; never point it at
// a project Revo Scan has open. Decided 2 December 2026 (CAPTURE.md, decision 1): for the user's own use; nothing
// built on what it shows goes to a client before the lawyer's read (Y2).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : d; };
const every = opt('--every', 1);
const sampleN = opt('--sample', 300);
if (!dir) { console.error('usage: node scripts/capture-frames-probe.mjs <project folder> [--every N] [--sample N]'); process.exit(2); }

// ---- the project file and its calibration (plain files) --------------------------------------------------------
const revoxName = fs.readdirSync(dir).find((f) => f.endsWith('.revox'));
const revox = JSON.parse(fs.readFileSync(path.join(dir, revoxName), 'utf8'));
const f32 = (file) => { const b = fs.readFileSync(path.join(dir, 'param', file)); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
const Pl = f32('Pl.bin');                       // a leading 0, then the left rectified 3×3: fx 0 cx / 0 fy cy / 0 0 1
const cam = { fx: Pl[1], cx: Pl[3], fy: Pl[5], cy: Pl[6] };

// ---- the frames file, copied, its header put back -------------------------------------------------------------
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'frames-')), 'frames.sqlite');
fs.copyFileSync(path.join(dir, 'cache', 'frames.dataset'), tmp);
const header = Buffer.from('SQLite format 3\0', 'latin1');
const fd = fs.openSync(tmp, 'r+');
const was = Buffer.alloc(16); fs.readSync(fd, was, 0, 16, 0);
if (was.toString('latin1') !== 'RPAlgo_file_sys\0') throw new Error(`unexpected header ${JSON.stringify(was.toString('latin1'))}`);
fs.writeSync(fd, header, 0, 16, 0); fs.closeSync(fd);
const db = new DatabaseSync(tmp, { readOnly: true });
const tables = db.prepare("select name from sqlite_master where type='table'").all().map((r) => r.name);
const count = (t) => db.prepare(`select count(*) n from "${t}"`).get().n;

const dv = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
// Frame_Attr_pose, table_pose_optimized: int32 version 1, then a 4×4 matrix of doubles, row by row, in mm.
// The frame's points are placed as world = pose · p; the world is frame 0's camera.
function pose(u8) { const v = dv(u8); return Array.from({ length: 16 }, (_, i) => v.getFloat64(4 + 8 * i, true)); }
// Frame_Attr_points (laser modes): int32 version 4, int32 n, a block [int32 0][int32 8+12n][int32 1][int32 0]
// then n × float32 x y z in the frame's camera, mm; then a block of n float32 weights.
function laserPoints(u8) {
  const v = dv(u8); const n = v.getInt32(4, true); const out = new Float64Array(3 * n);
  for (let i = 0; i < 3 * n; i++) out[i] = v.getFloat32(24 + 4 * i, true);
  return out;
}
// Frame_Attr_rgbd (full-field and some other modes): int32 width, height, n, a flag, float32 scale (0.01 mm);
// then a bit mask of width × height bits, most significant bit first, row by row; then n uint16 depths, one per
// set bit, times the scale. The depth is in the left rectified camera (Pl.bin), so it is back-projected with it.
// Pl.bin is written for 1600 × 1200; some modes store depth at 800 × 600, so the camera is scaled to the width.
const FULL_WIDTH = 1600;
function depthPoints(u8) {
  const v = dv(u8); const w = v.getInt32(0, true), h = v.getInt32(4, true), n = v.getInt32(8, true), scale = v.getFloat32(16, true);
  const k0 = w / FULL_WIDTH; const c = { fx: cam.fx * k0, fy: cam.fy * k0, cx: (cam.cx + 0.5) * k0 - 0.5, cy: (cam.cy + 0.5) * k0 - 0.5 };
  const mlen = Math.ceil((w * h) / 8); const out = new Float64Array(3 * n); let k = 0;
  for (let byte = 0; byte < mlen; byte++) {
    const b = u8[20 + byte]; if (!b) continue;
    for (let bit = 0; bit < 8; bit++) {
      if (!(b & (0x80 >> bit))) continue;
      const px = byte * 8 + bit, x = px % w, y = (px / w) | 0;
      const z = v.getUint16(20 + mlen + 2 * k, true) * scale;
      out[3 * k] = ((x - c.cx) * z) / c.fx; out[3 * k + 1] = ((y - c.cy) * z) / c.fy; out[3 * k + 2] = z; k++;
    }
  }
  if (k !== n) throw new Error(`mask has ${k} bits set, record says ${n}`);
  return out;
}

// ---- Revo Scan's fused cloud, as the yardstick ------------------------------------------------------------------
function readPly(file) {
  const buf = fs.readFileSync(file); const end = buf.indexOf('end_header\n') + 11;
  const head = buf.subarray(0, end).toString('latin1');
  const n = Number(/element vertex (\d+)/.exec(head)[1]); const props = head.split('\n').filter((l) => l.startsWith('property'));
  if (!props.every((p) => p.startsWith('property float'))) throw new Error('only float PLY handled here');
  const v = new DataView(buf.buffer, buf.byteOffset + end); const s = props.length;
  const P = new Float64Array(3 * n), N = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { P[3 * i + j] = v.getFloat32(4 * (s * i + j), true); N[3 * i + j] = v.getFloat32(4 * (s * i + 3 + j), true); }
  return { P, N, n };
}
const cloudEntry = (revox.point_clouds || [])[0];
if (!cloudEntry) throw new Error('this project has no fused cloud to compare with');
const F = readPly(path.join(dir, cloudEntry.file));
const CELL = 1.0; const grid = new Map(); const key = (a, b, c) => `${a},${b},${c}`;
for (let i = 0; i < F.n; i++) {
  const k = key(Math.floor(F.P[3 * i] / CELL), Math.floor(F.P[3 * i + 1] / CELL), Math.floor(F.P[3 * i + 2] / CELL));
  (grid.get(k) || grid.set(k, []).get(k)).push(i);
}
// Nearest fused point within 1 mm, and the distance along its normal (point to surface).
function nearest(x, y, z) {
  const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL), gz = Math.floor(z / CELL); let best = -1, bd = 1.0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    for (const i of grid.get(key(gx + a, gy + b, gz + c)) || []) {
      const d = Math.hypot(F.P[3 * i] - x, F.P[3 * i + 1] - y, F.P[3 * i + 2] - z); if (d < bd) { bd = d; best = i; }
    }
  }
  if (best < 0) return null;
  return Math.abs((x - F.P[3 * best]) * F.N[3 * best] + (y - F.P[3 * best + 1]) * F.N[3 * best + 1] + (z - F.P[3 * best + 2]) * F.N[3 * best + 2]);
}
const median = (a) => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : NaN; };

// ---- report ----------------------------------------------------------------------------------------------------
console.log(`frames file version ${db.prepare('select version from FrameVersion').get().version}; tables:`);
for (const t of tables) console.log(`  ${t}${t === 'sqlite_sequence' ? '' : ` (${count(t)} rows)`}`);
const kind = tables.includes('Frame_Attr_points') ? 'points' : tables.includes('Frame_Attr_rgbd') ? 'rgbd' : null;
if (!kind) { console.log('no frames with points or depth in this file'); process.exit(0); }
console.log(`scan: mode ${revox.scan?.scan_mode}, line type ${revox.scan?.used_line_type}; frames stored as ${kind === 'points' ? 'laser points' : 'depth'}`);
console.log(`yardstick: ${cloudEntry.file} (${F.n} points)`);
const poses = new Map(db.prepare('select id, data from Frame_Attr_pose').all().map((r) => [r.id, pose(r.data)]));
const rows = db.prepare(`select id, data from "Frame_Attr_${kind}" order by id`).all();
let on = 0, off = 0; const perFrame = [];
for (const [idx, r] of rows.entries()) {
  if (idx % every) continue;
  const p = kind === 'points' ? laserPoints(r.data) : depthPoints(r.data); const n = p.length / 3; const T = poses.get(r.id);
  if (!n || !T) continue;
  const d = [];
  for (let s = 0; s < Math.min(sampleN, n); s++) {
    const i = Math.floor((s * n) / Math.min(sampleN, n));
    const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
    const q = nearest(T[0] * x + T[1] * y + T[2] * z + T[3], T[4] * x + T[5] * y + T[6] * z + T[7], T[8] * x + T[9] * y + T[10] * z + T[11]);
    if (q !== null) d.push(q);
  }
  if (d.length) { on++; perFrame.push(median(d)); } else off++;
}
console.log(`frames tried: ${on + off}; on the fused cloud: ${on}; with no point within 1 mm of it: ${off}`);
const s = [...perFrame].sort((a, b) => a - b);
if (s.length) console.log(`per-frame median distance to Revo Scan's surface: median ${median(s).toFixed(4)} mm, 90th percentile ${s[Math.floor(0.9 * (s.length - 1))].toFixed(4)} mm`);
db.close(); fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
