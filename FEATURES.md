<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: features

What the app does now, and the to-do list, in order of priority. "Engine" means
the work is in Banana Scan (its own repository), "app" means it is here.

## Built

### Scans in
- **New scan** opens one window with the files, what each is taken for, what
  they are for and the details that help; a scan dropped anywhere opens it
  too, or goes straight in where that is ticked. Or save into the **Inbox** folder
  (`Documents/Scan2CAD/Inbox`) for hands-off processing. Point Revo Scan's
  export folder there.
- **Open from the file manager:** "Open with → Scan2CAD Local" on an STL,
  PLY, OBJ, 3MF or point cloud (Windows; Linux through the desktop file),
  never made the files' default. The scan becomes a job at once and the
  window shows it; with the app open, it goes to that window.
- **Command line:** `scan2cad <scans, folders, patterns> --out <folder>` for
  a batch overnight: through the app as it is set up (its model, its keys),
  each part's files copied to `<folder>/<scan name>/`, one line per scan, an
  exit code for scripts. The app running is used; when it is not, it is
  started without a window and closed again after.
- Meshes: **STL, PLY, OBJ** (with its MTL and textures), **3MF**.
- Point clouds: PLY without faces, **ASC, XYZ, PTS, TXT, PCD, PTX, LAS,
  LAZ, E57**, with nothing to install; their colour and intensity kept where the
  file has them. Normals come from the file or are estimated. The cloud is wrapped into one
  closed skin at the narrowest gap that holds, and the bridged area is
  reported. A cloud with a side never scanned (the end a part stood on),
  which no wrap can close, is closed here by its normals — inside where the
  points' winding number says so — across that side, and the area drawn
  where there were no points is reported as inferred.
- Per scan: a description (material, process, known sizes, what the scanner
  missed) and a tolerance, taken over the defaults.
