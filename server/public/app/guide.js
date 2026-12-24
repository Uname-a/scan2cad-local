// SPDX-License-Identifier: AGPL-3.0-only
// Help: the guide, the keys and What's new (ROADMAP C6, PLAN UX-7).

import { $, api, esc, state } from './core.js'
import { mark, t } from '../i18n.js'
import { CLEAN_SHORTCUTS, SHORTCUTS } from '../keys.js'
import { MOUSE_STYLES } from '../navstyles.js'
import { fail, menu, notify } from '../ui.js'
import { mouseStyle } from './view.js'

// Help on the page: the app's diagnostics bundle (AUDIT U15; the desktop has it in its Help menu too), and the storage view.
menu($('#help-menu'))

// Help › Guide and What's new (ROADMAP C6, PLAN UX-7): the app explained in a few short topics, and after an
// update the changelog's section for this version (server whatsnew.js), offered once.
const GUIDE = [
  [mark('Scanning for a good result'), mark('Shiny, dark or clear parts scan badly: a light coat of scanning spray helps (give its thickness under More details, and it is taken off). Scan every side, or scan it in pieces and tick "These scans are one part, scanned in pieces". Overlap the passes, and keep the turntable and putty out of the scan, or cut them away under Prepare. MetroY marker dots are found and filled for you.')],
  [mark('Drop a scan, say what it is for'), mark('Drop an STL, PLY, OBJ, 3MF or a point cloud. "What is it for?" sets the file each part leads with: a STEP to edit in CAD, a 3MF to print, a check against its CAD part, or the outline to cut from sheet. Drop a STEP of the part with the scan, and the scan is checked against it instead of modelled. Ctrl + K finds any command, setting or part by its name; Settings has a field of its own to find a setting.')],
  [mark('Cleaning a scan, no CAD'), mark('Choose “Clean a scan” in New scan, beside “Scan to CAD”. The panel beside the scan goes stage by stage: Tidy, Align (with two scans or more), Mesh, Files. Tidy it up takes the table, loose bits, doubled layers, marker dots and stray points; Make the mesh meshes what is left and mends it. Every step is a line in a list under the stages: switch it off, change its numbers, or undo it, and the rest is played again. With an AI model set up, “Which is the part?” tells the part from a clamp or the table. The cleanup ends in the mesh: download it, change it with its own steps, or Send to Scan to CAD, where its STEP is made. To have it in one press, tick “Clean the scan before modelling” in Settings › Pipeline: a raw capture dropped for Scan to CAD is then cleaned first, and the part has “Open the cleanup” to change what was taken.')],
  [mark('Selecting and deleting in a cleanup'), mark('The tools stand in a strip at the foot of the view, and work as in Revo Scan: Rectangle, Lasso, Piece (a loose piece by a click), Clip (one side of a line) and, in Engineer, Polygon, Brush and Item. Each shape adds to the selection; with Ctrl + Shift or Alt held it takes away. Ctrl + drag turns the view and Shift + drag moves it under any tool. Delete takes away what is selected, Esc lets it go, Ctrl + Z undoes. Only what is shown is selected: not a scan switched off, nor what the plane hides. Plane stands a cutting plane on the scan, set by three clicks, by the selection, through three markers or square to X, Y or Z; drag its handle, then select or delete what it hides. With a mesh made, turn the strip from Points to Mesh: the same tools select its triangles, Delete takes them off, and “Fill the hole it leaves” closes what that opens.')],
  [mark('Many scans at once, and cleanup presets'), mark('“Clean it with” in New scan cleans each scan as it comes in: Draft for a quick look, Standard, Fine detail for the most detail, or a preset of your own (Engineer: Keep as a preset, under the steps). The one chosen is remembered for each scanner calibration. A folder named Clean in the inbox does the same unattended, and a folder in it named after a preset (Fine detail, say) cleans with that one; so does scan2cad --clean on the command line.')],
  [mark('Meshing and aligning in a cleanup'), mark('A closed mesh is drawn across what the scanner did not see, a guess the report gives in mm²; an open mesh leaves those places open. Quick is for a look, Fine for the most detail. Several scans are aligned by their shape, by three points picked on each, or by marker dots: drop Revo Scan’s marker files (.mkf) with the scans and its markers are used. A scan not placed for certain is shown with its best fit: tick “keep this fit” if it is right, or use three points.')],
  [mark('Good match, Close match, Needs a look'), mark('The share of the scan within ±T of the part: T is the tolerance, from the process or as you set it. The deviation colours show where they differ: red where the scan stands outside the part (the part is too small there), blue where it lies inside. Amber is surface the scanner never saw, inferred. The cube in the view’s corner turns with the part: click a side to look from there, drag it to turn the part, or press the house for the whole part. To look inside, cut the part open: Cutaway under Show (Engineer), “Cut the part open” under More tools (Simple). Only the view is cut, not the part.')],
  [mark('Editing faces'), mark('The finished part opens on the faces of its STEP file. “Faces” under Edit (Engineer) lets you click faces and delete them, or combine ones that touch into one: each edit is tried at once with its fit against the scan, and kept with “Update the part”.')],
  [mark('Which feature is which'), mark('Under Features (Engineer), click a feature’s name: the faces it made turn blue on the part, their outline seen through it. Or click a face on the part to find its feature in the list. The same name again, a click beside the part or Escape lets it go.')],
  [mark('Changing a sketch'), mark('Under Features, “Edit the sketch” beside a sketch (Engineer) opens its lines, arcs and circles over the scan’s cut, green where it lies within the tolerance. Drag them, draw new ones, trim, round corners, put a piece on the scan, give relations and dimensions. Done keeps it with the other changes until “Update the part”.')],
  [mark('Trying numbers live'), mark('Under Features, switch on Live (Engineer): the part stays open, and each number you change shows in the 3D view in its colours against the scan, with the fit before and after. Nothing is kept or exported until “Update the part”. A change that would leave out a feature is refused, and says why.')],
  [mark('Changing the part'), mark('Under Features every number can be changed: "Try it first" measures what it does to the fit and keeps nothing, "Update the part" makes it. Add a round, a chamfer or a hole there by picking on the part. With an AI model set up, "Ask for a change" takes it in your words. "Back to the part as built" undoes every change, and Ctrl + Z only the last one, once you say yes.')],
  [mark('Studio: every tool by hand'), mark('Studio opens a finished part in a window of its own, with the engine’s tools in a ribbon along the top: press Studio under Edit (Engineer), or “Edit in Studio…” under ⋯. Ctrl + K finds a tool by its name. A tool opens as a box over the view: fill it in, with Pick for a face, an edge or a place in the view, look at it with Preview where there is one, then OK or Cancel. On the left, Objects are shown or hidden by their ticks; History lists the features in order: double-click one to change it, or roll back to it from its menu. Under Sketch, a sketch is drawn and changed in the same editor as the main window’s: “Edit the sketch”, “New sketch” on a plane or a flat face, or “Sketch from the scan’s cut”, which cuts the scan at a plane and fits lines and arcs to the cut. The foot says the fit against the scan after each change. “Update the part” keeps the result as a new version, “Back to as opened” undoes it all, “Discard” closes and keeps nothing. While a part is open there the engine is held for it, and nothing else is built. Changes left unkept in a window that was closed are offered the next time.')],
  [mark('Telling the app what the scan cannot'), mark('Hints, in the 3D view: a feature said in words ("a Ø8 bore, through"), an area to ignore, a plane the part is symmetric about. Prepare keeps only the scan inside a box, leaves out what you brush or lasso over (putty, a clamp), and smooths it. Both are used by the next build.')],
  [mark('Size and units'), mark('A file that does not say its units is read in millimetres; a part under 8 mm is offered in inches. To correct the size from the real part, measure a length in Measure, type what calipers read, and build again: the scan is scaled to it.')],
  [mark('Into your CAD program'), mark('The STEP opens anywhere. The FreeCAD macro, the Fusion script and the SOLIDWORKS macro build the part again with its history and parameters; what they cannot build is named, and the STEP holds it. Scan faces (Engineer) shows the flat and round faces the app read off the scan.')],
  [mark('In Fusion, without running scripts'), mark('Download the Fusion add-in below and unpack it. In Fusion, open Utilities → Add-Ins → Scripts and Add-Ins, choose + and the unpacked Scan2CAD folder, and run it. "Build a Scan2CAD part" then lists the finished parts of this app while it is open and builds one in the open design; "Update Scan2CAD parts" builds again those that have changed here.'), { href: '/api/fusion/addin', label: mark('Download the Fusion add-in') }],
  [mark('Your own AI agent'), mark('Claude Code, Claude Desktop or another MCP client can model parts on your own subscription. Settings → AI model has the command for Claude Code and "Add to Claude Desktop". Tick "Model it with your own AI agent" for a scan, and ask your agent to take it up.')],
  [mark('What stays on this computer'), mark('The scans, the parts and the engine stay here. An AI model in the cloud reads measurements, pictures of the part and the file names (Settings can hide the names). The built-in route sends nothing anywhere; your own agent reads what it asks for, in its own app, on your account.')],
]

