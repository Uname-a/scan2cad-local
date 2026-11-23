// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Banana Scan's agent server carries at most 40 000 characters an answer
// (mcp.js ANSWER_CAP); a longer one is written whole to a file and the answer
// is { truncated: true, file, bytes, keys, brief }. A part with a long feature
// tree passes it — the bench housing's, drafted — and a reader that took the
// stub for the answer saw no features at all. Read whole here.

import fs from 'node:fs'

/**
 * An answer as the command gave it: one written to a file read back whole and
 * the file removed (it is the engine's spill, not the person's); any other
 * answer as it is. null where the file cannot be read.
 */
export function wholeAnswer(json) {
  if (!json?.truncated || typeof json.file !== 'string') return json
  try {
    const full = JSON.parse(fs.readFileSync(json.file, 'utf8'))
    fs.rmSync(json.file, { force: true })
    return full
  } catch {
    return null
  }
}

/** A tool's result, { json, … }, with its answer whole: what the pipeline's own calls give, so no reader takes the stub for the answer. */
export const whole = (r) => (r?.json?.truncated && typeof r.json.file === 'string' ? { ...r, json: wholeAnswer(r.json) } : r)
