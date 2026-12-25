<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: scan cleanup, the plan

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 1 December 2026. A plan for one new feature: take a point cloud, raw or
already processed in a scanner's own program, fix it, turn it into a mesh and
fix that, with no CAD modelling unless you ask for it. It began as the list
and the order; each item now says what was built, and its figures are in
[docs/cleanup-measurements.md](docs/cleanup-measurements.md).

**As it stands (2 December):** see [Where it stands](#where-it-stands).

**First priority since 6 December:** this work, widened to any maker's
scanning program. What that adds is [phase 7](#phase-7--any-scanners-captures-6-december)
(K61 to K79); all of it is built but K67, which waits for the makers' files.

**Added 23 December:** [phase 8](#phase-8--after-the-hand-tools-a-review-of-every-open-plan-23-december)
(K80 to K94), from a review of every open plan against the code. K81 to K94
are built; K80 is built, measured and off, its "Done when" not met: what it
left comes first ("One press, made good" in `FEATURES.md`).

## The short version

- **A new purpose, "Clean the scan"**, beside print, CAD, check and sheet. Drop
  one scan or several; get back a clean cloud, a clean mesh and a report of
  what was done. The cleanup ends in the mesh: downloaded, changed with its own
  steps, or sent to Scan to CAD for its STEP (K79).
- **Cloud first, mesh second.** Stray points, isolation of the part, base and
  surroundings, overlap, marker dots, smoothing and simplifying are done on the
  points; holes, mesh smoothing, mesh repair and reduction on the mesh.
- **Marker dots are handled at both stages**, with the sizes and offset set by
  you, a list to accept or reject each one, and the round holes another
  program's marker removal left behind filled as marker holes.
- **Several scans are aligned and merged**: automatically, by three or more
  picked point pairs, or by markers; nudged by hand; and what you approve in
  the preview is exactly what is merged.
- **Nothing is destroyed.** Every step is a line in a list that can be switched
  off, changed and run again. No scanner program does this; all of them have
  an undo that ends when you save.
- **Simple stays one click** with at most one question. Engineer gets every
  tool and number, with Revo Scan's shortcut keys.
- **AI helps but is never needed.** Rules find the table, loose bits and
  markers with no model. A model, yours or a local one, looks at pictures of
  the cloud to tell the part from a clamp or a hand, and can be asked in words.
- **Parity:** every post-processing tool of Revo Scan 6.4.5 that works on a
  cloud or a mesh is matched (table below). What needs the scanner's own
  frames or photos was left out: fusion of raw frames, texture mapping,
  splats. Since 6 December the first two are in (`CAPTURE.md`, K63), and
  parity is with Creality Scan and Shining's programs too (phase 7).

## Where it stands

Every item, built or not, and what is open on it. Phase 6 (K41 to K60) is
what the review of 2 December found.

| Item | State | Open on it |
|---|---|---|
| K1 The cleanup job and its list of steps | built |  |
| K2 Colour and intensity kept | built |  |
| K3 Clouds past 1.5 M points | built |  |
| K4 The 3D view | built |  |
| K5 Test clouds | built |  |
| K6 Stray points | built; hair (strands off open edges) 9 December, a choice | a strand's first 1.5 mm stays |
| K7 Isolation | built | a part about 40 mm with flat facets reads as a block |
| K8 Base and surroundings, by rule | built | a clamp touching the part |
| K9 Selection tools | built |  |
| K10 Overlap | built |  |
| K11 Smoothing the cloud | built |  |
| K12 Simplify | built |  |
| K13 Marker dots on the cloud | built | measured on Revo scans by their marker files (K52) |
| K14 The scan check, on the cloud | built |  |
| K15 Meshing choices | built | K45, K48, K60 |
| K16 Holes, told apart | built |  |
| K17 Marker dots on a mesh | built |  |
| K18 Mesh smoothing, whole and by brush | built |  |
| K19 Mesh simplify | built | K44 |
| K20 Mesh check and repair | built |  |
| K21 Cut and close, mirror, scale, flip | built |  |
| K22 Save | built |  |
| K23 One click | built |  |
| K24 Several scans in one job | built |  |
| K25 Automatic alignment | built | K57, K58 |
| K26 Three-point alignment | built |  |
| K27 Marker alignment | built | K59 |
| K28 Nudge, and the part's axes | built |  |
| K29 What you approve is what you get | built |  |
| K30 Merge | built |  |
| K31 Point pairs for mesh pieces | built | page (K54) |
| K32 Pictures of a cloud | built |  |
| K33 Which of these is the part? | built |  |
| K34 Ask in words | built |  |
| K35 A cleanup assistant, and tools for your own agent | built |  |
| K36 A second look at doubtful places | built |  |
| K37 Click to select an object | dropped | decision 2 (3 December): K33 finds the part |
| K38 Presets | built |  |
| K39 Many at once | built |  |
| K40 The guide and the languages | built | read again (K56) |
| K41 The report's drawn-across figure | built |  |
| K42 The plan brought up to date | built |  |
| K43 Decisions 1 and 2 settled | settled | no third mesher; K37 dropped |
| K44 The accuracy rule and mesh simplify agree | built |  |
| K45 Quick is quick again | built | the closing's own time varies with the machine's load |
| K46 A bench on the Revo scans | built |  |
| K47 A part of known size, scanned | to do |  |
| K48 The guessed surface marked on the mesh | built, the 3MF's colour since 24 December | colour by distance |
| K49 An audit of the cleanup's code | done; P1s and P2s fixed | C8, F7–F10 |
| K50 Clouds without normals, measured | built | the same within 0.2 points |
| K51 Large clouds and large parts, measured | built | 20 million points in 3.5 GB, the view at 144 frames a second |
| K52 Marker files for dots and holes | built | Revo's discs, and the holes it leaves, taken from its files |
| K53 Colour on the mesh | built, in the 3MF too since 24 December | the view |
| K54 A page to pick pairs for mesh pieces | built | through a cleanup: placed there by shape, marker dots or three points |
| K55 A cloud as OBJ | built |  |
| K56 Shipping it | checked | the version, installer and release are yours |
| K57 The thin L turned over | built | a 1 mm sheet placed 1 mm off |
| K58 Alignment steady whatever the sample | built | two or three samples, the fit they agree on; none placed wrong in 72 runs of the cup and the plate (3 were) |
| K59 A part moved on its mat, said | built | the cap turned over: 5 % on the other, said |
| K60 A grid only near the surface | built | Quick at 1.5 spacings: the cap 99.0 % within ±0.1 mm (96.2) |
| K61 Every format in | built 7 December: GLTF, GLB, FBX, a textured OBJ and PLY's colour, text and CSV of any kind, P3 and text marker lists | Blender's OBJ, GLB, glTF and FBX read with colour and normals; P3 and Creality's layouts are guesses, waiting for your samples |
| K62 Every format out | built 7 December: GLTF, FBX, LAS, the markers as P3 and MKF | FBX, glTF and GLB opened in Blender at the right size, upright, coloured; the P3 a guess |
| K63 Texture | built 7 December: a textured scan's picture on the mesh written (OBJ, PLY, glTF, GLB, FBX; the 3MF since 24 December), kept where a triangle is the scan's own, laid on again where not; brightness and contrast; and one made from a Revo Scan project's colour pictures, each placed by its markers' dots; shown textured in the view (9 December) | Blender's textured cube, every format read back the same colours, glTF and FBX with the picture inside; made up, 180,000 triangles laid on again in 27 s; a 30-frame Revo project, 9 of 10 pictures placed 2.2 to 5.3 px from their markers; in the view, two million triangles with an 8192 picture loaded in 1.8 s and turned at 37 frames a second |
| K64 The item selected whole | built; its wrong cuts fixed 7 December, the three too tangled judged and fixed 8 December, the strands off its edges left out 9 December | Revo: right on 46 of 46, whole on 41 and a table strip, flare or marker block cut on 5; the sink's whole cloud keeps 2.3 % of its edge strands (was 90.9 %), each strand's first 1.5 mm and a fringe so thick it counts as surface still kept |
| K65 The selection tools in Simple, and along a line | built | a lasso through 20 million points in about 2.4 s (was 37) |
| K66 The cutting plane from three markers | built 7 December: through three markers clicked or ticked in a list, a step changed afterwards; or the plane read from a P3 file (built the same day), whose layout is a guess until a real file comes (K61) | Revo's tx22, 123 markers from its file in 0.6 s: through markers 1, 2, 4, 92,867 points cut; changed to 1, 2, 3 and flipped; undone. 2, 4, 6 refused, the third 2.5 mm off their line |
| K67 A bench of each maker's scans | to do, P1 | needs your files from Creality Scan and Shining's programs |
| K68 Plane, line, point; and exact moves | built | a plate turned two ways squared to within 0.3 mm |
| K69 Markers picked by hand | built 7 December: three or more clicked on each scan, in any order, matched by their distances, then every marker the two share | a mat in rows, refused by itself, placed within 0.05 mm; Revo's Merge_05, refused by itself, placed on its 16 shared markers |
| K70 Aligning that holds | built 7 December: a point matched only with one facing its way, the scanner's own normals telling which way each faces | made up: the 1 mm sheet 19 right, 5 refused, none wrong (was 24 wrong); the thin L 24 right; the box 14 right, 2 refused. Real: Merge_01, a 2.1 mm sheet, refused by shape, and in the one click its close fit after markers, not settled, refused too. 9 December: placed right or offered near the truth (Revo's merge): the 1 mm sheet 24 right; Merge_01 offered 0.39 mm from the truth (was 64 mm, turned over), as the far side of a sheet; the cup's scan placed 20.5 mm off at one seed now refused; the 2.5 mm L offered 0.02–0.05 mm off, no longer placed. 9 December, later: where the shape leaves a scan open, its markers place it: the cup's second scan 0.156 mm from the truth on every seed (was offered 20.5–76.5 mm off), its first, sharing no marker, refused; a made-up sheet's far side, its markers turned with it, 16 right of 16 (0.011–0.044 mm), turned in its frame alone 16 refused; a made-up sheet placed 82 mm off by shape now refused |
| K71 The makers' meshing choices | built | half-closed, spikes, a most triangles; Make the mesh starting again |
| K72 Even triangles | built 7 December: Even triangles in the mesh's Engineer row, the mesh as made made again of triangles of one size, smaller where it turns, before the engine opens it | the made-up plate 64,674 → 94,876 triangles, 0.087 mm off at most, its volume the same to 1 mm³; thin triangles 2.35 % → 0.71 % |
| K73 Area, volume and the box | built 7 December: the box of the points and of a selection, the mesh's area, volume (closed only) and box, in the page and the report | a 10 mm cube exactly; a closed block within 6 %; the volume the same as Banana Scan's to 0.1 mm³ |
| K74 Auto measured on every maker's scans | bench built 6 December (`bench/auto.mjs`); run again 9 December: scenes 4 of 4, Revo 7 of 7 (two on the item alone), whole projects 20 of 36, none of the 16 a part lost; what hangs off the part (a stand, flare) now said | the pass marks are proposals; K67's makers to come; the mesh side last run 3 December |
| K75 Auto that checks itself and tries again | built 6 December: a table apart, large pieces apart, strays on creases; checks itself, tries a gentler step, says what it is unsure of with a place; 9 December: a clamp joined to the part found by its shape, taken where the scan tells it apart, else said | bench 11 of 11 (the clamp passes, said); 34cf221e and 44a8ac6f scored on the item alone, their owners having cut part of the item itself out of the hand-cleaned copy |
| K76 Pieces of one part, with no question | built 6 December: several scans in one job aligned (marker files, then a close fit by shape; else by shape) and merged in the one click; a scan in doubt left out by its own step and said | Revo merges: 9 of 11 scans placed, 0.002–0.13 mm from Revo's merge (Merge_01 0.71, where Revo's own merge is 0.6 off); 2 left out, both only offered by shape before. 9 December, read against each scan's true place: Merge_02's plate, turned over on the mat, was placed by its markers 21.4 mm off; now its markers are checked against the shape's fit and it is placed by shape 0.172 mm off, the other merges as they were |
| K77 A watched folder | built 7 December: a folder of its own beside the inbox, set in Settings › Inbox; each scan that lands cleaned and meshed with the preset chosen, its files only read; each once, remembered past a restart; a file still written waited for; asked about the scans already there | made-up files in temp folders: one file once, a half-written file waited for, the files there at start-up, switched off; with the engine 9 December: a made-up box and Revo's Merge_03 cleaned with Standard and meshed, closed, their files copied to the results folder; a file written in pieces waited for; a restart took only the scan added while stopped; a line of points and the engine's page lost now reported, not left running ([measured](docs/cleanup-measurements.md#k77)) |
| K79 The cleanup ends in a mesh, sent to Scan to CAD for its STEP | built 9 December: the mesh to download as a button, its steps shown in Simple too, and "Send to Scan to CAD" (was "Model this part") turning the app to Scan to CAD with a new part made from the mesh, for what Scan to CAD has chosen; refused with no mesh or one the points changed since | made-up block: tidied, meshed, sent from Clean a scan; the app turned to Scan to CAD and the new part, for printing as chosen there, made its STEP, 3MF and STL |
| K78 From the frames, in the one click | built 6 December: a one-click take from a project that kept its frames is checked (every step taken), its marker layout checked, fused again at the preset's distance, kept near the program's own scan, then cleaned | on a real project 42 s before the cleanup; the preset's distance kept from a cleanup fused so, or set in "Keep as a preset" |
| K80 to K94 What a review of every open plan added | phase 8, 23 December: K81 built (24 December); K80 built (24 December) and off, its "Done when" not met; K82 to K94 built (24 December) | P1: K80 one press from a capture to the STEP, K81 unsure places one click each. Each was checked against the code as not there; none was tried in the running app then; each item says what was measured since |

**Open problems,** in one place:

- **Not measured:** sizes on a real part of known size (K47).
- **Slow:** stray points on 20 million points, about 4 minutes; past a
  million points the grid no longer fits the processor's cache (K51).
- **Alignment:** Merge_01, a sheet 2.1 mm thick scanned from each side, is
  left out in the one click and offered by shape 0.39 mm from the truth (K70):
  its markers are not the truth (the part turned over on the mat); the far side
  of a sheet, held only by its rims, is offered, not placed, unless markers
  that turned over with it hold it (the 2.5 mm L too, though right): its shape
  alone cannot tell how far. The cup's first scan is refused: it shares no
  marker with the others, and by shape it fits as well at every turn of 30°
  (K58, K70); its second is placed by its markers.
- **Classing pieces:** a part about 40 mm across with flat facets reads as a
  marker block (K7); a clamp touching the part is one piece with it (K8).
- **Not there:** the marks in "Model this part", and the mesh coloured by its
  distance from the cloud, which K84 brings (K48, K53); a Revopoint
  global-marker PLY (K27, never seen).
- **Before shipping:** the version, the installer and its release, yours
  to set going (K56).
- **Yours to decide:** decision 7 (K47).

## What it rests on

- The app as it stands on `dev` (0d08cad), read on 1 December: `server/src`,
  `server/public`, the pinned Banana Scan and its mesh tools, `FEATURES.md`,
  `ROADMAP.md`, both audits, `docs/licensing-plan.md`.
- Revopoint's manual and release notes for Revo Scan 6 (6.4.5, 18 November
  2026) and its forum. Creality Scan 4.3, Shining 3D's EXStar and StarVision,
  Artec Studio 20, JMStudio, and the free tools people fall back on
  (CloudCompare, MeshLab, Meshmixer). Sources at the end.

**Limits, plainly.** The programs were read about, not run. Revopoint
publishes no ranges for its numbers, only the defaults its screenshots show.
Reddit could not be read at all, so "what users want" comes from the vendors'
own forums and written reviews. 3DeVOK and JMStudio have almost no readable
manual. Check a row against the program itself before relying on it.

## What was there before (1 December), and was reused

| Area | Today | Where |
|---|---|---|
| Cloud formats in | PLY, ASC, XYZ, PTS, TXT, PCD, PTX, LAS, LAZ (point formats 0 to 3, 6 and 7), E57, read 16 MB at a time or less | `pointcloud.js`, `las.js`, `laz.js`, `e57.js` |
| Normals | From the file, or estimated and oriented | `pointcloud.js` |
| Cloud to mesh | Splats wrapped into one closed skin by the engine; where that fails, closed by winding number with unscanned sides left open | `pipeline.js` `wrapCloud`, `closecloud.js` |
| Marker dots | Found on the mesh as flat discs 0.03 to 0.35 mm proud, 6 mm and 3 mm, cut out and filled; listed as omitted | `markers.js` |
| Holes | Small ones filled, a bore's open end left open | `holes.js`, engine `mesh_fill_holes` (flat, curved, at a point) |
| Loose pieces | Islands and stray sheets removed from the mesh | `strays.js`, engine `mesh_remove_islands` |
| Smoothing, reduction | Mesh only: presets; reduction by tolerance | `prepare.js`, `reduction.js` |
| Leaving things out | Box, brush and lasso on the scan's points (Engineer) | `tools/prepare.js`, `tools/brush.js`, `marks.js` |
| Several scans | Meshes only, "scanned in pieces": placed by shape and merged. The engine accepts three or more point pairs, but the app has no way to pick them | `pieces.js`, engine `mesh_merge_place` |
| Axes | Automatic alignment and the axes check | `axes.js`, engine `align_auto`, `align_datum` |
| Scan check | Noise, doubled skin (warned of, not fixed), plain-words advice | `scancheck.js`, `scanadvice.js` |
| Simple and Engineer | `ui.level`, `.eng` and `.simple-only`, borrowing one tool in Simple | `app/level.js`, `tools/bar.js` |
| AI | Any provider or a local model, pictures in, tools out; used for modelling and review only | `llm.js`, `agent.js`, `providers.js` |

## What was missing (1 December)

1. Nothing cleans the **cloud itself**: no stray-point filter, no isolation by
   clusters, no base removal, no overlap removal, no smoothing or simplifying
   of points beyond thinning to 1.5 M at the door.
2. Colour and intensity are thrown away by every cloud reader.
3. Only the first cloud of a job is used. Clouds are never aligned or merged.
4. No way to pick point pairs, no gizmo, no real cutting plane in the 3D view.
5. Markers are found only after meshing, at two fixed sizes, with no list.
6. Meshing has no choices: no open mesh on request, no quality setting.
7. No AI looks at a scan before modelling starts.
8. No cleanup-only job, no cloud export, no test cloud that is raw or noisy.

## How it works

**One workspace, two depths.** In Simple, dropping a scan with "Clean the scan"
runs everything and shows before and after with a short list in plain words
("the table and 3 loose bits removed · 14 marker dots · 9 small holes filled ·
1 large opening left open"). Each line has its own Undo. Buttons: Looks right,
Fix something, Save. In Engineer the same job opens as six steps along the
top, **Scans → Clean → Align → Mesh → Fix mesh → Save**, with the scan list on
the left, the step's tools and numbers on the right, and the list of steps
taken along the bottom. Nothing is taken out of Engineer; "Fix something" in
Simple borrows one tool, as More tools does now.

**The list of steps.** The file dropped is never changed. A cleanup is a list:
each line is one operation, its numbers, who made it (the app, you, an AI
model) and what it changed (points removed, how far points moved). A line can
be switched off, its number changed, or removed; the lines after it run again.
Up to five lists are kept by name, not five results: one that is used is played
again, and what it leaves can be set beside the list as it stands (K94). This is
the plan's main lead over the scanner programs.

**Where the code lives.** Cloud work is new code in `server/src/cloud/`, ours,
in worker threads, with no library added: the filters, clustering, plane fits,
alignment and resampling are written in, as the readers were. Mesh work goes
through Banana Scan's tools as now; what the engine lacks is a Banana Scan
pull request, which you merge, then a pin. No GPL library is used
(CloudCompare, MeshLab, pymeshfix, CGAL's mesh packages and MeshLib are all
ruled out by licence for a closed program).

**Large clouds.** Work runs on every point; the view shows a thinned level and
loads more as you zoom. A selection is sent as its shape and the camera, and
applied to all points by the service, so a lasso on screen means the same on
20 M points as on 500,000. Every step shows progress and can be stopped.
Target: 20 M points on a 16 GB machine, the view above 30 frames a second.

**The accuracy rule.** The design spec is ±0.1 mm. A step that moves the
surface of its own accord (smoothing the cloud or the mesh, the detail
levels) has a cap under it, half the spec by default, never passes it, and
reports how far it moved. What is made up rather than scanned (dots filled,
holes filled, sides drawn across) is not moved but added, and the report
says how much. A reduction whose size you give (simplify by a share, a count
or a tolerance, or a triangle size) does what you asked, and where the mesh
then strays past ±0.1 mm from the mesh it was made of, the step, the mesh's
line and the report say "reduced past ±0.1 mm, as asked", with how far. A
simplify given no tolerance holds to half the spec. (K44, 2 December.)

## The items

Marked as in `ROADMAP.md`: level (**Simple**, **Engineer**, **Both**,
**Agent**), size (**S** a day or less, **M** a few days, **L** a week or
more, **Engine** needs a Banana Scan pull request first) and priority.

### Phase 0 · Ground work

- **K1 · The cleanup job and its list of steps · Both · M · P1.** The purpose
  "Clean the scan"; a job that holds its scans, its steps and its results
  (`cleanup.json` and one small file per step in the job folder); routes under
  `/api/jobs/{id}/cleanup`, documented in `docs/api`.
  **Built (1 December).** The purpose `clean`; its state in
  `clean/clean.json`, with undo and redo (50) and five kept lists; routes
  `/api/jobs/{id}/clean…`; a selection kept as its shape.
  [Figures](docs/cleanup-measurements.md#k1).
- **K2 · Colour and intensity kept · Both · S · P1.** Every reader keeps them
  where the file has them. Shown in the view, used by K13 and the AI, written
  out again.
  **Built (1 December).** Every reader keeps colour and intensity (PLY, the
  text formats, PTX, PCD, LAS, E57); thinning averages them.
  [Figures](docs/cleanup-measurements.md#k2).
- **K3 · Clouds past 1.5 M points · Both · M · P1.** Full density in the
  workers, levels of detail in the view, selections applied by the service.
  The brush page's 750,000 limit goes.
  **Built (1 December).** Every point in the workers, 600,000 in the view and
  more as you zoom, selections applied to every point; 20 million points read
  in 10.8 s, 0.98 GB at most. The old Prepare brush keeps its 750,000 on
  purpose. [Figures](docs/cleanup-measurements.md#k3).
- **K4 · The 3D view · Both · M · P1.** Colour by: the file's colour, height,
  density, noise, cluster, which scan, gap between scans. A real cutting
  plane. A move and turn gizmo. Two panes side by side for picking pairs.
  **Built (1 December).** Colour by the file's colour, height, scan, spacing,
  roughness, piece and gap; a cutting plane with a move and turn gizmo; two
  panes to pick pairs. [Figures](docs/cleanup-measurements.md#k4).
- **K5 · Test clouds · M · P1.** `server/bench/shapes.js` makes raw clouds
  with the truth known: a table, a turntable, a clamp, floating specks, a
  doubled layer, three noise levels, coloured 3 and 6 mm dots, the holes a
  Revo-style marker removal leaves, and parts in two and three pieces at
  known poses. Real exports from your MetroY beside them (decision 4).
  **Built (1 December).** `bench/rawclouds.js`, every point labelled;
  `rawViews` for a part seen from several sides. Real scans came with decision
  4. [Figures](docs/cleanup-measurements.md#k5).

### Phase 1 · Fix the cloud

  Phase 1's figures are on bench/rawclouds.js clouds (a 60 × 40 × 8 mm
  plate with a Ø8 bore, and a 160 × 100 × 30 mm part for size), whose every
  point's truth is known; tests in test/cleanops.test.js. The Revo scans
  came after (decision 4); `bench/revo.mjs` runs them (K46). Shared ground: `server/src/cloud/grid.js`, a
  grid of hashed cells (12 bytes a point, where a k-nearest table took a
  gigabyte for 20 million).

- **K6 · Stray points · Both · S · P1.** By how far a point is from its
  neighbours compared with the rest (neighbours, strictness) and by how many
  neighbours it has within a radius. Simple: on, one strength. Revo's "Remove
  Outliers" is this as a switch.
  **Built (1 December).** `strays`: light, medium, strong; light takes under
  0.5 % of a part. [Figures](docs/cleanup-measurements.md#k6).
  **Hair (9 December).** `strays` with `hair` (filters.js `strandPoints`;
  "Strands off the edges (hair)" in the step's form): the strands Revo
  Scan's fused clouds smear off a surface's open edges, as on 59c08636's
  deck and box foot. Each is dense along itself and as sparse as its
  neighbours, so neither the stray test nor K74's edge rule took them. Now:
  sparse at 8 spacings, no surface of ordinary count within those 8 (1.5 mm
  on the sink), in pieces over 20 spacings (4 mm) long, half their points
  with their nearest four along a line. A choice of its own, off unless
  asked; the check's gentler try drops it first. On the sink, strong took
  10 % of the box foot's fringe and now takes 66 %, 2.2 % of the piece in all
  (0.7 % before). Nothing of 12 made parts or their open foot is taken, and
  nothing of a surface scanned 1.6 to 2.5 times sparser than the rest.
  [Figures](docs/cleanup-measurements.md#k6).
- **K7 · Isolation · Both · M · P1.** The cloud is split into clusters.
  Simple keeps the part. Engineer has Revo's isolation rate (15 % by default
  there), a list of clusters by size, and **a click on a cluster keeps or
  removes it** before anything is applied. Revopoint's users ask for exactly
  that: its lowest setting still takes wanted pieces.
  **Built (1 December).** `isolate`, a point kept or removed whatever the
  rate; marker blocks and the mat found by shape on the Revo scans. Still: a
  part about 40 mm across with flat facets reads as a block.
  [Figures](docs/cleanup-measurements.md#k7).
- **K8 · Base and surroundings, by rule · Both · M · P1.** The table or
  turntable is the large flat the part stands on: fitted, removed with what
  lies under it. Also a plane from three picked points, and walls and
  background by distance. Each cluster is scored as part, base, loose, fixture
  or unknown, with a confidence; K33 builds on the score.
  **Built (1 December).** `far` and `base` (the foot kept), the base by three
  points, pieces scored. A clamp touching the part is left to a selection or
  K33. [Figures](docs/cleanup-measurements.md#k8).
- **K9 · Selection tools · Engineer · M · P1.** Rectangle, polygon, lasso,
  brush, connected, through or seen only, invert, grow, shrink, all, clip by
  a drawn line, the cutting plane, delete, keep only. Brush, lasso and box
  exist. Revo Scan's keys (V, M, L, U, B, C, Ctrl+Shift+I, Ctrl+Shift+T,
  Delete).
  **Built (1 December).** Rectangle, polygon, lasso, brush, piece, connected,
  grow, shrink, all, invert and the cutting plane, with Revo Scan's keys.
  [Figures](docs/cleanup-measurements.md#k9).
- **K10 · Overlap · Both · M · P1.** Where passes that did not line up lie
  over each other, the layers are found within a "vertical distance" (twice
  the point spacing by default, as Revo's appears to be) and the thinner or
  noisier one removed. Repeatable. Today this is only a warning.
  **Built (1 December).** `overlap`: 96–98 % of a doubled patch taken, nothing
  of a clean scan. [Figures](docs/cleanup-measurements.md#k10).
- **K11 · Smoothing the cloud · Both · M · P1.** One strength. Points are
  moved onto the surface their neighbours make, edges kept sharp, capped at
  half the tolerance; movement reported.
  **Built (1 December).** `smooth`, never past its limit (0.05 mm by default),
  the moves listed. [Figures](docs/cleanup-measurements.md#k11).
- **K12 · Simplify · Both · S · P1.** Uniform, to a point distance, a ratio or
  a count; or geometric, which keeps points at edges and curves (Revo's two
  methods, 40 % by default there).
  **Built (1 December).** `simplify`, uniform or geometric, to a share, a
  count or a spacing. [Figures](docs/cleanup-measurements.md#k12).
- **K13 · Marker dots on the cloud · Both · M · P1, a must.**
  - Found three ways, any that apply: by colour or intensity (the bright disc
    in its dark ring), by shape (a flat disc proud of the surface round it,
    as now), and as round holes of a marker's size with no wall behind them,
    which is what Revo Scan's "Remove Marker" leaves in a processed cloud.
  - Sizes chosen by you: 3 mm and 6 mm inner, any other up to 10 mm, and a
    removal offset in mm, as Revo Scan has.
  - **A list of every dot found**, ringed in the view: accept, reject, click
    the scan to add one that was missed. A dot cut by an edge is shown as
    doubtful instead of silently left.
  - Removed dots are **filled in the cloud** with points on the surface
    continued across, colour continued too, so meshing sees no hole and no
    bump. Forum complaints across Revopoint, Creality and Shining are bumps
    left, holes left, and markers coming back after a re-mesh.
  - Dots on the table or fixture, not on the part, go with K7 and K8 and punch
    no holes in the part.
  **Built (1 December).** Dots found by intensity, shape, colour and as holes,
  listed, cut out and filled from the ring round them; 7 of 7 raised stickers
  found. Revo Scan cuts its dots out of its clouds, so on its scans its marker
  files are read instead (K27, K52).
  [Figures](docs/cleanup-measurements.md#k13).
- **K14 · The scan check, on the cloud · Both · S · P2.** Noise, doubled
  share, spacing, coverage. Tells a raw cloud from one already fused (even
  spacing, no doubled layers) and picks the defaults for each. A scan too
  noisy or too doubled to fix is said to be so, with the advice the app
  already gives.
  **Built (1 December).** The check and Tidy it up; "too noisy to fix" past
  ±0.1 mm. [Figures](docs/cleanup-measurements.md#k14).

### Phase 2 · Cloud to mesh, and fixing the mesh

- **K15 · Meshing choices · Both · M · P1.** Quick, for a look, and Fine.
  Closed, as now, or **open**, where what was not scanned stays open. Quality
  as a triangle size in mm, and a detail-or-noise level as Revo's Low, Medium,
  High. The two methods the app has are first measured on K5's clouds against
  a reference before a third is added (decision 1).
  **Built (1 December).** Closed (the normals' surface, mended; the wrap where
  it cannot be) and open, Quick and Fine, detail and triangle size. Closed at
  Fine lies 95.4 % within ±0.1 mm on Merge_05, Revo Scan's own mesh 95.6 %;
  Quick closes on 15 million cells. Open: K60.
  [Figures](docs/cleanup-measurements.md#k15).
- **K16 · Holes, told apart · Both · M + Engine · P1.** Every hole listed and
  classed: marker hole, small gap, bore end (left open, as now), a side not
  scanned, the edge of an open sheet. Fill by size limit (diameter or
  perimeter), by a click on its rim, or all of one class; flat or curved
  (exist), **tangent** and a **bridge** across a large hole (Engine). The view
  colours what will be filled and what skipped before it is done. A large
  opening is never closed without asking; Revo Scan closing a foot's whole
  sole is the complaint this answers.
  **Built (1 December).** Fill by size, by rim or by a click, tangent, curved
  or flat; bridges; holes told apart (bore, marker, gap, not scanned).
  [Figures](docs/cleanup-measurements.md#k16).
- **K17 · Marker dots on a mesh · Both · S · P1.** For a scan that arrives as
  a mesh: today's removal, with K13's sizes, offset and list.
  **Built (1 December).** Done by K13: a mesh becomes points on import.
  [Figures](docs/cleanup-measurements.md#k17).
- **K18 · Mesh smoothing, whole and by brush · Both · M · P2.** Today's
  presets, plus strength, cap and keep-edges in Engineer. A brush with a size
  and a strength, for a rough spot (Revo's Smooth Brush).
  **Built (1 December).** Whole, or by a brush whose strokes are kept.
  [Figures](docs/cleanup-measurements.md#k18).
- **K19 · Mesh simplify · Both · S · P2.** By tolerance (exists), by ratio, by
  triangle count; the deviation it costs shown before it is kept.
  **Built (1 December).** By ratio, tolerance or triangle count, what it cost
  said as it is played. Open: K44.
  [Figures](docs/cleanup-measurements.md#k19).
- **K20 · Mesh check and repair · Both · M + Engine · P2.** Revo 6.4.5's Mesh
  Doctor: edges shared by more than two triangles, doubled and zero-area
  triangles, flipped faces, small holes, small pieces, each with its count;
  fix all or one kind.
  **Built (1 December).** Mesh Doctor's kinds and counts, and its repair: the
  plate 487 faults to 0 since Banana Scan PR 61.
  [Figures](docs/cleanup-measurements.md#k20).
- **K21 · Cut and close, mirror, scale, flip · Engineer · S · P3.** The
  engine's tools given controls. A cut at a height that closes the cut is
  asked for on Creality's forum.
  **Built (1 December).** Cut (closed or not), mirror, flip; scale as a step
  on the cloud. [Figures](docs/cleanup-measurements.md#k21).
- **K22 · Save · Both · M · P1.** Cloud: PLY (binary, colour, normals), XYZ,
  ASC, PTS, PCD, E57. Mesh: STL, PLY, OBJ, 3MF, GLB. The report as PDF and
  JSON: the steps, the counts, the movement, what is inferred. **Model this
  part** starts a normal run from the cleaned scan.
  **Built (1 December).** The mesh as STL, 3MF, OBJ, PLY or GLB, the cloud as
  PLY, XYZ, ASC, PTS, PCD or E57 (read by libE57Format too); Model this part;
  the report as JSON and PDF. A cloud as OBJ too since 3 December (K55).
  [Figures](docs/cleanup-measurements.md#k22).
- **K23 · One click · Simple · M · P1.** The whole of phases 1 and 2 with the
  defaults K14 picked, the before-and-after view and the list of lines.
  **Built (1 December).** Make the mesh in one undo; Compare.
  [Figures](docs/cleanup-measurements.md#k23).

### Phase 3 · Aligning and merging scans

- **K24 · Several scans in one job · Both · M · P1.** Clouds and meshes, each
  with its own pose, colour, show or hide, and a lock. A pose can be copied,
  saved, and used again on a finer export of the same scan. Revopoint's forum
  calls a kept alignment one of its most requested features.
  **Built (1 December).** Poses, colours, show and hide, locks, kept by the
  scans' names; a mesh kept as scanned.
  [Figures](docs/cleanup-measurements.md#k24).
- **K25 · Automatic alignment · Both · L · P1.** A rough fit by shape, then a
  fine fit, on all the scans together with the error spread over them, not
  pair by pair. It reports overlap, the fit's error and whether the answer is
  ambiguous (a symmetric part), and refuses rather than guess. Revo Scan
  takes up to 9 scans and needs 10 % overlap; match both.
  **Built (1 December).** Rough fit by shape, fine fit, the error spread;
  refused with the reason, and a refused fit offered. On Revo's merges, right
  wherever it placed a scan. Still: the thin L (K57) and the sample (K58).
  [Figures](docs/cleanup-measurements.md#k25).
- **K26 · Three-point alignment · Both · M · P1.** Two panes, numbered pairs,
  three or more, refused if they lie in a line. The preview moves from the
  third pair on, each pair shows its own error, a point can be dragged, and
  picks snap to hole centres and markers. A fine fit after it is optional.
  **Built (1 December).** Pairs side by side, the gap of each, a pick dragged,
  picks snapped to dots and holes.
  [Figures](docs/cleanup-measurements.md#k26).
- **K27 · Marker alignment · Engineer · M · P2.** K13's dots matched between
  scans by the distances among them, automatically or by picking three marker
  pairs; a Revopoint global-marker PLY read in. Creality and Shining have
  this; Revo Scan 6 dropped it and its users miss it.
  **Built (1 December).** By the dots, by three marker pairs, and by Revo
  Scan's marker files (each scan's and a global frame). Markers place the mat,
  not the part (K59); a global-marker PLY was never among the scans.
  [Figures](docs/cleanup-measurements.md#k27).
- **K28 · Nudge, and the part's axes · Both · S · P2.** Arrow keys, the gizmo
  and typed values, as Revo's Transform Model. Fit a flat and make it the
  base, pick the origin: the axes check, opened to a cleanup job.
  **Built (1 December).** The gizmo, the arrow keys, typed values; Set the
  axes. [Figures](docs/cleanup-measurements.md#k28).
- **K29 · What you approve is what you get · Both · S · P1.** The merge uses
  the previewed pose and aligns nothing again. A colour map of the gap
  between scans, and the overlap share, live. Revo Scan's merge re-aligns on
  "Generate Model" and can come out skewed with no warning.
  **Built (1 December).** Every alignment a proposal, kept in one undo; the
  merge uses the poses kept; colour by gap.
  [Figures](docs/cleanup-measurements.md#k29).
- **K30 · Merge · Both · M · P1.** Of cleaned scans, not raw ones. Where
  scans overlap the better-seen layer is kept (K10 across scans); points
  outside the overlap are not touched. The merged cloud is a new result and
  the scans stay.
  **Built (1 December).** `merge`: the better-seen layer kept where scans
  overlap. [Figures](docs/cleanup-measurements.md#k30).
- **K31 · Point pairs for mesh pieces · Both · S · P2.** "Scanned in pieces"
  passes K26's pairs to the engine, which already takes them.
  **Built (1 December).** In the API, and from 3 December through a cleanup (K54).
  [Figures](docs/cleanup-measurements.md#k31).

### Phase 4 · AI

The model's answers on test scenes and on five Revo scans are in the
[figures](docs/cleanup-measurements.md#phase-4).

Phases 1 to 3 work with no model at all. AI adds judgement where rules run
out, and only ever proposes lines in the list of steps.

- **K32 · Pictures of a cloud · Agent · M · P1.** Drawn by the service, with
  no window needed: six views and close-ups, clusters coloured and lettered,
  a scale bar.
  **Built (1 December).** Six views and close-ups drawn by the service, pieces
  lettered. [Figures](docs/cleanup-measurements.md#k32).
- **K33 · Which of these is the part? · Both · M · P1.** The model set up in
  the app gets K32's pictures, K8's table of clusters and your description of
  the part, and labels each cluster: part, table, clamp, hand, putty,
  background, fixture. Where the rules and the model agree and are sure,
  Simple applies it. Where they differ it asks once, with a picture: "Is this
  your part?"
  **Built (1 December).** The model labels each piece; one is taken only where
  it and the rules agree. On five Revo scans it found the part in each.
  [Figures](docs/cleanup-measurements.md#k33).
- **K34 · Ask in words · Both · M · P2.** "Take off the clamp on the left",
  "that hole at the top is real, leave it open", "smooth only the flat face".
  Each becomes a line in the list.
  **Built (1 December).** Words become steps, checked and shown before they
  are kept. [Figures](docs/cleanup-measurements.md#k34).
- **K35 · A cleanup assistant, and tools for your own agent · Agent · L · P2.**
  The steps as tools (`cleanup_state`, `cleanup_render`, `cleanup_apply`,
  `cleanup_undo`, `cleanup_finish`) for the app's model, within the turn and
  spend limits a run has now, and over the app's MCP server as
  `scan2cad_clean`.
  **Built (1 December).** Five tools for the app's model, and `scan2cad_clean`
  over MCP. [Figures](docs/cleanup-measurements.md#k35).
- **K36 · A second look at doubtful places · Both · M · P2.** Holes the rules
  cannot class, dots marked doubtful, a region both smooth and noisy: the
  model sees a close-up and says which it is and why. The answer is shown as
  a suggestion.
  **Built (1 December).** Doubtful dots, open rims and rough patches numbered
  on close-ups; each answer a suggestion with its step.
  [Figures](docs/cleanup-measurements.md#k36).
- **K37 · Click to select an object · Engineer · L · P3, a trial.** A local
  segmentation model (Segment Anything 2, Apache licence) on pictures of the
  cloud, its mask carried back onto the points. Tried only if K33 leaves
  misses (decision 2).
  **Dropped (3 December, decision 2).** K33 found the part on each of five
  of your scans; taken up again only if a scan turns up that K33 gets wrong.
  [Figures](docs/cleanup-measurements.md#k37).

**The fences.** Off by one switch. With a cloud model, pictures of the part
leave the machine, as in modelling now, and the page says so; a local model
keeps them here. Spend counts against the run's limit.
**Done (1 December):**
- The switch is "Use the AI model here" in the cleanup's panel (Settings
  `pipeline.cleanAi`). The AI model switched off hides the panel.
- The panel says where the pictures go, and when a model cannot see them.
- Each call's spend is counted on the part and the month. A paid model is
  refused once the month's limit is reached.
- A model set up as your own agent sends you to `scan2cad_clean` instead.

No product read for this plan offers AI cleanup of an already-fused cloud:
theirs is all at capture, in texture, or for bodies.

### Phase 5 · Ease of use

- **K38 · Presets · Both · S · P2.** Draft, Standard, Fine detail, and your
  own, kept per scanner. Asked for on Revopoint's forum.
  **Built (1 December).** Draft, Standard, Fine detail and your own, the last
  used offered per scanner. [Figures](docs/cleanup-measurements.md#k38).
- **K39 · Many at once · Both · M · P2.** The Inbox, `scan2cad --clean`, and
  Select in the window. Revo Scan 6 took batch processing out.
  **Built (1 December).** In the window, the inbox's `Clean` folder, `scan2cad
  --clean`. [Figures](docs/cleanup-measurements.md#k39).
- **K40 · The guide and the languages · Simple · M · P2.** A guide topic; the
  page in the app's ten languages.
  **Built (1 December).** Two guide topics; every text in the ten languages.
  To read again before shipping (K56).
  [Figures](docs/cleanup-measurements.md#k40).

### Phase 6 · After the review of 2 December

The plan read whole against the code (`dev`, 1d480e1). What is built is
said on each item and in [Where it stands](#where-it-stands).
In three groups: what is wrong now, what is missing, what could be better.

**Wrong now**

- **K41 · The report's drawn-across figure · Both · S · P1.** The report
  says 0 mm² drawn across for a closed mesh. The closed mesh's words changed
  on 2 December ("N mm² (27.7 %) drawn across") and `cleanreport.js` still
  looks for "N mm² drawn across", so it finds nothing. The area is passed as
  a number, not read out of words, and a test holds the report to the mesh's
  own figure. This is the guessed surface the accuracy rule says must be
  shown.
  **Built (2 December).** The mesh keeps the area as a number and the report
  reads it. [Figures](docs/cleanup-measurements.md#k41).
- **K42 · The plan brought up to date · S · P1.**
  - The header says nothing is built.
  - K5, phase 1 and phase 4 say your own scans are still to come; they came
    on 2 December (decision 4).
  - The parity table says what the app had before the work ("have, at two
    fixed sizes", "have brush, lasso, box"): each row says what is built.
  - A table at the top, one row an item: built or not, and what is open on
    it. One list of the open problems (those this phase names, and each
    "Still" and "Not done" in the items).
  - The measurements moved to `docs/cleanup-measurements.md`, each item
    keeping its outcome in a line or two.
  **Built (2 December).** The table and the open problems at the top; the
  stale lines and the parity table as built; every item's figures moved word
  for word to [docs/cleanup-measurements.md](docs/cleanup-measurements.md),
  each item keeping its outcome in a line or two (854 lines here, from
  about 1,400).
- **K43 · Decisions 1 and 2 settled · S · P1.** Both wait on results that
  are in.
  - Decision 1 still recommends a third way to mesh. Closed by its normals
    at Fine now lies 95.4 % within ±0.1 mm on Merge_05, Revo Scan's own mesh
    95.6 %. Recommended: not needed, closed.
  - Decision 2 (K37, a local segmentation model) waits for K33 on real
    scans. On five of them the part was found in each (phase 4).
    Recommended: K37 dropped, unless a scan turns up that K33 gets wrong.
  **Settled (3 December),** as recommended: no third way to mesh, and K37
  dropped.
- **K44 · The accuracy rule and mesh simplify agree · Both · S · P1.** The
  rule says a step that would pass the cap stops and says so. Mesh simplify
  (K19) says "past ±0.1 mm" and carries on. Either it stops at the cap
  unless told to go past it, or the rule says which steps only warn. Every
  step that moves points or the mesh is read against the rule (smoothing,
  hole filling, simplify, the triangle size).
  **Built (2 December).** The rule says which steps stop at a cap (those
  that move the surface of their own accord) and which do what you sized and
  say so (reductions). The report gives each simplify's largest stray and
  says "reduced past ±0.1 mm, as asked" where a simplify or the triangle
  size passes the spec, at the top of its accuracy part too; the mesh's line
  on the page says it for the triangle size, as the step's line already did
  for a simplify. Test in cleanreport.test.js.
- **K45 · Quick is quick again · Both · M · P2.** "Quick, for a look" took
  75 s on the cap after its grid was made finer, most of it Mesh Doctor on
  twice the triangles (302 faults mended).
  - What kinds those faults are is read first.
  - Those the surface's own making causes are mended where it is made
    (`closecloud.js`), so Mesh Doctor only checks.
  - A closed mesh is reduced by tolerance by default (K19), for files of
    15 and 33 MB.
  - Aim: Quick's mesh on the cap in 40 s or less, at the 96.0 % it has now.
  **Built (3 December).** The faults were 282 crumbs (pieces apart from the
  skin, under 3 mm across) and 20 triangles with no area, where the surface
  passed through a grid node and the cells round it all put their vertex on
  it. Each crumb is now taken where the surface is made, each vertex held a
  hundredth of a cell inside its own cell, and each quad cut along its
  better diagonal (`closecloud.js`): Mesh Doctor finds nothing, so there is
  no mending and no second check. On the cap the steps after closing take
  6 s where they took 23. The cap at Quick lies 96.2 % within ±0.1 mm;
  63920be9 93.3 %, e529f51d 88.2 %, Merge_05 93.7 %, none worse. The
  closing itself took 19 to 40 s on the cap as the machine was busy (19 s
  every time on its own), so the whole mesh is 30 to 50 s.
  [Figures](docs/cleanup-measurements.md#k45).

**Missing**

- **K46 · A bench on the Revo scans · M · P1.** Nothing in `server/bench`
  or the tests reads `testdata/revo`. Every figure on a real scan in this
  plan came from scripts in a temporary folder, which a restart clears, so
  none can be made again.
  - `server/bench/revo.mjs`: the scans cleaned, meshed open and closed at
    Quick and Fine, the merges aligned; each mesh against its cloud (within
    ±0.1 mm, median, 95 %, the share over 1 mm from any point, faults,
    time).
  - Its figures kept in a file, so a change is read against the last run.
  - It says so and stops where `testdata/revo` is not there (it is out of
    the repository).
  - One scan at a time, as the tests are.
  **Built (2 December).** `server/bench/revo.mjs`: mesh, align, compare; it
  gives the plan's figures again. [Figures](docs/cleanup-measurements.md#k46).
- **K47 · A part of known size, scanned · M · P1.** The figures on real
  scans say how closely the mesh follows the points, not whether a size is
  right. Only the bench's plate has a true size (its bore read Ø7.99 for
  Ø8). A part with measured sizes (a gauge block, a ground pin, a bored
  plate, or the ball bar being made for the capture plan) is scanned,
  cleaned with each preset and meshed; its sizes are read off the result
  and held to the spec, ±0.1 mm and ±0.5°. Needs your part and its sizes
  (decision 7).
- **K48 · The guessed surface marked on the mesh · Both · M · P1.** Of a
  closed mesh, 14 to 48 % is drawn across what was not scanned, and filled
  holes and dots are made up too. The report gives areas; the mesh says
  nothing.
  - Each triangle is marked scanned or made up, by its distance from the
    points.
  - The view colours it, and colours the mesh by its distance from the
    cloud.
  - The mark goes out with the mesh where the format has a place for it
    (colour in PLY, GLB, 3MF and OBJ; STL has none, and the report says so).
  - "Model this part" carries it, so a run does not fit features to a guess.
  **Built (2 December).** Each triangle is made up where its middle lies
  further than a reach from every cleaned point: twice the spacing, or 1.2
  triangles across where the mesh is the coarser (`cloud/madeup.js`). The
  marks are kept beside the mesh, a byte a triangle
  (`GET …/clean/madeup`); the view colours those triangles amber and the
  mesh's line says the share ("43.1 % made up rather than scanned, in
  amber" on 63920be9, Quick, closed: 5,283 mm², of which 3,814 drawn
  across). The PLY, OBJ and GLB carry the colour, amber and grey; the
  report gives the share and says the STL carries none; the 3MF does since
  24 December (K53).
  Open: the mesh coloured by its distance from the cloud.
  **Carried into the modelling (24 December).** The part made from a cleanup
  ("Model this part", or a scan cleaned whole before its run) is modelled
  from the mesh without the sides and wide holes drawn across
  (`cloud/onlyscanned.js`): left open to the last points, as a point cloud's
  unscanned side is, and the report says how much. The cleanup's own mesh and
  files stay whole. A mesh cut, mirrored, joined or thickened by hand, or kept
  as scanned, goes as it is: what lies off its points is meant. So does the
  other side brought across a mirror plane (K91), asked for by the person. The bench's
  plate and bracket, their undersides not scanned, built by the built-in
  route from their points closed all round and from the same mesh so left
  open: 75.6 and 97.3 % of the mesh within ±0.1 mm for the plate, 83.1 and
  97.8 % for the bracket. The bracket's sizes in tolerance went from 4 to 5
  of 7, the plate's stayed 7 of 8. Not mended: the skin runs on past the
  last points by 0.6 mm, so the thickness to the side not scanned is that
  much too large either way. Not tried on a real cleanup, nor with an AI
  model.
- **K49 · An audit of the cleanup's code · M · P1.** The audit of
  30 November was written before any of this, and does not name it: 27
  files and about 8,500 lines in `server/src/cloud`, `public/clean`, the
  routes under `/api/jobs/{id}/clean`, the inbox's `Clean` folder,
  `scan2cad --clean`, `scan2cad_clean` over MCP, and what reads files a
  stranger made (`markerfile.js`, the colour readers, mesh import) or
  writes them (`e57write.js`). The same heads as that audit, its findings
  added to it.
  **Done (3 December).** [Section I of the audit](AUDIT-2026-11-30.md#i-the-cleanup-cleanupmd-k49-2-to-3-december):
  18 findings, three P1, all in reading a stranger's mesh (a PLY that hung
  the service, a 3MF that unpacked to gigabytes, a face that ran it out of
  memory); those and four smaller ones fixed. Open: five P3s
  (C8, F7–F10). **C1, C2, F5 and F6 fixed (23 and 24 December)**: the
  work of a step bounded and what the page asks for stoppable, one worker
  at a time; each step in `clean.json` once; the work of matching markers
  bounded; and an E57's pages and packets held to the standard's sizes.
- **K50 · Clouds without normals, measured · S · P2.** The closed mesh
  rests on the normals, and every Revo scan brings its own. The Revo scans
  with their normals taken off (as an XYZ export has none) are meshed, and
  held against the same scans with them: within ±0.1 mm, faults, and thin
  walls most of all, where a normal turned the wrong way closes the wrong
  side.
  **Done (3 December).** `bench/revo.mjs --no-normals` takes the normals out
  of each scan before it goes in. The four scans at Quick, closed, came out
  as with their normals: within ±0.1 mm the same to 0.2 points, no faults,
  the area drawn across the same to 7 %, and the cap's thin shell closed on
  the right side. Guessing the normals cost 3 to 18 s
  ([measurements](docs/cleanup-measurements.md#k50)).
- **K51 · Large clouds and large parts, measured · L · P2.** The target is
  20 million points on 16 GB and the view over 30 frames a second. Measured
  so far at 20 million: reading, a step and a selection.
  - The check, Tidy, alignment, the merge and the mesh at 20 million (Tidy
    took 49 s on 2.2 million).
  - The view's frames a second, never measured.
  - Meshing takes 3 million points at most and its grid is bounded over the
    part's box: a part 300 × 200 × 100 mm gets cells of about 0.6 mm at
    Fine. What a large part loses is measured, and said in the mesh's note.
  - See K60 for the grid.

  **Done (3 December).** A part 300 × 200 × 100 mm in two scans of 10
  million points each, 20.1 million in all, through every stage: 3.5 GB at
  most, well within the 16 GB aimed at. Reading 4.2 s, the check
  35 s, alignment 6.6 s, the merge 44 s, Quick's mesh 26 s and Fine's
  189 s; stray points the slow one, 310 s. The view holds 600,000 points
  whatever the scan, loads them in 85 ms and draws at 144 frames a second
  (the display's rate). Found on the way and fixed: a scan's spacing was
  read off a sample and came out 1.2 to 3 times too wide on large scans,
  which set the smoothing's size and the made-up marks' reach; stray
  points asked cell by cell, a quarter quicker. The mesh's note now says
  how many points it was made from and the grid's cell where coarser than
  the points: Fine on this part, 2.1 of 14.6 million points on a 0.34 mm
  grid. [Figures](docs/cleanup-measurements.md#k51).
- **K52 · Marker files for dots and holes · Both · M · P2.** Only
  `align.js` reads Revo's marker files. They also say where every marker
  was.
  - A marker on the part marks its hole as a marker's hole (K13, K16), in
    place of telling it by its shape.
  - The dot finder measured on the real scans against them: found, missed,
    wrong. So far it is measured on the bench's plate only, and on nine
    Revo scans it found none.
  **Done (3 December), the second half.** On the 39 Revo scans with a
  marker file, 714 markers lie where the scan has points: none found, none
  found wrongly. Revo Scan leaves nothing of a marker: it lays a flat disc of
  points 11 mm across in its place, the same layout every time, flat where
  the part is curved. The markers step now reads the scans' own marker
  files (`files`, on by default), placed by each scan's pose, and takes each
  listed disc and fills it from the surface round it; the scan check counts
  those on the part, and the dot list shows them "from its marker file".
  The discs off the surface round them, median, before and after, on six
  scans: 0.131 to 0.013 mm, 0.055 to 0.010, 0.033 to 0.011, 0.031 to 0.021,
  0.014 to 0.004, and one worse, 0.075 to 0.102 on 8 markers
  ([measurements](docs/cleanup-measurements.md#k52)).
  **Done (24 December), the first half.** Revo Scan does not always fill
  them: six of its clouds have 104 holes 11 mm across in the part where a file
  lists a marker, and five of its meshes have the rims of 107. Where every scan has its marker
  file, a mesh's hole is a marker's when a listed marker lies in its middle,
  and no other is, whatever its shape: on Revo's 41 meshes with holes, 107 of
  107 told and 2 more called so that the edge of the scan cuts (by shape, 64
  told and 1,504 others called markers' holes). On a cloud the markers step
  now fills such a hole from the surface round it, where that goes round it:
  104 of 104, the rest lying at a scan's edge. Filled holes cut where the
  surface was known lay 0.023 mm off it (median of 179); where the ring round
  one does not lie on one curve it is listed as doubtful. Not tried: files of
  another maker than Revo.
- **K53 · Colour on the mesh · Both · S · P3.** The points keep their
  colour (K2); `meshing.js` gives the mesh none. Checked first; then each
  vertex takes the colour of the points nearest it, written in PLY, GLB,
  3MF and OBJ. Not texture, which stays out.
  **Built (3 December).** Each vertex of the PLY, OBJ and GLB takes the
  colour of the nearest cleaned point within the made-up reach
  (`madeup.js` nearestColours); a vertex of a made-up triangle stays amber
  (K48), one with no point near the scanned grey. **The 3MF (24 December)**
  is the app's own now, not the engine's (`cloud/threemf.js`): it carries the
  same colours a corner, amber where made up, or the scans' picture where
  there is one (K63), by the format's materials extension. A copy at another
  scale (K90) is still the engine's, without colour. *Not tried:* a slicer or
  another program opening it. Open: the view, which shows the mesh grey and
  amber.
- **K54 · A page to pick pairs for mesh pieces · Both · S · P3.** K31 is in
  the API only. "Scanned in pieces" gets K26's two panes.
  **Built (3 December), through a cleanup (your choice of the two ways).**
  Where a piece was not placed by its shape, the part's page offers "Place
  the pieces": they open in a cleanup of their own, linked to the part,
  where they are placed by shape, marker dots or three points on each side
  by side. "Use these places for the part" turns the places into the
  part's pairs (four spread points a piece, exact, a calibration's stretch
  per axis put in as the run puts it), and the next build merges them so.
  On a box in two halves, alike enough that the shape search laid the
  underside on the top (100 % "on it", nothing added): placed from the
  pairs, 20 % on the top at 0 mm RMS and 8,000 triangles added.
  [Figures](docs/cleanup-measurements.md#k54).
- **K55 · A cloud as OBJ · Both · S · P3.** Revo Scan writes a cloud as
  OBJ; the parity table points at K22, which does not.
  **Built (3 December).** OBJ among the cloud's files (the page's Points
  row, `cloudFormats`): its vertices only, each with its colour as 0–1, as
  Revo Scan and CloudCompare write and read them.
- **K56 · Shipping it · M · P1.** The plan ends at the code.
  - The engine in an installed app must hold Banana Scan's pull requests 59
    to 61 (tangent fill, bridges, Mesh Doctor). The last engine package was
    built on 30 November, before they were pinned: checked, and a new one
    made.
  - The version, the installer and its release; the changelog's Unreleased
    entries under it.
  - The guide's two topics read against the app as it is now (the closed
    mesh, Quick's time, refused fits offered, marker files).
  - The ten languages' texts added since 1 December.
  **Checked (2 December).**
  - **The engine:** no package is needed. The cleanup ships only with a new
    app, and the installer builds from the pin only (`engine.json`, at
    e5354fb when this was written; the file itself says where it is now). The
    last release, 0.11.7, has e3df7e8 and no cleanup.
  - **The guide:** the two topics still hold. A third, "Meshing and aligning
    in a cleanup", says what a closed mesh draws across, Quick and Fine, the
    three ways to align, Revo Scan's marker files, and a fit offered "not
    placed for certain"; in the ten languages, seen in the app's Guide.
  - **The languages:** every text since 1 December is in the ten (the
    translations' test passes).
  - **Yours:** the version (0.12.0 is tagged, with no release; main takes version changes only),
    the installer, and its GitHub release with the changelog's Unreleased
    entries under it.

**Could be better**

- **K57 · The thin L turned over · Both · M · P1.** A 2.5 mm plate with a
  wall at one end, turned over between scans, is placed 135 mm off in 1 try
  of 4, and is not refused. It is the one wrong answer the alignment gives
  without a doubt said; every other is refused or offered. Either placed
  right, or refused: a fit whose two scans face the same way over most of
  what they share, on a thin part, is the turned-over one.
  **Built (2 December).** A fit that lays the two scans side by side, each
  mostly outside the other's extent, is fitted the other way round as well,
  and doubted where that way doubts it or lands elsewhere. Of 16 tries of
  the thin L at three poses, none is placed wrong now (2 were, 135 mm off);
  one is placed, 0.03 mm off. The five Revo merges place exactly as before.
  Found on the way: a 1 mm sheet seen from both sides is placed 1 mm off, its
  two faces laid as one; and the fit offered for a thin L refused is often
  40 to 135 mm off. Test in align.test.js.
  [Figures](docs/cleanup-measurements.md#k57).
- **K58 · Alignment steady whatever the sample · Both · M · P2.** One pair
  fitted 62 % in common with one sample of points and 7 % with another. The
  spacing comes from the largest scan; from the smallest, the median and
  between, each did worse somewhere (K25).
  - Tried and not kept: a spacing for each pair, from the two scans fitted.
  - Tried and not kept: the base taken out of each scan before it is
    described (the cup's turntable is what coarsens the others).
  - A fit made from two or three samples, and called doubtful where they
    disagree.
  **Done (3 December).** Each pair is fitted from two samples, a third
  where they land apart, and the fit two agree on is taken; where all three
  land apart, the best is offered, not placed. The best-scored sample was
  tried first and was wrong: the D-shaped plate's right fit reads 8 %
  inside the other and scores below a wrong one. Over four seeds the plate
  is now right each time (two of four before), the cap's offered fit 1.2 mm
  off at worst (6 mm), Merge_05 and Merge_01 unchanged; the cup under one
  seed offers its scans where it placed one. Aligning takes 30 to 60 % longer
  ([measurements](docs/cleanup-measurements.md#k58)). **The spacing for each
  pair and the base taken out first were tried on 25 December and not kept:**
  over 18 samples the first offered the cap's right fit once where it is
  offered 10 times now, and the second changed the cup only by holding another
  scan still. Under some samples the shape alone placed a scan wrong, the
  cup's in 2 of 18 and the plate's in 1.
  **Mended (25 December).** The cup: where two scans share little (11 %, the
  turntable), five or ten points passing inside told one turn from the next,
  and the fit was called sure; two fits are now told apart so only beyond what
  a count of that size scatters. The plate: a wrong fit that passed through
  nothing kept the right one, reached by turning over the one that did pass
  through, from being tried. In 36 runs each, the first 18 those above, none
  is wrong (3 were) and none that was placed right is lost; none in 36 still
  leaves room for one in twelve
  ([measurements](docs/cleanup-measurements.md#k58-mended)). Left: the cup's
  turn is told by its markers alone, without them it is offered at any turn;
  one cap in 18 is offered turned the wrong way, as before.
- **K59 · A part moved on its mat, said · Both · S · P2.** Markers place
  the mat, not the part: the cap and the D-shaped plate were turned over
  between scans, the markers matched at 0.06 mm, and 3 % of the cap lay on
  the other scan. After a marker fit, the share of the scan on the others
  is read; where it is low the page says the part was moved on the mat, and
  the fit by shape is offered in its place.
  **Done (3 December).** After a marker fit each scan placed carries
  `onOthers`, the share of it within three spacings of the others, and
  `moved` under 0.2. On the Revo scans: the cap turned over, 4.6 %, said;
  Merge_01's pair, the part left where it was, 55 %, not said. The page
  shows the scan in amber with "Align automatically" beside it, which laid
  the cap 54 % on the other by its shape
  ([measurements](docs/cleanup-measurements.md#k59)).
- **K60 · A grid only near the surface · Both · L · P2.** The closing grid
  is laid over the part's whole box, 12 bytes a cell, so a thin shell and a
  large part get a coarse cell (K15, K51). Cells kept only within a few
  cells of the points would let the cell be 1.5 spacings on any part, in
  the memory Fine uses now. Measured on the cap (its shell 5 % filled at
  Fine) and on the largest Revo scan before it is kept.
  **Done (3 December).** The grid is kept in bricks of 6 × 6 × 6 nodes
  within reach of a point, or whose corners' winding number crosses a half
  (a side drawn across), and each brick below one of those; every other
  brick is one side whole. Near the surface is a few per cent of the box:
  the cap at 0.35 mm, 6 million cells of 44 million; the largest Revo
  scan (b33f7c38, 280 mm) at 0.17 mm, 72 million of 3,335 million. Quick
  closed on the bench's four scans, against the last run: the cap 96.2 to
  99.0 % within ±0.1 mm, 63920be9 93.3 to 99.1, e529f51d 88.2 to 100,
  Merge_05 93.7 to 96.4; the mesh over 1 mm from any point 16 to 4 % on
  the cap; no faults. Two to ten times the triangles, and the closing 7 to
  47 s ([measurements](docs/cleanup-measurements.md#k60)). The first try
  read the winding number at every second brick's corners and left a seam
  open on 63920be9 (62 edges); read at every brick's, none.

### Phase 7 · Any scanner's captures (6 December)

Your word of 6 December put this work first: cleaning, aligning and
meshing what any maker's scanning program saved (Revo Scan, Creality Scan,
Shining's EXStar and the like), every format, every tool those programs
have, and a strong one-press conversion; with the lasso to clear stray
points and an item picked by a click so that all but it can be deleted.
The order, the formats table and the tools table are in `CAPTURE.md` under
"The order now"; the makers' projects are its Y115 to Y119. All of
these are built since but K67.

*Everything in and out.*

- **K61 · Every format in · Both · M · P1.** Read as well: GLTF and GLB
  meshes, FBX (Revo Scan writes both), clouds as plain text or CSV with any
  separator and a header line, Shining's P3 marker file (with the cutting
  plane it can hold) and Creality's marker file, each used as Revo Scan's
  `.mkf` is (K27, K52). A textured OBJ or PLY keeps its picture to the
  view. Shown by one file of every format, from each program that writes
  it, read without a fault, its colour and normals kept.
  **Built (7 December).** What is read now:
  - GLTF and GLB: every mesh in the scene, moved by its nodes, its normals,
    its colour (COLOR_0, else its picture). Metres, by the standard, unless
    you chose units. Y up turned to Z up, as Blender does. A compressed one
    (Draco, meshopt) is refused in words.
  - FBX, binary and text: its unit from the file, into mm; its models'
    moves; its normal and colour layers; its picture, packed in or beside it.
  - OBJ: its vertex colour, its normals, and its MTL's picture.
  - PLY: a picture named in its header, by its vertices' UVs or its faces'.
  - A picture's colour goes on each vertex, the mean of its corners'. So a
    textured scan shows its colour in the view. The picture itself is not
    kept through the steps (K63). PNG and JPEG are read; a progressive JPEG
    is refused in words.
  - Text and CSV: tab, semicolon, bar, comma or spaces; decimal commas;
    quotes; a header line naming the columns in any order.
  - Marker lists, used as an .mkf is (K27, K52): Shining's .p3, and a .txt,
    .asc or .csv with "marker" in its name (Shining's
    `*_markers_project.asc`, Creality's). A P3's plane is kept in the data
    only; cutting by it is K66's.
  - In the part's run, GLTF, GLB and FBX are written as a PLY for the
    engine, which does not open them.

  Shown: Blender 5.0's own OBJ, GLB, glTF and FBX exports (a cube with
  vertex colour, and one with a picture) read whole, with their normals
  and colour, at the right size; a text FBX as Autodesk describes it; a
  PLY with a picture both ways; five kinds of CSV and text; a real Revo
  scan and its .mkf as before (`server/test/formatsin.test.js`).

  **Guesses, waiting for your samples.** No Creality or Shining file
  exists here. The P3's layout is not published: Shining's manuals say only
  "marker position" and that it "can also contain the cutting plane". It is
  read as text, a marker a line (x y z, a number before and a normal after
  where there are), a line with "plane" in it the plane; a binary one only
  if it has the .mkf's layout. Creality Scan exports "global marker points
  files" (its 4.1.1.10 notes), of a kind not stated: a text file with
  "marker" in its name is read the same way. Revo Scan's FBX and GLB were
  not seen: their units and axes are a guess (FBX by its own unit; glTF in
  metres, Y up).
- **K62 · Every format out · Both · M · P2.** GLTF beside GLB, FBX, LAS,
  and the markers as P3 and as Revo Scan's own file, so a cleaned scan goes
  back into the maker's program or on to another.
  **Built (7 December).** In "Files to write":
  - GLTF: one file, its data inside it. GLB and GLTF now carry each
    vertex's normal, and stand Y up as glTF does.
  - FBX: binary 7.4, in mm, Z up, a normal and a colour a vertex.
  - LAS 1.2: metres, to the micrometre; with colour where there is some.
  - Markers, a row of their own: P3 and MKF. The markers a markers step
    took off, else those found and listed; each with its marker file's
    normal, or the surface's under it. A scan with none writes none, and
    says so.

  Shown: each read back by the app's own readers; the FBX, GLTF and GLB
  opened in Blender 5.0 at the right size, upright, with their colour
  (`server/test/formatsout.test.js`). The P3 is written as text, the way
  it is read here: whether Shining's programs take it is not known until a
  sample is checked. The MKF keeps only what is known of Revo Scan's
  records (centre and normal); the rest is left zero, and Revo Scan
  reading it back is not yet tried.
- **K63 · Texture · Both · L · P2.** Left out on 1 December; all three
  programs have it. In three parts, each useful alone: a textured mesh
  keeps its picture through the steps that move no triangle, and has it
  laid on again after those that do; a texture made here from the colour
  pictures a project keeps (Revo Scan's projects scanned in colour hold
  them); brightness and contrast. Point colour stays as it
  is (K2, K53).
  **Built (7 December): the first and third parts.** The cleanup still
  works on points; the texture is put back when the mesh is written
  (`server/src/cloud/texture.js`, in a worker). The scans that came
  textured are read again a triangle at a time with their UVs (OBJ by its
  MTL, PLY by its TextureFile, glTF and GLB, FBX by its material's
  texture, embedded or beside it: `readMesh(file, { uv: true })` and
  `plyTexture` in `meshread.js`), placed as the cleanup places them, their
  pictures put side by side in one (8192 a side at most). Each triangle of
  the mesh written whose three corners are a scan triangle's very numbers
  (the mesh as scanned, K24, where no step moved it) keeps that triangle's
  UVs; any other (made again, smoothed, filled) gets a square of its own
  in a new part of the picture, under the scans', each pixel the colour of
  the scan's surface nearest it (at most 16 million pixels, 3 to 32 a
  side a triangle). Brightness and contrast (−100 to 100) are set on the
  picture last; the points' colours are not touched. Written: OBJ with an
  MTL and the PNG beside it, PLY naming the PNG with each vertex's s t,
  glTF and GLB with the picture inside (no COLOR_0 then, which a viewer
  would multiply by), FBX with the picture inside its Video and named; since
  24 December the 3MF with the picture inside (K53). A vertex on a seam of the picture is
  split, its normal shared. In the page: "Texture from the scans'
  pictures" (on), Brightness and Contrast under "Files to write", and the
  mesh's line says how many triangles kept their own and how many were
  laid on again. Tried on Blender's textured cube (`test/texture.test.js`):
  each format reads to the same UVs a triangle; the mesh as scanned keeps
  all 12; moved 0.001 mm, all 12 laid on again with the same colours; made
  again finer (768 triangles) and written in all five formats, each read
  back with the same colours, glTF and FBX with the PNG taken away. Made
  up, a 180,000-triangle surface laid on again in 27 s (125 s before the
  scan's triangles near each were pruned to those that can be nearest).
  Not yet: no textured scan from a scanner has been through it (none in
  `testdata`, and Revo Scan's textured export is among the files asked
  for); the view showed the mesh in its flat colour (shown textured since
  9 December, below). For the
  second part, looked at on 7 December (`docs/capture-frames-file.md`, "The
  colour pictures"): each frame keeps a 1600 × 1200 JPEG, and how it falls
  on the frame's points is known from the project's own camera files,
  checked against the colours the frames store (5.6 to 7.4 of 255 apart).
  The picture and the stored colours differ in order: it was first taken
  that the stored ones were blue-first, but Revo Scan's own textured
  export and preview of the larger project show the part amber where the
  pictures, as they decode, show it blue. So the pictures are the ones
  kept blue-first, and the stored colours are red, green, blue as kept.
  **Built (7 December): the second part.** A scan taken from a Revo Scan
  project (as it is, or fused again here) records beside its job where it
  came from (`capture-source.json`: the project's folder, the scan, the
  frames file's size and time, the frames the fusion left out or placed
  again). When the mesh is written and no scan came textured, that
  project's frames are read again, if it stands as it was
  (`server/src/capture/frametexture.js`, in the worker). The colour camera
  is slower than the depth: a picture repeats over two or three frames
  and was taken a frame or two after the first it is kept with. By its
  own frame's pose the markers' white dots lie 10 to 14 px from where the
  markers fall in it; by the next frame's, 2 to 4. So each picture is
  tried with its frame's pose and the next three and placed by the one
  that puts its dots nearest their markers (the next frame's where no
  marker is in view); a picture none places within 6 px is left out. Each
  triangle then takes its colours from the picture that sees it most
  squarely, where that frame's depth shows it is not hidden; one no
  picture sees stays grey. Its square in the picture is filled as the
  baked ones are, each pixel from the picture. On the 30-frame project, a
  surface of 77,108 triangles made from four frames' depth: 9 of the 10
  pictures placed (dots 2.2 to 5.3 px from their markers), 71,702
  triangles coloured and 5,406 left grey, in 7.8 s through the worker. The
  dots come out whole, where the colours Revo Scan stores for each point
  show them as dark crescents (taken from the picture by the frame's own
  pose). The mesh's line says "textured from 9 colour pictures". Tried
  in `test/frametexture.test.js` on a made-up project: a picture placed by
  the frame whose pose puts its dots on its markers, one none places left
  out; a mesh moved by the cleanup coloured within 3 of 255 of the picture
  as the frame after places it, a triangle behind the plane left grey; a
  project changed since the take gives none. On the larger colour project
  (123 frames, 190 MB), Revo Scan's own mesh of it (688,651 triangles,
  where the frames place it) textured from its pictures: 40 of 41
  placed, dots 2.0 to 3.0 px from their markers, 685,814 triangles
  coloured and 2,837 left grey, in 21.5 s; against Revo Scan's own texture
  of that mesh, triangle by triangle, 4 of 255 apart at the median, 7.3 on
  average, 14.3 at the 90th percentile (its ridges a little sharper in
  Revo's). That export's PLY and its 4096 × 4096 JPEG read with their UVs
  (`plyTexture`), a first textured scan from a scanner. Not yet: Revo
  Scan 5's projects and other makers' pictures.
  **Built (9 December): the texture in the view.** The mesh made keeps,
  beside its made-up marks, its UVs (a corner at a time, in the STL's
  order) and the picture made for the view: at most 4096 a side and
  without the brightness and contrast (`picturesOf` in `texture.js`,
  `keepViewTexture` in `meshing.js`), served by `GET …/clean/texture/uv`
  and `…/picture` (`docs/api/http.md`). The view lays the picture on and
  sets the brightness and contrast in its shader as the files' picture
  gets them, as they are typed, before the mesh is made again. "Mesh in"
  beside "Show" chooses its texture, grey with what is made up in amber,
  or plain grey; offered only where there is a choice, the texture first
  where there is one. The picture has no mipmaps (the squares laid on
  again have no margin) and the made-up colours are a byte a channel; the
  summary no longer shows the texture's PNG as a picture of the part.
  Tried in a scratch app on textured OBJs, no colour project being on
  this machine: Revo's mesh of a real scan (515,014 triangles) with a
  picture laid on, and two million triangles with an 8192 picture,
  loaded in 1.8 s and turned at 37 frames a second
  ([figures](docs/cleanup-measurements.md#k63)). Not yet: a Revo Scan
  project scanned in colour through the page.

*Every tool, by hand.*

- **K64 · The item selected whole · Both · M · P1.** One click on the item
  selects all of it; "Keep this, delete the rest" is the next press, with
  the count of what goes and an undo. Today a click takes a piece (K9), and
  an item that touches the table or a clamp is one piece with it (K7, K8).
  So: the base is found and cut under the click first; where the item
  still hangs together with something, the selection stops at the crease
  where they meet (the surface's turn and the points' spacing); and where
  that fails, the picture model dropped as K37 is tried again on that scan.
  Measured as K8 is: the share of the item kept and of the rest taken, on
  the bench's scans with a fixture in them.
  **Built (6 December).** The selection `item` (`server/src/cloud/item.js`,
  in `select.js` and the AI cleanup's selections) and the tool "Item" (I)
  in Simple, beside Piece; "Keep only" and "Invert" shown in Simple, "Keep
  only" saying how many it keeps and how many go. The piece under the
  click (the base out first, as K9's), in cells 2.5 spacings wide; the
  cells with few neighbours (threads) left out; the rest split along a band
  of cells that fold inward by over 30°; then a segment is peeled off while
  it meets the rest only at that fold, is smaller than the rest, and ends
  in more open edge facing its own way than the fold it shares (a strip of
  table, a sheet of flare; a flange's rim turns away, so a flange stays);
  the one hanging off most first. The rim given back two cells deep. The
  "stands on the base" rule was tried and dropped: a part's own foot beyond
  a fold stands there. Clouds without normals: fitted to the cells. On made
  clouds a box keeps 100 % and its table strip 2–4 %; a plate with a boss,
  an L bracket and a box on a flange stay whole. On the 46 Revo clouds
  (300,000 points each, the click at the part piece's middle): the part
  whole on 39 (at most 1.6 % left, threads at the edges); a table strip or
  flare cut on d7802840, cfd87994, adf9b15e and d1b247ea (29–48 % of the
  piece; the same on the full clouds of a million points, 1.5 s); wrong on
  3aed2317 (a partly seen bore, 6.5 %) and 87d7cd26 (a strip of its side,
  5.5 %), where a shift-click puts the piece back; three too tangled to
  judge (500c2269, 9c1bf285, b33f7c38). Not done: K37's picture model (not
  needed so far), and the hairy fringes along 28772269's and 59c08636's
  edges, which stay with the item (the strays' work, K51, not the click's).
  **Its wrong cuts fixed (7 December)** ([measured](docs/cleanup-measurements.md#k64)).
  A segment whose normals turn 240° or more round one axis (a bore's wall,
  a boss's, a body's) is never cut, however ragged its unseen end: a strip
  or a sheet of flare turns 195° at most. 3aed2317 now loses 0.4 % (was
  6.5 %); d1b247ea keeps its body (28.8 % went, now 5.1 %: a flat ragged
  band of table meeting it at one cell of fold); and a click on a speck the
  rest does not hold to takes the piece (e5e35d26: 20 points of a disc of
  180,000 were all it took). 87d7cd26 no longer cut its side before this
  change (0 %). The four strips and flare go as before.
  **The three too tangled, judged (8 December)**
  ([measured](docs/cleanup-measurements.md#k64)). 500c2269 and 9c1bf285 are
  a person, head and shoulders, the whole piece the item: their shoulders,
  in layers that did not line up, went as strips do (41.6 % and 11.1 % of
  the piece). b33f7c38 is a pistol among marker blocks: a block touching it
  was cut, rightly, and its trigger too. A segment beyond a soft fold (under
  50° between the mean normals of four cells either side) that is curved
  both ways (0.025 to 0.2 of its normals' scatter out of one plane) is now
  never cut: a strip or flare is flat or bent one way, a block meets the
  part sharply (62°). The item kept: 58.4 to 99.3 %, 88.9 to 99.1 %, the
  pistol 96.9 to 99.3 % with its marker block still all taken; on the 46 no
  point newly cut. Right on 45 of 46: whole on 40, a strip, flare or marker
  block cut on 5. 59c08636 keeps the strands of points off its deck's edges,
  which the stray step (K6) does not take either: a rule for them belongs
  there, not done. 28772269 shows no fringe on its whole cloud.
  **The strands off its edges left out (9 December)**
  ([measured](docs/cleanup-measurements.md#k64)). The sink's strands are
  kept because of the cells: on a cloud of millions they are widened to
  stay under 400,000 (0.95 mm on the sink, 5 spacings, not 2.5), and at that
  width a fringe a millimetre or two apart holds together as a surface does;
  at their own width (its sample of 300,000) the click keeps 13 % of them.
  Now K6's hair rule (`strandPoints`) is the click's last step, read only
  where the item is sparse: the cells holding, with their neighbours, under
  half its median (99.98 % of the sink's strand points, 6.4 % of the piece),
  every point of the cloud counted round them, the usual count the whole
  cloud's (`usualCount`, the rule's own). The sink's whole cloud keeps 2.3 %
  of the 34,778 strand points the rule finds in it (90.9 % before); the
  click takes 2.3 s there, now 5.0 s. Still kept: each strand's first
  1.5 mm, and the sink's side wings, a fringe so thick that within 8
  spacings it holds as many points as the sparsely scanned deck beside it;
  their shapes differ (strands lie one way, the deck's scan lines two), not
  done. On the 46 nothing given back, and what is newly left out is all the
  rule's own over the whole cloud but one point. Made up: a rib 1.2 mm
  thick, a lip 1 mm and a wire 1 mm across kept whole, nothing of a wire
  0.6 mm across taken. Seen on the way: where the cells are widened past a wire's
  width (1 mm across at 1.4 mm cells) the click leaves the wire out as a
  thread, as it did before.
- **K65 · The selection tools in Simple, and along a line · Both · S ·
  P1.** Lasso, rectangle, delete, keep only, invert and undo offered in
  Simple as "Tidy by hand", on any scan and after the one click; today they
  are Engineer's. A selection along a drawn line added (Creality, Shining).
  The lasso kept quick on a cloud of 20 million points.
  **Built (6 December).** Simple's tools under "Tidy by hand": Turn,
  Rectangle, Lasso, Line, Piece, Item, then Delete, Keep only, Invert and
  Clear (Undo and Redo were there already). The tool "Line" (K): a line
  dragged across the view, and everything on its smaller side (of the
  points shown) selected, front and back; Invert takes the other side. It
  is sent as a polygon on screen running far past the view, so it is a
  selection like the others. A polygon's inside is now looked up in a grid
  of 512 × 512 over its box, the exact test only near its edges: on 5
  million points a 200-corner lasso through everything went from 9.2 s to
  0.6 s with the same points (so about 2.4 s at 20 million), seen-only 0.3
  to 0.2 s, a line 0.14 s. Polygon and Brush stay Engineer's.
- **K66 · The cutting plane from three markers · Engineer · S · P2.** Beside
  fitted and three points; and read from a P3 file where it holds one.
  **Built (7 December).** The cutting plane's bar has
  "Through three markers". It lists the scan's markers and rings them in
  the view. A click near a ring, or a tick in the list, picks one; with
  three, the plane goes through them, its arrow to the side more of the
  scan is on. Flip turns it; Delete what it hides is one step. The step
  keeps its three markers (a plane selection with `through` and `flip`),
  so a click on its words sets the plane again: pick other markers, flip
  it or move it, then Change the step. Two markers under 2 mm apart, or the
  third under 5 mm (or 5 % of the longest side) off the line through the
  other two, are refused in words; the third is let go. Moved by hand, the
  plane is no longer through the markers and is kept as a point and a
  normal. The markers come from the scan's marker file where it has one
  (0.6 s for Revo's 123 on tx22, where the search for dots took 2 min
  19 s); else from the search. Tried in the window on Revo's tx22 (548,000
  points): picked from the list and by a click on a ring, refused in a
  line, cut, changed, undone.
  **The P3 half, built 7 December after K61 was merged.** Shining's P3
  file can hold the cutting plane. `planesPlaced` (`markerfile.js`) reads
  each scan's P3 plane and places it with the scan's pose, as
  `markersPlaced` does the markers. The analysis `planes` gives them,
  reading the small files only, never the cloud. Where a scan has one, the
  plane's bar shows "From its P3 file". A click sets the plane there, its
  arrow along the file's normal; Flip turns it. With several files, each
  click takes the next. The step is the same plane step as one set by
  hand. A frame's P3 (a global marker file with no scan of its name) is
  left out: no scan's pose says where it stands. Shown by a test: a P3
  plane offered as it stands, moved and turned with its scan's pose, none
  from an `.mkf`. P3's layout is still K61's guess, and the button was not
  seen in the window: this session cannot add a launch entry.
- **K67 · A bench of each maker's scans · Both · M · P1.** As K46 for Revo
  Scan's: real projects and exports from Creality Scan and Shining's
  programs, kept out of the repository, each with a hand-cleaned copy to
  measure against. It needs your files; until they come, the open sample
  scans the makers publish stand in.
- **K68 · Plane, line, point; and exact moves · Engineer · S · P1.**
  Shining's "3-2-1": a plane picked sets one axis, a line the second, a
  point the origin. K28 has a flat made the base, the origin picked and
  moves typed as numbers; this adds the line, and the three picks in
  Shining's order.
  **Built (6 December).** Set the axes takes a line between the flat and
  the origin: a side face (X where it meets the flat, the part on +Y) or two
  points along an edge with Shift; Enter leaves it out.
  [Figures](docs/cleanup-measurements.md#k68).
- **K69 · Markers picked by hand · Engineer · S · P2.** Three or more
  markers clicked in each scan, where the automatic match (K27) is refused
  or wrong (Creality, Shining).
  **Built (7 December)** ([measured](docs/cleanup-measurements.md#k69)).
  Side by side, "By the markers picked": three or more markers clicked on
  each scan, in any order and not as many on each. Each click lands on its
  scan's marker within 3 mm (from its marker file, else a dot found), the
  picks are matched by the distances among them, and the scan is placed on
  every marker of the two that then lies within 1 mm of another; "Fit
  closely after" as for pairs. A click snaps to a marker its marker file
  lists, where Revo Scan cut the dot out of its points. Not tried on
  Creality or Shining files (K67 waits on them).
- **K70 · Aligning that holds · Both · M · P1.** The open problems, as one
  piece of work: the 1 mm sheet seen from both sides (K57), the nearly
  round cup (K58), the 300 mm box seen from two sides (K51). Each placed
  right or refused, never placed wrongly.
  **Built (7 December)** ([measured](docs/cleanup-measurements.md#k70)).
  Every fit by shape now matches a point only with one facing its way, so
  a thin wall's two faces are not laid as one; which way each faces is
  taken from the scanner's own normals where the scan has them. A bench of
  the hard cases, `bench/alignhard.mjs`. In the one click, a close fit
  after markers is tried again from six starts 0.5 mm off; where it does not
  land within 0.1 mm (or a spacing) each time, the scan is left out, its
  markers' place offered: Merge_01, a real sheet 2.1 mm thick scanned from
  each side, slid 7 mm from where its markers put it and was placed 1.0 mm
  from Revo's merge; it is left out now.
  **Placed right or offered near the truth (9 December)**
  ([measured](docs/cleanup-measurements.md#k70)). The bench reads each scan
  against its true place in Revo's merge, not against the markers (Merge_01's
  part was turned over on the mat) nor by how far a close fit moves it. A pair's
  fits are scored only on points matched with one facing their way, one scan
  inside the other judged both ways: Merge_01's offered fit went from 64 mm off
  (turned over) to 0.39. A scan placed by shape with half its points or more
  over another's opposite face is the far side of a sheet, its rims alone
  holding it across: offered, said so, not placed. Each pair's best fit is
  tried turned about each axis every 20°; one nearly as good elsewhere makes it
  ambiguous: the cup's scan placed 20.5 mm off (turned 30°) is refused. The
  box's two refused at small scales are offered 0.02–0.03 mm off (were 167 and
  239). Tests:
  a sheet with partial walls offered as a sheet; a cup with a ring of lugs.
  Left: the cup's offered fit often far off; the 2.5 mm L offered, not placed.
  **Markers settle what the shape leaves open (9 December, later)**
  ([measured](docs/cleanup-measurements.md#k70-markers)). The cup and a
  sheet's far side are what a shape cannot tell. Against the others at their
  true places, the cup's first scan lies 30.2 % on them at its true place and
  30.6 to 33.4 % at each of the eleven other turns of 30°; its second the
  same. A sheet's far side is held along its normal by its rims alone, and
  nothing in its shape told a right offer from a wrong one: the share of it
  on the other peaks on the wrong side of the truth on a made-up sheet, and
  each scan's own glimpse of the far face round its rims reads Merge_01 2.5
  to 2.7 mm thick, Revo's merge 1.95. A scan the shape leaves open (ambiguous,
  or a far side) is now placed by its markers where the shape agrees there:
  four or more matched with the placed scans'; a close fit from their place
  moving it no more than 1 mm (a sheet: across it no more than 0.1 mm or a
  spacing); lying on the others and passing through none of them. A round
  part takes the close fit, a sheet stays where its markers put it. Not
  judged against the shape's own best: on a made-up cup that was a wrong
  turn 46 mm off, 100 % in common, the truth 67 %. "Align by shape" reads
  each scan's marker file, else the dots on its points. The cup's second
  scan shares 32 markers with the first and is placed 0.156 mm from the
  truth on every seed; its first shares none, and is refused. Merge_01's
  markers are the mat's, the part turned over on it: still offered. A
  sheet's pair fit (a scan under a twentieth as thick as it is long) is now
  checked the other way round as well: a made-up sheet, its underside laid
  on its top turned over, 70 % in common and passing through nothing, was
  placed 82 mm off; it is refused now. Tests: the cup on a turntable with
  markers and turned on them; a sheet in a frame of markers and turned in
  the frame alone; the sheet placed 82 mm off.
  Left: a sheet's far side with no markers that turned with it is offered,
  not placed; the cup's first scan is refused; a part turned on its markers
  by exactly a turn of its own symmetry would be placed so (nothing in the
  scans tells it).
- **K71 · The makers' meshing choices · Both · S · P1.** By the names their
  users know: closed, half-closed (small holes shut, large ones left) and
  open; a limit on triangles; small holes filled under a perimeter; spikes
  removed; a filter level. Each maps onto what K15, K16, K19 and K20 do,
  but half-closed and spikes, which are new.
  **Built (6 December).** Made: closed, half-closed (the open mesh, holes
  round under a perimeter shut, 30 mm unless given) or open, shown in Simple
  too; Remove spikes; Most triangles. Detail stays the filter level. Making
  the mesh from the page had not started a run since K49 C3; it does again.
  [Figures](docs/cleanup-measurements.md#k71).
- **K72 · Even triangles · Engineer · M · P2.** Shining's "Mesh
  Optimization": triangles of one size, smaller where the surface turns.
  **Built (7 December)** ([measured](docs/cleanup-measurements.md#k72)).
  Even triangles, in the mesh's Engineer row and kept in a preset: the
  mesh as made is made again (`server/src/cloud/remesh.js`, Botsch and
  Kobbelt's isotropic remeshing) at the triangle size given, else its own
  average edge, smaller where it turns, each new vertex on the mesh as
  made; creases, rims and corners keep their place. Where the old surface
  still lies more than 0.08 mm from the new, the triangles there are made
  smaller and two rounds more played. It runs in a worker before the
  engine opens the mesh, so holes, repair and the mesh's steps follow; the
  size given is then not reduced to again. The note and the report say
  the size and how far the mesh as made lies from it.
- **K73 · Area, volume and the box · Both · S · P2.** In the cleanup's
  report and the measure tool; volume only of a closed mesh.
  **Built (7 December)** ([measured](docs/cleanup-measurements.md#k73)).
  Beside the count of points, the box they span (X × Y × Z, mm); with a
  selection, the box of all it selects, over every point, not the view's
  sample. The mesh's note says its area, its volume where it is closed, and
  its box, read from the STL written; the report says the same, and that
  an open mesh has no volume. The cleanup page has no measure tool of its
  own (the 3D view's measures a built part): the sizes are in its status
  line instead.

*Auto, strong.*

- **K74 · Auto measured on every maker's scans · Both · M · P1.** The one
  click (K23) run over K46's and K67's benches with no question asked.
  Pass marks, proposed: the item kept whole (99.5 % of what the
  hand-cleaned copy keeps), 98 % of what is not the item gone, the mesh
  within ±0.1 mm of the cloud over 95 % of it. Run again at every change
  to a step, as the reference bench is for modelling.
  *Bench built 6 December* (`server/bench/auto.mjs`,
  docs/cleanup-measurements.md#k74): the stray-point step no longer takes
  a scan's open edge. The item is kept on every scan; what should go
  stays where it is a large piece apart or a table no base was found on
  (K75). The mesh's side is `bench/revo.mjs`'s (K46).
  *Run again, 9 December*
  ([measured](docs/cleanup-measurements.md#k74)): scenes 4 of 4, the
  hand-cleaned Revo projects 7 of 7, the 36 whole projects 20 of 36.
  Each of the 16 under 99.5 % was looked at: on nine the owner's mesh
  holds the table, turntable, blocks or mat, which the one click rightly
  took; on three, strands or marker discs off the part went; four keep
  their surface to 99.7 % or more, the points gone single points at ragged
  edges or one layer of a doubled patch. None is a part lost, and the mark
  is left as it is. What the bench does not score, what was kept that is
  not the part, the pictures showed twice and the one click never said:
  cfd87994's stand and d7802840's flare, one piece with the part. Now the
  check of itself clicks K64's item finder at the middle of the part's
  piece and says what it would cut, 10 % of the piece or more, with its
  place; it cuts nothing. On the 43 Revo projects that says the stand, the
  flare and adf9b15e's fixture, and no part. Not run here: the mesh within
  ±0.1 mm (it needs the app and the engine; all four over 95 % on 3
  December), the one click from frames (the bench takes each cloud alone),
  and other makers' scans, none here yet.
- **K75 · Auto that checks itself and tries again · Both · M · P1.** After
  each step the scan check (K14) is read: part of the item lost, a hole
  grown, pieces left apart, a mesh off its cloud. A step that failed is
  tried another way (another base, a gentler setting, the AI's piece) and
  the better result kept. What it was still unsure of is said on the
  result, in words and on the part. The measure: every scan auto got wrong
  on the bench is one it said it was unsure of.
  *First part, 6 December* (docs/cleanup-measurements.md#k75): a table
  apart from the part where no base was found is no longer taken for the
  part; large pieces standing apart go whatever their size; the stray
  step keeps creases and thinner patches. The bench went from 4 to 8 of
  11; on the 36 other Revo projects nothing of a part went.
  *Second part, 6 December* (`cloud/selfcheck.js`): after the steps the
  result is read against the scans; under 99 % of the part kept, the
  steps that took it are tried gentler and the better kept; what it is
  unsure of is said on the page (an amber ball at each place), in the
  report and the log. Not met: the bench's three failures were not said;
  a clamp joined to the part needs the AI's look or a rule of its own.
  *A clamp joined to the part, 9 December* (`cloud/fixture.js`,
  [measured](docs/cleanup-measurements.md#k75)): a box standing on the
  base against the part, one piece with it, is found by its own shape (a
  flat top, walls down to the base on two sides at least, the part on
  every other side, no face of it going on into the part). Taken where the
  scan also tells it apart (its colour, scatter or spacing), as the step
  "Delete the clamp against the part"; else kept and said as unsure, with
  the amber ball. A part's own foot can be such a box, so shape alone never
  cuts. The bench's clamp now passes (82.98 → 98.05 % gone) and is said;
  9 of 11 pass. Not said: 34cf221e and 44a8ac6f, where the owner's copy
  leaves out part of the item itself (a whole face; the grip's top cut
  along a line); nothing in the scan tells it, so nothing is said. Those
  two are now scored on the item alone (the user's choice, 9 December):
  the bench passes 11 of 11. On
  the Revo projects the rule finds nothing (their clouds have no colour,
  and none has a box against the part), so nothing of a part goes.
- **K76 · Pieces of one part, with no question · Both · S · P1.** Built
  6 December ([measured](docs/cleanup-measurements.md#k76): the job's
  scans, not yet scans found apart). Scans
  that belong together are found by themselves (one project, shared
  markers, shapes that fit) and aligned and merged inside the one click;
  offered, not placed, where the fit is in doubt (K59).
  - **A part turned on the mat (9 December).** Markers place the mat, not
    the part: Revo's Merge_02 plate, turned over between its scans,
    matched its markers and the close fit laid it on the other turned over
    (83 % on Revo's merge, 21.4 mm from its true place). Each scan placed by
    markers is now fitted by shape alone too, both places judged both ways
    (in common, passing through). Where the shape is sure, clearly better,
    elsewhere, and lays fewer than three of its markers on the others',
    the markers are not trusted: the scan goes to the shape, their place
    offered should that fail. Merge_02 placed 0.172 mm from its true place;
    Merge_05, 04, 03 and 01 as before ([measured](docs/cleanup-measurements.md#k76)).
- **K77 · A watched folder · Both · S · P2.** Built 7 December. Any file
  that lands in a folder you name is cleaned and meshed by a preset, as the
  makers' projects are by Y41. Set in Settings › Inbox: switched on, the
  folder, the cleanup preset, and a folder each result is copied to.
  - **Not the inbox.** The inbox moves each scan to processed/, and that
    move is how it knows a scan was taken. A watched folder is often
    another program's export folder or a share, so its files are only read:
    never moved, renamed or written beside. What was taken is remembered by
    path, size and time in `watched-taken.json`, so a restart does not take
    it again. The two share the inbox's pieces (`inbox.js`: the default
    preset, an OBJ's textures) and its results copy. A watched folder that
    is the inbox folder, in it or holding it, is refused.
  - **What it takes.** Every cloud and mesh a cleanup reads, in the folder
    itself, not the folders in it. Files of one base name go together (an
    OBJ, its MTL and textures, a marker list). A .txt only when it holds
    points. A file counts once it has held still for 4 seconds.
  - **Once each.** A scan saved again under its name is a new scan, cleaned
    again. Switched on with scans already there, the window asks: clean them
    now, or only the scans saved from now on (kept past a restart too).
  - **Where the result is.** A cleanup job in the app's list, and copied to
    `<results>/<scan name>/` when a results folder is set.
  - **Stays on its computer,** as the add-ons do: a settings file neither
    carries it nor sets it. The tray keeps the app watching for it.
  - Shown with made-up files in temporary folders (`test/watched.test.js`),
    and through the service: a cloud there before it was switched on and one
    copied in after, each cleaned with Measuring and copied to the results
    folder, the folder left as it was.
  - **Meshed with the engine** (9 December,
    [measured](docs/cleanup-measurements.md#k77)). A made-up box and Revo's
    Merge_03 dropped in, each cleaned with Standard and meshed closed with no
    faults in 12 and 34 s, the cleaned points, the mesh and the report copied
    to the results folder. A file written in six pieces 3 s apart was taken
    6 s after its last. Stopped and started again, only the scan added
    meanwhile was taken. Two faults found and fixed:
    - A cloud whose points lie along a line ran on until cancelled (8.6
      minutes): no point had a near neighbour, and the closing grid's cell
      came out a few millionths of a millimetre. Such a cloud is now refused at once, in words ("the points
      left after cleaning lie along a line 60.0 mm long"), and the cell is
      never finer than the part's longest side over 20,000.
    - The engine's page lost while a mesh was made was never paired again:
      the engine says its refusals as text, and the app read a code only
      from JSON. The job failed with the engine's words to an agent, its
      pairing token in them. Now the page is paired again and the call sent
      again once; lost after the scan was opened in it, the job stops in
      plain words and runs through when started again.
  - **What a failure leaves.** A cleanup that fails, or that the app stopping
    cut short, is shown failed in the app's list and log, and copies nothing
    to the results folder; its scan is not taken again until it changes.
    Start it again from the list.
- **K78 · From the frames, in the one click · Both · S · P1.** Built
  6 December ([measured](docs/cleanup-measurements.md#k78)). Where a
  project keeps its frames, the one click starts there: the frames checked
  and mended (Y71), fused at the point distance the preset names (Y19), the
  marker layout checked (Y66), then the cleanup. Each exists; this joins
  them.
- **K79 · The cleanup ends in a mesh, sent to Scan to CAD for its STEP ·
  Both · S · P1.** Built 9 December
  ([measured](docs/cleanup-measurements.md#k79)), asked for by the user:
  "it should cleanup to a mesh object and allow download or changes as a
  mesh. The path to mesh to step should be a button that then moves the
  cleaned up scan to the stl to cad tab and do the step work there." The
  mesh's part of the panel ends in "Download the mesh" (its STL) and "Send
  to Scan to CAD"; the mesh steps show in Simple as well as Engineer; the
  cleaned points are saved second. "Send to Scan to CAD" (was "Model this
  part") makes a new part from the mesh, for what Scan to CAD has chosen
  (editing, printing or sheet; checking needs its CAD part, so editing then),
  starts it, turns the app to Scan to CAD and shows it. It no longer sends
  the cleaned points where no mesh is made: with none, or one the points
  have changed since, it is refused and the button is off.

### Phase 8 · After the hand tools: a review of every open plan (23 December)

Every open plan was read again on 23 December and each idea below checked
against the code at `3f9f260` as not there. K80 and K81 are built since. The page's own
layout is `STUDIO.md` (phase 5, W41 to W72); what follows is what the
cleanup could do and does not. The rule held to: Simple gets one more
answer or one more button, never one more question; Engineer gets the tool
on the strip or in the stage it belongs to.

*The strong one press, finished.*

- **K80 · One press from a capture to the STEP · Both · M · P1.** Your word
  of 6 December asked for one press from a raw capture "and on to the CAD
  part". Today it is two: the cleanup ends in "Send to Scan to CAD" (K79),
  and a scan dropped for CAD is cleaned only lightly before it is modelled
  (the table, doubled layers, specks: decision 5). A scan for CAD that is a
  raw capture (a table under it, several pieces, marker blocks, a project
  with its frames) takes the whole one click first (K75, K76, K78), then
  goes on to its STEP as one job, from New scan, the inbox and the command
  line alike. The result says in one line what the cleanup took, with a
  door back to the cleanup to change it, after which the part is built
  again. It stops only where the cleanup is unsure (K81). Behind the
  setting decision 5 made, and on by default only once the bench shows no
  loss. *Done when:* on K74's Revo scenes, the STEP made from the raw
  capture fits the hand-cleaned scan no worse than the STEP made from the
  hand-cleaned scan itself.
  **Built (24 December), off by default.** With "Clean the scan before
  modelling" on, a raw capture (its table, marker blocks or a clamp in it,
  pieces apart, several scans, or fused from its frames) takes the whole one
  click in the same job, its mesh left open where nothing was scanned
  (`cloud/wholeclean.js`), and is modelled from that mesh. The part says
  what was taken; "Open the cleanup" opens it to change, and "Build the part
  again" there builds the same part, the one before kept as a version.
  Where the cleanup is unsure the part waits: its cleanup asks one place at
  a time, as K81 does, and the last answer builds the part, the mesh made
  again first where an answer changed the points. "Go on as it is" builds it
  without. On the way: the table's last ring round a part's foot goes, and a
  finished mesh is no longer cut as if marker blocks stood round it.
  **What it showed.** 3aed2317, a turned part, fitted 2.1 % within 0.1 mm
  from the raw capture, 51.1 % by hand, though the cleaned mesh covers 97.7 %
  of the hand's. The cause is measured: the route finds a turned part by its
  side normals meeting on one axis, within some 3° on this part, and those
  of the rougher mesh stand 1.9° off in the middle where the hand's stand
  1.0°. Where they do not meet as read they are now averaged over a small
  patch (`profile.js` turnedAxis): 53 % become 68 %, over the 60 % asked. Of
  49 other meshes and 43 other clouds none is newly taken for turned.
  The route
  run with it brings 3aed2317's raw capture from 2.1 to 48.2 % within 0.1 mm
  (51.1 % by hand). "Build the part again" and the last answer building the
  part were tried in the running app and work.
  Thirteen reference parts come out the same to the byte.
  **"Done when" is not met.** Of the five projects read as raw captures,
  72f3b78a, fc8168ec and, run again, f3759c9c are no worse from the raw
  capture than by hand; e529f51d covers about a point less, 3aed2317 8 points
  less at 0.25 mm. The setting stays off.
  f3759c9c (83.4 % within 0.1 mm, 28.0 % by hand) had lost that part before: a
  comparison in the last check held the engine past 11 minutes, it was closed,
  and the pass made again was a worse one. A built-in part is saved once built
  since, and a comparison that held the engine is left out the next time, with
  the colours and the angle check that need it.
  **Since (24 December, evening).** 34cf221e and 44a8ac6f read as raw captures:
  a point cloud that says in its file that a scanner's program wrote it is one.
  Only Revo Scan's own words have been seen; Creality's and Shining's go by
  their names. Run again with splines read: 34cf221e is better from the raw
  capture; 44a8ac6f covers 10 points less at 0.25 mm and fits 21 less, 16 % of
  the hand's mesh being closed over what was never scanned; e529f51d covers as
  much and fits 7 less, for an inner wall neither scan shows; 3aed2317 is as it
  was. **"Done when" is still not met and the setting stays off.** A turned
  part's profile read at other angles, and the scan's own surfaces tried on any
  poor fit, helped neither 3aed2317 nor e529f51d and are not kept.
  **Since (25 December).** An open half profile is closed so that it makes up
  the least surface the scan's points allow, and through a core seen inside a
  sleeve (`turnedclose.js`), no longer by carrying on for 25 mm a wall seen for
  one. e529f51d's raw arm went from 7 points behind the hand's in fit to level,
  and is half a point behind in cover at 0.1 mm. 3aed2317's raw arm is as
  it was, 8 behind in cover at 0.25 mm; no part that came out well changed.
  f3759c9c, better from the raw capture on 24 December, is worse now, without this
  change as with it: its best profile fits 22 % of the scan, and the scan's own
  surfaces, which made it 83 %, are tried under 20 % alone. 44a8ac6f loses
  nothing that was scanned: where the scan has points it covers more than the
  hand's; the rest is two open ends the scanner's program closed with domes. Its
  own fault is the folded surface the engine closes them with; five ways round it
  were tried and none kept. **"Done when" is still not met and the setting stays off.**
  *Beside "Done when":* on 44a8ac6f it asks the raw arm to meet, within 0.25 mm,
  16 % of a mesh that its scanner's program made up. A part true to the scan
  cannot. **Decided by the owner, 25 December: don't count them.** Areas that
  were never scanned don't count against a capture's score, on 44a8ac6f or any
  other. The decision alone is recorded here: the measure (`bench/captures.mjs`,
  the figures in `bench/captures.json`) still counts them, and is to be changed
  and the captures scored again when K80 is next taken up. Until then "Done when"
  is not judged anew and the setting stays off.
  **f3759c9c no longer by chance (25 December).** Its 83 % had become 22 %: a run
  whose engine froze went on from its save, and there the engine puts the scan's
  middle elsewhere, so the same levels fitted 22.2 % of the scan and not 0.3, just
  over the 20 % under which surfaces were tried. A run of the built-in route cut
  short before its part is built prepares its scan again now, and comes out as one
  that was not. Surfaces are tried under 60 % and kept where they win by the more,
  the better the profiles fit, 10 points at 60 %; the scan in slabs too where one
  body over the whole wins but fits under 90 %; a part that 45 % of its sides say is
  turned, and not 60, as one more candidate where nothing else fits. **Before a merge that can reach the built-in route, the
  cleanup or the engine's pin, run `node bench/captures.mjs`** (from `server/`): it
  builds the captures and ends with an error where one is worse than the figures in
  `bench/captures.json` (`server/bench/README.md`).
  f3759c9c is at 83.4 % again, and 44a8ac6f better than it was (57.5 % within 0.1 mm,
  50.1 before). Cleaned by hand, f3759c9c gained more, 29 to 87 %, so its raw
  capture is behind the hand's now. 72f3b78a's figures of 24 and 25 December
  were a run's that went through and a frozen one's (50.0 % and 51.2); it is made of
  surfaces now and fits 59.6 %.
  **Left.** 3aed2317, turned over two thirds of its sides alone, has no form in
  the route; the 20 % limit f3759c9c falls on either side of; from the engine, a
  patch over a wide rim that is not flat.
  A place with only a tool to settle it by sends the part on since, once the
  tool has done it (K81). Figures: `docs/cleanup-measurements.md` ("K80").
- **K81 · Unsure places, one click each · Both · S · P1.** The one click
  says what it is unsure of (K75) as one line of words and amber balls on
  the scan; nothing can be clicked. Each becomes a line of its own: a click
  turns the view to the place, and the line carries its two answers ("Keep
  it", "Take it"), one at a time in Simple. The AI's second look (K36) the
  same: the place shown before its "Do it".
  **Built (24 December).** Above the stages' tabs: one question at a time in
  Simple ("Show me where", its two answers, Next), every one a line in
  Engineer. A click turns the view to where most of the thing is seen and
  lights its own points in amber, also those of a piece already taken; the
  mesh is put aside meanwhile. An answer adds a step, takes back the step it
  doubts, or changes nothing; it is one undo, and stands after a reload and
  a run again. The two answers are tried while the cleanup checks itself:
  one no step gives cleanly is not offered, and "Select it yourself", "See
  the step" or, for a scan left out, "Place it yourself" stands instead. The
  AI's second look is walked the same way. The report says what was
  answered. For K80, `cloud/findings.js`: `openFindings(state)` says which
  are still open, `answerIn(folder, id, 'keep' or 'take')` answers one, with
  no page and no queue; over HTTP, `…/clean/findings`. Figures:
  `docs/cleanup-measurements.md` ("K81").
  **Left.** The mesh is not made again by an answer: it is said to be out of
  date, as after any step. On two of the scans tried a large piece against
  the part has no "Take it away", since no one step takes it alone. A scan
  left out was tested on made-up states, not on real scans; the second look
  on made-up answers, not an AI model's.
  **An agent answers them too (24 December).** `scan2cad_clean` lists the open
  places in `state`, `answer` settles one, `open` opens the cleanup of a part
  that waits, and the last one settled answers with the built part; `start`
  takes a preset, so the one click runs first. A place no answer settles
  counts as settled once nearly all its points (90 %) are gone from the
  cleaned scan, or back in it, by any other step. Tested against a stand-in
  app; not tried with a real agent.

*More scans, and more than one part.*

- **K82 · A scan added to a cleanup already begun · Both · M · P2.** A
  cleanup's scans are fixed when it starts; a scan dropped on the page
  begins a new job. A drop on a cleanup, or "Add a scan" in its list of
  scans, joins it and is placed as K76 places pieces. A scan can be taken
  out again, and renamed. Each is a step, so each is undone. The underside
  scanned afterwards is the common case (`ROADMAP.md` B8 is the same for a
  finished part).
  **Built (24 December).** A file dropped anywhere on the cleanup, or picked
  with "Add a scan", is read and placed as K76 places pieces, the scans there
  held still (`cloud/placescans.js`), then merged; one not placed for sure is
  left out and asked about, as K81 asks. The steps made before are held to
  the scans they were made on (`cloud/scanlist.js`): a lasso drawn on the
  first does not take the second's points behind it. Where the app tidied the
  cleanup, the new scan is tidied by steps of its own before it is placed, so
  that its table is not taken for the part. A scan keeps its number for good;
  taken out, or its addition undone, its points stay on the disk for an undo.
  Tried in the page with made-up scans: added, renamed, taken out, dropped.
  Measured on two Revo fusions of one scene, 2.5 million points each, the
  first tidied: the second read, checked, placed (within 0.01 mm of where
  Revo has it) and merged in 200 s, the service answering all the while (held
  68 ms at most).
  The K80 flaw left is mended with it: the points take the place of a mesh
  that is out of date.
- **K88 · A selection kept as a scan of its own · Both · M · P2.** Nothing
  saves a selection or splits a scan: the way today is Keep only, save,
  undo. "Split off" makes the selection a scan of its own in the job, or a
  cleanup of its own, in the same coordinates; the files' stage saves each.
  With `ROADMAP.md` A9, for several parts scanned together.
  **Built (24 December).** "Split off" on the strip and in the right-click
  menu, with something selected: "As a scan of this cleanup" or "As a cleanup
  of its own" (`cloud/splitoff.js`). No point moves, so nothing is played
  again and a mesh stands. The files' stage, with two scans or more, saves
  each, and makes a cleanup of each. Tried in the page on a made-up scan of
  two parts. What was split off is as it was then: a step before it, changed
  later, does not reach it. On the mesh the button is not there; the
  selection split is of points.

*Seeing what was done.*

- **K83 · Holes walked one by one · Both · S · P2.** The openings left are
  listed (the first 30) with a size, a kind and "Fill it". The patch is
  always tangent, and nothing says which ring in the view a line belongs
  to. A click on a line turns the view to its hole; Next and Previous walk
  them. Each hole takes its own patch (flat, tangent, curved, a bridge) or
  "Leave it open", which the report then says. A filled hole stays in the
  list, to be opened again. All of them, not thirty.
  **Built (24 December).** The list has every hole (the 2,000 widest at
  most): open, filled, or left open, the widest first (`clean/holeslist.js`,
  `clean/holes.js`). The engine numbers the rims afresh each time, so a hole
  is known by its place and how long round it is. "Leave it open" is a mesh
  step of its own, `leave`: a fill by size or kind, half-closed and Mesh
  Doctor's repair pass that hole by, wherever the step stands. The mesh is
  made again only where one of them would have taken it. "Open it again"
  takes the hole out of the step that filled it alone, and leaves open one
  that was filled with many. The patch is chosen in Engineer; Simple fills
  with the tangent one. The list hid the holes under the filling size that
  were open still, and the report did not count them: both have them now. Not
  listed: a hole closed by deleting triangles with "Fill the hole it leaves",
  and one the closed mesh was drawn across.
- **K84 · Before and after, by a line to drag · Both · M · P2.** "Compare"
  chooses after, before or both (the before as a grey layer), for the
  points alone. A line dragged across the view, before on its left and
  after on its right, for the points and for the mesh. And Colour by "how
  far it moved", for what smoothing, simplifying and meshing did (K48's
  open "colour by distance"). In Simple the one click's result opens with
  the line in the middle.
  **Built (24 December).** Compare, "by a line to drag" (`clean/wipe.js`): the
  line is dragged, or moved with the arrow keys; taking up a tool puts it
  away, so nothing is selected on the half that is not there any more. The
  mesh is on its right, the points as read on its left. The distances
  (`cloud/moved.js`, `GET clean/moved`): each point to the nearest as read, a
  step that puts the scan in its axes or scales it not counted; each triangle
  to the points' own planes near it, grey where there are none. Measured on a
  Revo fusion of 2.5 M points, smoothed: 2.1 s for the 500,000 the view
  shows, 3.0 s for 2,000,000, the service's thread held 64 ms at most.
- **K85 · Measure on the cleanup page · Both · S · P2.** The parity table
  counts distance, angle and circle as had. They are in the part's view;
  the cleanup page has the box, the area and the volume alone. The same
  Measure tool (`tools/measure.js`) on the strip, on the points and on the
  mesh.
  **Built (24 December).** Measure on the strip, D (`clean/measuretool.js`):
  the part's maths (`measure.js`), its box over the strip. Esc takes back the
  last place. What is measured stays drawn until taken away, or until a step
  puts the scan in other axes or scales it. Not kept with the cleanup, and
  not in its report.
- **K87 · A slice, seen flat · Engineer · S · P2.** The cutting plane hides
  what is behind it. A thin slab at the plane, drawn flat in a small box
  beside the view, each scan in its colour: doubled layers, the gap between
  two scans before a merge and a wall's thickness are seen at once, and
  measured (K85).
  **Built (24 December).** "See the slice flat" in the plane's box
  (`clean/slicebox.js`, `cloud/slice.js`, `GET clean/slice`): the slab is
  read off every point, 0.05 to 5 mm thick, and follows the plane once it
  rests; the mesh is a line in it. A click takes the nearest point there and
  measures with K85's tool, in the view too. Measured on a Revo fusion of
  2.5 M points: 0.18 s a slab, the service's thread held 14 ms at most.

*Selecting by what the points are.*

- **K86 · Select what is like this · Engineer · M · P2.** Every selection
  is by a shape drawn or by what touches; none by what the points are. A
  click takes the joined points of like colour, intensity or roughness,
  with a slider for how alike: a painted clamp, putty, a hand, a label.
  "Facing this way" takes what faces within an angle of the clicked point.
  Beside the plane's "Select what it hides": "Select what lies within … mm
  of it", for what is left of a table or for one face. K75 already tells a
  clamp apart by colour, scatter and spacing: the same measures, by hand.
  **Built (24 December).** Alike on the strip, A (`cloud/alike.js`,
  `clean/alikebox.js`): told on cells a few points wide, each against the
  place clicked and not its neighbour, the border point by point. The slider
  works on the last click. "Joined to the place clicked" off takes the like of
  it everywhere. A scan with no colour or no intensity is not offered it; one
  with no normals is told by the points' own planes, and an edge may then be
  met a few points late. On the points alone; "Select within … mm of it", in
  the plane's box, is on the mesh too. Measured on a Revo fusion of 2.5 M
  points: the first click 2.1 s (roughness 3.6 s), the slider 15 ms, the
  service's thread held 14 ms at most. Tried on a made-up painted part; not
  on a real clamp or a hand.
- **K89 · Each finding with its step · Engineer · S · P2.** "Check the
  scan" prints what it found as words ("12 % of it seen twice, a little
  apart"). Each finding gets the step that mends it as a button, its
  numbers filled in. "Tidy it up" still does them all in one press.
  **Built (24 December).** `mends` beside the check's words and steps
  (`analyse.js`, `clean/mendlist.js`). Marker blocks, the mat and loose
  pieces are one line, as one step takes them. Two lines the words did not
  have: the stray points, and noise of 0.025 mm or more with "Smooth the
  points", which "Tidy it up" leaves alone because it moves points. Where the
  scan is too noisy to fix there is no button, as there is no step. Undone,
  a button can be pressed again.

*The mesh, for a copy that is printed.*

- **K90 · The mesh made to fit · Engineer · M · P2.** A cleanup for
  printing ends in the mesh as scanned. The engine has tools the page does
  not reach (they are in the reviewed list alone, `enginetools.js`): a
  clearance all over (`mesh_offset`), hollowed to a wall (`mesh_shell`),
  scaled with its walls kept thick enough to print (`mesh_smart_scale`,
  `SCANRULER-0.15.md` SR9), stretched, or carried on past where the scan
  ends (`mesh_stretch`, `mesh_magic_extend`), another mesh joined or cut
  away (`mesh_boolean`). Each a mesh step like the others, with its
  numbers, undone like them. ScanRuler's newer bore tools (bores found and
  resized) wait for the pin to carry them (SR14). *Done when:* the cap,
  hollowed to 1.2 mm and given 0.2 mm of clearance, is closed, with no wall
  under the limit.
  **Built (24 December),** with SR9 and SR14: the pinned engine (e9fc3e7) has
  the bore tools. Seven mesh steps (`meshfit.js`, `fitform.js`): clearance,
  hollow, stretch, a repeating part lengthened, a hole or boss resized, a body
  cut away or joined, and a copy at another scale. The engine's boolean takes
  solids, never a mesh, so a body is a STEP, or an STL of at most 4,000
  triangles sewn into one (`bodystep.js`); a heavier mesh cannot be joined.
  Where a cavity is thinner than the engine's grid its two walls lay on each
  other: those pairs of triangles are taken out (`folds.js`).
  *Measured on the engine:* the cap with 0.2 mm of clearance, then hollowed to
  1.2 mm, is closed, in 37 s. Its inner wall is 1.13 mm from the outside at the
  nearest, 22 of its 67,953 corners under 1.15 mm. **The limit is not met
  everywhere:** 2.0 % of the cap reads under 1.15 mm, the part's own thin
  places (1.1 % as scanned, 2.2 % after the clearance). The engine still counts
  147 edges where the inner wall touches itself, and Mesh Doctor's repair after
  a hollow leaves the mesh open by the engine's count: the form says to repair
  first. On a made-up block: a hole of 8 mm found and made 9, a peg joined
  (312 mm³ for 314), stretched by 10 mm, each closed. *Not tried on the engine:*
  a repeating part lengthened, an open surface thickened, a bore resized by
  cutting.
- **K91 · The unscanned side filled from the other · Engineer · M · P3.**
  The mirror step lays one whole half over the other, on XY, YZ or XZ. For
  a part that is its own mirror: the plane found (the engine's
  `align_symmetry`) or picked, and only where there is no scan is the other
  side's surface brought across, marked as made up (K48) and counted in the
  report.
  **Built (24 December).** "Sides not scanned" under Mesh, Engineer only and not
  kept in a preset (`cloud/otherside.js`): the plane found by the engine, on the
  surface as scanned and left open, or the cutting plane laid by hand. Of two
  mirror planes the one that brings the most is taken. The points brought go
  into the mesh with the scan's own. Left out, and counted: a place where the
  scan shows there is nothing, and a hole's mouth, so a hole of one side alone
  stays open. *On the engine,* a made-up block with two bosses, one end
  unseen: 22.9 % of the corners were more than 0.1 mm off the true part, at most
  3.68 mm; with the other side brought, 1.8 % and 0.60 mm. With one boss
  unseen too, nothing seen on both sides says where the middle lies, and the
  engine's plane stood up to 1.65 mm beside it with its two sides 0.01 mm off
  each other. It is told by where the faces end then, 0.1 mm off here: 30.5 %
  and 0.91 mm, from 41.9 % and 7.02 mm; the mesh's line and the report say it is
  only to a few tenths. Where nothing tells it, no plane is used.
  *On eight Revo scans* of 63,000 to 188,000 points seven were said to
  have no mirror plane, in 17 to 66 s, the mesh with it (whether they have one
  is not known); the eighth
  had one over 55 % of it, and 86 points came. A piece 39 mm across taken away
  from that one was **not** brought back: on a scan with thin walls and sides
  unseen the check for "nothing there" refuses what it should bring. Made
  less strict, it closed the holes of one side, so it was left. So it is seen to
  work on made-up parts alone, and *not tried* on a real part known to be its
  own mirror image.
- **K92 · A region made flat or round · Engineer · M · P3.** Where putty, a
  label or a dent sat on a face that was flat or round. The selected
  triangles are fitted with a plane or a cylinder and moved onto it; how
  far they moved is said, and past half the spec the step says so as a
  reduction does (the accuracy rule). Later, if these two prove worth it:
  an edge the scanner rounded, made sharp where two fitted faces meet.
  **Built (24 December).** "Flat or round" in the strip with the tools on the
  mesh, a step like the others (`onto`, `cloud/ontoshape.js`). The fit leaves
  out what lies off the rest, so a dent does not pull the face to it (made up:
  a dent 0.6 mm deep comes back to 0.02 mm of its plate). The corners the
  selected triangles share with their neighbours go with them, so the mesh
  stays joined. Refused, with why: two faces or both sides of a wall, a round
  one seen over less than 15° of its circle, too few triangles. Its line, and
  the report, say how far it moved and when that is more than 0.05 mm. *On the
  engine:* a made-up block, closed with no fault before and after; the page's
  two buttons pressed there. A place of 3,061 triangles was laid flat, moved at most
  0.026 mm; a boss's side was laid on Ø12.02 (12 true), at most 0.026 mm.
  *Not tried:* a real label or putty.

*Small things.*

- **K93 · Many cleanups in one table · Engineer · S · P3.** The list's CSV
  has a CAD run's columns (the fit, the cost, the model). For cleanups
  picked: points in and out, what each step took, holes filled and left,
  the area made up, the mesh's triangles, closed or open, and what it was
  unsure of.
  **Built (24 December).** "Results as CSV" over the parts picked saves a second
  file for the cleanups among them, `Scan2CAD-cleanups.csv`
  (`cloud/cleancsv.js`, `POST /api/parts/cleanups`); its figures are the
  report's own, in the lengths set.
- **K94 · Kept lists put right · Both · S · P3.** "How it works" above says
  results are kept side by side, five by default. What is kept is five
  lists of steps, in Engineer, played again when one is used. A kept list
  gets its Delete (the route is there, the button is not) and shows in
  Simple as "Go back to…"; two kept lists are compared by K84's line.
  **Built (24 December)** (`clean/keptlists.js`). In Engineer Compare has "Before
  is": the scan as read, or what a kept list leaves of it, played for that and
  not used. So two kept lists are compared with one of them in use. It compares
  the points; a kept list's mesh is not made for it.

## Parity with Revo Scan 6.4.5

Post-processing only. "Have" means in the app before this plan.

| Revo Scan 6 | Here |
|---|---|
| One-click Edit, with a panel of steps and numbers | K23, K38 |
| Up to five fusion and mesh results kept | K1: five lists of steps, played again when used, not five results (K94) |
| Fusion of raw frames, point distance | From an export, not possible; from a project's own frames, yes (K78, `CAPTURE.md` Y19). The point distance itself: K12 |
| Remove Outliers | K6 |
| Remove Marker: inner diameter, offset | K13, K17; Revo Scan's own marker files read (K27) |
| Edit raw data, edit markers | K9, K13's list |
| Key frames edit | An export has no frames; a project's are left out by hand (`CAPTURE.md` Y119) |
| Isolation, rate | K7 |
| Overlap detection, vertical distance | K10 |
| Smooth and simplify the cloud | K11, K12 |
| Rectangle, polygon, lasso, connected, clip, invert, select through | K9 (clip by the cutting plane, K4) |
| Smart Crop (AI, from the camera picture) | K8, K33 |
| Base removal (while scanning only) | K8, after the fact |
| Undo and redo | K1 |
| Quick and high-quality meshing, fill holes while meshing | K15, K16 |
| Mesh isolation, smooth, simplify | K18, K19, the mesh's `islands` step |
| Fill holes: plane, curved, by click | K16, with tangent and bridges |
| Mesh Doctor | K20 |
| Smooth Brush | K18 |
| Transform Model | K28 |
| Feature alignment, up to 9, with preview | K25, K29 |
| Manual alignment, three or more pairs | K26 |
| Two-point measure | Have: distance, angle, circle, in the part's view and, since K85, on the cleanup page |
| Texture, texture capture, 3DGS | Texture: K63. 3DGS is out. Point colour is kept (K2) |
| Import STL, OBJ, PLY | Have. `.revox` out: undocumented |
| Export cloud PLY, OBJ, ASC; mesh PLY, OBJ, STL, GLTF, 3MF, FBX | K22 (GLB for GLTF), the cloud as OBJ (K55), FBX (K62) |

**Beyond it**, from the other programs and from users: steps that can be
changed after the fact (none has it); click a cluster to keep it; base removal
after scanning; tangent fill and bridges (Creality, Shining, Artec); marker
alignment (Creality, Shining); holes told apart; kept and locked poses; all
scans aligned together; batch; presets; AI on a fused cloud; any scanner's
files in.

## Not in this plan

Gaussian splats, and running the scanner. As written on 1 December this
list also held the fusion of raw frames, texture, project files and FBX.
Since then Revo Scan's projects and frames are read (`CAPTURE.md`, routes 1
and 2), and on 6 December the rest came in: texture (K63), other makers'
projects (`CAPTURE.md` Y115 to Y118) and FBX (K61, K62).

## How it is tested

- Every item in phases 1 to 3 is measured on K5's clouds against the truth:
  what share of the table, specks and dots is removed and what share of the
  part is wrongly taken; how far the result lies from the true surface; an
  alignment's error in mm and degrees. The figures go in the item's "Done"
  line, as in `ROADMAP.md`.
- The reference bench must not score lower with cleanup switched on for
  ordinary runs. Until it does not, cleanup changes only "Clean the scan"
  jobs. Measured 2 December (decision 5): with the steps a run takes, it
  changes none of the bench's eight parts, so the bench scores the same; of
  seven real scans it changed one, the gear's cloud, by 158 points floating
  1 to 4 mm off it.
- Tests one file at a time, as now; no real model is needed before phase 4.

## The order

1. **Phase 0**, then **phase 1**: the cloud. First thing usable: K6, K7, K8,
   K13 on one scan.
2. **Phase 2**: mesh, holes, save, and Simple's one click (K23). From here the
   feature stands by itself for one scan.
3. **Phase 3**: several scans.
4. **Phase 4**: AI, K32 and K33 first.
5. **Phase 5** alongside, as each phase lands.
6. **Phase 6**, after the review: K41 first (a wrong figure in the report),
   then K46 (so what follows can be measured again), K42 to K44, K57, K49,
   K47 and K48, K56; the rest as they are wanted.

7. **Phase 7** (6 December), first priority, in the seven steps of
   `CAPTURE.md`'s "The order now": everything in (K61, with Y115 and
   Y116); every tool by hand (K64, K65, K68, K71); auto, strong (K67, K74,
   K75, K76, K78); aligning that holds (K70, K69); the rest (K62, K63, K66,
   K72, K73, K77).

8. **Phase 8** (23 December, from a review of every open plan; what is left
   of it is ordered in `FEATURES.md`): K80 and
   K81 first, which finish the strong one press; then K82 and K88 (more
   scans, more parts), K83 to K85 and K87 (seeing what was done), K86 and
   K89, K90, and K91 to K94: built 24 December.

Engine pull requests wanted along the way: tangent fill and bridges (K16), a
list of mesh defects by kind (K20). K18's brush and K31 use what the engine
has.

## Decisions for you

1. **A third way to mesh.** Measure the two the app has first, and add
   screened Poisson (Kazhdan's PoissonRecon, MIT, shipped as a pinned program
   the way llama-server is) only if they lose detail on K5's clouds.
   Measured 1 December (K15): where a side was never scanned, closed comes
   out 72 % within ±0.1 mm on the plate against open's 96 %. Recommended
   now: a third, closed way is worth it for parts not scanned all round;
   confirm on one of your scans first.
   **To settle (review, 2 December, K43):** measured on your scans since
   (K15), closed by its normals at Fine matches Revo Scan's own mesh.
   Recommended now: not needed.
   **Settled (3 December): not added.** Closed and open stay the two ways.
2. **A local segmentation model (K37).** About 150 MB to 900 MB of weights and
   a runtime to ship. Recommended: wait for K33's results.
   **To settle (review, 2 December, K43):** K33 found the part on each of
   five of your scans (phase 4). Recommended now: K37 dropped.
   **Settled (3 December): dropped,** unless a scan turns up that K33 gets
   wrong.
3. **Engine work.** Yes (1 December): two pull requests into Banana Scan,
   under the AGPL, for you to merge. They are set out as a session of their
   own (tangent fill and bridges for K16, the list of mesh defects for K20),
   in Banana Scan's repository.
4. **Real scans to test on.** The plan needs a few of your own exports from
   Revo Scan 6: one with marker dots on the part, one with the table and a
   fixture in it, one part in two halves, and one that Revo's merge got
   wrong if you have it. They would stay in `testdata/`, out of the
   repository.
   **Given (2 December):** 73 Revo Scan 6 projects, copied (clouds, meshes,
   marker files, previews; 2.1 GB) into `testdata/revo/`, one folder each,
   the originals untouched. Among them: scans among marker blocks, on
   turntables, merges, markers on the part, and the cap
   ([figures](docs/cleanup-measurements.md#decision-4)).
5. **Cleanup for ordinary runs.** Whether phases 1 and 2 also run ahead of
   CAD modelling once the bench shows no loss. Recommended: yes, behind a
   setting. **Yes (2 December), built:** Settings › Pipeline, "Clean the scan
   before modelling", off unless chosen (`cleaning.beforeRuns`,
   `server/src/cloud/beforerun.js`). The scan is checked as Clean a scan
   checks one, and only the table or turntable it stood on, doubled layers
   and, in a point cloud, specks (pieces under 1 % of the part) are taken,
   where found; a cloud stays a cloud for the run's own wrap, a mesh keeps
   its own triangles (K24). The report lists what went.
   What it takes and leaves, and what it did on the bench and real scans:
   [figures](docs/cleanup-measurements.md#decision-5).
6. **The name.** "Clean the scan" is used here.
7. **A part of known size (K47).** One part whose sizes you have measured
   another way (a gauge block, a ground pin, a bored plate, or the ball bar
   for the capture plan), scanned as you would scan any part, with its
   sizes. Without it the ±0.1 mm is shown only on made-up scans.

## Sources

- [Revo Scan 6 manual](https://revopedia.revopoint3d.com/en/Revoscan/Revoscan6usermanual),
  [downloads and update notes](https://global.revopoint3d.com/pages/support-download),
  [6.4.5 announcement](https://forum.revopoint3d.com/t/windows-revo-scan-6-v6-4-5-is-now-available/44455)
- Revopoint forum:
  [merge skewed after preview](https://forum.revopoint3d.com/t/incorrect-alignment-after-generating-merged-model-of-two-point-clouds/42495),
  [merge loses fidelity](https://forum.revopoint3d.com/t/merging-scans-causes-loss-in-fidelity/43127),
  [multiple scan merging](https://forum.revopoint3d.com/t/multiple-scan-merging/40391),
  [batch processing removed](https://forum.revopoint3d.com/t/batch-processing-in-revoscan6/43262),
  [isolation preview](https://forum.revopoint3d.com/t/feature-request-manual-deselection-in-isolation-preview/42988),
  [suggestions for MetroX](https://forum.revopoint3d.com/t/suggestions-and-feedback-for-revo-scan-5-metrox/31622),
  [Revo Scan 6 feedback](https://forum.revopoint3d.com/t/revo-scan-6-feedback/42025)
- [Creality Scan guide](https://wiki.creality.com/en/3d-scanner/crealityscan),
  [hole filling](https://wiki.creality.com/en/3d-scanner/crealityscan/mesh-repair),
  [alignment](https://wiki.creality.com/en/3d-scanner/crealityscan/alignment),
  [marker bumps](https://wiki.creality.com/en/3d-scanner/troubleshooting/remove-marker)
- Shining 3D: [EXStar mesh editing](https://docs.shining3d.com/exstar/1.2.2/en-us/mesh-editing/),
  [StarVision alignment](https://docs.shining3d.com/starvision/1.3.1/en-us/align-cloud-point/),
  [holes from markers near the part](https://forum.einstar.com/t/circular-holes-in-finished-mesh/2061)
- [Artec Studio 20, data processing](https://docs.artec3d.com/as/20/en/process.html)
- CloudCompare: [SOR filter](https://www.cloudcompare.org/doc/wiki/index.php/SOR_filter),
  [connected components](https://www.cloudcompare.org/doc/wiki/index.php/Label_Connected_Components),
  [point-pair alignment](https://www.cloudcompare.org/doc/wiki/index.php/Align)
- Licences read for the libraries ruled in or out:
  [CGAL](https://www.cgal.org/license.html), [MeshLib](https://meshlib.io/license/)