export async function openGuide() {
  $('#guide-title').textContent = t('Guide')
  $('#guide-body').innerHTML = GUIDE.map(([h, p, a]) => `<h3>${esc(t(h))}</h3><p>${esc(t(p))}</p>${a ? `<p><a href="${a.href}" download>${esc(t(a.label))}</a></p>` : ''}`).join('')
  $('#guide-about').textContent = t('Scan2CAD Local {version}. Its engine is {engine}, under the GNU AGPL v3; the third-party notices are in the app.', { version: state?.version ?? '?', engine: state?.engine?.version ? `Banana Scan ${state.engine.version}` : 'Banana Scan' })
  $('#guide-dlg').showModal()
}

/** A changelog item as the page shows it: **bold** and `code` kept, the rest as text. */
function itemHtml(md) {
  return esc(md)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

async function openWhatsNew() {
  const w = await api('/api/whatsnew').catch(() => null)
  $('#guide-title').textContent = t('What’s new in {version}', { version: w?.version ?? state?.version ?? '' })
  $('#guide-body').innerHTML = w?.items?.length ? `<ul>${w.items.map((i) => `<li>${itemHtml(i)}</li>`).join('')}</ul>` : `<p>${esc(t('Nothing is listed for this version.'))}</p>`
  $('#guide-about').textContent = w?.date ? t('Released {date}. The changes are listed as written, in English.', { date: w.date }) : t('The changes are listed as written, in English.')
  $('#guide-dlg').showModal()
}
/** Help › Keyboard: the app's keys, and the 3D view's as the chosen program has them. */
export function openKeys() {
  const m = MOUSE_STYLES[mouseStyle()]
  const table = (rows) => `<table class="keys"><tbody>${rows.map(([keys, what]) => `<tr><th><kbd>${esc(t(keys))}</kbd></th><td>${esc(t(what))}</td></tr>`).join('')}</tbody></table>`
  $('#guide-title').textContent = t('Keyboard')
  $('#guide-body').innerHTML = `${table(SHORTCUTS)}<h3>${esc(t('In the 3D view, as in {program}', { program: m.label }))}</h3>${table(m.keys)}<h3>${esc(t('In Clean the scan, as in Revo Scan'))}</h3>${table(CLEAN_SHORTCUTS)}`
  $('#guide-about').textContent = ''
  $('#guide-dlg').showModal()
}
$('#h-guide').onclick = () => openGuide()
$('#h-keys').onclick = () => openKeys()
$('#h-new').onclick = () => openWhatsNew().catch(fail)

/** After an update: What's new offered once, in a quiet note; the first start only remembers the version. */
export function offerWhatsNew() {
  const v = state?.version
  if (!v) return
  let seen
  try {
    seen = localStorage.getItem('scan2cad.seenVersion')
    localStorage.setItem('scan2cad.seenVersion', v)
  } catch {
    return
  }
  if (seen && seen !== v) notify(t('Updated to {version}. Help → What’s new says what changed.', { version: v }))
}
