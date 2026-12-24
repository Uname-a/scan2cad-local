// SPDX-License-Identifier: AGPL-3.0-only
// The guide (Help › Guide): the app explained in a few short topics, and which
// of them, and where in it, says the most of each tool (STUDIO.md W59). Both
// windows read it (guidebox.js shows it); nothing here needs a page.

import { mark } from './i18n.js'

/**
 * The topics in their order: { id, title, text, link? }. text: one paragraph, in pieces that are each a text of their
 * own to translate, so a sentence added is one more piece and leaves the translations of the others as they are.
 */
export const GUIDE = [
  {
    id: 'scanning',
    title: mark('Scanning for a good result'),
    text: [
      mark('Shiny, dark or clear parts scan badly: a light coat of scanning spray helps (give its thickness under More details, and it is taken off). Scan every side, or scan it in pieces and tick "These scans are one part, scanned in pieces". Overlap the passes, and keep the turntable and putty out of the scan, or cut them away under Prepare. MetroY marker dots are found and filled for you.'),
    ],
  },
  {
    id: 'start',
    title: mark('Drop a scan, say what it is for'),
    text: [
      mark('Drop an STL, PLY, OBJ, 3MF or a point cloud. "What is it for?" sets the file each part leads with: a STEP to edit in CAD, a 3MF to print, a check against its CAD part, or the outline to cut from sheet. Drop a STEP of the part with the scan, and the scan is checked against it instead of modelled. Ctrl + K finds any command, setting or part by its name; Settings has a field of its own to find a setting.'),
      mark('In Engineer, New scan also takes a part number, a revision, a customer and a note: they are printed on the report and the inspection PDF, and the search over the parts finds them. To keep a customer’s parts together, press Select above the list, pick them and press Group…; the pin on a part keeps it at the top. Show me round, under Help, plays the first notes again.'),
    ],
  },
  {
    id: 'cleaning',
    title: mark('Cleaning a scan, no CAD'),
    text: [
      mark('Choose “Clean a scan” in New scan, beside “Scan to CAD”. The panel beside the scan goes stage by stage: Tidy, Align (with two scans or more), Mesh, Files. Tidy it up takes the table, loose bits, doubled layers, marker dots and stray points; Make the mesh meshes what is left and mends it. Every step is a line in a list under the stages: switch it off, change its numbers, or undo it, and the rest is played again. With an AI model set up, “Which is the part?” tells the part from a clamp or the table. The cleanup ends in the mesh: download it, change it with its own steps, or Send to Scan to CAD, where its STEP is made.'),
      mark('What comes of a cleanup stands under Files: the mesh to download, and “Send to Scan to CAD”.'),
    ],
  },
  {
    id: 'selecting',
    title: mark('Selecting and deleting in a cleanup'),
    text: [
      mark('Select what is not the part with the tools in the strip under the scan, and Delete there takes it away.'),
      mark('The tools stand in a strip at the foot of the view, and work as in Revo Scan: Rectangle, Lasso, Piece (a loose piece by a click), Clip (one side of a line) and, in Engineer, Polygon, Brush and Item. Each shape adds to the selection; with Ctrl + Shift or Alt held it takes away. Ctrl + drag turns the view and Shift + drag moves it under any tool. Delete takes away what is selected, Esc lets it go, Ctrl + Z undoes. Only what is shown is selected: not a scan switched off, nor what the plane hides. Plane stands a cutting plane on the scan, set by three clicks, by the selection, through three markers or square to X, Y or Z; drag its handle, then select or delete what it hides. With a mesh made, turn the strip from Points to Mesh: the same tools select its triangles, Delete takes them off, and “Fill the hole it leaves” closes what that opens.'),
    ],
  },
  {
    id: 'presets',
    title: mark('Many scans at once, and cleanup presets'),
    text: [
      mark('“Clean it with” in New scan cleans each scan as it comes in: Draft for a quick look, Standard, Fine detail for the most detail, or a preset of your own (Engineer: Keep as a preset, under the steps). The one chosen is remembered for each scanner calibration. A folder named Clean in the inbox does the same unattended, and a folder in it named after a preset (Fine detail, say) cleans with that one; so does scan2cad --clean on the command line.'),
      mark('A preset holds no plane: set the cutting plane again on each scan.'),
    ],
  },
  {
    id: 'meshing',
    title: mark('Meshing and aligning in a cleanup'),
    text: [
      mark('A closed mesh is drawn across what the scanner did not see, a guess the report gives in mm²; an open mesh leaves those places open. Quick is for a look, Fine for the most detail. Several scans are aligned by their shape, by three points picked on each, or by marker dots: drop Revo Scan’s marker files (.mkf) with the scans and its markers are used. A scan not placed for certain is shown with its best fit: tick “keep this fit” if it is right, or use three points.'),
    ],
  },
  {
    id: 'match',
    title: mark('Good match, Close match, Needs a look'),
    text: [
      mark('The sentence with the part’s name says how well it matches the scan, and the colours switched on over the view show where it does not: red where the scan stands outside the part, blue where it lies inside.'),
      mark('The share of the scan within ±T of the part: T is the tolerance, from the process or as you set it. The deviation colours show where they differ: red where the scan stands outside the part (the part is too small there), blue where it lies inside. Amber is surface the scanner never saw, inferred. The cube in the view’s corner turns with the part: click a side to look from there, drag it to turn the part, or press the house for the whole part. To look inside, cut the part open: Cutaway under Show (Engineer), “Cut the part open” under More tools (Simple). Only the view is cut, not the part.'),
      mark('Show me where turns the part to the worst place and says what is wrong there; Next goes on to the next one. In the cutaway, drag the blue arrows to move the cut, or press Face and click a face to cut from there (Engineer, Studio); the brown line on the cut is the scan, and Measure works across the cut, to read a wall’s thickness. Right-click the part, without dragging, to measure from that point, ask about it or fit the view; in Engineer also to place a hint, copy the point or turn to a side.'),
    ],
  },
  {
    id: 'faces',
    title: mark('Editing faces'),
    text: [
      mark('The finished part opens on the faces of its STEP file. “Faces” under Edit (Engineer) lets you click faces and delete them, or combine ones that touch into one: each edit is tried at once with its fit against the scan, and kept with “Update the part”.'),
    ],
  },
  {
    id: 'features',
    title: mark('Which feature is which'),
    text: [
      mark('Under Features (Engineer), click a feature’s name: the faces it made turn blue on the part, their outline seen through it. Or click a face on the part to find its feature in the list. The same name again, a click beside the part or Escape lets it go.'),
    ],
  },
  {
    id: 'sketch',
    title: mark('Changing a sketch'),
    text: [
      mark('Under Features, “Edit the sketch” beside a sketch (Engineer) opens its lines, arcs and circles over the scan’s cut, green where it lies within the tolerance. Drag them, draw new ones, trim, round corners, put a piece on the scan, give relations and dimensions. Done keeps it with the other changes until “Update the part”.'),
      mark('Set Show to “the scan” to see the scan itself under your sketch: “Within” keeps only what lies near the sheet, “Take a point” puts a construction point where you click the scan, and F lays a turned sheet square again. If the engine stops answering while you draw, your steps are kept: press Try again.'),
    ],
  },
  {
    id: 'live',
    title: mark('Trying numbers live'),
    text: [
      mark('Under Features, switch on Live (Engineer): the part stays open, and each number you change shows in the 3D view in its colours against the scan, with the fit before and after. Nothing is kept or exported until “Update the part”. A change that would leave out a feature is refused, and says why.'),
    ],
  },
  {
    id: 'changing',
    title: mark('Changing the part'),
    text: [
      mark('“Ask for a change” is where you say in your own words what should be different, once an AI model is set up.'),
      mark('In Engineer, the tools under Edit change the part by hand, Studio beside them opens it with every tool, and Ask takes a change in your own words.'),
      mark('Under Features every number can be changed: "Try it first" measures what it does to the fit and keeps nothing, "Update the part" makes it. Add a round, a chamfer or a hole there by picking on the part. With an AI model set up, "Ask for a change" takes it in your words. "Back to the part as built" undoes every change, and Ctrl + Z only the last one, once you say yes.'),
      mark('Under Features, the ⋯ on a row leaves a feature out, deletes it, or shows the part as it stood after it; nothing is kept until you update the part. Ctrl + Z takes back the last thing you did in the open tool, and Ctrl + Y puts it back. To compare two versions in 3D, open ⋯ › Versions, tick Compare on two of them and choose Show both in 3D; for another run, use ⋯ › Compare with another run.'),
    ],
  },
  {
    id: 'studio',
    title: mark('Studio: every tool by hand'),
    text: [
      mark('Studio opens a finished part in a window of its own, with the engine’s tools in a ribbon along the top: press Studio under Edit (Engineer), or “Edit in Studio…” under ⋯. Ctrl + K finds a tool by its name. A tool opens as a box over the view: fill it in, with Pick for a face, an edge or a place in the view, look at it with Preview where there is one, then OK or Cancel. On the left, Objects are shown or hidden by their ticks; History lists the features in order: double-click one to change it, or roll back to it from its menu. Under Sketch, a sketch is drawn and changed in the same editor as the main window’s: “Edit the sketch”, “New sketch” on a plane or a flat face, or “Sketch from the scan’s cut”, which cuts the scan at a plane and fits lines and arcs to the cut. The foot says the fit against the scan after each change. “Update the part” keeps the result as a new version, “Back to as opened” undoes it all, “Discard” closes and keeps nothing. While a part is open there the engine is held for it, and nothing else is built. Changes left unkept in a window that was closed are offered the next time.'),
      mark('With Extrude, Revolve or Round open, drag the blue handle in the view to set its size, holding Alt for fine steps; the part is built when you let go. Press Enter with no tool open to use the last tool again, and OK while still picking: what you have picked is used. If Studio is closed while you edit a sketch, what you drew is kept: open the part in Studio again and choose “Pick up where it stopped”. To model a scan yourself, tick “Model it by hand” under More details in New scan; when the scan is ready, press Open in Studio, draw the part, then press Update the part.'),
    ],
  },
  {
    id: 'hints',
    title: mark('Telling the app what the scan cannot'),
    text: [
      mark('Hints, in the 3D view: a feature said in words ("a Ø8 bore, through"), an area to ignore, a plane the part is symmetric about. Prepare keeps only the scan inside a box, leaves out what you brush or lasso over (putty, a clamp), and smooths it. Both are used by the next build.'),
    ],
  },
  {
    id: 'units',
    title: mark('Size and units'),
    text: [
      mark('A file that does not say its units is read in millimetres; a part under 8 mm is offered in inches. To correct the size from the real part, measure a length in Measure, type what calipers read, and build again: the scan is scaled to it.'),
      mark('The bar in the view’s corner shows how long a length is where the view turns about; what is nearer looks a little larger. For a view like a drawing’s, tick Flat view under Show (Engineer): there the bar is true everywhere.'),
    ],
  },
  {
    id: 'cad',
    title: mark('Into your CAD program'),
    text: [
      mark('The Save button at the top saves the part in the file it was built for, a STEP as a rule, and “More files” beside it has all the others.'),
      mark('The STEP opens anywhere. The FreeCAD macro, the Fusion script and the SOLIDWORKS macro build the part again with its history and parameters; what they cannot build is named, and the STEP holds it. Scan faces (Engineer) shows the flat and round faces the app read off the scan.'),
    ],
  },
  {
    id: 'fusion',
    title: mark('In Fusion, without running scripts'),
    text: [
      mark('Download the Fusion add-in below and unpack it. In Fusion, open Utilities → Add-Ins → Scripts and Add-Ins, choose + and the unpacked Scan2CAD folder, and run it. "Build a Scan2CAD part" then lists the finished parts of this app while it is open and builds one in the open design; "Update Scan2CAD parts" builds again those that have changed here.'),
    ],
    link: { href: '/api/fusion/addin', label: mark('Download the Fusion add-in') },
  },
  {
    id: 'agent',
    title: mark('Your own AI agent'),
    text: [
      mark('Claude Code, Claude Desktop or another MCP client can model parts on your own subscription. Settings → AI model has the command for Claude Code and "Add to Claude Desktop". Tick "Model it with your own AI agent" for a scan, and ask your agent to take it up.'),
    ],
  },
  {
    id: 'private',
    title: mark('What stays on this computer'),
    text: [
      mark('The scans, the parts and the engine stay here. An AI model in the cloud reads measurements, pictures of the part and the file names (Settings can hide the names). The built-in route sends nothing anywhere; your own agent reads what it asks for, in its own app, on your account.'),
    ],
  },
]

