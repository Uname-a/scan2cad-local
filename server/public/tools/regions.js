// SPDX-License-Identifier: AGPL-3.0-only
// The scan's faces (server regions.js, public regions.js; ROADMAP A1): the points coloured by the face each lies on,
// flat and round, as the run read them, with the faces listed beside the view.

import { $, api, detail, esc, viewer } from '../app/core.js'
import { drawNew, sendTree, tree } from '../app/tree.js'
import { num } from '../format.js'
import { t } from '../i18n.js'
import { areaNum, inches, len, tu } from '../lengths.js'
import { listedOf } from '../regions.js'
import { openTool } from './bar.js'

const FACING = ['X', 'Y', 'Z']
function faceWords(f) {
  const axis = (v) => {
    const i = v.findIndex((x) => Math.abs(Math.abs(x) - 1) < 0.01)
    return i >= 0 ? `${v[i] < 0 ? '−' : '+'}${FACING[i]}` : `[${v.map((x) => x.toFixed(2)).join(', ')}]`
  }
  if (f.kind === 'freeform') return tu('Freeform surface, {area} mm²', { area: inches() ? areaNum(f.area) : num(Math.round(f.area)) })
  if (f.kind === 'plane') return tu('Flat face, {area} mm², facing {dir}', { area: inches() ? areaNum(f.area) : num(Math.round(f.area)), dir: axis(f.normal) })
  if (f.kind === 'sphere') return f.side === 'bore' ? t('Hollow sphere R{r}', { r: len(f.radius, 2) }) : t('Sphere R{r}', { r: len(f.radius, 2) })
  const along = axis(f.axis).replace(/^[+−]/, '')
  if (f.kind === 'hexagon') return f.side === 'bore' ? t('Hex socket {s} across flats, along {dir}', { s: len(f.across, 2), dir: along }) : t('Hex boss {s} across flats, along {dir}', { s: len(f.across, 2), dir: along })
  if (f.kind === 'cone') return f.side === 'bore' ? t('Conical hole, {deg}° across, along {dir}', { deg: num(2 * f.halfAngle, 1), dir: along }) : t('Cone, {deg}° across, along {dir}', { deg: num(2 * f.halfAngle, 1), dir: along })
  return f.side === 'bore' ? t('Bore Ø{d} along {dir}', { d: len(2 * f.radius, 2), dir: along }) : t('Boss Ø{d} along {dir}', { d: len(2 * f.radius, 2), dir: along })
}
/** The faces listed, and whose: a button on each makes it a feature of the part (ROADMAP A1). */
let made = null
const makeWords = (f) => (f.kind === 'freeform' ? t('Cut the part to this surface') : f.kind === 'plane' ? t('Cut the part here') : f.side === 'bore' ? t('Make this hole') : t('Make this boss'))
$('#r-list').addEventListener('click', async (e) => {
  const on = e.target.closest('[data-sketch]')
  const f = made?.list[Number(on?.dataset.sketch ?? e.target.closest('[data-make]')?.dataset.make)]
  const whose = listedOf(made, detail?.job)
  if (!f || whose === 'other') return
  // The part was built again since the faces were listed: they are read again, not made from the last build's.
  if (whose === 'old') return showRegions().catch((err) => ($('#r-note').textContent = err.message))
  // The part's own features are shown, and changed, where its tree is read.
  if (!tree?.data || tree.jobId !== made.job || tree.busy) {
    $('#r-note').textContent = t('Open the part’s features first, and wait for a change being made.')
    return
  }
  const { kind, side, axis, centre, radius, halfAngle, across, corner, flatDir, ends, box, point } = f
  // A freeform surface faces the way its strips do on the whole, the larger counting more.
  const normal = kind === 'freeform' ? meanNormal(f.strips) : f.normal
  // A sketch on the face, to draw on and add or cut (newsketch.js).
  if (on) return drawNew({ plane: { normal, point, scan: false }, words: t('New sketch on the face at ({at})', { at: point.map((v) => (inches() ? len(v, 1) : v.toFixed(1))).join(', ') }) })
  await sendTree({ edits: [{ type: 'add', kind: 'face', face: { kind, side, axis, centre, radius, halfAngle, across, corner, flatDir, ends, box, normal, point } }] }, '#r-error')
})
/** The strips' normals summed, each by its box's span across it: their way on the whole, of length 1. */
export function meanNormal(strips) {
  const sum = [0, 0, 0]
  for (const s of strips ?? []) {
    const span = s.box ? Math.max(1e-3, ...[0, 1, 2].map((k) => s.box.max[k] - s.box.min[k])) : 1
    for (let k = 0; k < 3; k++) sum[k] += (s.normal?.[k] ?? 0) * span * span
  }
  const l = Math.hypot(...sum)
  return l > 0 ? sum.map((v) => v / l) : null
}
/** The scan's points were hidden, and are shown for this tool alone. */
let broughtScan = false
/** The tool closed: the scan's points as they were, in their own colours. */
export function hideRegions() {
  viewer?.setRegionColours(null)
  if (broughtScan && $('#v-scan').checked) {
    $('#v-scan').checked = false
    viewer?.setVisible({ model: $('#v-model').checked, scan: false })
  }
  broughtScan = false
}
export async function showRegions() {
  const job = detail?.job
  if (!job) return
  const note = $('#r-note')
  const { regionList, regionLabels, labelCounts, NONE } = await import('../regions.js')
  let r
  try {
    r = await api(`/api/jobs/${job.id}/regions`)
  } catch {
    $('#r-list').innerHTML = ''
    note.textContent = t('No faces were read for this part: it was built before this version. Run it again to see them.')
    return
  }
  if (openTool !== 'regions' || detail?.job?.id !== job.id) return
  // The faces are painted on the scan's points: shown, if they were hidden, until the tool is closed.
  // Not as a choice of the person's: the switch's own handler would take it for one, and the points would then stay
  // over every later part's deviation colours.
  if (!$('#v-scan').checked) {
    $('#v-scan').checked = broughtScan = true
    viewer?.setVisible({ model: $('#v-model').checked, scan: true })
  }
  const xyz = viewer?.scanPositions()
  const list = regionList(r)
  if (!xyz || !list.length) {
    note.textContent = !list.length ? t('No flat or round faces were found on this scan: it is freeform.') : t('The scan’s points are not shown for this part.')
    $('#r-list').innerHTML = ''
    return
  }
  const labels = regionLabels(xyz, list)
  const rgb = new Float32Array(labels.length * 3)
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const colours = list.map((f) => hex(f.colour))
  const grey = hex(NONE)
  labels.forEach((l, i) => rgb.set(l < 0 ? grey : colours[l], 3 * i))
  viewer.setRegionColours(rgb)
  // A scan checked against the person's own CAD part: nothing of it is made here.
  const makes = !job.result?.inspect
  const { counts, sharePct } = labelCounts(labels, list.length)
  note.textContent = t('{pct} % of the scan’s points lie on one of these faces; grey on none (rounds, edges and scatter).', { pct: sharePct })
  $('#r-list').innerHTML = list
    .map((f, i) => (counts[i] ? `<li><span class="sw" style="background:${f.colour}"></span>${esc(faceWords(f))}${makes ? ` <button type="button" class="link" data-make="${i}">${esc(makeWords(f))}</button>` : ''}${makes && f.kind === 'plane' ? ` <button type="button" class="link" data-sketch="${i}">${esc(t('Sketch here'))}</button>` : ''}</li>` : ''))
    .join('')
  made = { job: job.id, at: job.finished, list }
}
