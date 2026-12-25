// SPDX-License-Identifier: AGPL-3.0-only
// <part>_inspection.pdf: the inspection report on paper — the verdict and
// its numbers, the colour map with each place over tolerance called out,
// the sizes read against standards, where the part comes from (measured or
// inferred), the scan's own warnings, and the part pictured. Laid out here
// as one HTML page, its pictures inside it; the browser page the engine
// runs in prints it (pageHost.printPdf).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sectionSvg } from './sections.js'
import { mark } from '../public/i18n.js'
import { sizesIn } from '../public/lengths.js'
import { placesOf, wrongAt } from '../public/places.js'
import { beforeWords, pairWords, valueWords } from '../public/readingwords.js'
import { trialWords } from './capture/words.js'
import { checkWords } from './scancheck.js'
import { surenessWords } from './sureness.js'
import { measuredHtml, measuredNames } from './measureset.js'
import { translatorFor } from './locale.js'
import { reportBrand } from './settings.js'
import { LOOSER_FACTOR } from './looser.js'
import { fieldLines } from './partfields.js'
import { writeInspectionData } from './inspectiondata.js'
import { photoSource } from './photos.js'
import { twentyWords } from './parttemp.js'

const VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version
  } catch {
    return ''
  }
})()

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const num = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)).toString() : '—')
const html = esc
/** The texts that say the unit in a word, as they read in inches. */
const IN_INCHES = {
  'Modelled by {who}. Lengths in millimetres; places in the run’s axes, the files in the scanner’s own coordinates.': mark('Modelled by {who}. Lengths in inches; places in the run’s axes, the files in the scanner’s own coordinates and in millimetres.'),
  'Modelled by {who}. Lengths in millimetres; places in the run’s axes, as exported.': mark('Modelled by {who}. Lengths in inches; places in the run’s axes, as exported. The files are in millimetres.'),
  'Lengths in millimetres; places in the CAD part’s own coordinates.': mark('Lengths in inches; places in the CAD part’s own coordinates.'),
  'Lengths in millimetres.': mark('Lengths in inches.'),
  '{file}: {triangles} triangles, {size} mm across, in {units} scaled to mm.': mark('{file}: {triangles} triangles, {size} mm across, its file in {units}.'),
}

const VERDICT = {
  done: [mark('Met'), 'ok'],
  target_reached: [mark('Target reached'), 'warn'],
  not_done: [mark('Not met'), 'bad'],
  changed: [mark('Changed after the build'), 'warn'],
}

/** A picture in the job's output folder as a data URI, or null. */
function picture(outDir, name) {
  const f = path.join(outDir, name)
  if (!fs.existsSync(f)) return null
  return `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`
}

