// SPDX-License-Identifier: AGPL-3.0-only
// "Add a scan" to a finished part (server addscan.js, ROADMAP.md B8): a file
// picked, sent, and added; no question asked. The line under the part's
// sentence (nextstep.js), the scanning advice and the part's menu all lead here.

import { $, FINISHED, api, detail, esc } from './core.js'
import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { len, lenAsIs, tu } from '../lengths.js'
import { fail } from '../ui.js'
import { select } from './detail.js'
import { sendScan } from './upload.js'

/** Whether the part on screen takes another scan: a part, built, whose scan the app knows the place of. */
export const takesScan = (d) => Boolean(d?.result?.frame && FINISHED.includes(d.job.status) && !d.result.clean && !d.result.inspect)

const picker = document.createElement('input')
picker.type = 'file'
picker.hidden = true
picker.id = 'd-add-scan-file'
picker.accept = '.stl,.ply,.obj,.3mf,.gltf,.glb,.fbx,.asc,.xyz,.pts,.pcd,.ptx,.las,.laz,.e57'
document.body.append(picker)

let forJob = null
/** Pick the scan to add to the part on screen. */
export function pickScan() {
  if (!takesScan(detail)) return
  forJob = detail.job.id
  picker.value = ''
  picker.click()
}
picker.onchange = async () => {
  const [file] = picker.files
  const id = forJob
  if (!file || !id) return
  try {
    const sent = await sendScan(id, file)
    await api(`/api/jobs/${id}/scans`, { method: 'POST', body: JSON.stringify({ id: sent.id, file: sent.file }) })
    select(id)
  } catch (err) {
    fail(err)
  }
}

/** The part's share no scan backs, as its result has it. */
const inferred = (p) => (Number.isFinite(p?.inferredPct) ? p.inferredPct : null)

/** What the last scan added to the part told, as a line of the scan's checks; '' with none. */
export function addedHtml(result) {
  const list = result?.addedScans ?? []
  const a = list.at(-1)
  if (!a) return ''
  const was = inferred(a.before)
  const now = inferred(result.provenance)
  const said = [t('{file} was added.', { file: a.file })]
  if (was !== null && now !== null) said.push(t('Of the part {now} % is now without a scan, {was} % before.', { now: num(now), was: num(was) }))
  if (a.across) said.push(tu('Its size along {axis} is the {mm} mm you read with calipers, not one the scans measured.', { axis: a.across.axis, mm: lenAsIs(a.across.mm) }))
  if (a.byHand?.length) said.push(t('Only the places you picked hold it one way or more ({ways}): sizes across there are no better than the picking, and the part is not built again for them.', { ways: a.byHand.map((l) => l.axis).filter((x, i, l) => l.indexOf(x) === i).join(', ') }))
  if (a.filled) said.push(tn(a.filled.of, 'Of the {n} place to scan again {seen} is scanned now.', 'Of the {n} places to scan again {seen} are scanned now.', { seen: num(a.filled.seen) }))
  if (a.taken === 'unseen') said.push(t('The part looks the same turned over: it was taken as the side not scanned before.'))
  const places = a.places ?? []
  if (!places.length) said.push(t('The part fits it.'))
  else if (a.rebuilt) said.push(tn(places.length, 'It showed {n} place otherwise than the part, which was built again.', 'It showed {n} places otherwise than the part, which was built again.'))
  else said.push(tn(places.length, 'It shows {n} place otherwise than the part:', 'It shows {n} places otherwise than the part:'))
  const at = (p) => {
    const vars = { at: p.at.map((v) => len(v, 1)).join('; '), by: p.mean === null ? '' : len(Math.abs(p.mean), 2) }
    if (p.mean === null || p.beyond) return tu('at ({at}) mm: no face of the part is near', vars)
    return p.mean > 0 ? tu('at ({at}) mm: {by} mm more material on the scan', vars) : tu('at ({at}) mm: {by} mm less material on the scan', vars)
  }
  return `<li>${esc(said.join(' '))}${places.length && !a.rebuilt ? `<ul>${places.map((p) => `<li>${esc(at(p))}</li>`).join('')}</ul>` : ''}</li>`
}

$('#d-add-scan').onclick = pickScan
