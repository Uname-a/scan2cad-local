// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The disk this app uses, for Settings → Storage (AUDIT F12): each part's
// folder by size, split into its outputs and the working files the clean-up
// rules (jobs.js cleanJobs) can take, the trash, and the space left. Reads
// only: what goes is decided by the clean-up rules, nothing here.

import fs from 'node:fs'
import path from 'node:path'
import { CLEAN_KINDS, cleanableFiles, TRASH } from './jobs.js'
import { freeBytes } from './disk.js'

/** Bytes of a file, or of the files in a folder all levels down; 0 when it is missing. */
export function sizeOf(p) {
  let st
  try {
    st = fs.lstatSync(p)
  } catch {
    return 0
  }
  if (st.isFile()) return st.size
  if (!st.isDirectory()) return 0
  let n = 0
  let names = []
  try {
    names = fs.readdirSync(p)
  } catch {
    return 0
  }
  for (const name of names) n += sizeOf(path.join(p, name))
  return n
}

/**
 * Each part in `dir` by size, largest first: { id, name, status, ended, bytes, outputs, kinds: { transcripts, … } , cleaned }.
 * jobs: the store's own job objects (else job.json read from each folder).
 * Returns { folder, jobs, total, trash, free }.
 */
export function storageReport(dir, { jobs = null, free = freeBytes } = {}) {
  const list =
    jobs ??
    (() => {
      try {
        return fs.readdirSync(dir).flatMap((id) => {
          try {
            return [JSON.parse(fs.readFileSync(path.join(dir, id, 'job.json'), 'utf8'))]
          } catch {
            return []
          }
        })
      } catch {
        return []
      }
    })()
  const rows = []
  for (const job of list) {
    if (!job?.id) continue
    const jobDir = path.join(dir, job.id)
    if (!fs.existsSync(jobDir)) continue
    const kinds = {}
    for (const k of CLEAN_KINDS) kinds[k] = cleanableFiles(jobDir, { [k]: true }).reduce((n, rel) => n + sizeOf(path.join(jobDir, rel)), 0)
    rows.push({
      id: job.id,
      name: job.name ?? job.id,
      status: job.status ?? null,
      ended: job.finished ?? job.created ?? null,
      bytes: sizeOf(jobDir),
      outputs: sizeOf(path.join(jobDir, 'out')),
      kinds,
      cleaned: job.cleaned ?? null,
    })
  }
  rows.sort((a, b) => b.bytes - a.bytes || String(a.name).localeCompare(String(b.name)))
  return {
    folder: dir,
    jobs: rows,
    total: rows.reduce((n, r) => n + r.bytes, 0),
    trash: sizeOf(path.join(dir, TRASH)),
    free: free(dir),
  }
}
