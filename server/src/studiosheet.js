// SPDX-License-Identifier: AGPL-3.0-only
// An open surface of the part as triangles, for Studio to draw (PARITY.md
// X24): a sheet or a fitted surface is in no STEP and no STL of the part, so
// the engine writes it by itself, one face thick.

import fs from 'node:fs'
import path from 'node:path'

/** One body's triangles as the engine has them now: a binary STL's bytes, in the part's axes. dir: where it is written meanwhile; call: the engine's. */
export async function sheetStl({ body, dir, call }) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `sheet-${body}.stl`)
  try {
    await call('reverse_export_stl', { path: file, bodies: [body], surfaces: true, resolution: 'normal' })
    return fs.readFileSync(file)
  } finally {
    fs.rmSync(file, { force: true })
  }
}