- **A part scanned in pieces** (its top, then turned over for its
  underside): tick "These scans are one part, scanned in pieces" and drop the
  files together, or `scan2cad --pieces`. One job: the largest piece is
  opened, each other placed on it where the two share surface (by shape, or
  where its file put it) and merged, less what only scans it again, before
  anything is measured (`server/src/pieces.js`, Banana Scan's Merge scans).
  A piece that cannot be placed is left out and said so in the scan check.
- **Clean the scan** (CLEANUP.md; phase 0 built): "What is it for?" →
  Cleaning the scan, no CAD.
  - The scans are read at full density and nothing is modelled.
  - A workspace of its own: select (rectangle, lasso, polygon; seen only or
    through) and delete or keep only, applied by the service to every point.
  - Colour by its colour, height, scan, spacing or roughness; a cutting plane
    with a gizmo; two scans side by side to pick pairs.
  - Every step in a list to switch off, move, take out, undo, and keep by
    name. The result is `{name}_clean.ply`.
  - Phase 1, the cloud fixed:
    - Tidy it up in one click.
    - Stray points, loose pieces, the base, overlapping layers, smoothing and
      simplify, each a step with its numbers.
    - Marker dots found by shape, colour or the hole a removal left, kept or
      left one by one, and filled.
    - The pieces coloured and listed. Brush, piece, grow and shrink.
  - Phase 2, the mesh:
    - Made closed or open, quick or fine, on the engine.
    - Mended by its own steps: fill holes (tangent), bridge, smooth by
      brush, simplify, small pieces, Mesh Doctor's repair, cut, mirror,
      flip.
    - Saved as STL, 3MF, OBJ, PLY or GLB, the cloud as PLY, XYZ, ASC, PTS
      or PCD.
    - Model this part: a new part for CAD from the cleaned scan.
  - Phase 3, several scans:
    - Aligned automatically by their shape, by three points, by marker dots,
      or by hand; each shown first and kept only when asked.
    - A symmetric part, or a fit that passes through the other scan, is
      refused rather than guessed.
    - Merged where they overlap, the better-seen kept; the gap between the
      scans shown in colour.
  - Phase 4, the AI model's help:
    - Which is the part, from pictures and the rules' table; Simple takes
      what both are sure of, and asks about the rest.
    - Ask in words, a second look at doubtful places, an assistant that
      cleans step by step; your own agent's `scan2cad_clean`.
    - Off by one switch; the page says where the pictures go.
  - Phase 5, ease of use:
    - Cleanup presets (Draft, Standard, Fine detail, your own per scanner).
    - Many at once: "Clean it with" in New scan, the inbox's Clean folder,
      `scan2cad --clean`.
    - The guide's topics and the cleanup's keys in Help › Keyboard.
    - Scan to CAD and Clean a scan as two modes in New scan, not a
      choice in a list.
  - The plan's gaps: walls and background, simplify to a count, dots by
    intensity, too noisy said, smoothing a selection, scale, the part's
    axes; detail and triangle size, holes told apart and coloured, a mesh
    kept as scanned, simplify's cost shown; E57 out, the report as JSON
    and PDF; picks dragged and snapped; before and after.
  - Clean the scan before modelling, a setting: the table, doubled layers
    and a cloud's specks taken from a scan for CAD before the run models
    it. A raw capture (a table, marker blocks or a clamp in it, several
    scans, or fused from its scanner's frames) takes the whole one click
    first, in the same job; the part says what was taken, opens that cleanup
    to change it, and waits where the cleanup is unsure, until each place is
    answered there or it is gone on with as it is (K80, K81).
  - Selecting on a mesh of millions of triangles off the page's thread: a
    worker finds the triangles, the brush's ray goes through a tree
    (`server/public/mesh/meshselect.js` and its worker; STUDIO.md W42).
  - Hand tools as in Revo Scan (STUDIO.md, phase 1; `server/public/clean/`):
    - One strip at the view's foot; the view turns and moves under every
      tool. A shape adds, Ctrl + Shift or Alt takes away, only what is shown
      is taken.
    - Clip, and a cutting plane set by three clicks, by the selection, by
      markers or square to an axis; what it hides selected or deleted.
    - A mesh's triangles selected and deleted by the same tools
      (`server/src/cloud/triangles.js`), the hole filled or left; the mesh cut
      at the plane.
    - The panel in stages: Tidy, Align, Mesh, Files.
  - Marker blocks round the part found by their shape (small, faceted, a
    set of them; joined by a mat or not) and taken, the part kept even
    where a chain of blocks outnumbers it.

### Processing
- Check (`scan_qa`, `mesh_inspect`), repair (specks, small holes), alignment
  (`align_auto`), reduction.
- **A bore's open end left open:** where the face a through hole ends in
  was not scanned (the underside a part stood on), the hole's rim is a small
  hole of its own. It is told by the scan round it — the bore's wall — and
  left open, not capped; the other small holes are filled.
- **Marker dots removed:** Revopoint's 6 mm tracking dots, and the 3 mm aftermarket ones used on small parts, both in the same run.
  - Each is found as a flat disc 0.03–0.35 mm proud of a face, measured against a smooth surface fitted round it, so it works on curved faces too.
  - It's cut out and filled by continuing the surface, and listed in the report as *omitted*, with its position.
  - A dot cut by an edge is left alone rather than risk taking a feature.
  - On by default (Settings → Pipeline).
- **Scanning spray offset:** for a sprayed part, "More details" takes the coat's thickness (0.2 mm at most). The whole scan is shrunk by it before measuring, and the report says so.
- **Check the axes** (like QuickSurface's Quick Align):
  - The 3D view shows the part's axes (X red, Y green, Z blue). Choose which way is up and which way the long side runs; the view turns to preview it.
  - **Run again with these axes** rebuilds the part in that pose, and a choice made on an already-turned part adds to the earlier turn.
  - With "Let me check the axes before modelling" in "More details", a job stops after alignment, before any AI is used, and waits for **Model with these axes**. Other jobs run meanwhile.
- **Units, mm or inch:**
  - A file is read in the units you choose in "More details", else the units its header names, else millimetres.
  - A 3MF scales itself by its declared unit.
  - A part under 8 mm across with no unit stated is never rescaled by itself. The results say how big it would be in inches and offer **Run again in inches**.
  - The report states the units and where they came from.
- **AI modelling:** a model of your choice drives Banana Scan feature by
  feature, reading its guides, measuring the scan and checking each step.
  - It **predicts what the scanner missed** (bores, undersides, dark or shiny
    spots, broken pieces) from symmetry, repeats and standard sizes, and
    marks those regions *inferred*.
  - It runs at most 70 turns, and is warned to wrap up as the limit nears.
    The verdict pass sends it back once when the target is reached but the
    verdict is still open.
  - An optional **second opinion** model reviews the part against the
    deviation map and suggests corrections.
- **Built-in route** (no AI): mid-section profiles on three axes, extruded,
  and for a turned part half its profile revolved about its axis; joined or
  intersected, the best kept, with rounds read off the scan. A section left
  open by a side the scanner did not see is closed along the scan, and the
  round holes the scan shows in any direction are drilled as deep as it
  shows them.
- **Honest outcome:** done, target reached or not done, with the score
  (share within ±T), the target and every open place. Nothing is rounded up.

### When the app stops mid-run
- **Picked up after a crash or restart:** a run keeps a checkpoint while
  it models — the prepared scan and, every 4 turns, the AI model's work so
  far. A run the app's stopping cut short reads **cut short** on the next
  start and opens first: **Pick up where it stopped** loads the checkpoint
  and the model carries on, told so, the turns and money already spent
  counted against its limits; **Start again** runs it from the scan. A
  change to a finished part cut short is kept in its words: **Make the
  change again**.

### Results
- **STEP** (verified by reading it back), a printable **STL** checked
  independently (watertight, volume), the `.bananascan` project and a
  **report**.
- Pictures: the part from six sides with the scan hidden, the part on the
  scan, and the deviation map.
- **Keep the scanner's coordinates:** the STEP, STL and 3MF where the part
  sat in the scan, as Revo Scan wrote it, so parts of an assembly scanned
  together line up — per scan ("More details"), as a default
  in Settings, or `scan2cad --scanner-coordinates`. The part is moved there
  for the exports alone; the review, the pictures and the 3D view stay in
  the axes it was squared to.
- **Sections with a DXF:** the part cut across X, Y and Z at a quarter,
  half and three quarters of its way: its exact outline (lines, arcs,
  circles) over the scan cut at the same plane, each scan point coloured by
  its distance from the outline (red outside, blue inside, green within
  ±T). On the results page, plane and level chosen, with a DXF of each to
  sketch on in CAD — drawn as seen from above, the front and the side, in
  the part's own coordinates. The three through the middle are in the
  inspection report.
- **Inspection report as a PDF** (`<part>_inspection.pdf`): the verdict and
  its numbers, the colour map with each place over tolerance numbered and
  listed (material missing or extra, how deep, where, the face it is on),
  its scale, the sizes read against standards, where the part comes from
  (measured or inferred, by feature), what was inferred and chosen, the
  scan's warnings, and the part pictured. Printed by the app's own page
  (or Chrome, for the service alone); kept as HTML where nothing can print.
- **No doubled-skin alarm on a thread or ribs:** two faces with any
  surface between them are two faces of the part, not two passes.
- **3D view:** turn, zoom and fit, with the part and the scan's points.
  - **A view cube** in its corner, at both levels, on the cleanup page and in
    Studio (`server/public/viewcube.js`), and **a cutaway** across X, Y or Z,
    or on a face clicked, to look inside (`server/public/tools/cutaway.js`):
    the cut face filled and hatched, the scan's own cut a line on it, a
    handle in the view to drag it, each part's cut kept while the app runs
    (`server/public/cutlayer.js`, `cutmath.js`).
  - **A scale bar** in every main 3D view and **the part's size** beside its
    name (`server/public/scalebar.js`); **a flat view** without perspective
    under Show and in Studio, one setting for both (`flatview.js`).
  - **A right-click menu** in every view and on a part in the list: measure
    from that place, a hint, a question, copy the point, fit, the six views
    (`server/public/viewmenu.js`, `popmenu.js`, `app/viewmenus.js`).
  - **Mouse as the CAD program you know,** each with that program's own
    defaults; the choice is remembered, and the left button picks in all:
    - Scan2CAD (the app's own): middle turns, right or Ctrl + middle pans,
      the wheel zooms.
    - Fusion: middle pans, Shift + middle turns, Ctrl + Shift + middle
      zooms, the wheel zooms at the pointer, a double-click of the wheel fits.
    - SolidWorks: middle turns, Ctrl + middle pans, Shift + middle zooms, the
      wheel zooms at the pointer (rolled away from you, out), a double-click
      of the wheel fits; Ctrl + 1–7 the standard views, Z / Shift + Z zoom,
      the arrows turn 15° (Shift 90°) and Ctrl + arrows pan.
    - FreeCAD (its default "CAD" navigation): middle pans, middle + left
      (or right) held together turns, the wheel zooms at the pointer.
  - **View keys in every style:** 0 iso, 1 front, 2 top, 3 right, 4 rear,
    5 bottom, 6 left (FreeCAD's); F fits (FreeCAD's V, F too).
- **Live deviation colour map:**
  - The part is coloured by its distance from the scan: green within
    tolerance, warm where the part is too small, cool where it is too big,
    grey where no scan was near (inferred or unscanned).
  - Tolerance and range can be set, with a legend to scale.
  - The shares within tolerance are Banana Scan's own readings.
  - Click the part to read the deviation at a point; the scan's points take
    the same colours.
- **Standard sizes in the report:** each hole and peg (at least three-quarters
  round), its diameter as built and as the scan has it, beside the nearest
  standard: ISO and ANSI clearance holes and tap drills, socket-head
  counterbores, radial bearing seats and shafts, thread diameters, round
  millimetres. Snapped or not, and why: a standard counts only within ±T of
  the scan, every snap is listed, and a snap further off the scan than T says
  "check it". Sizes just as near are named beside it (a Ø22 bore: M20
  clearance or a 608 bearing seat).
- **Scan check warnings** before modelling, at the top of the job and in the
  report: two layers of scan facing the same way a fraction of a millimetre
  apart (passes not aligned, or the part moved), faces that should be
  parallel leaning apart (tracking drift, or a taper), a large face bowed
  (tracking warp, or a warped part) — each weighed against the run's
  tolerance.
- **Look first:** a scan from New scan or a drop is shown before anything
  runs, read from its file with no engine and no AI model.
  - The 3D view shows it as its file has it (a mesh over 400,000 triangles
    thinned for drawing only), with its size, its count and the units it is
    read in. A part under 8 mm with no units stated offers **Read it as
    inches**.
  - A panel over it holds what it is to be: what it is for, the units, a
    tolerance, what it is, the axes check; for a cleanup, the preset.
  - **Measure**, **Prepare** and **Hints** work on it: a box to keep, the
    brush and the lasso for what is not the part, smoothing, holes to fill,
    features named, areas to ignore, a symmetry plane, caliper readings.
  - One button keeps all of it and starts the run. Several scans dropped
    together wait in the list, with **Start all**.
  - A box drawn here is cut in the file's own axes, before the scan is
    aligned.
  - Off under Settings → Pipeline. Scans from the inbox, the command line
    and your own AI agent start at once.
- **Prepare the scan** in the 3D view, before a scan runs, while a job waits
  for its axes or on a finished part: keep only what lies inside a box (a
  turntable, putty or the table cut away; the box drawn as it is set, each
  side dragged by a dot on it or typed), smooth the scatter lightly or
  more (sharp edges kept), fill holes up to a size. **Apply and show** runs
  to the axes check again in seconds, with no model, to show the result. The
  box stays on the same stretch of scan in other axes or units; what it cuts
  away is listed as omitted. A brush and a lasso mark what is not the part
  (putty, a clamp, a second part) to leave out, only what is seen or through
  the part, with taking back, undo and the share marked; kept with the part,
  and gone before it is aligned, modelled and measured.
- **Measure in the 3D view:** a distance (two points, with its X, Y and Z
  parts), an angle (three points, at the middle one), or a radius and Ø
  (three points on a rim), clicked on the part or the scan's points, drawn
  with their values and listed with the Measure tool.
- **Spend limit per run** ($5 by default, Settings → AI model): the model is
  told to wrap up at 80 % and stopped at the limit, the part left as it
  stood; it applies where the cost of a call is known (OpenRouter says it,
  Anthropic's models are priced from its list prices in `llm.js`, a model on
  this computer costs nothing), and the run says when it cannot.
- **Ready to print:** a 3MF beside the STL (millimetres, said in the file),
  threads in both made 0.15 mm looser so they print and screw in (Settings;
  the STEP keeps them nominal), and **Open in OrcaSlicer / Bambu Studio /
  PrusaSlicer / Cura** on the results page for the slicers installed.
- **Broken parts:** say so in the details, and the AI model finds the break
  and rebuilds the part across it — mirroring the surviving side where the
  part is symmetric, so its detail comes back. Either the whole part, or
  only the **replacement piece**: cut at the break and set back from it by a
  fit clearance (0.2 mm by default), to print and fit against the broken
  part. The piece is the STEP and STL; the whole part is beside it
  (`_whole`), and is what is scored against the scan. The 3D view shows the
  piece in orange on the whole part. Without an AI model, the built-in
  route rebuilds a broken part whole where it is the mirror of itself across
  a plane through one of its bores or bosses, or the scan's own symmetry
  plane: the side that did not break mirrored back, kept where the mirror
  matches what the scan shows of the broken side. The replacement piece
  still needs an AI model.
- **Where each face comes from:** every face of the part measured (at least
  80 % of it within ±T of the scan), partial, or inferred (under 20 % with
  any scan near), read from the part-side deviation readings and the faces
  they lie on. Each feature in the Features list carries its share; the
  report has a table by feature, with what was omitted from the scan.
- **What the model assumed**, on the results page:
  - the regions it inferred, with its evidence, numbered in the 3D view
    where it said they are; **Inferred** shades the part amber where no scan
    is near it;
  - its choices that could fairly go the other way ("the Ø6 bore runs
    through" or "blind, 12 mm deep"), each a button that has the AI model
    rebuild the part that way, and back; the report lists them;
  - its other decisions.
- **Hints on the scan:** click the scan or the part in the 3D view to say
  what the scan cannot.
  - A feature, in words ("a Ø8 bore, through"), at that spot.
  - An area to ignore (putty, a clamp, the turntable), with its radius: cut
    out of the scan before anything else, and listed as omitted.
  - A plane the part is mirror-symmetric about, square to X, Y or Z.
  - The AI model takes them as facts, over what the scan seems to show; the
    built-in route uses the areas to ignore, and says the rest need a model.
  - Place them while a job waits for its axes, or on a finished part and
    **Run again with the hints**. They stay on the same spot of the scan in
    other axes or units. The report lists each and how it was taken.
- **Editable feature tree:**
  - Every feature in order with its number (extrude depth, fillet radius,
    hole diameter …), the sketches' dimensions and the model's parameters.
  - Change them and rebuild: measured and exported again.
  - Parts made by the built-in route (no AI model) have numbers to change
    too: every line, arc and circle of their profiles dimensioned as
    measured (to 0.01 mm), and parameters `len_x`, `len_y`, `len_z` and
    `r_round…` driving the extrudes' lengths and the rounds' radii.
  - A change that cannot be built leaves the part as it was.
  - **Back to the part as built** returns to the original.
  - The report lists every change made by hand.
- **Instructions after a run:** say what to change ("make the two mounting holes Ø8 mm", "add a 1 mm fillet on the top edges").
  - The AI model opens the part's project and makes that change, and only that, with the fewest edits. It checks the solid and reviews it against the scan, and the part is exported again.
  - The person's words outrank the scan.
  - A change the model cannot make leaves the part as it was, saying why.
  - The history and the report record the words, the change, the model and its turns. **Back to the part as built** undoes it.

- **Point at the part** (Ask for a change): a click writes the place into the request, and the AI model finds what is there.
- **Faces, under Edit** (Engineer, the 3D view): faces of the finished part's STEP picked by a click, deleted, or combined into one smooth face (`server/src/facecurve.js`), tried live and kept with "Update the part" (`server/src/faceedits.js`, `server/src/stepfaces.js`, `server/public/tools/faces.js`). The view opens on the STEP's faces in both levels.
- **A feature and its faces, each found from the other** (Engineer): a name picked under Features lights the faces it made on the part, a face clicked finds its feature in the list; live tries too (`server/public/app/featurelink.js`). Which feature made each face is read from the engine at every run and update, kept as `made.json` and put on the STEP's faces by their kind, place and size (`server/src/makers.js`).
- **Studio** (STUDIO.md): a finished part in a window of its own (`server/public/studio.html`, `server/public/studio/`) with the engine's tools in a ribbon, every other one by search, and forms drawn from the engine's own schemas. Objects, parameters and history beside the view: features changed, suppressed, moved, deleted, rolled back; the fit said after each change; the result kept as a version. The session is the service's (`server/src/studio.js`), the engine held for it. Sketches are drawn in and changed there in the main window's own editor (`server/public/sketcher.js`, hosted by `studio/sketch-edit.js`), its steps made in the open session; "Sketch from the scan's cut" (`studio/sketch-cut.js`) cuts the scan at a plane, fits lines and arcs and opens them as a sketch.
- **Studio, more of it:** an extrude's distance, a revolve's angle and a round's radius dragged by a handle in the view, a light ghost following until the engine has built (`studio/handle.js`, `handlemath.js`); keys for the commonest tools and Enter for the last one again; all 70 tools of the ribbon run to a right answer by `server/scripts/studio-tools.mjs` (`docs/studio-tools.md`). **Model it by hand:** a scan prepared and opened in Studio with no part yet, finished by "Update the part" in the same checks, files and report as any run, no AI model asked (`server/src/byhand.js`, status `byhand`).
- **The scan under the sketch:** the sketch editor, in both windows, shows the scan itself under the sketch, its triangles or its points, all of it or what lies near the sheet, turned to look, with points taken from it (`server/public/sketchscan.js`, `sketchview.js`, route `GET /api/jobs/:id/scan-mesh`). A sketch step the engine does not answer in 20 s is given up with its steps kept (`server/src/steplimit.js`), and Studio left with a sketch open puts the later features back.
- **A part that is no good match says what to do next** in one line with one button (`server/public/nextstep.js`), and **the worst places one click each**: one list for the report, the page and Studio (`server/public/places.js`), the view turned to each and what is wrong there said in a sentence.
- **Features by hand in the main window:** suppress, delete and roll back from the Features tab, tried live and kept with "Update the part" (`app/featureacts.js`); **undo in every tool** with Ctrl + Z and Ctrl + Y, and "Forward again" after going back a version (`server/public/undostack.js`, `app/undotools.js`); **two versions or two runs in two live 3D views** that turn as one (`server/public/app/twoviews.js`, `twoparts.js`).
- **The parts' list:** as rows or as pictures, each part cut to fill its picture and a cleanup with a picture of its own; parts in groups, folded or open, and a pin (`app/partgroups.js`, `POST /api/parts/place`); a part's own number, revision, customer and note on the report, the inspection PDF and the CSV, found by the search (`server/src/partfields.js`). **About how long a run takes**, from past runs like it (`server/src/howlong.js`). **The windows open as they were left**, with the part last shown (`desktop/windowplace.cjs`).
- **Help where the tool is:** a "?" on each open tool opens the guide at a sentence about that tool, in Studio about its tab, and the guide is searched (`server/public/guidetopics.js`, `guidebox.js`); **a first look round**, three notes once for each path, again from Help (`server/public/app/tour.js`).
- **Sizes in millimetres or inches,** one choice in Settings for the whole app: every length shown and typed in the main window, Studio and the cleanup page, the report, the inspection PDF and the parts' CSV; a box takes `1/4`, `1 1/4"` or `6.35 mm` too (`server/public/lengths.js`, `lengthfield.js`). The model, the engine and the files stay in millimetres.
- **Changes not sent yet are kept** with the part and offered again when it is opened: "Take them up" or "Let them go" (`server/src/unsent.js`, `server/public/unsent.js`, `app/keptedits.js`).
- **Build again follows Settings as they are now,** never the paid model a part was once built with, and a model that costs money is named before the press (`server/public/whichmodel.js`).
- **Touch and pen:** one finger does what the tool in hand does, two move the view, three turn it, a finger held still opens the menu; "Take away" on the cleanup's strip and the pen's eraser end take from a selection without a key (`server/public/fingers.js`). Tried with made-up touch events only.
- **Contrast and screen readers:** the system's high-contrast colours are followed, every control has a name, what changes is said (`server/public/say.js`), and a row of tools is walked with the arrow keys (`toolbarkeys.js`). Not yet heard with a screen reader.
- **Ask for a change in Studio:** the part open there is changed in words by the AI model set up in Settings, or by your own AI agent over MCP; what it did stands in the history as steps to undo (`server/src/studioask.js`, `server/public/studio/ask.js`). Tried with a made-up model and a scripted agent only.
- **Studio says plainly why a tool was refused,** once and at the field it is about, the engine’s long reason behind "Read more"; a sketch with several closed outlines offers each to choose with a click, and every field has a short description (`server/public/studio/plaintext.js`, `longtext.js`, `fieldwords.js`).
- **Selecting on a large scan stays quick:** a worker finds the points, the count says "working…" meanwhile, and what an Item shows is what Delete takes; Grow and Shrink as often as you like (`server/public/clean/resized.js`).
- **Cut, copy, paste and Select all on a right-click** in every text box of the desktop app (`desktop/textmenu.cjs`).
- **An inspection’s papers speak of the CAD part,** and a job caught by a quit keeps its place in the queue.
- **A scan checked against its CAD part is shown in 3D,** coloured by the difference, and "Show me where" goes through the places.
- **The engine stopping by itself is noticed and mended:** started afresh, and the build, the change or the cleanup’s mesh goes on once from the last save (`server/src/pagewatch.js`, `afresh.js`). On macOS it is noticed only after 11 minutes.
- **The axes by picked faces:** a scan that lies a few degrees askew is stood square by the face that lies flat and one for the front; an AI agent gives directions, or asks for square.
- **A broken part made whole** has its share of the scan this side of the break beside the whole one, and the carried-on places marked, in the review, the reports and Studio.
- **Slips asked about before they are built:** very many copies, or a size far off the part’s (`server/public/copies.js`, `server/public/studio/slips.js`).
- **Studio’s own menu in the desktop app,** with Search tools, Keys and Update the part; F1 opens the guide.
- **A search of commands** (Ctrl+K), Settings in four groups with a field to find one, and Ctrl+Z back to the version before the last change.
- **Add a feature by hand** (Engineer, Feature under Edit): a round, chamfer or hole picked on the part, built, measured and exported with no AI model. **Edit in Banana Scan…**: the part opened in Banana Scan's own window, the queue held, the changes brought back as a change.
- **Into your CAD program, editable:** a FreeCAD macro and a Fusion script beside each STEP build the part again from its feature tree (sketches, extrusions, revolves, booleans, rounds, chamfers, holes, drafts, shells, mirrors, a fitted roof, parameters); what they cannot build comes in as the body it made, at its place in the tree, and the SOLIDWORKS macro names it (`server/src/cadscript.js`, `broughtin.js`).
- **The built-in route's details** (`server/src/details.js`): chamfers read off the edges left sharp, threads on round faces at the standard size they match, holes in a pattern named, and a part beyond the profiles laid out in surfaces where they close into a better solid.

### AI models
- **What the app read off the scan** goes to the AI model with its brief (extent, turned axis, levels, round holes, patterns); it can start from the built-in route's part (Settings, off by default), and a built-in part has **Improve with an AI model**.
- **Your own AI agent over MCP** models in the app's place, or uses the app as it is: build, change in words, read and set numbers, read the report (`server/bin/scan2cad-mcp.mjs`).
- Cloud: OpenRouter, Anthropic, OpenAI, Google Gemini, DeepSeek, xAI,
  Mistral, Groq, or any OpenAI-compatible URL. Frontier models are marked in
  the list.
- **API keys in the system's secure store**: encrypted by Windows (DPAPI),
  the macOS Keychain or the Linux keyring, readable only by your account on
  this computer. Keys saved in plain text before are moved over on the first
  start. Settings says where each key is kept; where there is no secure store
  (Linux without a keyring), it says the key is plain text.
- On this computer: a built-in runner (llama.cpp, Vulkan: NVIDIA, AMD,
  Intel). It also works with Ollama and LM Studio, and reuses models already
  downloaded in LM Studio.
- Model downloads from Hugging Face, checked against their SHA-256, that
  resume where they stopped.
- **Run models on GPU, CPU or Auto:**
  - The app reads the GPU memory, the RAM's size, type and speed, and the
    cores. The RAM's speed: from its modules on Windows (WMI), on Linux
    (dmidecode, where it may run) and on an Intel Mac (system_profiler);
    on Apple silicon from the chip's stated bandwidth; elsewhere measured
    in about a second (on WSL: 59.7 GB/s for modules rated 57.6), never
    just assumed.
  - It estimates each model's speed and the minutes a typical part takes.
  - It picks the best model that does a part in about 30 minutes, run the
    faster way. A larger mixture-of-experts model goes to the CPU when the
    RAM allows.
  - **A mixture of experts too large for the GPU** keeps every layer there
    and moves just enough layers' experts to RAM (llama-server
    `--n-cpu-moe`): each word reads only the few experts it is routed to
    from RAM, the attention and the cache stay on the GPU. The experts'
    bytes are read from the model file's tensors. Measured on an RTX 5070 Ti
    with 64 GB of DDR4-3600: Qwen3 30B A3B writes 24.3 tokens a second this
    way against 16.8 with whole layers spilled; gpt-oss 120B is planned at
    about 10.5, 29 minutes a part. Planning uses the free GPU memory at the
    moment it starts, and estimates from those measurements.
  - It says why it chose what it did.
- **Context sized to the GPU**, and smaller when other programs hold GPU
  memory.

### Install and setup
- Self-contained installers: Windows (NSIS), Linux (AppImage, .deb). They
  carry Chromium, Node, the engine and the runner.
- **AI model setup during installation** (Windows), or on first start
  (Linux, silent installs):
  - Choose this computer, a cloud provider, or not now.
  - The local runner and whether the GPU's driver lets it use the GPU. When
    it does not, a link to the driver, and models run on the CPU until then.
  - GPU, CPU or Auto, and the model: downloaded, checked and put in use.
  - Or the cloud provider, its key and the model. The key is checked with
    the provider before it is kept, so a mistyped one never replaces a
    working one, and the frontier models are suggested first.
  - All of it changeable later in Settings → AI model (**Run the setup
    again**).
- Private by design: the service and the engine listen on 127.0.0.1 only.
  Requests with a foreign Host or Origin are refused, and the service's API
  needs a token made at each launch, which the app's windows carry as a
  cookie, so other programs and users on the computer cannot drive it.
- **Ten languages:** English, German, French, Spanish, Italian, Portuguese
  (Brazil), Polish, Japanese, Simplified Chinese and Korean, picked beside
  Settings' title or this computer's by default.
  - The page, the setup, the tray menu and notifications, and the
    inspection PDF are in it.
  - The AI model writes the notes the person reads in it: its summary,
    assumptions, inferred regions and choices.
  - Still English: the activity log, the Markdown report, the scan check's
    lines and other messages the service writes.
  - English is the source (`server/public/locales/en.json`, gathered by
    `server/scripts/i18n-extract.mjs`); a test holds every language to it,
    with the same {names} and tags. Translated by Claude, not yet reviewed
    by native speakers.

### Licensing
- The app is free software under the GNU AGPL-3.0-only, and sold under a
  commercial licence to those the AGPL does not suit (`COMMERCIAL.md`).
  Banana Scan stays AGPL as a separate program, its complete source in every
  installer. Third-party notices are generated at build.

### Testing
- **Reference bench** (`server/bench`): eight parts of known shape — a
  plate with holes, a sheet bracket, a turned shaft (as a point cloud), a
  flange with a bore too deep to scan, a link with one end broken off, and
  three harder: a moulded cover (draft, rounds, a freeform dome, thin
  ribs), an M10 hex bolt (a thread), a chamfered block with counterbores
  scanned twice down one side (a doubled skin) —
  turned into the scans a MetroY would leave (noise, marker dots, the faces
  it did not see open, set at an angle). Each is run through the app and the
  model scored: every size measured on the STL as calipers would, the share
  of it on the true surface, the share of the true surface it covers where
  the scanner saw, did not see, and where it was broken off, and its volume.
  Real scans join with a `reference.json` of sizes measured by calipers. Two
  runs side by side compare models or changes on the same parts.
  First runs, 17 November 2026: GPT-6.1 Sol 29 of 29 sizes in tolerance on
  the four parts that ran, every surface within ±0.1 mm, the unscanned bore
  and the broken-off eye rebuilt, for $1.80 in all; the built-in route 6 of
  29, holes left out. The shaft failed before modelling; since its point cloud is closed by its
  normals, GPT-6.1 Sol gets its 6 of 6 sizes too ($0.54): 35 of 35 in all.
  The harder three: GPT-6.1 Sol 26 of 26 sizes ($1.74) — the cover's draft
  and dome, the doubled side ignored — its only shortfall the bolt's
  thread, 98.9 % of its surface within ±0.1 mm; the built-in route 13 of 26.

## To do, in order of priority

"From" says where an idea came from:
- **Revo**: the comparison with Revo Design and QuickSurface.
- **PartWeaver**: the parallel Part Weaver project. Ideas only: Part Weaver stays a separate project, and nothing is copied from it.
- **Here**: found while building this app.

"Where": **app** is this repository; **engine** is Banana Scan, in its own repository.

### The order now (24 December 2026)

The owner's order of 24 December, across every plan: what can be built with
no input comes first. It goes before the order inside each plan; what an item
is, and when it is done, stays in the plan that owns it.

**Gone through a second time the same day,** every plan against the code and
git at `d33cc97`, since most of the morning's list was built by then. The
rule for the rows: what is built is landed first; then P1 before P2 before
P3, but for an item another one needs. The batches keep the numbers of the
morning; the rows stand in the order to take them.

**Built since the morning, in `dev`:** the cleanup faults C1, C2, F5 and F6;
K81; B8; Y48, Y49, Y94 (the app's half); Studio's second build with W73, W74,
W77 to W79, W87 to W89; the floor for parts a built-in model does not fit;
batch 2 (B7, Y50 but its slots, Y51, Y52, Y92); batch 3 (A9, D8); batch 4's
named items (X2 to X7, X10, X12, X16); the nine language tests that turned
every push red on GitHub, which let a language on hold lack texts now (W38); the sizes and numbers to
change kept on a part drawn as half and mirrored (d86a6db).
Batch 1, the cleanup: K82 to K90, with SR14 and SR9 (24 December).
Batch 5, the small mends: a spline's tooth on a body turned at its root (W91);
Y50's slots, in a check; "trial" on a route's scans and the scan's temperature
in the record (REQ-42, Y107); what the privacy note could not say truthfully
(`docs/licensing-plan.md`, section 11); the end date in the signed update list
(S14) and a build attestation (REL-3), both first used by the next release; C8,
F7 to F10 (`AUDIT-2026-11-30.md`); W75, W76, W80, and W86 but a scanner's own P3
file, which waits for one; K91 to K94; the 3MF's colours (K48, K53, K63).
K80 is in, switched off: its "Done
when" is not met. K90's is met but for the thinnest places: 2.0 % of the moulded
cap's hollow reads under its wall, where the part itself is thin. The engine's pin is `dd93f98` since 25 December (surfaces, alignment, and what the app asked for),
`0d14595`, `a37e1fa`, `7d8cde7`, `365280f` and `7300ac9` before it: Y45, Y46, Y47 and the virtual caliper in
Studio; in a check they are left (`CAPTURE.md`). W90 and W91, the gears and
splines (`ec7bc08`).

**Landed on 25 December:** Studio's Mesh tab (X34, decided yes) and a CAD file or
a scan beside the part (X9); the automatic surface, held edges, open surfaces and
rounds by numbers (X25, X23, X24, X11); moulded parts drawn with their draft (A3);
the capture `f3759c9c`, lost to a frozen engine page, back at 83.4 %; the holes
closed by a skin a thousandth thick, opened (A9). Not done, on a branch of its own
(`claude/sound-solids`): the built-in route can still make faces under 0.01 mm
without a word, on the bench's flange, milled part, block, half and wedge, and a bolt.

**1. Land what is built.** Nothing waits (24 December, afternoon): every
branch is in `dev`, in both repositories, and the finished ones are deleted.
The row it had left, Y50's slots in a check, is built too.

**2. Next, no input needed.** One batch at a time to one worker, each in the
order given, two or three workers at once.

| | Batch | Starts after | Items, in order |
|---|---|---|---|
| P1 | 8 One press, made good | in part, 25 December | Built: `34cf221e` and `44a8ac6f` read as raw captures; a place that only a tool settles sends the part on; A9's skins over a hole pattern's holes mended; K81's places answered by an agent (`scan2cad_clean`); what a cleanup made up left out of the part modelled from it (K48). Since 25 December an open half profile is closed over the least surface made up: `e529f51d` fits as well as by hand now, and covers half a point less. Left: K80's setting is still off, as `3aed2317`, `44a8ac6f` and, since, `f3759c9c` (the 20 % limit under which surfaces are tried) are not as good as by hand (`docs/cleanup-measurements.md`, K80); of `44a8ac6f` 16 % of the mesh it is measured by was never scanned, and the owner decided on 25 December that areas never scanned do not count against a capture's score (`CLEANUP.md`, K80; the measure still counts them, to be changed when K80 is next taken up); from the engine, a patch over a wide rim that is not flat. K67 waits for files: none of Creality's or Shining's are at hand |
| P1 | 14 No API key needed | built, not proven | `ROADMAP.md` D10, asked for by the owner on 24 December. Built and tried with stand-ins: your own agent (Claude Code, Claude Desktop, Codex) as a choice in the first-run window; a Connect button for each; "Ready" shown once it works; the job opened in Codex by a button. Switched off until their makers answer: Open in Claude Code, and Continue with ChatGPT. Left: the proof with real agents on your own plans |
| P1 | 4 In place of QuickSurface Pro and Design X, by hand | now | Built 24 December: X1's measuring, X40, X29, X11, X13, X37 (run in FreeCAD; Fusion is yours to try), X26 (but a body's edge as a boundary), X23. Also built that day, what those left: X1's mending (what remains is the engine's, its table below, 6), X16's box and its rounds and chamfers in *Every region*, X7 (By symmetry in seconds, an edge as a line), X4 (the slider answers in under half a second), X5 (split by a line drawn). X24 (surfaces cut by each other, the pieces shown and clicked, sewn over a gap into a solid, an opening filled, a surface offset). Left: a tutorial followed by hand on a real scan |
| P1 | 9 Banana Scan, for batch 4 | now | Built 24 December and pinned at `365280f`: X21's Extend; four of X10's ways to make an element; what a fit rests on, for Y94 (`element_evidence`); W92's "There is no feature 0"; a time limit that holds for a patch network's laying out too (W43). X24's calls are built since and pinned at `7d8cde7` (what is left of them: row 7 of the engine's table below). X25's two modes are built, pinned at `0d14595` and in Studio (*Automatic surface*) since 25 December. Left: their closeness and time on thin parts, with what is left of row 5 there; X10's finders of a region's axis and pull direction; X21's untrim and refit. In the app, done: `refer.js` onto X10's four, and Y94's evidence into its ± |
| P1 | 10 What the scan does not show | built 24 December | A10, reference photos for the AI model, but its proof with a paid model on a real broken part; B8's rest (points picked on the page, a flat part turned over) and Y91, scan again where the model asks, both on made scans only: Y91 leaves a noisy face's own points in the scan, and its bridge half is not tried with a scanner |
| P1, P2 | 11 Captures, without driving the scanner | 8 | Done 24 December: the fusion helper in the installers, with its choice in Settings (Y55), Y71 on full-field frames, Y19's half-size depth, Y15, Y17's test, Y93's sums, Y21's rest, the bridge's half of Y42 and Y78, Y95, Y88's part temperature, Y97, Y80, Y83, Y43's list, Y98, a plan chosen as a scan comes through the bridge (Y49, Y16) |
| P2 | 12 Batch 4's second round | 4, 9 | Built 24 December: X14, X32, X20 (the engine's own pattern of features; along a curve since 25 December), X42's own keys (the two programs' mouse schemes left), X45, X31, X41, X9, X30, X39, X8, X38 (run in FreeCAD; Fusion is yours to try). X21, its Untrim and its Refit of a brought-in body on 25 December, and X15 and X17, and X18's whole-face rounds and rounds between faces (the rest of it the kernel has not). Left: X35, X28. X44 puts them in another order once it was run |
| P2, P3 | 6 What is left | 8, 4 | *Done 24 December:* D9, but opened in Firefox and Safari; several parts on one plate and the job's picture (D7); SR7, SR12; GP7's row for Edge; GP19's two long waits, a threaded part's and the housing's; a spline across the mirror plane (A2), a slabbed part's leaning walls and the rounds inside a hollow (A3), a gear in the CAD scripts (A5; a helical one in FreeCAD alone), QIDI Studio (D7), Y53's feet. *25 December:* the outline of a moulded part with small outside rounds (A3). *Left:* SR5's part in the engine; GP7's row with no card (no virtual machine here); a freeform piece with a hole through it, which wants the engine; the gears' scripts run in Fusion and SOLIDWORKS; the rest of A2 to A7 the engine's or the kernel's. D7: a Bambu started; Cura, not on this computer |
| P3 | 13 Last | 12 | X19 and X22 (built 24 and 25 December), X33 and X43 (built 24 December); GP27 (built for the cleanup page 25 December, to be seen on the Iris Xe laptop and the Steam Deck); K52's hole (built 24 December) and K58's two trials (run 25 December, neither kept); LAZ in (built 24 December: point formats 0 to 3, 6 and 7; near infrared, 8, and waveforms are refused); what Banana Scan's STL to CAD names as not built (Texture's only one left is T47, not now) |