const CSS = `
@page { size: A4; margin: 14mm 13mm 16mm; }
:root { --ink: #1d2433; --dim: #5b6475; --line: #d8dde6; --soft: #f3f5f8; --ok: #1f7a4a; --warn: #9a6400; --bad: #b3261e; --accent: #2457c5; }
* { box-sizing: border-box; }
body { margin: 0; font: 9.5pt/1.4 "Segoe UI", "Helvetica Neue", Arial, "Yu Gothic UI", "Meiryo", "Microsoft YaHei", "Malgun Gothic", "Noto Sans CJK JP", sans-serif; color: var(--ink); background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1 { font-size: 17pt; margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 11.5pt; margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1.5px solid var(--ink); break-after: avoid; }
/* On paper (STUDIO.md W87): a heading keeps the sentence under it and the table's first rows; a long name breaks rather than push the page wide, which the printer answers with smaller print. */
h2 + .note { break-after: avoid; }
h1, .meta, .built, .note, li, td, .tile { overflow-wrap: anywhere; } td.n { white-space: nowrap; }
tbody tr:nth-child(-n + 2):not(:last-child), tbody tr:nth-last-child(2) { break-after: avoid; }
.head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 8px; border-bottom: 3px solid var(--accent); }
.head .kind { font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.12em; color: var(--accent); font-weight: 600; }
.head > div:first-child { flex: 1 1 58%; min-width: 0; } .head .meta { flex: 0 1 auto; max-width: 42%; text-align: right; color: var(--dim); font-size: 8.5pt; }
.fields { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 14px; margin: 8px 0 0; }
.fields div { break-inside: avoid; overflow-wrap: anywhere; } .fields .wide { grid-column: 1 / -1; white-space: pre-line; }
.fields dt { color: var(--dim); font-size: 8pt; } .fields dd { margin: 0; font-weight: 600; } .fields .wide dd { font-weight: 400; }
.tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 10px; }
.tile { border: 1px solid var(--line); border-radius: 4px; padding: 6px 8px; background: var(--soft); break-inside: avoid; }
.tile .k { color: var(--dim); font-size: 8pt; }
.tile .v { font-size: 13pt; font-weight: 600; margin-top: 1px; }
.tile .s { color: var(--dim); font-size: 8pt; }
.tile.ok .v { color: var(--ok); } .tile.warn .v { color: var(--warn); } .tile.bad .v { color: var(--bad); }
.note { color: var(--dim); font-size: 8.5pt; margin: 4px 0 0; }
figure { margin: 6px 0 0; break-inside: avoid; }
figure img { max-width: 100%; max-height: 104mm; border: 1px solid var(--line); border-radius: 3px; display: block; }
figcaption { color: var(--dim); font-size: 8pt; margin-top: 3px; }
.legend { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 8pt; color: var(--dim); }
.legend > span:not(.bar) { white-space: nowrap; }
.legend > span:last-child { white-space: normal; }
.legend .bar { flex: 0 0 220px; height: 10px; border-radius: 2px; background: linear-gradient(to right, #0000ff, #00ffff, #00ff00, #ffff00, #ff0000); border: 1px solid var(--line); }
table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 8.5pt; }
th, td { text-align: left; padding: 3px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { background: var(--soft); font-weight: 600; }
tr { break-inside: avoid; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
.pin { display: inline-block; min-width: 16px; height: 16px; line-height: 16px; border-radius: 8px; text-align: center; color: #fff; font-weight: 700; font-size: 7.5pt; }
.pin.missing { background: #c62828; } .pin.excess { background: #1e4fd8; } .pin.carried { background: #8a5a00; }
ul { margin: 4px 0 0; padding-left: 16px; } li { margin: 2px 0; }
.warning { color: var(--bad); }
.built { color: var(--dim); font-size: 8.5pt; margin: 6px 0 0; }
.brand { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; min-height: 10mm; }
.brand img { max-height: 16mm; max-width: 60mm; object-fit: contain; display: block; }
.brand .co { font-size: 12.5pt; font-weight: 600; letter-spacing: -0.01em; }
`

/**
 * What a paper on the part says first, read off its result once for them all (this report, sendcopy.js): the words and
 * numbers it is written with (t, tn, sz, cad, esc), its date, and the tiles of its numbers, [{ k, v, s, tone }], the
 * verdict first.
 */
