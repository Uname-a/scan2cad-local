// SPDX-License-Identifier: AGPL-3.0-only
// What a scan just made still lacks, under its row above the parts, while the
// part is still on the table (CAPTURE.md Y42): a side not seen, a face that
// reads noisy, a hole not seen to its end. With a CAD part given for the part
// being scanned, each scan is laid on it as it lands, and the faces none of
// them has seen are named and shown (Y78). The service reads the scans
// (capture/seen.js); this is its words, and the view (markerview.js).

import { api, esc } from './core.js'
import { t, tn } from '../i18n.js'
import { saySizes } from '../lengths.js'

/** Each scan's answer: `${addon}/${project}/${rel}` → what the bridge said. */
const told = new Map()
const keyOf = (addon, project, rel) => `${addon}/${project}/${rel}`
const number = (n) => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n)

/** An answer kept: from the service's { type: 'scan-seen' }, or asked for. */
export function keepSeen(addon, seen) {
  told.set(keyOf(addon, seen.project, seen.rel), seen)
}
const seenOf = (s) => told.get(keyOf(s.addon, s.project.id, s.rel)) ?? null

/** Read a scan of the list again now, and keep the answer. */
export async function askSeen(s) {
  keepSeen(s.addon, await api(`/api/scanners/${encodeURIComponent(s.addon)}/seen`, { method: 'POST', body: JSON.stringify({ project: s.project.id, rel: s.rel }) }))
}

/** One thing lacking, in words. */
const lackWords = (f) => saySizes(t(f.say.key, f.say.vars))

/** What the scans so far saw of the CAD part, in words. */
export function cadWords(c) {
  if (!c.fits) return [t('It does not lie on {name}: another part, or too little of it seen.', { name: c.name })]
  const out = [tn(c.scans, '{share} % of {name} seen by {n} scan so far.', '{share} % of {name} seen by {n} scans so far.', { share: number(Math.round(100 * c.share)), name: c.name })]
  if (c.unseen.length) out.push(tn(c.unseen.length, 'Face {list} has not been seen.', 'Faces {list} have not been seen.', { list: c.unseenList }))
  if (c.partly.length) out.push(tn(c.partly.length, 'Face {list} has been seen only in part.', 'Faces {list} have been seen only in part.', { list: c.partlyList }))
  if (!c.unseen.length && !c.partly.length) out.push(t('Every face has been seen: the part is covered.'))
  if (c.alike) out.push(t('The part looks nearly the same another way round, so a face may be named for its like.'))
  return out
}

/** The answer in one line, for the notice as a scan lands; '' where it lacks nothing. */
export function seenLine(seen) {
  const cad = seen.cad?.fits ? cadWords(seen.cad).slice(1, 2) : []
  const lines = seen.cad?.fits && !seen.cad.unseen.length && !seen.cad.partly.length ? cad : [...cad, ...seen.lacks.map(lackWords)]
  return lines[0] ?? ''
}

/** The answer under a scan's row; '' until there is one. */
export function seenBox(s, i) {
  const r = seenOf(s)
  if (!r) return ''
  const items = [...(r.cad ? cadWords(r.cad) : []), ...r.lacks.map(lackWords)]
  const drawn = r.cad?.dots?.length || r.lacks.length
  const show = drawn ? ` <button type="button" class="link small" data-seen-show="${i}">${esc(t('Show on the scan'))}</button>` : ''
  return `<div class="scan-mend"><p class="small">${esc(items.length ? t('Before you put the scanner down:') : t('Nothing seen to be lacking in this scan.'))}${show}</p>${items.length ? `<ul class="scan-steps">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`
}

/** What is lacking drawn on the scan: the CAD part's faces not seen as dots, each other thing numbered where it is. */
export async function showSeen(s) {
  const r = seenOf(s)
  if (!r) return
  const { showLayout } = await import('./markerview.js')
  const partly = new Set(r.cad?.partly ?? [])
  const findings = r.lacks.flatMap((f) => (f.kind === 'deep' ? f.holes.map((h) => ({ kind: 'deep', at: h.at, say: h.say })) : [{ kind: f.kind, at: f.at, say: f.say }]))
  await showLayout(
    s,
    { dots: (r.cad?.dots ?? []).map(([x, y, z, face]) => [x, y, z, partly.has(face) ? 1 : 2]), findings, markerMm: 0.8 },
    {
      title: t('What {name} still lacks', { name: s.project.name }),
      key: r.cad?.fits ? [{ grade: 2, say: t('Faces not seen') }, { grade: 1, say: t('Faces seen only in part') }] : [],
      none: r.cad?.fits ? cadWords(r.cad).join(' ') : t('Nothing seen to be lacking in this scan.'),
    },
  )
}

/** The CAD part an add-on's scans are laid on as they land, or the way to give one (Engineer). */
export function cadLine(a) {
  if (a.cad) return `<p class="dim small">${esc(tn(a.cad.faces, 'Each scan is laid on {name} as it lands: {n} face.', 'Each scan is laid on {name} as it lands: {n} faces.', { name: a.cad.name, n: number(a.cad.faces) }))} <button type="button" class="link small" data-cad-off="${esc(a.id)}">${esc(t('Take it away'))}</button></p>`
  return `<p class="small eng"><button type="button" class="link small" data-cad="${esc(a.id)}" title="${esc(t('Its STEP: each scan is then laid on it as it lands, and the faces no scan has seen yet are named, so that you can stop when the part is covered'))}">${esc(t('Which faces of a CAD part are not seen yet…'))}</button></p>`
}

/** The CAD part given (a File), or taken away (null). */
export async function setCad(addon, file) {
  const url = `/api/scanners/${encodeURIComponent(addon)}/cad`
  if (!file) return api(url, { method: 'DELETE' })
  const r = await fetch(`${url}?name=${encodeURIComponent(file.name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
  const body = await r.json().catch(() => null)
  if (!r.ok) throw new Error(body?.error ?? r.statusText)
  return body
}