**3. Waits for the owner,** the first ones first.

- *Before anything is released:* **Y2, the lawyer's read (P1).** Your decision
  1 in `CAPTURE.md` holds back from clients whatever rests on Revo Scan's
  frames file or on the scanner's traffic, and the code tagged `v0.12.0` has
  the frames reader in it. The last installer published, 0.11.7, is older; the
  source with it is on GitHub, public since 23 December.
- *Settings on GitHub:* private vulnerability reporting (SEC-5, P1); an
  environment limited to `main` and tags for the update key (S14).
- *A release:* 0.12.0 is tagged and has none, so that one or the next
  version: REL-1, K56, W82 (P1); W71.
- *To decide:* in
  `PARITY.md`: 6, the seven parts of X44 (P1); 7, the two programs' mouse
  (X42). In `CAPTURE.md`: 9, 10 and 14. In `PLAN.md`: 3, the inbox on or off
  at first (it is on). In `STUDIO.md`: a part number given to a finished part
  (W53).
- *Decided on 25 December, nothing to start:* the free-form cage (X27) waits
  for X44; the SOLIDWORKS macro is tested in SOLIDWORKS first, by you, and the live
  add-in (X36) is on hold; Onshape (D1) only if you or a customer needs it; no phone
  as a second screen for now (Y44).