export function headOf(r, { lang = 'en', brand = null, sizes = 'mm' }) {
  const own = translatorFor(lang)
  const sz = sizesIn(sizes, { num: sizes === 'in' ? (x, d) => (typeof x === 'number' ? x.toFixed(d) : '—') : num })
  const tn = own.tn
  const t = sz.inches ? (key, vars) => own.t(IN_INCHES[key] ?? key, vars) : own.t
  // Checked against the person's CAD part (inspect.js), it is that part the paper speaks of: nothing was modelled.
  const cad = (part, theirs, vars) => t(r.inspect ? theirs : part, vars)
  // Every sentence and head goes through here on its way into the page: names are left as they are.
  const names = [r.name, r.scanFile, ...(r.readings ?? []).flatMap((x) => [x.name, x.a?.name, x.b?.name]), r.inspect?.reference, ...measuredNames(r.inspect), brand?.company, ...Object.values(r.fields ?? {}), ...(r.standards ?? []).map((s) => s.standard?.label)].filter((x) => typeof x === 'string')
  const esc = sz.inches ? (s) => html(sz.words(s, { keep: names, bare: true })) : html
  const at = (p) => (Array.isArray(p) ? p.map((c) => sz.num(c, 1)).join(', ') : '—')
  const T = r.tolerance?.T
  const rv = r.review ?? {}
  // Checked against the person's CAD part (inspect.js): pass or fail, and the part's material read the other way round.
  const iv = r.inspect?.verdict ?? null
  const [verdictKey, tone] = iv ? (iv.untold ? [mark('Cannot be told'), 'warn'] : iv.pass ? [mark('Pass'), 'ok'] : [mark('Fail'), 'bad']) : (VERDICT[r.status] ?? [null, 'warn'])
  // The verdict's own target: at the model's looser T where the part was judged at it (looser.js), as the Markdown report has it (AUDIT-2026-11-30 V6).
  const judged = r.judgedAt ?? null
  const target = judged?.target ?? rv.target
  // Built with no AI model there is no target to meet: a close part is not "Not met" in red (STUDIO.md W87).
  const noTarget = !iv && !r.inspect && !r.agent && r.status === 'not_done' && target?.target == null
  const verdict = noTarget ? t('No target set') : verdictKey ? t(verdictKey) : (r.status ?? '—')
  const prov = r.provenance
  let when = ''
  if (r.finished) {
    try {
      when = new Date(r.finished).toLocaleString(lang === 'en' ? 'en-GB' : lang, { dateStyle: 'long', timeStyle: 'short' })
    } catch {
      when = new Date(r.finished).toISOString()
    }
  }
  // A scan by a route whose accuracy is not shown yet (REQ-42): said over the verdict, and in its tile.
  const trial = trialWords(r.capture, t)
  // The numbers that say whether the part holds to the scan.
  const verdictNote = [
    trial ? t('a trial, as said above') : '',
    iv ? t('pass at {pct} % of the scan within ±{T} mm', { pct: num(iv.passPct, 0), T: num(T) }) : '',
    // The scanner's last check and its error (CAPTURE.md Y89).
    iv ? (r.inspect.check ? t('the scanner ±{e} mm by its last check ({date})', { e: num(r.inspect.check.errorMm, 3), date: r.inspect.check.date ?? '—' }) : t('no check of the scanner on record')) : '',
    iv ? '' : r.status === 'changed' ? t('against the scan: {pct} %', { pct: num(rv.withinT, 1) }) : target?.target != null ? t('target {pct} % within ±{T} mm', { pct: num(target.target, 0), T: num(target.tolerance ?? judged?.T ?? T) }) : '',
    r.status === 'target_reached' ? t('the plan’s verdict still open') : '',
    noTarget ? t('the figures beside it say how close the part comes to the scan') : '',
  ]
  const tiles = [
    { k: t('Verdict'), v: verdict, s: verdictNote.filter(Boolean).join(' · '), tone: noTarget ? '' : tone },
    { k: t('Within ±{T} mm', { T: num(T) }), v: `${num(rv.withinT, 1)} %`, s: `${t('of the scan')} · ${r.tolerance?.why ?? ''}` },
    // The share at the T the verdict was given at, beside the run's (V6).
    judged ? { k: t('Judged at ±{T} mm', { T: num(judged.T) }), v: `${num(judged.withinT, 1)} %`, s: `${t('the model’s own tolerance, counted up to {factor}× T with the STL watertight', { factor: LOOSER_FACTOR })}${judged.cut ? ` · ${t('it chose ±{T} mm', { T: num(judged.modelT) })}` : ''}` } : null,
    // Set by its datums (ROADMAP B7): the share the verdict goes by, beside the best fit's.
    r.inspect?.datums?.set ? { k: t('Set by the datums A, B and C'), v: `${num(r.inspect.datums.withinT, 1)} %`, s: t('of the scan within ±{T} mm, which the verdict goes by; beside it, by best fit', { T: num(T) }) } : null,
    { k: t('RMS / 95th percentile'), v: `${num(rv.rms)} / ${num(rv.p95)} mm`, s: cad(mark('distance from the scan to the part'), mark('distance from the scan to the CAD part')) },
    // A broken part carried on past its scan (pastbreak.js): the share without the scan at the break, beside the whole one.
    rv.thisSide ? { k: t('This side of the break'), v: `${num(rv.thisSide.withinT, 1)} %`, s: t('within ±{T} mm, the {pct} % of the scan at the break left out', { T: num(T), pct: num(rv.thisSide.leftOutPct, 1) }) } : null,
    r.inspect?.fit ? { k: t('Fit to the CAD part'), v: `RMS ${num(r.inspect.fit.rms)} mm`, s: t('{n} points matched; the scan moved into its coordinates, so places here are where the drawing has them', { n: r.inspect.fit.matched ?? '—' }) } : null,
    rv.missing || rv.excess ? { k: r.inspect ? t('Material beyond / short of the CAD part') : t('Material missing / extra'), v: `${num(rv.missing?.volume, 1)} / ${num(rv.excess?.volume, 1)} mm³`, s: t('{missing} % / {extra} % of the volume', { missing: num(rv.missing?.share, 2), extra: num(rv.excess?.share, 2) }) } : null,
    // The tolerable band beside T (AUDIT Q3), and the angle check (Q2).
    r.bands?.tolerable ? { k: t('Within ±{T} mm, tolerable', { T: num(r.bands.tolerable.mm) }), v: `${num(r.bands.tolerable.pct, 1)} %`, s: Number(T) !== r.bands.ideal.mm ? t('±{T} mm, the ideal: {pct} %', { T: num(r.bands.ideal.mm), pct: num(r.bands.ideal.pct, 1) }) : t('of the scan') } : null,
    r.angles ? { k: t('Angles, ±{deg}°', { deg: num(r.angles.limitDeg, 1) }), v: r.angles.off ? tn(r.angles.off, '{n} off', '{n} off') : t('All within'), s: t('{read} planes and axes read, {pairs} pairs', { read: r.angles.faces.read, pairs: r.angles.pairs.checked }), tone: r.angles.off ? 'bad' : 'ok' } : null,
    prov ? { k: t('Surface measured'), v: `${num(prov.backedPct, 1)} %`, s: cad(mark('inferred {pct} % — no scan behind it'), mark('{pct} % of the CAD part has no scan near it'), { pct: num(prov.inferredPct, 1) }) } : null,
    // bodyVolume is 0 where it is not held against the STL (threads loosened, a replacement piece): the STL's own then (V6).
    r.stl ? { k: t('Solid'), v: r.stl.manifold ? t('Watertight') : t('Not watertight'), s: `${num(r.stl.bodyVolume || r.stl.volume, 1)} mm³`, tone: r.stl.manifold ? 'ok' : 'bad' } : null,
  ].filter(Boolean)
  return { t, tn, sz, cad, esc, at, T, rv, target, prov, when, trial, tiles }
}

