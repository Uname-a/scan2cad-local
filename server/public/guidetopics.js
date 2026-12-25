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
      mark('In Engineer, New scan also takes a project, a part number, a revision, a serial number, a customer, an inspector and a note: they are printed on the report and the inspection PDF, and the search over the parts finds them. To keep a customer’s parts together, press Select above the list, pick them and press Group…; the pin on a part keeps it at the top. Show me round, under Help, plays the first notes again.'),
    ],
  },
  {
    id: 'cleaning',
    title: mark('Cleaning a scan, no CAD'),
    text: [
      mark('Choose “Clean a scan” in New scan, beside “Scan to CAD”. The panel beside the scan goes stage by stage: Tidy, Align (with two scans or more), Mesh, Files. Tidy it up takes the table, loose bits, doubled layers, marker dots and stray points; Make the mesh meshes what is left and mends it. Every step is a line in a list under the stages: switch it off, change its numbers, or undo it, and the rest is played again. With an AI model set up, “Which is the part?” tells the part from a clamp or the table. The cleanup ends in the mesh: download it, change it with its own steps, or Send to Scan to CAD, where its STEP is made.'),
      mark('What comes of a cleanup stands under Files: the mesh to download, and “Send to Scan to CAD”.'),
      mark('To have a scan cleaned and modelled in one press, tick “Clean the scan before modelling” in Settings › Pipeline: a raw capture dropped for Scan to CAD is then cleaned first, and the part has “Open the cleanup” to change what was taken.'),
      mark('Add a dot (Engineer) is for a marker dot the search missed: press Marker dots under Tidy, choose the dot’s size, click its middle on the scan, then press “Remove the dots ticked”.'),
      mark('Pick the base (Engineer) takes away the table or turntable where it was not found by itself: click three points on it, well apart, and all that lies on their plane or under it goes.'),
      mark('Set the axes (Engineer) lays the scan square: click a flat face of the part, which goes onto XY, then a side face for the X axis, or press Enter for none, then the point that is to be the origin.'),
    ],
  },
  {
    id: 'selecting',
    title: mark('Selecting and deleting in a cleanup'),
    text: [
      mark('Select what is not the part with the tools in the strip under the scan, and Delete there takes it away.'),
      mark('The tools stand in a strip at the foot of the view, and work as in Revo Scan: Rectangle, Lasso, Piece (a loose piece by a click), Clip (one side of a line) and, in Engineer, Polygon, Brush and Item. Each shape adds to the selection; with Ctrl + Shift or Alt held it takes away. Ctrl + drag turns the view and Shift + drag moves it under any tool. Delete takes away what is selected, Esc lets it go, Ctrl + Z undoes. Only what is shown is selected: not a scan switched off, nor what the plane hides. Plane stands a cutting plane on the scan, set by three clicks, by the selection, through three markers or square to X, Y or Z; drag its handle, then select or delete what it hides. With a mesh made, turn the strip from Points to Mesh: the same tools select its triangles, Delete takes them off, and “Fill the hole it leaves” closes what that opens.'),
      mark('Turn is for looking and selects nothing: drag turns the scan, Shift + drag moves it, the wheel zooms, and V comes back to it from another tool.'),
      mark('Measure takes a distance, an angle or a circle: choose which in the box over the strip, then click two or three places on the points or on the mesh. Each stays drawn on the scan until you take it away, and changes nothing. Its key is D; Esc takes back the last place.'),
      mark('See the slice flat (Engineer), in the cutting plane’s box, draws the thin slab of points at the plane from the side, each scan in its colour and the mesh as a line: doubled layers, the gap between two scans or a wall’s thickness. The wheel zooms, a drag moves, and a click measures.'),
      mark('Alike (Engineer) selects what is like the place clicked: of like colour or intensity, as rough, or facing the same way; the slider says how alike, and works on the last click. Untick “Joined to the place clicked” to take the like of it everywhere. Its key is A. For what is left of a table or for one face, “Select within … mm of it” in the cutting plane’s box takes what lies that near the plane.'),
      mark('Smooth evens out the mesh where you paint: with the strip on Mesh, hold the button and drag over the rough place, and let go; [ and ] change the brush’s size, and each stroke is a step under Mesh that can be undone.'),
      mark('Paint as long a stroke as you like with Smooth: it is one step, made when you let go. On a large mesh the line under the view says about how long that takes.'),
      mark('Bridge (Engineer) divides a large hole in the mesh: with the strip on Mesh, click two places on the hole’s rim, across from each other, and a strip is laid between them; then fill each half under Mesh with “Fill it”.'),
      mark('On a touch screen one finger does what the tool in hand does. Two fingers move the view, three turn it, and a finger held still opens the menu. To take something away from a selection without a key, press Take away on the strip, or use the pen’s eraser end.'),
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
      mark('The holes of the mesh are listed under Mesh, More, each ringed in the view. Next and Previous, or a click on a line, turn the view to one. Fill it, or press Leave it open where the part has an opening there: the report then says so, and no filling by size takes it. One that was filled can be opened again.'),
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
      mark('Section (Engineer) draws the part’s outline over the scan, both cut at one plane: choose the axis to cut across and how far along it, click the picture to see it alone, or take the cut to a CAD program with Download DXF.'),
    ],
  },
  {
    id: 'named',
    title: mark('Points, faces and sizes on a checked scan'),
    text: [
      mark('Points and faces (Engineer) measures single things on a scan checked against its CAD part. Point: click the part, or type where the point is on the CAD part, and give it a tolerance if it has one of its own. Faces: click one or more faces to hold to their own tolerance; at least 99 % of the scan on them must lie within it. Size: click one round face for its diameter, or two faces for their distance or angle, and give how much smaller and larger it may be.'),
      mark('Each value is read at once and shown with its own ±: how far the scan can be trusted there, 95 times in 100. A value whose ± reaches over a limit says “cannot be told”. Without a check of your scanner on record the ± leaves the scanner’s own error out. One thing outside its limits fails the part; all of them are in the report, the inspection PDF and the CSV files. The same list is used again when you run the part again.'),
      mark('On a cut, beside them, cuts the part across X, Y or Z where you say and shows its outline with the scan laid over it, coloured by how far off it is. Click one arc for its radius or diameter, or two lines or arcs for their distance, thickness or angle, and give its limits as for a size. The cut stays at that place on the CAD part, in a measuring plan too.'),
      mark('Beside the inspection PDF are the same figures as a JSON file for a program and a CSV for a spreadsheet, under Files. At the head of the report, under Points and faces, takes the project, part number, serial number and inspector after the check and prints them on all of it.'),
      mark('All features, beside them, lists every flat and round face, cone, ball, circle and slot of the CAD part at once, each measured on the scan with its ±, and, when pointed at, how far off its place is and how it leans. + puts one on the list with the limits typed; all of them can be saved as a CSV.'),
      mark('Datums, beside them, sets the scan as a drawing does, by three faces of the CAD part, instead of the best fit: A, the flat face the part is set on; B, a side of it, or a hole or pin square to A; C, an end across both, or another hole. Every value and the verdict are then read from there, with the datums’ own ± in each, and the report gets a numbered first-article table, also as a CSV. The colours in the view stay the best fit’s.'),
    ],
  },
  {
    id: 'plans',
    title: mark('Measuring plans: the same measured on every next part'),
    text: [
      mark('Save as a measuring plan, under Points and faces (Engineer), keeps what is measured on a part with its CAD part and tolerances. Choose the plan in New scan, and the scan alone is needed. A scan saved in the inbox under Plans and the plan’s name is measured by it too. Measuring plans can also run one on every scan of a folder, one after another, until as many parts or hours as you say; the files there are only read.'),
      mark('Under Results each dimension is drawn across the parts, with its limits. A dimension that drifts towards a limit is said before a part fails, and Cp and Cpk are given from thirty parts on, each with its own ±. Type or scan each part’s serial number in New scan to tell the parts apart; without one they are counted.'),
      mark('A part that does not pass (it fails, or it cannot be told) can be left at that, stop the plan until you say to go on, or be copied to a folder with its report. The results so far are listed, and saved as a CSV with every value.'),
      mark('A plan is of one CAD part, to the byte. When the drawing changes, nothing is measured until you give the plan the new one with Change the CAD part: what it cannot find there is named, and left out only if you say so.'),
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
      mark('The second row has the other shapes and what is made of pieces already drawn. Pick the pieces first (Shift adds, Shift and a drag draws a window, Ctrl + A takes all), then press Mirror, Offset or Row. Trace takes a stroke drawn along the scan’s cut and puts a line, an arc or a curve on just that stretch; drawn all the way round, a circle, a rectangle, a slot or a hexagon. In Studio, “Part’s edges” shows the edges of the part on the sheet: click one to take it in.'),
      mark('Set Show to “the scan” to see the scan itself under your sketch: “Within” keeps only what lies near the sheet, “Take a point” puts a construction point where you click the scan, and F lays a turned sheet square again. If the engine stops answering while you draw, your steps are kept: press Try again.'),
    ],
  },
  {
    id: 'live',
    title: mark('Trying numbers live'),
    text: [
      mark('Under Features, switch on Live (Engineer): the part stays open, and each number you change shows in the 3D view in its colours against the scan, with the fit before and after. Nothing is kept or exported until “Update the part”. A change that would leave out a feature is refused, and says why.'),
      mark('If the engine stops answering, the app starts it afresh and goes on from the last save. The activity log says when.'),
      mark('If the engine stops answering during a change, the app starts it afresh and goes on once by itself; if it happens again, your part is left as it was before the change.'),
      mark('If a change to a part could not be made while you were on another part, the reason is shown once, in red, under the part’s name when you open it again.'),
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
      mark('Changes you have not sent with “Update the part” are kept with the part. When you open it again, a line under Features offers them: “Take them up” puts them back as they were, “Let them go” removes them.'),
      mark('Build again uses the AI model set in Settings, or none if it is off. If it costs money, its name is shown before you press. To use another one this once, choose “Build again with another model”.'),
      mark('While a part is open in Studio, ask for the change there.'),
    ],
  },
  {
    id: 'studio',
    title: mark('Studio: every tool by hand'),
    text: [
      mark('Studio opens a finished part in a window of its own, with the engine’s tools in a ribbon along the top: press Studio under Edit (Engineer), or “Edit in Studio…” under ⋯. Ctrl + K finds a tool by its name. A tool opens as a box over the view: fill it in, with Pick for a face, an edge or a place in the view, look at it with Preview where there is one, then OK or Cancel. On the left, Objects are shown or hidden by their ticks; History lists the features in order: double-click one to change it, or roll back to it from its menu. Under Sketch, a sketch is drawn and changed in the same editor as the main window’s: “Edit the sketch”, “New sketch” on a plane or a flat face, or “Sketch from the scan’s cut”, which cuts the scan at a plane and fits lines and arcs to the cut. The foot says the fit against the scan after each change. “Update the part” keeps the result as a new version, “Back to as opened” undoes it all, “Discard” closes and keeps nothing. While a part is open there the engine is held for it, and nothing else is built. Changes left unkept in a window that was closed are offered the next time.'),
      mark('With Extrude, Revolve or Round open, drag the blue handle in the view to set its size, holding Alt for fine steps; the part is built when you let go. A spring’s length is dragged too, but press Preview to see it built: that can take a minute or more. Press Enter with no tool open to use the last tool again, and OK while still picking: what you have picked is used. If Studio is closed while you edit a sketch, what you drew is kept: open the part in Studio again and choose “Pick up where it stopped”. To model a scan yourself, tick “Model it by hand” under More details in New scan; when the scan is ready, press Open in Studio, draw the part, then press Update the part.'),
      mark('While a part is open in Studio, update it or discard its changes there before you build it again.'),
      mark('In a row of tools, the left and right arrow keys go from one to the next, Home and End to the first and last.'),
      mark('When you sketch from the scan’s cut on a plane fitted to the scan, the scan is cut 0.25 mm to the side the arrow points to. Press Other side if that is the wrong one.'),
      mark('“Ask for a change” at the top of Studio takes a change in your own words, for the AI model set up in Settings or for your own AI agent: each thing it does shows as a step with the fit after it, Stop keeps what is done so far, and nothing is kept until you press “Update the part”.'),
      mark('A sketch that is shown can be picked by clicking one of its lines.'),
      mark('The row of small pictures at the foot of the view says what a click takes: scan points, regions, elements, sketches, faces, edges, corners, bodies. Press one to let that kind through or not, or Alt and its number; Shift + click takes that kind alone. Ctrl + click picks one more. Shift and a drag draw a window: to the right it takes what lies in it, to the left what it touches too. Click a second time in the same place, or hold the button, to choose from all that lies under the pointer, such as a region under the part. With an edge picked, “Tangent chain” and “Loop” pick the edges that go with it.'),
      mark('“Fit as meant” on the Reference tab takes faces of the scan and offers what they nearly keep together, such as one size, one axis or a bolt circle, and the round and standard numbers near theirs. What is ticked is what the scan cannot tell from exact; click a number to take it, or type your own. The box says before OK if the scan speaks against it.'),
      mark('“Accuracy” at the foot of the window opens a panel down the right: how much of the scan lies within the tolerance, a histogram, and the scan in its colours over the part. It follows as you drag an extrude, a revolve or a round. Drag the two marks on its colour bar to change the tolerance and where the colours end; that changes the panel alone, not the part’s own tolerance.'),
      mark('“Shape” on the Inspect tab looks at the part itself, whatever the scan says: how it bends, stripes and a room mirrored in it, how its faces meet at each edge, what a mould would catch on, and how thick its walls are. Point at a place to have its number; click a listed place to turn there.'),
      mark('In Shell and Thicken, “Read the wall off the scan” finds how thick the scanned part is where both its skins were scanned, with the round value next to it to press.'),
      mark('If a sketch has several closed outlines, Extrude and Revolve list them when you press OK: click the ones to use, then OK again.'),
      mark('In Studio, F1 opens this guide, and the window’s own menu (Alt) has Search tools, Keys and Update the part.'),
      mark('If a size or a number of copies looks like a slip, Studio says so at the field; press “Use it anyway” if you mean it.'),
      mark('In Studio, a brown pin in Review marks where the scan ends and the part was carried on: it is not a fault.'),
      mark('Automatic surface takes minutes, and says how many before it starts. Stop ends it within seconds and the part stays as it was; where the engine has to be started afresh for it, which takes some seconds more, the steps before can no longer be undone.'),
    ],
  },
  {
    id: 'hints',
    title: mark('Telling the app what the scan cannot'),
    text: [
      mark('Hints, in the 3D view: a feature said in words ("a Ø8 bore, through"), an area to ignore, a plane the part is symmetric about. Prepare keeps only the scan inside a box, leaves out what you brush or lasso over (putty, a clamp), and smooths it. Both are used by the next build.'),
      mark('Axes (Engineer) is for a part that lies the wrong way round: choose which side is up and what its long side lies along, see the view turn to show it, then press “Build again with these axes”.'),
      mark('If the scan lies a few degrees askew, press “Pick the face that lies flat” and click a flat face of the scan; if needed, “Pick the front face” and click one that stands up. The view shows the part turned, and nothing is built until you press “Build again with these axes”.'),
    ],
  },
  {
    id: 'units',
    title: mark('Size and units'),
    text: [
      mark('A file that does not say its units is read in millimetres; a part under 8 mm is offered in inches. To correct the size from the real part, measure a length in Measure, type what calipers read, and build again: the scan is scaled to it.'),
      mark('The bar in the view’s corner shows how long a length is where the view turns about; what is nearer looks a little larger. For a view like a drawing’s, tick Flat view under Show (Engineer): there the bar is true everywhere.'),
      mark('With Measure open, choose a distance, an angle or a radius and click two or three points on the part or on the scan’s points: each reading is listed, and its cross takes it away.'),
      mark('To work in inches, open Settings and set Sizes in to inches. A Ø6.35 mm hole then reads 0.2500, and what you type is taken in inches. The STEP and STL stay in millimetres.'),
    ],
  },
  {
    id: 'cad',
    title: mark('Into your CAD program'),
    text: [
      mark('The Save button at the top saves the part in the file it was built for, a STEP as a rule, and “More files” beside it has all the others.'),
      mark('The STEP opens anywhere. The FreeCAD macro, the Fusion script and the SOLIDWORKS macro build the part again with its history and parameters. What FreeCAD and Fusion cannot build comes in as the body it made, at its place in the history, and the steps after it are built on that; the SOLIDWORKS macro names it, and the STEP holds it. Scan faces (Engineer) shows the flat and round faces the app read off the scan.'),
      mark('With Scan faces open, the scan’s points are coloured by the face each lies on and the faces are listed with their sizes: the words beside one cut the part there, make the hole or the boss, or start a sketch on a flat one.'),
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
      mark('Claude Code, Claude Desktop or another MCP client can model parts on your own subscription. Settings → AI model finds the ones on this computer, with a Connect button for each. Tick "Model new scans with an AI app you already have" there, or "Model it with your own AI agent" for one scan: the part’s page then opens the agent, or gives you the words to paste to it.'),
      mark('In Studio, “Ask for a change” has “Let your own AI agent do it”: say yes, then tell your agent “Take up the job waiting in Scan2CAD Local.” You see each step it makes, Stop takes the part back at any moment, and it has 10 minutes to begin.'),
    ],
  },
  {
    id: 'private',
    title: mark('What stays on this computer'),
    text: [
      mark('The scans, the parts and the engine stay here. An AI model in the cloud reads measurements, pictures of the part and the file names (Settings can hide the names). The built-in route sends nothing anywhere; your own agent reads what it asks for, in its own app, on your account.'),
    ],
  },
  {
    id: 'ribbon',
    title: mark('Studio’s ribbon, tab by tab'),
    text: [
      mark('Main holds the tools used most, in the order of the work; each is under its own tab too.'),
      mark('Scan reads the scan and changes nothing on the part: fill in what the box asks for, press Run (OK for Thickness), and the answer stands in the box.'),
      mark('Regions cuts the scan into its faces, each in a colour of its own: the slider goes from coarse to fine, and a click on a region picks it. Where a region is wrong, select on the scan with Flood, Brush or another tool of the tab, and make a region of the selection, or add it to the one picked or take it from it; Split, Merge and “Set its kind” put the rest right. With nothing selected, Split takes a line dragged across the region instead.'),
      mark('Mesh mends the scan itself: select a place with Flood, Brush or another tool of the tab, then smooth it, take it off, delete it or sharpen an edge of it; Fill holes, Remesh evenly, Reduce, Cut and the rest take the whole scan. With the Smooth brush you paint, and each stroke is smoothed as you let go. The tools read the edited mesh from then on, and a sketch fitted again follows it.'),
      mark('The scan as opened is always kept, and is what the report and the inspection PDF measure against. While the mesh is edited, the Mesh tab and the Accuracy panel say which of the two the part is measured against here, with a switch. Each edit is one step to undo, and “Take back every edit” brings back the scan as it was.'),
      mark('Reference lays planes, cylinders, points and the like on the scan, to build from and to measure between: with a Fit tool open, click the scan where the box says, press OK, and what was fitted stands under Objects. Line, Construct and Dimension start from what is fitted already.'),
      mark('Sketch is for the outlines that solids are made from: “New sketch” wants a plane or a flat face, “Sketch from the scan’s cut” a plane to cut the scan at and lines fitted to the cut, and “Edit the sketch” a sketch that is there. Done in the editor keeps what you drew.'),
      mark('Solid makes material, or cuts it away where Operation says so: have ready what it starts from, a sketch for Extrude and Revolve, a face for Hole, a body for Pattern and Mirror, look at it with Preview, and keep it with OK. What is kept stands in History.'),
      mark('Screw hole, on the same tab, has the sizes of each screw: choose plain, counterbored, countersunk or tapped, then click the part where it goes, or press “Find them on the scan” and every hole the scan has is listed with its head, to be made with OK. Thin wall pulls a wall up from the lines of a sketch, a distance high or until it meets the part, and follows them when they are changed; Rib fills an open line down to the part in the sketch’s own plane. “Read it off the scan” in either gives the thickness and the draft the scan has at the line.'),
      mark('Variants makes one part in several sizes. Give the sizes that differ a name under Parameters in Objects and use it in the part; then each variant is a column of the table, and “Make the files” saves each under its own name. The part itself stays as it is.'),
      mark('Modify changes the body that is there: pick its edges for Round and Chamfer, or in Round a whole face or two sets of faces that meet, its faces for Shell, where some can have a wall of their own, “Move a face” and “Delete a face”, or the body itself, give the size, and press OK. Cancel takes a preview back.'),
      mark('“Replace a face”, on the same tab, makes a flat face the surface fitted to the scan there: fit it first with “Fit a surface”, then click the face. “Split a face” parts a face along a sketch, a surface or a plane, and each half can be moved or given draft alone.'),
      mark('Surface is for shapes no sketch describes: “Freeform body” wants a place on the scan and where the body ends, “Fit a surface” one or more regions of the scan, Extract something fitted under Reference, and “Automatic surface” covers the whole scan by itself, by the part’s edges or evenly over a freeform shape, and lists what it went past, made up or folded. With “Draw a patch network” you click curves along the scan: each region they close is filled at once, and Drag, C, the wheel and Delete change what is drawn. OK builds it, which can take minutes. Surfaces that are no solid yet are picked in the view: click one, with Ctrl several, or draw a window over them with Shift held, and “Cut and sew” makes one solid of them where they close.'),
      mark('Inspect checks the part and changes nothing on it: press Run, and the answer stands in the box. Two are not like the rest: “Fit a feature again” changes a number of the part to what the scan has, and Cutaway cuts only the view open.'),
      mark('In Objects, a row’s menu has “How it looks”, a colour, a see-through slider and for the scan and a body the way it is drawn, and “This alone”, which hides all else until “All back”. Under the view, “Two views” puts the scan beside the part: they turn as one, and Objects goes by the one you pressed last. Views keeps what is shown under a name. The window comes back as you left it with the part.'),
      mark('“On a CAD part or scan”, under Scan, takes a STEP file or another scan as a reference: something to model against, no part of what you build. The scan is laid on it by best fit, by three or more places clicked on the scan and then on the reference, or by three of its faces as datums. Where you have modelled already, the reference moves to the scan instead. Compare reads the scan, or the part, against it and shows it in colours. Undo takes any of it back, and the reference is kept with the part. It has a row of its own in Objects.'),
      mark('Measure takes any two things you click: a face, an edge, a corner, a fitted element, or a point of the scan. The box says the distance and the angle on the part and on the scan side by side. “Pin it” keeps the reading as a tag in the view and under Objects: it follows the part and is in the inspection report.'),
    ],
  },
]

