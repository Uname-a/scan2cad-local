// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Free disk space, checked before a large write: a model download (up to
// 63 GB) or a job's run, so either is refused with a plain reason rather than
// failing part way with a full disk.

import fs from 'node:fs'
import path from 'node:path'

const GB = 1024 ** 3

/** Bytes free to this user on the disk that holds dir (or its nearest folder that exists); null when it cannot be read. */
export function freeBytes(dir) {
  let d = path.resolve(dir)
  while (!fs.existsSync(d)) {
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
  try {
    const s = fs.statfsSync(d)
    return Number(s.bavail) * Number(s.bsize)
  } catch {
    return null
  }
}

/**
 * Throws a plain message when the disk holding dir has less than need bytes
 * free, plus a margin left over so the disk is not filled to the last byte.
 * free(dir) overrides the reading, for tests. A disk that cannot be read is
 * let through: the write itself will say.
 */
export function checkRoom(dir, need, { what = 'this', margin = 1 * GB, free = freeBytes } = {}) {
  const have = free(dir)
  if (have == null || have >= need + margin) return have
  const gb = (n) => (n / GB).toFixed(1)
  throw Object.assign(new Error(`Not enough disk space for ${what}: it needs ${gb(need + margin)} GB and ${path.parse(path.resolve(dir)).root || dir} has ${gb(have)} GB free. Free some space and try again.`), { code: 'disk-full', need: need + margin, free: have })
}