/** The readings pinned: a table of what each is of, on the part and on the scan. Empty without any. */
export function readingsHtml(list, { t, sz, esc }) {
  if (!list?.length) return ''
  const own = (v, unit) => (typeof v !== 'number' ? '—' : unit === '°' ? `${num(v, 2)}°` : `${sz.num(v, 3)} ${sz.unit}`)
  const row = (r) => {
    const head = `<td rowspan="${Math.max(r.values.length, 1)}"><b>${esc(r.name)}</b></td><td rowspan="${Math.max(r.values.length, 1)}">${esc(pairWords(r, t))}</td>`
    if (!r.values.length) return `<tr>${head}<td colspan="4">${esc(r.gone ? t('What it was measured on is no longer on the part.') : t('Nothing to measure between these.'))}</td></tr>`
    return r.values.map((v, i) => `<tr>${i ? '' : head}<td>${esc(valueWords(v, r, t))}</td><td class="n">${own(v.part, v.unit)}</td><td class="n">${own(v.scan, v.unit)}${v.u ? ` ± ${own(v.u, v.unit)}` : ''}${v.before ? ' *' : ''}</td><td class="n">${typeof v.part === 'number' && typeof v.scan === 'number' ? own(v.scan - v.part, v.unit) : '—'}</td></tr>`).join('')
  }
  return `<h2>${esc(t('Measured by hand'))}</h2><p class="note">${esc(t('Between two things picked in Studio: on the part exactly, and on the scan by the same faces fitted to it. ± is at 95 in 100, where it can be said.'))}</p><table><thead><tr><th>#</th><th>${esc(t('Between'))}</th><th>${esc(t('What'))}</th><th class="n">${esc(t('On the part'))}</th><th class="n">${esc(t('On the scan'))}</th><th class="n">${esc(t('Scan less part'))}</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>${list.some((r) => r.values.some((v) => v.before)) ? `<p class="note">* ${esc(beforeWords(t))}</p>` : ''}`
}

/**
 * The report's page: result is the job's result.json, outDir its output
 * folder (for the pictures), base the files' common name, lang the app's
 * language (src/locale.js). What the AI model wrote stays as it wrote it.
 * brand: the client's company and logo at its head (AUDIT F13; settings.js reportBrand), or null.
 * sizes: the unit its lengths are in, 'mm' or 'in' (public/lengths.js): every figure of it, the places' too.
 */