/** The topic and the sentence each tool's "?" opens: [topic, how the sentence begins (English), or nothing for the whole topic]. */
export const TOOL_HELP = {
  // The main window's tools, by their data-tool.
  measure: ['units', 'To correct the size'],
  deviation: ['match', 'The deviation colours'],
  section: ['match', 'To look inside'],
  cutaway: ['match', 'To look inside'],
  faces: ['faces'],
  feature: ['changing', 'Add a round'],
  sketch: ['sketch'],
  axes: ['hints'],
  hints: ['hints', 'Hints, in the 3D view'],
  prepare: ['hints', 'Prepare keeps'],
  regions: ['cad', 'Scan faces'],
  // The cleanup's, by their data-cl-tool.
  'clean-orbit': ['selecting'],
  'clean-rect': ['selecting', 'The tools stand'],
  'clean-lasso': ['selecting', 'The tools stand'],
  'clean-piece': ['selecting', 'The tools stand'],
  'clean-line': ['selecting', 'The tools stand'],
  'clean-polygon': ['selecting', 'The tools stand'],
  'clean-brush': ['selecting', 'The tools stand'],
  'clean-item': ['selecting', 'The tools stand'],
  'clean-plane': ['selecting', 'Plane stands'],
  'clean-plane3': ['selecting', 'Plane stands'],
  'clean-msmooth': ['selecting', 'With a mesh made'],
  'clean-bridge': ['selecting', 'With a mesh made'],
  'clean-dot': ['cleaning', 'Tidy it up takes'],
  'clean-base3': ['cleaning', 'Tidy it up takes'],
  'clean-axes': ['cleaning'],
  'clean-mark3': ['selecting', 'Plane stands'],
  'clean-pairs': ['meshing', 'Several scans are aligned'],
  // Studio's boxes (studioHelp).
  studio: ['studio', 'A tool opens as a box'],
  'studio-sketch': ['studio', 'Under Sketch'],
  'studio-fit': ['studio', 'The foot says'],
}