- *Files and scans:* Creality's and Shining's projects and exports (Y115 and
  Y116, then Y117; K61, K67; P1); a part of known size, scanned (K47, P1);
  X44's seven parts (P1); a `.revo` project (Y118); other Revopoint models
  (Y96); several people scanning one part (Y93); a real scan for B7, B8, A9
  and batch 2, all tried on made-up scans only.
- *To make or measure:* the calibration bars (Y90, P1), then the accuracy
  check and the trim (Y86, Y87, P1), whose code could be made before them but
  not proven; Y5, Y8, Y84 and Y9 at the scanner; B2's printed part.
- *To ask, before D10 is released (P1):* Anthropic, whether the app may open
  the person's own Claude Code for a job; OpenAI, by its form, whether the
  holders of a commercial licence may use Continue with ChatGPT.
- *Keys, or paid:* D10's last proof, on your own Claude and ChatGPT plans
  (P1); W81 (P1), with O2's check beside it; A10's last proof, a
  real broken part with your photos of it (P1); SR6 with SR13; A12
  (`AUDIT.md`; BUG-6 in `PLAN.md`); L7 and R2 (`AUDIT-2026-11-30.md`).
- *Hardware, or by hand:* GP6, GP7's other rows, GP21 and GP22 (P1), GP23,
  GP26 (only if a slower card needs it); W83 (with W64 and W66), W84, W85;
  UX-10; the SOLIDWORKS macro (X36), and the Fusion script with SR5's part;
  C7's folder dialog and D6's install dialog in the installed app, with W82.

