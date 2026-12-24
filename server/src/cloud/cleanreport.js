// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's report (CLEANUP.md K22): what was read, every step and what it
// did, how far any point was moved, what was made up rather than scanned
// (dots filled, holes patched, sides drawn across), and the mesh. Kept as
// JSON beside the cleaned scan for a program to read, and as a page: printed
// to PDF by the engine's browser where it runs, else kept as HTML.

import fs from 'node:fs'
import path from 'node:path'
import { mark } from '../../public/i18n.js'
import { sizesIn } from '../../public/lengths.js'
import { translatorFor } from '../locale.js'
import { nameOf } from './clean.js'
import { OPS } from './ops.js'
import { MESH_OPS } from './meshops.js'
import { captureWords, trialWords } from '../capture/words.js'
import { settledText, triedText, unsureText } from '../../public/clean/unsure.js'
import { findingsOf } from './findings.js'
import { holesOf } from '../../public/clean/holes.js'

const r3 = (v) => (Number.isFinite(Number(v)) ? +Number(v).toFixed(3) : null)

/** The report's file names for a cleanup of this name: { json, pdf, html }. */
export function reportFiles(name) {
  const base = `${String(name || 'scan').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)}_clean_report`
  return { json: `${base}.json`, pdf: `${base}.pdf`, html: `${base}.html` }
}

/**
 * What the report says, as data: { name, made, scans, steps, result, moved, inferred, mesh, preset }. state: the
 * cleanup's (clean.js); name: the job's.
 */
