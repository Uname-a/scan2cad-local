// SPDX-License-Identifier: AGPL-3.0-only
// <part>_REPORT.md: the target, what was reached, how it was built, and every
// inferred, skipped or open region — stated, never rounded up.

import fs from 'node:fs'
import { describeHint } from './hints.js'
import { nameOf } from './standards.js'
import { reportBrand } from './settings.js'
import { snapSummary } from './profile.js'
import { patternWords } from './details.js'
import { elementWords, otherWords, pairWords } from './angles.js'
import { flatWords } from './flatpattern.js'
import { teethWords } from './gears.js'
import { roundWords } from './rounds.js'
import { SHOWS_SHORT, photoSource } from './photos.js'
import { translatorFor } from './locale.js'
import { LOOSER_FACTOR } from './looser.js'
import { checkWords } from './scancheck.js'
import { mark } from '../public/i18n.js'
import { chosenWords } from './chosen.js'
import { sizesIn } from '../public/lengths.js'
import { placesOf, skinsOf, wrongAt } from '../public/places.js'
import { fieldLines } from './partfields.js'
import { captureWords, trialWords } from './capture/words.js'
import { surenessWords } from './sureness.js'
import { measuredMarkdown, measuredNames } from './measureset.js'
import { clock as minutes } from './compare.js'
import { longest } from './runclock.js'
import { twentyWords } from './parttemp.js'

/** The steps of a run (pipeline.js stage()), as the job's line says them (public/app/words.js STAGES). */
const STAGE_WORDS = { engine: mark('starting the engine'), ingest: mark('reading the files'), cleanfirst: mark('cleaning the scan'), merge: mark('merging the scans'), open: mark('opening the scan'), wrap: mark('closing the point cloud'), inspect: mark('checking the scan'), repair: mark('repairing the scan'), align: mark('aligning'), model: mark('modelling'), review: mark('second opinion'), export: mark('exporting'), verify: mark('measuring against the scan'), report: mark('writing the report') }
/** A time of the run's clock: seconds under a minute, m:ss from there. */
const span = (seconds) => (seconds < 60 ? `${n(seconds, 1)} s` : minutes(seconds))

const n = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)).toString() : '—')

/**
 * Whether the part was built as a moulded or cast one: the built-in route's moulded shell, or the model's archetype. The
 * scan check reads any even pair of skins up to 3 mm apart as sheet metal (pipeline.js sheetMetal), so a moulded part's
 * walls came out "sheet metal" in the tolerance and the scan check while "How it was built" said moulded: the report
 * printed both (AUDIT-2026-11-30 R5). Built so, those lines say walls.
 */
export function builtMoulded(r) {
  if (r?.profile?.moulded || (r?.profile?.leaning && r.profile.leaning.draftDeg?.length !== 0)) return true
  const a = String(r?.agent?.finish?.archetype ?? '')
  return !/sheet/i.test(a) && /\bmou?ld|\binjection|\bcast(ing)?\b|\bdie-cast/i.test(a)
}

/**
 * brand: the client's company and logo at the head (AUDIT F13; settings.js reportBrand), the logo inside the file. lang: the
 * app's language (PLAN UX-10): its headings, labels, verdicts and the scan's warnings. How the part was built, and what the AI
 * model or the engine wrote, stays as it was written, in English or the model's language.
 * sizes: the unit its lengths are in, 'mm' or 'in' (public/lengths.js): the tables' by sz, the sentences' figures as the report is given back.
 */
