// SPDX-License-Identifier: AGPL-3.0-only
// A new scan's window (#new-dlg): the files dropped or picked, what each is
// taken for, and the questions asked of them. A scan dropped anywhere opens
// it; ticked so, a drop goes straight in with the answers it has.

import { $, esc, level, state } from './core.js'
import { refreshCost } from '../choices.js'
import { t, tn } from '../i18n.js'
import { howLong, takesWords } from './howlong.js'
import { fail } from '../ui.js'
import { paidWords } from '../whichmodel.js'
import { withScan } from '../photos.js'
import { nextPhotos } from './photos.js'
import { planNow, readPlans } from './plans.js'
import { handNow, looksFirst, purposeNow, showPurpose, sortFiles, submitFiles } from './upload.js'
import { fmtSize } from './words.js'

const dlg = $('#new-dlg')
/** The files waiting in the window, and what they were sorted into last. */
let files = []
let sorted = null

/** A drop's or a picker's files: into the window, or straight in as jobs where that is ticked and the window is closed. */
export async function takeFiles(list) {
  const got = [...list]
  if (!got.length) return
  // Before the engine is started they are held (upload.js), and come here once it is.
  if (!state.settings.engine.consent || (!dlg.open && $('#new-straight').checked)) return submitFiles(got)
  const key = (f) => `${f.name}|${f.size}|${f.lastModified}`
  const have = new Set(files.map(key))
  files.push(...got.filter((f) => !have.has(key(f))))
  openNew()
}

/** The window, with what it holds; details: the rest of the questions open too. */
export function openNew({ details = false } = {}) {
  if (details || level() === 'engineer') $('#next-details').open = true
  if (!dlg.open) {
    dlg.showModal()
    // The scan is asked for first; with one there, the button that builds it is a Tab or two away.
    $(files.length ? '#next-desc' : '#drop').focus()
  }
  refreshCost(true)
  if (level() === 'engineer') readPlans().catch(fail)
  showFiles().catch(fail)
}

/** The files by what each is taken for, and the button by what it will do. */
async function showFiles() {
  const now = files
  const s = await sortFiles(files)
  if (now !== files) return
  // Pictures dropped with a scan are photos for the AI model: into their own field, where each is said what it shows.
  if (s.photos.length) {
    files = files.filter((f) => !s.photos.includes(f))
    await nextPhotos.add(s.photos)
    return showFiles()
  }
  sorted = s
  const role = (f) => (s.scans.includes(f) ? t('Scan') : s.cads.includes(f) ? t('CAD part to check against') : s.lists.includes(f) ? t('Named points') : s.sidecars.includes(f) ? t('Goes with the scan') : t('Not used'))
  $('#new-files').hidden = !files.length
  $('#new-files').innerHTML = files
    .map((f, i) => `<li class="${s.unused.includes(f) ? 'unused' : ''}"><span class="fname">${esc(f.name)}</span><span class="dim small">${esc(role(f))} · ${esc(fmtSize(f.size))}</span><button type="button" class="ghost small" data-new-drop="${i}" aria-label="${esc(t('Take {name} out', { name: f.name }))}">✕</button></li>`)
    .join('')
  $('#drop').classList.toggle('compact', files.length > 0)
  $('#next-pieces-row').hidden = s.scans.length < 2
  $('#new-note').textContent = files.length ? s.wrong : ''
  $('#new-note').hidden = !$('#new-note').textContent
  goWords()
}
/**
 * The paid AI model named where a press or a drop starts a run at once: in this window while its button builds (else the
 * look at the scan names it), under New scan while a drop skips the window too, and beside the sample part.
 */