export function reportOf(state, { name = 'scan', capture = null } = {}) {
  const did = new Map((state.current?.steps ?? []).map((s) => [s.id, s]))
  const total = state.scans.reduce((n, s) => n + (s.made ? 0 : (s.count ?? 0)), 0)
  const steps = state.steps.map((s) => {
    const d = did.get(s.id)
    return {
      op: s.op,
      words: OPS[s.op]?.words ?? s.op,
      note: s.params?.note ?? null,
      by: s.by ?? 'person',
      enabled: s.enabled !== false,
      removed: d && !d.error ? (d.did?.removed ?? Math.max(0, (d.before ?? 0) - (d.after ?? 0))) : null,
      moved: d?.did?.moved ? { max: r3(d.did.moved.max), median: r3(d.did.moved.median) } : null,
      dots: s.op === 'markers' && d?.did ? { taken: d.did.taken ?? 0, filled: d.did.filled ?? 0 } : null,
      // Scaling moves every point, on purpose: how far the furthest went (CAPTURE.md Y89).
      shifted: s.op === 'scale' && Number.isFinite(d?.did?.shifted) ? d.did.shifted : null,
      error: d?.error ?? null,
    }
  })
  const moved = steps.filter((s) => s.enabled && s.moved).reduce((m, s) => Math.max(m, s.moved.max ?? 0), 0)
  const scaled = steps.some((s) => s.enabled && s.op === 'scale')
  const shifted = steps.filter((s) => s.enabled && s.shifted !== null).reduce((m, s) => Math.max(m, s.shifted), 0)
  const c = state.mesh?.current
  // The mesh's own figure; a mesh made before it was kept, from its words (either wording: "N mm² drawn across",
  // "N mm² (x %) drawn across").
  const drawn = c?.drawnAcross ?? Number(/(\d+) mm²(?: \([\d.]+ %\))? drawn across/.exec(c?.how ?? '')?.[1] ?? 0)
  const meshDid = new Map((c?.steps ?? []).map((s) => [s.id, s]))
  const meshSteps = (state.mesh?.steps ?? []).map((s) => {
    const d = meshDid.get(s.id)
    // A smoothing moves the mesh no further than its limit (meshops.js): said with it (CAPTURE.md Y89).
    return { op: s.op, words: MESH_OPS[s.op]?.words ?? s.op, by: s.by ?? 'person', enabled: s.enabled !== false, did: d?.did ?? null, error: d?.error ?? null, limit: s.op === 'smooth' ? (Number(s.params?.limit) > 0 ? Number(s.params.limit) : 0.05) : null }
  })
  // Reductions sized by the person (a simplify, a triangle size) do what was asked, and are said where they stray past
  // ±0.1 mm from the mesh they were made of (CLEANUP.md, the accuracy rule; K44).
  const SPEC = 0.1
  const pastSpec = [
    ...meshSteps.filter((s) => s.enabled && s.op === 'simplify' && s.did?.deviation?.max > SPEC).map((s) => ({ what: 'simplify', max: s.did.deviation.max })),
    ...(c?.shaped?.deviation?.max > SPEC ? [{ what: 'size', max: c.shaped.deviation.max }] : []),
  ]
  const filledHoles = meshSteps.filter((s) => s.enabled && (s.op === 'fillHoles' || s.op === 'delete')).reduce((n, s) => n + (Number(s.did?.filled) || 0), 0)
  const kinds = {}
  for (const h of c?.holes?.list ?? []) kinds[h.kind ?? 'unknown'] = (kinds[h.kind ?? 'unknown'] ?? 0) + 1
  // Those of them left open on purpose (CLEANUP.md K83).
  const onPurpose = holesOf(state.mesh).filter((h) => h.state === 'left').map(({ across, kind, centre }) => ({ across, kind, centre }))
  return {
    name,
    made: new Date().toISOString(),
    preset: state.preset?.played ? state.preset.name : null,
    // The one click's check of itself (CLEANUP.md K75): the part kept, the steps tried again, what it is unsure of.
    checked: state.preset?.played && state.preset.partKept != null ? { partKept: state.preset.partKept, tried: (state.preset.tried ?? []).filter((x) => x.kept).map((x) => ({ op: x.op, words: OPS[x.op]?.words ?? x.op, was: x.was, now: x.now })), unsure: findingsOf(state).map(({ why, share, sure, name, at, answered }) => ({ why, share, sure, name, at, answered })) } : null,
    // What a scan taken through a scanner add-on was made with (CAPTURE.md Y13).
    capture: capture ?? null,
    scans: state.scans.map((s) => ({ name: nameOf(s), points: s.count, format: s.format, units: s.units, unitsFrom: s.unitsFrom, placed: Array.isArray(s.pose) && s.pose.some((v, i) => v !== [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1][i]) })),
    steps,
    // The box of the points kept (CLEANUP.md K73).
    result: { points: state.current?.count ?? null, of: total, size: state.current?.bounds?.size?.map(r3) ?? null },
    // How far points were moved (smoothing; scaling moves every point, on purpose), and what is made up, not scanned.
    moved: { max: r3(moved), scaled, shifted: r3(shifted) },
    inferred: { dotPoints: steps.filter((s) => s.enabled && s.dots).reduce((n, s) => n + s.dots.filled, 0), holesFilled: filledHoles, drawnAcross: drawn },
    pastSpec,
    mesh: c
      ? { triangles: c.triangles, edge: c.edge ?? null, closed: Boolean(c.closed), area: c.area ?? null, volume: c.closed ? (c.volume ?? null) : null, box: c.box ?? null, how: c.how ?? null, shaped: c.shaped ?? null, spikes: c.spikes ?? null, even: c.even ?? null, half: c.half ?? null, faults: c.doctor?.faults ?? null, holesLeft: kinds, leftOnPurpose: onPurpose, steps: meshSteps, files: c.files ?? [], stale: Boolean(state.mesh.stale), madeUp: c.madeUp ?? null, otherSide: c.otherSide ?? null }
      : null,
  }
}

