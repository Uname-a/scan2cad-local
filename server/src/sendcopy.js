// SPDX-License-Identifier: AGPL-3.0-only
// A copy of the part anyone can open (ROADMAP.md D9): one HTML file with the
// part in 3D, in the deviation's colours or plain, the verdict and its
// numbers. It opens from a folder or an e-mail in any browser, with no app and
// no net: everything is inside it, and its own policy lets it fetch nothing.
// Made when it is asked for (service.js, More files), of the part as it is
// then, in the language and the unit shown then; nothing of it is uploaded.
//
// The part and its readings are packed by copymesh.js, and shown by
// public/copyview.js, written into the file by its own source.

import fs from 'node:fs'
import path from 'node:path'
import { legendGradient, SCALE } from '../public/deviation.js'
import { copyView } from '../public/copyview.js'
import { mark } from '../public/i18n.js'
import { headOf } from './inspection.js'
import { fieldLines } from './partfields.js'
import { LIST_PICTURE } from './listpicture.js'
import { copyMeshApart, stepFacesApart } from './scanwork.js'
import { toRunMatrix } from './scanframe.js'
import { reportBrand } from './settings.js'
import { partFaces } from './stepfaces.js'

/** The picture for a browser without WebGL is left out past this: the page stays under 10 MB. */
const MAX_PICTURE = 400_000

const CSS = `
:root { --ink: #1d2433; --dim: #5b6475; --line: #d8dde6; --soft: #f3f5f8; --ok: #1f7a4a; --warn: #8a5a00; --bad: #b3261e; --accent: #2457c5; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); font: 14px/1.45 "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, "Noto Sans CJK JP", sans-serif; color: var(--ink); background: #fff; }
main { position: relative; min-height: 0; background: #f4f5f8; }
#view { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
#view:active { cursor: grabbing; }
#view:focus-visible, button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
#still { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; color: var(--dim); }
#still img { max-width: 100%; max-height: 70%; }
[hidden] { display: none !important; }
.tools { position: absolute; left: 12px; top: 12px; display: flex; flex-wrap: wrap; gap: 8px; }
.tools > * { background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; font: inherit; color: inherit; cursor: pointer; }
.legend { position: absolute; left: 12px; bottom: 12px; width: min(400px, calc(100% - 24px)); background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px; font-size: 12px; pointer-events: none; }
.bar { height: 12px; border-radius: 2px; }
.ticks { position: relative; height: 18px; font-variant-numeric: tabular-nums; }
.ticks span { position: absolute; transform: translateX(-50%); white-space: nowrap; } .ticks span:first-child { transform: none; } .ticks span:last-child { transform: translateX(-100%); }
.ends { display: flex; justify-content: space-between; gap: 12px; color: var(--dim); } .ends span:last-child { text-align: right; }
.none { display: inline-block; width: 11px; height: 11px; border-radius: 2px; vertical-align: -1px; margin-right: 4px; }
aside { overflow: auto; padding: 18px; border-left: 1px solid var(--line); overflow-wrap: anywhere; }
.brand { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; font-weight: 600; } .brand img { max-height: 48px; max-width: 160px; object-fit: contain; }
h1 { font-size: 21px; line-height: 1.25; margin: 0 0 4px; }
.dim { color: var(--dim); font-size: 12.5px; margin: 0; }
.verdict { margin: 14px 0 0; padding: 10px 12px; border-radius: 6px; background: var(--soft); border-left: 4px solid var(--dim); }
.verdict b { font-size: 19px; display: block; }
.ok { border-color: var(--ok); } .ok b { color: var(--ok); } .warn { border-color: var(--warn); } .warn b { color: var(--warn); } .bad { border-color: var(--bad); } .bad b { color: var(--bad); }
.trial { color: var(--bad); font-weight: 600; margin: 14px 0 0; }
dl { margin: 12px 0 0; } dl div { padding: 8px 0; border-top: 1px solid var(--line); }
dt { color: var(--dim); font-size: 12.5px; } dd { margin: 0; } dd.v { font-size: 16px; font-weight: 600; } dd.line { white-space: pre-line; }
footer { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--line); }
@media (max-width: 760px) { body { display: block; height: auto; } main { height: 62vh; } aside { border-left: 0; border-top: 1px solid var(--line); } }
@media print { body { display: block; } main { height: 110mm; } .tools { display: none; } aside { border: 0; } }
`

const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/**
 * The file: r the job's result.json, mesh packCopy's, picture a small PNG of the part (a Buffer) or null, for a browser
 * without WebGL. Named words are left as they are; the lengths are in the unit asked for.
 */
