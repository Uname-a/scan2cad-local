// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The printable files (STL, 3MF) with threads that print: every thread the
// part has made looser by the print clearance — Banana Scan's thread offset,
// "every face of the thread moved into the material" — for the exports
// alone, then set back, so the STEP and the saved project keep the threads
// nominal. A thread given an offset of its own (a print45 thread drawn to
// print, say) keeps it.

/** The part's threads that built, by id, with the offset each has now. */
export async function threadsOf(tryCall) {
  const rows = (await tryCall('reverse_feature_list', { detail: 'brief' }, { quiet: true }))?.json?.features ?? []
  const out = []
  for (const r of rows) {
    if (r.kind !== 'thread' || r.status !== 'ok') continue
    const f = (await tryCall('reverse_feature_list', { feature: r.id }, { quiet: true }))?.json
    out.push({ id: r.id, name: r.name, offset: Number(f?.offset ?? f?.feature?.offset ?? 0) || 0 })
  }
  return out
}

/** The edits that loosen the threads without an offset of their own. */
export function clearanceEdits(threads, clearanceMm) {
  if (!(clearanceMm > 0)) return []
  return threads.filter((t) => !(t.offset > 0)).map((t) => ({ feature: t.id, set: { offset: clearanceMm } }))
}

/**
 * Run exportPrintable with the threads loosened by clearanceMm, then set them
 * back (one undo step). Returns { threads, clearanceMm } for what was
 * loosened, or { threads: 0 } when nothing was: no threads, no clearance, or
 * a thread that would not build looser (then the files are exported as built).
 */
export async function withPrintClearance({ tryCall, clearanceMm, log = () => {} }, exportPrintable) {
  const edits = clearanceEdits(await threadsOf(tryCall), clearanceMm)
  if (!edits.length) {
    await exportPrintable()
    return { threads: 0 }
  }
  const u = (await tryCall('reverse_feature_update', { features: edits, detail: 'none' }, { quiet: true }))?.json
  const built = u && !u.stopped && (u.updated ?? []).length === edits.length && u.updated.every((x) => x.status === 'ok')
  if (!built) {
    if (u) await tryCall('history_undo', {}, { quiet: true })
    log('The threads would not build with the print clearance: the printable files have them as built')
    await exportPrintable()
    return { threads: 0, refused: true }
  }
  try {
    await exportPrintable()
  } finally {
    // Back to nominal, for the STEP and the project.
    await tryCall('history_undo', {}, { quiet: true })
  }
  log(`Printable files: ${edits.length} thread${edits.length === 1 ? '' : 's'} ${clearanceMm} mm looser to print; the STEP keeps them nominal`)
  return { threads: edits.length, clearanceMm }
}