const H = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The report as a page to print (A4), in the app's language, its lengths in mm or in inches (sizes, public/lengths.js). */
export function reportHtml(r, { lang = 'en', sizes = 'mm' } = {}) {
  const sz = sizesIn(sizes, { num: (v, d) => Number(v).toLocaleString(lang === 'en' ? 'en' : lang, { minimumFractionDigits: d, maximumFractionDigits: d }) })
  const { t, tn } = sz.texts(translatorFor(lang))
  /** A length as the run left it. */
  const L = (v) => (sz.inches && Number.isFinite(Number(v)) ? sz.num(Number(v)) : v)
  const fmt = (n) => Number(n ?? 0).toLocaleString(lang === 'en' ? 'en' : lang)
  const by = { app: t(mark('by the app')), person: t(mark('by you')), ai: t(mark('by the AI model')) }
  const stepRow = (s) => {
    const what = s.error
      ? t(mark('not applied: {why}'), { why: sz.say(s.error) })
      : !s.enabled
        ? t(mark('off'))
        : s.dots
          ? t(mark('{dots} dots, {filled} points laid where they were'), { dots: s.dots.taken, filled: fmt(s.dots.filled) })
          : s.moved
            ? t(mark('moved at most {mm} mm'), { mm: L(s.moved.max) })
            : s.shifted !== null && s.shifted !== undefined
              ? t(mark('every point moved, at most {mm} mm'), { mm: L(s.shifted) })
            : t(mark('−{n} points'), { n: fmt(s.removed ?? 0) })
    return `<tr><td>${H(s.note ? sz.say(s.note) : t(s.words))}</td><td>${H(by[s.by] ?? s.by)}</td><td>${H(what)}</td></tr>`
  }
  const m = r.mesh
  // A box's size, to a tenth of a mm (CLEANUP.md K73).
  const tenth = (v) => Number(v).toLocaleString(lang === 'en' ? 'en' : lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const side = (v) => (sz.inches ? sz.num(Number(v), 1) : tenth(v))
  const sizeWords = (z) => t(mark('{x} × {y} × {z} mm'), { x: side(z[0]), y: side(z[1]), z: side(z[2]) })
  const meshSize = m?.area
    ? m.volume !== null && m.volume !== undefined
      ? t(mark('Area {mm2} mm², volume {mm3} mm³, {size} across.'), { mm2: sz.inches ? sz.area(m.area) : fmt(Math.round(m.area)), mm3: sz.inches ? sz.volume(m.volume) : fmt(Math.round(m.volume)), size: m.box ? sizeWords(m.box.size) : '?' })
      : t(mark('Area {mm2} mm², {size} across; open, so no volume.'), { mm2: sz.inches ? sz.area(m.area) : fmt(Math.round(m.area)), size: m.box ? sizeWords(m.box.size) : '?' })
    : ''
  const KIND = {
    bore: (n) => tn(n, '{n} bore end', '{n} bore ends'),
    marker: (n) => tn(n, '{n} marker hole', '{n} marker holes'),
    gap: (n) => tn(n, '{n} small gap', '{n} small gaps'),
    unscanned: (n) => tn(n, '{n} side not scanned', '{n} sides not scanned'),
    unknown: (n) => tn(n, '{n} other opening', '{n} other openings'),
  }
  const sh = m?.shaped
  const shapedWords = sh
    ? [sh.most && sh.to !== sh.from ? t(mark('reduced to at most {n} triangles, at most {max} mm off'), { n: fmt(sh.most), max: L(sh.deviation?.max ?? '?') }) + (sh.deviation?.max > 0.1 ? ` · ${t(mark('reduced past ±0.1 mm, as asked'))}` : '') : null, sh.detail && sh.detail !== 'high' ? (sh.limit ? t(mark('smoothed for {detail} detail, moved at most {mm} mm'), { detail: t(sh.detail), mm: L(sh.limit) }) : t(mark('smoothed for {detail} detail'), { detail: t(sh.detail) })) : null, sh.size && sh.to !== sh.from ? t(mark('reduced to triangles about {mm} mm, at most {max} mm off'), { mm: L(sh.size), max: L(sh.deviation?.max ?? '?') }) + (sh.deviation?.max > 0.1 ? ` · ${t(mark('reduced past ±0.1 mm, as asked'))}` : '') : null].filter(Boolean).join('; ')
    : ''
  // The makers' choices (CLEANUP.md K71): spikes moved, as smoothing moves points; half-closed's holes shut.
  const k71Words = [
    // CLEANUP.md K72: made again of even triangles, and how far the mesh as made lies from them.
    m?.even ? t(mark('made again of even triangles about {mm} mm, smaller where it turns: {from} → {to} triangles, at most {max} mm off'), { mm: L(m.even.size), from: fmt(m.even.from), to: fmt(m.even.to), max: L(m.even.deviation?.max ?? '?') }) : null,
    m?.spikes?.moved ? t(mark('spikes taken off: {n} vertices moved back among their neighbours, the furthest {mm} mm'), { n: fmt(m.spikes.moved), mm: L(m.spikes.largest) }) : null,
    m?.half ? t(mark('half-closed: the holes round under {mm} mm shut, the larger left open'), { mm: L(m.half.perimeter) }) : null,
  ].filter(Boolean).join('; ')
  // A mesh step's row: a reduction says how far it strays, and past ±0.1 mm where it does.
  const meshDid = (s) => {
    if (s.op === 'smooth' && s.enabled && s.limit) return ` — ${t(mark('moved at most {mm} mm'), { mm: L(s.limit) })}`
    // CLEANUP.md K92: a face laid on the shape that fits it, how far that moved it.
    if (s.op === 'onto' && s.enabled && s.did) return ` — ${s.did.radius ? `${t(mark('onto a cylinder of Ø{mm} mm'), { mm: L(+(2 * s.did.radius).toFixed(3)) })} · ` : ''}${t(mark('moved at most {mm} mm'), { mm: L(s.did.max) })}${s.did.past ? ` · ${t(mark('past half of ±0.1 mm, as asked'))}` : ''}`
    // CLEANUP.md K90: faces moved on purpose, and a copy at another scale beside the mesh.
    if (s.enabled && s.did?.moved) return ` — ${t(mark('every face moved {mm} mm'), { mm: L(s.did.moved) })}`
    if (s.enabled && s.did?.wall) return ` — ${t(mark('a wall of {mm} mm'), { mm: L(s.did.wall) })}`
    if (s.enabled && s.did?.factor) return ` — ${t(mark('{pct} % of the part’s size: {file}'), { pct: +(100 * s.did.factor).toFixed(2), file: s.did.files[0] })}`
    const dv = s.op === 'simplify' && s.enabled ? s.did?.deviation : null
    return dv?.max == null ? '' : ` — ${t(mark('at most {mm} mm off'), { mm: L(dv.max) })}${dv.max > 0.1 ? ` · ${t(mark('reduced past ±0.1 mm, as asked'))}` : ''}`
  }
  return `<!doctype html><html lang="${H(lang)}"><head><meta charset="utf-8"><title>${H(r.name)}</title><style>
@page { size: A4; margin: 16mm }
body { font: 10.5pt/1.45 system-ui, "Segoe UI", sans-serif; color: #1b1f24 }
h1 { font-size: 16pt; margin: 0 0 2mm } h2 { font-size: 12pt; margin: 6mm 0 2mm; border-bottom: 1px solid #ccd } .dim { color: #5f6b7a }
table { border-collapse: collapse; width: 100% } td, th { text-align: left; padding: 1.2mm 2mm; border-bottom: 1px solid #e2e6eb; vertical-align: top }
th { font-weight: 600; color: #5f6b7a; font-size: 9.5pt }
</style></head><body>
<h1>${H(t(mark('Cleaned scan: {name}'), { name: r.name }))}</h1>
<div class="dim">${H(new Date(r.made).toLocaleString(lang === 'en' ? 'en-GB' : lang))}${r.preset ? ` · ${H(t(mark('cleaned with the preset {name}'), { name: r.preset }))}` : ''}</div>
${r.capture ? `<div class="dim">${H(t(mark('Scanned with {what}'), { what: sz.say(captureWords(r.capture, translatorFor(lang).t)) }))}</div>${trialWords(r.capture, translatorFor(lang).t) ? `<p><b>${H(trialWords(r.capture, translatorFor(lang).t))}</b></p>` : ''}
` : ''}<h2>${H(t(mark('Scans')))}</h2>
<table><tr><th>${H(t(mark('Scan')))}</th><th>${H(t(mark('Points')))}</th><th>${H(t(mark('Units')))}</th></tr>${r.scans.map((s) => `<tr><td>${H(s.name)}${s.placed ? ` <span class="dim">(${H(t(mark('placed on the others')))})</span>` : ''}</td><td>${fmt(s.points)}</td><td>${H(s.units)}</td></tr>`).join('')}</table>
<h2>${H(t(mark('Steps')))}</h2>
${r.steps.length ? `<table><tr><th>${H(t(mark('Step')))}</th><th>${H(t(mark('Made')))}</th><th>${H(t(mark('What it did')))}</th></tr>${r.steps.map(stepRow).join('')}</table>` : `<p>${H(t(mark('No steps: the scan as read.')))}</p>`}
<p>${H(t(mark('{kept} of {of} points kept.'), { kept: fmt(r.result.points), of: fmt(r.result.of) }))}${r.result.size ? ` ${H(t(mark('They span {size}.'), { size: sizeWords(r.result.size) }))}` : ''}</p>
${r.checked ? `<h2>${H(t(mark('Checked by itself')))}</h2><p>${H(t(mark('Of the part as scanned, {pct} % kept.'), { pct: +(100 * r.checked.partKept).toFixed(2) }))}</p>${r.checked.tried.map((x) => `<p>${H(triedText(x, t(x.words), t))}</p>`).join('')}${r.checked.unsure.length ? `<p><b>${H(t(mark('Unsure of:')))}</b></p><ul>${r.checked.unsure.map((u) => `<li>${H(unsureText(u, t))}${u.answered ? `: <b>${H(settledText(u, u.answered, t))}</b>` : ''}${u.at ? ` <span class="dim">(${u.at.map((v) => (sz.inches ? sz.num(Number(v), 1) : Number(v).toFixed(1))).join(', ')} ${sz.unit})</span>` : ''}</li>`).join('')}</ul>` : `<p>${H(t(mark('Nothing it was unsure of.')))}</p>`}` : ''}
<h2>${H(t(mark('Accuracy')))}</h2>
<p>${H(r.moved.max > 0 ? t(mark('Smoothing moved no point more than {mm} mm.'), { mm: L(r.moved.max) }) : t(mark('No step moved a point: what is kept lies where it was scanned.')))}${r.moved.scaled ? ` ${H(r.moved.shifted > 0 ? t(mark('The scan was scaled on purpose: its points moved up to {mm} mm.'), { mm: L(r.moved.shifted) }) : t(mark('The scan was scaled on purpose.')))}` : ''}</p>
<p>${H(t(mark('Made up rather than scanned: {dots} points where marker dots were, {holes} holes filled, {drawn} mm² drawn across where nothing was scanned.'), { dots: fmt(r.inferred.dotPoints), holes: fmt(r.inferred.holesFilled), drawn: sz.inches ? sz.area(r.inferred.drawnAcross) : fmt(r.inferred.drawnAcross) }))}</p>
${r.pastSpec?.length ? `<p><b>${H(t(mark('reduced past ±0.1 mm, as asked')))}</b>: ${H(t(mark('at most {mm} mm off'), { mm: L(Math.max(...r.pastSpec.map((x) => x.max))) }))}</p>` : ''}
${m ? `<h2>${H(t(mark('Mesh')))}</h2><p>${H(tn(m.triangles ?? 0, '{n} triangle', '{n} triangles', { n: fmt(m.triangles ?? 0) }))}${m.edge ? `, ${H(t(mark('about {mm} mm'), { mm: L(Number(m.edge).toPrecision(2)) }))}` : ''} · ${H(m.closed ? t(mark('closed')) : t(mark('open')))}${m.faults !== null ? ` · ${H(m.faults ? tn(m.faults, '{n} fault left', '{n} faults left') : t(mark('no faults')))}` : ''}${m.stale ? ` · ${H(t(mark('the points changed since: make it again to follow them')))}` : ''}</p>
${meshSize ? `<p>${H(meshSize)}</p>` : ''}
${shapedWords ? `<p>${H(shapedWords)}</p>` : ''}
${k71Words ? `<p>${H(k71Words)}</p>` : ''}
${Object.keys(m.holesLeft).length ? `<p>${H(t(mark('Left open:')))} ${Object.entries(m.holesLeft).map(([k, n]) => H((KIND[k] ?? KIND.unknown)(n))).join(', ')}${m.leftOnPurpose?.length ? `. ${H(tn(m.leftOnPurpose.length, '{n} of them on purpose.', '{n} of them on purpose.', { n: fmt(m.leftOnPurpose.length) }))}` : ''}</p>` : ''}
${m.steps.length ? `<table><tr><th>${H(t(mark('Mesh step')))}</th><th>${H(t(mark('Made')))}</th></tr>${m.steps.map((s) => `<tr><td>${H(t(s.words))}${s.enabled ? '' : ` (${H(t(mark('off')))})`}${s.error ? ` — ${H(sz.say(s.error))}` : H(meshDid(s))}</td><td>${H(by[s.by] ?? s.by)}</td></tr>`).join('')}</table>` : ''}
${m.madeUp ? `<p>${H(t(mark('{pct} % of its surface made up rather than scanned: amber in the PLY, OBJ, GLB and 3MF; the STL carries no colour.'), { pct: (100 * m.madeUp.share).toFixed(1) }))}</p>` : ''}
${m.otherSide?.points ? `<p>${H(t(mark('{n} points brought from the part’s other side, across its mirror plane, where there was no scan.'), { n: fmt(m.otherSide.points) }))}${m.otherSide.rms !== undefined ? ` ${H(t(mark('Where both sides were scanned they lie {mm} mm off each other.'), { mm: L(m.otherSide.rms) }))}` : ''}${m.otherSide.ends ? ` ${H(t(mark('Where the middle lies was told only by where its faces end: to a few tenths of a millimetre.')))}` : ''}</p>` : ''}
<p class="dim">${H(m.files.join(', '))}</p>` : ''}
</body></html>`
}

/**
 * The report written beside the cleaned scan (out/): JSON, and the page printed to PDF where printPdf is given and
 * works, else kept as HTML. Returns the files written.
 */
export async function writeReport(outDir, state, { name, capture = null, lang = 'en', sizes = 'mm', printPdf = null, log = () => {} } = {}) {
  const f = reportFiles(name)
  const r = reportOf(state, { name, capture })
  fs.writeFileSync(path.join(outDir, f.json), `${JSON.stringify(r, null, 1)}\n`)
  const html = path.join(outDir, f.html)
  fs.writeFileSync(html, reportHtml(r, { lang, sizes }))
  const written = [f.json]
  if (printPdf) {
    try {
      const pdf = await printPdf(html)
      if (pdf?.length) {
        fs.writeFileSync(path.join(outDir, f.pdf), pdf)
        fs.rmSync(html, { force: true })
        return [...written, f.pdf]
      }
    } catch (err) {
      log(`The report was not printed to PDF (${err.message}): kept as HTML`)
    }
  }
  fs.rmSync(path.join(outDir, f.pdf), { force: true })
  return [...written, f.html]
}
