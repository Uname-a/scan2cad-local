// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// <part>_REPORT.md: the target, what was reached, how it was built, and every
// inferred, skipped or open region — stated, never rounded up.

import fs from 'node:fs'
import { describeHint } from './hints.js'
import { nameOf } from './standards.js'
import { reportBrand } from './settings.js'
import { snapSummary } from './profile.js'
import { patternWords } from './details.js'
import { elementWords, pairWords } from './angles.js'
import { flatWords } from './flatpattern.js'
import { roundWords } from './rounds.js'

const n = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)).toString() : '—')

/** brand: the client's company and logo at the head (AUDIT F13; settings.js reportBrand), the logo inside the file. */
export function renderReport(r, { brand = null } = {}) {
  const f = r.agent?.finish
  const L = []
  if (brand?.logo && /^image\/(png|jpeg|webp)$/.test(brand.logo.mime) && /^[A-Za-z0-9+/=]+$/.test(brand.logo.data)) L.push(`![${String(brand.company || 'Logo').replace(/[[\]\\]/g, '')}](data:${brand.logo.mime};base64,${brand.logo.data})`, '')
  if (brand?.company) L.push(`**${brand.company.replace(/\*/g, '')}**`, '')
  const iv = r.inspect?.verdict ?? null
  L.push(`# ${r.name} — ${r.inspect ? 'scan checked against its CAD part' : 'scan to CAD report'}`, '')
  const words = (s) => (s === 'done' ? 'met' : s === 'target_reached' ? 'target reached, verdict open' : 'not done')
  const verdict = iv ? (iv.pass ? 'pass' : 'fail') : r.status === 'changed' ? 'changed after the build' : words(r.status)
  L.push(`**Verdict: ${verdict}** · route: ${r.route}${r.agent ? ` (${r.agent.model})` : ''} · ${r.finished ?? ''}`, '')
  // Checked against a CAD part (inspect.js): the verdict in words, the STEP, and how the scan sat on it.
  if (r.inspect) {
    if (iv) L.push(iv.words, '')
    const fit = r.inspect.fit
    L.push(`Against ${r.inspect.reference}, the CAD part dropped with the scan${fit ? `: the scan best-fitted onto it (RMS ${n(fit.rms)} mm over ${fit.matched ?? '—'} points) and moved into its coordinates, so every place below is where the drawing has it` : ''}. "Missing" below is material the scan has beyond the CAD part; "excess" is material the CAD part has that the scan lacks.`, '')
  }
  // The AI model started from the built-in route's part (pipeline.js seedFromRoute).
  if (r.seeded) L.push(`The AI model started from the built-in route's part: ${r.seeded.kept}, ${r.seeded.withinT} % of the scan within ±${r.tolerance?.T} mm before it began.`, '')
  if (r.status === 'changed') {
    const s = r.review ?? {}
    L.push(`The part was changed after it was built (see "Changed by hand"): the changes outrank the scan, so it is not judged by it. Against the scan it now reads ${n(s.withinT, 1)} % within ±${n(r.tolerance?.T)} mm — ${words(r.scanVerdict)} by the plan's measure. "Back to the part as built" returns to the build and its own verdict.`, '')
  }
  if (r.status === 'target_reached') {
    const t = r.review.target
    L.push(`The score meets the plan's target — ${n(t.got, 1)} % of the scan within ±${n(t.tolerance ?? r.tolerance?.T)} mm against ${n(t.target, 0)} % — but the plan's verdict is still open: ${r.angles?.off ? `${r.angles.off} angle${r.angles.off === 1 ? '' : 's'} off by more than ±${r.angles.limitDeg}° (see "Angles")${t.next ? `; ${t.next}` : ''}` : (t.next ?? 'see below')}`, '')
  }
  L.push('| | |', '|---|---|')
  L.push(`| Scan | ${r.scanFile} — ${r.scan?.triangles ?? '—'} triangles, ${n(r.scan?.size, 1)} mm across |`)
  if (r.axes && r.axes.words !== 'as auto-aligned') L.push(`| Axes | ${r.axes.words} |`)
  if (r.exportFrame === 'scan') L.push("| Coordinates | the STEP, STL and 3MF in the scanner's own coordinates (where the part sat in the scan); places in this report are in the run's axes |")
  if (r.units) L.push(`| Units | ${r.units.units}${r.units.units !== 'mm' ? ', scaled to mm on opening' : ''} (${r.units.from}) |`)
  if (r.flatPattern) L.push(`| Flat pattern | ${r.flatPattern.file}: ${flatWords(r.flatPattern)}; bend lines on layer BEND, K from DIN 6935's rule of thumb |`)
  if (r.cutDxf) L.push(`| To cut | ${r.cutDxf.file}: the outline and ${r.cutDxf.openings} opening${r.cutDxf.openings === 1 ? '' : 's'}, cut halfway through its ${n(r.cutDxf.thickness, 2)} mm${r.cutDxf.flat ? '' : ' (the outline changes through it)'} |`)
  if (r.scaled) L.push(`| Scale | ×${Number(r.scaled.factor).toFixed(5)} (${r.scaled.pct >= 0 ? '+' : ''}${n(r.scaled.pct, 2)} %) from ${r.scaled.readings?.length ?? 0} caliper reading${r.scaled.readings?.length === 1 ? '' : 's'}: ${(r.scaled.readings ?? []).map((x) => `${n(x.measured, 2)} → ${n(x.true, 2)} mm`).join(', ')} |`)
  const cal = r.calibration
  if (cal) L.push(`| Scanner calibration | ${cal.calipers ? `"${cal.name}" of ${cal.date} left out: the caliper readings taken on this part set its scale` : `"${cal.name}" of ${cal.date} applied to the scan: ${cal.words}, uncertainty ±${cal.uPct} % (95 %)`} |`)
  L.push(`| Tolerance T | ±${n(r.tolerance?.T)} mm (${r.tolerance?.why ?? ''}) |`)
  L.push(`| Within T | ${n(r.review?.withinT, 1)} % of the scan${f?.withinT !== undefined ? ` (model reported ${n(f.withinT, 1)} %${f.tolerance && Number(f.tolerance) !== Number(r.tolerance?.T) ? ` within its own ±${n(f.tolerance)} mm` : ''})` : ''} |`)
  // The engineer's two bands (AUDIT Q3), on the deviation readings: the ideal where T was widened past it, and the tolerable.
  const b = r.bands
  if (b) {
    const bands = [Number(r.tolerance?.T) !== b.ideal.mm ? `±${n(b.ideal.mm)} mm (ideal): ${n(b.ideal.pct, 1)} %` : null, `±${n(b.tolerable.mm)} mm (tolerable): ${n(b.tolerable.pct, 1)} %`].filter(Boolean)
    L.push(`| Bands | ${bands.join(' · ')} of the scan's ${b.measured} readings |`)
    if (b.part) L.push(`| — of the part's surface | ±${n(b.ideal.mm)} mm: ${n(b.part.ideal, 1)} % · ±${n(b.tolerable.mm)} mm: ${n(b.part.tolerable, 1)} % of ${b.part.measured} points spread evenly over it, where the scan is near |`)
  }
  if (r.angles) L.push(`| Angles | ${r.angles.off ? `**${r.angles.off} off by more than ±${r.angles.limitDeg}°**` : `all within ±${r.angles.limitDeg}°`} — ${r.angles.faces.read} of ${r.angles.faces.checked} planes and axes read against the scan; ${r.angles.pairs.checked} pairs parallel, square, 45° or coaxial (see "Angles") |`)
  L.push(`| RMS / p95 | ${n(r.review?.rms)} / ${n(r.review?.p95)} mm |`)
  L.push(`| Missing / excess volume | ${n(r.review?.missing?.volume, 1)} / ${n(r.review?.excess?.volume, 1)} mm³ |`)
  if (r.stl) L.push(`| STL check | ${r.stl.manifold ? 'watertight' : 'NOT watertight'}, ${r.stl.triangles} triangles, ${n(r.stl.volume, 2)} mm³${r.stl.bodyVolume ? ` (solid ${n(r.stl.bodyVolume, 2)} mm³)` : ''} |`)
  // The files to print: the STL and the 3MF, threads loosened to print where the part has them.
  if (r.stl || r.threeMf) {
    const files = [r.stl?.file, r.threeMf?.file].filter(Boolean).map((f) => `\`${f}\``).join(' and ')
    const threads = r.printable?.threads ? `; ${r.printable.threads} thread${r.printable.threads === 1 ? '' : 's'} ${n(r.printable.clearanceMm)} mm looser to print — the STEP keeps them nominal` : r.printable?.refused ? '; the threads would not build looser, so they print as built' : ''
    L.push(`| To print | ${files}${threads} |`)
  }
  // The person's own AI agent (external.js): its calls counted; what it spent is on its own account, not the app's.
  if (r.agent?.external) L.push(`| Model use | ${r.agent.usage?.turns ?? 0} calls by your own AI agent, on its own account |`)
  else if (r.agent?.usage) {
    const u = r.agent.usage
    const stopped = r.agent?.stoppedBy === 'spend' ? ' — stopped by the spend limit' : r.agent?.stoppedBy === 'turns' ? ' — stopped by the turn budget' : ''
    L.push(`| Model use | ${u.turns} turns, ${u.input} in / ${u.output} out tokens${u.costKnown && u.cost ? `, ${u.cost.toFixed(2)}` : ''}${stopped} |`)
    // Two models or more (a fallback, a second opinion): what each spent (F6).
    const each = Object.entries(u.byModel ?? {})
    if (each.length > 1) for (const [who, m] of each) L.push(`| — ${who} | ${m.turns} turns, ${m.input} in / ${m.output} out tokens${m.costKnown && m.cost ? `, ${m.cost.toFixed(2)}` : ''} |`)
  }
  const fb = r.agent?.fallback
  if (fb) L.push(`| Fallback | ${fb.from} failed at turn ${fb.turn} (${fb.reason}): ${fb.to} carried on |`)
  L.push('')
  L.push('## Scan check', '')
  L.push(`- Noise (median / p90): ${n(r.qa?.noise?.median, 4)} / ${n(r.qa?.noise?.p90, 4)} mm`)
  L.push(`- Open rims: ${r.qa?.rims ?? '—'}${r.qa?.sheet ? ` · sheet gauge ${n(r.qa.sheet)} mm` : ''}`)
  for (const note of r.qa?.notes ?? []) L.push(`- ${note}`)
  for (const c of r.scanChecks ?? []) L.push(`- **Warning:** ${c.text}`)
  L.push(`- Alignment: ${r.align?.note ?? '—'}`)
  if (r.prep?.length) {
    L.push('', '## Repairs on the mesh', '')
    for (const p of r.prep) L.push(`- ${p.step}${p.note ? ` — ${p.note}` : ''}`)
  }
  if (r.markers?.length) {
    // What was taken off the scan before measuring: omitted, by position.
    L.push('', '## Omitted: marker dots', '', '| Ø mm | Proud mm | Where (x, y, z mm) | Filled |', '|---|---|---|---|')
    for (const m of r.markers) L.push(`| ${m.diameter} | ${m.height} | ${m.center.map((v) => v.toFixed(2)).join(', ')} | ${m.filled ? 'yes' : 'no'} |`)
  }
  if (r.hints?.length) {
    // What the person marked on the scan, in the part's axes, and how each was taken.
    const how = (h) =>
      h.kind === 'ignore' ? (h.used ? 'cut out of the scan: omitted' : 'not cut: no scan there') : r.route === 'agent' ? 'told to the AI model as a fact' : 'not used: read by an AI model only'
    L.push('', '## Hints placed on the scan', '', '| # | Hint | Taken |', '|---|---|---|')
    r.hints.forEach((h, i) => L.push(`| ${i + 1} | ${describeHint(h).replace(/\|/g, '\\|')} | ${how(h)} |`))
  }
  if (r.broken) {
    // A broken part: rebuilt whole, or the missing piece made to fit the broken one.
    L.push('', '## Broken part', '')
    if (r.broken.piece) {
      L.push(`Made as a **replacement piece**, to print and fit against the broken part with ${n(r.broken.clearanceMm)} mm clearance at the break: \`${r.step?.file ?? 'the STEP'}\`${r.stl ? ` and \`${r.stl.file}\`` : ''}${r.broken.volume ? `, ${n(r.broken.volume, 1)} mm³` : ''}.`)
      if (r.broken.files?.step) L.push(`The whole part as rebuilt is beside it: \`${r.broken.files.step}\`${r.broken.files.stl ? ` and \`${r.broken.files.stl}\`` : ''}. The score above is the whole part's against the scan.`)
    } else if (r.broken.mode === 'piece') {
      L.push('Asked for a replacement piece, but none was made: the whole part is exported. See the warnings.')
    } else {
      L.push('Rebuilt **whole**, across the break: the missing region is inferred (below), from the part\'s own symmetry, repeats and walls.')
    }
  }
  L.push('', '## How it was built', '')
  if (f?.summary) L.push(f.summary, '')
  if (r.profile) {
    L.push(`Profile route: a mid-section profile across each axis, extruded over the part (for a turned part, half its profile revolved), and their combinations, each read against the scan — ${(r.profile.options ?? []).map((o) => `${o.label} ${n(o.withinT, 1)} %`).join(', ')}. Kept **${r.profile.kept}**.`)
    const ho = r.profile.holes
    if (ho?.drilled) L.push(ho.kept ? `Holes read off the scan and drilled as deep as it shows them: ${ho.holes.map((h) => `Ø${n(h.diameter, 2)}`).join(', ')} — ${n(ho.withinT, 1)} % within ±T after.` : `Holes read off the scan (${ho.holes.map((h) => `Ø${n(h.diameter, 2)}`).join(', ')}) left off: the part fitted the scan less well with them.`)
    if (r.profile.freeform) {
      const f = { ...r.profile.freeform, pieces: r.profile.freeform.pieces.filter((p) => !p.turned) }
      const round = r.profile.freeform.pieces.filter((p) => p.turned)
      if (round.length) L.push(`Turned pieces standing on the face at ${f.axis.toUpperCase()} ${f.at} mm: ${round.map((p) => p.turned.map((s) => `Ø${s.diameter} × ${s.length} mm`).join(', then ')).join('; ')}.`)
      if (f.pieces.length) L.push(`Freeform: ${f.pieces.length === 1 ? 'one piece' : `${f.pieces.length} pieces`} of the scan standing on the face at ${f.axis.toUpperCase()} ${f.at} mm, which no profile makes, ${f.pieces.length === 1 ? 'is a surface' : 'are surfaces'} fitted to it and joined to the base (${f.pieces.map((p) => `${p.name}: ${p.faces ?? '?'} faces, ${p.withinT} % of the piece within tolerance`).join('; ')}). ${f.pieces.length === 1 ? 'It has' : 'They have'} no dimensions to change: to have them, model it in your CAD program over the STEP.`)
    }
    if (r.profile.fillets?.length) L.push(`Rounds read off the scan: ${r.profile.fillets.map(roundWords).join(', ')}.`)
    // Chamfers, threads and repeated holes (details.js).
    if (r.profile.chamfers?.length) L.push(`Chamfers read off the scan: ${r.profile.chamfers.map((x) => `C${x.distance} ×${x.edges}`).join(', ')}.`)
    if (r.profile.threads?.length) L.push(`Threads read off the scan, at the standard size each matches: ${r.profile.threads.map((x) => `${x.size}${x.internal ? ' (tapped)' : ''}`).join(', ')}.`)
    if (r.profile.patterns?.length) L.push(`Holes in a pattern: ${r.profile.patterns.map(patternWords).join('; ')}.`)
    if (r.profile.exact?.length) L.push(`Made an exact pattern, as measured: ${r.profile.exact.map((p) => p.words).join('; ')} — each set of circles moved onto the circle, row or grid their mean describes, all one size, and kept because the part fits the scan as well (${r.profile.exact[r.profile.exact.length - 1].withinT} % within ±${n(r.tolerance?.T)} mm).`)
    // The walls drafted as the scan leans them (walldraft.js).
    if (r.profile.walls) L.push(`Drafted walls, as the scan leans them: pulled along ${r.profile.walls.axis.toUpperCase()}, about a neutral plane at ${r.profile.walls.where}; ${r.profile.walls.groups.map((g) => `${g.walls} wall${g.walls === 1 ? '' : 's'} at ${g.deg}°`).join(', ')}${r.profile.walls.left ? `, ${r.profile.walls.left} left upright (their edges with the walls beside them could not follow)` : ''} (${r.profile.walls.withinT} % within ±${n(r.tolerance?.T)} mm, ${r.profile.walls.was} % before).`)
    // Half the part and its mirror (mirror.js).
    if (r.profile.mirror) L.push(`Built as half and its mirror: the part is cut at its ${r.profile.mirror.axis.toUpperCase()} middle plane (${r.profile.mirror.axis.toUpperCase()} = ${n(r.profile.mirror.at)} mm), the ${r.profile.mirror.keep > 0 ? '+' : '−'}${r.profile.mirror.axis.toUpperCase()} half kept and mirrored, so a change to one side is made on both (${r.profile.mirror.withinT} % within ±${n(r.tolerance?.T)} mm, ${r.profile.mirror.was} % before).`)
    // Each built as one hole and a pattern feature (details.js holePatternFeatures).
    if (r.profile.patternFeatures?.length) L.push(`Built as one hole and a pattern feature: ${r.profile.patternFeatures.map((p) => `${p.name}, ${p.words}`).join('; ')}. Change the count or the spacing in the tree${r.profile.patternParameters?.length ? ` or as the parameters ${r.profile.patternParameters.join(', ')}` : ''}, not each hole. The CAD scripts draw the copies as circles in the hole's sketch.`)
    // Gears read off the scan and built as gears (gears.js).
    for (const g of r.profile.gears ?? []) {
      const broken = g.broken?.length ? ` The scan's ${g.broken.length === 1 ? 'tooth' : 'teeth'} ${g.broken.map((b) => `${b.index + 1} (at ${n(b.angleDeg, 1)}°)`).join(', ')} ${g.broken.length === 1 ? 'is' : 'are'} broken or worn off the others: whole on the gear, as the rest show ${g.broken.length === 1 ? 'it' : 'them'}.` : ''
      L.push(`${g.name}: an involute gear read off the scan round ${g.axis.toUpperCase()} — ${g.words}; tip Ø${n(g.tipDiameter, 3)}, root Ø${n(g.rootDiameter, 3)}, ${n(g.width, 2)} mm wide. ${g.standard ? `The module and pressure angle are the standard ${g.standard}` : 'No standard module at a standard pressure angle fits its flanks as well as the scan does: the module is as measured, at 20°'}; its flanks lie ${n(g.flankRms, 3)} mm from the scan's (rms). Its band of teeth is cleared off the part outside the root circle and the gear joined there (${n(g.withinT, 1)} % within ±${n(r.tolerance?.T)} mm after).${broken}${g.parameters?.length ? ` Its numbers are the parameters ${g.parameters.join(', ')}.` : ''}`)
    }
    if (r.gearsLeft?.length) L.push(`Teeth left to the profiles, their flanks too far from true involutes to be a gear: ${r.gearsLeft.map((g) => `${g.teeth} teeth from ${n(g.from, 2)} to ${n(g.to, 2)} mm (${n(g.flankRms, 2)} mm rms)`).join('; ')} — a sprocket, a spline or worn teeth.`)
    // A freeform part laid out in surfaces over the whole scan (details.js surfaceBody).
    if (r.profile.surfaces) L.push(`Beyond the profiles: the part was laid out in surfaces over the whole scan${r.profile.surfaces.cells ? `, ${r.profile.surfaces.cells} cells` : ''}, sewn into a solid — ${n(r.profile.surfaces.withinT, 1)} % within ±T. It has no sketches or dimensions to change.`)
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
  if (r.cadScripts) L.push(`To edit it in your CAD program: \`${r.cadScripts.freecad}\` (FreeCAD: Macro → Macros… → Execute) and \`${r.cadScripts.fusion}\` (Fusion: Utilities → Scripts and Add-Ins)${r.cadScripts.solidworks ? ` and \`${r.cadScripts.solidworks}\` (SOLIDWORKS: Tools → Macro → New, then import it in the editor; not yet run in SOLIDWORKS by the app's own checks)` : ''} build the part again from its feature tree — ${r.cadScripts.steps} steps, its parameters with them${r.cadScripts.missed?.length ? `; not in them, the STEP has it: ${r.cadScripts.missed.join('; ')}` : ''}.`, '')
  // Faces snapped to the part's axes and to each other within ±0.5° (snap.js, AUDIT Q1).
  const sn = r.snapped
  if (sn && (sn.snaps?.length || sn.refused?.length || sn.untried || sn.undone)) {
    if (sn.snaps?.length) L.push(`Faces snapped square, parallel or to a standard angle (30, 45, 60°), each within ±0.5° of it: ${snapSummary(sn.snaps)}.`)
    if (sn.refused?.length) L.push(`Left as fitted, though within ±0.5°: ${sn.refused.map((x) => `a face ${n(x.offDeg, 3)}° off ${x.words} in ${x.sketch} (${x.why})`).join('; ')}.`)
    if (sn.untried) L.push(`Not tried, left as fitted: ${sn.untried} face${sn.untried === 1 ? '' : 's'} within ±0.5° on sketches too large to try every snap (a scanned free-form section).`)
    if (sn.undone) L.push(`The snaps were taken back: ${sn.undone.why}.`)
    L.push('')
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
    L.push('## Changed by hand', '', 'The score and files are for the part as changed. The project as first built is kept beside it (`_as-built.bananascan`).', '')
    for (const e of r.edits) {
      const when = e.at.replace('T', ' ').slice(0, 16)
      if (e.instruction) L.push(`- ${when}: asked "${e.instruction}" — ${e.changes.join('; ')} (by ${e.model}${e.status !== 'met' ? ', not fully made' : ''})`)
      else L.push(`- ${when}: ${e.changes.join('; ')}`)
    }
    L.push('')
  }
  const pv = r.provenance
  if (pv?.byFeature?.length) {
    // Each face measured (≥ 80 % of it within ±T of the scan), inferred (under 20 % with any scan near) or partial; summed by feature.
    L.push('## Where the part comes from', '', `${n(pv.backedPct, 1)} % of the part's surface lies within ±${n(pv.T)} mm of the scan, and ${n(pv.inferredPct, 1)} % has no scan near it (inferred). Faces: ${pv.faces.measured} measured, ${pv.faces.partial} partial, ${pv.faces.inferred} inferred — read from ${pv.samples} points spread over the part.`, '')
    L.push('| Feature | Faces | Measured | Partial | Inferred | Surface within ±T | Surface with no scan |', '|---|---|---|---|---|---|---|')
    for (const g of [...pv.byFeature].sort((a, b) => b.inferredPct - a.inferredPct || a.backedPct - b.backedPct)) {
      L.push(`| ${String(g.feature).replace(/\|/g, '\\|')} | ${g.faces} | ${g.measured} | ${g.partial} | ${g.inferred} | ${n(g.backedPct, 1)} % | ${n(g.inferredPct, 1)} % |`)
    }
    L.push('')
    if (pv.omitted?.length) {
      L.push('Omitted from the scan, not part of the part:', '')
      for (const o of pv.omitted) L.push(`- ${o.what} — ${o.why}`)
      L.push('')
    }
  }
  const a = r.angles
  if (a) {
    // Each plane and axis against the scan under it, then the pairs meant parallel, square, 45° or coaxial (angles.js, AUDIT Q2).
    const deg = (x) => (typeof x === 'number' ? `${n(x, 3)}°` : '—')
    const word = { ok: 'ok', off: '**off**', unread: 'not read', 'as-scanned': 'as the scan has it', look: 'check it' }
    L.push('## Angles', '', `Each flat face and round face's axis against the scan under it, read from the deviation readings on it; then every pair within ${a.windowDeg}° of parallel, square, 45° or coaxial — with each other and with the part's X, Y and Z — against the exact angle. Limit ±${a.limitDeg}°. ${a.off ? `**${a.off} off**: the part is not met until they are within it.` : 'All within it.'}`, '')
    L.push(`Planes and axes: ${a.faces.checked}, ${a.faces.read} read against the scan (${a.faces.ok} within ±${a.limitDeg}°, ${a.faces.off} off), ${a.faces.unread} with too little scan to read. Pairs: ${a.pairs.checked}, ${a.pairs.exact} exact, ${a.pairs.ok - a.pairs.exact} within ±${a.limitDeg}°, ${a.pairs.off} off${a.pairs.asScanned ? `, ${a.pairs.asScanned} off as the scan has them` : ''}${a.pairs.look ? `, ${a.pairs.look} off with no scan to say` : ''}.`, '')
    const read = a.elements.filter((e) => e.verdict !== 'unread').slice(0, 20)
    if (read.length) {
      L.push('| Face | Where (x, y, z mm) | Against the scan | ± | Readings | |', '|---|---|---|---|---|---|')
      for (const e of read) L.push(`| ${elementWords(e).replace(/\|/g, '\\|')}${e.diameter ? ` Ø${n(e.diameter, 2)}` : ''} | ${e.at.map((x) => n(x, 1)).join(', ')} | ${deg(e.tiltDeg)} | ${deg(e.seDeg)} | ${e.readings} | ${word[e.verdict]} |`)
      L.push('')
    }
    if (a.pairList.length) {
      L.push('| Pair | Off on the part | Off on the scan | |', '|---|---|---|---|')
      for (const p of a.pairList.slice(0, 20)) L.push(`| ${pairWords(p).replace(/\|/g, '\\|')}${p.offsetMm !== undefined ? ` (axes ${n(p.offsetMm, 3)} mm apart)` : ''} | ${deg(p.offDeg)} | ${deg(p.scanOffDeg)} | ${word[p.verdict]} |`)
      L.push('')
    }
  }
  if (r.standards?.length) {
    // Each hole and boss beside the nearest standard size (standards.js): snapped only within ±T, and every snap listed.
    const T = r.tolerance?.T
    const snaps = r.standards.filter((s) => s.snapped)
    const past = snaps.filter((s) => /check it/.test(s.verdict))
    L.push('## Standard sizes', '', `${r.standards.length} round feature${r.standards.length === 1 ? '' : 's'}, each beside the nearest standard size: ISO and ANSI clearance holes and tap drills, socket-head counterbores, radial bearings, thread diameters. A standard counts only within ±${n(T)} mm of the scan. ${snaps.length ? `${snaps.length} ${snaps.length === 1 ? 'is' : 'are'} at a standard or round size` : 'None is at a standard size'}${past.length ? `, and ${past.length} of them lie${past.length === 1 ? 's' : ''} further than ±${n(T)} mm from the scan: check ${past.length === 1 ? 'it' : 'them'}` : ''}.`, '')
    L.push('| Feature | Built Ø | Scan Ø | Nearest standard | Verdict |', '|---|---|---|---|---|')
    for (const s of r.standards) {
      const what = `${s.side}${s.count > 1 ? ` ×${s.count}` : ''}${s.feature ? ` (${s.feature})` : ''}`
      const std = s.standard ? `Ø${n(s.standard.d)}: ${nameOf(s.standard)}` : '—'
      L.push(`| ${what.replace(/\|/g, '\\|')} | ${n(s.built)} | ${s.measured === null || s.measured === undefined ? '—' : n(s.measured)} | ${std.replace(/\|/g, '\\|')} | ${String(s.verdict).replace(/\|/g, '\\|')} |`)
    }
    L.push('')
  }
  if (f?.inferred?.length) {
    L.push('## Inferred (not seen by the scanner)', '', '| Region | Evidence |', '|---|---|')
    for (const i of f.inferred) L.push(`| ${i.region} | ${i.evidence} |`)
    L.push('')
  }
  if (f?.skipped?.length) {
    L.push('## Skipped', '', '| Region | Reason |', '|---|---|')
    for (const i of f.skipped) L.push(`| ${i.region} | ${i.reason} |`)
    L.push('')
  }
  if (f?.assumptions?.length) {
    L.push('## Decisions taken without asking', '')
    for (const a of f.assumptions) L.push(`- ${a}`)
    L.push('')
  }
  if (f?.choices?.length) {
    // Decisions that could go the other way, each a switch on the results page; where one was switched, it says so.
    const switched = new Map()
    for (const e of r.edits ?? []) if (e.choice) switched.set(e.choice.index, !e.choice.back)
    L.push('## Choices that could go the other way', '', '| Built | The other reading | Now |', '|---|---|---|')
    f.choices.forEach((c, i) => L.push(`| ${String(c.built).replace(/\|/g, '\\|')} | ${String(c.other).replace(/\|/g, '\\|')} | ${switched.get(i) ? 'switched to the other reading' : 'as built'} |`))
    L.push('')
  }
  const open = [...(f?.open ?? [])]
  if (r.review?.places?.length) {
    L.push('## Largest remaining deviations', '', '| # | Kind | mm³ | Depth mm | Where |', '|---|---|---|---|---|')
    for (const p of r.review.places) L.push(`| ${p.n} | ${p.kind} | ${n(p.mm3, 0)} | ${n(p.maxDepth, 2)} | (${(p.at ?? []).map((x) => n(x, 1)).join(', ')}) |`)
    L.push('')
  }
  if (open.length) {
    L.push('## Open', '')
    for (const o of open) L.push(`- ${o}`)
    L.push('')
  }
  if (r.warnings?.length) {
    L.push('## Warnings', '')
    for (const w of r.warnings) L.push(`- ${w}`)
    L.push('')
  }
  L.push('## Files', '')
  if (r.step) L.push(`- ${r.step.file} — the solid for CAD`)
  if (r.stl) L.push(`- ${r.stl.file} — for printing`)
  L.push('- *.bananascan — the Banana Scan project (open it in Banana Scan to continue by hand)')
  L.push('- *_deviation.png, *_views.png — the model against the scan')
  return `${L.join('\n')}\n`
}

export function writeReport(file, result, { brand = reportBrand() } = {}) {
  fs.writeFileSync(file, renderReport(result, { brand }))
}
