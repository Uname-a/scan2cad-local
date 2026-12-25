<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan cleanup: the figures

What each item of [CLEANUP.md](../CLEANUP.md) did when it was built and measured,
moved here word for word on 2 December (K42) so the plan reads as a plan.
Paths are as the plan gives them: from the repository root or `server/`.

<a id="k1"></a>

## K1 · The cleanup job and its list of steps

**Done (1 December):**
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

<a id="k2"></a>

## K2 · Colour and intensity kept

**Done (1 December):**
- Covered: PLY (bytes, 16-bit or fractions), the text formats (columns told
  apart: normals, colour, intensity, PTS's x y z i r g b), PTX, PCD (packed
  rgb), LAS (formats 2, 3, 5, 7, 8, 10; 8-bit values in 16 bits read as
  bytes) and E57 (by its colour limits).
- Thinning averages them. Scans with and without colour together show the
  others grey.

<a id="k3"></a>

## K3 · Clouds past 1.5 M points

**Done (1 December), the old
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

<a id="k4"></a>

## K4 · The 3D view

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

<a id="k5"></a>

## K5 · Test clouds

**Done (1 December), but for real exports:**
- In `server/bench/rawclouds.js`, on shapes.js's exact surfaces. Every point
  is labelled: part, table, clamp, speck, doubled or marker.
- Noise is a number, not three levels. Two pieces at a known pose. A dot is
  raised 0.1 mm, white in a black ring, on flat ground clear of edges.
- Three pieces and more: `rawViews` (phase 3) makes a part seen from any
  number of sides at known poses; the alignment tests use three and four.
  Your own exports (decision 4) are still to come.

<a id="k6"></a>

## K6 · Stray points

**Done (1 December):**
- `strays` (filters.js): mean distance to the k nearest, past the mean by
  sigma standard deviations; radius and fewest neighbours too. Simple:
  light, medium, strong (3, 2.2, 1.5).
- Light takes under 0.5 % of the part. Medium took 128 of 172 specks, and
  1.3 % of the part, at its edges.
- Specks of a few dozen points are dense to themselves: isolation is the
  tool for them, so one click adds this light and last.

**Hair (9 December):** `strays` with `hair` (filters.js `strandPoints`).
On Revo Scan's fused clouds a surface that ends against a gap smears
outward in its own plane: lines of points one or two wide, 1.5 spacings
apart along, a millimetre or two apart across, often 10–20 mm long
(59c08636, a sink: its deck's edges and the box's foot). K64 found the item
click keeps them and strong took 0.69 % of the piece, scattered points.
Each strand is dense along itself, so the mean distance holds it; its
neighbours are as sparse as it is, so K74's "thinner patch" keeps it.
- The rule, s the spacing: under 0.35 of the cloud's usual count within
  8 s (the median of a sample); no point of 0.4 of the usual within those
  8 s; joined within 5 s, pieces over 20 s across; half a piece's points
  line-shaped, their nearest four along a line (λ₁ under 0.3 λ₂). Taken
  with the strays, a choice of its own (off unless asked); the check's
  gentler try turns it off before it lightens the strength.
- 59c08636 whole (2,012,614 points, s 0.19 mm), the step at each strength
  without and with hair. Truth there is none (Revo's own mesh covers the
  strands too), so by places: the box's foot (z under 262, 2,214 points,
  all strands), the cloud's outer 10 mm sides and bottom (9,897 points,
  strand ends), the band round a hole about 25 mm across in a sparsely scanned part of
  the deck (3,624 points, its own ragged rim):

  | | part piece | foot | outer 10 mm | hole band | time |
  |---|---|---|---|---|---|
  | light | 0.20 % | 7.4 % | 6.6 % | 58 | 14.5 s |
  | light, hair | 1.86 % | 65.0 % | 46.0 % | 58 | 20.4 s |
  | strong | 0.69 % | 10.3 % | 9.5 % | 161 | 15.9 s |
  | strong, hair | 2.23 % | 65.7 % | 46.9 % | 161 | 22.6 s |

  The rule alone takes 47,012 points (2.34 %), none in the hole band, and
  by its own test none within 8 s (1.5 mm) of a surface of ordinary count:
  each strand's first 1.5 mm stays, a stub. The pictures show the fringes
  round the deck and the box's foot taken and no surface.