/** The topic and the sentence each tool's "?" opens: [topic, how the sentence begins (English), or nothing for the whole topic]. */
export const TOOL_HELP = {
  // The main window's tools, by their data-tool.
  measure: ['units', 'With Measure open'],
  deviation: ['match', 'The deviation colours'],
  named: ['named', 'Points and faces (Engineer) measures'],
  section: ['match', 'Section (Engineer) draws'],
  cutaway: ['match', 'To look inside'],
  faces: ['faces'],
  feature: ['changing', 'Add a round'],
  sketch: ['sketch'],
  axes: ['hints', 'Axes (Engineer) is'],
  hints: ['hints', 'Hints, in the 3D view'],
  prepare: ['hints', 'Prepare keeps'],
  regions: ['cad', 'With Scan faces open'],
  // The cleanup's, by their data-cl-tool.
  'clean-orbit': ['selecting', 'Turn is for looking'],
  'clean-rect': ['selecting', 'The tools stand'],
  'clean-lasso': ['selecting', 'The tools stand'],
  'clean-piece': ['selecting', 'The tools stand'],
  'clean-line': ['selecting', 'The tools stand'],
  'clean-polygon': ['selecting', 'The tools stand'],
  'clean-brush': ['selecting', 'The tools stand'],
  'clean-item': ['selecting', 'The tools stand'],
  'clean-alike': ['selecting', 'Alike (Engineer) selects'],
  'clean-plane': ['selecting', 'Plane stands'],
  'clean-plane3': ['selecting', 'Plane stands'],
  'clean-measure': ['selecting', 'Measure takes'],
  'clean-msmooth': ['selecting', 'Smooth evens out'],
  'clean-bridge': ['selecting', 'Bridge (Engineer) divides'],
  'clean-dot': ['cleaning', 'Add a dot (Engineer)'],
  'clean-base3': ['cleaning', 'Pick the base (Engineer)'],
  'clean-axes': ['cleaning', 'Set the axes (Engineer)'],
  'clean-mark3': ['selecting', 'Plane stands'],
  'clean-pairs': ['meshing', 'Several scans are aligned'],
  // Studio's boxes (studioHelp): by the ribbon's tabs, and one of none.
  studio: ['studio', 'A tool opens as a box'],
  'studio-scan': ['ribbon', 'Scan reads the scan'],
  'studio-regions': ['ribbon', 'Regions cuts the scan'],
  'studio-mesh': ['ribbon', 'Mesh mends the scan'],
  'studio-reference': ['ribbon', 'Reference lays'],
  'studio-sketch': ['ribbon', 'Sketch is for the outlines'],
  'studio-solid': ['ribbon', 'Solid makes material'],
  'studio-modify': ['ribbon', 'Modify changes the body'],
  'studio-surface': ['ribbon', 'Surface is for shapes'],
  'studio-inspect': ['ribbon', 'Inspect checks the part'],
}

/** Which of those a box in Studio opens: by the tab its tool has in the ribbon (studio/commands.js); none for a tool of All tools. */
export const studioHelp = (tab = '') => (TOOL_HELP[`studio-${tab}`] ? `studio-${tab}` : 'studio')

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
