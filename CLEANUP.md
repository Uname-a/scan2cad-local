<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: scan cleanup, the plan

Written 1 December 2026. A plan for one new feature: take a point cloud, raw or
already processed in a scanner's own program, fix it, turn it into a mesh and
fix that, with no CAD modelling unless you ask for it. Nothing here is built
yet; it is the list and the order.

**As it stands (2 December):** K1 to K36 and K38 to K40 are built, K37 is not
started. The plan was read whole against the code on 2 December; what that
found, to mend and to add, is phase 6 (K41 to K60). Of phase 6, K41 and
K46 are built.

## The short version

- **A new purpose, "Clean the scan"**, beside print, CAD, check and sheet. Drop
  one scan or several; get back a clean cloud, a clean mesh and a report of
  what was done. "Model this part" then carries the result into a normal run.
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
  frames or photos is not: fusion of raw frames, texture mapping, splats.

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

## What is there today, and is reused

| Area | Today | Where |
|---|---|---|
| Cloud formats in | PLY, ASC, XYZ, PTS, TXT, PCD, PTX, LAS, E57, read 16 MB at a time; LAZ refused | `pointcloud.js`, `las.js`, `e57.js` |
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

## What is missing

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
Results are kept side by side, five by default as Revo Scan does. This is the
plan's main lead over the scanner programs.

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

**The accuracy rule.** The design spec is ±0.1 mm. Any step that moves points
(smoothing, hole filling, merging) has a cap on how far, reports the largest
and the median movement, and the report marks filled areas as inferred, as the
app already does. A step that would pass the cap stops and says so.

## The items

Marked as in `ROADMAP.md`: level (**Simple**, **Engineer**, **Both**,
**Agent**), size (**S** a day or less, **M** a few days, **L** a week or
more, **Engine** needs a Banana Scan pull request first) and priority.

### Phase 0 · Ground work

- **K1 · The cleanup job and its list of steps · Both · M · P1.** The purpose
  "Clean the scan"; a job that holds its scans, its steps and its results
  (`cleanup.json` and one small file per step in the job folder); routes under
  `/api/jobs/{id}/cleanup`, documented in `docs/api`. **Done (1 December):**
  - The purpose `clean` ("Cleaning the scan, no CAD"). Its run reads the
    scans and plays the steps, with no engine and no model (cloud/cleanjobs.js).
  - The state is in `clean/clean.json`: the scans, the steps, undo and redo
    (50), and lists kept by name (5). Each scan is read once into
    `clean/scan-<k>.s2cc`; the result is `clean/result.s2cc` and
    `out/{name}_clean.ply` (cloud/clean.js, cloud/store.js).
  - The routes are `/api/jobs/{id}/clean…`, not `…/cleanup`: `/api/cleanup`
    already clears old parts' files. They are in docs/api/http.md.
  - A step's selection is kept as its shape, never as point numbers, so a step
    changed before it leaves it right. Two operations so far, delete and keep
    only (cloud/ops.js); phase 1 adds its own there.
- **K2 · Colour and intensity kept · Both · S · P1.** Every reader keeps them
  where the file has them. Shown in the view, used by K13 and the AI, written
  out again. **Done (1 December):**
  - Covered: PLY (bytes, 16-bit or fractions), the text formats (columns told
    apart: normals, colour, intensity, PTS's x y z i r g b), PTX, PCD (packed
    rgb), LAS (formats 2, 3, 5, 7, 8, 10; 8-bit values in 16 bits read as
    bytes) and E57 (by its colour limits).
  - Thinning averages them. Scans with and without colour together show the
    others grey.
- **K3 · Clouds past 1.5 M points · Both · M · P1.** Full density in the
  workers, levels of detail in the view, selections applied by the service.
  The brush page's 750,000 limit goes. **Done (1 December), the old
  brush's limit left on purpose:**
  - Each scan is shuffled once as it is read, so any first N points are an
    even sample. The view holds 600,000, and zoomed in it loads the points of
    the place it looks at.
  - A selection is sent as its shape and camera and applied to every point.
    "Seen only" compares distance along the view, with a tolerance of a few
    pixels' width there.
  - A step added last is played on the result alone.
  - Measured on 20 million points, one machine: reading 10.8 s; a step played
    from the scans 3.4 s, added last 3.2 s, the PLY written each time; a
    seen-only selection over every point 1.8 s; peak memory 0.98 GB.
  - Left on purpose: the old Prepare brush for modelling runs keeps its
    750,000 limit. Nothing is lost by it (a larger scan is thinned for the
    page and the marks carried to every point), and lifting it would send
    millions of points to the page for a tool the cleanup's selections, made
    by shape and applied to every point, replace. The cleanup has no limit;
    "Model this part" carries its result into a run.
- **K4 · The 3D view · Both · M · P1.** Colour by: the file's colour, height,
  density, noise, cluster, which scan, gap between scans. A real cutting
  plane. A move and turn gizmo. Two panes side by side for picking pairs.
  **Done (1 December):**
  - The workspace is public/clean/workspace.js. It colours by the file's
    colour, height, scan, spacing (density) and roughness (noise: the scatter
    off a plane fitted to each point's neighbours, worked out in a web worker
    on the sample).
  - A cutting plane hides what is behind it and deletes it on request. It is
    moved and turned with three.js's TransformControls, copied unchanged from
    0.180 beside OrbitControls.
  - Two panes side by side, each showing a scan of your choice, pick numbered
    points. Nothing uses the pairs until K26.
  - Simple shows rectangle, lasso, delete, colour and the list; Engineer shows
    the rest.
  - Colour by piece came with K7 (1 December); gap between scans waits for
    K24, which makes what it shows.
  - Tried in the app on a K5 cloud of 257,850 points, one scan, in a scratch
    copy.
- **K5 · Test clouds · M · P1.** `server/bench/shapes.js` makes raw clouds
  with the truth known: a table, a turntable, a clamp, floating specks, a
  doubled layer, three noise levels, coloured 3 and 6 mm dots, the holes a
  Revo-style marker removal leaves, and parts in two and three pieces at
  known poses. Real exports from your MetroY beside them (decision 4).
  **Done (1 December), but for real exports:**
  - In `server/bench/rawclouds.js`, on shapes.js's exact surfaces. Every point
    is labelled: part, table, clamp, speck, doubled or marker.
  - Noise is a number, not three levels. Two pieces at a known pose. A dot is
    raised 0.1 mm, white in a black ring, on flat ground clear of edges.
  - Three pieces and more: `rawViews` (phase 3) makes a part seen from any
    number of sides at known poses; the alignment tests use three and four.
    Your own exports (decision 4) are still to come.

### Phase 1 · Fix the cloud

  Phase 1's figures below are on bench/rawclouds.js clouds (a 60 × 40 × 8 mm
  plate with a Ø8 bore, and a 160 × 100 × 30 mm part for size), whose every
  point's truth is known; tests in test/cleanops.test.js. Your own scans are
  still to come (decision 4). Shared ground: `server/src/cloud/grid.js`, a
  grid of hashed cells (12 bytes a point, where a k-nearest table took a
  gigabyte for 20 million).

- **K6 · Stray points · Both · S · P1.** By how far a point is from its
  neighbours compared with the rest (neighbours, strictness) and by how many
  neighbours it has within a radius. Simple: on, one strength. Revo's "Remove
  Outliers" is this as a switch.
  **Done (1 December):**
  - `strays` (filters.js): mean distance to the k nearest, past the mean by
    sigma standard deviations; radius and fewest neighbours too. Simple:
    light, medium, strong (3, 2.2, 1.5).
  - Light takes under 0.5 % of the part. Medium took 128 of 172 specks, and
    1.3 % of the part, at its edges.
  - Specks of a few dozen points are dense to themselves: isolation is the
    tool for them, so one click adds this light and last.