export function renderInspection(r, { outDir, base, sections = [], lang = 'en', brand = null, sizes = 'mm' }) {
  const { t, tn, sz, cad, esc, at, T, rv, target, prov, when, trial, tiles } = headOf(r, { lang, brand, sizes })
  const deviation = picture(outDir, `${base}_deviation.png`)
  const model = picture(outDir, `${base}_model.png`)
  const views = picture(outDir, `${base}_views.png`)
  const H = []
  H.push(`<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(t('{name} — inspection report', { name: r.name }))}</title><style>${CSS}</style></head><body>`)
  // The report under the client's name: their logo and company above the title (F13).
  if (brand?.company || brand?.logo) {
    const logo = brand.logo && /^image\/(png|jpeg|webp)$/.test(brand.logo.mime) && /^[A-Za-z0-9+/=]+$/.test(brand.logo.data) ? `<img src="data:${brand.logo.mime};base64,${brand.logo.data}" alt="${esc(brand.company || t('Logo'))}">` : ''
    H.push(`<div class="brand">${logo}${brand.company ? `<span class="co">${esc(brand.company)}</span>` : ''}</div>`)
  }
  H.push(`<div class="head"><div><div class="kind">${esc(r.inspect ? t('Inspection against the CAD part') : t('Inspection report'))}</div><h1>${esc(r.name)}</h1></div><div class="meta">${esc(when)}<br>${esc(t('Scan: {file}', { file: r.scanFile }))}<br>${r.inspect ? `${esc(t('CAD part: {file}', { file: r.inspect.reference }))}<br>` : ''}Scan2CAD Local ${esc(VERSION)}</div></div>`)
  // The part's own fields (partfields.js): its number, revision and customer, what it is made of and how, and in what words.
  const fields = fieldLines(r.fields, t)
  if (fields.length) H.push(`<dl class="fields">${fields.map((x) => `<div${x.key === 'description' || x.key === 'note' ? ' class="wide"' : ''}><dt>${esc(x.label)}</dt><dd>${esc(x.value)}</dd></div>`).join('')}</dl>`)

  if (trial) H.push(`<p class="warning"><b>${esc(trial)}</b></p>`)
  H.push(`<div class="tiles">${tiles.map((x) => `<div class="tile ${x.tone ?? ''}"><div class="k">${esc(x.k)}</div><div class="v">${esc(x.v)}</div><div class="s">${esc(x.s)}</div></div>`).join('')}</div>`)
  const u = r.agent?.usage
  const built = r.agent
    ? `${r.agent.external ? t('your own AI agent') : r.agent.model}${r.agent.fallback ? ` → ${r.agent.fallback.to}` : ''}, ${u?.turns != null ? tn(u.turns, '{n} turn', '{n} turns') : '—'}${u?.costKnown && u.cost ? `, $${u.cost.toFixed(2)}` : ''}`
    : r.route === 'hand'
      ? t('a person, by hand in Studio')
      : t('the built-in route (no AI model)')
  H.push(
    `<p class="built">${esc(
      // Checked against the person's own CAD part (inspect.js): no one modelled anything.
      r.inspect
        ? `${t('Nothing was modelled: the scan was held against {file}, the CAD part that came with it.', { file: r.inspect.reference })} ${r.inspect.fit ? t('Lengths in millimetres; places in the CAD part’s own coordinates.') : t('Lengths in millimetres.')}`
        : r.exportFrame === 'scan'
        ? t('Modelled by {who}. Lengths in millimetres; places in the run’s axes, the files in the scanner’s own coordinates.', { who: built })
        : t('Modelled by {who}. Lengths in millimetres; places in the run’s axes, as exported.', { who: built }),
    )}</p>`,
  )
  if (r.agent && target?.next && r.status !== 'done') H.push(`<p class="note">${esc(t('Still open: {what}.', { what: String(target.next).split(' — ')[0].replace(/^not done: /, '') }))}</p>`)

  // The colour map and its callouts.
  H.push(`<h2>${esc(cad(mark('Deviation: the part against the scan'), mark('Deviation: the scan against the CAD part')))}</h2>`)
  // The scan's mesh edited in Studio to model from (studiomesh.js): never what this sheet measures against.
  if (r.meshEdited) H.push(`<p class="note"><b>${esc(t('Measured against the scan as opened.'))}</b> ${esc(t('Its mesh was edited in Studio to model from; the edited mesh is not used here.'))}</p>`)
  const places = placesOf(rv)
  if (deviation) {
    H.push(`<figure><img src="${deviation}" alt="${esc(t('Deviation map'))}"><figcaption>${esc(!places.length ? t('The scan coloured by how far it lies off, the scale ±{T} mm; each numbered pin a place over tolerance, not measured one by one in this check.', { T: num(T) }) : cad(mark('The scan coloured by its distance from the part, the scale ±{T} mm; each numbered pin a place over tolerance, listed below.'), mark('The scan coloured by its distance from the CAD part, the scale ±{T} mm; each numbered pin a place over tolerance, listed below.'), { T: num(T) }))}</figcaption></figure>`)
    H.push(`<div class="legend"><span>−${sz.num(T)} ${sz.unit}</span><span class="bar"></span><span>+${sz.num(T)} ${sz.unit}</span><span>${esc(cad(mark('Red: the scan stands outside the part (material missing on the part). Blue: inside it (material extra).'), mark('Red: the scan stands outside the CAD part (material beyond it). Blue: inside it (short of it).')))}</span></div>`)
  } else if (places.length) {
    // No map pictured, but places over T: say so, not that there are none (V6).
    H.push(`<p class="note">${esc(t('The deviation map was not pictured; the places over ±{T} mm are listed below.', { T: num(T) }))}</p>`)
  } else {
    H.push(`<p class="note">${esc(views ? cad(mark('No place over ±{T} mm to point at: the part on the scan is pictured below.'), mark('No place over ±{T} mm to point at: the CAD part on the scan is pictured below.'), { T: num(T) }) : t('No place over ±{T} mm to point at.', { T: num(T) }))}</p>`)
  }
  if (places.length) {
    // The person's own CAD part came as one body: which face is whose has nothing to say.
    const made = !r.inspect || new Set(places.map((p) => p.madeBy).filter(Boolean)).size > 1
    H.push(`<table><thead><tr><th>#</th><th>${esc(cad(mark('On the part'), mark('Against the CAD part')))}</th><th class="n">${esc(t('Deepest, mm'))}</th><th class="n">${esc(t('Volume, mm³'))}</th><th class="n">${esc(t('Area, mm²'))}</th><th>${esc(t('Where (x, y, z mm)'))}</th>${made ? `<th>${esc(t('Face made by'))}</th>` : ''}</tr></thead><tbody>`)
    for (const p of places) {
      H.push(`<tr><td><span class="pin ${p.kind}">${esc(p.n)}</span></td><td>${esc(wrongAt(p, t, { inspect: Boolean(r.inspect) }))}${p.region ? ` — ${esc(p.region)}` : ''}</td><td class="n">${sz.num(p.mm, 2)}</td><td class="n">${sz.volume(p.mm3, 1)}</td><td class="n">${sz.area(p.area, 1)}</td><td>${at(p.at)}</td>${made ? `<td>${esc(p.madeBy || '—')}</td>` : ''}</tr>`)
    }
    H.push('</tbody></table>')
  }

  // Sections through the middle, across each axis (sections.js).
  const mids = sections.filter((x) => x.level === 50)
  if (mids.length) {
    H.push(`<h2>${esc(t('Sections through the middle'))}</h2>`)
    for (const x of mids) H.push(`<figure>${sectionSvg(x, { width: 680, maxHeight: 290, sizes }).replace('<svg ', '<svg style="max-width:100%;height:auto" ')}</figure>`)
    H.push(`<p class="note">${esc(cad(mark('The part’s outline over the scan cut at the same plane, each scan point coloured by its distance from it on the ±T scale above. Each is in the results as a DXF.'), mark('The CAD part’s outline over the scan cut at the same plane, each scan point coloured by its distance from it on the ±T scale above. Each is in the results as a DXF.')))}</p>`)
  }

  // The angle check (angles.js): each plane and axis against the scan, then the pairs meant parallel, square, 45° or coaxial.
  const ang = r.angles
  if (ang && (ang.elements.length || ang.pairList.length)) {
    const deg = (x) => (typeof x === 'number' ? `${num(x, 3)}°` : '—')
    const word = { ok: t('within'), off: t('off'), unread: t('not read'), 'as-scanned': t('as the scan has it'), look: t('check it') }
    const what = (e) => (e?.kind === 'datum' || !e ? t('the {axis} axis', { axis: e?.id ?? '?' }) : `${e.kind === 'plane' ? t('plane {id}', { id: e.id }) : t('axis {id}', { id: e.id })}${e.features?.length ? ` (${e.features.slice(0, 2).join(', ')})` : ''}`)
    const REL = { parallel: t('parallel to'), square: t('square to'), '45°': t('at 45° to'), coaxial: t('coaxial with') }
    H.push(`<h2>${esc(t('Angles: ±{deg}°', { deg: num(ang.limitDeg, 1) }))}</h2><p class="note">${esc(cad(mark('Each flat face and each round face’s axis against the scan under it; then the pairs within {window}° of parallel, square, 45° or coaxial, with each other and with the part’s axes, against the exact angle.'), mark('Each flat face and each round face’s axis of the CAD part against the scan under it; then the pairs within {window}° of parallel, square, 45° or coaxial, with each other and with the CAD part’s axes, against the exact angle.'), { window: num(ang.windowDeg, 0) }))}</p>`)
    const read = ang.elements.filter((e) => e.verdict !== 'unread').slice(0, 12)
    if (read.length) {
      H.push(`<table><thead><tr><th>${esc(t('Face'))}</th><th>${esc(t('Where (x, y, z mm)'))}</th><th class="n">${esc(t('Against the scan'))}</th><th class="n">±</th><th>${esc(t('Verdict'))}</th></tr></thead><tbody>`)
      for (const e of read) H.push(`<tr><td>${esc(what(e))}${e.diameter ? ` Ø${sz.num(e.diameter, 2)}` : ''}</td><td>${at(e.at)}</td><td class="n">${deg(e.tiltDeg)}</td><td class="n">${deg(e.seDeg)}</td><td class="${e.verdict === 'off' ? 'warning' : ''}">${esc(word[e.verdict])}</td></tr>`)
      H.push('</tbody></table>')
    }
    const pairs = ang.pairList.slice(0, 12)
    if (pairs.length) {
      H.push(`<table><thead><tr><th>${esc(t('Pair'))}</th><th class="n">${esc(cad(mark('Off on the part'), mark('Off on the CAD part')))}</th><th class="n">${esc(t('Off on the scan'))}</th><th>${esc(t('Verdict'))}</th></tr></thead><tbody>`)
      for (const p of pairs) H.push(`<tr><td>${esc(`${what(p.a)} ${REL[p.relation]} ${what(p.b)}`)}</td><td class="n">${deg(p.offDeg)}</td><td class="n">${deg(p.scanOffDeg)}</td><td class="${p.verdict === 'off' ? 'warning' : ''}">${esc(word[p.verdict])}</td></tr>`)
      H.push('</tbody></table>')
    }
  }

  // Named points, chosen faces and sizes, each with its own ± and verdict (measureset.js, CAPTURE.md Y48, Y94).
  H.push(measuredHtml(r.inspect, { t, sz, esc }))

  // What was pinned in Studio (readings.js, PARITY.md X31), as the part has it and as the scan does.
  H.push(readingsHtml(r.readings, { t, sz, esc }))

  // Sizes against standards.
  if (r.standards?.length) {
    H.push(`<h2>${esc(t('Sizes read against standards'))}</h2><table><thead><tr><th>${esc(t('Feature'))}</th><th class="n">${esc(t('Count'))}</th><th class="n">${esc(t('Measured, mm'))}</th><th class="n">${esc(cad(mark('Built, mm'), mark('On the CAD part, mm')))}</th><th>${esc(t('Standard'))}</th><th>${esc(t('Verdict'))}</th></tr></thead><tbody>`)
    for (const s of r.standards) H.push(`<tr><td>${esc(s.feature)} <span class="note">(${esc(s.side === 'bore' ? t('hole') : t('peg'))})</span></td><td class="n">${esc(s.count)}</td><td class="n">Ø${sz.num(s.measured, 2)}</td><td class="n">Ø${sz.num(s.built, 2)}</td><td>${esc(s.standard?.label ?? '—')}</td><td>${esc(s.verdict ?? '')}</td></tr>`)
    H.push('</tbody></table>')
  }

  // Where the part comes from.
  if (prov?.byFeature?.length) {
    H.push(`<h2>${esc(cad(mark('Where the part comes from'), mark('Where the scan covers the CAD part')))}</h2><p class="note">${esc(cad(mark('Each face sampled against the scan at ±{T} mm: measured where the scan is behind it, inferred where it is not (unseen, omitted or rebuilt).'), mark('Each face of the CAD part sampled against the scan: within ±{T} mm of it, partly, or with no scan near it.'), { T: num(prov.T) }))}</p>`)
    H.push(`<table><thead><tr><th>${esc(t('Feature'))}</th><th class="n">${esc(t('Faces'))}</th><th class="n">${esc(cad(mark('Measured'), mark('Within ±T')))}</th><th class="n">${esc(t('Partly'))}</th><th class="n">${esc(cad(mark('Inferred'), mark('No scan')))}</th><th class="n">${esc(t('Surface measured'))}</th></tr></thead><tbody>`)
    for (const f of prov.byFeature) H.push(`<tr><td>${esc(f.feature)}</td><td class="n">${f.faces}</td><td class="n">${f.measured}</td><td class="n">${f.partial}</td><td class="n">${f.inferred}</td><td class="n">${num(f.backedPct, 1)} %</td></tr>`)
    H.push('</tbody></table>')
  }
  const fin = r.agent?.finish
  if (fin?.inferred?.length || fin?.choices?.length) {
    H.push(`<h2>${esc(t('Inferred, and choices made'))}</h2><ul>`)
    for (const i of fin.inferred ?? []) H.push(`<li><b>${esc(t('Inferred: {region}', { region: i.region }))}</b> — ${esc([i.evidence, photoSource(i, t)].filter(Boolean).join(' '))}${i.at ? ` <span class="note">(${at(i.at)})</span>` : ''}</li>`)
    for (const c of fin.choices ?? []) H.push(`<li><b>${esc(t('Choice:'))}</b> ${esc(c.built)}${c.other ? ` <span class="note">${esc(t('Otherwise: {other}', { other: c.other }))}</span>` : ''}</li>`)
    H.push('</ul>')
  }

  // The scan itself.
  H.push(`<h2>${esc(t('The scan'))}</h2><ul>`)
  const scanLine = r.units && r.units.units !== 'mm'
    ? t('{file}: {triangles} triangles, {size} mm across, in {units} scaled to mm.', { file: r.scanFile, triangles: r.scan?.triangles ?? '—', size: num(r.scan?.size, 1), units: r.units.units })
    : t('{file}: {triangles} triangles, {size} mm across.', { file: r.scanFile, triangles: r.scan?.triangles ?? '—', size: num(r.scan?.size, 1) })
  H.push(`<li>${esc(scanLine)}</li>`)
  const cal = r.calibration
  if (cal) {
    const said = cal.calipers
      ? t('Scanner calibration “{name}” of {date} left out: the caliper readings taken on this part set its scale.', { name: cal.name, date: cal.date })
      : t('Scanner calibration “{name}” of {date} applied to the scan: {factors}, uncertainty ±{u} % (95 %).', { name: cal.name, date: cal.date, factors: cal.words, u: num(cal.uPct, 3) })
    H.push(`<li>${esc(said)}</li>`)
  }
  if (r.meshEdited) H.push(`<li>${esc(t('Mesh edited in Studio, for modelling only: {edits}.', { edits: r.meshEdited.edits.join('; ') }))}</li>`)
  if (r.twenty) H.push(`<li>${esc(twentyWords(r.twenty, t, (v) => num(v, 3)))}</li>`)
  H.push(`<li>${esc(t('Noise: {median} mm median, {p90} mm at the 90th percentile.', { median: num(r.qa?.noise?.median, 4), p90: num(r.qa?.noise?.p90, 4) }))}</li>`)
  // How sure the scan itself is, where it was fused from a scanner's frames (sureness.js, CAPTURE.md Y20).
  if (r.sureness) H.push(`<li>${esc(`${t('How sure the scan is')}: ${surenessWords(r.sureness, t, (v) => num(v, 4))}`)}</li>`)
  for (const c of r.scanChecks ?? []) H.push(`<li class="warning">${esc(checkWords(c, { t, lang }))}</li>`)
  for (const p of r.prep ?? []) H.push(`<li>${esc(p.step)}${p.note ? ` — <span class="note">${esc(p.note)}</span>` : ''}</li>`)
  H.push('</ul>')

  // The part pictured.
  if (model || views) {
    const name = cad(mark('The part'), mark('The CAD part'))
    H.push(`<h2>${esc(name)}</h2>`)
    if (model) H.push(`<figure><img src="${model}" alt="${esc(name)}"><figcaption>${esc(cad(mark('The part from six sides, the scan hidden.'), mark('The CAD part from six sides, the scan hidden.')))}</figcaption></figure>`)
    if (views) H.push(`<figure><img src="${views}" alt="${esc(cad(mark('The part on the scan'), mark('The CAD part on the scan')))}"><figcaption>${esc(cad(mark('The part on the scan.'), mark('The CAD part on the scan.')))}</figcaption></figure>`)
  }

  H.push('</body></html>')
  return H.join('\n')
}