- Made clouds (`rawCloud` `hair`: strands off the open foot, down the
  walls' plane, tilted out up to 25°): a plate, a bracket, a tube; spacing
  0.4 and 0.25 mm, noise 0.02 and 0.05 mm. No point of a part, nor of its
  foot within 1 mm, taken in any of the 12. Of the strands, strong took
  56–72 %, strong with hair 60–83 %; the rule alone 11–54 % (at 0.4 mm the
  stray test takes the strands' sparse ends, which leaves the rule pieces
  too short).
- A sheet, beside it the same sheet 1.6, 2 and 2.5 times sparser (a coarser
  pass merged in), a 10 mm hole through both, the sparse side's far edge
  ragged: nothing taken. A line test over the points within 3 s took 2–11 %
  of it (two neighbours or fewer read as a line); the nearest four read a
  sparse surface as the 2-D scatter it is: in its pieces under 40 % of the
  points read as lines, while 93 % of the sink's strand points lie in
  pieces over half.
- K64's 46 Revo samples (the first 300,000 points of each): nothing taken
  on 23, at most 0.25 % on 12 more, 0.46–2.3 % on 10 with fringes, 6.5 % on
  fac429a2 (a backing mat scanned as a lattice of lines). On 87d7cd26 and
  476792f2 it takes the wisps off a sparse backing board's ragged edge and
  between pieces; nothing of the part in their pictures.
- Not taken: a strand's stub, pieces under 4 mm, a fringe so thick it counts
  as ordinary. A real wire thinner than two spacings would read as a strand;
  the bench has none.

<a id="k7"></a>

## K7 · Isolation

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

<a id="k8"></a>

## K8 · Base and surroundings, by rule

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

<a id="k9"></a>

## K9 · Selection tools

**Done (1 December):**
- Added brush (B: spheres along the surface under the pointer), piece (P:
  a click takes the piece, the base taken out first), grow, shrink, and
  select all (Ctrl+A).
- The selections the service applies: `piece`, `connected`, `grow`,
  `shrink`.

<a id="k10"></a>

## K10 · Overlap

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

<a id="k11"></a>

## K11 · Smoothing the cloud

**Done (1 December):**
- `smooth` (filters.js): toward the plane of the 12 nearest, by a
  strength. Never past the limit (0.05 mm by default, the spec's half);
  less where the surface bends.
- The largest and median move are listed with the step. On a face with
  0.05 mm noise at a 0.04 mm limit, the scatter fell by over 30 %.

<a id="k12"></a>

## K12 · Simplify

**Done (1 December):**
- `simplify` (filters.js): one point a cell, the first in the cloud's
  order, so the result stays an even sample. Geometric halves the cell
  where the surface bends.
- A share removed, or a count of points kept, is met within 1 % by
  searching the cell; a point distance is used as given.

<a id="k13"></a>

## K13 · Marker dots on the cloud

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

<a id="k14"></a>

## K14 · The scan check, on the cloud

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

<a id="k15"></a>

## K15 · Meshing choices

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

<a id="k16"></a>

## K16 · Holes, told apart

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

<a id="k17"></a>

## K17 · Marker dots on a mesh

**Done by K13:** a cleanup job turns a mesh into points on import, so its
dots are taken in the cloud with K13's sizes, offset and list. A modelling
run keeps its own removal on the mesh.

<a id="k18"></a>

## K18 · Mesh smoothing, whole and by brush

**Done (1 December):** smooth all over, or with a brush whose strokes are
kept as spheres; bump size, limit and keep-edges in Engineer.

<a id="k19"></a>

## K19 · Mesh simplify

**Done (1 December):** by ratio, tolerance or triangle count, reduced and
applied on the engine. The step's line says what it cost: triangles before
and after, how far the mesh strays at most and within what 99.9 % of it
lies, and "past ±0.1 mm" where it does. It is said as the step is played,
and the step can then be switched off or undone; it is not tried apart
first.

<a id="k20"></a>

## K20 · Mesh check and repair

**Done (1 December), with faults it cannot mend:**
- Banana Scan's Mesh Doctor (PR 60): each kind with its count, read after
  every run. **Repair** fixes all, or the kinds chosen.
- On the plate, one repair took 487 faults to 14 (12 non-manifold edges,
  2 doubled triangles). A second repair left the same 14; it took 35–50 s.
  This was sent to the Banana Scan session to look into.
- Fixed in Banana Scan PR 61, pinned 1 December (e5354fb): the same plate
  repairs from 487 faults to 0 in 12 s; the Draft plate from 163 to 0.

<a id="k21"></a>

## K21 · Cut and close, mirror, scale, flip

**Done (1 December):** cut on a plane at an offset, keeping either side,
the cut closed or not; mirror, whole or symmetric; flip. **Scale** is a
step on the cloud's list (by one factor or one an axis, about the scan's
middle or the origin), so the mesh is made from the scaled points.

<a id="k22"></a>

## K22 · Save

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
  it in the queue. Since 9 December "Send to Scan to CAD", from the mesh
  only ([K79](#k79)).
- **The report** (cleanreport.js), written at each run beside the cleaned
  scan: JSON, and a page printed to PDF by the engine's browser (HTML
  where it cannot print). The scans, every step and what it did, how far
  any point was moved, what is made up rather than scanned (dots filled,
  holes filled, sides drawn across), the mesh. "The report" opens it as
  the steps stand. Printing waited for the file itself, not the blank
  page a new tab starts on (the inspection report too).

<a id="k23"></a>

## K23 · One click

**Done (1 December):** Simple's **Make the mesh**
meshes the tidied cloud and adds Mesh Doctor's repair and a tangent fill of
the holes under Settings' size, in one undo. Points, mesh or both can be
shown. **Compare** shows the scans as read (placed as they stand, before
any step) in the result's place, or in grey behind it: what the steps
took is plain.

<a id="k24"></a>

## K24 · Several scans in one job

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

<a id="k25"></a>

## K25 · Automatic alignment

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

<a id="k26"></a>

## K26 · Three-point alignment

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

<a id="k27"></a>

## K27 · Marker alignment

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

<a id="k28"></a>

## K28 · Nudge, and the part's axes

**Done (1 December):** the gizmo (move or turn) about the scan's middle;
the arrow keys and Page Up/Down (Shift ten times, Alt a tenth); a typed
move and turn; Enter keeps, Esc cancels. **Set the axes** (Engineer): a
click on a flat face, then on the origin, adds a step (`place`) that
turns the scan so the face lies on XY with the part above it, and moves
the origin to 0. On the plate turned 30°, its top face to within 0.1 mm
of XY.

<a id="k29"></a>

## K29 · What you approve is what you get

**Done (1 December):**
- Every alignment is a proposal, shown on the view with each scan's figures
  or why it was not placed. Nothing changes until it is kept, in one undo.
- Merging and meshing use the poses kept; nothing is aligned again.
- **Colour by gap between scans:** each point's distance to another scan,
  with each scan's share on the others. It is worked out again after each
  kept change, not while dragging.

<a id="k30"></a>

## K30 · Merge

**Done (1 December):**
- **Merge the scans** is a step on the list. In cells four spacings wide,
  where several scans hold the surface, the denser and less scattered is
  kept.
- The others' points there go only where it has a point within two
  spacings, so no gap opens. Points outside the overlap are not touched.
- Alignment works on the steps played without the merge.
- Three side scans: 154,401 points down to 60,202.

<a id="k31"></a>

## K31 · Point pairs for mesh pieces

**Done (1 December), in the API only:** `POST /api/jobs/{id}/pieces` takes
pairs for each piece, and the run passes them to Banana Scan's Merge scans
in place of its own search. There is no page to pick them yet. In a
cleanup, scans are placed by K25 and K26 instead.

<a id="k68"></a>

## K68 · Plane, line, point

**Done (6 December).** Set the axes takes the three picks in Shining's
order. The flat goes onto XY with the part above it. The line sets X:
- a side face: X runs where it meets the flat, the part on +Y; the step
  says the angle the faces meet at;
- or two points along an edge, Shift-clicked: X along them, seen from above
  the flat;
- or none (Enter): K28's flat and origin, as before.

With a line, the origin's point sets only x, along the line. Each face is
fitted again without the points far off it, so a pick near an edge holds.

| Case | Result |
| --- | --- |
| Plate 60 × 40 × 8 mm turned 30° and 20°: top face, front face, a corner | x 0–60, y 0–40, z 0–8 to within 0.3 mm; faces at 90° (±0.5) |
| The same, the line by two points 0.1–0.2 mm off the edge | the same bounds, to within 0.4 mm |
| A line along the flat's normal; a "side" face parallel to the flat | refused, with the reason |
| Revo scan d7802840 (895,707 points), picked in the app | the face on z = 0 (normal within 0.6°), nothing below −0.6 mm; X followed the two clicks |

<a id="k71"></a>

## K71 · The makers' meshing choices

**Done (6 December).** In the Mesh panel, under the names those programs
use:
- **Made:** closed, **half-closed** or open, in Simple as well as Engineer.
  Half-closed is the open mesh (the same raw mesh, not made again) with the
  holes round under a perimeter shut with tangent patches, 30 mm unless
  given (a marker dot's hole and less). Bores' ends stay open, as in K16.
- **Remove spikes:** before the engine opens the mesh, a vertex standing out
  of the surface (or sunk into it) in a narrow cone is put back among its
  neighbours. The test: the faces round it add up to under 150° and it
  stands more than 1.5 of its ring's edges off the ring's middle. A box's
  corner has 270°. Edges of an open sheet are never moved.
- **Most triangles:** the mesh reduced to at most that many. With no
  triangle size asked, the count decides: at the default tolerance of half
  of ±0.1 mm, the engine went far below the most.
- **Detail** (high, medium, low) is the makers' filter level, as before.

The report and the mesh note say what each did.

| Case | Result |
| --- | --- |
| Sphere r 20 mm, 5 vertices pulled out 4 mm and 2 pushed in | the 7 put back to within 0.1 mm, nothing else moved |
| Box 30 × 20 × 10 mm, 1 mm grid | corners and edges not moved; a vertex raised 3 mm on its top put back |
| Published scan meshes (Cam-gear, gear, product part, compressor; 0.25–1.7 million vertices) | none moved; 0.6–3.5 s each |
| Revo scan d7802840, 895,707 points, half-closed, spikes, at most 300,000 | 664 holes under 30 mm shut, 59 left; no spikes in the normals' surface; 459,710 → 299,999 triangles, 1.66 mm at most off (the report says it is past ±0.1 mm) |

**Found while trying it.** Since K49 C3 (30 November), "Make the mesh" on
the page did not start a run. The queue refuses a cleanup while a change to
it is under way, and the change asked the queue from inside itself. The run
is now asked for once the change is kept. The test's stand-in queue refuses
as the real one does.

Not yet: spikes on a real spiky mesh; the meshes tried had none.

<a id="k54"></a>

<a id="k74"></a>

## K74 · The one click measured

**Built (6 December).** `server/bench/auto.mjs` runs the one click as an
unattended cleanup runs it (a preset, nothing asked; the cloud's side, the
mesh off) and scores each point of the original kept or gone: kept when a
point of the cleaned cloud lies within half a spacing of it. Against the
labels of four made-up scenes, and against seven Revo projects whose own mesh
leaves out what the owner cleaned away (18–90 % of the cloud past 1 mm from
it; the other 27 meshed the whole cloud and say nothing of what should go).
On a Revo project the item is the cloud within 1 mm of that mesh, what was
cleaned away the cloud past 3 mm; between is not scored. Pass marks: the item
99.5 % kept, the rest 98 % gone.

- **First run (scenes):** the plate 98.49 % kept, the block scene 99.12 %,
  the bracket's clamp 99.43 % kept. Leaving out one step at a time named the
  stray-point step: it took the scan's open foot, wall points 0.1–0.3 mm over
  the table facing sideways. A point on an open edge has neighbours on one
  side only, so its mean distance runs past the limit.
- **The fix:** a point past the limit is kept when it lies on the plane of
  its twelve nearest and they on it (across under 2 % of along), within a
  quarter of its mean distance, and its distance is under three times the
  mean. A ball of scatter is no plane; a lone point off a surface is off its
  neighbours' plane. Specks gone as before (99.57 → 99.54 % of the plate's
  junk gone).
- **Scored apart:** the part within 1 mm of a marker dot's ring is not
  scored: the dots step takes the ring and fills it with points of its own.

| Scene | Kept | Gone | |
|---|---|---|---|
| plate on a table, specks, dots, a doubled patch | 99.76 | 99.54 | pass |
| bracket on a turntable, a clamp against it | 100.00 | 82.98 | fail: the clamp kept |
| boss on a table | 100.00 | 99.39 | pass |
| plate among marker blocks | 99.99 | 100.00 | pass |

| Revo project | Kept | Gone | Item / away points | What is left |
|---|---|---|---|---|
| 34cf221e | 99.54 | 0.22 | 68,909 / 30,552 | within the item's own extent: the owner cut part of the scan away |
| 3aed2317 | 99.54 | 2.38 | 93,207 / 21,114 | layers 60–100 mm off, a piece apart over 15 % of the part's size |
| 44a8ac6f | 99.71 | 1.99 | 608,356 / 13,038 | small faces by the item's top |
| 72f3b78a | 99.83 | 100.00 | 89,095 / 50,941 | pass (marker blocks) |
| e529f51d | 99.80 | 0.71 | 183,451 / 112,017 | the table, 66 mm under the item, apart from it, doubled, 61 % its size |
| f3759c9c | 99.99 | 1.07 | 51,505 / 107,874 | the table the item stands on, no base found |
| fc8168ec | 99.89 | 100.00 | 92,175 / 800,755 | pass (base and blocks) |

The item is kept on every project. What should go mostly stays: loose pieces
are taken only under 15 % of the largest, and a table the part does not touch,
or one the base finder misses, is a large piece. That is K75's to mend.

### Run again (9 December)

The bench as it is, at e9d8e63 (after K75's checking itself and its clamp
rule, K76, K78, K6's hair, K79), with Standard: `bench/auto.mjs scenes
revo` and `whole`.

| | 6 December | 9 December, before | After the change below |
|---|---|---|---|
| Scenes | 3 of 4 | 4 of 4 | 4 of 4 |
| Revo, hand-cleaned | 2 of 7 | 7 of 7 (34cf221e and 44a8ac6f on the item alone) | 7 of 7 |
| The 36 whole projects, the item 99.5 % kept | 20 of 36 (K75) | 20 of 36 | 20 of 36 |

Every scene and hand-cleaned project as in K75's last table: the clamp
98.05 % gone and said, e529f51d and f3759c9c said, none failing.

**The 16 whole projects under 99.5 %, one by one.** On these the owner
meshed the whole cloud, so "the item" there is everything within 1 mm of
that mesh: table, turntable, blocks and mat as well, when the owner kept
them. Each was looked at in pictures of the item's points kept and gone,
and what went was played step by step:

| Project | Item kept | What went | Its surface kept | |
|---|---|---|---|---|
| 18bccfa2 | 63.17 | three marker blocks, by isolation | 63.20 | right |
| 476792f2 | 33.91 | the turntable, a disc with holes, as the table apart (K75) | 33.98 | right |
| 49026064 | 84.44 | the curved sheet floating over the part, apart from it | 85.00 | right |
| 63920be9 | 11.36 | the table, by the base, and the blocks | 11.52 | right; a piece kept apart is said |
| 823b16bf | 11.99 | seven marker blocks and the mat's ring | 12.03 | right |
| 87d7cd26 | 62.16 | the turntable, by the base | 62.39 | right; a piece against it is said |
| fac429a2 | 88.48 | the mat and its markers | 89.28 | right |
| b33f7c38 | 76.76 | the stand's ring and brackets; nothing of the pistol | 77.01 | right; three things said |
| cfd87994 | 85.97 | flare and the mat; the receiver whole | 86.23 | right; the stand kept, now said |
| e7fbf7ee | 98.25 | strands off the plate's edges, a marker disc standing apart | 98.41 | right |
| adf9b15e | 98.65 | marker discs standing apart, flare | 98.71 | right; said |
| 59c08636 | 98.93 | strands off the sink's edges in small pieces, isolated (K6 hair) | 99.23 | right |
| 9c1bf285 | 98.60 | one layer of its doubled patches (the overlap step), strays medium | 99.75 | the surface kept |
| d1b247ea | 99.17 | single points at ragged edges, by isolation and strays light | 99.72 | the surface kept |
| e5e35d26 | 99.31 | points of the hairy ring over the disc, strays light | 99.81 | the surface kept |
| 80832d13 | 99.45 | single points at the edges of a patchy scan, strays light (0.45 %) | 99.93 | the surface kept |

Item kept, %: a point is kept with a point of the result within half a
spacing, as the bench scores. Its surface kept: within 1 mm. So none of the
16 is a part lost: nine lose only what the owner kept and the one click
rightly took, three lose strands or discs off the part, and four keep
their surface whole to 99.7 % or more, the points gone single points at
ragged edges or the second layer of a doubled patch (one surface kept).
The mark is not loosened; these are said here instead.

**What the bench does not score: what was kept that is not the part.** On
whole projects "gone" is not scored, and the pictures showed the one
click keeping, one piece with the part, things that are not it: on
cfd87994 the bent sheet stand the receiver sits in (47 % of the piece), on
d7802840 a sheet of flare (20 %). Neither was said. K64's item finder,
used by a click, cuts both off; the one click never used it.

**The change** (`cloud/selfcheck.js`, `hangsOff`): after the steps, the
item finder is clicked at the middle of the result's part piece, and what
it would cut, 10 % of the piece or more, is said as "a piece against the
part kept, … a clamp or a stand?", with the amber ball on it. It is said,
not cut: the finder is not sure enough to take it unasked. Clicked so on
the results of all 43 Revo projects with a cloud and a mesh:

| Project | The finder cuts, of the piece | What it is | |
|---|---|---|---|
| cfd87994 | 47.3 % | the stand and flare | said now |
| d7802840 | 20.4 % | flare off the stock | said now |
| adf9b15e | 13.8 % | nuts and bits on the ring fixture | said now (it said four things already) |
| b33f7c38 | 11.3 % | a bracket of the stand, and a strip of the slide | not said: under 10 % on the check's sample; three things said already |
| 3aed2317 | 6.5 % | a ring of the bore's own wall | not said (the part) |
| 28772269 | 5.5 % | a sheet of flare off an edge | not said |
| the other 37 | 1.6 % at most | | not said |

So 10 % says the stand and the flare, and no part. The bench after it,
every figure the same: scenes 4 of 4, Revo 7 of 7, whole 20 of 36; said on
cfd87994 (81.5 % of the part's size, at its stand), d7802840 (18.1 %, at the
flare) and adf9b15e (72.3 %). It costs 0.1 to 10 s a scan (the finder on
up to 400,000 points). Test: `test/selfcheck.test.js`, a block with a flat
strip joined at its foot is said at the strip; the block alone says
nothing.

**Not run here:**

- *The mesh within ±0.1 mm over 95 %* is `bench/revo.mjs mesh`'s, through
  a running app with the engine; this worktree has none, and the app
  running on this machine is the user's own. Last measured 3 December
  (K60, Quick, closed): the cap 99.0 %, 63920be9 99.1 %, e529f51d 100 %,
  Merge_05 96.4 %; all four over 95 %.
- *K78's frames* are not taken by the bench: it copies each project's
  cloud alone, so the one click starts from the cloud as Revo Scan fused
  it.
- *Other makers' scans* (K67): none are on this machine yet.

<a id="k75"></a>

## K75 · What the one click left, mended

**First part built (6 December).** The K74 bench named three things the one
click got wrong on real scans:

- **A table apart from the part, no base found** (f3759c9c): the scan saw
  more past the table (its far side, a wall), so things lay on both sides of
  its plane and the base finder refused it; the table, larger than the part,
  was taken for the part. Now, with no base, the largest piece is a table
  when 70 % of it lies on one plane and another piece, not a marker block,
  stands on one side of it, its foot within 5 mm, the plane running past it
  on all four sides. That piece is the part; the table is taken by its plane
  with what lies past it, as a base is. A part with a face that large is one
  piece with what stands on it, so is not taken.
- **Large pieces standing apart** (3aed2317, e529f51d): loose pieces went
  only under 15 % of the part's size. A piece neither against the part nor
  on a base is now named for isolation to take, whatever its size.
- **The stray step's limit** is only 1.3 times the mean point distance on
  Revo's clouds, so creases and thinner patches went too, more once the junk
  was gone (3aed2317: 1,482 points of the part). A point past the limit is
  now kept when its mean distance is within 1.3 times its neighbours' and
  half of them are within the limit: a ball of a few floating points is not.

| | Before (K74) | After |
|---|---|---|
| plate on a table | 99.76 / 99.54 | 99.99 / 99.54 |
| bracket and clamp | 100.00 / 82.98 | 100.00 / 82.98 |
| boss | 100.00 / 99.39 | 100.00 / 99.39 |
| plate among blocks | 99.99 / 100.00 | 100.00 / 100.00 |
| 34cf221e | 99.54 / 0.22 | 99.78 / 0.09 |
| 3aed2317 | 99.54 / 2.38 | 99.66 / 100.00 |
| 44a8ac6f | 99.71 / 1.99 | 99.87 / 0.81 |
| 72f3b78a | 99.83 / 100.00 | 99.84 / 100.00 |
| e529f51d | 99.80 / 0.71 | 99.86 / 100.00 |
| f3759c9c | 99.99 / 1.07 | 99.90 / 100.00 |
| fc8168ec | 99.89 / 100.00 | 99.93 / 100.00 |

Kept / gone, %: 8 of 11 pass where 4 did.

**The other 36 Revo projects** (`bench/auto.mjs whole`), whose mesh was
made of the whole cloud, table and blocks too: the cloud within 1 mm of the
mesh kept. 20 keep 99.5 % of it. Of the 16 below, the committed code and the
new keep the same within half a percent, but two: 476792f2 (82.7 → 33.9 %)
and 49026064 (98.7 → 84.4 %). Drawn piece by piece, what goes from the first
is the turntable, a disc with holes, apart from the part; from the second a
curved sheet floating over the part, apart from it. Neither is the part. The
low ones are scans with the turntable, blocks or mat in the mesh (63920be9
11 %, 823b16bf 12 %).

Still wrong: the bracket's clamp (against the part, kept); 34cf221e, where
the owner cut away part of the item itself (nothing a rule can know); small
faces by 44a8ac6f's top.

**Checking itself (6 December, second part).** After an unattended
cleanup's steps (`cloud/selfcheck.js`), the result is read against the
scans as they were: of the part (the check's piece, an even pick of 20,000
of its points), the share with a point of the result within a spacing.
Under 99 %, what each step took is measured by playing them one by one,
and the steps that took 0.2 % or more are tried a gentler way (the stray
step a strength lighter, isolation without the pieces it named, the base,
the overlap, a delete off, the dots cut closer); a gentler one is kept
where it keeps 0.1 % more. What it is still unsure of is kept on the
cleanup with a place: the part told from a piece nearly its size (sure
under 0.75); part of the part lost; a piece apart, 30 % of the part's
size or more, taken; a piece against the part or apart from it, 1 % or
more, kept. The page says it above the steps and puts an amber ball at
each place; the report lists it under "Checked by itself"; the log says
it in English. It costs 1–3 s a scan on the bench.

- On the bench it said: e529f51d, the part told from a piece nearly its
  size (sure 0.70) and the table taken (61 % of the part's size);
  f3759c9c, a piece apart taken (35 %). Both right, both passing.
- The three that fail it did not say. The clamp is one piece with the
  bracket (it touches it); K64's item finder, used only to warn, cuts
  nothing off it, nor off 34cf221e or 44a8ac6f, and cuts 6.5 % off
  3aed2317, which passes. 34cf221e's owner cut part of the item itself.
  So K75's measure is not met: a clamp fused to the part needs another
  way (the AI model's look at the pieces, K32; or a rule for a box
  standing on the base against the part).
- Tried in the preview (a plate and a block standing 3 mm off it): the
  note read "Unsure, marked amber on the scan: a piece apart from the
  part kept, 29 % of its size", the ball on the block. A gentler step
  kept is tested with a box deleted over a quarter of the plate: "delete
  off" tried, kept.

**A clamp joined to the part (9 December, `cloud/fixture.js`).** The rule
tried first, before the AI model's look (K32): a box standing on the base
against the part. With a base (or the table apart, K75's first part), on an
even pick of the part's piece (80,000 points at most):

- **Its top:** points facing up (within 18°), 3 mm or more over the base,
  joined within three spacings, flat, filling 80 % of their rectangle in
  cells two spacings wide (a box's top, not an L's or a ring's).
- **Its sides:** each of the rectangle's four a free wall (points facing
  out within 17° of level, covering 60 % of the side from the top down to
  within 2 mm of the base) or the part (points just past the side, or the
  part's own face pressed against it, looking in). Two free walls at
  least, the part at one side at least, no side open.
- **No face shared:** a wall's plane holding points facing its way past
  the box, along it or up past its top, belongs to something larger. An L
  bracket's foot and its upright share their side faces; a stepped block
  its front and back. That is what tells two halves of one part from a
  block set against it.
- **A box:** 85 % of the points inside on its top and free walls; 40 % of
  the piece at most.
- **Told apart:** the box's points against the rest of the piece: their
  mean colours 60 apart (of 441) or more, their scatter twice, their
  spacing 1.5 times. Only then is it cut: a part's own foot can be such a
  box (K64 found it so), and the shape cannot tell.

Taken, it is a delete step after the base, "Delete the clamp against the
part", its selection the box's six planes, stopped 0.3 spacings short of the
part. Kept, the check of itself (`selfcheck.js`) says "a piece against the
part kept, … a clamp or a stand?" with the amber ball on its top; taken, "a
block against the part, … taken as a clamp". Either way its points are not
judged as the part's, so taking it is never tried again as part lost.

Made-up clouds (`test/fixture.test.js`):

| Cloud | Found | Cut |
|---|---|---|
| the bench's bracket, a blue box against its foot | yes: 3 free walls, the part at 1, colours 133 apart | yes, 95 % or more of it, none of the part |
| the same, no colours | yes | no: said |
| a plate, a lower box against its side | yes | yes |
| the bracket, a stepped block, a plate, a plate with a boss, alone | no | – |
| a post with a box foot sharing no face with it | yes (by shape) | no: said |

The bench (`bench/auto.mjs scenes revo`, kept / gone, %):

| | Before | After |
|---|---|---|
| plate on a table | 99.99 / 99.54 | 99.99 / 99.54 |
| bracket and clamp | 100.00 / 82.98 | 100.00 / 98.05, said |
| boss | 100.00 / 99.39 | 100.00 / 99.39 |
| plate among blocks | 100.00 / 100.00 | 100.00 / 100.00 |
| 34cf221e | 99.78 / 0.09 | 99.78 / 0.09 |
| 3aed2317 | 99.66 / 100.00 | 99.66 / 100.00 |
| 44a8ac6f | 99.87 / 0.81 | 99.87 / 0.81 |
| 72f3b78a | 99.84 / 100.00 | 99.84 / 100.00 |
| e529f51d | 99.86 / 100.00, said | 99.86 / 100.00, said |
| f3759c9c | 99.90 / 100.00, said | 99.90 / 100.00, said |
| fc8168ec | 99.93 / 100.00 | 99.93 / 100.00 |

9 of 11 pass where 8 did; of the 2 that fail, none said. The clamp's
1.95 % left is the table's band at the part's foot (as before), and 2 % of
the clamp within half a millimetre of the part, which the score counts kept.

- **On the Revo projects the rule finds nothing**, on all 46: 42 have
  neither a base under the part nor a table apart as the check reads them;
  on the three with a base (63920be9, 87d7cd26, fc8168ec) and f3759c9c's
  table apart no top passes. Where it finds nothing the one click's steps
  and its check are as they were: of the 36 others (`whole`), 20 keep
  99.5 % of the item, as before, and none says a clamp. Revo's fused clouds
  carry no colours, so the rule could only ever say a block there, never
  take it.
- **The two still failing are not said**, and saying them would be wrong:
  what the one click "kept" there is the item itself. On 34cf221e the
  owner's mesh leaves out one whole face of the part (30,524 points kept
  past 3 mm of it, nearly all on that face). On 44a8ac6f it leaves out the
  top of the grip's two side walls above a straight cut (12,933 points).
  Nothing in the scan tells either from the part: their spacing is the
  item's (0.23 against 0.23 mm, 0.42 against 0.39), their scatter the
  item's or less (0.012 against 0.010 mm; 0.005 against 0.009). They want
  scoring as the 36 others are, the item alone, or a copy cleaned again;
  that is the bench's to change, not the one click's.
- **Scored on the item alone since** (9 December, the user's choice;
  `ITEM_ONLY` in `bench/auto.mjs`, marked "item only"): what lies off
  their meshes is partly the item, so only what is kept of the item is
  scored, as on the whole projects. 34cf221e keeps 99.78 %, 44a8ac6f
  99.87 %: **the bench passes 11 of 11**, every other row as above.
- It costs 0.1–0.4 s a scan with a base, nothing without, in the check
  and again in the check of itself.

<a id="k72"></a>

## K72 · Even triangles

**Built (7 December).** Shining's "Mesh Optimization": triangles of one
size, smaller where the surface turns. Here, Botsch and Kobbelt's isotropic
remeshing in `server/src/cloud/remesh.js`: five rounds of split (over 4/3 of
the size), collapse (under 4/5, where nothing folds and the surface moves no
more than 0.02 mm), flips toward six edges a vertex, a slide toward each
ring's middle, every moved vertex put back on the mesh as made, and flips
that fatten slivers. The size where it turns: a chord straying 0.02 mm from
a circle as round as the surface there, a fifth of the size at least. Then,
where the old vertices still lie more than 0.08 mm from the new surface, the
size there halved and two rounds more, three times at most.

**Tried** (the deviation: each old vertex's distance to the new surface):

| Mesh | Before | After | Off at most (99.9 %) | Time |
|---|---|---|---|---|
| The made-up plate and block, closed at Quick | 64,674 triangles, 2.35 % with an angle under 20° | 94,876, 0.71 %; median angle 45° → 51.7°; closed, volume 22,523 → 22,522 mm³ | 0.087 mm (0.074) | 4.6 s |
| The same, one size everywhere (not adaptive) | edges' spread 0.249 | 66,426, spread 0.156 | 0.092 mm | 3.1 s |
| Item trial's open mesh as made | 457,487 triangles, 21,239 open edges, median angle 41.3° | 568,092, median angle 52.7°, no edge held by three faces | 0.129 mm (0.078) | 29.7 s |
| The test's made-up part, 0.8 mm (surface nets at 0.6) | 21,948 | adaptive 23,132; one size 14,268 | adaptive 0.080; one size 0.103 | 1.2 s |

The 0.129 mm on Item trial: ten of its 457,487 vertices lie more than 0.1 mm
from the new surface. Each is noise standing alone: 0.13 to 0.23 mm off the
plane of its own ring (one 0.07), with ordinary edges round it; none on a
rim. The even mesh passes between, as smoothing would. One size everywhere
cuts across rounded edges by a little more (0.103 mm at 0.8 mm, 0.12 at
1 mm); the app makes it adaptive, as Shining's does, and says the figure.

About 65 µs a triangle on this machine: 2 million triangles would take some
two minutes, in a worker, the page free meanwhile.

- In the app (the plate, Engineer, Even triangles ticked, made again): the
  note read "94,876 triangles about 0.46 mm · … · even triangles about
  0.572 mm, at most 0.087 mm off"; the report "made again of even
  triangles about 0.572 mm, smaller where it turns: 64,674 → 94,876
  triangles, at most 0.087 mm off".
- Tests: `test/remesh.test.js` (a made-up part closed still, nothing odd,
  within 0.1 mm adaptive, its volume to 0.5 %; an open sheet's rim kept;
  an STL to another at its own average edge), `test/cleanmesh.test.js` (the
  setting: the engine opens the even mesh, the size not reduced to again),
  `test/cleanreport.test.js`, `test/cleanpresets.test.js`.

<a id="k73"></a>

## K73 · Area, volume and the box

**Built (7 December).** Revo Scan shows a scan's box, Creality Scan a
mesh's area, Shining's program its area and volume. Here:

- **The points:** beside their count in the cleanup's status line, the box
  they span, X × Y × Z to a tenth of a mm; with a selection, the box of all
  it selects, counted over every point by the service (the select route's
  `size`).
- **The mesh:** its area, its volume where it is closed (none where it is
  open: an open mesh closes nothing), and its box, read from the STL
  written, in the mesh's note and the report.

**Tried:**

| Case | Area | Volume | Box |
|---|---|---|---|
| A 10 mm cube's STL | 600 mm², exactly | 1,000 mm³, exactly | 10 × 10 × 10 |
| A block 20 × 15 × 6 seen all round, closed by its normals (the test) | within 60 mm² of 1,020 | within 120 mm³ of 1,800 | within 1 mm on each side |
| The made-up plate and block, closed at Quick (64,674 triangles) | 8,687 mm² | 22,522.9 mm³; Banana Scan's own reading 22,522.871 | 77.0 × 41.9 × 11.4 mm; its points 75.3 × 40.3 × 10.1 |
| The same, the plate picked with Item | | | 60.3 × 40.3 × 8.1 mm |

The mesh's box is larger than its points' by about 0.8 mm on each side:
3,502 of its 32,337 vertices lie more than 0.3 mm outside the points' box,
3,409 of them on made-up surface, most (2,684) on the underside drawn
across below the lowest scanned point. The box says what the mesh is,
made-up surface and all; the points' box says what was scanned.

- Tests: `test/cleanmesh.test.js` (the cube; a closed block; an open
  mesh has no volume), `test/clean.test.js` (a selection's box),
  `test/cleanreport.test.js` (the report's words, closed and open).

<a id="k64"></a>

## K64 · The item's wrong cuts

**Fixed (7 December).** One click selects the item whole; a segment beyond
an inward fold is cut away where it hangs off like a strip of table (it
meets the rest only at the fold, is smaller, and ends in more open edge
facing its own way than the fold). On the Revo scans two walls of parts did
that too: 3aed2317's bore, seen on three sides, its far end ragged, and
d1b247ea's body. What tells them apart is how far a segment's normals turn
round one axis (the least-spread way of their scatter), the circle less its
widest gap:

| Segment | Cells | Turns round its axis | Scatter along the axis |
|---|---|---|---|
| 3aed2317's bore wall | 2,089 | 270° | 0.143 |
| d1b247ea's body | 4,500 | 295° | 0.046 |
| cfd87994's sheets of flare | | 195° at most | 0.031 at most |
| d7802840's strip | | 40° | |

So a segment turning 240° or more, with under 0.2 of its scatter along the
axis, is a wall of the part and never cut. A click on a speck of surface the
rest does not hold to (grown over fewer than 48 cells where the piece has 20
times as many) takes the piece, as the piece tool does: on e5e35d26 the
click at the part piece's middle landed on 20 points of a disc of 180,000,
and took only them.

On the 46 Revo clouds (300,000 points each, the click at the part piece's
middle), the share of the piece that goes, where it changed:

| Scan | Before | After |
|---|---|---|
| 3aed2317 | 6.5 % (the bore wall) | 0.4 % |
| d1b247ea | 28.8 % (the body) | 5.1 % (a flat ragged band of table, meeting it at one cell of fold) |
| e5e35d26 | 100 % (the speck alone kept) | 0 % |
| 9c1bf285, too tangled to judge | 40.6 % | 11.1 % |
| 500c2269, too tangled to judge | 42.5 % | 41.6 % |

The rest the same: the part whole on 38 of 46 (at most 2 % left); a strip
of table or flare cut on d7802840 (15.2 %), cfd87994 (45.0 %), adf9b15e
(92.9 %, the click on a bracket of a ring fixture) and d1b247ea; 59c08636's
hairy fringe (4.5 %, K51's); b33f7c38 too tangled (8.1 %). 87d7cd26, cut
5.5 % when K64 was built, kept all already before this change.

- Tests: `test/item.test.js`, "a wall that turns round an axis stays" (a
  boss seen on three sides, its top unseen, ragged and holed: 2.6 % of it
  kept before, 98.9 % now; a strip off the same plate still cut) and "a click
  on a speck … takes the piece".

### The three too tangled, judged (8 December)

Looked at here only, in shaded pictures of the 300,000 points the bench
takes, each segment cut in its own colour (none kept):

- 500c2269 and 9c1bf285 are a person, head and shoulders: the whole piece is
  the item. Their shoulders, scanned in layers that did not line up (the
  overlap step's, K10), went as strips do: they meet the rest only at a
  fold, are smaller than it and end in open edge.
- b33f7c38 is a pistol on a turntable stand among marker blocks: the item is
  the pistol. A marker block touching its side is in the same piece, and is
  the rest. The click cut the block (right) and the trigger in its guard
  (wrong).

What told them apart: how sharply a segment folds against the rest (the
mean normals of four cells either side of where they meet), and how far its
normals spread out of one plane (the least of their scatter). The crease a
piece is split along is a turn of over 30° between neighbouring cells, which
the noise of a layered or ragged surface makes too; over four cells a table
meeting a part still turns sharply.

| Segment | Cells | Fold | Scatter out of a plane |
|---|---|---|---|
| 500c2269's and 9c1bf285's shoulders, the 19 pieces of over 100 cells | 123–9,629 | 1–35° (one 46°) | 0.021–0.112 |
| b33f7c38's trigger | 567 | 48° | 0.034 |
| b33f7c38's marker block | 2,469 | 62° | 0.207 |
| the strips and flare of over 150 cells cut on d7802840, cfd87994 and d1b247ea | 157–49,982 | 2–92° | 0.014 at most |

So a segment beyond a fold softer than 50°, curved both ways (its normals
0.025 to 0.2 of their scatter out of one plane: not flat or bent one way as
a strip or a sheet is, not every way as a block or a ring is), is the item's
own body and never cut. The item kept, and the rest taken:

| Scan | The item kept, before | After | The rest taken |
|---|---|---|---|
| 500c2269, a person | 58.4 % | 99.3 % | none in the piece |
| 9c1bf285, a person | 88.9 % | 99.1 % | none in the piece |
| b33f7c38, the pistol; the rest its marker block (5.1 % of the piece, as first cut) | 96.9 % | 99.3 % | 100 %, before and after |

The 46 again, the share of the piece that goes where it changed; no point is
newly cut on any:

| Scan | Before | After |
|---|---|---|
| 500c2269 | 41.6 % | 0.7 % |
| 9c1bf285 | 11.1 % | 0.9 % |
| b33f7c38 | 8.1 % | 5.9 % (the marker block, and threads) |
| adf9b15e | 92.9 % | 80.9 % (the click on a bracket of a ring fixture: more of the ring kept with it, its flare still cut) |
| 59c08636 | 4.5 % | 3.2 % (a curved wall under the deck by a tap hole given back; the strands below the back wall still cut) |
| 44a8ac6f | 1.1 % | 0.8 % (a patch inside the grip given back) |
| 4607f53e | 0.2 % | 0 % (a patch inside the grip) |
| 16fa2252, 49026064, e1f6f02a | 0.1–0.2 % | 0–0.1 % |

So the item is right on 45 of 46: whole on 40 (at most 1 % left, threads at
the edges), a strip of table, flare or a marker block cut on 5 (d7802840,
cfd87994, adf9b15e, d1b247ea, b33f7c38). The 46th, 59c08636, a sink, is
kept whole, but with the strands of points that stand off its deck's edges
along the scanner's rays: dense enough to be held surface, so the click
keeps them; the stray step (K6) at its strongest takes 0.69 % of its whole
cloud's piece (2 million points), scattered points, not the strands. They
are not the click's work, nor K51's (which measured large clouds); a rule for
them belongs in the stray step (points whose neighbours lie along one line,
standing off a surface's edge), not done. 28772269 has none: on its whole
cloud (193,000 points) its edges are clean and the click keeps its piece
whole. The click on the two people takes 1.1 and 1.8 s (was 1.5 and 2.3),
fewer segments weighed.

- Tests: `test/item.test.js`, "a body curved both ways, met at a soft fold,
  stays; at a sharp fold it goes" (a made-up bust seen from the front: at a
  fold of 40° its shoulders were all cut before, all kept now; at 75° they
  still go).

### The strands off its edges left out (9 December)

59c08636, a sink, whole (2,012,614 points, s 0.19 mm). K6's hair rule
(`strandPoints`) over the whole cloud finds 34,778 strand points in the
part's piece; the click kept 31,621 of them (90.9 %).

- **Why the click kept them:** the cells. On a cloud of millions they are
  widened to stay under 400,000: 0.95 mm on the sink, 5 spacings, not 2.5.
  At that width a fringe of strands a millimetre or two apart holds together
  as a surface does, and no cell of it reads as a thread. On the sink's
  sample of 300,000 points (cells at their own width) the click kept 55 of
  the rule's 415 (13 %). A made plate with strands 0.5–1 mm apart shows the
  same: 56 % kept at the cells' own width, 91 % at cells 3.5 times fewer.
- **The step:** the rule, run by the click last, where the item is sparse.
  A cell is sparse where it holds, with its 26 neighbours, under half the
  item's median: on the sink 99.98 % of the rule's strand points lie in
  such cells, 6.4 % of the piece (at 0.45: 99.8 %, 5.3 %; at 0.6: 100 %,
  9.7 %). In boxes 2 reach wide (3.1 mm) holding a point of a sparse cell,
  every point of the cloud may be found; every point in those boxes and
  those about them is counted. The usual count is the whole cloud's, worked
  out as the rule does (`usualCount`: the same sample and median, read
  through boxes round the sample instead of a grid of it all; the same
  number on the six clouds tried).
- **The sink:** the click keeps 797 of the 34,778 (2.3 %), and leaves out
  63 points more that the rule over the whole cloud keeps. 2.3 s, now 5.0 s
  (the usual count 0.6 s of it, the rule most of the rest).

| | The rule's strand points kept by the click | Beyond the rule's, left out |
|---|---|---|
| Before | 31,621 (90.9 %) | |
| The rule on the piece's points in sparse cells only, the piece's usual count | 2,505 (7.2 %) | 3,207 |
| Now | 797 (2.3 %) | 63 |

- **Turns that went wrong, on K64's 46 samples:**
  - Only the item's own points as strands: a strand whose end the click had
    cut away read as too short (the sink's sample: 55 kept, 34 once the
    piece's points past the item were let in).
  - Only the piece's points counted, or found: on ec3c6def 26 points of a
    line through a sparsely scanned patch, beside another piece, went. The
    whole rule keeps them: the patch's other points, the other piece's too,
    join them into a piece of points under half line-shaped, a patch.
  - The piece's own usual count: 3–7 % over the whole cloud's (fac429a2 126
    against 118, d7802840 66 against 64). Sparsely scanned patches there
    tipped into strands (71 and 62 points). The rule is that sensitive at
    its edge: on d7802840's sample at 64 it finds 810 strand points, at 66
    1,104.
  - Boxes 2 reach + a cell's diagonal wide and the cutoff at 0.6, every
    point in them found: the same on the sink, the step 8 s.
- **The 46** (the first 300,000 points of each, the click at the part
  piece's middle), without the step and with it: 34 the same; 12 lose 1 to
  168 points, at most 0.10 % of the piece; none gets a point back. Every
  point newly left out is one the rule over the whole sample takes too, but
  one on d7802840; the rule's were looked at on 9 December (K6), nothing of
  a part among them. The 46 clicks took 12.8 s together, now 25.9 s.

  | Scan | Newly left out | Of the piece |
  |---|---|---|
  | 12a751e2 | 168 | 0.06 % |
  | fac429a2 | 104 | 0.05 % |
  | e1f6f02a | 94 | 0.05 % |
  | f997697d | 68 | 0.07 % |
  | 80832d13 | 52 | 0.10 % |
  | 59c08636 | 38 | 0.01 % |
  | 8651cd4d, d7802840 | 30 | 0.01 % |
  | adf9b15e | 17 | 0.01 % |
  | 52302f27 | 15 | 0.01 % |
  | cfd87994 | 6 | 0.00 % |
  | 44a8ac6f | 1 | 0.00 % |

- **Still kept on the sink:** each strand's first 1.5 mm (the rule's stub),
  and its side wings. There the fringe is so thick that, of the points the
  click keeps past x 300 mm, 48 % have 0.4 of the usual count or more
  within 8 spacings, and only 21 % under 0.3; the sparsely scanned deck on
  the other side, which is surface, reads the same (0.3 to 0.8). Count
  cannot tell them apart. Their shape could: the wing's strands lie one
  way, side by side; the deck's scan lines cross two ways. Not done.
- **Thin parts:** a plate with a rib 1.2 mm thick, a cup's lip 1 mm thick
  and a wire 1 mm across, 0.4 mm spacing: the step takes nothing, at the
  cells' own width or widened 3.5 times; a wire 0.6 mm across neither. Seen
  on the way, and as before the step: with cells widened to 1.4 mm the
  click leaves a wire 1 mm across out as a thread (22 % of it kept); at the
  cells' own width all of it.
- Tests: `test/item.test.js`, "the strands off its open edges are left out,
  nothing of the part or its open foot" (the plate with strands, cells
  widened as the sink's: 91 % of the strands kept before, 46 % now)
  and "thin parts of it stay, a rib, a lip, a wire".

<a id="k69"></a>

## K69 · Markers picked by hand

**Built (7 December).** Where the automatic match by markers (K27) is
refused or wrong, the person clicks three or more of the same markers on
each of two scans side by side, in any order and not as many on each, and
presses "By the markers picked".

1. Each click lands on its scan's marker within 3 mm: from the scan's
   marker file (Revo Scan cuts its markers out of its points), else a dot
   found on its points. The plain snap of a click does the same now: a
   marker a marker file lists comes first.
2. The picks are matched by the distances among them (as K27 matches all
   the markers). Where they match more than one way, and there are as many
   on each, they are taken as pairs in the order picked; otherwise the
   person is asked for a fourth.
3. From there, every marker of the scan that lies within 1 mm of one of the
   other's is taken too, and the pose fitted on them all; with "Fit closely
   after", fitted by shape from there, as for pairs.

**Tried:**

| Case | By itself (K27) | By three markers picked, 0.4 to 0.9 mm off their centres, in another order |
|---|---|---|
| A mat in rows 20 mm apart, the scans sharing three columns of four (the test) | refused, ambiguous (one column along lays four on four) | placed on its 15 shared markers, rms under 0.01 mm, within 0.05 mm of the truth |
| Revo's Merge_05 | refused, ambiguous | placed on its 16 shared markers, rms 0.044 mm; 0.48 mm from the shape's fit (0.030 mm from Revo's merge) on the markers, the same after the close fit |
| Revo's Merge_04, the cap turned over between scans | placed by the mat, the part moved on it (K59) | placed on 5 shared markers, rms 0.031; the same as the shape's offered fit after the close fit |

The picks for Revo's merges were markers the shape's fit lays on one
another; Merge_02's and Merge_03's scans share none under it (the part
moved on the mat). In the page, three picks or more on each switch the
button on, and picks that are not the same markers are refused with a
message. Not tried on Creality or Shining files, which K67 waits on.

- Tests: `test/align.test.js`, "markers picked by hand" (the mat in rows;
  picks not the same markers refused; two picks refused);
  `test/snapaxes.test.js`, a click snapping to a listed marker.

<a id="k70"></a>

## K70 · Aligning that holds

**Built (7 December).** Placed right or refused, never placed wrongly: the
1 mm sheet seen from both sides (K57), the nearly round cup (K58), the 300
mm box (K51).

**What went wrong.** The fit matched each point with the nearest of the
other scan's. A sheet's two faces lie closer than the fit's gate (1.5
spacings of the points it thins the scans to), so as soon as the scans were
near, the top face was matched with the underside's and the scan was laid
1.0 mm off, the two faces as one.

**What was done:**

1. Every fit by shape (the rough fit's close fits, the fits over all the
   scans, the fine fit and the fit offered) matches a point only with one
   facing its way (its normal and the other's at under 90°).
2. Which way each faces: the scanner's own normals, where the scan has
   them and they agree among neighbours. The app's own guess (from the
   point furthest out, spread over neighbours) joins a thin shell's two
   faces round its rim: on three Revo scans 47 %, 63 % and 64 % of the
   normals faced in. Revo's own disagree between points within two
   spacings 0.0 to 0.4 % of the time; a scan whose normals disagree more
   than a tenth of the time, or has none, keeps the app's guess.
3. The close fit after markers (K76) and after three points counts a scan
   as lying on the others on points facing its way only.

**The bench** (`bench/alignhard.mjs`, made-up scenes, their true poses
known; placed right: every corner within 0.1 mm and a spacing). Three poses
and eight seeds each:

| Scene | Before | After |
|---|---|---|
| The L, plate 1 mm, top and underside | 12 of 12 tried placed 1.0 mm off | 19 right (0.06–0.11 mm), 5 refused (ambiguous), none wrong |
| The L, plate 2.5 mm, turned over (K57) | at the tests' pose 8 of 8 refused; at two others 1 of 8 placed, 0.03 mm | 24 right (0.02–0.05 mm) |
| The box, 300 × 200 × 100 mm and seven other scales, two poses | 14 right, 2 refused | the same, within 0.012 mm |

The match by facing alone, without it in the rough fit's close fits, left
the 2.5 mm L 0 right, 11 refused and 1 wrong. The box's far corner reads up
to 0.37 mm off at the first pose at the larger scales (a 0.05° turn on a
part 600 mm long), the same before. K51's own box views (10 million points
a scan) were not kept; at its scales this box is refused at two of
sixteen.

**Revo's merges** (`bench/revo.mjs align`, seeds 1, 1001, 2001 and 3001;
o: offered, not placed; the second scan's distance from Revo's merge):

| Merge | K58 | K70 |
|---|---|---|
| Merge_05 | 0.032 each | 0.030 each |
| Merge_02, plate | o 0.005 each | 0.005; 0.005; 0.005; o 0.005 |
| Merge_04, cap | o 0.28; o 0.66; o 1.23; o 0.28 | o 0.105 each |
| Merge_03, cup, scan 2 | 0.13; 0.10; 0.10; o 0.12 | o 0.092; 0.092; o 0.126; o 0.197 |
| Merge_01 | 0.61 each | o 5.4; o 0.18; o 7.1; o 0.17 |

The bench now fits each scan onto Revo's merge by facing too, with Revo's
normals: plain, it fitted a scan on whichever face of a thin wall was
nearer. Merge_01 is such a wall: 85 % of the points of Revo's merge have
the other face 1.8 to 2.4 mm behind them, and each of its two scans sees
one face only (1.3 % and 2.0 % have another). Its old 0.61 mm placement
was the two faces drawn together (96 % of its matched points faced against
each other); by shape it is now refused, its offered fit often far off.

**The one click** (`bench/revo.mjs oneclick`, K76): Merge_05 0.007 and
0.030 mm, Merge_02 0.005 and 0.089, Merge_04 one scan left out, as before.
The cup: one scan placed, two left out (one more than before). Merge_01:
placed by its markers 2.48 mm off Revo's merge, fitted closely to 1.03 mm
(an extra pass from 1 mm: 0.94), with 69 % of it on the merge, so it was
placed.

**Settled or not** (the same day). The close fit after markers moved
Merge_01's scan 7.2 mm on average (10.5 at worst) from where its 29 markers
put it, 0.007 mm apart; fitted again from 1.5 mm off along each axis, it
landed 0.05 to 0.64 mm from its first place, its overlap the same each
time: the shape lets it slide. Merge_02's, from the same starts, landed
within 0.005 mm. The fit onto Revo's merge slides with it (from the
markers' place 2.48 mm, from the fit's 1.03, from the six starts 0.93 to
1.46), so which is right is not known. The one click now tries each close
fit again from six starts 0.5 mm off (on 10,000 of its points), and where
one lands more than 0.1 mm (or a spacing) from it, leaves the scan out, its
markers' place offered.

| Merge, one click | Before | Now |
|---|---|---|
| Merge_02 | placed, 0.089 mm from Revo's merge; 17 s | the same (the tries 0.019 mm apart); 23 s |
| Merge_01 | placed, 1.03 mm from Revo's merge; 49 s | left out, not settled (the tries 9.6 mm apart); 57 s |

The other merges' scans are not placed by markers (theirs ambiguous, or
the part moved on the mat) and do not come to the close fit.

- Tests: `test/oneclickscans.test.js`, "a shape the close fit slides along"
  (a round bar, the part 1 mm along it on the mat: left out, the markers'
  place offered). `test/align.test.js`, "a plate 1 mm thick seen from both sides"
  (placed within 0.15 mm; was 1.0 mm off). The test of a refused fit offered
  now uses the 1 mm plate (seed 3): the 2.5 mm plate's seed 2, doubted
  before, is placed right.

**Placed right, or offered near the truth (9 December).** The open
problems: a thin part's offered fit often far off (K57), the cup offered more
often than placed (K58).

**The truth.** Revo's merge holds each source's points, so each scan's true
place is the fit that lays most of it on the merge: the first scan where it
stands; the others fitted by shape and from where their markers put them,
the better kept (`bench/revo.mjs`, cached in
`testdata/bench-results/revo-truth.json`). The bench used to judge a scan
by how far a close fit onto the merge moved it. That fit slides where the
shape lets it, so it read a wrong fit as near. Merge_01's markers are not
the truth either: they put its second scan 59.1 mm (128.6 at worst) from
where Revo's merge has it, because the part was turned over on the mat. On
the merge, scan 0 lies 100 % within 0.18 mm and scan 1 75 %, at 0.044 mm.

**Why Merge_01's offered fit was far off.** It was the sheet turned over,
64 to 67 mm from the truth and turned 180°. Its two faces were laid as one,
1.42 mm along the normal. The pair's rough fits were scored, and its fits
judged, on points matched with any face, and on one scan passing inside the
other only one way round. The turned-over fit then scored as well as the
right one.

**What was done:**

1. The pair's rough fits, its quick ranking and its judge count only points
   matched with one facing their way. A scan passing inside the other is
   judged both ways round. Merge_01's pair fit now lands 0.09 mm from the
   truth.
2. **The far side of a sheet.** Merge_01 was then placed 0.394 mm (0.65 at
   worst) from the truth on every seed: 0.397 mm along the normal, 0.006
   across, turned 0.37°. Each scan sees one face; they share only the rims,
   which hold the two faces' distance apart loosely. The overlap along the
   normal peaks broadly near −0.3 mm. A scan placed by shape is checked after the
   last fit. Where half its points or more have another scan's opposite face
   behind them, 6 spacings or less away and in line with the normal, it is
   not placed. Its fit is offered, said as the far side of a sheet (why
   `sheet`), with the scans placed through it. The share behind:

   | Case | Behind | Placed before this check |
   |---|---|---|
   | Merge_01, 2.1 mm sheet | 0.80 | 0.39 mm off |
   | Made-up sheet, each scan seeing part of its walls | 0.61–0.63 | 0.42, 0.59, 0.78 mm off |
   | Made-up sheet, whole walls | 0.58 | 0.023 mm off |
   | The 2.5 mm L, turned over (bench) | 0.53 | 0.02–0.05 mm off |
   | Merge_02, plate | 0.14 | 0.17 mm off |

   No gate tried, other than this share, told the right placements from the
   wrong ones: how firmly the shared points hold the scan along the normal,
   how far it slides from nearby starts, or how much of it is on the others.
   The share itself sits 0.03 apart between right (0.58) and wrong (0.61),
   so it is set at 0.5, below both. The 2.5 mm L, placed right before, is
   now offered, its fit 0.02–0.05 mm from the truth.
3. **The cup.** It is nearly round, and fits nearly as well turned a lug
   along. Rough fits seldom offer that pose, so it was placed turned 30°
   (seed 1001). Each pair's best fit is now also tried turned about each
   axis of the scan's spread, every 20°. A turned fit clearly better (by
   0.05 of the score) is taken. One landing elsewhere nearly as good (its
   score within a tenth of the best's overlap, as little inside, its rms
   under 1.5 times) makes the fit ambiguous.

**Why the cup is refused, not placed.** Fitted onto Revo's merge, scan 1
lies 73 % on it at its true place (60 % and 57 % at the next turns): it is
clear there. Scan 2 is not: 59 % at its true place, 62 % turned 30°. The
scans themselves:

- Scans 0 and 2 share 11.1 % at every turn: the turntable, under the cup.
- Scans 1 and 2 share about 60 % at every candidate. The truth scores
  0.246, against 0.27 for the wrong turns, and the rough fits never find it.
- Their stray points and the turntable widen the spacing the fit works on
  to 2.32 mm (scan 0 is 197 × 191 × 62 mm).

By shape, the cup's raw scans do not tell its turn, so it is refused. A
test cup with a ring of 12 lugs, seen from two sides, is placed right or
refused at every seed.

**The bench of hard cases** (`bench/alignhard.mjs`, three poses, eight
seeds; o: offered, the fit's distance from the truth):

| Scene | Before | After |
|---|---|---|
| The L, plate 1 mm, top and underside | 19 right (0.06–0.11 mm), 5 refused (o 134.83 ×3, 33.68, 0.09) | 24 right (0.058–0.107 mm) |
| The L, plate 2.5 mm, turned over (K57) | 24 right (0.02–0.05 mm) | 24 refused, sheet (o 0.02–0.05) |
| The box, eight scales, two poses | 14 right, 2 refused (o 167.22, 238.89) | 14 right, 2 refused (o 0.02, 0.03) |

**Revo's merges** (`bench/revo.mjs align`, seeds 1, 1001, 2001, 3001; each
scan's distance from its true place; o: offered; little: too little in
common, nothing offered):

| Merge | Before | After |
|---|---|---|
| Merge_05 | 0.029 each | the same |
| Merge_02, plate | 0.172; 0.172; 0.172; o 22.1 (turned 90°) | the same |
| Merge_04, cap | o 0.104 each | the same |
| Merge_03, cup, scan 1 | little; o 21.0; little; little | little each |
| Merge_03, cup, scan 2 | o 20.5; **placed 20.5 (turned 30°)**; o 76.5; o 0.156 | o 76.5; o 20.5; o 76.5; o 0.156 |
| Merge_01, 2.1 mm sheet | o 66.1; o 64.4; o 66.8; o 64.4 (turned 180°) | o 0.394 each (sheet) |

Nothing that was placed right went wrong. The cup's scan placed wrongly is
now refused. Merge_01's offered fit went from 64 mm off to 0.39. The cup's
offered fit is still far off at three seeds of four: refusing it is right,
but its offer is not near the truth. Times: 9 to 20 s a merge, against 4 to
11 before (the turns tried); the bench's scenes 5 to 10 s each (4 to 10).

**The one click** (`bench/revo.mjs oneclick`): the same before and after.
Merge_05 placed 0.029 mm from the truth; Merge_04, Merge_01 and two of the
cup's scans left out. Merge_02's second scan is placed by its markers and
fitted closely, 0.089 mm from Revo's merge with 83 % on it. It lies 21.4 mm
from the truth, turned 180°: the D-shaped plate was turned on the mat, and
fits the merge nearly as well turned over. This was there before K70 (K76's
marker route, not by shape) and is not mended here.

- Tests (`test/align.test.js`):
  - "a sheet seen from each side, each scan seeing part of its walls, is
    offered, not placed": a sheet with holes and a round end. Why `sheet`,
    offered within 1 mm.
  - "a cup with a ring of lugs ... never placed a lug along".
  - The test of a refused fit offered uses the 2.5 mm L again (offered as
    a sheet); the 1 mm plate's seed 3 is placed right now.
  - The K57 thin L may be refused as a sheet.

<a id="k70-markers"></a>

**Markers settle what the shape leaves open (9 December, later).** The two
cases left: the cup refused at every seed, its offered fit far off; a sheet's
far side offered, not placed, even when right.

**What the scans tell.** Each scan was laid at its true place in Revo's merge
and the others there too:

- *The cup.* Turned about its axis every 10° and fitted closely from there
  (gate 0.38 mm, two spacings), its first scan lands at a turn of 30° each
  time, 30.2 % on the others at the truth, 30.6 to 33.4 % at the eleven
  other turns. Its second scan likewise: 34.8 % at the truth, 34.1 to 38.4 %
  elsewhere. The thread does not hold it: a turn of 30° slid it 0.04 mm
  along the axis. By shape the turn is not told, at any gate.
- *The cup's markers.* Laid by the truth, the second scan's 63 markers and
  the first's 45 share 32, 0.09 to 0.17 mm apart: the cup did not move on
  the turntable between them. The first scan's 33 share none with either
  (nearest 2.7 mm): it was laid on its side.
- *Merge_01's far side.* The offer lies 0.394 mm out along the sheet's normal,
  0.026 across, turned 0.37°: the sheet reads 2.30 mm thick between the two
  scans, 1.95 in Revo's merge. Each scan's own glimpse of the far face round
  its rims (2.8 % and 3.8 % of its points) reads 2.65 and 2.54 mm: no help.
  Slid along the normal, the share of the scan on the other peaks 0.07 mm
  from the truth. On the made-up sheet of the tests it peaks 0.85 to 1.29 mm
  from the truth, on the wrong side (0.30 to 0.55 mm thinner where the truth
  is 0.56 to 0.73 thicker), as clear as Merge_01's: no test.

**What was done:**

1. A scan the shape leaves open (ambiguous, or the far side of a sheet) is
   placed by its markers where the shape agrees there. Its markers (its
   marker file, else the dots on its points) matched with the placed scans',
   four at least, not ambiguously; a close fit from their place moving it no
   more than 1 mm (the cup's next lug is 12 mm round), a sheet across it no
   more than 0.1 mm or a spacing; lying on the others (10 %) and passing
   through none of them, judged both ways. A round part is placed at the
   close fit, a sheet where its markers put it (the close fit slides along
   its normal). Judged first against the shape's own best, as a fit nearly as
   good: on a made-up cup the best was a wrong turn 46 mm off, one side's view
   laid on the other's, 100 % in common, the truth 67 %: refused. Dropped.
2. A sheet's pair fit, a scan under a twentieth as thick as it is long (its
   spread across over its spread along), is checked the other way round as
   K57's side-by-side fits are. The new scene `sheetm` turned up a wrong
   placement by shape alone: K70's test sheet at the bench's first pose, seed
   1, its underside laid on its top turned over, 70 % in common and passing
   through nothing, the truth 23 % (its walls): placed 82 mm off. Fitted the
   other way round it lands 0.7 mm from the truth; refused now. How thin:
   Merge_01 0.011 and 0.019, the made-up sheet 0.02, Merge_02's plate 0.10,
   the L 0.15, the rest 0.15 to 0.87. Tried first: counting a point straight
   out in front of the other's open edge as passing through it (the sheet's
   walls, 1.4 mm high, are edge all through). It placed 8 of 12 made-up cups
   a wrong turn: taken out.
3. `bench/revo.mjs align` lays each project's marker list beside its scan,
   as the one click and the truth do; the app's "Align by shape" reads them.

**The bench of hard cases** (`bench/alignhard.mjs`, three poses and eight
seeds, four poses or seeds for the new scenes; markers read 0.03 mm off along
each axis; o: offered, its distance from the truth):

| Scene | Before | After |
|---|---|---|
| The L, plate 1 mm | 24 right (0.058–0.107 mm) | the same |
| The L, plate 2.5 mm | 24 refused, sheet (o 0.02–0.05) | the same |
| The box, eight scales | 14 right, 2 refused (o 0.02–0.03) | the same |
| cupm: the lug cup, 24 markers on its turntable | 12 refused, ambiguous (o 45.8) | 12 right by markers (0.009–0.023 mm) |
| cupm-moved: the cup turned 37° on the turntable | 12 refused (o 45.8) | the same |
| sheetm: the test sheet in a frame of 16 markers turned with it | 15 refused, sheet (o 0.59–0.81); **1 placed 82 mm off** | 16 right by markers (0.011–0.044 mm) |
| sheetm-moved: the sheet turned in the frame alone | 15 refused (o 0.59–0.81); **1 placed 82 mm off** | 16 refused (o 0.59–0.81; 82.0 once) |

Before, for the new scenes: the code before this, which never asks the
markers. Nothing placed wrongly in the 120 cases after. Times: 5 to 10 s a
scene as before; the sheets 12 to 18 s (6 to 10), fitted both ways round.

**Revo's merges** (`bench/revo.mjs align`, seeds 1, 1001, 2001, 3001; each
scan's distance from its true place):

| Merge | Before | After |
|---|---|---|
| Merge_05 | 0.029 each | the same |
| Merge_02, plate | 0.172; 0.172; 0.172; o 22.1 | the same (its markers would pass it through the other) |
| Merge_04, cap | o 0.104 each | the same |
| Merge_03, cup, scan 1 | little each | the same |
| Merge_03, cup, scan 2 | o 76.5; o 20.5; o 76.5; o 0.156 | **0.156 each, by 32 markers** |
| Merge_01, 2.1 mm sheet | o 0.394 each (sheet) | the same |

Times: Merge_01 17 s (10 before, fitted both ways round), the others as before.

**The one click** (`bench/revo.mjs oneclick`): the same before and after.
Merge_05 0.029 mm from the truth; Merge_02 0.172; the cup's scan 2 placed by
its markers 0.156 (K76's route), scan 1 left out; Merge_04 and Merge_01 left
out.

- Tests (`test/align.test.js`):
  - "the cup its shape leaves open, its turn told by the turntable's
    markers; the cup turned on them, never placed so".
  - "a sheet's far side, held in a frame of markers turned over with it,
    placed by them; turned in the frame alone, still offered".
  - "a sheet seen from each side is not laid turned over on itself, its two
    faces as one" (the 82 mm case).
- Left: a sheet's far side with no markers that turned with it is offered,
  not placed; the cup's first scan, sharing no marker, is refused; a part
  turned on its markers by exactly a turn of its own symmetry would be placed
  so, as no scan can tell it.

<a id="k78"></a>

## K78 · The one click from the frames

**Built (6 December).** A scan taken to be cleaned unattended with a preset,
or pressed whole in Simple (Y41), from a project that kept its frames, now
starts from them, in the scanner's bridge:

1. the frames checked (Y71) and every step the check proposes taken;
2. the marker layout checked (Y66) where it was scanned on markers: how
   many markers, how many read poorly, how many places it could be better,
   said in the report beside the scan's other settings;
3. fused again (Y19, on the graphics card where there is one) at the
   preset's point distance: a new preset field, `fuseMm` (none: the scan's
   own distance; 0: the scan as its program fused it). A preset kept from a
   cleanup of a scan fused again keeps its distance;
4. kept where the program's own scan has points (within three of the
   fusion's spacings, twice the scan's own, 1 mm at least);
5. cleaned with the preset, as before.

A check that cannot be made is left out and said; where the fusion fails,
the scan is taken as its program fused it, and said. `{ frames: false }`
takes the scan as it is; a take without a preset is not the one click.

Step 4 was not in the plan. Tried on a real Revo project (28bbdd58), the
scan fused again from all its 12,325 frames held 1.3 million points: the
table, the mat and the marker blocks. Revo Scan's own scan of it holds
19,332, the item alone, cut down by its owner. The cleanup of the 1.3
million kept 246,425, with "a piece against the part kept, 78.6 % of its
size" and "the part told from another piece nearly its size" said. Kept
near Revo Scan's scan, 39,550 points were left, 97 % of them within 0.3 mm
of one of Revo Scan's (the fusion is denser: 0.18 mm apart against 0.23);
114 of Revo Scan's points have none of them within 0.3 mm.

| 28bbdd58 at 0.3 mm | Check | Layout | Fusion | Taken | Cleanup |
|---|---|---|---|---|---|
| Time | 12,325 frames, none to mend, 0.018 mm from Revo Scan's places | 88 markers: 51 read well, 7 fairly, 22 poorly; 2 too close | 9 s on the card | 42 s in all | 3.4 s, strays only, 99.39 % of the part kept |

- Test (`test/revo.test.js`, "the one click from the frames"): eight
  frames, one stored 30 mm off; Revo Scan's scan cut to half the surface.
  Taken with Standard: frame 6 left out, fused at the scan's own 0.14 mm,
  nothing past 1 mm beyond the cut; with a preset of 0.5 mm, at 0.5; a
  preset of 0, `frames: false` or no preset: the scan as it was; the fusion
  failing: the draft taken away, the scan as it was, said.
- Set by hand (6 December, after): Engineer's "Keep as a preset" row has a
  field for it, shown while a scanner add-on is on. Blank keeps the
  distance the scan was fused again at (or none: the scan's own); 0, the
  scan as its program fused it; 0 to 10 mm, under 0.05 none. Tried in the
  scratch app: kept as 0.2 mm.

<a id="k76"></a>

## K76 · Several scans in the one click

**Built (6 December).** A job of several scans cleaned unattended (the
inbox, the command line, a scanner's bridge) no longer waits to be aligned
by hand. Before the preset, the scans are placed: by their marker files
where two or more have them (each project's list beside its scan), each so
placed then fitted closely by shape onto the others from there (markers
place the mat, not the part: K59); the rest by shape, those placed held
still; then merged. A scan not placed, or only offered (its fit in doubt,
or another nearly as good), is left out by a delete step of its own, its
note saying so; switched off, the scan comes back as it stood. The offered
fit is kept on the cleanup. Then the check, the preset and the self-check
as for one scan; the self-check leaves the scans left out out of the scans
as they were and does not try their steps again, and with scans merged
judges a point kept within 1.5 of a scan's spacing (two made-up views:
98.0 % kept within one spacing, 99.6 % within 1.33, 100 % within 2: the
merge keeps the better seen copy, which side-on is sparser). A scan left
out is said first among what it was unsure of ("the scan … not placed for
sure: left out"), in every language, in the log and the report. Placing
and merging are one undo, the preset another. Where the scans cannot be
aligned at all (too few points), it says so and waits, as before.

`bench/revo.mjs oneclick` runs the Revo merges' sources as one job each,
preset Standard, judged against Revo Scan's merged cloud as `align` is:

| Merge | Scans | Placed | From Revo's merge | Part kept | Left out, said |
|---|---|---|---|---|---|
| Merge_05 | 2 | by shape | 0.007, 0.032 mm | 99.53 % | – |
| Merge_03, cup | 3 | by shape | 0.068, 0.126 mm | 98.10 % | scan 2 (doubt); 1.9 % of the part lost said |
| Merge_02, plate | 2 | by markers, fitted close | 0.005, 0.09 mm | 98.44 % | 1.6 % of the part lost said |
| Merge_04, cap | 2 | by shape | 0.002 mm | 99.61 % | scan 2 (doubt) |
| Merge_01 | 2 | by markers, fitted close | 0.002, 0.71 mm | 99.69 % | – |

- **Markers alone were wrong twice:** Merge_02's second scan stood 2.5 mm
  off Revo's merge and Merge_01's 3.2 mm, with 83 % and 67 % of it on the
  merge, so the mat-moved check (under 20 % on the others) let both
  through. Fitted closely from 5 mm, then again from three spacings:
  0.09 mm and 0.71 mm (one pass: 0.18 and 0.44). Merge_01's figure is
  loose: by shape alone both its scans read 0.61 mm from Revo's merge
  (K58), so Revo's merge itself stands off there.
- **The two left out** were offered, not placed, by shape in every K58
  run too (Merge_04's cap 0.28–6 mm, Merge_03's scan 1 short of overlap):
  the one click does not guess where the page would ask.
- Time: 7–110 s a merge, most of it the alignment and the scans' reading.
- Tests (`test/oneclickscans.test.js`): two views of a part placed within
  0.1 mm and merged, nothing unsure; a peg's scan among them left out and
  said, not counted against the part; marker files with the mat moved
  1 mm under the part, placed by them and fitted close within 0.1 mm.

**The part turned over on the mat (9 December).** Read against each scan's
true place (K70's bench: the fit that lays most of the scan on Revo's
merge), Merge_02's second scan was placed wrongly: its markers matched (71
of them), the close fit laid it 0.089 mm from Revo's merge with 83 % on it,
yet it stood 21.4 mm from its true place, turned 180°. The D-shaped plate
was turned over on the mat between the scans, and it fits the merge nearly
as well turned over. The 0.09 mm in the table above is that wrong place.

Between the two scans alone, the shape cannot tell them apart by overlap:

| Merge_02, scan 2 on scan 1 | In common | Passes through, each way |
|---|---|---|
| The true place | 37 % | 0.1 %, 0.1 % |
| Where its markers put it | 68 % | 10.2 %, 22.8 % |
| That, fitted closely (what the one click kept) | 89 % | 2.1 %, 8.2 % |
| The shape's fit, scan 2 onto 1 (seeds 1, 1001, 2001, 3001) | 89 % | 1.9–2.1 % one way: the turned place, 20.9 mm off |
| The shape's fit, scan 1 onto 2 | 35 % (23 % at seed 1) | 0 %: the true place, 0.15–0.16 mm off (seed 1: a third, 21.9 mm off) |

What tells them apart is what the wrong place passes through, judged both
ways (as K70 judges fits): 8.2 % the other way round. So after the close
fit, each scan placed by markers is now fitted by shape alone with the
others as they stand (`alignShape`, each way round), and both places
judged alike: in common, the most either passes through the other, and a
score (in common less twenty times that). The markers are not trusted
(`markersElsewhere`) where the shape's fit is sure (not ambiguous, 10 % in
common, passing 2 % through at most), scores 0.1 more, lies five spacings
away and more, and lays fewer than three of the scan's markers on the
others'. The scan is then left to the shape with the rest, the markers'
place offered should the shape not place it either. On Merge_02 the
shape's fit scored 0.19 against the markers' −0.67, 34 mm away, no marker
on another; the shape then placed the scan by itself:

| Merge (`bench/revo.mjs oneclick`, K70's) | Before | After |
|---|---|---|
| Merge_02, plate, scan 2 | placed by markers, **21.355 mm** from its true place (39.3 at worst), turned 179.8°; 20 s | placed by shape, 0.172 mm (0.306 at worst; its points 0.30 mm apart), turned 0.35°, 100 % on Revo's merge; 32 s |
| Merge_05 | placed, 0.029 mm | the same |
| Merge_04, cap | scan 2 left out | the same |
| Merge_01 | scan 2 left out (not settled, K70) | the same |
| Merge_03, cup | scans 2 and 3 left out | the same |

The log says it: "where its markers put it, it passes 7.9 % through the
others; its shape lays it 34.2 mm from there, 0.2 % through, none of its
markers on theirs: the part moved on the mat, left to its shape". The
check's own fit at seed 1 was the third place, not the true one: it only
says the markers' place is wrong; the place is the shape's alignment's,
as for any scan without markers. The check cost 11 s on Merge_02, the
only merge whose scans stay placed by markers after the close fit.

- Test (`test/oneclickscans.test.js`, "the part turned over on the mat"): a
  D-shaped plate 40 mm across, 4 mm thick, a notch in its round side and a
  low boss on top, seen from above and from below, the mat turned with it
  for the second scan. Without the check it is placed by its markers turned
  over (21.8 mm off); with it, said, and placed by shape within 0.5 mm at
  its far corners (0.39: the scans share only the 4 mm rim). At 0.6 mm
  between points the boss read as an open edge and nothing passed through:
  the test's scans are 0.3 mm apart, as Revo's.

## K54 · Pieces placed by hand, through a cleanup

**Done (3 December).** A box 60 × 40 × 20 mm meshed in two pieces, its top
(8 to 20 mm up, with a boss) and its underside (0 to 12 mm), the underside's
file turned 170° and moved as a part turned over. Built in the scratch app
on the built-in route, cancelled after the merge:

| Build | How the underside was placed | On the top | RMS | Triangles added | Left out, doubled |
|---|---|---|---|---|---|
| By its shape | by the shape the two share, another nearly as good | 100 % | 0 mm | 0 | 9,600 |
| From the cleanup's places | from the points given for it | 20 % | 0 mm | 8,000 | 1,600 |

By its shape the underside was laid on the top's own surface: all of it
"on" the scan and nothing added. Placed in the cleanup (here the true pose
set through `clean/poses`, as three points would) and sent back, its four
pairs placed it right: the 4 mm band the two share is a fifth of it, and
only that band was left out. In the test the pairs give back the pose to
within 0.001 mm, the calibration's stretch included. The merge's log now
says a placement from pairs as such; it said "by the shape" for any.

<a id="k32"></a>

## K32 · Pictures of a cloud

**Done (1 December):**
- Points are splatted into a depth buffer: nearer is brighter, with an
  outline where the depth jumps. Six views make one sheet; a close-up of a
  box is seen from three sides.
- Pieces are coloured and lettered, the largest 20 at most. Specks are
  counted together and not lettered.
- On the 257,850-point plate, the sheet and a close-up drew in 0.3 s.
- An agent gets them over `GET …/clean/pictures`.

<a id="k33"></a>

## K33 · Which of these is the part?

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

<a id="k34"></a>

## K34 · Ask in words

**Done (1 December):**
- The model is given the operations and their numbers, the selection
  shapes, the list as it stands, the pieces and the mesh's holes.
- Its steps are checked as any step is and shown before they are kept;
  those that do not check are said.
- The smoothing step takes a selection ("Only the selection" in the form),
  so "smooth only the flat face" becomes a smoothing of that place.

<a id="k35"></a>

## K35 · A cleanup assistant, and tools for your own agent

**Done (1 December):**
- **In the app** (Engineer, "Let the AI clean it"): the five tools within
  the turn limit (Settings' steps, 40 at most) and the run's spend limit,
  less what the month has left.
- Every step it adds is the list's, by the AI model, and undoable.
- **Over MCP,** `scan2cad_clean` has start, state, pictures, apply, undo
  and finish.

<a id="k36"></a>

## K36 · A second look at doubtful places

**Done (1 December):**
- The doubtful dots and the mesh's open rims are numbered on close-ups.
- So are patches both smooth and noisy: points scattering off their
  plane past three times the scan's noise, over an area that is filled
  (an edge, an outline or a bore's rim is a band round nothing, and is
  left out).
- Each answer is a suggestion with its step: a dot added or left, a hole
  filled or left open, a patch smoothed there only (noise) or left
  (texture).

<a id="k37"></a>

## K37 · Click to select an object

**Dropped (3 December, decision 2):** K33 found the part on each of five
real scans (phase 4), so no segmentation model is shipped.

<a id="k38"></a>

## K38 · Presets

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

<a id="k39"></a>

## K39 · Many at once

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

<a id="k40"></a>

## K40 · The guide and the languages

**Done (1 December):** two guide topics, "Cleaning a scan, no CAD" and
"Many scans at once, and cleanup presets"; Revo Scan's keys as the cleanup
has them in Help › Keyboard; every text of the cleanup in the app's ten
languages.

<a id="k41"></a>

## K41 · The report's drawn-across figure

**Done (2 December):** the mesh keeps the area as a number (`drawnAcross`
in its record, mm²; null for the wrap, whose bridges are not measured),
and the report takes it from there. A mesh made before reads it from its
words, in either wording. Tests in cleanmesh.test.js and
cleanreport.test.js.

<a id="k45"></a>

## K45 · Quick is quick again

**Done (3 December).** The closed mesh's log now says where its time goes.
The cap (12a751e2) at Quick, before:

- Closed in 20.2 s; opened and checked in 5.7 s (20 degenerate triangles,
  282 small pieces); mended in 13.4 s; checked again in 3.9 s.

The pieces were crumbs under 3 mm across, apart from the skin (5,506
triangles). The degenerate ones were clusters of vertices within 0.0001 mm
of one another: where the surface passes through a grid node, every cell
round it put its vertex on that node. Now, in `closecloud.js`:

- crumbs under 3 mm are taken (`withoutCrumbs`, never the largest piece);
- a vertex is held 1 % of a cell inside its own cell (0.005 mm at the cap's
  0.51 mm cell);
- each quad is cut along the diagonal that leaves the better triangles;
- and in `meshing.js`, a mesh with no faults is not checked again.

After: "Closed in 40.1 s; opened and checked in 6.0 s, no faults; checked
again in 0.3 s". By Mesh Doctor's own rule the cap's surface has no
degenerate triangle left. Quick and closed, bench run `k45` against the
last:

| Scan | Before | After | Faults |
|---|---|---|---|
| Cap (12a751e2) | 96.0 % | 96.2 % | 0 |
| 63920be9 | 93.1 % | 93.3 % | 0 |
| e529f51d | 87.7 % | 88.2 % | 0 |
| Merge_05 | 90.1 % | 93.7 % | 0 |

The closing on the cap took 18.9 to 19.1 s in this process each time, and
20.2, 36.1 and 40.1 s in the app's worker as other work shared the
machine: that, not the mending, now sets Quick's time.

<a id="k50"></a>

## K50 · Clouds without normals

**Done (3 December).** The same four scans, Quick and closed, run `k45`
with their normals and run `k50-no-normals` with them taken off before
upload (`bench/revo.mjs --no-normals`, as an XYZ export brings none), so
the cleanup guessed them:

| Scan | Within ±0.1 mm | 95th percentile, mm | Drawn across, mm² | Faults | Seconds |
|---|---|---|---|---|---|
| Cap (12a751e2) | 96.2 → 96.1 % | 0.089 → 0.089 | 13,800 → 13,779 | 0 → 0 | 118 → 136 |
| 63920be9 | 93.3 → 93.3 % | 0.113 → 0.113 | 3,880 → 3,876 | 0 → 0 | 21 → 24 |
| e529f51d | 88.2 → 88.4 % | 0.141 → 0.140 | 5,113 → 5,063 | 0 → 0 | 39 → 48 |
| Merge_05 | 93.7 → 93.7 % | 0.115 → 0.115 | 756 → 808 | 0 → 0 | 60 → 69 |

The cap is a thin moulded shell, where a guessed normal turned the wrong
way would close the wrong side; it did not: its figures and the area drawn
across are as with Revo's normals. Guessing them costs 3 to 18 s of the
whole. The worst point moved by 0.08 mm on Merge_05 (0.67 to 0.75 mm), the
only figure that moved by more than the run-to-run noise.

<a id="k60"></a>

## K60 · A grid only near the surface

**Done (3 December).** The closing grid, over the part's whole box at about
12 bytes a cell, had to coarsen its cell to fit: the cap's points are
0.24 mm apart and its cell was 0.51 mm at Quick. The cells near the points
(bricks of 6 within two cells of one, and each brick below), at 1.5 and
1 spacings:

| Scan | Points | Cell | Whole box | Near the points | With the bricks below |
|---|---|---|---|---|---|
| Cap (12a751e2) | 485,536 | 0.35 mm | 44 M | 4.1 M (9 %) | 6.1 M |
| | | 0.24 mm | 144 M | 9.8 M (7 %) | 14.5 M |
| Merge_05 | 374,022 | 0.46 mm | 31 M | 2.7 M (9 %) | 3.8 M |
| b33f7c38 (280 mm) | 2,880,632 | 0.17 mm | 3,335 M | 42.6 M (1.3 %) | 71.8 M |
| 59c08636 (570 mm) | 2,012,614 | 0.29 mm | 2,018 M | 36.2 M (1.8 %) | 60.6 M |

Kept so, the cell is 1.5 spacings on each of the bench's scans at Quick.
Run `k60b` against `k45`, Quick and closed:

| Scan | Cell, before → after | Within ±0.1 mm | Mesh over 1 mm | Triangles | Closing | Faults |
|---|---|---|---|---|---|---|
| Cap (12a751e2) | 0.51 → 0.35 mm | 96.2 → 99.0 % | 16.2 → 4.4 % | 645 k → 1,401 k | 34 s | 0 |
| 63920be9 | 0.57 → 0.32 mm | 93.3 → 99.1 % | 34.5 → 21.9 % | 113 k → 337 k | 7.5 s | 0 |
| e529f51d | – | 88.2 → 100 % | 40.1 → 8.3 % | 133 k → 1,381 k | 47 s | 0 |
| Merge_05 | – | 93.7 → 96.4 % | 2.3 → 0.6 % | 445 k → 791 k | 25 s | 0 |

The area drawn across moved by 8 % at most (the cap's 13,800 to 14,942
mm²): the guess across a side never scanned, finer. Outside the app, the
cap's closing took 35 s against 19.5 s on the whole box, 63920be9's 8.8 s
against 5.3 s: the winding number is read at every brick's corners, and
the surface is drawn node by node through a lookup.

A first try read the winding number at the corners of every second brick
in each direction, and took a brick's side from them where its own were
not read. On 63920be9 that left a straight seam open, 62 edges, where the
shell dipped into such a brick without crossing those corners; the app
then fell back to the unmended mesh. Read at every brick's corners, a
brick not kept is wholly one side by construction, and none was left open.

<a id="k51"></a>

## K51 · Large clouds and large parts

**Done (3 December).** A part 300 × 200 × 100 mm (a box with a boss, a
bore and a notch, from the bench's shapes), seen from two sides that both
see its top. Each view is 10 million points with normals, 0.05 mm apart
with 0.02 mm of noise: 20.1 million in all. Run in one process on one
machine at low priority, memory sampled every 0.1 s (scratch run
`k51/run.mjs`, the cleanup's own functions, not through the page):

| Stage | Seconds | Peak memory |
|---|---|---|
| Reading both scans | 4.2 | 1.1 GB |
| Laid out, no steps | 1.6 | 2.4 GB |
| The scan check (it offered isolate and strays) | 34.5 | 2.4 GB |
| Tidy: isolate | 29 | 3.5 GB |
| Tidy: stray points | 310 | 3.5 GB |
| Alignment by shape | 6.6 | 2.0 GB |
| The merge (14.6 million left) | 44 | 3.1 GB |
| Tidy and the merge played together | 384 | 3.1 GB |
| Quick: thinned to 414,000, closed | 7.6 + 18.8 | 0.8 GB |
| Fine: thinned to 2.09 million, closed | 31.4 + 157.8 | 2.7 GB |

- **Memory:** 3.5 GB at most, well within 16 GB.
- **The view:** 600,000 of the 20.1 million points shown, zoomed in or
  not, so its speed does not depend on the scan's size. They come in one
  request of 7.8 MB in 85 ms. The view draws at 144 frames a second, the
  display's own rate, on canvases of 418 × 895 and 1,283 × 718. Through
  the app, the two files were read 10.1 s after upload.
- **Stray points are the slow step:** 7.6 s on a million points, 53 on 4
  million and 152 on 10 (6, 10 and 12 µs a point). Past a million points
  the grid's table no longer fits the processor's cache, and in the
  cloud's shuffled order every point missed it. Asking cell by cell
  (d3b7cba) gives the same mask, and 10 million took 116 s. Laying the
  points out by cell would take the rest; not done.
- **A scan's spacing:** the import read it off a sample of 200,000
  points, which gave the sample's own spacing: 0.50 mm for these scans'
  0.05, and 1.2 to 3 times the true figure on Revo scans (0.574 mm for
  0.193 on 59c08636, 2 million points). It sets the smoothing's default
  size, how far the made-up marks reach, and the page's pick and grow
  sizes. Now read against every point (2daaf0a, d3b7cba), it is within
  0.5 % of the full median on six Revo scans:

  | Scan | Points | Before | Now | Every point |
  |---|---|---|---|---|
  | fc8168ec | 892,930 | 0.250 | 0.183 | 0.184 |
  | 63920be9 | 636,941 | 0.345 | 0.245 | 0.244 |
  | Cap (12a751e2) | 485,536 | 0.305 | 0.235 | 0.236 |
  | e529f51d | 295,468 | 0.153 | 0.123 | 0.123 |
  | b33f7c38 | 1,625,164 | 0.289 | 0.151 | 0.151 |
  | 59c08636 | 2,012,614 | 0.574 | 0.193 | 0.193 |

- **What a large part loses in meshing:** Fine kept 2.09 million of the
  14.6 million points and closed them on a 0.34 mm grid; Quick kept
  414,000 on a 0.86 mm grid. Before K60 the grid over the part's box gave
  about 0.6 mm at Fine. The mesh's note now says both where they apply:
  "made from 2,090,512 of its 14,627,543 points", and the grid's cell with
  the thinned points' spacing where the cell is over 1.6 spacings.
- **Alignment:** this part's two views were refused as ambiguous, its
  best fit 586 mm off, so the merge was timed with the true pose. That is
  the part, not its size: the same views at eight scales from a quarter
  to twice the size were refused at five and placed at three. The
  refusal was right; telling such a part's sides apart is left open.

<a id="k52"></a>

## K52 · Revo's markers, from its marker files

**Done (3 December).** The dot finder on every Revo scan in
`testdata/revo` with a `marker_framework.mkf` and a fused cloud, 39 of them:
of 3,789 markers listed, 714 lie where the scan has points (20 or more
within 6 mm); none was found, and nothing was found where there is no
marker. Round each listed marker the scan holds the same points ring by
ring out to 5.5 mm (8, 25, 48, 57, 76, 102, 112, 125, 156, 161, 178 a half
millimetre), marker after marker: Revo Scan lays one flat disc 11 mm
across in place of each, with nothing of the sticker left to find by its
shape, its colour (most have none) or a hole.

The disc is flat where the part is not. The markers step now takes each
disc its scan's file lists, cut 6 mm round and as deep as 1.5 mm off the
surface round it, and fills it from that surface. Measured on six scans,
each disc's points within 5 mm off a quadric fitted to the ring 6.5 to 9
mm out, where that ring is within 0.1 mm of its quadric:

| Scan | Markers taken | Rings smooth enough | Median off, before → after (mm) | Worst, before → after (mm) | Step |
|---|---|---|---|---|---|
| Cap (12a751e2) | 20 | 10 | 0.055 → 0.010 | 0.089 → 0.027 | 22 s |
| 63920be9 | 36 | 22 | 0.014 → 0.004 | 0.094 → 0.025 | 6 s |
| e5e35d26 | 130 | 79 | 0.031 → 0.021 | 0.626 → 0.169 | 43 s |
| adf9b15e | 52 | 19 | 0.033 → 0.011 | 0.148 → 0.082 | 38 s |
| 823b16bf | 47 | 8 | 0.075 → 0.102 | 0.622 → 0.426 | 10 s |
| fc8168ec | 30 | 24 | 0.131 → 0.013 | 0.155 → 0.019 | 5 s |

Where the disc lay over 0.05 mm off, the median came down from 0.110 to
0.045 on e5e35d26 and from 0.131 to 0.013 on fc8168ec. 823b16bf, the one
with colour, is worse on the few rings smooth enough to judge. Most of the
step's time is still the search that finds nothing on these scans.

**Holes (24 December).** What was said above, that Revo Scan fills every
marker's place, holds for some of its clouds only. Fewer than 12 points lie
within 5.5 mm of a listed marker, with surface near, at 369 places in its fused
clouds; most (265) are at the scan's edge, where the mat was cut away. The
search by shape finds none: it looks for holes up to 9 mm, these are 11.

On its meshes: the rims of all 41 `meshs/*.ply` that have any, with a `marker_framework.mkf`
beside it, 6,245 of them. Marker's holes by the files: the rim goes round a
listed marker (10 of 12 directions, three quarters of it 4 to 8 mm out).

| Told | Of the 107 | Others called markers' |
|---|---|---|
| By shape (before) | 64 (36 taken for bores' ends) | 1,504 |
| By the marker files | 107 | 2 (both a marker's hole the scan's edge cuts) |

A hole of one marker is 10.6 to 18.4 mm across, its middle within 1.9 mm of
the listed place; the next openings with a marker in them have it 4 mm and
more off, or are over 20 mm. The lines are drawn at 20 mm and 2.5 mm.

On its clouds, the holes with surface in 10 of 12 directions, filled:

| Scan | Holes filled | Points added | Time |
|---|---|---|---|
| 3c369296, Fused 1 | 3 of 3 | 3,015 | 0.3 s |
| 87d7cd26 | 3 of 3 | 781 | 0.1 s |
| b33f7c38, Fused 1128_1 | 35 of 35 | 92,424 | 2.2 s |
| d7802840 | 35 of 35 | 32,127 | 0.9 s |
| e1f6f02a | 20 of 20 | 14,771 | 0.2 s |
| f3759c9c | 8 of 8 | 3,145 | 0.2 s |

How true the filling is: 179 holes of the same size cut where these scans had
surface, filled, the points taken out against it: 0.023 mm off (median of the
holes' medians), 0.119 for nine in ten, 1.87 at worst, across an edge of the
part. Where the ring round a hole lies within 0.1 mm (root mean square) of one
curve, 3 of 152 were over 0.1 mm off; past it 17 of 27, so those are listed as
doubtful.


## K58 · Alignment steady whatever the sample

**Done (3 December).** `bench/revo.mjs align --seed n` moves the seeds the
fit draws its sample with. The five merges under seeds 1, 1001, 2001 and
3001, each scan's distance from Revo's merge (o: offered, not placed):

| Merge | Before | One sample, best scored | Two or three, agreed |
|---|---|---|---|
| Merge_05 | 0.032 each | 0.032 each | 0.032 each |
| Merge_01 | 0.61 each | 0.61 each | 0.61 each |
| Merge_02, plate | o 0.005; nothing; o 0.005; o 0.40 (25 % on it) | the same | o 0.005 each |
| Merge_04, cap | o 0.28; o 0.66; o 0.31; o 6.0 | o 0.28; o 0.66; o 1.23; o 0.28 | o 0.28; o 0.66; o 1.23; o 0.28 |
| Merge_03, cup, scan 2 | 0.13; 0.11; 0.10; 0.12 | the same | 0.13; 0.10; 0.10; o 0.12 |

Ten samples of the plate's pair alone: six found the right fit (91 % in
common, 8 % inside the other, as its rim is seen differently), three a
wrong one (23 % in common, 0.2 % inside) that scores higher, one nothing.
So the best scored is not taken: the fit two samples agree on (within two
spacings) is. Under seed 3001 the cup's three samples land apart; its scan
2 is offered where it was placed, and its scan 1, offered before, is left
with too little in common with the scan held still. Aligning took 7 s a
merge for 5 before.

**The two trials left, run (25 December): neither landed.** Revo's five
merges again, on the code of that day, each run on another 80 % of the
scans' points (300,000 at most) in another order and with other draws; the
truth as in K70. *Own spacing:* each pair fitted at a spacing of its own,
from its two scans' (their geometric mean; with the larger of the two, all
placed and refused as now, in six runs of each merge). *No base:* the points
`findBase` tells are the turntable taken out of a scan before it is
described; only the cup's first scan has any (85 % of it).

| Merge | Runs | Now | Own spacing | No base | Both |
|---|---|---|---|---|---|
| Merge_05 | 6 | placed right 6 | 6 | 6 | 6 |
| Merge_01 | 6 | offered right 6 | 6 | 6 | 6 |
| Merge_02, plate | 18 (no base: 6) | right 16, wrong 1, offered wrong 1 | right 15, offered wrong 3 | right 5 of 6, offered wrong 1 | right 6 of 6 |
| Merge_04, cap | 18 (no base: 6) | offered right 10, wrong 1; nothing 7 | right 1, wrong 6; nothing 11 | as now, 6 of 6 | right 1, wrong 2 of 6 |
| Merge_03, cup, two scans | 18 | one right 16, wrong 2; the other offered wrong 2 | right 17, wrong 1; offered wrong 1 | right 18; the other wrong 1, offered wrong 17 | right 18; offered wrong 18 |

- A spacing of its own loses the cap: the fit offered was right 10 times in
  18, now once. The plate and the cup move by one or two runs each way.
- The base taken out looks like a gain on the cup, but it is not the base:
  without it the first scan is no longer the largest, so another is held
  still. That other held with the base left in gave the same, run for run
  (right 18; the other wrong 1, offered wrong 17), and its price is a wrong
  fit offered where now none is.
- Left open: the shape alone placed the cup's second scan wrong in 2 runs of
  18 (69.5 and 21.1 mm off, before its markers were asked) and the plate's in
  1 (21.0 mm). The runs of K58 and K70, on all the points, had none.

<a id="k58-mended"></a>

**The three wrong ones, mended (25 December).** The same runs again, their
seeds the same, each pair's samples set beside its true place.

*The cup, seeds 1001 and 11001.* Its first scan shares only the turntable with
its third, 11.1 % of it at any turn, the truth's included. What told the turns
apart was the share passing inside, counted twenty times:

| Seed 1001 | In common | Inside | Score |
|---|---|---|---|
| Taken, 108 mm off for the pair | 11.1 % | 0.18 % (14 points of 7,774) | 0.075 |
| The next turn found | 11.1 % | 0.27 % (21 points) | 0.057 |
| The truth, fitted | 11.1 % | 0.26 % (20 points) | 0.060 |

A second fit was as good within a tenth of the best's overlap, here 0.011:
seven points were enough to pass for sure. The scan was placed, and as it was,
its 32 markers were never asked. The gap that counts is now a tenth of the
overlap or twice the scatter of the two counts inside (the root of each),
whichever is more: here 0.030.

*The plate, seed 16001.* Its true place (35 % in common, 0.04 % inside, score
0.34) is found only by turning half round the fit that lays it turned over
(91 %, 7.6 % inside). That was tried only where the best fit itself passed
inside the other. In two samples of three a fit 22 mm off that passed through
nothing (23.5 %, 0.16 % inside, 0.20) stood first, so the turn was not tried,
and the two agreed. The turn is now tried from the first fit that lays as much
on the other as the best and passes inside it, wherever it stands.

From there it is turned about its own middle alone: laid on the other's middle
as well, which is still done where the best itself passes inside, it found no
better plate and took six times as long.

Five smaller ones found on the way:
- Only the best scored of the other fits was asked whether it was as good. One
  just out for its inside or its rms hid the next. Now any of them.
- A fit inside by a point or two over 2 % was no rival. Now it is, within the
  same scatter.
- Where two samples agree and the third lands elsewhere as good, the pair is
  now called ambiguous.
- Of two samples that agree, the better scored one's word was taken alone. Now
  either's doubt stands: a made-up table was placed 64 mm off where one sample
  told the next turn apart by a hair (2.2 times the scatter) and the other did
  not.
- A markers' place that passes through the others (K76) was kept where the
  shape was in doubt between two places of its own. Now it goes: neither is
  that one. A made-up plate, its shape in doubt now that more rivals are asked,
  was laid turned over by its markers until this.

| Revo's merges | Runs | Before | Now |
|---|---|---|---|
| Merge_02, plate | 36 | right 31, wrong 1, offered wrong 4 | right 36 |
| Merge_03, cup, scan 2 | 36 | right 34 (by markers), wrong 2 | right 36 (by markers) |
| Merge_03, cup, scan 1 | 36 | nothing 34, offered wrong 2 | nothing 36 |
| The plate, its scans in the other order | 18 | right 14, offered wrong 4 | right 18 |
| The cup, the same, scan 2 | 18 | right 18 (by markers) | right 18 (by markers) |
| The cup, the same, scan 1 | 18 | offered right 3, wrong 15 | the same |
| Merge_04, cap | 18 | offered right 10, wrong 1; nothing 7 | the same |
| Merge_05 | 12 | right 12 | right 12 |
| Merge_01, sheet | 12 | offered right 12 | offered right 12 |

Right is within 0.25 mm of the truth. Seconds of the processor a run, before
and now: the plate 5.5 and 4.2 (36 runs). Six runs of each, one after the
other on a busy machine: the sheet 12.1 and 12.6, the cup 10.2 and 9.3,
Merge_05 7.3 and 7.1. The one click (`bench/revo.mjs oneclick`) places and
leaves out the same scans, at the same distances, as at K70. The times, the
one click and the cup's other order were measured before the last of the five
above went in; it fits nothing more, and only puts more in doubt.

*Made up:* a round table under a cup seen by one scan, the table with a few
strays seen by the other, 45 draws: 23 placed 6 to 83 mm off before, none
now, all offered: which turn is right nothing in them tells. Four turned plates, four poses each: 12 placed right, 4 (6 mm
thick) offered as sheets, before and now. The bench of hard cases (K70,
`bench/alignhard.mjs`, 120 cases) gives K70's table again, none wrong; its
scenes with markers were not run whole again after that last one, those
without were.

None wrong in 36 runs still leaves room for about one in twelve.

- Tests (`test/align.test.js`): "two fits told apart by what passes inside
  only where the count can tell", "a round table seen under a cup" (one of the
  23), "of a pair’s samples: the fit two agree on, in doubt where either is",
  "a plate turned over between scans is found where another fit hides the
  one passing inside" (offered 61 mm off before, right now). In `test/oneclickscans.test.js`:
  "the markers’ place is not kept where it passes through the others".

<a id="k59"></a>

## K59 · A part moved on its mat

**Done (3 December).** After a marker fit, the share of each placed scan
(40,000 points sampled) within three spacings of the others as placed:

| Pair | Markers matched | Apart | On the others | Said moved |
|---|---|---|---|---|
| Cap, turned over (8651cd4d onto 12a751e2) | 99 (with the marker frame) | 0.043 mm | 4.6 % | yes |
| Merge_01 (18fd38ae onto 5789711c) | 29 | 0.007 mm | 55 % | no |
| Synthetic, the part slid 60 mm (test) | all | 0 | 12 % | yes |
| Synthetic, from marker files (test) | all | 0 | 87 % | no |

Fits Revo Scan made itself share 87 to 90 %; scans of two sides of a part
left where it was share less, as Merge_01's 55 %. The line is drawn at 20 %.
Merge_05's two scans (2e8df7b4, 3c369296) share too few markers to be
placed by them at all. In the page, "Align automatically" from the note
placed the cap's other scan 54 % on the first, 0.32 mm apart.

<a id="k46"></a>

## K46 · A bench on the Revo scans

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

<a id="phase-4"></a>

## Phase 4 · The real model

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

<a id="decision-4"></a>

## Decision 4 · The Revo scans

Among them: scans among marker blocks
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

<a id="decision-5"></a>

## Decision 5 · Cleanup before ordinary runs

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

<a id="k57"></a>

## K57 · The thin L turned over

**Built (2 December).** The thin L of the alignment tests (a 70 × 30 mm plate
2.5 mm thick, a 6 mm wall 15 mm high at one end) scanned top and bottom,
turned over between the scans, eight seeds at the tests' pose:

- **Before:** six refused for passing through the other (their offered fits
  2.5 to 79 mm off); seeds 7 and 8 placed 134.8 mm off. The wall lay on the
  other scan's wall and the plate pointed the other way, 39 % in common,
  1.6 % passing inside: neither scan had anything near the other's plate to
  contradict it.
- **What tells it:** fitted the other way round (scan 1 onto scan 0 where
  the app fits 0 onto 1), seed 7's best fit passes through the other, seed
  8's lands 70 mm away. Normals back to back did not tell it: the wrong fit
  has none, and a 1 mm sheet's true pose has 58 %.
- **The cost of checking every fit so:** the other way's search fails on
  right fits too. On the tests' turned part, 3 of 8 seeds disagreed with a
  right fit; checking every fit refused the turned-and-askew test scene and
  Merge_03's third scan, both right. So only a fit laying the scans side by
  side (each under 80 % within the other's box along its own axes, grown a
  tenth) is checked: two scans of one part from two sides each lie within
  the other's extent.
- **After:** the eight seeds all refused; at two more poses (170°, −15°,
  10° and 185°, 30°, 120°, four seeds each) one placed 0.03 mm off, the rest
  refused. The five Revo merges place exactly as before (`bench/revo.mjs
  align`, runs before-k57 and after-k57b). The alignment tests pass.
- **Seen on the way:** an L whose plate is 1 mm thick, seen from both sides,
  is placed 1.0 mm off on every seed: its two faces, closer than the fit's
  gate, are laid as one. And the fit offered for a refused thin L is mostly
  wrong (40, 75, 79 and 135 mm off): it is offered as not placed for
  certain, but it is not a good guess.

## K66: the cutting plane through three markers

**Built (7 December).** Revo's tx22 (`raw_preview.ply`, 547,948 points,
with its `marker_framework.mkf`), in the window:

- **The markers:** the search for dots took 2 min 19 s; the marker file's
  123 markers (of 143, the rest off the points) 0.6 s. So the plane takes
  the file's markers where there is one.
- **Refused:** markers 2, 4, 6, the third 2.5 mm off the line through the
  other two (5.7 mm needed): said, and the third let go.
- **Cut:** through markers 1, 2, 4, the side away from the arrow, 92,867
  points; 455,081 left.
- **Changed afterwards:** the step opened, marker 4 swapped for 3, flipped:
  one step still, 36,977 points left. Undone: back to 455,081.
- **Why 5 mm and 2 mm:** a marker's centre found 0.05 mm off tilts a plane
  across 5 mm by 0.6°, past the ±0.5° the parts are made to. Two centres
  under 2 mm apart are one marker: markers are 3 or 6 mm across.

<a id="k63"></a>

## K63 · The texture in the view

**Built (9 December).** No Revo Scan project scanned in colour is on this
machine (the four project copies found have no colour pictures), so two
textured OBJs were made and cleaned in a scratch app, the mesh made "as
scanned" with an OBJ asked for:

- **A real scan:** Revo's mesh of project 49026064 (515,014 triangles), a
  2048 picture of coloured squares laid on from above. 515,009 triangles
  kept the scan's UVs, 5 laid on again. In the view the squares lie on the
  part as the picture was laid on; "Mesh in" changes it to grey with what is
  made up in amber, or plain grey. Brightness 60 and contrast −50, typed and
  not yet kept, show at once, lighter and flatter.
- **Two million triangles:** a 100 × 100 mm surface, 1001 × 1001 vertices,
  an 8192 picture. The texture step took 29.2 s; making the view's picture
  (4096 a side, untoned, PNG at zlib level 1) adds 2.2 s of that on an
  8192 picture. The page loaded the STL (100 MB), the marks (2 MB), the
  UVs (48 MB) and the picture in 1.8 s; its script heap 245 to 300 MB with
  the mesh shown. Turned with the mouse: 37 frames a second textured, 30
  plain grey (the pane is the app's own browser; the two the same within
  its noise).
- **Memory:** the view's picture is at most 4096 a side, 64 MB as a texture
  where an 8192 one is 256 MB, and has no mipmaps (the squares laid on
  again sit side by side with no margin, and a smaller copy would mix each
  with its neighbours). The made-up colours are a byte a channel, 18 MB in
  place of 72 on two million triangles. The page's summary no longer shows
  the texture's PNG as a picture of the part: at 8192 a side it decoded
  256 MB for a thumbnail.
- **Turned off:** the texture turned off and the mesh made again, the UVs
  and picture are taken away (404) and "Mesh in" offers grey with what is
  made up in amber, or plain grey.
- Tried in `server/test/textureview.test.js`: the view's picture made
  smaller (two by two to one, their mean), untoned where the file's is
  toned; the worker's view picture the same as the file's at brightness 0;
  the route's UVs the worker's, the picture the view's size, both 404
  before the mesh is made, after the texture is taken away, and for a job
  that is not a cleanup.

<a id="k77"></a>

## K77 · The watched folder, meshed with the engine

**Tried 9 December** in a scratch service with its own data folder, no AI
keys, and the engine from the main checkout (Banana Scan 0.11.2). The
watched folder a temporary folder, the preset Standard (meshes, closed,
Quick), a results folder set.

| Dropped in | Taken after | Run | Kept | Mesh |
| --- | --- | --- | --- | --- |
| A made-up box 40 × 30 × 20 mm, 32,952 points, XYZ | a few seconds | 12.4 s | all, 1 step | 33,864 triangles, closed, no faults |
| Revo's Merge_03 (`pc_merge.ply`, 116,964 points, 2.8 MB) | 6 s | 33.5 s | 116,413 (0.2 % seen twice), 2 steps | 351,488 triangles, closed by its normals, 2,169 mm² (21.8 %) drawn across where not scanned, no faults |
| The box again, written in 6 pieces 3 s apart | 6 s after the last piece | 9.1 s | all 32,952 points | 33,588 triangles, closed |

Each result folder held the cleaned PLY, the mesh's STL (Merge_03's
17.6 MB), the report's JSON and PDF. The watched folder held only the
files put there: nothing moved, renamed or written beside them.

- **A restart.** The service stopped, a new box copied in, started again:
  only the new one was taken (6 s after the start; the engine started for
  it), the three taken before were not. The service stopped in the middle
  of a mesh: after the restart the job reads "The app stopped while this
  job ran. Retry it." and its scan is not taken again.
- **A line of points** (3,000 points 0.02 mm apart along 60 mm): sat in the
  mesh step for 8.6 minutes, its worker busy, until cancelled (the cancel
  ended it at once). No point had a neighbour within the search grid, so
  the median spacing was 0 and the closing grid's cell about 0.000005 mm
  (worked out from the code: 0.000001 mm grown until the bricks fit); the
  time went into the winding number at millions of brick corners. With the
  cell floor alone (the longest side over 20,000, 0.003 mm here) it closed
  in 41 s, a mesh of nothing; refused before closing, the job failed in
  7.5 s: "No mesh made: the points left after cleaning lie along a line
  60.0 mm long, with no surface to make a mesh of".
- **The engine's page killed while Merge_03 was meshed.** Before the fix,
  killed while its points were closed: the job failed 16 s later with the
  engine's words to an agent, its pairing link and token. After: killed
  at the same place, "Page lost during scan_open; pairing again", a new
  page in 1 s, and the mesh made as before (351,488 triangles, closed) in
  58 s in all. Killed after the scan was opened (mending): failed 17 s later,
  "The Banana Scan page was lost during mesh_fill_holes_preview and a new
  one holds nothing of the part"; started again from the list, it ran
  through and was copied.

**Tests:** `server/test/cleanmesh.test.js` (a line, a point, too few points
refused; a box and a flat sheet not), `server/test/closecloud.test.js`
(points along a line get a cell no finer than the line over 20,000),
`server/test/enginepage.test.js` (the text refusal's code read, the page
paired again, the token cut).

<a id="k79"></a>

## K79 · The cleanup ends in a mesh, sent to Scan to CAD

**Built (9 December).** The mesh's part of the cleanup panel ends in
"Download the mesh" and "Send to Scan to CAD"; the mesh steps show in
Simple too; the cleaned points are saved second. The button makes a new
part from the mesh's STL for what Scan to CAD has chosen, starts it, turns
the app to Scan to CAD and shows it. Without a mesh, or with one the points
changed since, it is refused (409) and the button is off.

**Tried in the app** (a scratch service, its own data, no AI model): a
made-up block 40 × 30 × 12 mm on a table with 20 specks, 30,695 points.
Tidy it up left 8,172; Make the mesh gave 20,312 triangles, closed. The
panel showed the download as a button and the send beside it. Sent first
with the app on Scan to CAD, then from Clean a scan: each time the app
turned to Scan to CAD with the new part building, for printing as chosen
there. The first made its STEP, 3MF and STL (the built-in route, no AI
model, so its own verdict "not done"). No errors on the page.

**Tests** (`server/test/cleanmesh.test.js`): refused while the mesh is
stale, refused with none, the STL sent when it is current, the purpose
kept for print and turned to editing for checking.

<a id="w42"></a>

## W42 · Selecting on a mesh of millions of triangles

**Built (23 December).** On the cleanup page a worker reads the mesh and
finds the triangles of a selection (`mesh/meshpick.worker.js`,
`mesh/meshfind.js`); a ray goes through a tree of them
(`mesh/meshtree.js`); the selection is a byte a triangle that the one
mesh's own material looks up, not a second mesh (`mesh/meshselect.js`).
Of a shape seen only, each vertex is put on the picture once rather than
once a corner, and a triangle's corners are looked at only where it is
neither plainly seen nor plainly hidden. Grow, Shrink and Invert go on from
the selection there is.

**The mesh.** Revo Scan's own "Mesh 1129_2" (tx22-3), 4,355,686 triangles:
dropped into a cleanup, its mesh made "as scanned", none of its triangles
changed.

**How the figures were taken.** A headless Chrome of its own (the page
`visible`, 1600 × 1000, the view 918 × 762), an RTX 5070 Ti and a Ryzen 7
5700X3D that other work kept 75 to 80 % busy. The old page and the new one
were run a few minutes apart with the same script: pointer events for the
tools, `performance.now()` from letting go to the frame after the count
shows, `requestAnimationFrame` for the frames.

| On 4,355,686 triangles | Before | After |
|---|---|---|
| Lasso, seen only (2.2 to 3.3 million taken; five of them) | 1.18 to 1.46 s, the page still for all of it | 0.65 to 0.82 s, 144 frames a second |
| Lasso, through (4.1 million taken) | 0.55 s, still | 0.13 s |
| Grow, Shrink, Invert (on 2.2 million) | 1.2, 1.5 and 1.7 s, still | 0.09, 0.09 and 0.06 s |
| Brush, dragged | 3.5 frames a second, 282 ms a move | 144 frames a second, 0.2 ms a move |
| Brush let go | 0.22 s (40 places) | 0.06 s (200 places) |

With the processor full of other work (100 %) the seen-only lasso took 0.8
to 1.3 s after, and up to 5.3 s before; the view kept 140 frames a second
all the same. Right after the mesh comes the first lasso waits for the tree
and the welded corners to be made: 1 to 4 s, by how busy the processor is.
Opened from another cleanup, twice each, the page's longest stop was 0.08
and 0.98 s before, 0.11 and 0.16 s after.

**Delete and Undo.** 1,202,855 triangles deleted: 51 s until the mesh was
back (the engine's opening, checking and writing of it), the page at 143
frames a second meanwhile, its longest stop 125 ms. Undo 46 s, its longest
stop 176 ms. Not measured before.

**The same triangles.** Twelve shapes from three sides on this mesh, seen
only and through, gave byte for byte what the code before gave; so did every
count tried on the 85,732 triangle mesh.

**Tests:** `server/test/meshselect.test.js` (the tree against every triangle
tried, and against three.js for a ray; the search going on from the one
before against one afresh), `server/test/cleantriangles.test.js`.

<a id="points-select"></a>

## Selecting points, one selection going on from the one before

**Built (23 December).** Each Item, Grow, Shrink and Invert on the points
was a worker of its own that read the cloud and worked the whole selection
out again from its first shape. Now one worker holds the cloud
(`cloud/selectsession.js`, `cloud/selectwork.js`) with what the last twelve
selections came to and what every Item needs of the cloud: its pieces, its
usual density (`cloud/selectkept.js`). Grow and Shrink search only the points
along the selection's border (`cloud/growmask.js`). Taking up Item or Piece
has the pieces told apart ahead of the first click. The page asks for one
selection at a time, of those pressed meanwhile only the last
(`public/clean/lastonly.js`).

**How the figures were taken.** The cleanup page in a headless Chrome of its
own (1600 × 1000), from letting go or pressing to the count on the screen;
the code before and after minutes apart with the same script, on a machine
other work kept 57 to 100 % busy (read before and after each run). The clouds: Revo
Scan's 20261118171902, 185,964 points (after: three runs), and tx22-3's "Fused
1129_1", 2,880,632 points, the largest in `testdata/revo`.

| | 185,964, before | after | 2,880,632, before | after |
|---|---|---|---|---|
| Rectangle, the first | 0.37 s | 0.13 to 0.24 s | 1.7 s | 0.37 s |
| Rectangle, the next | 0.35 s | 0.07 to 0.08 s | 1.2 s | 0.53 s |
| Lasso | 0.36 s | 0.09 to 0.21 s | 1.1 s | 0.79 s |
| Grow of a lasso, the first Grow | 0.67 s | 0.19 to 0.52 s | 48 s | 5.2 s |
| Item, its tool taken up 4 s (45 s) before | 3.2 s | 0.58 to 0.76 s | 35 s | 15 s |
| Grow after the Item | 4.7 and 7.2 s | 0.02 to 0.03 s | 59 and 57 s | 0.29 to 0.39 s |
| Shrink | 4.2 s | 0.03 to 0.08 s | 115 s | 0.27 s |
| Invert | 3.0 s | 0.02 s | 152 and 73 s | 0.07 to 0.08 s |
| Grow pressed five times, 60 ms apart | 5.4 s | 0.3 s | not measured | 0.8 s, 3 requests |

**Where it went.** On the 185,964 points, one after another in one process
(97 % busy): reading the cloud 2 ms; its spacing 0.25 s, the search for a
base 0.57 s and the pieces 0.27 s, 1.0 s together; the item cut out of its
piece 0.3 s, 0.2 s of it the usual density. A box over every point took 3
ms, asked of a worker of its own 0.3 s. The answer is 248 kB (800 kB for the
600,000 points the view holds of the large scan), and the page has it on
the screen 10 to 20 ms after it comes (40 to 100 ms for the large one).

**Memory.** 13 bytes a point for the cloud, 12 more for its normals from the
first Item on, about 39 to grow by, 4 for its
pieces and one for each selection kept (twelve at most): 195 MB for the
2,880,632 points, and the cells of the piece clicked last. At most 768 MB:
past that the oldest used is let go, and a cloud larger than that alone is
not held between selections. Let go three minutes after the last selection,
or when a selection is made on another cleanup; read again when a step has
changed the cloud.

**The same points.** At every step above the count was the same before and
after. Selections of eight and more steps in a row (Item, Grow, Grow, Shrink,
a box, an Item, Shrink, Invert) on 20261120153942's 119,274 points gave byte
for byte what the code before gave; on the 185,964 the first five of them.

**The normals (23 December, after).** The view's selection was read without
the cloud's normals, before this and after it, and the step reads them: an
Item, cut where the surface folds, could show and count other points than
Delete took. The Item is right with them (K64 was built and measured with
the scans' own normals). Three clicks on "Fused 1129_1" (2,880,632 points):
the view said 1,215,341, 846,099 and 1,215,341, the step took 1,106,607,
806,447 and 992,232; now both the step's, no point of the 600,000 in the
view otherwise. No difference on the 185,964. An Item takes as long as it did
(9.3, 6.0 and 7.7 s before, 8.4, 6.2 and 5.8 s after, one run each); the
normals are read in about 10 ms and hold 35 MB.

**A long row of Grows (23 December, after).** Each Grow was written round the
one before, and past 40 the service refused the next. A row alike is now one
with its `times` (`public/clean/resized.js`), and 200 different ones may lie
one in another. The step sorts the cloud once for a row, not once for each:
40 Grows of a ball on the 2,880,632 points, as the step takes them, 121 s
before and 7.0 s after; Grow and Shrink in turn, 40 of them, 111 s and 5.9 s;
on the 185,964, 1.4 s and 0.2 s. The same points each time.

**How large a scan may be before it slows (23 December, after).** "Fused
1129_1" (2,880,632 points with normals) laid side by side, in one process, the
machine 60 to 100 % busy, growing by 0.6 mm:

| | 5,761,264 | 11,522,528 | 14,403,160 |
|---|---|---|---|
| A ball | 0.05 s | 0.09 s | 0.08 s |
| Its first Grow | 4.1 s | 8.1 s | 10.3 s |
| The first Item | 92 s | 63 s | 80 s |
| Grow after the Item, three times | 0.16 to 0.17 s | 0.33 to 0.40 s | 2.4 to 3.2 s |
| Held at the end | 343 MB | 654 MB | 726 MB, some let go |

So the 768 MB are met between 11.5 and 14.4 million points here, and past them
every selection takes seconds that took a third of one. What is sorted to grow
by takes 22 bytes a point here and up to 39 by a distance shorter against the
points' spacing: the page counts with 39 and calls a scan large from about 11.5
million points with normals, 13.9 million without. It says so once, beside
"working…"; and on any scan of a million points or more once a selection has
taken 5 s, as a first Item does long before the memory is full.

**Tests:** `server/test/selectkept.test.js` (sixteen steps in a row on three
made-up clouds, with scans and a plane hiding and without, against every
part worked out afresh; the cloud held, read again and let go; clicks made
one).

## The Smooth brush: a whole stroke (23 December)

A stroke was cut at its first 200 places without a word, and each place was a
pass of the engine's smoothing over the whole mesh. A stroke is now one pass,
over the vertices any of its places covers. The machine was 60 to 100 % busy;
one run each.

| Mesh | Stroke | Smoothing, before | after |
|---|---|---|---|
| 296,716 triangles | 6 places | 10.5 s | 0.98 s |
| 296,716 | 200 places | not run: about 350 s at 1.75 s a place | 1.0 s |
| 286,390 | 453 places, painted in the page | cut at 200 | 3.3 s |
| 4,355,686 | 6 places | 148 s | 34.8 s |
| 4,355,686 | 200 places | not run | 56.7 s |

The whole wait is longer, since every step on the mesh is made again and a
texture laid on again: 1 to 2 minutes on the textured mesh, about 3.4 minutes
on the large one. The line under the view says how long the last one took,
from 20 s on. A stroke holds 3,600 places, as the selecting Brush does; past
that the page says that no more is painted.

## Finding marker dots: the load, not a fault (23 December)

Dots took 39 s on the 185,964 points on a busy machine. Again with the profile,
the machine 99 % busy: 51.2 s by the clock, 17.1 s of processor time, so two
thirds of it was waiting for a turn. Of the work, 59 % is the search for raised
discs (a ring fitted at every millimetre of the surface) and 37 % the nearest
neighbours of every point, for the normals and the holes. No single cause
stands out, and nothing was changed. Not measured on a quiet machine.

<a id="k81"></a>

## K81 · Unsure places, one click each (24 December)

Standard on the fused clouds of Revo projects, no mesh, each answer then given
and taken back; the count of points came back to what it was every time.

| Project | Unsure of | Take it away / the other one | Put it back |
|---|---|---|---|
| 87d7cd26 | a piece against the part, 9.5 % | −4,129 points | |
| 63920be9 | a piece apart, kept, 23.8 % | −13,873 | |
| e529f51d | which piece is the part | −71,404 (the large ring kept instead) | |
| | a piece apart, taken, 61.1 % | | +111,765 |
| f3759c9c | a piece apart, taken, 34.6 % | | not offered: "See the step" |
| adf9b15e | which piece is the part | −55,923 | |
| | against, 30.4 % | −89,933 | |
| | against, 83.5 %, 11.1 % and 73.3 % | not offered: "Select it yourself" | |
| cfd87994 | against, 2.5 % and 81.6 % (the stand) | not offered: "Select it yourself" | |

3aed2317 and 49026064 were unsure of nothing. The first rule let the 11.1 % of
adf9b15e be taken with the 83.5 % beside it (278,602 points): the trial looked
only at whether the part was spared. It now looks at all else.

What trying the answers adds to the check of itself, two runs of each, on a
machine in use: nothing to be told from the noise on 87d7cd26, 49026064 and
63920be9 (2.7 to 3.4 s, was 1.7 to 4.0); e529f51d 8.8 and 12.0 s, was 2.5 and
3.0; adf9b15e 11.3 and 12.0 s, was 4.3 and 6.4. An answer plays the steps
again, some 10 s on e529f51d; "Select it yourself" took 19 s on adf9b15e
(664,295 points). In the app the question, the view and the lit piece were
looked at on 87d7cd26, e529f51d and adf9b15e, light and dark, Simple and
Engineer; on 87d7cd26 the answer stood after a reload and after the whole run
again, its mesh made from it.

<a id="k80"></a>

## K80 · One capture lost by chance, and found again (25 December)

The engine at `a37e1fa`, the app at `b6903c9` with the change below. The same
measures as the sections below, whose figures "before" are.

| Revo project | | within T | cover | fit | time |
|---|---|---|---|---|---|
| f3759c9c | raw, 24 December | 83.4 | 68.3 / 81.3 | 56.3 / 67.2 | 29 min |
| | raw, 25 December, its engine frozen on the way | 22.1 | 16.9 / 34.6 | 17.6 / 36.5 | |
| | raw, after | 83.4 | 68.3 / 81.3 | 56.3 / 67.2 | 24 min |
| | hand, before | 29.4 | 33.3 / 66.8 | 31.4 / 62.7 | |
| | hand, after | 87.2 | 93.5 / 99.1 | 93.9 / 99.2 | 9 min |
| 44a8ac6f | raw, before | 50.1 | 64.4 / 79.0 | 57.1 / 70.2 | |
| | raw, after | 57.5 | 71.2 / 82.9 | 61.4 / 71.3 | 34 min |
| fc8168ec | raw, before, its engine lost once | 71.1 | 73.9 / 87.1 | 53.6 / 64.3 | |
| | raw, after | 71.6 | 74.2 / 86.6 | 52.9 / 62.8 | 4 min |
| 3aed2317 | raw, before and after | 48.2 | 50.0 / 62.8 | 35.2 / 45.3 | 5 min |
| e529f51d | raw, before and after | 55.8 | 74.7 / 89.2 | 51.0 / 61.7 | 6 min |
| 34cf221e | raw, before and after | 57.9 | 61.3 / 78.1 | 25.2 / 34.5 | 5 min |
| 72f3b78a | raw, 24 December | 50.0 | 52.1 / 75.5 | 11.5 / 16.5 | |
| | raw, 25 December, its engine frozen on the way | 51.2 | 52.3 / 86.6 | 27.0 / 45.2 | |
| | raw, after: surfaces | 59.6 | 61.3 / 85.9 | 28.7 / 40.3 | 17 min |

The times are of a computer with two other engines at work. The closing of a half
profile told of in the next section was not in this app.

**It was chance, not the code and not the engine's pin.** The code and the engine of
25 December give both parts. The engine's page freezes in some runs while a sketch
is built (STUDIO.md W68); it is started afresh, and the run went on from the project
saved before modelling. The engine then has the middle of the scan elsewhere: at
0.76, −2.90, 12.17 mm in the session the scan was aligned in, at 0, 0, 20.37 in the
same scan opened from its project. A section's axes start at that middle, and an
outline fitted from another start comes out otherwise. f3759c9c's six slabs across Z
fit 0.3 % of the scan in the one and 22.2 % in the other. That is just over the 20 %
under which surfaces were tried, so they were not. The good runs were those that did
not freeze. fc8168ec's half point between two runs was the same, and 72f3b78a's two
figures, where the frozen run was the better one. The commit of
24 December was not run again, nor the pins between: today's gives its figures to
the tenth.

**What was mended.**

- A run of the built-in route cut short before its part is built, by a freeze or by
  the app's stopping, prepares its scan again and models from that. f3759c9c, the app
  stopped while it modelled and the engine frozen once more after: 14.7, 15.3 and
  0.3 % for its levels across X, Y and Z, as in a run that went through.
- Surfaces are tried wherever the best profile fits under 60 % of the scan, for 18
  minutes at most. They have no sizes to change, so they have to win by the more, the
  better the profiles fit: by nothing at 20 %, by 10 points at 60. f3759c9c by hand is
  the case, 26.6 % by its best profile and 86.6 by its surfaces, and 72f3b78a, 48.7
  and 59.4: better by every measure than its part in a run that went through; of the
  frozen run's it has 9 points more cover at 0.1 mm and 5 less fit at 0.25.
- Where one body over the whole scan is to be kept but follows it under 90 %, the scan
  is tried in slabs too, and the better kept: 50.1 % and 57.2 on 44a8ac6f, 76.4 and
  86.6 on f3759c9c by hand.
- A part that 45 % of its sides say is turned, and not the 60 asked, is tried so
  where nothing else fits 60 % of the scan. None of these captures came to it.
- Under 20 %, the four combinations that could still reach it are tried.

**Tried, and taken out:**

- Every run modelling from the saved project, so that all are alike. f3759c9c came to
  82.2 | 67.6 / 80.5 | 57.0 / 68.5, but e529f51d lost its spline, its revolve fitting
  39 % and not 45.9: 38.9 | 64.1 / 77.3 | 53.0 / 63.5.
- Surfaces kept only where they win by 20 points: 72f3b78a stayed at its profiles,
  50.0 | 52.1 / 75.5 | 11.5 / 16.6, in 5 minutes.

**What it costs.** Preparing the scan again, 10 to 60 s, after a freeze alone.
Surfaces tried and not kept: 1.8 min on 3aed2317, 2.5 on 34cf221e. Kept,
12 on 72f3b78a, most of it the export and the checks of a part of surfaces. Slabs beside a whole that closed: 11 min on 44a8ac6f.

**Still by the clock.** An engine call has its time limit (180 s for a surface body's
layouts), the slabs 12 minutes together, and the cones and spheres asked for stop
after some 30 s: a computer slow enough can still give another part. The slabs took
5 to 7 of their 12 minutes here.

**Left.** Neither start is the better for every part: 72f3b78a's profiles fit better from
the opened project (above), e529f51d and f3759c9c from the session. The runs are alike
now, not at their best; a part whose profiles fit little could be modelled from both
and the better kept, at the profiles' time twice. Not built. The STL of a part of surfaces is open, and of 3 to 5.6 million triangles
(f3759c9c, 44a8ac6f, and 72f3b78a's in one body); it was so on 24 December. f3759c9c is
behind its hand's arm now, as that one gained more: "Done when" is no nearer.

**Bench parts,** built-in route, before and after. Eleven of them (plate, bracket, shaft,
flange, link, housing, bolt, block, wedge, corner, hexes): every size, fit, cover
and volume as before, to the figure printed; 11.2 and 11.7 minutes in all, one run
of each. linklug and hexplate were not run.

**Run before a merge:** `node bench/captures.mjs` in `server/`
(`server/bench/README.md`). It holds these captures, raw, against the figures "after".

## K80 · An open half profile closed otherwise (25 December)

The engine at `365280f`, the app at `a64d5bf` before and with the closing below
(`turnedclose.js`) after. The same measures and arms as the sections below. The
runs before gave those sections' figures again to the tenth.

| Revo project | | within T | cover | fit | raw against hand |
|---|---|---|---|---|---|
| 3aed2317 | raw, before | 48.2 | 50.0 / 62.8 | 35.2 / 45.3 | |
| | raw, after | 48.2 | 50.0 / 62.8 | 35.2 / 45.3 | cover 1.1 and **8.5 worse**, fit better |
| | hand, before | 51.1 | 50.0 / 70.7 | 27.4 / 39.6 | |
| | hand, after | 52.2 | 51.1 / 71.3 | 28.5 / 41.1 | |
| e529f51d | raw, before | 55.8 | 74.7 / 89.2 | 51.0 / 61.7 | |
| | raw, after | 55.4 | 74.6 / 89.1 | 56.5 / 68.5 | cover 0.5 worse and 0.2 better, fit 0.7 and 0.5 worse |
| | hand, before | 77.2 | 75.1 / 88.9 | 57.2 / 69.0 | |
| | hand, after | 77.2 | 75.1 / 88.9 | 57.2 / 69.0 | |
| fc8168ec | raw, before | 71.1 | 73.9 / 87.1 | 53.6 / 64.3 | |
| | raw, after | 71.6 | 74.2 / 86.6 | 52.9 / 62.8 | no worse |
| | hand, before and after | 66.9 | 69.0 / 84.6 | 49.5 / 61.5 | |
| 72f3b78a | raw | 51.2 | 52.3 / 86.6 | 27.0 / 45.2 | no worse; not turned |
| | hand | 47.6 | 51.8 / 73.3 | 7.7 / 10.8 | |
| f3759c9c | raw, before and after | 22.1 | 16.9 / 34.6 | 17.6 / 36.5 | **worse** in all; not turned, see below |
| | hand | 29.4 | 33.3 / 66.8 | 31.4 / 62.7 | |
| 34cf221e | raw | 57.9 | 61.3 / 78.1 | 25.2 / 34.5 | as before: not turned |
| 44a8ac6f | raw | – | 64.4 / 79.0 | 57.1 / 70.2 | as before: not turned |

**What was mended.** The route closes a half profile the scan left open by
carrying its end on along its line to the scan's bounds. On e529f51d's raw arm
that end was a wall seen for about a millimetre, carried on for 25. Now, where an
end would be carried on further than its piece was seen, or a chain of some size
is left out, the other closings are drawn too: straight across to the axis, or
through the chains left out. The scan's points say first which are ruled out (the
part has to lie behind them and the air before them); of the others the one that
makes up the least surface is taken, and only where it makes up less than 0.8 of
what the first did. A profile the first way cannot close is left open, as before,
and the route reads it again finer. The log says which and how much. e529f51d's raw
arm makes up 1,306 mm² instead of 2,229, and its fit went from 6.2 and 7.3 points
behind the hand's to 0.7 and 0.5. On 3aed2317 the core seen inside its sleeve is
now part of the profile in the hand's arm; in the raw arm nothing is closed otherwise.

**It touches nothing else.** On fc8168ec, turned too, the closing is the old one on
every one of its sections in both arms; the raw arm's before-run lost its engine
once and went on from its save, which is all the difference there. A first version
also closed what the old way left open, by a floor drawn across to the axis. It
raised 3aed2317's raw arm by up to 2.6 points and lowered fc8168ec's, a ring, by up
to 4.6 in fit (49.0 / 60.5): not kept. The reference flange, shaft and bolt come
out the same to the byte.

**How much is chance.** The same parts measured with six other samples of 20,000
points: fit moves by some 0.7 points, cover by some 0.4. e529f51d's raw arm after,
at the mean: cover 74.7 / 88.9, fit 56.9 / 69.0; the hand's 75.1 / 88.9 and
56.8 / 69.1. So its fit is level; its cover at 0.1 mm is still about half a point
behind.

**f3759c9c is worse from its raw capture now, and was before this change.** The
sections below have it at 83.4 within T. On today's app it comes out at 22.1,
cover 16.9 / 34.6, fit 17.6 / 36.5, the same to the tenth with the closing above
and without it; by hand at 29.4, 33.3 / 66.8 and 31.4 / 62.7. It is not turned.
The 83 % were the scan's own surfaces, which the route tries only where the best
profile fits under 20 %: it fitted 15.3 % in the run that gave them and fits
22.2 % now, as it did in the second pass of 24 December told below. What moved it
was not looked for. Trying the surfaces under 60 % was tried on 24 December for two
other projects and not kept.

**44a8ac6f: where the hand's arm covers and the raw one does not.** The scanner
never saw 3,136 of the hand's mesh's 19,362 mm² (16 %): the two open ends of the
grip, which the scanner's program closed with domes of its own, 2,124 and 968 mm²,
7.6 and 2.4 mm off flat at the median. Where the raw scan has points, the raw arm
covers 76 / 92 % of the mesh and the hand's 73 / 91; over the domes 5 / 11 %. So
no part of the scan is lost by the route, and the cover it is short of is of the
domes. What is the route's is the fit: a quarter of the raw arm's surface lies
over those two openings, folded on itself, where the engine's freeform body closes
them flat across. Their rims are ragged, 629, 480 and 320 mm round openings 52,
77 and 40 mm wide, and come by one point up to 46 times.

**Tried for it, and not kept:**

| | within T, surfaces | cover | fit | |
|---|---|---|---|---|
| as it is | 50.1 | 64.4 / 79.0 | 57.1 / 70.2 | 98 faces |
| the rims' teeth taken off and the rims laid smooth (287, 276 and 164 mm round) | 54.4 | 62.0 / 78.3 | 54.6 / 68.2 | 90 faces, still folded over the openings, one fin out of the side |
| the openings filled in the mesh first, the rims as they are | – | – | – | the engine closes none of the three: "the rim crossing itself" |
| the same, the rims' corners mended first (`mesh_repair`) | – | – | – | none of the three |
| the same, the rims laid smooth first | – | – | – | one of the three |
| the cleanup's own closed mesh in place of the open one | – | – | – | no surfaces come out closed; the part falls back to a profile at 9 % |

It wants a patch from the engine that spans a wide rim that is not flat, in
`reverse.freeform.body` or `mesh.fill_holes`.

**3aed2317: the turned profile read at other angles wherever the part fits under
60 %** (not kept). The trial below again, now with the closing in its first
version. Raw: cover 47.2 / 69.1, fit 26.2 / 39.3, within T 46.5: 6 points better
in cover at 0.25 mm, worse in the four others. By hand it changed nothing.

**"Done when" is not met, and the setting stays off.** Left are 3aed2317's cover at
0.25 mm, which says nothing of the cleaning (the section below), e529f51d's
half point, 44a8ac6f, and f3759c9c again.

**What the measure asks on 44a8ac6f.** The hand-cleaned scan it measures by is a
mesh its program closed. Where nothing was scanned, the raw arm is asked to come
within 0.25 mm of a dome made up by another program; a part true to the scan
cannot, and one that did would be so by luck. The very mesh the raw arm is
modelled from, which is the scan, covers 84.8 % of the hand's mesh at 0.25 mm; the
hand's part covers 89.1. A part that met the scan everywhere would still be behind.
Measured where the raw scan has points alone, the raw arm covers more than the
hand's (76 / 92 against 73 / 91) and fits 2 to 5 points less. The measure is left
as it is: whether made-up surface is to count is the owner's to say.

## K80 · Run again, with splines read (24 December, evening)

The engine at `7300ac9`, the app at `a88012c` (a splined shaft's teeth read
since, W91); 34cf221e and 44a8ac6f with what follows here built. Otherwise as
the section below: the same measures, the same arms.

| Revo project | | within T | cover | fit | raw against hand |
|---|---|---|---|---|---|
| 3aed2317 | raw | 48.2 | 50.0 / 62.8 | 35.2 / 45.3 | cover at 0.25 mm **7.9 worse**, fit better |
| | hand | 51.1 | 50.0 / 70.7 | 27.4 / 39.6 | |
| e529f51d | raw | 55.8 | 74.7 / 89.2 | 51.0 / 61.7 | cover level (0.4 worse, 0.3 better), fit **6.2 and 7.3 worse** |
| | hand | 77.2 | 75.1 / 88.9 | 57.2 / 69.0 | |
| 34cf221e | raw | 57.9 | 61.3 / 78.1 | 25.2 / 34.4 | better; read as raw now |
| | hand | 4.6 | 5.3 / 13.4 | 0.1 / 0.5 | |
| 44a8ac6f | raw | – | 64.4 / 79.0 | 57.1 / 70.2 | cover **6.6 and 10.1 worse**, fit **15.8 and 20.7 worse**; read as raw now |
| | hand | 53.0 | 71.0 / 89.1 | 72.9 / 90.9 | |

34cf221e and 44a8ac6f are read as raw captures since: their clouds say in the
file that the scanner's program wrote them, and the check of the scan finds
only small pieces to take off (994 of 625,371 points on 44a8ac6f). It moved
neither by more than about a point from the light cleaning's figures below.

**K80's "Done when" is still not met,** and the setting stays off: 3aed2317,
e529f51d and 44a8ac6f are behind the hand's in some of it. 72f3b78a, fc8168ec
and f3759c9c were not run again.

**Where the raw scan has points at all,** the arms are closer. The hand's mesh
is closed over places the scanner never saw: 16 % of 44a8ac6f's has no raw point
within 0.25 mm, 1.7 % or less of the others'. Cover of the rest of it alone, and
fit of the part's surface within 1 mm of a raw point alone:

| | raw: cover | fit | hand: cover | fit |
|---|---|---|---|---|
| 3aed2317 | 50.5 / 63.1 | 60.3 / 77.5 | 50.2 / 70.9 | 51.7 / 74.8 |
| e529f51d | 75.0 / 89.5 | 69.6 / 84.3 | 75.5 / 89.2 | 69.6 / 84.0 |
| 34cf221e | 62.1 / 79.0 | 32.3 / 44.2 | 5.4 / 13.5 | 7.5 / 22.7 |
| 44a8ac6f | 75.8 / 92.0 | 72.0 / 87.8 | 73.2 / 91.0 | 74.2 / 92.4 |

So e529f51d is level there, and 44a8ac6f covers more and fits 2 to 5 points
less. This is not the measure "Done when" asks for.

**None of it is points the cleaning took.** The mesh the raw arm is modelled from covers
97.7 / 99.1 % of the hand's on 3aed2317, 99.0 / 99.5 % on e529f51d, and
83.7 / 84.8 % on 44a8ac6f, nearly all the rest never scanned.

**e529f51d's lost fit is a wall neither scan shows.** The raw arm's half
profile, closed along a side not scanned, makes an inner wall 9.7 to 11.4 mm
from the axis. It is 15 % of the part's surface and 3 mm or more from anything
in the hand's mesh or in its own; the hand's arm closes inside with 6 %. It
comes of where the route closes an open profile, not of the cleaning.

**3aed2317 is no part the route has a form for.** It is turned about one axis
only over some two thirds of its sides, and half its profile revolved fits half
the scan in either arm. What it covers then hangs on small things: 20 mm² more
left open in the raw arm's mesh (0.5 % of it) took it from 50.0 / 62.8 and
35.2 / 45.3 to 46.1 / 65.8 and 28.0 / 41.7 (K48's first way, not kept for a
mesh made open). A difference of a few points between its arms says nothing of
the cleaning.

**Tried for it, and taken out again,** as neither helped:

- The profile read at up to six angles round the axis, not at the best seen
  alone. 3aed2317, raw: 165° kept at 48.0 %, the others 38.1 to 47.4 %; by
  hand: 150° kept at 51.6 %, the others 0.3 to 47.1 %. e529f51d's raw arm came
  out the same.
- The scan's own surfaces tried wherever the profiles fit under 60 % of the
  scan, not under 20 % alone. On 3aed2317 they did not close in either arm (35
  holes through the raw one), after 3 minutes and 1½. On e529f51d's raw arm they
  closed in 78 faces and fitted 36.2 %, against 43.3 % for its profiles (that mesh
  too with K48's first way, 155 mm² less of it).

**The first real stall since a comparison is left out after one** (`stallsIn`).
44a8ac6f's raw arm, 98 freeform faces, 3.25 million triangles as an STL: the
last check's `reverse_body_compare_in_deviation` said nothing for 13 min 19 s,
from 22:13:58. The page was closed, the engine started afresh and the run picked
up from the part as built, which took 6 min 17 s to build again. At the same
check the log says "the engine did not come to the end of comparing the scan
with the part earlier in this run; left out", and it went on. The bench's 40
minutes ended a minute later, before the report: the raw arm's figures are of
the STL it had exported, by the bench's own measure, and it has no "within T".
The hand's arm, 0.4 million triangles, did not stall. The bench's bolt stood still for 7 min 50 s
after its deviation map, and came through by itself, nothing left out.

## K80 · One press from a capture to the STEP (24 December)

`server/bench/onepress.mjs`: each scan built by the built-in route from its raw
cloud (raw) and from the copy cleaned by hand (hand). Shares in %, T 0.1 mm.
Cover is the share of the hand's mesh within 0.1 and 0.25 mm of the part, fit
the share of the part within them of that mesh: both against the one mesh, so
the arms compare by them. "Within T" is the app's own review of the scan it
modelled, counted by readings on that scan's own mesh, and does not compare
between two meshes of another fineness (e529f51d: 24,245 readings raw, 181,673
by hand).

| Revo project | | within T | cover | fit | raw against hand |
|---|---|---|---|---|---|
| 3aed2317 | raw | 48.2 | 50.0 / 62.8 | 35.2 / 45.3 | cover at 0.25 mm **7.9 worse**, fit better |
| | hand | 51.1 | 50.0 / 70.7 | 27.4 / 39.6 | |
| 72f3b78a | raw | 50.0 | 52.1 / 75.5 | 11.5 / 16.5 | no worse |
| | hand | 47.6 | 51.8 / 73.3 | 7.7 / 10.8 | |
| e529f51d | raw | 49.4 | 73.6 / 88.1 | 57.1 / 68.5 | cover **1.2 and 0.7 worse**, fit level |
| | hand | 76.7 | 74.8 / 88.8 | 56.6 / 68.6 | |
| f3759c9c | raw | 83.4 | 68.3 / 81.3 | 56.3 / 67.2 | better, run again; see below |
| | hand | 28.0 | 31.1 / 63.8 | 29.5 / 59.6 | |
| fc8168ec | raw | 72.8 | 75.4 / 88.7 | 51.4 / 61.5 | no worse |
| | hand | 69.9 | 72.3 / 87.9 | 47.9 / 59.3 | |
| 34cf221e | raw | 58.5 | 60.7 / 79.3 | 24.4 / 34.2 | better; not read as raw: the light cleaning |
| | hand | 4.6 | 5.3 / 13.4 | 0.1 / 0.4 | |
| 44a8ac6f | raw | 49.2 | 63.2 / 77.8 | 57.1 / 70.4 | **worse**; not read as raw: the light cleaning |
| | hand | 53.0 | 71.0 / 89.1 | 72.9 / 90.9 | |

Both arms of 34cf221e and the raw one of 44a8ac6f are of the night before, not
run again: the first gave way to others at the engine, the second takes 22
minutes, and no part's reading changed there since.

**K80's "Done when" is not met.** Of the five projects read as raw captures
three are no worse from the raw capture in cover and fit, two are worse in some
of it: e529f51d by about a point, 3aed2317 at 0.25 mm.

**f3759c9c came out one way or another by chance, in its first runs.** The
night before, its raw arm gave 83.4 within T, cover 68.3 / 81.3, fit 56.3 / 67.2. The route takes the
scan's own surfaces only where its best profile fits under 20 % of the scan.
Now the first pass had 15.3 %, kept the surfaces, at 83 %, and had written its
files; but one call of the last check (`reverse_body_compare_in_deviation`) said
nothing for 666 s, and the engine's page was closed, "though it may be at work".
The pass made again on a fresh engine had 22.2 % for the same levels (0.3 % at
first), so the surfaces were not tried, and the worse part took the good one's
place. The run was made with the compiler tier off (below), which makes the
engine slower and may be why it ran past that time. The hand's, 21.2 %, fell on
the same side of the limit. Not the cleaning.

**f3759c9c run again** (24 December, 10:57 to 13:00, both arms, the engine at
`e9fc3e7`, the compiler tier on). First on dev at `54db89f`, which saves a
built-in part once built: the 83 % was kept, but the comparison held the page
past 11 minutes again (672 s, then 666 s with the compiler tier off), and after
each the part was built, reviewed and exported anew to come to it again. It was
stopped after the second; the fourth would have ended the run without its part.
Since then a comparison that held the page is not made again in the same run
(`afresh.js` stallsIn). Then with that, the figures in the table: the raw arm in
29 minutes, to the tenth those of the night before. The change was not called on:
the engine's own limit of 600 s ended the comparison before the watch did, and
the part went on without its colours. What makes it the one or the other was not
measured; the computer was full of other work both times. That a stall costs the
colours alone is so far shown by a test with a stand-in engine, not by the engine.

The raw arm is ahead by the route's limit, not by its mesh: its best profile
fits 15.3 %, so the surfaces were tried; the hand's fits 23.8 %, over the 20 %,
so they were not.

Made-up scenes, the share of the part within 0.25 mm of the true shape. The
foot is the table's last ring round it, left on the part before:

| Scene | raw, before the foot | raw, after | hand |
|---|---|---|---|
| plate on a table | 62.0 | 100 | 100 |
| bracket on a turntable | 74.6 | 99.9 | 45.0 |
| boss on a table | 69.5 | 100 | 100 |
| plate among marker blocks | 100 | 100 | 100 |

**The engine's page froze** in Chrome 159 (STUDIO.md W68) in both arms of the
bracket scene, three runs of three, with and without the turned part's change,
and in the raw arm of the marker blocks: those runs failed. With
`SCANLOCAL_ENGINE_TURBOFAN=off` none froze since; the marker blocks' hand arm
gave the same figures with and without it. Every run from f3759c9c's raw arm on
was made with it, both sides of every before and after but 3aed2317's: its raw
arm after the change was run without.

**Why 3aed2317 failed.** Not the cleaning: its mesh covers 97.7 % of the hand's
within 0.1 mm and 98.1 % of it lies on the hand's. Nor the alignment: each mesh
asked at its own best axis, 64.9 % of the hand's side normals pass through it
and 52.5 % of the raw's, and 2° of tilt costs either 1.5 points. It is how
rough the normals are. On the wall 16 to 18 mm from the axis they stand 1.0°
off (median) by hand and 1.9° raw, and the test allows some 3° there: 83 % and
61 % of them pass. Averaged with their like within 2 % of the part's width:

| Averaged within | hand | raw |
|---|---|---|
| as read | 64.9 | 52.5 |
| 0.4 mm | 68.4 | 61.5 |
| 0.8 mm (what the app takes here) | 71.2 | 67.9 |
| 1.2 mm | 71.9 | 69.2 |
| 2.4 mm | 71.3 | 69.0 |

The 60 % asked is as it was, and the normals are averaged only where no axis
was found by them as read, so a part found before is built as before. Asked at
each scan's own best direction, more than the route does: of 49 other meshes
(13 reference and own scans, 36 Revo projects) none newly crosses the 60 %.
The nearest is adf9b15e, 52 to 56 %, then d1b247ea and 80832d13, 45 to 48 %,
and the reference bolt, 37 to 45 %. The reference shaft and the fridge bracket,
point clouds, were not asked. Of 44 Revo clouds cleaned as the one press does,
only 3aed2317's own newly crosses it (59 to 65 %).

**The route run, before and after.** 3aed2317's raw cloud, the same code but
for that change; cover is the share of the hand's mesh within 0.1 and 0.25 mm
of the part, fit the share of the part within them of that mesh:

| | within T | cover | fit |
|---|---|---|---|
| raw, before | 2.1 | 2.3 / 5.3 | 3.0 / 7.2 |
| raw, after | 48.2 | 50.0 / 62.8 | 35.2 / 45.3 |
| hand, after (as before) | 51.1 | 50.0 / 70.7 | 27.4 / 39.6 |

The sides' normals averaged over 0.79 mm, 67 % ran through one axis, and half
the profile revolved was kept. It is level with the hand's within 0.1 mm of
cover, ahead of it in fit, and behind it within T and at 0.25 mm of cover.

**The reference bench, before and after** (`server/bench/run.mjs`, the built-in
route, the light cleaning off): flange, shaft, bolt, plate, bracket, link,
housing, block, wedge, corner, the fulcrum, the M12 charger and the fridge
bracket. All thirteen came out the same, the STL to the byte. The bracket scene
gave the same figures before and after too. Only 3aed2317's raw capture is read
by the averaged normals.

**In the running app** (the bracket on a turntable, its clamp the one place in
doubt; the page worked by hand). The part waited; "Open the cleanup" asked the
one place; "Put it back" sent the part on by itself, its mesh made again by the
part's run, and it was built with the block (96.5 %). Opened again from the
part, the block left out after all, nothing was sent by itself; "Make the mesh
again", then "Build the part again" built the same part without it (98.4 %),
the one before kept as version 1. The cleanup's own page goes on showing its
old mesh after the last answer, and says it is out of date.

**Which scans read as a raw capture.** 28 ordinary scans of the test data asked
again, clouds and meshes: none does (before, four meshes did, by marker
blocks).

## 14. A scan of millions of triangles in Studio (PARITY.md X1, 24 December 2026)

The Revo mesh of 4.36 million triangles (`b33f7c38`), and a made-up block of
10.04 million (a rounded box of 120 × 80 × 50 mm with a little noise), each a
scan to be modelled by hand with `pipeline.maxTriangles` raised to 20 million,
so that nothing was thinned. Studio in headless Chrome at 1200 × 850, drawn by
an RTX 5070 Ti; the app and the engine (pin `01878ee`) on the same computer.

| | 4.36 million | 10.04 million | asked |
|---|---|---|---|
| Preparing the scan, once | 106 s | 183 s | |
| Studio opens | 11.1 and 11.9 s | 19.6 s | under 20 s |
| The triangles read and drawn (first look at Regions) | 2.7 s | 2.3 s | |
| Turning, the points; the triangles | 144; 144 frames a second | 144; 144 | 30 |
| Which triangle the pointer is on | 0.2 ms | 0.6 ms | |
| Flood at 5°, first; again | 0.11; 0.06 s (0.9 million taken) | 6.3; 0.6 s (9.5 million taken) | |
| A plane fitted at a click | 0.35 to 0.79 s | 2.5 and 2.8 s | under 2 s |
| A plane fitted to that selection | 4.2 and 5.2 s | 10.9 s | |
| A fitted surface in a box of 20 mm | 0.04 s | 0.03 s | |
| A cut of the triangles | 0.04 to 0.05 s | 0.10 to 0.11 s | |
| Cut into regions | 2.2 and 2.4 s (183) | 5.1 s (60) | |
| An extrude, built and measured | 15.1 s | 34.8 s | |
| Memory: the engine's browser, most | 2.9 GB | 4.5 GB | |
| Memory: Studio's page, most | 2.7 GB | 3.8 GB | |

So the 4.36 million meet what X1 asks for, and the 10 million work whole
rather than being refused. What is slow: a change is measured against every
point (15 and 35 s after each), a fit to a selection of about a million
triangles sends them all to the engine, and a click's plane takes over 2 s on
10 million. The cylinder asked for at a flat place was refused in 0.4 s and in
11.8 s. Not measured: a mesh over 10 million, a card other than this one, the
processor drawing, and a computer with less memory.

### What was mended, the same day

The same meshes, script and computer, other work running beside it before and
after. "Before" is the code of the table above, run again that afternoon.

| | 4.36 million, before | 4.36 million, after | 10.04 million, after |
|---|---|---|---|
| Studio opens | 14.2 and 12.8 s | 10.9 and 10.2 s | 19.8 s |
| A first sketch | 2.2 and 2.5 s | 0.18 s | 0.26 s |
| An extrude, built and measured | 18.7 and 18.1 s | 1.3 s; 10.4 s within 13 s of opening | 9.5 s |
| A second sketch; a second extrude | 14.8 and 16.0; 17.6 s | 1.0 and 1.1; 1.2 and 1.3 s | 1.2; 1.5 s |
| Undo; redo | 8.4 and 15.7; 16.6 and 17.5 s | 1.0; 1.1 s | 2.3; 3.3 s |
| A plane fitted to a selection, first; again | 4.2 and 5.2 s (0.9 million) | 1.1; 0.2 s (0.9 million) | 3.7; 0.7 s (9.5 million) |
| A plane fitted at a click | 0.35 to 0.79 s | 0.80; 0.26 s | 1.5; 2.0 s |

The part here is a small disc in the middle of the scan. A part as large as
the scan takes longer to measure: on a made-up block of 4.36 million with a
box its own size the measure alone was 14.2 to 14.8 s and is 3.9 s.

What it was:

- After each change the engine was asked for the worst patches and the far
  places too, which Studio's foot line does not show. It is now asked for the
  counts alone, and the far ones are the points it did not read.
- The project was saved after each change, 8 to 14 s in which the engine does
  nothing else, so the next change waited. Where a save takes over a second it
  now waits for a pause of twice its length, two minutes of changes at most.
  An engine that stops can so lose up to those two minutes; on a small scan
  every change is saved as before.
- A first sketch waited for a solid that nothing made.
- The engine's numbers of the points selected were looked up by words; they
  are looked up by numbers (8.2 to 0.5 s for a whole mesh of 4.36 million).

What is the engine's own, and only it can mend: loading the scan (8.4 s of the
10 to 11 s on 4.36 million), handing it to the kernel, which the first solid
after opening waits for (some 9 s), sorting every distance of a comparison
though no patch is asked for, packing the whole scan into each save, and
looking 4 to 11 s for a cylinder on a flat place before it refuses.

The share "within the tolerance" was wrong where the part's tolerance is not
0.1 mm: the engine counts it at the comparison's `range`, which was not
given and is then 0.1 mm. Studio gives it now.