export function copyPage(r, mesh, { lang = 'en', sizes = 'mm', brand = null, picture = null, version = '' } = {}) {
  const { t, sz, cad, esc, when, trial, tiles, T } = headOf(r, { lang, brand, sizes })
  const [verdict, ...numbers] = tiles
  const { range, ...about } = mesh.about
  const R = range ?? 0
  const H = []
  const title = cad(mark('{name}: the part against the scan'), mark('{name}: the scan against the CAD part'), { name: r.name })
  // Nothing fetched, nothing sent: the policy says so to the browser, whatever the file holds.
  H.push(`<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>`)
  H.push(`<main><canvas id="view" tabindex="0" role="img" aria-label="${esc(t('The part in 3D: drag to turn it, scroll or pinch to zoom, right-drag or two fingers to move it; the arrow keys turn it, + and − zoom'))}"></canvas>`)
  H.push(`<div id="still" hidden>${picture ? `<img src="data:image/png;base64,${picture.toString('base64')}" alt="">` : ''}<span>${esc(t('This browser cannot show the part in 3D (it has no WebGL, or it is switched off). The numbers beside it are whole.'))}</span></div>`)
  H.push(`<div class="tools" id="tools"><button type="button" id="whole">${esc(t('Whole part'))}</button>${range ? `<label><input type="checkbox" id="colours" checked> ${esc(t('Deviation colours'))}</label>` : ''}</div>`)
  if (range) {
    const tick = (v) => `<span style="left:${(((v + R) / (2 * R)) * 100).toFixed(2)}%">${v > 0 ? '+' : v < 0 ? '−' : ''}${sz.num(Math.abs(v), 2)}${v === R ? ` ${sz.unit}` : ''}</span>`
    H.push(`<div class="legend" id="legend"><div class="bar" style="background:${legendGradient(T, R)}"></div><div class="ticks">${(R > 1.6 * T ? [-R, -T, T, R] : [-R, R]).map(tick).join('')}</div>`)
    H.push(`<div class="ends"><span>${esc(cad(mark('scan inside the part: part too big'), mark('scan inside the CAD part: short of it')))}</span><span>${esc(cad(mark('scan outside the part: part too small'), mark('scan outside the CAD part: beyond it')))}</span></div>`)
    H.push(`<div><span class="none" style="background:rgb(${SCALE.none.map((v) => Math.round(255 * v)).join(' ')})"></span>${esc(t('no scan near'))}</div></div>`)
  }
  H.push('</main><aside>')
  if (brand?.company || brand?.logo) {
    const logo = brand.logo && /^image\/(png|jpeg|webp)$/.test(brand.logo.mime) && /^[A-Za-z0-9+/=]+$/.test(brand.logo.data) ? `<img src="data:${brand.logo.mime};base64,${brand.logo.data}" alt="${esc(brand.company || t('Logo'))}">` : ''
    H.push(`<div class="brand">${logo}${brand.company ? `<span>${esc(brand.company)}</span>` : ''}</div>`)
  }
  H.push(`<h1>${esc(r.name)}</h1><p class="dim">${esc([when, t('Scan: {file}', { file: r.scanFile }), r.inspect ? t('CAD part: {file}', { file: r.inspect.reference }) : ''].filter(Boolean).join(' · '))}</p>`)
  if (trial) H.push(`<p class="trial">${esc(trial)}</p>`)
  H.push(`<div class="verdict ${verdict.tone ?? ''}"><span class="dim">${esc(verdict.k)}</span><b>${esc(verdict.v)}</b><span class="dim">${esc(verdict.s)}</span></div>`)
  if (!range) H.push(`<p class="dim">${esc(t('The part is shown without the deviation’s colours: its readings are not kept any more, or none were taken.'))}</p>`)
  H.push(`<dl>${numbers.map((x) => `<div><dt>${esc(x.k)}</dt><dd class="v">${esc(x.v)}</dd><dd class="dim">${esc(x.s)}</dd></div>`).join('')}${fieldLines(r.fields, t).map((x) => `<div><dt>${esc(x.label)}</dt><dd class="line">${esc(x.value)}</dd></div>`).join('')}</dl>`)
  H.push(`<footer class="dim">${esc(t('This file holds everything it shows and fetches nothing from the net.'))} Scan2CAD Local ${esc(version)}</footer></aside>`)
  H.push(`<script type="application/octet-stream" id="mesh">${mesh.bytes.toString('base64')}</script>`)
  H.push(`<script>(${copyView.toString()})(window, ${js({ ...about, T, R, colours: range ? SCALE : null })}) || ['view', 'tools', 'legend', 'still'].forEach((id) => { const e = document.getElementById(id); if (e) e.hidden = id !== 'still' })</script>`)
  H.push('</body></html>')
  return H.join('\n')
}

const VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  } catch {
    return ''
  }
})()

/** The copy of a finished part: the page's text, or null where the part has no STEP to show. dir: the job's folder. */
export async function sendCopy({ dir, lang, sizes, brand = reportBrand(), readFaces = stepFacesApart, readMesh = copyMeshApart }) {
  const file = path.join(dir, 'result.json')
  const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  const faces = result && (await partFaces(dir, result, { read: readFaces, matrix: result.exportFrame === 'scan' && result.frame ? toRunMatrix(result.frame) : null }))
  if (!faces) return null
  const readings = path.join(dir, 'deviation-reference.ply')
  const kept = result.deviationMap?.reference && fs.existsSync(readings)
  const mesh = await readMesh({ faces, readings: kept ? readings : null, T: result.deviationMap?.tolerance ?? result.tolerance?.T })
  const still = path.join(dir, LIST_PICTURE)
  const picture = fs.existsSync(still) && fs.statSync(still).size < MAX_PICTURE ? fs.readFileSync(still) : null
  return copyPage(result, { ...mesh, bytes: Buffer.from(mesh.bytes) }, { lang, sizes, brand, picture, version: VERSION })
}