**Not now, by the owner's word of 24 December:** SR8, SR11, T47 (Texture stays
in beta until it was tried on real scans).

**On hold:** driving the scanner (`CAPTURE.md` phase 3, what phase 0 has left
for it (Y7, Y10, Y54, Y113), the turntable Y100 to Y103, our own points Y106,
the recordings Y112, AMD's cards Y58, the live halves of phase 4); licensing
(L2 to L7, L9 to L11), which wants a fresh look since the AGPL; code signing
(L1); IGES (D3); macOS (F10 in `AUDIT.md`); the translations (W38).

**Why some stand where they do.** X44 is worked by the owner's hand and clock,
so it cannot order the rest of `PARITY.md`: its P1s go in that plan's own
order, and only the P2s wait to be sorted by it. X24 needs X21's Extend, and
X27's proof uses X30's zebra. Of `PARITY.md`'s decisions only X27, X34, X36,
X44 and half of X42 wait; everything else there can be built. GP12's shared
tree is made (Banana Scan's pull request 95) and its half on the card is not
worth making; GP13 has nothing to do until the clock names it. GP26's reason
is gone: W42 selects on 4.36 million triangles at 144 pictures a second.

### Fix and maintain first

Found in a review of the project on 16 November 2026, after the features above were built, and by the reference bench.

**The audit of 17 November 2026 is in [AUDIT.md](AUDIT.md):** bugs to fix first, security, licensing for clients, reliability, the UI, and features to add, each with its file and line.

Nothing from the review or the bench is open here, and no bug of the audit but A12's check, which needs an OpenAI key; the rest open in AUDIT.md is licensing, code signing and macOS, all on hold.

Done since the review:
- **The built-in route's time on parts it cannot model** (the audit's O1). Each profile and combination is ranked on the comparison with the scan alone, under a second where the full review took a minute or two on a large scan; the finished part keeps its full review. A part whose best profile fits under 20 % of the scan stops there, with a warning that it needs an AI model. The gear: modelled in 35 s, not 334 s; the compressor in 4 s, not 374 s; the bench's four parts in about a minute each (they took 1:18 to 6:23), every size still found.
- **The built-in route: holes off its middle sections** (was Fix 1, found by the bench). Its profiles are read on sections through the middle, so a hole that did not cross one was not modelled. The round holes are now read off the scan itself (`server/src/scanholes.js`): two nearby wall points give a cylinder's direction (the cross of their normals) and, where their normals meet in front of both at one distance, its axis and radius; where many pairs agree there is a hole, fitted again on its whole wall and kept when the wall goes two-thirds of the way round. Each one the part lacks is drilled along its own axis — square to the part's axes or not, as the shaft's cross hole is, 17° off — as deep as the scan shows its wall, and the holes are kept only if the part then fits the scan no worse. On the bench, built-in route: the bracket 4 → 7 of 7 sizes (fit 98 → 99.9 %), the shaft 5 → 6 of 6 (98 → 99.9 %), the flange 6 → 8 of 8 (96 → 100 %), the plate still 8 of 8: every size of the four parts.
- **The built-in route: open sections and turned parts** (was Fix 1, found by the bench). A section across a side the scanner did not see is an open chain, which makes no region: its ends are now bridged across a gap the scanner could not reach (a deep bore's middle), carried on along their lines and closed along the scan's extent, on the side the scan's normals put the part. A turned part, told by its sides' normals all running through one axis, is half its profile revolved, taken at the angle clear of bolt holes and cross holes. On the bench: the bracket 2 → 4 of 7 sizes (fit 93 → 98 %), the shaft 2 → 5 of 6 (53 → 98 %), the flange 2 → 6 of 8 (66 → 96 %), the plate still 8 of 8.
- **Merge several scans of one part** (was Engine 2): in Banana Scan (pull request 21) and in the app, the engine pinned to it (61de009).
- **PTX import** (was Engine 6), from long-range laser scanners: in Banana Scan (pull request 23), which opens a PTX as the scan with each scan's grid made a surface, the engine pinned to it (b32977a); and in the app, which reads a PTX as a point cloud (pointcloud.js).
- **Unroll and flatten** (was Engine 3): in Banana Scan (pull request 25) — a cylinder or cone unrolled by its fitted element, a bent sheet flattened with its stretch reported, the pattern as DXF and SVG — the engine pinned to it (2417fe1).
- **More languages** (was Next 2): ten in all.
- **Camera presets and view keys** (was Next 2).
- **RAM speed read on Linux and macOS** (was Next 1).
- **Section view with a DXF** (was Next 1).
- **Faster large models on GPU + RAM** (was Next 1).
- **Pick up after a crash** (was Next 1).
- **Keep the scanner's coordinates** (was Next 1).
- **Open scans from the file manager, and a command line** (was Next 1).
- **Inspection report as a PDF** (was Next 1). Its first prints showed the scan check calling a thread's flanks a doubled skin (7 % of the bolt); a twin with any surface between it and the first layer is no longer counted (0.2 %), and the bench's doubled block still is (32 %).
- **Harder reference parts** (was Fix 2): a moulded cover with draft, rounds, a freeform dome and ribs; an M10 hex bolt; a chamfered, counterbored block with a doubled skin. The bench scores the part as drawn: a run's print clearance is set to 0 while it runs, as it would loosen a thread on purpose.
- **The built-in route keeps holes and takes its depth from the end faces** (was Fix 1, found by the bench): each section's every chain is sketched and only its solid regions extruded, so holes and bores stay holes; the depth runs between the end faces the scanner saw, not the extremes of its noise. On the bench the built-in route went from 8 to 17 of 35 sizes: the plate 8 of 8 (it was 2), every surface within ±0.1 mm.
- **A part re-aligned while it is modelled** (found by the bench): when the AI model turns the part to new axes (align_datum, a symmetry plane), the run's frame and the scan's points shown with the part now follow it. Before, the points in the 3D view stood where the part had been — the shaft's end for end — and hints and the prepare box were placed by the old axes.
- **A point cloud whose end was not scanned** (was Fix 1, found by the bench): closed by its normals when the wrap cannot settle. The bench's shaft, which failed in every run, now closes in under 2 s to within 0.3 % of its volume, the unscanned Ø20 end drawn across.
- **Bores capped by hole filling** (found by the bench): a through hole whose end face was not scanned came out domed over — the patch carried the bore's wall up and out of its top face, 1 mm proud on the plate (7.06 mm for 6), the holes filled in. Its rim is now told by the bore's wall round it and left open: the plate's fit went from 51.7 % to 90.9 %.
- **Reference parts to test against** (was Next 1): `server/bench`.
- **Scan check warnings** (was Next 1).
- **Prepare-scan panel** (was Next 1): the box, smoothing and hole filling; reduction stays automatic, de-featuring is left to the model and hints.
- **Measure in the 3D view** (was Next 1).
- **Spend limit per part** (was Next 1), as a limit per run, as the turn budget is.
- **Standard sizes in the report** (was Next 1).
- **3MF output, printable threads, open in a slicer** (was Next 1).
- **Broken parts: rebuild whole, or a replacement piece** (was Next 1).
- **Per-face provenance** (was Next 1).
- **"Inferred" overlay and one-click assumptions** (was Next 1).
- **F2, version 0.2.0:** the changes since 0.1.0 in CHANGELOG.md, and both installers built.
- **F7, pictures frame a part grown past its scan:** fixed in Banana Scan (a fit now frames the bodies shown with the scan; pull request 20, merged into dev), and the app pinned to it.
- **F3, a real-model test** (GPT-6.1 Sol through OpenRouter, about $0.84 in all): the fridge bracket modelled to its 85 % target (85.4 % within ±0.2 mm, against 80.3 % on the built-in route) in 51 turns for $0.72, and two instructions made as asked (the arm 10 mm longer, a Ø4 hole in the stop). It turned up three fixes, now made: a part changed after the build reads **changed**, not "not done" by a scan its change leaves on purpose; the part's model spend adds up over its run and changes; batch endpoints are no longer suggested as frontier models. A fourth is the engine's: its multi-view pictures frame the scan, so a part grown past it is cut off in the top and front views.
- **Dimensions and parameters on the built-in route** (was Next 1).
- **Hints on the scan** (was Next 1).
- **F6, the cloud key in the setup:** the provider, its key (checked before it is kept) and the model, frontier first.
- **API keys in the system's secure store, and a token on the local service** (was Next 2).
- **A new run clears what the last one made.** Before, a run that failed partway showed the previous run's STEP, STL, report and part as its own. After a run again, "Back to the part as built" could open the previous run's part, in its old pose or units.
- **F1, tests on every push**, on Ubuntu and Windows. Its first run caught a test that only held on Windows.
- **The AI's writes kept inside the job folder.** The check accepted a sibling folder whose name starts with the job's; it now needs the folder itself. The same strictness applies to the page's own files.
- **F5, notifications:** when a job finishes, fails or stops to wait for its axes while the window isn't in front, a system notification says so with the score (a click brings the window up), and the taskbar button flashes.
- **F4, tests for the job queue:** a change that fails and restores the part, a change cancelled before it ran, a job waiting for its axes while the queue goes on, axes composed and squared back, runs again in other units, the service stopping mid-change.

### Next

"The order now" above is the list. Code-signed installers, which stood here,
are on hold (L1 in `AUDIT.md`).

**Added by a review of every open plan (23 December).** Each is an item in
the plan that owns it:

- The window: `STUDIO.md` phase 5 (W41 to W72): built the same day, but the
  translations (W38, on hold) and the built app's own check (W71, needs an
  installer). Its table "Where it stands" says for each what was seen and
  what was not tried. Of phase 6 (W73 on), open are W81 to W85, W86's P3
  file and the engine's half of W92.
- The cleanup: `CLEANUP.md` phase 8 (K80 to K94): K81 built, K80 built and
  measured, off by default as it is not yet as good as by hand on every scan;
  K82 to K94 built.
- New functions: `ROADMAP.md` A9, B7, B8, D8, A10 (reference photos) and D10
  (your own agent in place of a key), built, the last two not yet proven with
  a paid model or a real agent; D9 in Firefox and Safari.
- The page's own views on the graphics card: `GPU.md` GP26, not needed so
  far, and GP27, built for the cleanup page, not for Studio.
- The engine's mesh tools on the cleanup page: `SCANRULER-0.15.md` SR14, built
  with K90.

**In place of QuickSurface Pro and Geomagic Design X (23 December):**
`PARITY.md`, X1 to X45: the three programs' ways of turning a scan
into a part set side by side, and what this app needs to be worked by hand
as they are: selecting and regions on the scan, alignment in a box, wizards
from regions, surfaces trimmed and drawn by hand, an automatic surface that
always closes, the accuracy dock, SOLIDWORKS proven. Built on 24 December: X2
to X7, X10 (the app's half), X12 and X16; what each left is in that plan's
"Where it stands".

### Engine (Banana Scan)

| # | Feature | From | Notes |
|---|---|---|---|
| 2 | **IGES export** | Revo, PartWeaver | On hold. Needs kernel work: the CAD kernel library writes STEP and STL only. |
| 4 | Roll sketches onto surfaces; planes along a path | Revo | Done: onto measured cylinders, cones and planes (Banana Scan pull request 28), and onto a free-form scanned region, its stretch read and warned of (pull request 30, pinned at 0dc13e0). |
| 5 | Class A and feature-aligned automatic surfaces | Revo | Done: curvature shading (pull request 24), an automatic patch layout sewn into a body (27), the crease graph closed and G2 ties on request (32), crease curves that close nothing let go (33), a part laid out from its faces down the middles of its rounds where its creases leave it one region (34), and cells cut across bends (35), pinned at afbe23a. The sample bracket: 72 % built as a patch network, 20 cells, median patch 0.031 mm rms. The bracket closes by the even net (24 December, pinned at `0d14595`): 449 patches, 99.7 % within 0.1 mm. Left: by its creases alone it still leaves regions out; G2 held by weight, not exactly, and not where three or more patches meet. A limit given counts the laying out too since `365280f`. |
| 6 | A scan of millions of triangles, quicker | `PARITY.md` X1 | Built (pull request 105), pinned at `a37e1fa`. On a Revo capture of 4.36 million triangles, before and after: a save after a change 12.9 to 14.9 s, now 1.2 to 1.4; the first solid after opening 9.9 to 10.4 s, now 0.5; `reverse_body_compare` with nothing asked for 6.7 to 7.1 s, now 3.0, scored 19.8 to 20.7 s, now 11.9 to 12.7; `project_load` 12.0 to 13.9 s, now 7.6 to 7.8; a cylinder asked for on a flat is refused in 0.4 s (2.3 to 2.7 before; on a made block 43 to 50 s, now 0.2). Left: the scan made ready for the kernel, some 8 s, is paid once by the first step that reads it; a click close to a rounded edge can take 15 to 26 s. |
| 7 | **Surfaces by hand, the engine's part** (`PARITY.md` X24) | QuickSurface, Design X | Built at `7d8cde7` and used: the pieces of a cut before one is kept (`preview: true`, `keep: { at }`), surfaces sewn with a `tolerance` and into a solid (`solid: true`, `sewn` in the answer), `offsetBody` of a surface, `fill` from the edges alone, `trim` with `take: true`, a network's `fill: "all"` along a body's edge. Built since, pinned at `0d14595`: (a) a surface's triangles (`reverse_export_stl { surfaces: true }`), which Studio draws; (h) a tube's rim by `open: true`. Still asked for: (j) `fit.sides` refuses an edge whose region ends a hair before the face's trimmed beginning, the usual case for a face that goes on from it: "The face the edge u1 is held to ends before it: 100 % of the edge has no face beside it" (`plugins/reverse/core/surfaceSides.ts` finds the face on its untrimmed surface, then counts the edge past it); the app takes one vertex more into the region. (i) `fill` with `hold: "tangent"` over a ring whose walls stand steep to the patch: "fillSurface: construction failed". |
| 8 | **Patterns of features, with copies left out** (`PARITY.md` X20) | Design X | Built at `7d8cde7` and used: `features` repeated on their own body and `skip`, the copies left out by number. `mode: "curve"` with `path`, `turn` and `step` 0 for evenly built at `1aa1b48` and used. Still asked for: (a) a direction the copies turn about alone, as a sweep's `stand: { up }`: with `turn: true` along a curve on a scanned flat face they lean with its roughness as well, up to 1.7° on the bench plate (`{ kind: "pattern", mode: "curve", path: 1, count: 5, step: 0, turn: true, features: [6] }` on a curve through three places followed over the plate's top). (b) a `step` below 0, or the axis turned round, for a row that runs the other way: `step` has to be above 0, and a coordinate axis cannot be turned. |
| 9 | **A reference beside the part** (`PARITY.md` X9) | QuickSurface, Design X | Built at `1aa1b48` and used: `deviation_open_reference { beside: true }`, `deviation_align { onto: "beside" }`, `deviation_measure { against: "beside" }`, `deviation_remove_beside`. Still asked for: (a) where the reference stands: `pose` on `deviation_open_reference`, or `moves: "reference"` on `deviation_align`; Studio opens a copy of its triangles lying there now. (b) `mode: "auto"` lays the whole M12 on its STEP half a turn wrong (64 % of it near; 98 % the right way) and says `ambiguous`; a third of the fridge bracket 104 mm off, and a third of a housing 2.5 mm off, with `ambiguous: false`; Studio looks for the way round itself. (c) a part of the other hand is laid without a word (99 % near, `ambiguous: false`). (d) an alignment onto it by its faces as datums, and one by pairs with no fit after. (e) the readings against it by corner, so that the window could colour the scan itself: `deviation_export` writes the main map alone. |
| 10 | **A shell with several walls** (`PARITY.md` X22) | Design X | Built at `1aa1b48` and used: `walls: [{ faces, thickness }, …]` on a shell, each `thickness` with its own expression (`walls.<i>.thickness`). The list is replaced whole and an expression of a wall that is gone may not be named, not even as null ("no such field — this one has thickness"); the app leaves it out. Still asked for: a `thickness: "fit"` that follows the scan at a rebuild; the app reads the wall itself. |
| 11 | **A thin extrude and a rib** (`PARITY.md` X19), **rounds beyond an edge** (X18) | Design X | Built at `1aa1b48` and used: `thin: { thickness, side }` on an extrude, the kind `rib`, and `full` and `between` on a fillet. Still asked for: (a) the ends of a thin wall run on to the part, as a rib's are; the app draws them into the sketch, and draws them anew when asked where the part was changed since. (b) `radius: "fit"` for a round `between` faces: added it is refused ("A fitted size needs the edges to read it across."), and `reverse_feature_update { set: { radius: "fit" } }` of one that stands says only "The fillet is missing something it needs — see the feature’s fields.". (c) A full round over a top that tapers: refused, for one radius does not fit. (d) Corners set back where three rounds meet, and rounds that keep curvature across their seams: Open CASCADE's fillet has neither. (e) A pattern of features takes a thin wall and not a rib ("which takes nothing from a body and adds nothing to it where it stands"), though a rib adds to it. |
| 12 | **Surface bodies in a STEP** (`PARITY.md` X39) | QuickSurface, Design X | Open. `reverse_export_step` writes the solids and the patch networks; a fitted, trimmed or imported surface that is no network is left out, and named in `bodies` it is refused. Wanted: `reverse_export_step { bodies: [ids], sheets: true }`, each surface body written as a SHELL_BASED_SURFACE_MODEL with its name and colour. Until then Studio's *Write a STEP* says by name which bodies are not in the file. |
| 13 | **Curves in 3D** (`PARITY.md` X15) | Design X | Built at `1aa1b48` and used: the kind `curve` with its seven sources. Still short: (a) a tube's middle (`source: { by: "tube" }`) ends before the tube does, 0.7 and 1.5 mm of 57.71 in two traces of the bench plate's bar, and it stops where the tube changes its size: wanted, a trace carried on to the tube's end face, and one allowed to change its size. (b) `by: "offset"` past the edge of the scan's surface can lie 0.17 mm off its true place while `fit` says 0.07: the error told there should count what lies past the edge. The box says both. (c) A spiral, and a curve blended between two others. (d) `by: "rim"` with `near` on a body takes the nearest rim there is: with the hole it was read on suppressed, a 9.42 mm rim became the plate's 380 mm one with status ok. Wanted: a failure, or a note, where the rim it was made on is gone. (e) A loft whose sections go back on themselves, and a sweep's guide that does not touch its section, are built without a word: a note of the engine's would reach an agent too. |
| 14 | **A body refitted, what is left** (`PARITY.md` X21) | Design X | Built at `1aa1b48` and used. Still asked for: (a) the warning names the faces of "another shape" by their middle distance alone, two on the plain STEP of the m12-charger where 13 of 54 lie 0.4 to 2.3 mm off over a sixth of themselves or more; the app measures that itself. (b) `{ kind: "refitBody", hold: "loose" }` on that body is refused, "an edge stays open at (8.34, 37.00, 4.25)", with a corner told at (-4494.4, -148.1, -572.3) that is passed by 0.00 mm, and with the advice to hold a face loosely that is held so: the app leaves both out. Tight or loose, "nothing is left of a face" refuses the bench's flange and block at slivers of 0.0 to 0.1 mm², and the fulcrum's STL-to-CAD body; the face named, left where it is, breaks as before, and only with the faces it meets left too does it go. The app offers that; the engine could take such slivers out, or leave them by itself. (c) tori and freeform faces are never moved, nor what runs on smoothly from them (a bent pin). (d) which row of the history is under way is told, not how far a refit is: the app counts the seconds. |

**Built since the rows above were written,** in the engine at `dd93f98` (25 December),
the app not yet using them: 7 (i) and (j); 8 (a), as `turnAbout`, and (b), as `back` and
`back2`; 11 (a), as `thin.toPart`, (b) and (e); 12, as `sheets: true`; 13 (a), as `toEnd`
and `throughSizes`, (b), (d) and (e); 14 (b), a sliver taken off or left and told in
`refit.slivers`. The bench's flange and block and the fulcrum's body were not tried on
14 (b). Of 9 (b), whole parts and mirrored ones are laid right or told; a third of a part
can still land wrong unsaid. A project using the new fields is refused by an older engine.

The comparison with Revo Design behind the Revo items is the "Scan2CAD vs Revo Design" page: Revo Design's 51 published features matched against Banana Scan, 33 have, 12 partial, 6 missing.