export function renderReport(r, { brand = null, lang = 'en', sizes = 'mm' } = {}) {
  const sz = sizesIn(sizes, { num: sizes === 'in' ? (x, d) => (typeof x === 'number' ? x.toFixed(d) : '—') : n })
  const { t, tn } = translatorFor(lang)
  // Checked against the person's CAD part (inspect.js), it is that part the report speaks of: nothing was modelled.
  const cad = (part, theirs, vars) => t(r.inspect ? theirs : part, vars)
  /** A table's head and its rule. */
  const head = (...cells) => [`| ${cells.map((c) => (c ? sz.words(t(c)) : '')).join(' | ')} |`.replaceAll('|  |', '| |'), `|${'---|'.repeat(cells.length)}`]
  const f = r.agent?.finish
  const L = []
  if (brand?.logo && /^image\/(png|jpeg|webp)$/.test(brand.logo.mime) && /^[A-Za-z0-9+/=]+$/.test(brand.logo.data)) L.push(`![${String(brand.company || 'Logo').replace(/[[\]\\]/g, '')}](data:${brand.logo.mime};base64,${brand.logo.data})`, '')
  if (brand?.company) L.push(`**${brand.company.replace(/\*/g, '')}**`, '')
  const iv = r.inspect?.verdict ?? null
  L.push(`# ${r.inspect ? t('{name} — scan checked against its CAD part', { name: r.name }) : t('{name} — scan to CAD report', { name: r.name })}`, '')
  // Built with no AI model there is no target to meet (STUDIO.md W87; the inspection PDF says the same).
  const words = (s) => (r.status === 'not_done' && !r.agent && (r.judgedAt?.target ?? r.review?.target)?.target == null ? t('no target set') : s === 'done' ? t('met') : s === 'target_reached' ? t('target reached, verdict open') : t('not done'))
  const verdict = iv ? (iv.untold ? t('cannot be told') : iv.pass ? t('pass') : t('fail')) : r.status === 'changed' ? t('changed after the build') : words(r.status)
  L.push(`**${t('Verdict: {verdict}', { verdict })}** · ${r.inspect ? t('checked against a CAD part') : t('route: {route}', { route: r.route === 'hand' ? t('by hand, in Studio') : r.route })}${r.agent ? ` (${r.agent.model})` : ''} · ${r.finished ?? ''}`, '')
  // A scan by a route whose accuracy is not shown yet (REQ-42): said beside the verdict.
  const trial = trialWords(r.capture, t)
  if (trial) L.push(`**${trial}**`, '')
  // Checked against a CAD part (inspect.js): the verdict in words, the STEP, and how the scan sat on it.
  if (r.inspect) {
    if (iv) L.push(iv.words, '')
    // Named points, chosen faces and sizes, each with its own ± and verdict (measureset.js, Y48, Y94).
    L.push(...measuredMarkdown(r.inspect, { t, sz }))
    // The scanner's last check and its error (CAPTURE.md Y89).
    const ck = r.inspect.check
    L.push(ck ? t('The scanner’s last check: its calibration “{name}” of {date}, ±{u} % of a length and {rms} mm off its balls, an error of about ±{e} mm over this part. A verdict that error could turn either way is “cannot be told”.', { name: ck.name, date: ck.date ?? '—', u: n(ck.uPct, 3), rms: n(ck.rmsMm, 3), e: n(ck.errorMm, 3) }) : t('No check of the scanner is on record: the verdict takes it to read true.'), '')
    const fit = r.inspect.fit
    L.push(`${fit ? t('Against {reference}, the CAD part dropped with the scan: the scan best-fitted onto it (RMS {rms} mm over {points} points) and moved into its coordinates, so every place below is where the drawing has it.', { reference: r.inspect.reference, rms: n(fit.rms), points: fit.matched ?? '—' }) : t('Against {reference}, the CAD part dropped with the scan.', { reference: r.inspect.reference })} ${t('"Missing" below is material the scan has beyond the CAD part; "excess" is material the CAD part has that the scan lacks.')}`, '')
  }
  // The AI model started from the built-in route's part (pipeline.js seedFromRoute).
  if (r.seeded) L.push(t('The AI model started from the built-in route’s part: {kept}, {pct} % of the scan within ±{T} mm before it began.', { kept: r.seeded.kept, pct: r.seeded.withinT, T: r.tolerance?.T }), '')
  if (r.status === 'changed') {
    const s = r.review ?? {}
    L.push(t('The part was changed after it was built (see "Changed by hand"): the changes outrank the scan, so it is not judged by it. Against the scan it now reads {pct} % within ±{T} mm — {verdict} by the plan’s measure. "Back to the part as built" returns to the build and its own verdict.', { pct: n(s.withinT, 1), T: n(r.tolerance?.T), verdict: words(r.scanVerdict) }), '')
  }
  if (r.status === 'target_reached') {
    const g = r.judgedAt?.target ?? r.review.target
    const skins = skinsOf(r.fins).length
    const open = [skins ? tn(skins, '{n} wall too thin to be made (see "Warnings")', '{n} walls too thin to be made (see "Warnings")') : null, r.angles?.off ? tn(r.angles.off, '{n} angle off by more than ±{deg}° (see "Angles")', '{n} angles off by more than ±{deg}° (see "Angles")', { deg: r.angles.limitDeg }) : null, g.next].filter(Boolean).join('; ') || t('see below')
    L.push(t('The score meets the plan’s target — {got} % of the scan within ±{T} mm against {target} % — but the plan’s verdict is still open: {open}', { got: n(g.got, 1), T: n(g.tolerance ?? r.tolerance?.T), target: n(g.target, 0), open }), '')
  }
  L.push('| | |', '|---|---|')
  // The part's own fields (partfields.js), each on its line of the table; what was typed is no tag to a program that shows Markdown.
  for (const x of fieldLines(r.fields, t)) L.push(`| ${x.label} | ${x.value.replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').replace(/<(?=[a-z/!?])/gi, '\\<')} |`)
  L.push(`| ${t('Scan')} | ${t('{file} — {triangles} triangles, {size} mm across', { file: r.scanFile, triangles: r.scan?.triangles ?? '—', size: n(r.scan?.size, 1) })} |`)
  if (r.meshEdited) L.push(`| ${t('Mesh edited in Studio')} | ${t('{edits}. For modelling only: the part is measured against the scan as opened', { edits: r.meshEdited.edits.join('; ').replace(/\|/g, '/') })} |`)
  if (r.capture) L.push(`| ${t('Scanned with')} | ${captureWords(r.capture, t)} |`)
  if (r.axes && r.axes.words !== 'as auto-aligned') L.push(`| ${t('Axes')} | ${r.axes.words} |`)
  if (r.exportFrame === 'scan') L.push(`| ${t('Coordinates')} | ${t('the STEP, STL and 3MF in the scanner’s own coordinates (where the part sat in the scan); places in this report are in the run’s axes')} |`)
  if (r.units) L.push(`| ${t('Units')} | ${r.units.units !== 'mm' ? t('{units}, scaled to mm on opening', { units: r.units.units }) : r.units.units} (${r.units.from}) |`)
  if (sz.inches) L.push(`| ${t('Lengths')} | ${t('in inches; the STEP, STL and 3MF are in millimetres')} |`)
  if (r.flatPattern) L.push(`| ${t('Flat pattern')} | ${r.flatPattern.file}: ${flatWords(r.flatPattern)}; bend lines on layer BEND, K ${r.flatPattern.kFactor ? 'as set in Settings' : "from DIN 6935's rule of thumb"} |`)
  if (r.cutDxf) L.push(`| ${t('To cut')} | ${tn(r.cutDxf.openings, '{file}: the outline and {n} opening, cut halfway through its {mm} mm', '{file}: the outline and {n} openings, cut halfway through its {mm} mm', { file: r.cutDxf.file, mm: n(r.cutDxf.thickness, 2) })}${r.cutDxf.flat ? '' : ` (${t('the outline changes through it')})`} |`)
  if (r.scaled) L.push(`| ${t('Scale')} | ×${Number(r.scaled.factor).toFixed(5)} (${r.scaled.pct >= 0 ? '+' : ''}${n(r.scaled.pct, 2)} %) ${tn(r.scaled.readings?.length ?? 0, 'from {n} caliper reading', 'from {n} caliper readings')}: ${(r.scaled.readings ?? []).map((x) => `${n(x.measured, 2)} → ${n(x.true, 2)} mm`).join(', ')} |`)
  const cal = r.calibration
  if (cal) L.push(`| ${t('Scanner calibration')} | ${cal.calipers ? t('"{name}" of {date} left out: the caliper readings taken on this part set its scale', { name: cal.name, date: cal.date }) : t('"{name}" of {date} applied to the scan: {factors}, uncertainty ±{u} % (95 %)', { name: cal.name, date: cal.date, factors: cal.words, u: cal.uPct })} |`)
  if (r.twenty) L.push(`| ${t('Temperature')} | ${twentyWords(r.twenty, t, (v) => n(v, 3))} |`)
  // Built moulded (builtMoulded): the scan check's "sheet metal" guess in T's reason said as the walls it read.
  const moulded = builtMoulded(r)
  const why = moulded ? String(r.tolerance?.why ?? '').replace(/\bsheet metal, ([\d.]+) mm gauge/, 'walls $1 mm thick (built as a moulded part, not sheet metal)') : (r.tolerance?.why ?? '')
  // A part made before 24 December names the engine's own tool in it.
  L.push(`| ${t('Tolerance T')} | ±${n(r.tolerance?.T)} mm (${why.replace('the two skins scan_qa found', 'the scan\'s two skins')}) |`)
  // The model left no solid and the built-in route made the part (pipeline.js): the model's figures are not this part's.
  // So too when the model's part fitted less well than the built-in one it started from, which is kept (keepBetterOfSeed).
  const madeByRoute = r.route === 'agent+profile' || Boolean(r.seedKept)
  L.push(`| ${t('Within T')} | ${t('{pct} % of the scan', { pct: n(r.review?.withinT, 1) })}${f?.withinT !== undefined && !madeByRoute ? ` (${f.tolerance && Number(f.tolerance) !== Number(r.tolerance?.T) ? t('model reported {pct} % within its own ±{T} mm', { pct: n(f.withinT, 1), T: n(f.tolerance) }) : t('model reported {pct} %', { pct: n(f.withinT, 1) })})` : ''} |`)
  // The plan's regions at a tolerance of their own (ownregions.js, SR6), each against its share there; those short in bold.
  for (const g of r.review?.regions ?? []) {
    const read = g.got === null ? t('no scan in its box') : t('{pct} % of the scan in its box, held to {target} %', { pct: n(g.got, 1), target: n(g.target, 1) })
    L.push(`| — ${t('{name} at ±{T} mm', { name: g.name, T: n(g.tolerance) })} | ${g.met ? read : `**${read}: ${t('short of its share')}**`} |`)
  }
  // Judged at the model's own looser T, where it counted (looser.js).
  const j = r.judgedAt
  if (j) L.push(`| ${t('Judged at')} | ${t('±{T} mm, the model’s own tolerance (counted up to {factor}× T, the STL being watertight): {pct} % of the scan', { T: n(j.T), factor: LOOSER_FACTOR, pct: n(j.withinT, 1) })}${j.cut ? ` (${t('it chose ±{T} mm', { T: n(j.modelT) })})` : ''} |`)
  // The engineer's two bands (AUDIT Q3), on the deviation readings: the ideal where T was widened past it, and the tolerable.
  const b = r.bands
  if (b) {
    const bands = [Number(r.tolerance?.T) !== b.ideal.mm ? `±${n(b.ideal.mm)} mm (${t('ideal')}): ${n(b.ideal.pct, 1)} %` : null, `±${n(b.tolerable.mm)} mm (${t('tolerable')}): ${n(b.tolerable.pct, 1)} %`].filter(Boolean)
    L.push(`| ${t('Bands')} | ${t('{bands} of the scan’s {n} readings', { bands: bands.join(' · '), n: b.measured })} |`)
    if (b.part) L.push(`| — ${cad(mark('of the part’s surface'), mark('of the CAD part’s surface'))} | ${t('{bands} of {n} points spread evenly over it, where the scan is near', { bands: `±${n(b.ideal.mm)} mm: ${n(b.part.ideal, 1)} % · ±${n(b.tolerable.mm)} mm: ${n(b.part.tolerable, 1)} %`, n: b.part.measured })} |`)
  }
  if (r.angles) L.push(`| ${t('Angles')} | ${r.angles.off ? `**${t('{n} off by more than ±{deg}°', { n: r.angles.off, deg: r.angles.limitDeg })}**` : t('all within ±{deg}°', { deg: r.angles.limitDeg })} — ${t('{read} of {checked} planes and axes read against the scan; {pairs} pairs parallel, square, 45° or coaxial (see "Angles")', { read: r.angles.faces.read, checked: r.angles.faces.checked, pairs: r.angles.pairs.checked })} |`)
  // Walls thinner than any can be meant (fins.js): where each is stands under the warnings.
  const thin = skinsOf(r.fins)
  if (thin.length) L.push(`| ${t('Too thin to be made')} | **${tn(thin.length, '{n} wall, {mm} mm thick at ({at})', '{n} walls, {mm} mm thick, the first at ({at})', { mm: n(Math.max(...thin.map((x) => x.mm))), at: thin[0].at.map((v) => n(v, 2)).join(', ') })}** — ${t('a cut that stops a hair short leaves one, and a hole under it is closed in the files (see "Warnings")')} |`)
  L.push(`| RMS / p95 | ${n(r.review?.rms)} / ${n(r.review?.p95)} mm |`)
  if (r.review?.thisSide) L.push(`| ${t('This side of the break')} | ${t('{pct} % of the scan within ±{T} mm, the {left} % of it at the break left out: the part was carried on there, past where the scan ends', { pct: n(r.review.thisSide.withinT, 1), T: n(r.tolerance?.T), left: n(r.review.thisSide.leftOutPct, 1) })} |`)
  if (r.review?.missing || r.review?.excess) L.push(`| ${t('Missing / excess volume')} | ${n(r.review?.missing?.volume, 1)} / ${n(r.review?.excess?.volume, 1)} mm³ |`)
  if (r.stl) L.push(`| ${t('STL check')} | ${r.stl.manifold ? t('watertight') : t('NOT watertight')}, ${t('{n} triangles', { n: r.stl.triangles })}, ${n(r.stl.volume, 2)} mm³${r.stl.bodyVolume ? ` (${t('solid {mm3} mm³', { mm3: n(r.stl.bodyVolume, 2) })})` : ''} |`)
  // The files to print: the STL and the 3MF, threads loosened to print where the part has them.
  if (r.stl || r.threeMf) {
    const files = [r.stl?.file, r.threeMf?.file].filter(Boolean).map((f) => `\`${f}\``).join(lang === 'en' ? ' and ' : ', ')
    const threads = r.printable?.threads ? `; ${tn(r.printable.threads, '{n} thread {mm} mm looser to print — the STEP keeps them nominal', '{n} threads {mm} mm looser to print — the STEP keeps them nominal', { mm: n(r.printable.clearanceMm) })}` : r.printable?.refused ? `; ${t('the threads would not build looser, so they print as built')}` : ''
    L.push(`| ${t('To print')} | ${files}${threads} |`)
  }
  // The person's own AI agent (external.js): its calls counted; what it spent is on its own account, not the app's.
  if (r.agent?.external) L.push(`| ${t('Model use')} | ${t('{n} calls by your own AI agent, on its own account', { n: r.agent.usage?.turns ?? 0 })} |`)
  else if (r.agent?.usage) {
    const u = r.agent.usage
    const stopped = r.agent?.stoppedBy === 'spend' ? ` — ${t('stopped by the spend limit')}` : r.agent?.stoppedBy === 'turns' ? ` — ${t('stopped by the turn budget')}` : ''
    // The cost in US dollars, as the providers charge it and the app shows it elsewhere: a bare "1.31" said no currency (AUDIT-2026-11-30 V12).
    L.push(`| ${t('Model use')} | ${t('{turns} turns, {input} in / {output} out tokens', { turns: u.turns, input: u.input, output: u.output })}${u.costKnown && u.cost ? `, $${u.cost.toFixed(2)}` : ''}${stopped} |`)
    // Two models or more (a fallback, a second opinion): what each spent (F6).
    const each = Object.entries(u.byModel ?? {})
    if (each.length > 1) for (const [who, m] of each) L.push(`| — ${who} | ${t('{turns} turns, {input} in / {output} out tokens', { turns: m.turns, input: m.input, output: m.output })}${m.costKnown && m.cost ? `, $${m.cost.toFixed(2)}` : ''} |`)
  }
  const fb = r.agent?.fallback
  if (fb) L.push(`| ${t('Fallback')} | ${t('{from} failed at turn {turn} ({reason}): {to} carried on', { from: fb.from, turn: fb.turn, reason: fb.reason, to: fb.to })} |`)
  L.push('')
  L.push(`## ${t('Scan check')}`, '')
  L.push(`- ${t('Noise (median / p90)')}: ${n(r.qa?.noise?.median, 4)} / ${n(r.qa?.noise?.p90, 4)} mm`)
  // How sure the scan itself is, where it was fused from a scanner's frames (sureness.js, CAPTURE.md Y20).
  if (r.sureness) L.push(`- ${t('How sure the scan is')}: ${surenessWords(r.sureness, t, (v) => n(v, 4))}`)
  const sheet = r.qa?.sheet ? ` · ${moulded ? t('walls {mm} mm thick (built as a moulded part, not sheet metal)', { mm: n(r.qa.sheet) }) : t('sheet gauge {mm} mm', { mm: n(r.qa.sheet) })}` : ''
  L.push(`- ${t('Open rims')}: ${r.qa?.rims ?? '—'}${sheet}`)
  // scan_qa's own note on the two skins, as the engine wrote it; built moulded, said to be the part's walls.
  for (const note of r.qa?.notes ?? []) L.push(`- ${note}${moulded && /sheet metal/i.test(note) ? ` (${t('built as a moulded part: the two skins are its walls')})` : ''}`)
  for (const c of r.scanChecks ?? []) L.push(`- **${t('Warning:')}** ${checkWords(c, { t, lang })}`)
  L.push(`- ${t('Alignment')}: ${r.align?.note ?? '—'}`)
  if (r.prep?.length) {
    L.push('', `## ${t('Repairs on the mesh')}`, '')
    for (const p of r.prep) L.push(`- ${p.step}${p.note ? ` — ${p.note}` : ''}`)
  }
  if (r.markers?.length) {
    // What was taken off the scan before measuring: omitted, by position.
    L.push('', `## ${t('Omitted: marker dots')}`, '', ...head('Ø mm', mark('Proud mm'), mark('Where (x, y, z mm)'), mark('Filled')))
    for (const m of r.markers) L.push(`| ${sz.inches ? sz.num(m.diameter) : m.diameter} | ${sz.inches ? sz.num(m.height) : m.height} | ${m.center.map((v) => (sz.inches ? sz.num(v, 2) : v.toFixed(2))).join(', ')} | ${m.filled ? t('yes') : t('no')} |`)
  }
  if (r.hints?.length) {
    // What the person marked on the scan, in the part's axes, and how each was taken.
    const how = (h) =>
      h.kind === 'ignore' ? (h.used ? t('cut out of the scan: omitted') : t('not cut: no scan there')) : r.route === 'agent' ? t('told to the AI model as a fact') : t('not used: read by an AI model only')
    L.push('', `## ${t('Hints placed on the scan')}`, '', ...head('#', mark('Hint'), mark('Taken')))
    r.hints.forEach((h, i) => L.push(`| ${i + 1} | ${describeHint(h).replace(/\|/g, '\\|')} | ${how(h)} |`))
  }
  if (r.broken) {
    // A broken part: rebuilt whole, or the missing piece made to fit the broken one.
    L.push('', `## ${t('Broken part')}`, '')
    if (r.broken.piece) {
      L.push(`Made as a **replacement piece**, to print and fit against the broken part with ${n(r.broken.clearanceMm)} mm clearance at the break: \`${r.step?.file ?? 'the STEP'}\`${r.stl ? ` and \`${r.stl.file}\`` : ''}${r.broken.volume ? `, ${n(r.broken.volume, 1)} mm³` : ''}.`)
      if (r.broken.files?.step) L.push(`The whole part as rebuilt is beside it: \`${r.broken.files.step}\`${r.broken.files.stl ? ` and \`${r.broken.files.stl}\`` : ''}. The score above is the whole part's against the scan.`)
    } else if (r.broken.mode === 'piece') {
      L.push('Asked for a replacement piece, but none was made: the whole part is exported. See the warnings.')
    } else {
      L.push('Rebuilt **whole**, across the break: the missing region is inferred (below), from the part\'s own symmetry, repeats and walls.')
    }
  }
  L.push('')
  if (!r.inspect) L.push(`## ${t('How it was built')}`, '')
  if (f?.summary && r.seedKept) L.push(`The AI model's part ${r.seedKept.model !== null ? `fitted the scan less well (${n(r.seedKept.model, 1)} % against ${n(r.seedKept.seed, 1)} %)` : 'was no closed solid'}, so the built-in route's part it started from is kept. The model's own summary, not borne out by the part: "${f.summary}"`, '')
  else if (f?.summary && r.routeKept?.lost) L.push(`The AI model's part fitted ${n(r.routeKept.model, 1)} % of the scan, but could not be put back after the built-in route's part was built to compare, so the built-in route's part${r.routeKept.route >= 0 ? ` (${n(r.routeKept.route, 1)} %)` : ''} is exported. The model's own summary, of a part not exported: "${f.summary}"`, '')
  else if (f?.summary && r.routeKept) L.push(`The AI model's part fitted the scan less well than the built-in route's (${n(r.routeKept.model, 1)} % against ${n(r.routeKept.route, 1)} %), so the built-in route's part is kept. The model's own summary, not borne out by the part: "${f.summary}"`, '')
  else if (f?.summary && madeByRoute) L.push(`The AI model left no closed solid, so the part was built by the built-in route below. The model's own summary, not borne out by the part: "${f.summary}"`, '')
  else if (f?.summary) L.push(f.summary, '')
  if (r.hand) L.push(t('A person modelled it by hand in Studio, from the prepared scan. No AI model was used.'), '', ...r.hand.did.map((x) => `- ${x}`), '')
  if (r.profile) {
    L.push(`Profile route: a mid-section profile across each axis, extruded over the part (for a turned part, half its profile revolved), and their combinations, each read against the scan — ${(r.profile.options ?? []).map((o) => `${o.label} ${n(o.withinT, 1)} %`).join(', ')}. Kept **${r.profile.kept}**.`)
    const ho = r.profile.holes
    if (ho?.drilled) L.push(ho.kept ? `Holes read off the scan and drilled as deep as it shows them: ${ho.holes.map((h) => `Ø${n(h.diameter, 2)}`).join(', ')} — ${n(ho.withinT, 1)} % within ±T after.` : `Holes read off the scan (${ho.holes.map((h) => `Ø${n(h.diameter, 2)}`).join(', ')}) left off: the part fitted the scan less well with them.`)
    if (r.profile.freeform) {
      const f = { ...r.profile.freeform, pieces: r.profile.freeform.pieces.filter((p) => !p.turned) }
      const round = r.profile.freeform.pieces.filter((p) => p.turned)
      if (round.length) L.push(`Turned pieces standing on the face at ${f.axis.toUpperCase()} ${f.at} mm: ${round.map((p) => p.turned.map((s) => `Ø${s.diameter} × ${s.length} mm`).join(', then ')).join('; ')}.`)
      const onFace = f.slanted ? `the sloping face through (${f.slanted.point.join(', ')}) facing (${f.slanted.normal.map((v) => n(v, 3)).join(', ')}), the profile cut off at it` : `the face at ${f.axis.toUpperCase()} ${f.at} mm`
      if (f.pieces.length) L.push(`Freeform: ${f.pieces.length === 1 ? 'one piece' : `${f.pieces.length} pieces`} of the scan standing on ${onFace}, which no profile makes, ${f.pieces.length === 1 ? 'is a surface' : 'are surfaces'} fitted to it and joined to the base (${f.pieces.map((p) => `${p.name}: ${p.faces ?? '?'} faces, ${p.withinT} % of the piece within tolerance`).join('; ')}). ${f.pieces.length === 1 ? 'It has' : 'They have'} no dimensions to change: to have them, model it in your CAD program over the STEP.`)
    }
    if (r.profile.fillets?.length) L.push(`Rounds read off the scan: ${r.profile.fillets.map((x) => roundWords(sz.inches ? { ...x, radius: sz.num(x.radius), variable: x.variable?.map((v) => sz.num(v)) } : x)).join(', ')}.`)
    // Chamfers, threads and repeated holes (details.js).
    if (r.profile.chamfers?.length) L.push(`Chamfers read off the scan: ${r.profile.chamfers.map((x) => `C${sz.inches ? sz.num(x.distance) : x.distance} ×${x.edges}`).join(', ')}.`)
    if (r.profile.threads?.length) L.push(`Threads read off the scan, at the standard size each matches: ${r.profile.threads.map((x) => `${x.size}${x.internal ? ' (tapped)' : ''}`).join(', ')}.`)
    if (r.profile.patterns?.length) L.push(`Holes in a pattern: ${r.profile.patterns.map(patternWords).join('; ')}.`)
    if (r.profile.exact?.length) L.push(`Made an exact pattern, as measured: ${r.profile.exact.map((p) => p.words).join('; ')} — each set of circles moved onto the circle, row or grid their mean describes, all one size, and kept because the part fits the scan as well (${r.profile.exact[r.profile.exact.length - 1].withinT} % within ±${n(r.tolerance?.T)} mm).`)
    // The walls drafted as the scan leans them (walldraft.js).
    const slabbed = r.profile.walls?.slabs
    if (slabbed) L.push(`Drafted walls, as the scan leans them: pulled along ${r.profile.walls.axis.toUpperCase()}, each slab about the level its outline was cut at; ${slabbed.map((m) => `level ${m.level}: ${m.walls} wall${m.walls === 1 ? '' : 's'} at ${m.deg.map((d) => `${d}°`).join(' and ')}`).join(', ')}${r.profile.walls.left ? `, ${r.profile.walls.left} left upright` : ''} (${r.profile.walls.withinT} % within ±${n(r.tolerance?.T)} mm, ${r.profile.walls.was} % before).`)
    else if (r.profile.walls) L.push(`Drafted walls, as the scan leans them: pulled along ${r.profile.walls.axis.toUpperCase()}, about a neutral plane at ${r.profile.walls.where}; ${r.profile.walls.groups.map((g) => `${g.walls} wall${g.walls === 1 ? '' : 's'} at ${g.deg}°`).join(', ')}${r.profile.walls.left ? `, ${r.profile.walls.left} left upright (their edges with the walls beside them could not follow)` : ''} (${r.profile.walls.withinT} % within ±${n(r.tolerance?.T)} mm, ${r.profile.walls.was} % before).`)
    // Half the part and its mirror (mirror.js).
    if (r.profile.whole) L.push(`Made whole: the part was broken, so the ${r.profile.whole.keep > 0 ? '+' : '−'}${r.profile.whole.axis.toUpperCase()} side, which did not break, is kept and mirrored across ${r.profile.whole.axis.toUpperCase()} = ${n(r.profile.whole.at)} mm. The mirror matches the scan of the broken side ${n(r.profile.whole.matched)} mm out from that plane, and makes the part ${n(r.profile.whole.gain)} mm longer than the scan where it broke off: that much is made up, not measured (${r.profile.whole.withinT} % within ±${n(r.tolerance?.T)} mm, ${r.profile.whole.was} % as scanned with its break).`)
    if (r.profile.mirror) L.push(`Built as half and its mirror: the part is cut at its ${r.profile.mirror.axis.toUpperCase()} middle plane (${r.profile.mirror.axis.toUpperCase()} = ${n(r.profile.mirror.at)} mm), the ${r.profile.mirror.keep > 0 ? '+' : '−'}${r.profile.mirror.axis.toUpperCase()} half kept and mirrored, so a change to one side is made on both (${r.profile.mirror.withinT} % within ±${n(r.tolerance?.T)} mm, ${r.profile.mirror.was} % before).${r.profile.mirror.halved?.length ? ` ${r.profile.mirror.halved.join(', ')} ${r.profile.mirror.halved.length === 1 ? 'is' : 'are'} drawn as half, closed along the plane: ${r.profile.mirror.halved.length === 1 ? 'its' : 'their'} sizes are one side's.` : ''}`)
    // Each built as one hole and a pattern feature (details.js holePatternFeatures).
    if (r.profile.patternFeatures?.length) L.push(`Built as one hole and a pattern feature: ${r.profile.patternFeatures.map((p) => `${p.name}, ${p.words}`).join('; ')}. Change the count or the spacing in the tree${r.profile.patternParameters?.length ? ` or as the parameters ${r.profile.patternParameters.join(', ')}` : ''}, not each hole. The CAD scripts draw the copies as circles in the hole's sketch.`)
    // Gears read off the scan and built as gears (gears.js).
    for (const s of r.profile.splines ?? []) L.push(`${s.name}: ${s.words}, round ${s.axis.toUpperCase()}; one tooth drawn and patterned, ${n(s.withinT, 1)} % of the scan within ±${n(r.tolerance?.T)} mm with it.`, '')
    for (const g of r.profile.gears ?? []) {
      const broken = g.broken?.length ? ` The scan's ${g.broken.length === 1 ? 'tooth' : 'teeth'} ${g.broken.map((b) => `${b.index + 1} (at ${n(b.angleDeg, 1)}°)`).join(', ')} ${g.broken.length === 1 ? 'is' : 'are'} broken or worn off the others: whole on the gear, as the rest show ${g.broken.length === 1 ? 'it' : 'them'}.` : ''
      L.push(`${g.name}: an involute gear read off the scan round ${g.axis.toUpperCase()} — ${g.words}; tip Ø${n(g.tipDiameter, 3)}, root Ø${n(g.rootDiameter, 3)}${g.rootFillet ? `, its root rounded R${sz.num(g.rootFillet, 3)}` : ''}, ${n(g.width, 2)} mm wide. ${g.standard ? `The module and pressure angle are the standard ${g.standard}` : 'No standard module at a standard pressure angle fits its flanks as well as the scan does: the module is as measured, at 20°'}; its flanks lie ${n(g.flankRms, 3)} mm from the scan's (rms). Its band of teeth is cleared off the part outside the root circle and the gear joined there (${n(g.withinT, 1)} % within ±${n(r.tolerance?.T)} mm after).${broken}${g.openings ? ` Cut through it, as the scan shows: ${g.openings}.` : ''}${g.parameters?.length ? ` Its numbers are the parameters ${g.parameters.join(', ')}.` : ''}`)
    }
    if (r.gearsLeft?.length) L.push(`Teeth left to the profiles, their flanks too far from true involutes to be a gear: ${r.gearsLeft.map((g) => `${g.teeth} teeth from ${n(g.from, 2)} to ${n(g.to, 2)} mm (${n(g.flankRms, 2)} mm rms)`).join('; ')} — a sprocket, a spline or worn teeth.`)
    // A moulded cover, made as its outside hollowed to its wall (moulded.js).
    if (r.profile.moulded?.boxes) {
      const b = r.profile.moulded.boxes
      L.push(`Moulded: made as ${b.length} boxes joined, drafted as their walls lean and rounded, each hollowed from its open end (${b.map((x) => `a ${n(x.wall, 2)} mm wall, open along ${x.open > 0 ? '+' : '−'}${x.axis.toUpperCase()}`).join('; ')}), its inside drafted by itself. A wall the scan shows on one side is taken as thick as the others.`)
    } else if (r.profile.moulded) {
      const m = r.profile.moulded
      L.push(`Moulded: made as its outside${m.draftDeg ? `, its walls drafted ${m.draftDeg}°` : ''}${m.roof === 'freeform' ? ', its roof a surface fitted to the scan' : ''}, hollowed to a ${n(m.wall, 2)} mm wall from its ${m.open < 0 ? 'low' : 'high'} end along ${m.axis.toUpperCase()}${m.ribs ? `, with ${m.ribs} rib${m.ribs === 1 ? '' : 's'} inside` : ''}${m.bosses ? `${m.ribs ? ' and' : ', with'} ${m.bosses} boss${m.bosses === 1 ? '' : 'es'}${m.ribs ? '' : ' inside'}` : ''}${m.standing ? `; ${m.standing === 1 ? 'what stands' : `the ${m.standing} outlines standing`} on its roof drawn and drafted by ${m.standing === 1 ? 'itself' : 'themselves'} and joined to it` : ''}. The wall is read between the inside and the outside where the scan shows both; where it shows one, the same wall is taken.`)
    }
    // A solid moulded part, each outline over its own height (leaningsolid.js).
    if (r.profile.leaning) {
      const drafted = r.profile.leaning.draftDeg?.length !== 0
      L.push(`${drafted ? 'Moulded, a solid' : 'A solid, its walls upright'}: ${r.profile.leaning.words}. Each outline is read where its walls run straight, clear of the rounds along its edges, drawn with sharp corners, stood up over its own height, ${drafted ? 'drafted, ' : ''}and the edges rounded last: ${drafted ? 'the drafts, ' : ''}the rounds and the levels are each a number to change.`)
    }
    // A freeform part laid out in surfaces over the whole scan (details.js surfaceBody).
    if (r.profile.surfaces) L.push(`Beyond the profiles: the part was laid out in surfaces over the whole scan${r.profile.surfaces.cells ? `, ${r.profile.surfaces.cells} of them` : ''}, sewn into a solid — ${n(r.profile.surfaces.withinT, 1)} % within ±T. It has no sketches or dimensions to change.`)
    const dm = r.profile.dimensions
    if (dm) {
      const count = (dm.sketches ?? []).reduce((n, s) => n + (s.dimensions ?? 0), 0)
      const left = (dm.sketches ?? []).filter((s) => s.left)
      if (count) L.push(`Dimensioned for editing: ${count} sketch dimensions, each as measured to 0.01 mm${dm.parameters?.length ? `; parameters ${dm.parameters.map((p) => `\`${p}\``).join(', ')} drive the extrudes' lengths and the rounds' radii` : ''}. Change them under Features on the results page.`)
      for (const s of left) L.push(`${s.sketch} was left without dimensions: ${s.left}.`)
    }
    L.push('')
  }
  // The feature tree as scripts for FreeCAD and Fusion (cadscript.js).
  if (r.cadScripts) L.push(`To edit it in your CAD program: \`${r.cadScripts.freecad}\` (FreeCAD: Macro → Macros… → Execute) and \`${r.cadScripts.fusion}\` (Fusion: Utilities → Scripts and Add-Ins)${r.cadScripts.solidworks ? ` and \`${r.cadScripts.solidworks}\` (SOLIDWORKS: Tools → Macro → New, then import it in the editor; not yet run in SOLIDWORKS by the app's own checks)` : ''} build the part again from its feature tree — ${r.cadScripts.steps} steps, its parameters with them${r.cadScripts.brought?.length ? `; in FreeCAD and Fusion, or the one named, as the body it made, from a STEP in the script, which the steps after it are built on: ${r.cadScripts.brought.join('; ')}` : ''}${r.cadScripts.missed?.length ? `; not in them, the STEP has it: ${r.cadScripts.missed.join('; ')}` : ''}${r.cadScripts.brought?.length && r.cadScripts.solidworks ? `; not in the SOLIDWORKS macro: ${r.cadScripts.solidworksMissed.join('; ')}` : ''}.`, '')
  // Faces snapped to the part's axes and to each other within ±0.5° (snap.js, AUDIT Q1).
  const sn = r.snapped
  if (sn && (sn.snaps?.length || sn.refused?.length || sn.untried || sn.undone)) {
    if (sn.snaps?.length) L.push(`Faces snapped square, parallel or to a standard angle (30, 45, 60°), each within ±0.5° of it: ${snapSummary(sn.snaps)}.`)
    if (sn.refused?.length) L.push(`Left as fitted, though within ±0.5°: ${sn.refused.map((x) => `a face ${n(x.offDeg, 3)}° off ${x.words} in ${x.sketch} (${x.why})`).join('; ')}.`)
    if (sn.untried) L.push(`Not tried, left as fitted: ${sn.untried} face${sn.untried === 1 ? '' : 's'} within ±0.5° on sketches too large to try every snap (a scanned free-form section).`)
    if (sn.undone) L.push(`The snaps were taken back: ${sn.undone.why}.`)
    L.push('')
  }
  // Small closed bodies the model left beside the part, kept out of the files (pipeline.js setAsideLeftovers).
  const lo = r.leftovers
  if (lo?.set?.length) {
    const one = lo.set.length === 1
    L.push(
      `Set aside, not exported: ${lo.set.map((b) => `“${b.name}” (${n(b.volume, 2)} mm³${b.faces ? `, ${b.faces} faces` : ''})`).join(', ')} — ${one ? 'a closed body' : 'closed bodies'} the model left beside the part, ${one ? '' : 'each '}under 1 % of its volume, that none of the scan lies on: the part fits the scan as well without ${one ? 'it' : 'them'}. ${one ? 'It is' : 'They are'} hidden in the project, not removed, and in none of the files.`,
      '',
    )
  }
  // Walls leaned to the scan after the model, by a draft each, and faces turned to it by their lines in the sketch (pipeline.js mendAngles).
  const md = r.anglesMended
  if (md?.mended?.length) {
    const where = (m, what) => `${m.feature ? `${m.feature}'s ${what}` : `a ${what}`} at ${m.at.map((x) => sz.num(x, 1)).join(', ')} by ${n(Math.abs(m.angleDeg), 2)}°`
    const [turned, leaned] = [md.mended.filter((m) => m.way === 'line'), md.mended.filter((m) => m.way !== 'line')]
    const said = [
      leaned.length ? `Walls leaned to the scan by the app, a draft each at the scan's own angle: ${leaned.map((m) => `${where(m, 'wall')} (it stood ${n(m.wasDeg, 2)}° off)`).join('; ')}.` : '',
      turned.length ? `Faces turned to the scan by the app, each by its line in the sketch turned about the face's middle: ${turned.map((m) => `${where(m, 'face')} in ${m.sketch} (it stood ${n(m.wasDeg, 2)}° off)`).join('; ')}.` : '',
    ].filter(Boolean)
    L.push(`${said.join(' ')} ${md.left ? `${md.left} angle${md.left === 1 ? '' : 's'} off left of ${md.before}` : `All ${md.before} angles that were off are within ±0.5° now`}.`, '')
  }
  // Bent round bars swept along their centrelines (bars.js, AUDIT Q5).
  for (const b of r.profile?.bars ?? []) L.push(`A bent bar swept along its centreline, read off the scan: Ø${n(b.diameter, 2)} mm, ${b.bends.length} bend${b.bends.length === 1 ? '' : 's'} (${b.bends.map((x) => `${n(x, 1)}°`).join(', ')}) at R${n(b.bendRadius, 2)} mm.`)
  if (r.profile?.bars?.length) L.push('')
  // Pockets whose walls lean, cut from their mouths at the lean the scan shows (pockets.js, AUDIT Q5).
  for (const p of r.profile?.pockets ?? []) L.push(`A pocket with leaning walls, cut from its mouth at ${n(p.mouth, 3)} mm, ${n(p.depth, 3)} mm deep, its walls at ${n(p.deg, 1)}° as the scan shows them (in place of ${p.slab}'s upright walls).`)
  if (r.profile?.pockets?.length) L.push('')
  if (f?.archetype) L.push(`Archetype: ${f.archetype}`, '')
  if (r.edits?.length) {
    // Numbers changed after the build, on the results page: the score above
    // is the part as changed.
    L.push(`## ${t('Changed by hand')}`, '', t('The score and files are for the part as changed. The project as first built is kept beside it ({file}).', { file: '`_as-built.bananascan`' }), '')
    for (const e of r.edits) {
      const when = e.at.replace('T', ' ').slice(0, 16)
      if (e.instruction) L.push(`- ${when}: asked "${e.instruction}"${e.photos?.length ? `, with ${e.photos.length === 1 ? 'a photo' : `${e.photos.length} photos`}` : ''} — ${e.changes.join('; ')} (by ${e.model}${e.status !== 'met' ? ', not fully made' : ''})`)
      else L.push(`- ${when}: ${e.changes.join('; ')}`)
    }
    L.push('')
  }
  const pv = r.provenance
  if (pv?.byFeature?.length) {
    // Each face measured (≥ 80 % of it within ±T of the scan), inferred (under 20 % with any scan near) or partial; summed by feature.
    L.push(`## ${cad(mark('Where the part comes from'), mark('Where the scan covers the CAD part'))}`, '', cad(mark('{backed} % of the part’s surface lies within ±{T} mm of the scan, and {inferred} % has no scan near it (inferred). Faces: {measured} measured, {partial} partial, {unseen} inferred — read from {samples} points spread over the part.'), mark('{backed} % of the CAD part’s surface lies within ±{T} mm of the scan, and {inferred} % has no scan near it. Faces: {measured} within ±{T} mm, {partial} partly, {unseen} with no scan — read from {samples} points spread over it.'), { backed: n(pv.backedPct, 1), T: n(pv.T), inferred: n(pv.inferredPct, 1), measured: pv.faces.measured, partial: pv.faces.partial, unseen: pv.faces.inferred, samples: pv.samples }), '')
    L.push(...head(mark('Feature'), mark('Faces'), ...(r.inspect ? [mark('Within ±T'), mark('Partly'), mark('No scan')] : [mark('Measured'), mark('Partial'), mark('Inferred')]), mark('Surface within ±T'), mark('Surface with no scan')))
    for (const g of [...pv.byFeature].sort((a, b) => b.inferredPct - a.inferredPct || a.backedPct - b.backedPct)) {
      L.push(`| ${String(g.feature).replace(/\|/g, '\\|')} | ${g.faces} | ${g.measured} | ${g.partial} | ${g.inferred} | ${n(g.backedPct, 1)} % | ${n(g.inferredPct, 1)} % |`)
    }
    L.push('')
    if (pv.omitted?.length) {
      L.push(cad(mark('Omitted from the scan, not part of the part:'), mark('Omitted from the scan, not part of the CAD part:')), '')
      for (const o of pv.omitted) L.push(`- ${o.what} — ${o.why}`)
      L.push('')
    }
  }
  const a = r.angles
  if (a) {
    // Each plane and axis against the scan under it, then the pairs meant parallel, square, 45° or coaxial (angles.js, AUDIT Q2).
    const deg = (x) => (typeof x === 'number' ? `${n(x, 3)}°` : '—')
    const word = { ok: t('ok'), off: `**${t('off')}**`, unread: t('not read'), 'as-scanned': t('as the scan has it'), look: t('check it') }
    L.push(`## ${t('Angles')}`, '', lang !== 'en' ? cad(mark('Each flat face and each round face’s axis against the scan under it; then the pairs within {window}° of parallel, square, 45° or coaxial, with each other and with the part’s axes, against the exact angle.'), mark('Each flat face and each round face’s axis of the CAD part against the scan under it; then the pairs within {window}° of parallel, square, 45° or coaxial, with each other and with the CAD part’s axes, against the exact angle.'), { window: a.windowDeg }) : `Each flat face and round face's axis against the scan under it, read from the deviation readings on it; then every pair within ${a.windowDeg}° of parallel, square, 45° or coaxial — with each other and with the ${r.inspect ? 'CAD ' : ''}part's X, Y and Z — against the exact angle. Limit ±${a.limitDeg}°. ${a.off ? `**${a.off} off**${r.inspect ? '.' : ': the part is not met until they are within it.'}` : 'All within it.'}`, '')
    L.push(`Planes and axes: ${a.faces.checked}, ${a.faces.read} read against the scan (${a.faces.ok} within ±${a.limitDeg}°, ${a.faces.off} off), ${a.faces.unread} with too little scan to read. Pairs: ${a.pairs.checked}, ${a.pairs.exact} exact, ${a.pairs.ok - a.pairs.exact} within ±${a.limitDeg}°, ${a.pairs.off} off${a.pairs.asScanned ? `, ${a.pairs.asScanned} off as the scan has them` : ''}${a.pairs.look ? `, ${a.pairs.look} off with no scan to say` : ''}.`, '')
    // A gear's own faces, left out of the check (gears.js teethApart).
    if (a.teeth?.length) {
      const [feet, whole] = ['feet', 'whole'].map((k) => a.teeth.reduce((s, g) => s + g[k], 0))
      L.push(
        `Not judged, and not counted above: ${teethWords(a.teeth)}.${feet ? ` Inside its base circle a tooth has no involute: the part closes it down to the root with a flat, where a cut gear has the curve its cutter left, and the flat's angle is none of the gear's sizes.` : ''}${whole ? ` A tooth made whole is built as the others are, where the scan has nothing to hold it against.` : ''} Every other face of the gear is judged as any other face.`,
        '',
      )
    }
    // Round walls left unread for the scan's own facets under them (angles.js facetsUnder): said for what they are, not as too little scan.
    if (a.coarse?.length) {
      L.push(
        `Of those not read, ${a.coarse.length} round wall${a.coarse.length === 1 ? ' stands' : 's stand'} on flat facets of the scan too coarse to show ${a.coarse.length === 1 ? 'its angle' : 'their angles'} (${a.coarse.map((e) => `${e.id} Ø${n(e.diameter, 2)}: ${e.facets} facet${e.facets === 1 ? '' : 's'} lying ${n(e.sagMm, 3)} mm off its round, over half of what ±${a.limitDeg}° is across its ${n(e.tallMm, 1)} mm (${n(e.riseMm, 3)} mm)`).join('; ')}). The scan there is a mesh of long flat triangles, as a CAD export is: each leans by its own distance off the round, and a lean read there would be the triangles', not the part's.`,
        '',
      )
    }
    // Flat faces read by the corners of the scan's facets under them (angles.js cornersUnder): said, with what the readings on the facets gave.
    const flatsByCorners = (a.byCorners ?? []).filter((e) => e.kind !== 'axis')
    const roundsByCorners = (a.byCorners ?? []).filter((e) => e.kind === 'axis')
    // Round walls read so too (angles.js facetsUnder): short arcs of large rounds on facets coarse enough to lean them.
    if (roundsByCorners.length) {
      const some = roundsByCorners.slice(0, 8)
      L.push(
        `Of those read, ${roundsByCorners.length} round wall${roundsByCorners.length === 1 ? ' stands' : 's stand'} on flat facets of the scan coarse enough to lean ${roundsByCorners.length === 1 ? 'it, and is' : 'them, and are'} read by those facets' corners, not by the readings between them (${some.map((e) => `${e.id} Ø${n(e.diameter, 2)}: ${n(e.tiltDeg, 3)}° by ${e.corners} corners, ${n(e.readTiltDeg, 3)}° by the readings`).join('; ')}${roundsByCorners.length > some.length ? `; and ${roundsByCorners.length - some.length} more` : ''}). The scan there is a mesh of long flat triangles, as a CAD export is: its corners lie on the round, the triangles between them on chords of it, each leaning by its own distance off the round, and a lean read from them would be the triangles', not the part's.`,
        '',
      )
    }
    if (flatsByCorners.length) {
      const some = flatsByCorners.slice(0, 8)
      L.push(
        `Of those read, ${flatsByCorners.length} flat face${flatsByCorners.length === 1 ? ' stands' : 's stand'} on a few flat facets of the scan that reach right across ${flatsByCorners.length === 1 ? 'it, and is' : 'them, and are'} read by those facets' corners, not by the readings between them (${some.map((e) => `${e.id}: ${n(e.tiltDeg, 3)}° by ${e.corners} corners, ${n(e.readTiltDeg, 3)}° by the readings`).join('; ')}${flatsByCorners.length > some.length ? `; and ${flatsByCorners.length - some.length} more` : ''}). The scan there is a mesh of long flat triangles, as a CAD export is: its corners lie on the part, the triangles between them on chords of it, each leaning its own way, and a lean read from them would be the triangles', not the part's.`,
        '',
      )
    }
    // Faces and pairs off that are flats of a curve the sketch draws as a row of short lines (pipeline.js rowsUnder).
    const rowOf = new Map(a.elements.filter((e) => e.row).map((e) => [e.id, e.row]))
    const flats = a.elements.filter((e) => e.verdict === 'off' && e.row)
    const flatPairs = (a.pairList ?? []).filter((p) => p.verdict === 'off' && (rowOf.has(p.a?.id) || rowOf.has(p.b?.id)))
    if (flats.length || flatPairs.length) {
      const rows = [...new Map([...flats.map((e) => e.row), ...flatPairs.map((p) => rowOf.get(p.a?.id) ?? rowOf.get(p.b?.id))].map((r) => [`${r.sketch}:${r.pieces[0]}`, r])).values()]
      const count = [flats.length ? `${flats.length} face${flats.length === 1 ? '' : 's'}` : '', flatPairs.length ? `${flatPairs.length} pair${flatPairs.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')
      L.push(
        `Of those off, ${count} ${flats.length + flatPairs.length === 1 ? 'is a flat' : 'are flats'} of a curve drawn as a row of short lines (${rows.map((r) => `${r.sketch}: ${r.lines} lines, pieces ${r.pieces[0]}–${r.pieces.at(-1)}, about R ${n(r.radius, 1)} mm`).join('; ')}). A flat wall laid along a curved edge reads tilted against the scan, and the next flat "meant parallel", where the edge itself lies within the tolerance; one arc in the sketch in place of the row ends it.`,
        '',
      )
    }
    // Faces off that are flat and true to the scan but for a strip along one edge (angles.js stripOf).
    const strips = a.elements.filter((e) => e.verdict === 'off' && e.strip && !e.row)
    if (strips.length) {
      L.push(
        `Of those off, ${strips.length} face${strips.length === 1 ? ' is' : 's are'} flat and true to the scan but for a strip along one edge (${strips.map((e) => `${e.id}: ${n(e.strip.flatTiltDeg, 2)}° over ${n(e.strip.flatMm, 1)} mm of it, the ${n(e.strip.widthMm, 1)} mm toward ${e.strip.toward} from ${e.strip.at.map((x) => sz.num(x, 1)).join(', ')} up to ${n(Math.abs(e.strip.offMm), 2)} mm ${e.strip.offMm > 0 ? 'outside' : 'inside'} the scan`).join('; ')}). The scan turns there — a round, a bevel or a step the face runs over or stops short of — and the check, which reads each face to its edges, counts the strip as a lean. The face's edge moved to that line ends it; a draft does not.`,
        '',
      )
    }
    // Flat faces so far off that the scan has another surface there (angles.js OTHER_SURFACE_DEG): no leans.
    const others = a.elements.filter((e) => e.verdict === 'off' && e.other && !e.row && !e.strip)
    if (others.length) {
      const some = others.slice(0, 8)
      L.push(
        `Of those off, ${others.length} flat face${others.length === 1 ? ' is' : 's are'} too far off to be leaning (${some.map((e) => `${e.id}: ${n(e.tiltDeg, 2)}°, ${otherWords(e.other)}`).join('; ')}${others.length > some.length ? `; and ${others.length - some.length} more` : ''}). The scan has another surface there — a bevel, a round or a step where the ${r.inspect ? 'CAD ' : ''}part's face is flat, or no face where the ${r.inspect ? 'CAD ' : ''}part has one — and the angle is that of a plane laid through what scan lies near the face, not a lean of it.${r.inspect ? '' : ' A draft does not set it right; the face is to be rebuilt as the scan runs there.'} ${others.length === 1 ? 'It stays counted, with the pairs it is in' : 'They stay counted, with the pairs they are in'}.`,
        '',
      )
    }
    const read = a.elements.filter((e) => e.verdict !== 'unread').slice(0, 20)
    if (read.length) {
      L.push(...head(mark('Face'), mark('Where (x, y, z mm)'), mark('Against the scan'), '±', mark('Readings'), ''))
      for (const e of read) L.push(`| ${elementWords(e).replace(/\|/g, '\\|')}${e.diameter ? ` Ø${n(e.diameter, 2)}` : ''} | ${e.at.map((x) => sz.num(x, 1)).join(', ')} | ${deg(e.tiltDeg)} | ${deg(e.seDeg)} | ${e.readings} | ${word[e.verdict]} |`)
      L.push('')
    }
    if (a.pairList.length) {
      L.push(...head(mark('Pair'), r.inspect ? mark('Off on the CAD part') : mark('Off on the part'), mark('Off on the scan'), ''))
      for (const p of a.pairList.slice(0, 20)) L.push(`| ${pairWords(p).replace(/\|/g, '\\|')}${p.offsetMm !== undefined ? ` (axes ${n(p.offsetMm, 3)} mm apart)` : ''} | ${deg(p.offDeg)} | ${deg(p.scanOffDeg)} | ${word[p.verdict]} |`)
      L.push('')
    }
  }
  if (r.standards?.length) {
    // Each hole and boss beside the nearest standard size (standards.js): snapped only within ±T, and every snap listed.
    const T = r.tolerance?.T
    const snaps = r.standards.filter((s) => s.snapped)
    const past = snaps.filter((s) => /check it/.test(s.verdict))
    L.push(`## ${t('Standard sizes')}`, '', `${r.standards.length} round feature${r.standards.length === 1 ? '' : 's'}, each beside the nearest standard size: ISO and ANSI clearance holes and tap drills, socket-head counterbores, radial bearings, thread diameters. A standard counts only within ±${n(T)} mm of the scan. ${snaps.length ? `${snaps.length} ${snaps.length === 1 ? 'is' : 'are'} at a standard or round size` : 'None is at a standard size'}${past.length ? `, and ${past.length} of them lie${past.length === 1 ? 's' : ''} further than ±${n(T)} mm from the scan: check ${past.length === 1 ? 'it' : 'them'}` : ''}.`, '')
    L.push(...head(mark('Feature'), r.inspect ? mark('CAD part Ø') : mark('Built Ø'), mark('Scan Ø'), mark('Nearest standard'), mark('Verdict')))
    for (const s of r.standards) {
      const what = `${s.side}${s.count > 1 ? ` ×${s.count}` : ''}${s.feature ? ` (${s.feature})` : ''}`
      const std = s.standard ? `Ø${n(s.standard.d)}: ${nameOf(s.standard)}` : '—'
      L.push(`| ${what.replace(/\|/g, '\\|')} | ${sz.num(s.built)} | ${s.measured === null || s.measured === undefined ? '—' : sz.num(s.measured)} | ${std.replace(/\|/g, '\\|')} | ${String(s.verdict).replace(/\|/g, '\\|')} |`)
    }
    L.push('')
  }
  if (f?.inferred?.length) {
    L.push(`## ${t('Inferred (not seen by the scanner)')}`, '', ...head(mark('Region'), mark('Evidence')))
    for (const i of f.inferred) L.push(`| ${i.region} | ${[i.evidence, photoSource(i, t)].filter(Boolean).join(' ')} |`)
    L.push('')
  }
  // The person's photos (photos.js): what the model was given, and that none of it was measured.
  if (r.photos?.given?.length) {
    L.push(`## ${t('Photos given')}`, '', t(r.photos.seen.length ? mark('Given with the scan for the AI model, to say what is there where the scan did not see. No size was measured on them, and the score is against the scan alone.') : mark('Given with the scan, and not looked at: see the warnings.')), '')
    r.photos.given.forEach((p, k) => L.push(`- ${t('Photo {n}', { n: k + 1 })}: ${t(SHOWS_SHORT[p.shows] ?? SHOWS_SHORT.now)}${p.note ? ` ("${p.note}")` : ''}`))
    L.push('')
  }
  if (f?.skipped?.length) {
    L.push(`## ${t('Skipped')}`, '', ...head(mark('Region'), mark('Reason')))
    for (const i of f.skipped) L.push(`| ${i.region} | ${i.reason} |`)
    L.push('')
  }
  const taken = [...(f?.assumptions ?? []), ...chosenWords(r.chosen, t)]
  if (taken.length) {
    L.push(`## ${t('Decisions taken without asking')}`, '')
    for (const a of taken) L.push(`- ${a}`)
    L.push('')
  }
  if (f?.choices?.length) {
    // Decisions that could go the other way, each a switch on the results page; where one was switched, it says so.
    const switched = new Map()
    for (const e of r.edits ?? []) if (e.choice) switched.set(e.choice.index, !e.choice.back)
    L.push(`## ${t('Choices that could go the other way')}`, '', ...head(mark('Built'), mark('The other reading'), mark('Now')))
    f.choices.forEach((c, i) => L.push(`| ${String(c.built).replace(/\|/g, '\\|')} | ${String(c.other).replace(/\|/g, '\\|')} | ${switched.get(i) ? t('switched to the other reading') : t('as built')} |`))
    L.push('')
  }
  const open = [...(f?.open ?? [])]
  if (r.review?.places?.length) {
    L.push(`## ${t('Largest remaining deviations')}`, '', ...head('#', mark('Kind'), 'mm³', mark('Depth mm'), mark('Where')))
    // As the inspection PDF and the page say it: a face that only stands off the scan (the engine's "off") by the side the scan lies on.
    const said = placesOf(r.review)
    for (const [i, p] of r.review.places.entries()) L.push(`| ${p.n} | ${wrongAt(said[i], t, { inspect: Boolean(r.inspect) })} | ${sz.volume(p.mm3, 0)} | ${sz.num(p.maxDepth, 2)} | (${(p.at ?? []).map((x) => sz.num(x, 1)).join(', ')}) |`)
    L.push('')
  }
  if (open.length) {
    L.push(`## ${t('Open')}`, '')
    for (const o of open) L.push(`- ${o}`)
    L.push('')
  }
  if (r.warnings?.length) {
    L.push(`## ${t('Warnings')}`, '')
    // The scan check's, in the app's language as above; the rest as they were written.
    const said = new Map((r.scanChecks ?? []).map((c) => [c.text, checkWords(c, { t, lang })]))
    for (const w of r.warnings) L.push(`- ${said.get(w) ?? w}`)
    L.push('')
  }
  // Where the run's seconds went (runclock.js, GPU.md GP1): each step, and within the modelling the AI model's time
  // apart from its tool calls'.
  const c = r.clock
  if (c?.stages && Object.keys(c.stages).length) {
    const list = (tools) => longest(tools, (v) => v.seconds).slice(0, 5).map(([name, v]) => `${name} ${span(v.seconds)} (${v.calls}×)`).join(', ')
    L.push(`## ${t('Time')}`, '', ...head(mark('Step'), mark('Time')))
    for (const [name, seconds] of Object.entries(c.stages)) L.push(`| ${STAGE_WORDS[name] ? t(STAGE_WORDS[name]) : name} | ${span(seconds)} |`)
    L.push('')
    if (c.modelling) {
      L.push(t('Of the modelling, {model} was spent waiting for the AI model and {tools} in its tool calls.', { model: span(c.modelling.thinking), tools: span(c.modelling.tools) }))
      if (c.modelling.calls) L.push(t('Its longest tool calls: {list}.', { list: list(c.modelling.byTool) }))
      L.push('')
    }
    if (c.engine?.calls) L.push(t('The app itself called the engine for {total}. The longest: {list}.', { total: span(c.engine.seconds), list: list(c.engine.tools) }), '')
  }
  L.push(`## ${t('Files')}`, '')
  if (r.step) L.push(`- ${r.step.file} — ${t('the solid for CAD')}`)
  if (r.stl) L.push(`- ${r.stl.file} — ${t('for printing')}`)
  L.push(`- *.bananascan — ${t('the Banana Scan project (open it in Banana Scan to continue by hand)')}`)
  L.push(`- *_deviation.png, *_views.png — ${cad(mark('the model against the scan'), mark('the scan against the CAD part'))}`)
  if (sz.inches) {
    // The sentences, whoever wrote them: names, what the person asked for and the logo are left as they are.
    const names = [r.name, r.scanFile, r.inspect?.reference, ...measuredNames(r.inspect), brand?.company, ...Object.values(r.fields ?? {}), ...(r.edits ?? []).map((e) => e.instruction), ...(r.photos?.given ?? []).map((p) => p.note), ...(r.hints ?? []).map((h) => h.text), ...(r.standards ?? []).map((s) => (s.standard ? nameOf(s.standard) : null))].filter((x) => typeof x === 'string')
    return `${L.map((l) => (l.startsWith('![') ? l : sz.say(l, { keep: names, bare: true }))).join('\n')}\n`
  }
  return `${L.join('\n')}\n`
}

export function writeReport(file, result, { brand = reportBrand(), lang = 'en', sizes = 'mm' } = {}) {
  fs.writeFileSync(file, renderReport(result, { brand, lang, sizes }))
}