- **K7 · Isolation · Both · M · P1.** The cloud is split into clusters.
  Simple keeps the part. Engineer has Revo's isolation rate (15 % by default
  there), a list of clusters by size, and **a click on a cluster keeps or
  removes it** before anything is applied. Revopoint's users ask for exactly
  that: its lowest setting still takes wanted pieces.
  **Done (1 December):**
  - `isolate` (clusters.js): pieces joined within a gap through a grid of
    cells gap/√3 wide. Every piece under the rate % of the largest goes.
  - A point named to keep or remove keeps or takes its piece, whatever the
    rate.
  - Took all 172 specks and nothing else. "Find › The pieces" lists them
    and colours the view by piece; a click selects one.
  **Marker blocks (2 December):** a part scanned among Revopoint's marker
  blocks (small many-sided blocks, a sticker on each face) came out with
  the blocks as pieces of their own, and where bits of the black mat under
  them scanned, a few joined into one piece larger than the part, which was
  then taken for the part (in a Revo Scan project, 176 mm of blocks and mat
  against a 45 mm part). Their stickers cannot tell them: of 73 projects
  copied into `testdata/revo/`, one has colour, Revo Scan leaves the
  stickers flat with the faces, and the black ring round each does not
  scan. So by shape (clusters.js `markerPieces`):
  - A block: at most 40 mm and at least 12 mm across, 85 % of it on its
    planes (12 at most), three of them 8 % each at least.
  - A chain: its largest plane (the mat) holds 15 % at least, the rest
    stands on one side of it, and what stands there is blocks, or beside
    one block, small flat pieces of others seen on a face or two.
  - Only a set: two blocks at least. The part is then the largest piece
    that is neither, put first, and it must outnumber every lone block,
    or nothing is taken: a part as small as the blocks, or of their shape,
    leaves the scan as it is.
  - The check says "N marker blocks round the part" and its isolate step
    takes them by a point on each, keeping a point on the part; the pieces
    list and the AI help call them marker blocks.
  - Measured against the markers Revo Scan recorded (`marker_framework.mkf`:
    an int32 3, a count, then 104-byte records, a marker's position and
    normal as doubles first) in the 34 projects scanned with markers: in
    four, every piece carrying markers was found and the part kept, none
    of the kept part's points near a marker; in one more (63920be9), two
    of four blocks, nothing wrong; no piece taken anywhere that carries no
    marker. Turntable rims and the stands round a part (seven projects) are
    not blocks and stay, as before. The bench's 8 parts and 12 real scans
    are unchanged.
  - **The misses mended (2 December):**
    - **63920be9**, two of four blocks missed, and a strip of the mat left with
      the part (40 % of what was left). The scan stands tilted, so the box on
      the axes read the blocks 40 and 53 mm across, and spikes trailing off
      their edges added to that. Where there is a base, a block is now measured
      on it: its height, and its footprint turned to its narrowest, each
      without the outermost 5 % of its points. Without a base it is measured
      as before: trimmed so, 823b16bf's part (45 mm, on a bit of mat) read as
      a block.
    - **Also on the base, among blocks found:**
      - a sheet lying within 2 mm of the base everywhere is the mat (here
        29,069 points, 0.6–1.1 mm up);
      - a small flat piece seen on a face or two, standing on the base clear
        of the part's box, is a block.
    - The one-click cleanup now keeps 71,535 points of 636,941 (the part
      58,508; a block 40.0 mm across, at the limit, is taken now and would not
      be a shade larger), where it kept 99,599.
    - **fac429a2**, the mat's printed lattice (the scanner sees the lines,
      not the white) in 746 pieces round a shoe, 15,000 points of it kept
      before modelling. **The mat in pieces:** three or more flat pieces in one
      plane the part does not lie on (under 5 % of it) are the mat. A plate's
      own pieces lie in its plane and stay. Before modelling it now keeps the
      shoe alone, 191,412 points.
    - **fc8168ec**, cleaned before modelling but not used: its cup stands 14.3
      mm over the turntable on something the scan did not see, and the base
      guard trusts no base the part does not reach. Where two marker blocks
      or more stand on the base (within 5 mm), it is trusted, and the log
      says so. Now used: the cup alone, 92,175 of 892,930 points.
    - The check names the mat apart from the blocks ("the marker mat round
      the part, in N pieces"), as do the pieces list and the AI help.
    - **On all 46 Revo scans with clouds,** before and after: five change.
      - 63920be9 and fac429a2, as above.
      - Three more have a few small pieces taken as mat: 476792f2's lattice
        patch away from the part, and 3 and 2 small pieces on b33f7c38 and
        adf9b15e.
      - No part piece changed anywhere. The real model, asked (phase 4),
        called each mat piece background or marker.
    - **Still:** a part about 40 mm across with flat facets reads as a block
      in a base's frame. Then all the pieces read as blocks and none is taken
      (a test holds this).
- **K8 · Base and surroundings, by rule · Both · M · P1.** The table or
  turntable is the large flat the part stands on: fitted, removed with what
  lies under it. Also a plane from three picked points, and walls and
  background by distance. Each cluster is scored as part, base, loose, fixture
  or unknown, with a confidence; K33 builds on the score.
  **Done (1 December):**
  - **Walls and background** (`far`, "Remove what is far from the part"):
    every point further than a distance (10 mm by default) from the part —
    the largest piece, or the piece a point names — goes; the part and what
    comes within the distance stay. Measured to the part thinned to a
    quarter of the distance. A wall 40 mm behind the plate: all of it taken,
    none of the plate, a block 3–6 mm beside it kept.
  - `base` (clusters.js findBase): RANSAC on an even sample, three flats in
    turn. The base is the one with everything else on one side, running out
    past it on three sides by 2 mm or 3 %.
  - The band taken is four times its own scatter: 0.10 mm here.
  - It took the whole table (114,849 points) and 81 of the part's 23,454,
    the bottom 0.1 mm of its sides.
  - **The foot kept (1 December):** a point in the band stays where the part
    carries straight on above it — the points up to twelve spacings over the
    band, seen down the plane's normal, mark where the walls stand, on cells
    a quarter spacing wide. On the AI trial's scene the step took 181 of the
    parts' points before, none now; on the plates, 14, 528 and 69 before,
    0 or 1 now. The table still goes but for a strip within 0.15 mm of each
    foot (0.1 % of it). It costs 0.16 s on 395,000 points. On a part with no table, none is found.
  - Three points picked (Pick the base) give the plane; the part's side is
    the side most of the cloud is on.
  - Pieces are scored part, loose, fixture or unknown (scorePieces). A clamp
    touching the part is one piece with it to a rule: left for a selection,
    or for K33.
- **K9 · Selection tools · Engineer · M · P1.** Rectangle, polygon, lasso,
  brush, connected, through or seen only, invert, grow, shrink, all, clip by
  a drawn line, the cutting plane, delete, keep only. Brush, lasso and box
  exist. Revo Scan's keys (V, M, L, U, B, C, Ctrl+Shift+I, Ctrl+Shift+T,
  Delete).
  **Done (1 December):**
  - Added brush (B: spheres along the surface under the pointer), piece (P:
    a click takes the piece, the base taken out first), grow, shrink, and
    select all (Ctrl+A).
  - The selections the service applies: `piece`, `connected`, `grow`,
    `shrink`.
