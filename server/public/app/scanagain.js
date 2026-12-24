// SPDX-License-Identifier: AGPL-3.0-only
// "Scan this again" (server scanagain.js, CAPTURE.md Y91): the places where the
// scan, not the model, is what wants, under the scan's checks. A click turns the
// part to a place and marks them all; a further scan is added as any is
// (addscan.js), or the next one a scanner's program makes, where its add-on is on.

import { $, FINISHED, detail, esc, viewer } from './core.js'
import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { areaNum, len, tu } from '../lengths.js'
import { fail } from '../ui.js'
import { pickScan, takesScan } from './addscan.js'
import { addMarks, showMarks } from './marks.js'
import { rebuildPaid } from './nextstep.js'
import { scanAgainWith, scansAgain } from './scanners.js'

const COLOUR = '#8a5a00'
const listed = () => (FINISHED.includes(detail?.job?.status) ? (detail.result?.scanAgain?.places ?? []) : [])
addMarks('again', { button: '#d-again-show', colour: COLOUR, places: () => listed().map((p, i) => ({ at: p.at, text: String(i + 1) })) })

/** What the scan has there, in words. */
function what(p) {
  if (p.why === 'noisy') return t('The scan reads noisy')
  const n = areaNum(p.area)
  return p.why === 'thin' ? tu('The scan is thin over {n} mm²', { n }) : tu('Nothing was scanned over {n} mm²', { n })
}
/** From which side, and by which of the scanner's modes. */
function how(p) {
  const from = {
    top: t('Scan it from above.'),
    bottom: t('Turn the part over and scan it from below.'),
    front: t('Scan it from the front.'),
    back: t('Scan it from the back.'),
    left: t('Scan it from the left.'),
    right: t('Scan it from the right.'),
  }
  const side = p.inside ? t('It is in a hole or a pocket: tilt the scanner until it sees in. A single laser line reaches deeper than crossed lines.') : (from[p.side] ?? t('Scan it square to the face there.'))
  const mode = p.why === 'noisy' ? t('Laser lines read a shiny or dark face better than full-field light; a light coat of scanning spray helps both.') : p.why === 'thin' ? t('Go over it slowly, close to the face, with a small point distance.') : ''
  return [side, mode].filter(Boolean).join(' ')
}

/** The list, for the scan's checks (detail.js renderChecks); '' with no place. */
export function againHtml() {
  const places = listed()
  if (!places.length) return ''
  const more = detail.result.scanAgain.more
  const addon = takesScan(detail) ? scansAgain() : null
  const paid = takesScan(detail) ? rebuildPaid(detail.job) : ''
  return `<b>${esc(t('Scan this again'))}</b>
    <p class="small">${esc(t('Here the scan has too little to tell what the part is: a change to the part would be a guess. Scan these places again, with some of the part round them, and add the scan: only what is lacking is taken from it, and the part is built again only there.'))}${paid ? ` ${esc(paid)}` : ''}</p>
    <ol class="again-list">${places.map((p, i) => `<li><button type="button" class="link" data-again="${i}" title="${esc(t('Turn the part to it'))}">${esc(what(p))}</button> <span class="dim small">${esc(tu('at ({at}) mm', { at: p.at.map((v) => len(v, 1)).join('; ') }))}</span><br>${esc(how(p))}</li>`).join('')}</ol>
    ${more ? `<p class="small">${esc(tn(more, '{n} smaller place more.', '{n} smaller places more.', { n: num(more) }))}</p>` : ''}
    <p class="row"><button type="button" id="d-again-show" class="small" data-again-do="show" aria-pressed="false">${esc(t('Show them on the part'))}</button>${takesScan(detail) ? `<button type="button" class="small" data-again-do="add">${esc(t('Add a scan of it…'))}</button>` : ''}${addon ? `<button type="button" class="small" data-again-do="scan">${esc(t('Scan again with {software}', { software: addon.software }))}</button>` : ''}</p>`
}

$('#d-checks').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (b?.dataset.again !== undefined) {
    const p = listed()[Number(b.dataset.again)]
    if (!p || !viewer) return
    showMarks('again')
    if (p.dir) viewer.lookAt({ at: p.at, dir: p.dir }, Math.max(5, 1.5 * Math.hypot(...p.box.max.map((v, k) => v - p.box.min[k]))))
    return $('#d-viewer-wrap').scrollIntoView({ block: 'nearest' })
  }
  const act = b?.dataset.againDo
  if (act === 'show') showMarks('again', b.getAttribute('aria-pressed') !== 'true')
  else if (act === 'add') pickScan()
  else if (act === 'scan') {
    const addon = scansAgain()
    if (addon) scanAgainWith(addon, detail.job.id).catch(fail)
  }
})