/**
 * The report written as a PDF beside the part, printed by the page host;
 * the HTML is kept instead when nothing can print it. Returns { file, pdf }.
 * brand: the client's company and logo, as Settings → Report has them unless given.
 */
export async function writeInspection({ result, outDir, base, printPdf, log = () => {}, sections = [], lang = 'en', sizes = 'mm', brand = reportBrand() }) {
  const html = renderInspection(result, { outDir, base, sections, lang, sizes, brand })
  const htmlFile = path.join(outDir, `${base}_inspection.html`)
  const pdfFile = path.join(outDir, `${base}_inspection.pdf`)
  fs.writeFileSync(htmlFile, html)
  // The same as data beside it (CAPTURE.md Y52), for a program and for a spreadsheet.
  writeInspectionData(outDir, base, result, { company: brand?.company ?? null, app: VERSION })
  if (printPdf) {
    try {
      const pdf = await printPdf(htmlFile)
      if (pdf?.length) {
        fs.writeFileSync(pdfFile, pdf)
        fs.rmSync(htmlFile, { force: true })
        return { file: path.basename(pdfFile), pdf: true }
      }
    } catch (err) {
      log(`The inspection report was not printed to PDF (${err.message}): it is kept as HTML`)
    }
  }
  return { file: path.basename(htmlFile), pdf: false }
}