- **K10 · Overlap · Both · M · P1.** Where passes that did not line up lie
  over each other, the layers are found within a "vertical distance" (twice
  the point spacing by default, as Revo's appears to be) and the thinner or
  noisier one removed. Repeatable. Today this is only a warning.
  **Done (1 December):**
  - `overlap` (filters.js): a point is doubled where its neighbours' offsets
    along a normal fitted to all 24 of them fall in two thin, parallel groups
    with a gap.
  - The doubled places are parted by the way they face, so a doubled corner
    is one region a face. In each, the layer the surrounding surface carries
    on stays: one fitted between the layers decides by the side the ring
    round it lies on.
  - A doubled patch 0.3 mm off round a corner, over three faces: 96–98 % of
    its 1,662 points taken, none of the part. On a clean scan, none.
- **K11 · Smoothing the cloud · Both · M · P1.** One strength. Points are
  moved onto the surface their neighbours make, edges kept sharp, capped at
  half the tolerance; movement reported.
  **Done (1 December):**
  - `smooth` (filters.js): toward the plane of the 12 nearest, by a
    strength. Never past the limit (0.05 mm by default, the spec's half);
    less where the surface bends.
  - The largest and median move are listed with the step. On a face with
    0.05 mm noise at a 0.04 mm limit, the scatter fell by over 30 %.
- **K12 · Simplify · Both · S · P1.** Uniform, to a point distance, a ratio or
  a count; or geometric, which keeps points at edges and curves (Revo's two
  methods, 40 % by default there).
  **Done (1 December):**
  - `simplify` (filters.js): one point a cell, the first in the cloud's
    order, so the result stays an even sample. Geometric halves the cell
    where the surface bends.
  - A share removed, or a count of points kept, is met within 1 % by
    searching the cell; a point distance is used as given.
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
  **Done (1 December):**
  - Built in dots.js.
  - **By intensity,** where a scan has no colour: the intensity stretched
    from its 1st to its 99th percentile is the brightness, so any scanner's
    range reads the same. On the test plate, every dot found by it.
  - **By shape:** the mesh's own finder (markers.js), looking for a
    sticker's inner and outer size, since the sticker stands proud to its
    rim. It runs on an even thinning of about 8 points a mm².
  - **By colour:** a white disc of a sticker's size, flat and round, its
    dark ring measured.
  - **As a hole:** a loop of rim points round three quarters at least, a
    sticker's size to 3 mm wider, empty, with no wall. A drilled bore has a
    wall and is left.
  - **Filling:** each dot is cut out to its outer edge plus the offset. The
    place is filled from a quadric fitted to the ring outside, as dense as
    that ring, in its colour.
  - **Raised stickers** (6/10 and 3/6 mm): 7 of 7 found, 6 by both shape and
    colour, none wrong. The filled places lie within 0.087 mm of the face,
    with 5,525 points laid for 5,501 taken.
  - **Revo-style holes:** 2 of 3 found and filled within 0.009 mm; the Ø8
    bore never. On a clean plate, no dots.
  - **Finding them:** "Find › Marker dots" rings and lists them, doubtful
    ones unticked; "Add a dot" adds one by a click. They are looked for off
    the base.
  - **Speed:** with colour, the shape search only confirms round what colour
    found. Ten dots on a 2.2-million-point part took 20 s.
- **K14 · The scan check, on the cloud · Both · S · P2.** Noise, doubled
  share, spacing, coverage. Tells a raw cloud from one already fused (even
  spacing, no doubled layers) and picks the defaults for each. A scan too
  noisy or too doubled to fix is said to be so, with the advice the app
  already gives.
  **Done (1 December), Tidy it up with it:**
  - The check (analyse.js, on an even 400,000) reads the spacing, noise,
    unevenness, doubled share, base, pieces, dots and colour, and whether the
    scan is raw. Its words are shown.
  - The steps it calls for (base, isolate, overlap, markers, strays light)
    are what Simple's **Tidy it up** adds, all in one undo.
  - Raw against processed sets the strays' strength: medium on a raw scan
    (or a noisy one), light on one already processed.
  - **Too noisy to fix** is said where the scatter passes ±0.1 mm, with what
    to do (closer, slower, spray); the steps are still offered.
  - On the 257,850-point plate: check 5 s; Tidy took the table, 180 speck
    points, the 2,133-point doubled layer and 6 dots, leaving 49,570.
  - On 2,155,110 points: read 3 s, check 19 s, Tidy 49 s (overlap 12 s,
    dots 20 s).

### Phase 2 · Cloud to mesh, and fixing the mesh

- **K15 · Meshing choices · Both · M · P1.** Quick, for a look, and Fine.
  Closed, as now, or **open**, where what was not scanned stays open. Quality
  as a triangle size in mm, and a detail-or-noise level as Revo's Low, Medium,
  High. The two methods the app has are first measured on K5's clouds against
  a reference before a third is added (decision 1).
  **Done (1 December), but for the measuring (decision 1):**
  - **Closed:** splats, then Banana Scan's wrap. Where the wrap cannot
    settle (a side never scanned), the surface the points' normals close is
    drawn across that side, as a modelling run does.
  - **Open:** that surface, left open where nothing was scanned.
  - **Quick and Fine** make it from at most 600,000 and 3,000,000 of the
    cloud's points. The raw mesh is kept, so changing only its steps does not
    make it again.
  - On the 257,850-point plate, closed by its normals: 139,708 triangles,
    2,607 mm² drawn across the open bottom.
  - **Detail, high, medium or low** (Revo's levels): below high, the
    scanner's noise smoothed off the mesh (over 1.5 or 3 spacings, 0.03 or
    0.05 mm at most), edges kept.
  - **A triangle size in mm:** the mesh reduced to as many triangles as that
    size makes of its area, with what it strayed; a mesh already coarser is
    said so. On the plate, 1 mm: 83,974 → 5,972 triangles, at most 0.065 mm
    off, its triangles about 1.3 mm. The mesh's note gives their size.
  - **The two methods measured** (decision 1) on the plate's true surface,
    the same tidied cloud, quick, high detail: open, 95.8 % of the scanned
    faces' vertices within ±0.1 mm (median 0.008 mm, 95 % within 0.084);
    closed, 72.4 % (median 0.013, 95 % within 1.28). The wrap never settled
    on it (its bottom unscanned), so closed was the normals' surface drawn
    across, which also strays at the scanned faces' edges. One test part;
    the wrap itself, on a part scanned all round, is not yet measured.
  - **The wrap on a part scanned all round (2 December):** Merge_05, Revo's
    merged cloud of a part scanned from both sides, 374,022 points. The
    wrap settles: one closed skin, gaps under 6.2 mm bridged, no faults. But
    its cell sets the detail, triangles about 1.8 mm, the same at Quick and
    Fine (the cloud is under both caps). Each mesh measured against the
    cloud:

    | Mesh | Triangles | Within ±0.1 mm | Median | 95 % within |
    |---|---|---|---|---|
    | Closed (the wrap) | 37,468 | 85.0 % | 0.029 mm | 0.52 mm |
    | Open | 303,072 (529 mm² open) | 90.1 % | 0.013 mm | 0.16 mm |
    | Revo Scan's own | 1,402,351 | 95.6 % | 0.008 mm | 0.088 mm |

    Closed holds the part's shape but rounds off what is under 2 mm. A
    finer wrap, or the open surface closed where it is open, would be the
    next step.
  - **Closed by the normals (2 December).** The surface the points'
    normals close (the open mesh's, drawn across what is open) is now the
    closed mesh, checked and mended by Mesh Doctor; the wrap only where that
    cannot be mended to a closed skin with no faults. First only where it
    drew under 3 % of itself; then tried on six of Revo's scans not seen
    all round (22 to 49 % drawn across), cleaned with Standard, at Quick.
    The wrap settled on two, and lay worse on both:

    | Scan | The wrap | The normals' surface |
    |---|---|---|
    | Cup (fc8168ec) | 6,876 triangles, 79.5 % within ±0.1 mm, its inner groove bridged | 361,624, 100 % |
    | Cap (12a751e2) | 28,486, 67.4 %, 5 % of the points over 9 mm off (the shell's inside bridged) | 362,690, 91.1 % |

    On the other four it did not settle, and the normals' surface, unmended,
    was the mesh already. So the share is no longer a rule. The six again,
    the normals' surface first:

    | Scan | Drawn across | Faults mended | Triangles | Within ±0.1 mm | Median |
    |---|---|---|---|---|---|
    | Cup (fc8168ec) | 27.7 % | 412 | 352,116 | 100 % | 0.006 mm |
    | 63920be9 | 28.7 % | 39 | 79,280 | 88.1 % | 0.014 mm |
    | 823b16bf | 49.1 % | 210 | 196,450 | 99.9 % | 0.007 mm |
    | 476792f2 (thin shell) | 29.7 % | 13 | 165,884 | 95.3 % | 0.021 mm |
    | e529f51d | 26.5 % | 6 | 79,908 | 80.1 % | 0.031 mm |
    | Cap (12a751e2) | 21.9 % | 168 | 359,932 | 91.1 % | 0.012 mm |

    Each closed with no faults left. What is drawn across is a guess, as
    the wrap's bridges were: 14 to 48 % of each mesh lies over 1 mm from
    any point. Their first run with this change failed at the end: the
    Standard preset's repair found nothing left to mend and made no edited
    copy, and the mesh was written from the edited copy all the same. Now a
    mesh no step changed is written as made (`meshing.js`).
  - **Quick's grid made finer (2 December).** The two furthest from
    ±0.1 mm at Quick did much better at Fine, and the cell, not the time
    closing, was what held them back. Closed, the share of the points within
    ±0.1 mm at 8e6 cells (Quick until then), 1.5e7 and 3e7 (Fine):

    | Scan | 8e6 | 1.5e7 | 3e7 |
    |---|---|---|---|
    | e529f51d | 80.1 % | 87.7 % | 92.5 % |
    | Cap (12a751e2) | 91.1 % | 96.0 % | 98.0 % |
    | 63920be9 | 88.1 % | 93.1 % | 96.7 % |
    | Closing (all three) | 4–14 s | 7–21 s | 8–29 s |

    A coarse cell also fills a thin shell solid: of the cap's mesh, 29 % lay
    over 1 mm from any point at 8e6, 16 % at 1.5e7, 5 % at 3e7. Quick is now
    1.5e7 cells (about 180 MB while it is drawn; Fine 360 MB, kept). In the
    app the cap at Quick: closed, no faults, 644,624 triangles, 96.0 %; its
    mesh took 75 s where it took about 35, the job 125 s against 65, most of
    it Mesh Doctor on twice the triangles. The grid's surface had edges four
    triangles share where two sides of a thin wall meet in one cell (1,758
    on Merge_05 at Fine), which Mesh Doctor could mend only by cutting holes:
    now each is paired round the edge and its corners given a copy for each
    side (`closecloud.js` manifoldMesh), so none is left. And the quality's
    grid is now used (it was not): Quick as before, Fine 3.75 times the
    cells. On Merge_05, against its cloud:

    | Mesh | Triangles | Within ±0.1 mm | Median | 95 % within | Faults |
    |---|---|---|---|---|---|
    | Closed, Quick (was the wrap) | 305,998 | 90.1 % | 0.013 mm | 0.15 mm | 0 |
    | Closed, Fine | 656,858 | 95.4 % | 0.010 mm | 0.094 mm | 0 |
    | Open, Fine | 657,688 | 95.4 % | 0.010 mm | 0.094 mm | 59 (54 specks) |
    | Revo Scan's own | 1,402,351 | 95.6 % | 0.008 mm | 0.088 mm | |

    The files are larger for it (a closed mesh at Quick 15 MB, at Fine 33 MB,
    where the wrap's was 2 MB); a triangle size makes them smaller. Before,
    the open mesh at Quick had 1,028 faults.
- **K16 · Holes, told apart · Both · M + Engine · P1.** Every hole listed and
  classed: marker hole, small gap, bore end (left open, as now), a side not
  scanned, the edge of an open sheet. Fill by size limit (diameter or
  perimeter), by a click on its rim, or all of one class; flat or curved
  (exist), **tangent** and a **bridge** across a large hole (Engine). The view
  colours what will be filled and what skipped before it is done. A large
  opening is never closed without asking; Revo Scan closing a foot's whole
  sole is the complaint this answers.
  **Done (1 December):**
  - **Fill holes** by a size limit, by rim numbers from the list, or at a
    clicked place; tangent (Banana Scan PR 59), curved or flat.
  - **Bridge:** two clicks on a rim lay a strip across, to fill each half
    after.
  - **The list of rims:** each hole with its width, perimeter, centre and
    whether it is filled, with **Fill it** on each. A larger opening is
    listed, never closed without asking.
  - **Holes told apart** (holeclass.js): a bore's end (round, a wall going
    in from its rim, along the face's normal or the points' own axis where
    no face surrounds it), a marker's hole (round, 2.5–14 mm, no wall), a
    small gap, a side not scanned. The edge of an open sheet is a side not
    scanned here.
  - A fill by size leaves bores' ends open unless asked; "Fill the …" fills
    all of one kind. The list gives each its kind; the view rings each in
    its colour, green where the fill takes it.
  - On the plate meshed open: its Ø8 bore's end kept open, the unscanned
    bottom listed.
- **K17 · Marker dots on a mesh · Both · S · P1.** For a scan that arrives as
  a mesh: today's removal, with K13's sizes, offset and list.
  **Done by K13:** a cleanup job turns a mesh into points on import, so its
  dots are taken in the cloud with K13's sizes, offset and list. A modelling
  run keeps its own removal on the mesh.
- **K18 · Mesh smoothing, whole and by brush · Both · M · P2.** Today's
  presets, plus strength, cap and keep-edges in Engineer. A brush with a size
  and a strength, for a rough spot (Revo's Smooth Brush).
  **Done (1 December):** smooth all over, or with a brush whose strokes are
  kept as spheres; bump size, limit and keep-edges in Engineer.
- **K19 · Mesh simplify · Both · S · P2.** By tolerance (exists), by ratio, by
  triangle count; the deviation it costs shown before it is kept.
  **Done (1 December):** by ratio, tolerance or triangle count, reduced and
  applied on the engine. The step's line says what it cost: triangles before
  and after, how far the mesh strays at most and within what 99.9 % of it
  lies, and "past ±0.1 mm" where it does. It is said as the step is played,
  and the step can then be switched off or undone; it is not tried apart
  first.
- **K20 · Mesh check and repair · Both · M + Engine · P2.** Revo 6.4.5's Mesh
  Doctor: edges shared by more than two triangles, doubled and zero-area
  triangles, flipped faces, small holes, small pieces, each with its count;
  fix all or one kind.
  **Done (1 December), with faults it cannot mend:**
  - Banana Scan's Mesh Doctor (PR 60): each kind with its count, read after
    every run. **Repair** fixes all, or the kinds chosen.
  - On the plate, one repair took 487 faults to 14 (12 non-manifold edges,
    2 doubled triangles). A second repair left the same 14; it took 35–50 s.
    This was sent to the Banana Scan session to look into.
  - Fixed in Banana Scan PR 61, pinned 1 December (e5354fb): the same plate
    repairs from 487 faults to 0 in 12 s; the Draft plate from 163 to 0.
- **K21 · Cut and close, mirror, scale, flip · Engineer · S · P3.** The
  engine's tools given controls. A cut at a height that closes the cut is
  asked for on Creality's forum.
  **Done (1 December):** cut on a plane at an offset, keeping either side,
  the cut closed or not; mirror, whole or symmetric; flip. **Scale** is a
  step on the cloud's list (by one factor or one an axis, about the scan's
  middle or the origin), so the mesh is made from the scaled points.
- **K22 · Save · Both · M · P1.** Cloud: PLY (binary, colour, normals), XYZ,
  ASC, PTS, PCD, E57. Mesh: STL, PLY, OBJ, 3MF, GLB. The report as PDF and
  JSON: the steps, the counts, the movement, what is inferred. **Model this
  part** starts a normal run from the cleaned scan.
  **Done (1 December):**
  - The mesh as STL, 3MF, OBJ, PLY or GLB; the cloud as PLY, XYZ, ASC, PTS,
    PCD or E57. Each is read back the same by the app's own readers in the
    tests.
  - **E57** (e57write.js, no library): pages with their CRC-32C, one
    compressed vector, x y z as micrometre integers in metres, colour and
    intensity where the cloud has them; written page by page (2 million
    points in half a second). Checked by the app's own reader, not yet by
    another program's. **Checked with pye57 (libE57Format, the library
    CloudCompare reads E57 with), 2 December:** a cloud not round the origin
    (any Revo scan) was refused: a coordinate's field in the prototype was
    written without a value, which the library takes as 0, outside the
    field's bounds. Each now holds its minimum. Read back since: a cloud
    with colour and intensity, one without, one 12 to 34 m from the origin,
    an empty one and Merge_05 (374,022 points), every point within
    0.0005 mm, colours and intensity exact.
  - **Model this part** makes a new part for CAD from the mesh (where one
    was made from the points as they are) or the cleaned points, and starts
    it in the queue.
  - **The report** (cleanreport.js), written at each run beside the cleaned
    scan: JSON, and a page printed to PDF by the engine's browser (HTML
    where it cannot print). The scans, every step and what it did, how far
    any point was moved, what is made up rather than scanned (dots filled,
    holes filled, sides drawn across), the mesh. "The report" opens it as
    the steps stand. Printing waited for the file itself, not the blank
    page a new tab starts on (the inspection report too).
- **K23 · One click · Simple · M · P1.** The whole of phases 1 and 2 with the
  defaults K14 picked, the before-and-after view and the list of lines.
  **Done (1 December):** Simple's **Make the mesh**
  meshes the tidied cloud and adds Mesh Doctor's repair and a tangent fill of
  the holes under Settings' size, in one undo. Points, mesh or both can be
  shown. **Compare** shows the scans as read (placed as they stand, before
  any step) in the result's place, or in grey behind it: what the steps
  took is plain.

### Phase 3 · Aligning and merging scans

- **K24 · Several scans in one job · Both · M · P1.** Clouds and meshes, each
  with its own pose, colour, show or hide, and a lock. A pose can be copied,
  saved, and used again on a finer export of the same scan. Revopoint's forum
  calls a kept alignment one of its most requested features.
  **Done (1 December):**
  - Each scan has a pose, a colour, show or hide, and a lock. A pose can be
    copied and pasted (Engineer).
  - Kept lists hold the poses by the scans' file names, so a list used on
    another export of the same scans places them again. A file read again
    under the same name keeps its pose.
  - A mesh is read as its vertices, as in phase 0, and can be **kept as
    scanned** (the mesh's "as scanned"): its own triangles, less those a
    step took a corner of, each corner found again by its exact position.
    STL, OBJ, 3MF and PLY (ASCII or binary). Refused for a point cloud, or
    where a step moved the points (smoothing, scaling); what was taken
    leaves holes for the mesh's fill.
- **K25 · Automatic alignment · Both · L · P1.** A rough fit by shape, then a
  fine fit, on all the scans together with the error spread over them, not
  pair by pair. It reports overlap, the fit's error and whether the answer is
  ambiguous (a symmetric part), and refuses rather than guess. Revo Scan
  takes up to 9 scans and needs 10 % overlap; match both.
  **Done (1 December); measured on real scans 2 December (below):**
  - **The rough fit:** each scan thinned to about 8,000 points (5,000 past
    four scans) and described (FPFH). The distinctive points are matched
    both ways and fitted by RANSAC.
  - **Each fit judged** by how much of the scan lies on the other, less 20
    times the share that contradicts it: inside the other's solid, or out in
    front of its surface where it looked and saw nothing, away from its open
    edges.
  - **Then the fine fit** (ICP, point to plane). The scans are joined from
    the locked ones along the pairs that share most, then each is fitted
    again to all the others, so the error is spread.
  - **Refused, with the reason:** a second fit nearly as good elsewhere (a
    symmetric part); a best fit that contradicts the other by over 2 %;
    under 10 % in common. There is no limit of 9 scans.
  - **On test scans** from three and four sides: each placed within 0.03
    mm, at 0.02 mm RMS (noise 0.02 mm), in 1–3 s a pair.
  - **Not placed:** a plain cylinder and a plain box are refused as
    ambiguous. So is a box turned over between two scans that share only its
    plain sides: its edges match the turned-over way, and that fit
    contradicts the other. Three points place it.
  - **Measured on real scans (2 December)**, Revo Scan 6's five merges in
    `testdata/revo` (Merge_01–05: two or three scans each, the sources
    among the copies). Revo's own poses (the merge's `merge_depends`) are in
    a frame it does not write out, so the truth was each source fitted
    closely onto the merge's own cloud from the app's pose. Where the app
    placed a scan it was right:
    - Merge_05 (two large scans): within 0.03 mm of Revo's merge on average,
      0.05 mm at worst.
    - Merge_01: 89 % in common at 0.13 mm; Revo's merge sits 0.6 mm from it,
      with no more of the scan on the merge either way, so which is nearer
      is not settled.
    - Merge_03 (a cup on its turntable, three scans): one placed within 0.13
      mm; one refused as ambiguous (the cup is nearly round).
    - **Refused though right:** Merge_02 (a D-shaped plate 40 mm across and
      4 mm thick, top and bottom; 90 % in common, 0.12 mm from Revo's) and
      Merge_04 (the cap; 0.6 mm from Revo's after the fine fit): 8 % and 2.2
      % contradict the other. The two scans see the rim differently, one
      rounded, the other a sharp corner. Loosening the 2 % (counting only
      points deeper than three voxels, or leaving out bends) let flipped thin
      parts through on test scenes, so it stays; three points place them.
    - **Changed:** the far side of a thin wall (behind the other's surface,
      facing the other way) no longer counts as passing inside: a 2.5 mm
      plate's true pose read 43 % inside and could not be found. Where the
      best fit contradicts the other, it is tried turned half round each of
      the scan's axes: a block turned over between scans goes back right in
      3 tries of 4 (none before). Tried after every fit, the turns made
      near-symmetric parts doubtful and once took a worse fit, so they are
      not. The five merges place exactly as before.
    - **Still wrong:** a thin L (a 2.5 mm plate with a wall at one end)
      turned over is placed wrong in 1 try of 4, 135 mm off, as before: its
      top lands on its bottom.
    - **Markers:** Revo's `marker_framework.mkf` (int32 3, the count, then
      104 bytes a marker: position, normal, as doubles first) places a part
      only if it stayed among its markers. The D-shaped plate was turned
      over between its scans: 71 markers matched at 0.2 mm, and the part
      came out 2.5 mm off.
    - **Cleaning first:** each scan cleaned alone changed nothing here (the
      cup's turntable stayed, refused by the base guard, and the others had
      nothing to take). The scans cleaned together before aligning did harm:
      doubled layers took the overlap between unaligned scans, and the
      D-shaped plate was placed wrong. The page already says to align first.
    - **The spacing** comes from the largest scan: the cup's turntable made
      its points 2.3 mm apart, and one pair fitted 62 % in common one run
      and 7 % the next, by which points were sampled. **Tried (2 December)**
      from the smallest scan instead, 1.39 mm on the cup: its third scan,
      placed before, came out ambiguous, and the cap's offered fit (below)
      went wrong, 0.85 mm off Revo's. The other merges did not change. Left
      as it was. **Tried again (2 December)** from the median scan, and
      between the largest and the smallest (their geometric mean): on the
      cup both leave the third scan ambiguous, as the smallest did, and the
      median put Merge_01's second scan 1.6 mm off Revo's where it is
      0.6 mm; the mean placed the D-shaped plate's second scan 0.4 mm off,
      a quarter of it on Revo's merge, where the fit offered now is 0.08 mm
      off. The cup's turntable coarsens the others, but at the coarser
      spacing the cup's third scan is placed; no rule tried did better. Left
      as it is.
  - **A refused fit offered (2 December).** A scan refused for a doubt (its
    best fit passes through the others, or another is nearly as good) is no
    longer left where it stood with nothing to look at. Its best fit is made
    fine on the scans placed and shown in place, marked "not placed for
    certain", with why, its share on the others and its gap, and a box,
    "keep this fit". Keep takes it only if ticked; it is never placed by
    itself. Of the merges' refusals, the fit offered was right in each:
    - the D-shaped plate, 0.08 mm from Revo's merge on average (0.14 at
      worst), 87 % on the other at 0.20 mm;
    - the cap, 0.28 mm (0.40);
    - the cup's ambiguous scan, 0.19 mm (0.75).
- **K26 · Three-point alignment · Both · M · P1.** Two panes, numbered pairs,
  three or more, refused if they lie in a line. The preview moves from the
  third pair on, each pair shows its own error, a point can be dragged, and
  picks snap to hole centres and markers. A fine fit after it is optional.
  **Done (1 December):**
  - Side by side: the left scan is moved onto the right.
  - Pairs are coloured in order, refused along a line. Each pair's gap is
    shown from the third pair on.
  - Fit closely after is optional; it is kept only where it lays more of the
    scan on the others.
  - **A picked point is dragged** along the scan (pressed, the view held
    still), and **picks snap** to a marker dot's centre or a round hole's
    rim's centre near them (snap.js: the dot finder, else a circle fitted
    to the edge points round the click), "Snap to dots and holes". On the
    plate, a click 1.6 mm off its Ø8 bore landed on its centre in 0.3 s.
- **K27 · Marker alignment · Engineer · M · P2.** K13's dots matched between
  scans by the distances among them, automatically or by picking three marker
  pairs; a Revopoint global-marker PLY read in. Creality and Shining have
  this; Revo Scan 6 dropped it and its users miss it.
  **Done (1 December), but for the global-marker file:** each scan's dots are
  found on its points as read (before a step takes them away). The scans are
  placed one by one, by the distances among the dots, with three in common
  at least. Three marker pairs picked by hand: three points with snapping,
  each pick landing on its dot's centre. Not done: reading Revopoint's
  global-marker file, whose layout is not published: a sample export is
  wanted (decision 4).
  **Revo Scan's marker files read (2 December).**
  - **Why they are needed:** Revo Scan cuts the dots out of the points it
    fuses. On nine of its scans the dot finder found none at all, so on Revo
    scans marker alignment works from Revo's own lists or not at all.
  - **The layout:** the global-marker file (`GlobalMarkers/<id>/fuse.mkf` in a
    global-marker project; the library project `GlobalMarkerLibrary` in the
    copies is empty, tx22's holds 150 markers) has the same layout as each
    scan's `marker_framework.mkf`. That is an int32 3, the count, then 104
    bytes a marker: its centre and its normal, as doubles first
    (`markerfile.js`).
  - **In a cleanup:** an `.mkf` dropped with the scans goes with the scan of
    its base name (`cap2.mkf` with `cap2.ply`), and gives that scan's markers
    in place of the dots found on its points. An `.mkf` of no scan's name is
    the frame. It is placed first, on the locked scans or on the scan that
    fits it best (held still), and every scan is fitted onto it as well as
    onto the others. So two scans need no markers in common with each other.
    On a frame, six markers in common are asked, not three. The page says
    which frame was used, which scans' markers came from their file, and
    that markers place the mat, not the part.
  - **Measured:** 46 Revo scans' own lists fitted onto tx22's frame. The
    nine made on that mat matched 28 to 95 of its markers at 0.03–0.09 mm.
    The rest matched 3 to 7 by chance at 0.2–0.4 mm, some not ambiguous:
    hence the six.
  - **Merge_04 (cap2 and cap):** cap placed through the frame and by the two
    lists directly agree to 0.014 mm, from 41–45 markers each at 0.06 mm rms.
    But only 3 % of cap lies on Revo's merge from there. The cap was turned
    over on the mat between the scans, so the markers place the mat right
    and the part wrong, as with the D-shaped plate above.
  - **A Revopoint global-marker PLY** (the plan's wording) was not among the
    copies; not read.
- **K28 · Nudge, and the part's axes · Both · S · P2.** Arrow keys, the gizmo
  and typed values, as Revo's Transform Model. Fit a flat and make it the
  base, pick the origin: the axes check, opened to a cleanup job.
  **Done (1 December):** the gizmo (move or turn) about the scan's middle;
  the arrow keys and Page Up/Down (Shift ten times, Alt a tenth); a typed
  move and turn; Enter keeps, Esc cancels. **Set the axes** (Engineer): a
  click on a flat face, then on the origin, adds a step (`place`) that
  turns the scan so the face lies on XY with the part above it, and moves
  the origin to 0. On the plate turned 30°, its top face to within 0.1 mm
  of XY.
- **K29 · What you approve is what you get · Both · S · P1.** The merge uses
  the previewed pose and aligns nothing again. A colour map of the gap
  between scans, and the overlap share, live. Revo Scan's merge re-aligns on
  "Generate Model" and can come out skewed with no warning.
  **Done (1 December):**
  - Every alignment is a proposal, shown on the view with each scan's figures
    or why it was not placed. Nothing changes until it is kept, in one undo.
  - Merging and meshing use the poses kept; nothing is aligned again.
  - **Colour by gap between scans:** each point's distance to another scan,
    with each scan's share on the others. It is worked out again after each
    kept change, not while dragging.
- **K30 · Merge · Both · M · P1.** Of cleaned scans, not raw ones. Where
  scans overlap the better-seen layer is kept (K10 across scans); points
  outside the overlap are not touched. The merged cloud is a new result and
  the scans stay.
  **Done (1 December):**
  - **Merge the scans** is a step on the list. In cells four spacings wide,
    where several scans hold the surface, the denser and less scattered is
    kept.
  - The others' points there go only where it has a point within two
    spacings, so no gap opens. Points outside the overlap are not touched.
  - Alignment works on the steps played without the merge.
  - Three side scans: 154,401 points down to 60,202.
- **K31 · Point pairs for mesh pieces · Both · S · P2.** "Scanned in pieces"
  passes K26's pairs to the engine, which already takes them.
  **Done (1 December), in the API only:** `POST /api/jobs/{id}/pieces` takes
  pairs for each piece, and the run passes them to Banana Scan's Merge scans
  in place of its own search. There is no page to pick them yet. In a
  cleanup, scans are placed by K25 and K26 instead.

### Phase 4 · AI

**On your own scans (2 December):** "which is the part?" with the same model
on five Revo scans, $0.042 in all (5–17 s each):
- **In every one, the part found,** and every piece the rules call marker
  blocks or the mat called marker or background. On 63920be9 and 823b16bf
  the model agreed with every piece.
- **476792f2:** a thin curved shell, the part, with a round piece under it.
  The rules call the piece a fixture; the model was unsure (0.4), so it is
  asked. The model called four small islands on the shell's ragged edge
  part, where the rules say fixture, and those are asked too. **Looked at
  (2 December), left asked:** each is about 1.2 % of the part, 0.9 to
  1.7 mm from it (the pieces are joined at 0.85 mm), but only 11 to 44 % of
  each lies within 5 mm of the shell, and the largest is a disc tilted off
  its surface: nothing says they are the shell's own. A rule calling such
  pieces part would be a guess either way, so the question stays.
- **e529f51d:** the turntable's rim, "not known" to the rules, called the
  table (0.83), and asked.
- **fac429a2:** each of the mat's lattice pieces called background, "a thin
  patch of the marker mat … including circular target patches".

**Built 1 December, then tried with a real model** (OpenAI GPT-6.1 Sol on
OpenRouter, $0.037 in all), on test scenes, not yet on your own scans:
- **The raw plate** (on its table, with specks): the part and the table
  told right, in 4 s, for $0.004.
- **A bracket on a table, with a clamp block and a round post beside it:**
  every piece told right, with reasons that used the description. Simple
  then took the table, the block and the post in one click; the bracket was
  left whole.
  - Before a fix, Simple asked about the block and post instead. The rules
    give a fixture only 0.5, under the 0.6 asked of them, so a fixture could
    never be taken.
  - The pictures were then fitted to the pieces; before, the table filled
    them.
- **Ask in words,** "take away the specks floating above it, and keep the
  holes open": it kept only the bracket and said no fill was added.
  - Before a fix, the point it gave was a box's centre, in the air. The table
    now gives a point on each piece.
- **The assistant,** asked nothing: 7 turns, 26 s, $0.019.
  - It removed the table, saw it had shaved 553 points off the bracket's
    foot, undid that, and kept the bracket alone (29,224 points, all of it).
  - So the base step trims a part standing on the table; worth a look in
    phase 1 (K8). Fixed 1 December: see K8.

Phases 1 to 3 work with no model at all. AI adds judgement where rules run
out, and only ever proposes lines in the list of steps.

- **K32 · Pictures of a cloud · Agent · M · P1.** Drawn by the service, with
  no window needed: six views and close-ups, clusters coloured and lettered,
  a scale bar.
  **Done (1 December):**
  - Points are splatted into a depth buffer: nearer is brighter, with an
    outline where the depth jumps. Six views make one sheet; a close-up of a
    box is seen from three sides.
  - Pieces are coloured and lettered, the largest 20 at most. Specks are
    counted together and not lettered.
  - On the 257,850-point plate, the sheet and a close-up drew in 0.3 s.
  - An agent gets them over `GET …/clean/pictures`.
- **K33 · Which of these is the part? · Both · M · P1.** The model set up in
  the app gets K32's pictures, K8's table of clusters and your description of
  the part, and labels each cluster: part, table, clamp, hand, putty,
  background, fixture. Where the rules and the model agree and are sure,
  Simple applies it. Where they differ it asks once, with a picture: "Is this
  your part?"
  **Done (1 December):**
  - **The model is given** the sheet (where it can see), the rules' table
    and the description, and labels each piece. It also says whether the
    grey flat is the table.
  - **A piece is taken away only when** the rules and the model both say it
    is not the part, the model is 0.7 sure and the rules have an opinion
    (0.5: a fixture; "unknown" is none).
  - **Simple keeps those steps at once.** Engineer shows them with "Keep
    these steps".
  - **Where they differ,** or either is unsure, a piece over 1 % of the part
    is asked about once, with its close-up: "Is A your part?"
- **K34 · Ask in words · Both · M · P2.** "Take off the clamp on the left",
  "that hole at the top is real, leave it open", "smooth only the flat face".
  Each becomes a line in the list.
  **Done (1 December):**
  - The model is given the operations and their numbers, the selection
    shapes, the list as it stands, the pieces and the mesh's holes.
  - Its steps are checked as any step is and shown before they are kept;
    those that do not check are said.
  - The smoothing step takes a selection ("Only the selection" in the form),
    so "smooth only the flat face" becomes a smoothing of that place.
- **K35 · A cleanup assistant, and tools for your own agent · Agent · L · P2.**
  The steps as tools (`cleanup_state`, `cleanup_render`, `cleanup_apply`,
  `cleanup_undo`, `cleanup_finish`) for the app's model, within the turn and
  spend limits a run has now, and over the app's MCP server as
  `scan2cad_clean`.
  **Done (1 December):**
  - **In the app** (Engineer, "Let the AI clean it"): the five tools within
    the turn limit (Settings' steps, 40 at most) and the run's spend limit,
    less what the month has left.
  - Every step it adds is the list's, by the AI model, and undoable.
  - **Over MCP,** `scan2cad_clean` has start, state, pictures, apply, undo
    and finish.
- **K36 · A second look at doubtful places · Both · M · P2.** Holes the rules
  cannot class, dots marked doubtful, a region both smooth and noisy: the
  model sees a close-up and says which it is and why. The answer is shown as
  a suggestion.
  **Done (1 December):**
  - The doubtful dots and the mesh's open rims are numbered on close-ups.
  - So are patches both smooth and noisy: points scattering off their
    plane past three times the scan's noise, over an area that is filled
    (an edge, an outline or a bore's rim is a band round nothing, and is
    left out).
  - Each answer is a suggestion with its step: a dot added or left, a hole
    filled or left open, a patch smoothed there only (noise) or left
    (texture).
- **K37 · Click to select an object · Engineer · L · P3, a trial.** A local
  segmentation model (Segment Anything 2, Apache licence) on pictures of the
  cloud, its mask carried back onto the points. Tried only if K33 leaves
  misses (decision 2).
  **Not started:** decision 2 waits for K33's results on real scans.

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
  **Done (1 December):**
  - **What a preset is** (cloud/cleanpresets.js): what to do with what the
    scan check finds — the base, loose pieces, doubled layers and dots each
    taken or left, the dots' offset — the stray filter's strength (or the
    check's), smoothing, thinning to a distance, and the mesh: closed or
    open, quick or fine, repair, holes filled up to a size.
  - **Built in:** Draft (medium strays, thinned to 0.4 mm, a quick mesh),
    Standard (the one click as it was), Fine detail (light strays, dots cut
    0.3 mm past their edge, a fine mesh, holes filled to 3 mm).
  - **Beside Tidy it up**, a preset to tidy with; Make the mesh follows it.
    Engineer keeps the list as a preset of yours ("Keep as a preset"), named
    for a scanner; what a preset cannot hold (a selection, thinning by a
    share) is said.
  - **Per scanner:** the scanner is the drop's scanner calibration; the
    preset last used with it is offered for it again (Settings
    `cleaning.lastFor`). Not read from the file: scanners' exports do not
    say which scanner made them.
- **K39 · Many at once · Both · M · P2.** The Inbox, `scan2cad --clean`, and
  Select in the window. Revo Scan 6 took batch processing out.
  **Done (1 December):**
  - **A preset played unattended:** a cleanup made with a preset checks the
    scan at its first run and plays the preset's steps, then its mesh (one
    undo, by the app); after that it is the list's, changed by hand.
    Several scans in one cleanup wait to be aligned.
  - **In the window:** "Clean it with" by the drop, when cleaning: each scan
    dropped or chosen is a cleanup of its own, cleaned as it comes in.
    "Myself, step by step" keeps the old way.
  - **The inbox:** a `Clean` folder in it takes scans to clean with Settings'
    preset (Standard by default); `Clean/<preset name>` with that one; a
    details file beside a scan can say `{ "clean": "Draft" }`.
  - **The command line:** `scan2cad --clean` and `--clean-with <preset>`; the
    files in `<scan name> clean`, the points kept and the mesh's triangles
    said.
  - On the plate on its table, played unattended with a points-only preset:
    the table taken whole, over 95 % of the part kept (test
    cleanpresets.test.js).
- **K40 · The guide and the languages · Simple · M · P2.** A guide topic; the
  page in the app's ten languages.
  **Done (1 December):** two guide topics, "Cleaning a scan, no CAD" and
  "Many scans at once, and cleanup presets"; Revo Scan's keys as the cleanup
  has them in Help › Keyboard; every text of the cleanup in the app's ten
  languages.

### Phase 6 · After the review of 2 December

The plan read whole against the code (`dev`, 1d480e1). K41 and K46 are
built; the rest is not.
In three groups: what is wrong now, what is missing, what could be better.

**Wrong now**

- **K41 · The report's drawn-across figure · Both · S · P1.** The report
  says 0 mm² drawn across for a closed mesh. The closed mesh's words changed
  on 2 December ("N mm² (27.7 %) drawn across") and `cleanreport.js` still
  looks for "N mm² drawn across", so it finds nothing. The area is passed as
  a number, not read out of words, and a test holds the report to the mesh's
  own figure. This is the guessed surface the accuracy rule says must be
  shown.
  **Done (2 December):** the mesh keeps the area as a number (`drawnAcross`
  in its record, mm²; null for the wrap, whose bridges are not measured),
  and the report takes it from there. A mesh made before reads it from its
  words, in either wording. Tests in cleanmesh.test.js and
  cleanreport.test.js.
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
- **K43 · Decisions 1 and 2 settled · S · P1.** Both wait on results that
  are in.
  - Decision 1 still recommends a third way to mesh. Closed by its normals
    at Fine now lies 95.4 % within ±0.1 mm on Merge_05, Revo Scan's own mesh
    95.6 %. Recommended: not needed, closed.
  - Decision 2 (K37, a local segmentation model) waits for K33 on real
    scans. On five of them the part was found in each (phase 4).
    Recommended: K37 dropped, unless a scan turns up that K33 gets wrong.
- **K44 · The accuracy rule and mesh simplify agree · Both · S · P1.** The
  rule says a step that would pass the cap stops and says so. Mesh simplify
  (K19) says "past ±0.1 mm" and carries on. Either it stops at the cap
  unless told to go past it, or the rule says which steps only warn. Every
  step that moves points or the mesh is read against the rule (smoothing,
  hole filling, simplify, the triangle size).
- **K45 · Quick is quick again · Both · M · P2.** "Quick, for a look" took
  75 s on the cap after its grid was made finer, most of it Mesh Doctor on
  twice the triangles (302 faults mended).
  - What kinds those faults are is read first.
  - Those the surface's own making causes are mended where it is made
    (`closecloud.js`), so Mesh Doctor only checks.
  - A closed mesh is reduced by tolerance by default (K19), for files of
    15 and 33 MB.
  - Aim: Quick's mesh on the cap in 40 s or less, at the 96.0 % it has now.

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
  **Done (2 December):** `server/bench/revo.mjs`, with `bench/cloudmesh.js`
  measuring a mesh against its cloud; in `bench/README.md`.
  - `mesh` drives a running app as the page does: a cleanup job a scan with
    a preset, then each quality and way asked. `align` runs the app's own
    alignment on each merge's sources and fits each scan onto Revo's merge.
    `--compare` sets runs side by side.
  - Results in `testdata/bench-results/revo-*.json`, each mesh with its
    figures, faults, the area drawn across and the time.
  - Tried in the scratch app, and it gives the figures this plan gives:
    63920be9 93.1 % at Quick closed, 96.7 % at Fine; e529f51d 87.7 % at
    Quick (K15); Merge_05 placed 0.03 mm from Revo's merge (0.05 at worst),
    Merge_02's offered fit 0.08 mm (0.14) (K25).
  - New from it, 63920be9: open, 92.5 % at Quick and 96.1 % at Fine with
    1.4 % and 0.2 % of the mesh over 1 mm from any point; closed, 34.5 % and
    23.4 %, what is drawn across. The area drawn across is now in the mesh's
    record (K41): 3,814 mm² on 63920be9, 4,834 on e529f51d.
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
- **K49 · An audit of the cleanup's code · M · P1.** The audit of
  30 November was written before any of this, and does not name it: 27
  files and about 8,500 lines in `server/src/cloud`, `public/clean`, the
  routes under `/api/jobs/{id}/clean`, the inbox's `Clean` folder,
  `scan2cad --clean`, `scan2cad_clean` over MCP, and what reads files a
  stranger made (`markerfile.js`, the colour readers, mesh import) or
  writes them (`e57write.js`). The same heads as that audit, its findings
  added to it.
- **K50 · Clouds without normals, measured · S · P2.** The closed mesh
  rests on the normals, and every Revo scan brings its own. The Revo scans
  with their normals taken off (as an XYZ export has none) are meshed, and
  held against the same scans with them: within ±0.1 mm, faults, and thin
  walls most of all, where a normal turned the wrong way closes the wrong
  side.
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
- **K52 · Marker files for dots and holes · Both · M · P2.** Only
  `align.js` reads Revo's marker files. They also say where every marker
  was.
  - A marker on the part marks its hole as a marker's hole (K13, K16), in
    place of telling it by its shape.
  - The dot finder measured on the real scans against them: found, missed,
    wrong. So far it is measured on the bench's plate only, and on nine
    Revo scans it found none.
- **K53 · Colour on the mesh · Both · S · P3.** The points keep their
  colour (K2); `meshing.js` gives the mesh none. Checked first; then each
  vertex takes the colour of the points nearest it, written in PLY, GLB,
  3MF and OBJ. Not texture, which stays out.
- **K54 · A page to pick pairs for mesh pieces · Both · S · P3.** K31 is in
  the API only. "Scanned in pieces" gets K26's two panes.
- **K55 · A cloud as OBJ · Both · S · P3.** Revo Scan writes a cloud as
  OBJ; the parity table points at K22, which does not.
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

**Could be better**

- **K57 · The thin L turned over · Both · M · P1.** A 2.5 mm plate with a
  wall at one end, turned over between scans, is placed 135 mm off in 1 try
  of 4, and is not refused. It is the one wrong answer the alignment gives
  without a doubt said; every other is refused or offered. Either placed
  right, or refused: a fit whose two scans face the same way over most of
  what they share, on a thin part, is the turned-over one.
- **K58 · Alignment steady whatever the sample · Both · M · P2.** One pair
  fitted 62 % in common with one sample of points and 7 % with another. The
  spacing comes from the largest scan; from the smallest, the median and
  between, each did worse somewhere (K25).
  - Not tried: a spacing for each pair, from the two scans fitted.
  - Not tried: the base taken out of each scan before it is described (the
    cup's turntable is what coarsens the others).
  - A fit made from two or three samples, and called doubtful where they
    disagree.
- **K59 · A part moved on its mat, said · Both · S · P2.** Markers place
  the mat, not the part: the cap and the D-shaped plate were turned over
  between scans, the markers matched at 0.06 mm, and 3 % of the cap lay on
  the other scan. After a marker fit, the share of the scan on the others
  is read; where it is low the page says the part was moved on the mat, and
  the fit by shape is offered in its place.
- **K60 · A grid only near the surface · Both · L · P2.** The closing grid
  is laid over the part's whole box, 12 bytes a cell, so a thin shell and a
  large part get a coarse cell (K15, K51). Cells kept only within a few
  cells of the points would let the cell be 1.5 spacings on any part, in
  the memory Fine uses now. Measured on the cap (its shell 5 % filled at
  Fine) and on the largest Revo scan before it is kept.

## Parity with Revo Scan 6.4.5

Post-processing only. "Have" means in the app today.

| Revo Scan 6 | Here |
|---|---|
| One-click Edit, with a panel of steps and numbers | K23, K38 |
| Up to five fusion and mesh results kept | K1 |
| Fusion of raw frames, point distance | Not possible from an export. The point distance itself: K12 |
| Remove Outliers | K6 |
| Remove Marker: inner diameter, offset | K13, K17 (have, at two fixed sizes) |
| Edit raw data, edit markers | K9, K13's list |
| Key frames edit | Out: an export has no frames |
| Isolation, rate | K7 |
| Overlap detection, vertical distance | K10 |
| Smooth and simplify the cloud | K11, K12 |
| Rectangle, polygon, lasso, connected, clip, invert, select through | K9 (have brush, lasso, box) |
| Smart Crop (AI, from the camera picture) | K8, K33 |
| Base removal (while scanning only) | K8, after the fact |
| Undo and redo | K1 |
| Quick and high-quality meshing, fill holes while meshing | K15, K16 |
| Mesh isolation, smooth, simplify | Have in the engine; K18, K19 |
| Fill holes: plane, curved, by click | Have in the engine; K16 |
| Mesh Doctor | K20 |
| Smooth Brush | K18 |
| Transform Model | K28 |
| Feature alignment, up to 9, with preview | K25, K29 |
| Manual alignment, three or more pairs | K26 |
| Two-point measure | Have: distance, angle, circle |
| Texture, texture capture, 3DGS | Out. Point colour is kept (K2) |
| Import STL, OBJ, PLY | Have. `.revox` out: undocumented |
| Export cloud PLY, OBJ, ASC; mesh PLY, OBJ, STL, GLTF, 3MF, FBX | K22. FBX out |

**Beyond it**, from the other programs and from users: steps that can be
changed after the fact (none has it); click a cluster to keep it; base removal
after scanning; tangent fill and bridges (Creality, Shining, Artec); marker
alignment (Creality, Shining); holes told apart; kept and locked poses; all
scans aligned together; batch; presets; AI on a fused cloud; any scanner's
files in.

## Not in this plan

Fusion of a scanner's raw frames, texture mapping from the scanner's photos,
Gaussian splats, reading `.revox` or other project files, FBX, running the
scanner. Each needs data only the scanner's own program has, or a format
nobody documents.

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
2. **A local segmentation model (K37).** About 150 MB to 900 MB of weights and
   a runtime to ship. Recommended: wait for K33's results.
   **To settle (review, 2 December, K43):** K33 found the part on each of
   five of your scans (phase 4). Recommended now: K37 dropped.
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
   the originals untouched. Among them: scans among marker blocks
   (823b16bf, 72f3b78a, 18bccfa2, fc8168ec, 63920be9), on turntables
   (fc8168ec, e529f51d, e5e35d26), merges of two or more scans (the
   Merge_0x projects), markers on the part (12a751e2, 20 of Revo's markers
   on it), and the cap. 34 were scanned with markers, and their
   `marker_framework.mkf` says where every marker was. Used so far for the
   marker blocks (K7) and the setting below; with the code before the
   blocks, the setting took over 2 % in 13 of 98 clouds and meshes (12
   scans), each looked at: tables, turntable plates, marker discs, the
   table seen through a plate's holes and specks, nothing of a part. At
   first it missed a sparse lattice of mat lines (fac429a2), which stayed
   with the part, and fc8168ec's cloud was not used: its cup stands 14.3 mm
   off the turntable's plane (on something the scan did not see), and the
   base guard trusted no base the part does not reach. **Both mended
   (2 December, K7):** the lattice's pieces are found as the mat, and a
   base the marker blocks stand on is trusted though the part stands off
   it; fc8168ec's cloud is now cleaned to 92,175 points.
5. **Cleanup for ordinary runs.** Whether phases 1 and 2 also run ahead of
   CAD modelling once the bench shows no loss. Recommended: yes, behind a
   setting. **Yes (2 December), built:** Settings › Pipeline, "Clean the scan
   before modelling", off unless chosen (`cleaning.beforeRuns`,
   `server/src/cloud/beforerun.js`). The scan is checked as Clean a scan
   checks one, and only the table or turntable it stood on, doubled layers
   and, in a point cloud, specks (pieces under 1 % of the part) are taken,
   where found; a cloud stays a cloud for the run's own wrap, a mesh keeps
   its own triangles (K24). The report lists what went.
   - Left to the run's own steps: marker dots (filled where cut), and a
     mesh's loose pieces, which the run tells by its triangles. Told by the
     gaps between points, as Clean a scan does, a mesh's pieces cost real
     part: 22 % of the fulcrum (a CAD export's long triangles), 3 % of the
     MetroY fridge bracket (a reduced export), whatever the share; at
     Clean a scan's 15 %, the flange's deep bore wall too. Stray points by
     distance took 2 % of a plate's points, all at its edges.
   - A cloud's specks are not left to the run: it meshes the cloud before
     it takes any, and with them left in, the plate on its table came out
     91.9 % within ±0.1 mm against 96.8 %.
   - A base is trusted only where the rest stands on it (within 5 mm): a
     flat sheet with a piece 20 mm above it was read as a table.
   - On the bench's eight parts it took nothing; of seven real scans in
     `testdata/`, only the gear's cloud, 158 points floating 1 to 4 mm off
     it. On a plate scanned on its table, it took 116,200 of 142,630 points
     (the table, ten specks and a doubled layer); the built-in route then
     put 96.8 % of the scan within ±0.1 mm, the bore at Ø7.99 (true Ø8),
     in a minute and a half. With the setting off, the same scan came out
     25.8 % within ±0.1 mm, the 205 mm table modelled with the part, in
     eight minutes.
   - A part in pieces: each piece cleaned before they are merged, its copy
     told by the piece's own name (in the log, the report, and the pairs
     picked to place it). A piece in other units than mm is left as it came
     where pairs were picked, as those are in its file's units.
   - Marker blocks round the part go too (K7, 2 December), by a point on
     each, from a cloud or a mesh. On the Revo Scan project of a 45 mm
     shell among seven blocks and chains, the run took 305,105 of 346,815
     points and modelled the 65 mm shell alone; before, the scan it opened
     was the whole 176 mm ring of blocks and mat.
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