/** Which of those a box in Studio opens: by its id in the ribbon (studio/commands.js); none for a tool of All tools. */
export function studioHelp(id = '') {
  if (['sketch-from-cut', 'sketch-new', 'sketch-edit', 'candidates', 'slices'].includes(id)) return 'studio-sketch'
  if (['fit-scan', 'volume-error', 'review'].includes(id)) return 'studio-fit'
  return 'studio'
}

/** A text in its sentences, each with the space after it, so that joined they are the text again. */
export function sentencesOf(text) {
  const out = []
  let from = 0
  for (const m of text.matchAll(/[.!?][”"’)»]*\s+(?=[^\p{Ll}\s])|[。！？][”」）]*\s*(?=\S)/gu)) {
    out.push(text.slice(from, m.index + m[0].length))
    from = m.index + m[0].length
  }
  out.push(text.slice(from))
  return out
}

/**
 * The sentence of a topic that begins so in English: { piece, index } of it, or null. A translation is taken to have it
 * at the same place while it has as many sentences (sentenceIn).
 */
export function findSentence(topic, begins) {
  if (!begins) return null
  for (const [piece, text] of topic.text.entries()) {
    const index = sentencesOf(text).findIndex((s) => s.startsWith(begins))
    if (index >= 0) return { piece, index }
  }
  return null
}

/** That sentence as the page's language has it (t), or null where the translation is cut up otherwise. */
export function sentenceIn(topic, begins, t = (s) => s) {
  const at = findSentence(topic, begins)
  if (!at) return null
  const said = sentencesOf(t(topic.text[at.piece]))
  return said.length === sentencesOf(topic.text[at.piece]).length ? said[at.index].trim() : null
}

export const topicOf = (id) => GUIDE.find((x) => x.id === id) ?? null

/** The topics that have every word typed, in their title or their text, as the page's language has them. */
export function searchGuide(typed, t = (s) => s) {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  return GUIDE.filter((x) => {
    const all = [x.title, ...x.text].map((s) => t(s)).join(' ').toLowerCase()
    return words.every((w) => all.includes(w))
  })
}