export function sayPaid() {
  const p = sorted?.cads.length || planNow() ? 'inspect' : purposeNow()
  const llm = handNow() ? { provider: 'hand' } : $('#next-agent').checked ? { provider: 'external' } : null
  const put = (at, on, purpose) => {
    const words = on ? paidWords({ purpose, llm }, state) : ''
    $(at).hidden = !words
    $(at).textContent = words
  }
  put('#new-paid', !looksFirst(p, $('#next-clean').value), p)
  put('#drop-paid', $('#new-straight').checked && !looksFirst(purposeNow(), $('#next-clean').value), purposeNow())
  $('#sample-paid').textContent = paidWords({}, state)
}
/** The photos' field: where an AI model may make the part; with several scans, which photo goes with which is said. */
function showPhotos() {
  const p = sorted?.cads.length || planNow() ? 'inspect' : purposeNow()
  $('#next-photos').hidden = p === 'clean' || p === 'inspect'
  nextPhotos.draw()
  const names = (sorted?.scans ?? []).map((f) => f.name)
  const alone = names.length > 1 && !$('#next-pieces').checked ? nextPhotos.list().filter((x) => !names.some((n) => withScan(x.file.name, n, names))) : []
  $('#next-photos-alone').hidden = $('#next-photos').hidden || !alone.length
}
function goWords() {
  sayPaid()
  showPhotos()
  const n = $('#next-pieces').checked ? Math.min(1, sorted?.scans.length ?? 0) : (sorted?.scans.length ?? 0)
  const p = sorted?.cads.length || planNow() ? 'inspect' : purposeNow()
  const many = Math.max(1, n)
  // Shown before it runs (look.js), the button there is the one that starts it.
  $('#new-go').textContent = planNow() ? tn(many, 'Measure it by the plan', 'Measure {n} scans by the plan') : looksFirst(p, $('#next-clean').value) ? tn(many, 'Next: look at the scan', 'Next: look at {n} scans') : p === 'clean' ? tn(many, 'Clean the scan', 'Clean {n} scans') : p === 'inspect' ? tn(many, 'Check against the CAD part', 'Check {n} scans') : handNow() ? tn(many, 'Prepare the scan', 'Prepare {n} scans') : tn(many, 'Build the part', 'Build {n} parts')
  $('#new-go').disabled = !n || Boolean(sorted?.wrong)
  showTime(p).catch(() => {})
}
/** About how long these scans take, once enough runs like them are known (howlong.js). */
let timeAsked = 0
async function showTime(purpose) {
  const ticket = ++timeAsked
  const line = $('#new-time')
  const kind = (f) => f.name.split('.').pop().toLowerCase()
  let scans = sorted?.wrong ? [] : (sorted?.scans ?? [])
  // Pieces of one part are one scan, as large as they are together.
  if ($('#next-pieces').checked && scans.length > 1) scans = [{ name: scans[0].name, size: scans.reduce((n, f) => n + f.size, 0) }]
  const about = scans.length && purpose !== 'clean' ? await howLong([...scans.map((f) => ['scan', `${kind(f)}:${f.size}`]), ['purpose', purpose], ...($('#next-agent').checked ? [['agent', 'external']] : [])]) : null
  if (ticket !== timeAsked) return
  line.hidden = !about
  line.textContent = about ? takesWords(about) : ''
}

$('#new-files').onclick = (e) => {
  const i = e.target.closest('[data-new-drop]')?.dataset.newDrop
  if (i === undefined) return
  files = files.filter((f, k) => k !== Number(i))
  showFiles().catch(fail)
  $('#drop').focus()
}
$('#next-pieces').onchange = goWords
// By hand or by an agent, not both: the one ticked last.
$('#next-hand').onchange = () => {
  if ($('#next-hand').checked) $('#next-agent').checked = false
  goWords()
}
$('#next-agent').addEventListener('change', () => {
  if ($('#next-agent').checked) $('#next-hand').checked = false
  goWords()
})
$('#next-clean').addEventListener('change', goWords)
$('#next-agent').addEventListener('change', goWords)
// What it is for decides what a STEP beside the scan is: sorted again.
document.addEventListener('purpose-shown', () => dlg.open && showFiles().catch(fail))

$('#new-go').onclick = async () => {
  const go = files
  files = []
  dlg.close()
  try {
    await submitFiles(go, { answered: true })
  } catch (err) {
    // None went in: they are here for another try, the answers as they were.
    if (err?.noneIn && !files.length) files = go
    fail(err)
  }
}
const closeNew = () => {
  files = []
  nextPhotos.clear()
  dlg.close()
}
$('#new-x').onclick = closeNew
$('#new-close').onclick = closeNew
// Esc; not the file picker's own cancel, which comes up from its input.
dlg.addEventListener('cancel', (e) => {
  if (e.target !== dlg) return
  files = []
  nextPhotos.clear()
})
document.addEventListener('next-photos', () => dlg.open && goWords())
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-new-scan]')) return
  showPurpose()
  openNew()
})

// Kept in this window: a scan dropped builds at once, as it did for whoever drops many with the same answers.
try {
  $('#new-straight').checked = localStorage.getItem('newStraight') === '1'
} catch {
  /* asked each time */
}
$('#new-straight').onchange = (e) => {
  sayPaid()
  try {
    localStorage.setItem('newStraight', e.target.checked ? '1' : '0')
  } catch {
    /* for this window only */
  }
}
