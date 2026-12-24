// SPDX-License-Identifier: AGPL-3.0-only
// What a scan added to a part told (addscan.js, ROADMAP.md B8), in words: for
// the log, the AI model, the command line and MCP. Nothing else is loaded here.

const mm = (x) => `${Number(Math.abs(x).toPrecision(2))} mm`

/** A place where the new scan shows otherwise than the part. */
export function placeWords(p) {
  const at = `round (${p.at.join(', ')}) mm, ${p.area} mm²`
  if (p.beyond || p.mean === null) return `${at}: the scan is far from any face of the part`
  return `${at}: the scan is ${mm(p.mean)} ${p.mean > 0 ? 'outside the part (material is missing there)' : 'inside the part (it has too much there)'}, ${mm(p.worst)} at most`
}

/** What of an added scan's place no scan holds, but a size typed or points picked: a sentence each. */
export function heldWords(a) {
  const out = []
  if (a.across) out.push(`The size across the part along ${a.across.axis} is the ${a.across.mm} mm read with calipers, not one the scans measured.`)
  if (a.byHand?.length) out.push(`Only the points picked hold it ${a.byHand.map((l) => (l.how === 'round' ? `from turning about ${l.axis}` : `along ${l.axis}`)).join(' and ')}: sizes from the one scan's surface to the other's are there no better than the picking, and the part is not built again for them.`)
  return out
}

/** The last scan added to a part, by its result (result.json): a line each; none where none was added. */
export function addedLines(result) {
  const a = result?.addedScans?.at(-1)
  if (!a) return []
  const by = { markers: `by ${a.dots} marker dots both scans have`, points: 'from the points given', frame: 'where its file put it', shape: 'by the shape the two share' }[a.source] ?? 'where it was placed before'
  const lines = [`Added ${a.file}, placed ${by}: ${Math.round(100 * a.overlap)} % of it on the first scan, ${a.rms} mm RMS; ${a.freshArea} mm² the first did not see.`]
  if (a.taken === 'unseen') lines.push('The part looks the same turned over: it was taken as the side the first scan did not see.')
  lines.push(...heldWords(a))
  const was = a.before?.inferredPct
  const now = result.provenance?.inferredPct
  if (Number.isFinite(was) && Number.isFinite(now)) lines.push(`Of the part ${now} % is without a scan now, ${was} % before.`)
  if (a.filled) lines.push(`Of the ${a.filled.of} place${a.filled.of === 1 ? '' : 's'} to scan again ${a.filled.seen} ${a.filled.seen === 1 ? 'is' : 'are'} scanned now.`)
  if (!a.places?.length) lines.push('The part fits it.')
  else lines.push(`It shows otherwise than the part at ${a.places.length} place${a.places.length === 1 ? '' : 's'}${a.rebuilt ? ', and the part was built again' : ''}:`, ...a.places.map((p) => `  ${placeWords(p)}`))
  return lines
}
