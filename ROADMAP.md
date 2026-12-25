<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: the road after 0.10.0

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 22 November 2026, after 0.10.0. What to build next so the app makes
more of the part by itself, stays easy for someone who only wants a STEP, and
goes as deep as an engineer wants: against the scan-to-CAD programs people buy,
against your own scan2stl, and against what users of these programs keep asking
for. Phases 1 to 3 are built, and of phase 4 all but D10
(24 December); each item says what it left.

**What it rests on.** The app as of 0.10.0 (`FEATURES.md`), `PLAN.md`'s open
items, Banana Scan's tools as pinned (`engine.json`), scan2stl's README and TODO
(read, not changed), and published feature pages for Geomagic Design X,
QuickSurface and Revo Design (sources at the end). The search for forum
threads on what users want (Reddit and the like) found almost none, so section
E leans on vendor and reseller pages and on what reviews say about them, not
on a survey of users: read it as likely, not measured.

**How each item is marked.**
- Level: **Simple** (shown to everyone, no setup), **Engineer** (Engineer
  level or a menu), **Both**, or **Agent** (the MCP tools and the command line).
- Size: **S** a day or less, **M** a few days, **L** a week or more, **Engine**
  needs a Banana Scan pull request first (you merge those).
- Priority: **P1** next, **P2** soon, **P3** when convenient.

The rule for every item: Simple gets the result with no new question, or one
question with a sensible default; the controls behind it are in Engineer, the
agent tools and the command line. Nothing is taken out of Engineer.

---

## A. The app making the part by itself

- **A1 · Regions · Both · M · P1.** Segment the scan into planes, cylinders,
  cones, spheres and freeform, as Design X's automatic regions and QuickSurface's
  primitive extraction do. Show them coloured in the 3D view (Engineer: a Regions
  tool; Simple: nothing new). The built-in route and the AI model's brief use
  them: a cylinder region is a hole or a boss with its axis and size, a plane
  region a face to sketch on or to drill into. Banana Scan's `scan_segment`
  already finds curved runs; it needs the planes and the classes. Click a
  region in Engineer → "Make a feature here" (hole, boss, plane cut).
  **Done (22 November):** each run reads the scan's flat and round faces
  (regions.js, `scan_segment`; a round run's axis worked out from its strips,
  two runs of one hole merged), keeps them as regions.json and lists them in
  the AI model's brief; the 3D view's Faces tool colours each scan point by
  its face. The bench plate: 96 % of its points on a face. Cones and
  spheres are classes of their own since 24 November. "Make a feature here" since 25
  November (facefeature.js): holes, bosses, cuts, cones, spheres and a sketch.
  A freeform surface is one face of its own since 26 November, told by its
  strips: the domed cover's two take 8,400 points, and 96.5 % of that scan lies
  on a face. Make a feature here for a freeform surface since 27 November
  ("Cut the part to this surface"): the engine fits a surface through the
  scan's points on it, strays left out, and the part is cut to it within its
  outline, the largest piece kept. On a plain block over the domed cover's
  scan the cut is made; on the cover's own finished model (rounds,
  ribs, a fitted dome) the engine gives up at its 5-minute build limit and the
  part is left as it was. **Faster since 27 November:** the surface thickened
  outward into a slab, trimmed to a prism round its region and cut from the
  part, not a split of the part: 10 to 15 s on the cover's finished model at
  the same fit. Round faces the segmenting cuts into flat strips side by side
  (a bend, a small round, a hole's wall) are one round face since 27
  November (regions.js facetedRounds).
- **A2 · Patterns and mirror as features · Both · M · P1.** 0.10.0 names hole
  patterns in the report; build them as one hole and a pattern feature, its
  count and pitch as parameters (Revo Design Pro, Design X). The same for a
  mirror: find the part's symmetry plane (the engine has `align_symmetry`),
  build half, mirror it, and say so. Fewer features, numbers that mean
  something ("6 holes on a Ø80 circle"). **Patterns done (22 November):**
  sketch circles and drilled holes in a pattern become one hole, a pattern
  feature and a cut, the count and spacing parameters (details.js
  holePatternFeatures); the CAD scripts draw the copies as circles. The
  plate's grid and the flange's bolt circle are built so at the same fit.
  **Mirroring done (23 November):** the finished part cut at its X, Y or Z
  middle plane and one half mirrored back, kept where it fits as well
  (mirror.js); not about an axis whose end the scan did not see, nor through
  a round face's axis. The block and the housing mirror; the rest stay
  whole. The CAD scripts cut and mirror
  it too since 25 November. **Drawn as half since 27 November:** each sketch
  the mirror plane stands square to is cut at the plane and closed along it,
  the regions its extrudes take moved onto the kept side, so its sizes are one
  side's (mirror.js halveSketches); each kept only where the part fits as
  well. The block: two of its three level sketches halves at the same 92.7 %;
  the third, its pocket across the plane, fits worse as half and stays whole.
  A circle or an arc across the plane is cut to its arc on the kept side, and
  the mirror runs through a bore's axis (not a boss's) since 27 November: the
  bench plate halves through its bore at 99.4 %, 8 of 8 sizes. **Splines, and
  an arc that crosses twice, 24 December.** A spline across the plane is cut
  there (splinecut.js): its own curve, worked out as the engine draws it, taken
  on the kept side through as many points as hold it within 0.01 mm, its
  direction at the cut kept. An arc that crosses twice, its middle past the
  plane, leaves two, about one middle and of one size. Tried in the engine on
  three drawn sketches, not on a scan: a cam of one closed spline halves to 50.00 % of its
  volume; a lever with a spline over the plane comes to its whole again within
  0.005 %, its two halves added up; a slot with such an arc, whose far side
  alone was built, within 0.012 % with the near one worked out. No bench part
  has either.
  **A broken part made whole by its mirror (26 November)** on the built-in route
  (mirror.js wholeByMirror): across a plane through a bore or boss, or the
  scan's symmetry plane, kept where it matches the scan of the broken side up
  to the break. The bench link: 6 of 6 sizes, its volume within 0.8 %.
- **A3 · Draft on walls · Both · M · P2.** The built-in route drafts pocket
  walls (0.8.1); do the same for outer walls of cast and moulded parts with
  Banana Scan's `draft` feature, its angle read off the scan. **Done (23
  November):** walls matched to the scan's leaning patches (scan.draft),
  grouped by their lean, drafted about the level the profile was cut at,
  wall by wall where they won't all lean together (walldraft.js). The
  housing goes from 51 % to 64 %, and to 74 % drafted in one piece (24
  November, pickDrafted). **The inside done (25 November):** a cover with one
  wall all round is its outside hollowed, with its ribs (moulded.js): the
  housing 99.3 %. Round walls, bosses, leaning ribs and rounds at their feet
  since the same day, and parts of several hollow boxes (mouldedboxes.js: the
  fridge bracket 84.7 %, its angles not yet better). A boss that leans is
  drafted since 27 November (a made cover's 1.5° bosses within 0.004 mm).
  **The inside's own rounds and a slabbed part's walls, 24 December.** The
  edges a hollow leaves sharp inside are read off the scan and rounded there
  (moulded.js): on a made cap with a sharp outside, the gap across its inside
  corners comes out 0.001 mm off where it was 1.03. A part made in slabs has
  each slab drafted by itself before they are joined, about the level its
  outline was cut at, each of its pieces apart (walldraft.js draftSlabs): a made
  plate with two towers, its walls at 2.5°, goes from 64.8 to 100 % within
  ±0.1 mm, all eight sizes. Both on made parts only, not on a real casting.
  **Small rounds on the outside, 25 December** (leaningsolid.js). A solid part
  whose walls lean is built outline by outline: each cut where its walls run
  straight, clear of the rounds above and below, its corners drawn sharp, stood
  up over its own height, drafted, and its edges rounded last. The lean is read
  off where the scan's points lie, not off their normals, which 0.05 mm of noise
  bends from 2° to 1.4°. A hollow whose outside rounds are smaller than its wall
  is hollowed first and rounded after, and what stands on its roof is built the
  same way. On 29 scans of made boxes, caps, covers and an L with a boss and a
  hollow, rounds of 0.5, 1 and 2 mm, noise of 0.02 and 0.05 mm: every size right,
  the outline within 0.021 mm, the draft within 0.01°, 98.4 to 100 % of the
  model's surface on the true one. The cap with rounds of R1 goes from 93.2 to
  100 % of the scan within ±0.1 mm. Left: at 0.05 mm of noise a round of 0.5 mm
  is mostly not read and its edge stays sharp; one cover at that noise came out
  as a solid with a hollow, its wall then no number of its own; no real casting
  tried whose true sizes are known, and the scan of the real freeform cap stays
  beyond the route (2.4 %, as before). **Tried a second time, 25 December:** on
  some 30 more made parts (askew, pulled along X, stepped, round, ribbed,
  lettered, with holes, walls at 0, 0.2, 0.5 and 2°, 24 to 480 mm, in inches).
  It has two minutes of its own and is let go after, or sooner where it cannot
  win: 0.2 to 4.3 s on the parts it is not for, 12 s on a large real scan, 22 s
  at the most, on a real bracket of two hollow boxes, whose base comes out in
  five pieces and is let go there. It is kept unweighed only from 97 % and with
  nothing missed that the scan has (a bevel, a letter); else it is held against
  the best other profile, that drafted, rounded and drilled. A part that reads
  as turned is revolved first, and stays a revolve unless this fits 5 points
  better or has something the revolve lacks: a plain disc, a stepped shaft, a
  bolt and two of Revo's turned captures stay revolves, a disc with a boss off
  its middle is moulded (99.9 against 88 %). What is cut into a side, a notch, a
  corner or an end stepped down, is cut from the whole outline (sidenotch.js),
  and a hollow that goes on over the ribs between smaller ones shares its walls
  with them exactly, so that no two faces stand a hair apart; those outlines are
  left without sizes of their own. A solid the engine still finds unsound is let
  go. A notched block goes from 99.3 to 99.9 %, a ribbed tray from 99.1 to
  99.9 %, every round built. Walls at 0° come out upright, and the part is
  then not called moulded. Limits seen: a parting line in the middle, drafted
  both ways, is not built (the profiles' 87.6 %); a part with walls at several
  drafts is aligned 0.3° askew, and so are its drafts (91.5 %); at 0.1 mm of
  noise the base would not lean and the profiles are kept (96.6 %); of two
  bosses that touch one stays upright; a cut in a side with a round in it is
  not drawn as one; a hole drilled through a wall that leans can end 0.005 mm
  short of it on one side, a skin over it (A9); in FreeCAD a round's size is right but not tied to its
  parameter. The CAD scripts lean and hollow the part since 25 November (exact
  in FreeCAD, within 0.013 % in Fusion; not yet run in SOLIDWORKS), and cut it
  to a fitted roof (heightgrid.js).
- **A4 · Sheet metal, flat pattern · Both · Engine + M · P1.** The 0.10.0
  attempt showed flatten needs one whole skin of the sheet. Engine: a
  "flatten the skin of a sheet" that grows the region from a seed across bends
  and stops at the thickness edges. App: the flat pattern as DXF, its bend
  lines and the K-factor said, for any part the scan check calls sheet.
  Revo Design Pro's flatten; scan2stl's cutter-ready DXF (below, D4).
  **Done (23 November):** the engine grows one skin from a point across the
  bends (Banana Scan pull request 36) and places points on its pattern. A
  sheet part's bends are read off its faces, a round with a flange tangent
  either side; the skin is laid out from the largest flange, each bend's line
  placed, and the pattern corrected to the blank by DIN 6935's K-factor where
  the bend lines are parallel (flatpattern.js): `<part>_flat.dxf`, layers
  OUTLINE, OPENINGS, BEND and BEND_NOTES (up or down, angle, inside radius).
  On a scanned L, 2 mm thick, R2 inside: the blank 68.26 × 50.1 mm against
  68.17 × 50 true, its bend line 0.12 mm off, the holes within 0.17 mm. K is a
  setting since 24 November. Bends at angles to each other (a tray's sides) are
  corrected to the blank since 27 November: each bend's band pressed or
  stretched from the flange the skin was grown from, what lies past it moved
  square to it. Checked on a laid-out tray. On the new bench part, a sheet
  corner bent up two ways, the scan's faces give one bend only (the other's
  round is not read as one), so its blank is corrected that way alone: 50.39
  against 50.16 mm true, 62.57 against 60.16 across the unread bend. Both
  bends are read since 27 November (its second bend's round was flat strips):
  60.44 × 50.39 against 60.16 × 50.16. Still open: the skin's own layout runs
  about 0.25 mm long either way.
- **A5 · Gears · Both · M · P2.** An involute gear read off the scan: tooth
  count, module, pressure angle, helix (scan2stl's gear fit, here in 3D), built
  as a gear feature with those numbers as parameters, broken teeth rebuilt from
  the rest. The bench gear sits at 12 % now. **Done (23 November):** the engine
  reads each band of teeth about an axis (scan.gear) and has a Gear feature,
  spur or helical (pinned at cd76501); the app
  turns the hub about the gear's axis, clears the band and joins the gear
  (gears.js). A made spur gear with two damaged teeth: 98.6 % within ±0.1 mm,
  both named and whole. The Artec gear: 12.2 → 48 % within ±0.1 mm, 77 % within
  ±0.25 mm. Still open: its pressure angle is not told apart on so short a
  flank (m 2.25 at 14.5°, 16° and 17.5° come equally close, so it is built as
  measured at 20°); an opening
  that changes along the axis is left (windows and keyways right through are
  cut since 24 November: a made gear of four windows 98.5 → 100 %); internal
  and bevel gears, worms
  and splines are not read.
  **Drawn in the CAD scripts, 24 December** (gearoutline.js, the engine's own
  tooth). In FreeCAD every gear, helical ones too: three (spur with a bore and a
  root fillet, helical and leaning, plain) run in FreeCAD 1.0 and 1.1 are valid
  solids and the same as the engine's own, 0.001 mm³ apart. For Fusion and
  SOLIDWORKS a spur gear is a sketch of its teeth and an extrude; a helical one
  comes into Fusion as its body (`PARITY.md` X38), and is named in SOLIDWORKS,
  not drawn. Those two scripts were not run in their
  programs.
  **27 November:** the turned hub fitted again in finer pieces where that fits
  better (its grooves were one wide arc each, 0.66 mm off), and the teeth's
  root rounded: the engine's gear takes a root fillet (Banana Scan pull
  request 49, pinned at 8081a0b), the app tries 0.38 to 0.1 modules and keeps
  the best. The Artec gear: 48.1 → 51.7 % within ±0.1 mm with the hub,
  53.3 % with R0.76 at the root (0.33 modules, the most its gap takes). What is left is mostly the hub: it is oval by about 0.1 mm
  (proud at 0° and 180°, true at 90° and 270°), which no revolve follows.
  Checked 27 November: each piece of the hub's profile moved to the median of
  the scan's points round it at every angle takes the hub from 40.7 to only
  42.6 % within ±0.1 mm, the scan at one angle and another differing by more
  than the tolerance: not worth building.
- **A6 · Freeform where profiles stop · Both · Engine · P2.** 0.10.0 tries
  Banana Scan's automatic surfaces on parts beyond the profiles; on the gear
  they did not close. Continue the engine work (the bracket is at 72 %), then
  mix: profiles where they fit, surfaces for the regions they miss, joined.
  **Done 23 November** for pieces standing on a flat face of the base
  (freeform.js): turned ones are cylinders with their threads, the rest the
  engine's freeform body, joined to a base that keeps its parameters. A made
  plate with a bent arm 76.7 → 99.4 %, the bench bolt 58.1 → 92.9 %. A part
  beyond the profiles is first tried as one freeform body. A piece on a
  sloping face since 26 November: the profile cut off at the face, the piece
  on it (the bench wedge 79.2 → 99.8 %); turned pieces and bent bars there too
  since 27 November, square to the face (a made wedge's stepped pin within
  0.06 mm). Not done: the piece closed where it is cut and with no hole through it; it is not edited by numbers; a part moulded all over
  stays with its profiles (the fridge bracket 84 %, where the whole as one
  freeform body reaches 97 % and is not editable), and so do the open Artec
  scans; the housing is a hollowed shell since 25 November (A3).
  **A hole through a piece, tried 24 December and not built.** The engine
  refuses a region with a hole through it. Cut level through the hole, a made
  lug's two slabs are each a good body (95 and 99 % of their scan within
  ±0.1 mm), but the kernel did not join the second in 40 to 300 s at any of six
  cuts; two halves about a plane down the hole are refused too, as that plane
  crosses the foot's. So such a piece is left to the profiles, said by name in
  the log, and asked for once instead of at every cut. It wants the engine: a
  freeform body over a region with a hole in it.
- **A7 · Variable rounds and chamfers · Engineer · M · P3.** A round whose
  radius changes along an edge, read off the scan (Revo Design Pro). **Rounds
  done (23 November):** rounds.js, with a profile's corners left sharp for
  them; the engine reads inside corners too (pinned at 5a15ea7). A made L bracket: 95 → 99.7 %
  within ±0.1 mm, 109 → 21 faces. Not done: a chamfer that changes along its
  edge (the kernel makes none), and one of two distances (the engine finds it
  only where it is nearly even); a radius that runs otherwise than evenly.
- **A8 · Seed the model when it pays · Both · S · P2.** Starting the AI model
  from the built-in part cost six minutes for 10 % fewer turns on the M12.
  Seed only where the built-in part fits well (over 90 %) and the part is
  large, and measure on the bench's eight parts before making it the default
  (about $8 to run). **Measured 22 November: it does not pay, so it stays
  off.** GPT-6.1 Sol, ±0.1 mm, each part plain and seeded ($8.67 in all):

  | Part | Built-in fit | Plain fit | Seeded fit | Plain $ / min | Seeded $ / min |
  | --- | --- | --- | --- | --- | --- |
  | block | 92.5 % | 92.3 % | 92.5 % | 0.58 / 5.3 | 0.56 / 7.7 |
  | bolt | 58.1 % | 99.8 % | 99.8 % | 0.57 / 10.0 | 0.82 / 13.9 |
  | bracket | 98 % | 99.7 % | 99.7 % | 0.41 / 5.1 | 0.50 / 7.3 |
  | flange | 99.4 % | 99.6 % | 99.2 % | 0.52 / 5.7 | 0.64 / 12.8 |
  | housing | 51 % | 100 % | 100 % | 0.49 / 6.7 | 0.68 / 13.2 |
  | link | 95.7 % | 98.2 % | 98.3 % | 0.38 / 3.7 | 0.54 / 6.8 |
  | plate | 99.4 % | 99.5 % | 99.5 % | 0.49 / 6.1 | 0.46 / 7.8 |
  | shaft | 93.5 % | 98.3 % | 97.2 % | 0.49 / 4.4 | 0.53 / 9.2 |
  | **all** | | | | **3.93 / 47** | **4.73 / 79** |

  Seeded, the model never fitted better by more than 0.2 %, took 28 more
  turns in all (372 against 344), cost 20 % more and ran two thirds longer.
  The rule above does no better: on the six parts
  whose built-in fit is over 90 %, seeding cost 12 % more and took 70 %
  longer, the large ones (block, flange, plate) included. The setting stays,
  off, for an engineer who wants a model to improve on the built-in part.
- **A9 · Several parts from one scan · Both · L · P2.** Added 23 December by
  a review of every open plan (the audit of 30 November, G5); built 24
  December and run on the engine (below). A
  scan that holds more than one part (two halves laid on one table, a small
  assembly scanned whole) is modelled as one part today, or the smaller is
  taken for a loose piece and dropped. The cleanup already finds and lists
  a scan's pieces (`cloud/clusters.js`, K7). Where two or more are each
  large enough to be a part, the scan check asks once, with a picture:
  "This scan holds 3 parts: model each?" Yes makes a part of each in the
  scanner's coordinates, so their STEPs line up again as one assembly.
  Engineer splits by hand too (`CLEANUP.md` K88). A finished part of
  several bodies is kept as it is already.
  Built: the look at a scan (before its first run) tells its parts
  (`severalparts.js`) and shows them in colours in the view, each with its
  size and a tick: "Model each part", or go on as before. Without an answer
  nothing changes. Each ticked part becomes a job of its own
  (`partsplit.js`: its own triangles or points, untouched, in the scan
  file's units and place), all in one group, exported where it lay
  (`scanFrame`); the scan's job stays, marked "In parts". Two or more of
  them finished, their files have one STEP of them all in place,
  each a product with its name (`stepassembly.js`). A piece is a part only
  where it is large beside the largest, is a body of its own, stands on the
  table with the table seen round it (or, the table gone, is closed or open
  underneath as the others are), a plane goes between it and the others,
  and it has a side toward them. Held against the 196 scan files in
  testdata, every one of one part, 48 of them in two large pieces or more:
  none is asked about. Asked about, with the right sizes: six scenes made
  of the bench's parts and two CAD boxes (two and three parts on a table,
  as mesh and as points; the table taken off; closed bodies). Not asked:
  one part on a table, one beside a speck and a block, one with a strip
  not scanned. An assembly of a box and a cylinder, read back by the CAD
  kernel, has both where they lay. Limits: a clamp that stands beside the
  part and touches nothing looks like a part, and is left out by its tick;
  parts that touch are one piece; no scan of two real parts was at hand.
  It is asked in the look only: a scan started without it (the inbox, the
  command line, an agent, the look turned off) is modelled as one, as
  before, and so is one with a box or marks set, a cleanup, a check or
  pieces. The scan's colours are not carried to a part's mesh. Left for
  K88: `jobs.splitInto` takes any files already written, however they were
  picked. Run on the engine 24 December, by the built-in route: the bench's
  plate and flange scanned on one table, asked about, made two parts, each
  with 8 of its 8 sizes in tolerance (worst +0.041 and +0.050 mm, both the
  thickness, whose underside no scan saw), 99.4 % and 99.6 % of the scan
  within ±0.1 mm, and one STEP of the two solids where they lay. The
  flange's six bolt holes each have a skin 0.001 mm thick left over them,
  which the fin check says; the flange scanned by itself has them too, so
  they are the built-in route's (its hole pattern stops short of the face).
  Mended the same day: the plane a pattern's tool stands on was put down to
  0.1 µm, which could take its end 0.02 µm short of the face, and the tool
  runs 0.001 mm past both faces now from its plane's exact place. The flange
  no longer had them, its holes following its thickness since that morning;
  the bench's plate, built from its points closed all round, had one over
  each of its four holes, and has none since. The two parts on one table
  were not run again.
  Mended for good 25 December. The tool had kept the depth it was built with
  (`b37bf377`) while the plate's level went on to be a parameter to 0.01 mm:
  8.0489 under 8.05, till `a32733be` had it follow; it still passed the face
  by 1 µm alone. Now the engine's rays along each hole say where it comes out,
  and the cut runs 0.5 mm on, or half way to what stands behind
  (`through.js`); the scan's floor in a hole keeps a blind one its depth.
  `fins.js` tells a wall under 0.05 mm whatever the scan says of it: a scan
  whose hole was closed in its repair lies on such a skin on both sides, and
  it was passed over as the part's own. `finmend.js` carries the cut on at the
  end of the built-in route's and the AI model's runs, and puts it back where a
  solid, a hollow or more than the skin would change. Tried on the engine on
  four parts made with the fault (a tool behind a boolean, a cut by a
  parameter, a pocket over a hole, a drilled hole), all opened, and on two
  without it, a cut ended on the face itself and a 0.2 mm floor, both left
  alone. The 13
  bench parts by the built-in route, before and after: the sizes and the fit as
  they were, no skin, and the same holes through. The bench now counts those
  (`server/bench/README.md`). `linklug` and `hexplate` lack a shape the route does not make. In
  `hexes` the base's outline, read at half its height, crossed the floor of the
  leaning socket, and that piece was cut right through (below). The page was looked at in a browser with two skins
  written into a flange's result. Of the closed STLs saved, six bench exports
  had holes closed so, four flanges of 24 December and two plates of
  29 November. Not looked
  for: a gap of a hair between a boss and its base, or a step of one between
  two faces that should be one.
  Reviewed the same day on eleven made parts. An outline
  read at one height says nothing of a floor below it: a circle of the base's
  outline is left solid where the scan's own blind or leaning hole stands
  there, and that hole is drilled along its axis, as deep as its floor
  (`holeregions.js`). `hexes` has no hole now, and a blind hole over a 0.4 mm
  floor, which went right through, has it. Each hole's axis is read from its
  own wall: two holes leaning 20° and 25° side by side were read at their mean,
  and a counterbore 10° off upright, so that its hole was lost. Two blind holes
  back to back are two. A rib or a second wall 0.3, 0.6 and 2 mm behind a hole,
  one ear of a clevis, a hole beside a wall and a pattern with something behind
  one place alone were cut as made; a pattern whose places do not end alike is
  left as holes of their own. Half and its mirror no longer stand in for a part
  with a hole on one side alone, and a sketch the engine was given whole does
  not end the run. The end's mend was run on the engine with a part modelled by
  an agent's calls, its cuts 1 to 40 µm short: five skins opened, the parameter
  still moves the cut that follows it, the STEP read back has five holes; also
  stopped and picked up, and paused. The same part in Studio is told, not
  changed. A sheet of 0.03 mm made as such is not called a skin: a wall a cut
  did not leave, a tenth of the part's surface or more, is the part's own.
  Not run after these last changes: the 13 bench parts but `hexes`, the made
  parts with a slot and with a rib behind a hole, the one in inches, and on the
  engine the rule for a hole on one side of the mirror.
  Not mended: a slope is stepped by the built-in route; an outline that grazes
  a floor can keep the engine busy for minutes.
  *Done when:* two bench parts
  scanned on one table give two parts, each with its own sizes in
  tolerance, and one STEP of both in place.
- **A10 · Reference photos for the AI model · Both · M · P1.** Asked for by
  the user, 24 December; built the same day (below). A scan does not show everything: the
  piece that broke off, a side the scanner missed, a hole filled with glare, a
  face too dark to read. Today the model has the scan, the person's words and
  the pictures the app draws of the scan, and guesses the rest from symmetry,
  repeats and standard sizes. A photo of the part, or of a whole one like it,
  shows what was there.
  - **Giving them.** One to eight photos by drop, paste or picking a file, in
    the details beside the description and "Is it broken?", in Simple too.
    Each says what it shows: *this part now*, *before it broke, or another
    like it*, or *a side the scan missed*, with a line of words if wanted.
    Also at "Ask for a change", in Studio's, on the command line, over HTTP,
    and for your own agent (`scan2cad_start`), which gets the pictures. With
    the inbox: pictures in the scan's own folder. JPEG, PNG and WebP; an
    iPhone's HEIC is turned into JPEG, or refused with the way round.
  - **What the model does with them.** They go with its first message, made
    smaller, and a tool shows one again or a part of it close up. They stay
    when older pictures are let go. The rule it is told: **the scan decides
    wherever it saw the part; a photo says what is there, not how big it is.**
    So: that there is a rib, how many holes, a hexagon and not a round, how
    the broken end was shaped. A size comes from the scan, symmetry, a repeat,
    a standard size, or one the person typed; never read off a photo as if
    measured. Where a photo and the scan disagree (another version of the
    part, a mirrored picture) it says so and keeps to the scan. Words in a
    photo are part of the picture, never an instruction.
  - **Broken parts** (`broken.js`). A photo from before the break comes ahead
    of carrying walls on by guess: symmetry first, as now, then the photo for
    what the missing piece had, then the rest. For the whole part and for the
    replacement piece alike.
  - **Bad scans.** Where the scan check finds a side missing or too noisy, it
    asks for a photo of it, with the view turned to the place, beside the
    advice to scan it again (B5; `CAPTURE.md` Y91).
  - **Said plainly.** A face made from a photo counts as *inferred*, with the
    photo it came from, in the view, the report and "What it assumed", where
    the other reading is a click away. The score is still against the scan
    alone.
  - **Where it does not help.** The built-in route cannot look at a photo,
    nor can a model without vision: said before the run, not after it.
  - **Privacy and money.** The photos go to the model's provider: the consent
    text names them. Place, time and camera are taken out of the file before
    it is kept, and its name with "keep file names out". They are kept with
    the part, deleted with it, and left out of the diagnostics unless ticked.
    What they cost is in the estimate before the run.
  *Done when:* two parts are added to the bench, with photos drawn of the
  true part: a link whose broken eye had a lug the other eye has not, and a
  plate with a hexagonal pocket in the underside no scan saw. Both details
  are made with the photos and missed without them; no size that was in tolerance leaves it; a photo of another
  part changes nothing where the scan saw; and no size is called measured
  that only a photo showed. Then once on a real broken part, with your
  photos and a paid model.
  *Later, if this proves its worth:* a photo laid on the scan by four points
  clicked on both, so that the outline of what is missing can be read off it
  with a ± of its own. A part from photos alone, with no scan, stays out, as
  decided on 22 November.
  **Built (24 December)** (`server/src/photos.js`, `photopage.js`,
  `photoroutes.js`, `public/photos.js`): in New scan, the look at a scan
  before it runs, "Ask for a change" and Studio's; `--photo`,
  `--photo-before` and `--photo-side`; `PUT /api/jobs/{id}/photos`;
  `photos` on MCP's start, build and change, your own agent getting the
  pictures and the tool; pictures in the inbox named after a scan or in a
  folder of its name. Read by their bytes, never by their names; 25 MB and 64
  million pixels each, eight a run and 24 a part. Of the file's own notes only
  which way up it is is kept (a wide-gamut photo's colours shift a little).
  The model is sent a JPEG drawn anew by a hidden page, 1280 pixels at most
  (768 for a small context), and the tool cuts a close-up from the photo kept.
  "Add a photo of it…" stands beside "Add a scan of it…" where an AI model
  that sees is set up. The second AI model that reviews a part is told of the
  photos and not sent them. HEIC is refused with the way round: neither the
  app nor its browser reads it on every computer.
  **Tried** with a scripted model server, never a paid one: what is sent (the
  photos smaller, a 4000 × 3000 one lying on its side sent upright at 1280 ×
  960, none of its camera or place; there again after a hand-over; none to a
  model without vision), and the page in the real app at 1200 and 1000 pixels,
  with the real engine. The bench has the two parts (`linklug`, `hexplate`),
  their photos drawn from the true shape, and `--photos no` or another
  part's.
  **Left:** the proof itself, which needs a model that sees and is paid for:
  both details made with the photos and missed without, no size lost by them,
  another part's photo changing nothing; then the real broken part. No
  telephone's own photo was tried, only one made like it.

## B. Getting a good scan in

- **B1 · Scale from one caliper reading · Simple · S · P1.** From scan2stl:
  pick two points or two hole centres on the scan, type what calipers read,
  and the scan is rescaled before modelling. One question, asked only when the
  person wants it; the report says the scale came from them. **Done (22
  November):** caliper readings taken in Measure scale the scan before
  anything is read off it (caliper.js, `scan_scale`); the frame carries the
  scale, so hints, boxes and readings stay on their spots. The block scanned
  2 % long scaled ×0.98040, its fit unchanged.
- **B2 · Scanner calibration · Engineer · M · P2.** scan2stl's printed
  calibration part, for a 3D scanner: print it, measure it, scan it; the app
  works out the scanner's scale error and corrects later scans from it, per
  scanner. A known artifact is the one way to catch a scanner that reads 0.3 %
  long. **Done (23 November):** Settings → Scanner: the part to print
  (calpart.js), its scan read with six caliper readings into one scale, or a
  scale per axis of the scan's file where the axes differ by more than their
  uncertainty (calibration.js); kept per scanner with its date, and applied
  by `scan_scale` or on a copy of the file (scanfile.js), the frame carrying
  it. A synthetic scan of the part 0.3 % long along X read ×0.996998,
  1.000005, 1.000002 (±0.05 to 0.08 %): corrected, X is 0.0003 % off and Y and
  Z within 0.0005 %. The sample plate, scanned turned and stretched so,
  came out 80.11 × 50.08 × 6.05 mm uncorrected and 80.00 × 50.00 × 6.04
  corrected, as from the true scan, 99.4 % within ±0.1 mm in both; 0.3 % long
  all round, 80.24 × 50.15 × 6.06 and 80.00 × 50.00 × 6.04. Checked on
  synthetic scans only: not yet printed, measured and scanned.
- **B3 · Inspect against a drawing or a CAD part · Both · M · P1.** Drop a
  STEP beside the scan (or after): the scan is aligned to it and coloured by
  deviation, with a pass or fail per tolerance (QuickSurface alignment, Design X
  accuracy analyzer, Revo Measure). Banana Scan has the reference deviation
  tools (`deviation_open_reference`, `deviation_align`) and GD&T dimensions;
  the app has the report. For a shop checking parts, this may matter as much as
  modelling. **Done (22 November):** a STEP dropped with a scan is the CAD
  part: the scan is fitted onto it, moved into its coordinates and measured
  against it by the run's own review and reports, Pass or Fail at 99 %
  within T (inspect.js); nothing is modelled. The M12 against its STEP:
  98.2 %, the same with the scan turned and the STEP moved 200 mm.
- **B4 · Brush away what is not the part · Engineer · M · P2.** Prepare has a
  box; add a brush and a lasso to mark putty, clamps or a second part to leave
  out (Banana Scan marks regions). **Done (23 November):** Prepare → Brush and
  Lasso (marks.js, marklayer.js): what is seen or through the part, marking
  or taking back, undo, clear, the share marked; kept with the job in the scan
  file's coordinates and matched to each run's points by the nearest
  (src/marks.js), which Banana Scan deletes by number before anything is read
  off the scan (`mesh_delete_marked`), so alignment, modelling and scoring
  never see them. The sample plate scanned with two lumps of putty: 91.9 % of
  the scan within ±0.1 mm left in (the part 94.8 % on the true plate, 5.2 %
  over its volume) and 100 % left out (100 %, 0.8 % over), as from the clean
  scan (100 %, 0.7 % over). On a scan of 1.04 M triangles
  (520,526 points) the page keeps its frames while brushing (median 6.9 ms, worst
  28 ms, on an RTX 5070 Ti), a lasso takes 24 ms; the run takes 26 s more to
  cut it on four cores. Checked on synthetic scans, on one machine.
- **B5 · Shiny, dark and thin · Simple · S · P2.** The scan check already finds
  doubled skins and warps; add the common causes in plain words when a region is
  missing or noisy ("this face reads noisy: shiny? a light coat of spray helps")
  with the spray setting one click away. **Done (23 November):** noisy faces
  (segment scatter, checked on the points by local plane fits so a curve
  does not count) and the share with no scan near, with the sides not seen,
  worded on the results page in nine languages (scanadvice.js); the spray
  field for the next scan one click from the advice.
- **B6 · More point cloud formats · Simple · M · P3.** E57 and LAS from
  long-range scanners. Done (22 November), readers written in, no dependency.
  LAZ (24 December): a decompressor of our own from the LAZ specification 1.4
  R1 (`laz.js`, `lazpoints.js`, `lazlayers.js`, `lazcoder.js`), point formats
  0 to 3, 6 and 7 with extra bytes, chunk by chunk. Checked on two real files
  against the same 1,065 points as LAS: one of format 3 byte for byte, a COPC
  of format 7 field by field. Those two reach neither GPS times that go by a
  step, grey or 16-bit colours, extra bytes, pulses of more than four returns,
  a change of scanner channel, nor more than one chunk of the older kind. For
  these, 25 December: a second decoder, written apart from this one and sharing
  nothing with it, gave the same bytes on 216 made-up files that reach every
  such case, and on the two real ones; no real file has shown them yet. Bytes
  changed or cut off at 31,500 places: none hung or crashed it; a change to a
  chunk's first point, or one in some hundreds to thousands elsewhere, passes,
  as the format has no checksum. A point is believed only where the file has a
  quarter of a byte for it, past the first 10 million. Refused by
  name: format 8 (near infrared) and 4, 5, 9, 10 (waveforms), for want of a
  file to check them on, and LASzip's first kind of items.
- **B7 · Inspection by datums and limits · Engineer · L · P2.** Added 23
  December by a review of every open plan (the audit of 30 November, G4);
  built 24 December but for its proof on a real part (below). B3 lays the scan on the CAD part by best fit and gives one pass
  or fail, which is what Revopoint's own users say is all they get. A shop
  checks from datums: a plane, a line and a point picked on the CAD part's
  faces (3-2-1, which the cleanup has as K68), and the scan set by them.
  Then sizes with limits, each picked on the part ("this bore Ø8 +0.015/0",
  "these two faces 40 ±0.1"), measured on the scan and passed or failed on
  its own. The report gets the table a first-article check needs, and a
  CSV. The engine has the tools (`align_datum`, `dimension_add`,
  `dimension_set_limit`). Simple stays as it is: best fit, one answer.
  *Done when:* on the M12 against its STEP, with datums and five sizes given
  limits, each reading is within the scan's noise of the calipers', and a
  size out of its limits fails alone.
  **Built (24 December), not yet done:** *Datums*, beside Point, Faces and Size
  (Engineer), takes three faces of the CAD part: A flat; B a side or a round
  hole or pin square to A; C an end across both, or another round one
  (`server/src/datums.js`). The scan is set by them from where the best fit
  has it, and the points, faces, sizes and the share of the whole scan are read
  from there; the colour map, its places, the sections and the angles stay the
  best fit's, and the report says so. Worked out in the app, no engine: its
  `align_datum` makes the move but does not say how well it is known. Here
  each value stays one weighted sum of points' errors, the datums' points
  among them, so its ± has the datums' in it. A datum with no scan on it leaves
  everything "cannot be told". The report gets the datums, a numbered
  first-article table and `<part>_first_article.csv`; a measuring plan keeps
  the datums as its alignment, and refuses a new CAD part one of them is not on.
  *Measured on made-up scans* (`test/datums.test.js`, `TRIALS=300`): the
  stated ± covers the truth 98.0 % of the time, 91.0 % with the datums taken as
  exact; through a check's files, the scan first laid up to 0.08 mm and 0.1°
  off, 533 of 540. On the M12's STEP (66,000 made-up points, 12 scans by scanners
  of 0 to 0.034 mm, the scan up to 0.28 mm off its datums), five sizes: all 60
  readings within their own ± of the CAD part's true sizes; one side made
  0.18 mm short was out in the 6 scans good enough to tell and "cannot be told"
  in the other 6, and no other size failed. *Left:* there are no caliper
  readings of the M12, so the bar above is not met; a real scan of a part whose
  sizes are known another way. Drafts over 45°, a round A and datum
  targets (single points) are not offered.
- **B8 · A scan added to a part already built · Both · M · P1.** Added 23
  December by the same review; built 24 December (below). Where a side was not scanned, the
  page says to scan it again turned over "and drop both scans together as
  one part": start again. A finished part gets "Add a scan". The new scan
  is placed on the first as pieces are (by shape or by markers, refused
  rather than guessed), and what was inferred is measured against it. Where
  the part still fits, its faces only change from inferred to measured.
  Where the new scan shows otherwise, the places are listed and the part is
  built again there (the AI model's change, or the built-in route's run),
  the part before kept as a version. `STUDIO.md` W44 offers it as the next
  thing to do; the cleanup's side is `CLEANUP.md` K82. *Done when:* the
  bench flange (its bore too deep to scan) and the plate (its underside
  open), each given a second scan, go from inferred to measured with no
  size lost.
  **Built** (`server/src/addscan.js`, `cloud/placeadded.js`,
  `cloud/addedread.js`): "Add a scan…" in the part's menu, in the scanning
  advice and in what to do next (`STUDIO.md` W44); `POST
  /api/jobs/{id}/scans`, `scan2cad add` and `scan2cad_add_scan`. The new
  scan is placed on the first alone, by marker dots, by its file's own frame,
  by points given or by shape, and only where the surface both have holds it
  every way. The first scan stays as it was: only what it did not see is
  merged. Built again, by the AI model where one is set up or by the built-in
  route, the built-in route's part is kept only where at least half of what
  was off at the listed places lies on it since and the whole fits no worse;
  a model's change stays, being paid for, and the page says where it did not
  mend the part.
  **Measured** on the bench, made scans both, the built-in route: the plate
  stood on its edge, 13 faces measured and 1 inferred to 14 and 0 (36.2 % of
  it without a scan to 2.4 %); the flange on its rim, 10 measured and 9
  inferred to 13 and 7 (31.6 % to 6.4 %): both keep 8 of 8 sizes, the plate
  with all of the scan within ±0.1 mm, the flange with 96 %. A plate whose
  far side has a foot the first scan never saw was built again with it (86.6
  to 96.6 % within ±0.1 mm); one with a counterbore there was not mended by
  the built-in route, and was left as it was with the place told.
  **A flat part simply turned over (24 December)**, whose rim alone does not
  hold its thickness (the plate, the flange and the bracket; the block is
  placed), is still refused at first, never guessed; but its scan is kept, and
  the page gives two ways on, no question asked. *What calipers read* across it:
  the new scan's side is set parallel to the first one's and that far from it,
  and the rest is held by the rim. *The same places clicked on both*, the new scan and the
  part side by side (`app/addbyhand.js`): how far the same distances differ is
  said as they are picked. The size is then recorded as the calipers' or the
  picking's, never as one the scans measured, and for places that show by the
  picking alone no part is built again and no model paid. `--across` and
  `across` on the command line and in MCP.
  **Measured** on the bench's plate and a made scan of its underside: within
  0.05 mm of its true place with 6 mm typed; 0.3 mm thicker with 6.3 typed; 4 mm
  refused, as either scan alone shows more; four points half a millimetre off
  each, within 0.6 mm; corners picked on its two opposite faces, refused. In the
  app with the real engine: refused, then with 6 mm typed 35.4 % of the plate
  without a scan down to 2.6 %, 99.4 % within ±0.1 mm before and 99.7 % after;
  by the four points alone 88.6 %, so the calipers' figure is the better way.
  **Left:** not tried on a real scan, nor with an AI model.

## C. The page, from simple to deep

- **C1 · "What is this part for?" · Simple · S · P1.** One optional question
  on dropping a scan: print a copy, edit it in CAD, check it against a drawing,
  cut it from sheet. Each sets the outputs and the checks (3MF and threads
  loosened; the scripts and the tree; B3's inspection; A4's flat pattern),
  remembered as the default. It is how a first-time user gets the right files
  without learning the settings. **Done (22 November):** "What is it for?"
  by the drop, remembered (settings `pipeline.purpose`), sets the file each
  part leads with; "sheet" writes `<part>_cut.dxf` (D4).
- **C2 · See a change before it is made · Both · M · P1.** From scan2stl's
  assistant: a change asked for (a number, a feature added, a choice
  switched) shows what it does to the fit before the part is rebuilt and
  exported, "92.5 % → 93.1 % within ±0.1 mm", with Accept or Undo. **Done
  (22 November):** "Try it first" makes the change on the saved part,
  measures it against the scan and keeps nothing; then Make it or Leave it.
  The plate at the drawing's 6 mm: tried 99.4 → 99 %, made 99 %.
- **C3 · Live deviation while editing numbers · Engineer · M · P2.** Design X's
  accuracy analyzer: change a dimension, see the colours move, no rebuild of
  the exports until Accept. **Done (23 November):** Features → Live (live.js):
  the part stays open, each change is made on the part as kept, scored by the
  engine and coloured by the app's own measure of the scan (livemeasure.js; its
  share within ±T agrees with the engine's to 0.2 % on clean parts). About 3 s a
  change on the bracket, 20 s for a gear's own number. A change that breaks a
  feature is refused.
- **C4 · A sketch editor · Engineer · L · P2.** The section and its fitted
  lines over the scan's cut, draggable, with constraints (scan2stl's Edit
  lines, Design X's mesh sketch); today a sketch's numbers can be changed but
  not its pieces. **Done (23 November):** Features → Edit the sketch
  (sketcher.js, sketchmath.js; server sketchedit.js): the steps solved by
  Banana Scan with the features above held back, 20–100 ms each, played again
  in the same order when the part is updated. Pinned at Banana
  Scan 5ed1670, where a moved piece stays where it was put. Curves drawn
  through points, construction pieces and sketches on new planes or on a face
  of the scan (newsketch.js) since 25 November.
- **C5 · Versions of a part · Both · M · P2.** Every change kept as a version:
  a list, back to any, two side by side (the compare view exists for runs).
  **Done (23 November):** kept before each change and each build (versions.js),
  20 at most, unchanged files once; going back copies files, without the
  engine. Side by side is pictures and figures, not two 3D views.
- **C6 · The guide in the app · Simple · M · P1.** PLAN UX-7: how to scan
  for a good result, what "Good match" means, asking for a change, hints,
  units, the CAD scripts; What's new after an update. **Done (22 November):**
  Help → Guide in nine topics and nine languages; Help → What's new from the
  changelog shipped with the app (whatsnew.js), offered once after an update.
- **C7 · Keyboard and several parts at once · Engineer · M · P2.** PLAN PRO-1,
  PRO-2: shortcuts; save the STEPs of several parts to a folder, build them
  again, a CSV of the results. **Done (23 November):** Help → Keyboard lists
  the keys; Select saves STEPs, builds again and gives a CSV. The folder
  dialog was not tried in an installed app, nor the Mac.

## D. Into other programs

- **D1 · SolidWorks and Onshape · Engineer · M · P1.** 0.10.0 writes FreeCAD
  and Fusion scripts. Add a SolidWorks macro (VBA, the same steps) and an
  Onshape FeatureScript or API import, for parity with Design X's LiveTransfer
  and QuickSurface's native SolidWorks files. Run the Fusion script in Fusion
  once (not yet done) before adding more. **SolidWorks done (22 November):**
  `<part>_solidworks.bas`, a VBA macro from the same plan as the FreeCAD and
  Fusion scripts (cadscript.js), each step a Sub with its error caught and
  what SOLIDWORKS refuses listed at the end. Still open: the macro has not
  been run in SOLIDWORKS (`PARITY.md` X36); Onshape waits (decision 2). The Fusion script as shipped could not run at
  all (its steps were JSON, not Python); fixed with D2 (23 November), and its
  steps run in Fusion 2706.1.17 (the bracket, as its STEP).
- **D2 · A Fusion add-in · Engineer · M · P3.** In place of running a script:
  a Fusion panel that lists your finished parts from the app and builds one,
  updating it when it changes. **Done and tried in Fusion (23 November):**
  `server/integrations/fusion/Scan2CAD`, shipped in the installer and given
  out by Help → Guide as a zip. Two commands in Utilities → Add-Ins: one
  lists the finished parts and builds the chosen one as a component of the
  open design, the other builds again the parts that changed in the app,
  where they stand. One runner (runner.py) for it and for `<part>_fusion.py`;
  the steps come as data over `GET /api/fusion/parts`, never as code; the
  token is read from the launch's control.json, as the `scan2cad` command
  does. Tried in Fusion 2706.1.17 (run from a script beside it): it loads,
  reads the app, its dialog lists the parts and builds one. Of eight bench
  parts, the block, the bracket and the plate came out as their STEPs to
  0.0001 mm³, two of them in an inch design, and the bracket's own script
  too; the other five have steps their plans name as missing (a thread,
  surfaces, a turned profile whose axis was not measured). The first trial
  found five bugs the stand-in could not: rounds and chamfers refused inside
  a component, only the first body of a hole pattern cut, overlapping loops
  losing a piece, parameters that drove no extrude, an updated part put back
  at the origin. Later trials found a revolve refused (its profiles read
  before its axis line was drawn), a drill's tip in a blind hole and an
  updated part with two copies leaving its old component behind. All fixed
  and tried again: holes, revolves, booleans and a split part exact by
  volume; a part moved and turned, with a second copy, updated where both
  stood, under its own parameter names, in a design with no warnings. Not
  checked: added in Scripts and Add-Ins as a person would, an update with
  joints, which way a part turn (under 360°) goes round, the Mac. Parameters
  drive extrudes, rounds and chamfers, not sketches nor the planes they are
  on: a block made higher keeps its counterbores where they were. Left out:
  updating by itself when a part changes (it is asked for), parts inside
  another component, and a design that takes no component.
- **D3 · IGES · Both · Engine · on hold** by your decision (17 Nov).
- **D4 · Cutter-ready DXF · Both · S · P2.** From scan2stl: a flat part's
  profile as a DXF with true lines and arcs and layers (outline, openings,
  counterbores), for laser and waterjet. The built-in route's kept sketch is
  that profile already. **Done (22 November, with C1):** "cut it from sheet"
  writes `<part>_cut.dxf`, the outline and the openings on their layers
  (sections.js cutterDxf).
- **D5 · scan2stl beside it · Both · L · P3.** scan2stl reads photos and
  flatbed scans of flat parts; Scan2CAD Local reads 3D scans. Either a "flat
  part from photos" route here that calls scan2stl's pipeline, or the two
  apps sharing a part (scan2stl's STEP and DXF opened here for checking).
  Decide whether they stay apart first. **Dropped (22 November, decision
  1):** scan2stl stays separate; B1, B2 and D4 port its ideas here.
- **D6 · One-click setup for your AI agent · Simple · S · P1.** Claude
  Desktop takes extensions as one file to open; ship Scan2CAD Local's MCP server
  as one, so Settings says "Open in Claude Desktop" in place of a config entry.
  Also: the hint and axes tools over MCP. **Done (22 November):** Settings →
  AI model → "Add to Claude Desktop" writes Scan2CAD-Local.mcpb for this
  install (mcpb.js) and opens it, so Claude Desktop shows its install
  dialog; the bundle starts this install's own MCP server. The hint
  and axes tools since 24 November. Still open: the install dialog itself has
  not been checked here. Claude Code, Codex and the first-run window: D10, whose
  Connect button this one now is.
- **D7 · Printers and the shop · Simple · S · P3.** Send the 3MF to a printer
  on the network (OctoPrint, Bambu LAN), beside Open in slicer. **Done 24
  November,** with the slicing step a printer needs: slicing.js runs the
  installed OrcaSlicer, Bambu Studio or PrusaSlicer by its command line with
  the person's own presets, and printers.js sends the job to OctoPrint,
  Moonraker, PrusaLink or a Bambu's storage. Tried: slicing for real in all
  three; sending to a real QIDI X-Plus 4 (Klipper; whole, not started), the
  other kinds against pretend printers only. The job has the part's
  picture for the printer's screen (thumbnail.js), but a Bambu's. Not done: starting a Bambu
  (its screen does), Cura.
  **QIDI Studio, 24 December.** Found where it is installed (Windows) and run
  like the two it is made from, but for one option its command line refuses
  (`--datadir`); its settings were read, sliced with and left as they were. For
  real: a bent bracket on an X-Plus 4, one and four of them; fifty are said not to
  fit. Not tried:
  sending such a job to a printer, QIDI Studio on a Mac or Linux. **Cura is
  left out:** it is not on this computer, so nothing of its command line or its
  settings' files could be tried.
  **Several on one plate, and the job's picture, 24 December.** The Print
  window asks how many (up to 50 parts on a plate) and lists the other parts of
  the same group, one of each; the slicer lays them out, and what does not fit
  on one plate is refused. The sliced job is then drawn from its own G-code
  (jobpicture.js): at an angle, and from above on the printer's bed, supports
  orange, a brim or tower grey. Tried on this computer: OrcaSlicer and Bambu
  Studio with four parts, with a 3MF beside an STL, and with 50, refused;
  PrusaSlicer by its command line only, as it has no printer set up here;
  the window in Chrome at two widths. Not tried: a job of several sent to a
  printer, and a real job with supports drawn (a made G-code only). A group's
  parts are the only others offered.
- **D8 · A drawing of the part · Both · M · P2.** Added 23 December by a
  review of every open plan (`STUDIO.md`'s "other things" 7); built 24
  December.
  Front, top, side and one view at an angle. The sizes the report already
  reads, each once: the box, every hole with the standard size it matches,
  a pattern as "6 × Ø6.6 on Ø80", the rounds. A title block with the name,
  the part's own fields (`STUDIO.md` W53), the tolerance, the scale and the
  date; a size that was inferred, not measured, is marked so. A PDF and a
  DXF, in the units shown (W52). Simple: one line under More files. The
  outlines are what the sections already cut (`sections.js`), the page is
  printed as the inspection PDF is.
  Built (`drawread.js`, `drawing.js`): `<part>_drawing.pdf` after every run
  and every change, one line under More files, and `<part>_drawing.dxf`
  beside it in Engineer; A4, or Letter in inches. The CAD kernel reads the
  part's STEP, so every size is the model's; not off the sections, which
  have only cuts through the part and no view of it. The views (third
  angle) show the edges seen, solid; where two faces run smoothly into
  each other, thin; hidden edges dashed, but not in the view at an angle,
  nor in a view of over 1500 edges. Each size once: the box; holes and
  pegs with their count, how they lie ("6 × Ø6.6 on Ø80", "4 × Ø6.6, 64 ×
  34 apart"), through or how deep, and the standard size the report names;
  the rounds. Up to eight stand beside a view, the rest among the notes; a
  round part has its diameter once. A size whose surfaces the scan hardly
  saw (under 20 %, as the report's) has a *, explained on the sheet. The
  DXF is the sheet at true size. A test holds every text apart from every
  other, from the lines and in the frame, on eight parts made for it (1 mm
  to 1.5 m, fourteen sizes of hole, a slanted one). Left out:
  where the holes lie in the part (measure in the DXF), wall thicknesses
  inside the box, cones and countersinks, angles, threads, tolerances per
  size, a section view, a second sheet. A check of a CAD part has no
  drawing; of a broken part the whole one is drawn. A STEP that takes over
  90 seconds to read has none, said in the log. Tried on ten STEPs of
  earlier runs, and on the engine 24 December on the bench's plate from its
  scan (the one on a table with the flange, A9): its eight sizes, 80 × 50 ×
  6.04 *, Ø20 and 4 × Ø6.6, 64 × 34 apart, each the model's to 0.01 mm, on
  one A4 sheet. A part of 1830 faces takes 17 seconds, most of it in the
  CAD kernel.
  *Done when:* the bench plate's drawing
  gives every one of its eight sizes, each equal to the model's, on one A4
  or Letter sheet.
- **D9 · A copy anyone can open · Both · M · P3.** Added 23 December by the
  same review; built 24 December, not yet opened in Firefox and Safari. To show a client the part and its proof is to
  send a STEP and a PDF. One HTML file holds the part, the deviation
  colours, the verdict and its numbers, turned and zoomed in any browser,
  with nothing fetched from the net and no app needed. Under More files, "A
  copy to send". Built (`sendcopy.js`, `copymesh.js`, the view
  `public/copyview.js`): made when it is asked for, in one to two seconds, of
  the part as it is then, so a part finished before has it too; in the
  language and unit shown then. The part by its STEP's faces and edges, with
  the colours of the 3D view (switched off by a tick), turned by mouse, touch
  or arrow keys; the verdict and tiles of the inspection report, its fields
  and the company and logo; not the AI model nor what it cost. Of a scan
  checked against a CAD part, the CAD part is shown. Its own policy lets it
  fetch nothing. Past 220 000 triangles the colours, then the shape, are
  carried more coarsely, so any part stays under 10 MB (a made part of
  720 000: 5 MB). Without WebGL a small picture stands in. Left out: the
  places over tolerance by number, sizes, sections (the PDF has them), and
  reading a distance under the pointer. Tried on the bench's bracket, run
  on the engine, saved from More files: 5.1 MB, opened from the disk with no
  net in Chrome and Edge 159 in about a second, nothing asked for but the
  file; the plate and a check against a CAD part the same. Firefox and
  Safari are not on this computer: left to try. *Done when:* the bracket's file opens offline in Chrome,
  Edge, Firefox and Safari, and is under 10 MB.
- **D10 · Your own agent or ChatGPT plan in place of an API key · Simple · L ·
  P1.** Asked for by the user, 24 December. **Built (24 December), tried with
  stand-ins only: see "What there is" below.** The connection itself was
  there before: Claude Code, Claude Desktop, Codex or any MCP client can model a part
  on the person's own account, with no key (`docs/api/mcp.md`, D6). Making it
  was not easy. Only Claude Desktop had a button; Claude Code's command was
  pasted into a terminal; Codex had no command shown at all; the first-run
  window, where one chooses between a local model, an API key and "Not now",
  did not name it; nothing said whether it works; and for each part the
  person had to go to the agent and type the sentence.
  - **1. Chosen like any other model (S).** The first-run window gets a fourth
    choice, "An AI app you already have": Claude Code, Claude Desktop, Codex,
    on your plan, no API key. Picked there or in Settings, it is the default
    for every new scan. Where a run stops for want of a key, it is offered.
  - **2. One Connect button for each (M).** The app looks for the agents on
    this computer and shows a row for each: found or not, connected or not,
    and **Connect**, which does it by the agent's own command:
    `claude mcp add --scope user`, `codex mcp add` (one entry serves Codex's
    app, command line and editor extension), and the extension for Claude
    Desktop. Never by writing in their files. An entry that points to an old
    install is mended, **Disconnect** takes it out, and the app's removal says
    what is left. An agent not found has its download page. Anything else has
    the command to copy, as now. Cursor, VS Code and Gemini after these.
  - **3. Said to work (S).** After Connect the app starts its own MCP server
    as the agent would and asks for its tools, then shows "Ready". When the
    agent first calls, "Connected: Claude Code". A failure says what to do in
    one line: not signed in there, the app moved, the engine's note not yet
    agreed to.
  - **4. No sentence to type (M).** A prepared scan shows **Open in Claude
    Code** or **Open in Codex**: the person's own agent opens in a terminal
    window with the request in it, for this job, and they watch it there. The
    app's four tools and the scan's are all it is started with, where the
    agent has a way to say so. The part shows who is modelling it and each
    step, and Studio's "Ask for a change" has the same button. The 30 minutes
    a job waits are counted down on the page, with "go on without it".
  - **5. Continue with ChatGPT (M; after 1 to 3).** OpenAI lets an open-source
    app that runs on the person's computer sign them in and use their ChatGPT
    plan (its "token sharing" pages, read 24 December). Then the app's own
    model route runs on the plan: no key, no agent to install, nothing to
    open. The tokens are kept as the API keys are, and "Sign out" deletes
    them.
  - **What the makers allow** (read 24 December; read again before building).
    *Anthropic:* a product may not offer Claude's sign-in, nor hold or pass on
    its tokens, so there is no "Continue with Claude"; the person signs in to
    their own Claude Code. Its pages do not say whether an app may start that
    Claude Code itself. So 4 opens it in the open at the person's click, the
    app never runs it unseen (`claude -p`), and the question goes to Anthropic
    before 4 is released. *OpenAI:* paid or hosted apps are sent to a form, so
    the app's commercial licences need an answer before 5 is released to
    their holders.
  - **Said plainly.** It uses up the plan's own limits, and stops when they
    are reached: the part is kept as far as it got, and the app offers to go
    on another way. What it costs is not shown as $0 but as "on your plan".
    The scan's measurements and pictures go to that agent's maker, as with a
    key: the consent text says so.
  - **What there is (24 December).** *1:* the first-run window's fourth choice,
    the same in Settings, and the button on a part that failed for want of a
    key. Scans nobody is there for (the inbox, the command line) keep the
    app's own model. *2:* the rows, Connect, Disconnect and the mending
    (`ownagents.js`); the command is shown before the press, the agent's
    settings file copied first, a server of the same name that is not this
    app's never touched. Claude Desktop is by its extension, and taken out in
    Claude Desktop itself. The Windows uninstaller says what is left; the
    Linux packages have no such message, the README does. *3:* "Ready",
    and what to do where it is not. *4:* Open in Codex on the part and in
    Studio, who is at it, each step, the 30 minutes and "Go on without it".
    macOS has no Open button yet. **Open in Claude Code is built and switched
    off** (`MAY_OPEN`) until Anthropic answers; "Copy the request" stands in
    its place. *5:* the sign-in, the tokens' keeping and renewal, Sign out and
    a turn on the plan (`chatgptplan.js`), as OpenAI's pages have them, but
    **switched off**: no button, no route, in no list of models. It waits for
    OpenAI's answer and a first real sign-in, and those pages do not say
    whether tools and pictures may be sent, which a part needs.
  - **Not tried.** No real Claude Code, Claude Desktop or Codex was connected,
    opened or signed in to, and no part was modelled through one: the tests
    use stand-ins that answer as the makers' pages say. Left for the owner:
    the "Done when" below, on Windows and Linux, and the extension's install
    dialog (D6).
  *Done when:* on a clean Windows and a clean Linux, with Claude Code or Codex
  installed and signed in, a person who has never opened a terminal goes from
  the first-run window to a finished part with no key, nothing pasted and
  nothing typed; connecting takes one click and under a minute; Disconnect
  leaves the agent's settings as they were; and the same bench part comes out
  within its tolerances through Claude Code, Codex and the ChatGPT plan.

## E. What users of these programs ask for

Read off the vendor pages and the reviews they quote; most of it Scan2CAD Local
already answers, and what it does not is in the list above.

| Asked for | Where it stands |
|---|---|
| Lower price, no subscription | Local, your own model or the built-in route at no cost. Keep it so. |
| Less to learn than Design X | Simple, the built-in route, Ask for a change, what the part is for (C1), the guide (C6). |
| Editable CAD with history, not dead solids | Feature tree, parameters, FreeCAD and Fusion scripts; D1, D2. |
| Proof the model matches the scan | Deviation map, bands, inspection PDF; live while numbers change. |
| Check a part against its CAD | Yes, by best fit (B3) or by datums and limits (B7). |
| Scans that are hard (shiny, dark, partial) | Scan check, inferred regions, hints; B4, B5. |
| Organic and cast shapes | Freeform pieces on a base of profiles (A6); AI model for the rest. |
| Sheet metal and flat patterns | The blank as a DXF with its bend lines (A4). |
| Works with any scanner's files | Meshes and point clouds; B6 for E57 and LAS. |
| Keeps parts private | Everything local; your own agent over MCP. |

## Parity at a glance

| | Design X | QuickSurface | Revo Design | scan2stl | Scan2CAD Local, 24 December |
|---|---|---|---|---|---|
| Regions / primitives from the scan | yes | yes | yes | — | yes (A1), edited by hand in Studio (`PARITY.md` X4 to X6) |
| Sketch from a section, auto-fitted | yes | yes | Pro | flat parts | yes, automatic; its pieces edited over the cut |
| Mesh sketch in 3D | higher tiers | yes | Pro | — | no |
| Auto surfacing of organic shapes | yes | yes | yes | — | pieces on a base; whole parts where they close (A6) |
| Patterns, mirror | yes | yes | Pro | repeats for repair | yes (A2) |
| Variable round, chamfer | yes | yes | Pro | rounds, chamfers | rounds read along the edge; chamfers even |
| Flatten, sheet metal | yes | — | Pro | — | blank DXF with bend lines (A4) |
| Live deviation while modelling | yes | yes | yes | against the photo | yes |
| History into another CAD | LiveTransfer | native files | Parasolid | — | FreeCAD and Fusion scripts; a SOLIDWORKS macro, not run yet (D1) |
| Check against a CAD part | yes | yes | Revo Measure | — | yes (B3, B7) |
| Scale from calipers, calibration | — | — | — | yes | yes |
| AI modelling, your own agent | — | AI surfacing | announced | assistant | yes |
| Local, no subscription | perpetual, costly | licence | licence | self-hosted | yes |
| IGES | yes | yes | yes | — | on hold |

The table is from published pages, not from using the programs; check a row
against the program itself before relying on it.

## The order

1. **Phase 1 (P1, about two weeks):** B1 scale from calipers, C1 what is this
   part for, A1 regions, A2 patterns and mirror, B3 inspect against CAD, C2
   see a change first, D1 SolidWorks macro (after the Fusion script is run once),
   D6 one-click agent setup, C6 the guide. Done on dev: B1, B3, C1, and D4
   with it (22 November); A2 in part: patterns of holes made exact, not
   yet a pattern feature with its count, nor mirroring. Then D1, D6, A1, C2
   and C6. Then A2's pattern feature and mirroring (23 November): phase 1
   is done.
2. **Phase 2 (P2):** A4 flat pattern (engine first), A3 draft, A5 gears, B2
   calibration, B4 brush, B5 plain-words scan advice, C3 live deviation, C4
   sketch editor, C5 versions, C7 keyboard and several parts, D4 cutter DXF,
   A8 measured on the bench. Done: D4 (with C1), A8 (measured; seeding stays
   off), A3, B5, A4, A5, B2, B4, C7, C5, C3, C4, and B6 and D2 from phase 3: phase 2 is done.
3. **Phase 3 (P3):** A6 mixed surfaces, A7 variable rounds, B6 E57 and LAS,
   D2 Fusion add-in, D5 scan2stl, D7 printers. Done: B6, D2, A7 (rounds), A6
   (pieces on a base) and D7; D5 is dropped: phase 3 is done.
4. Throughout: PLAN.md's open items: SEC-5 (a setting on GitHub), BUG-6 (a
   run with an OpenAI key), UX-10, and REL-1, which waits on the first signed
   release (updates come from the GitHub releases since 23 December).
5. **Phase 4 (added 23 December, from a review of every open plan):** B8 a
   scan added to a part already built, B7 inspection by datums and limits, D8
   a drawing of the part and A9 several parts from one scan are built. Left:
   A10's proof with a paid model, its photos built; D10 your own agent or
   ChatGPT plan in place of an API key; D9's copy opened in Firefox and
   Safari; and what A2 to A7 and D7 say they do not do, looked through on 24
   December: most of it is the engine's. Their places are in `FEATURES.md`. The window's own items are `STUDIO.md`
   phase 5 (W41 to W72), the cleanup's `CLEANUP.md` phase 8 (K80 to K94).

## Decisions (22 November 2026)

1. **scan2stl stays separate:** ideas only, as with PartWeaver; scan2stl is
   read, never changed. D5 is dropped; B1, B2 and D4 port its ideas here.
2. **SolidWorks is the next CAD:** D1 is a SolidWorks macro; Onshape and
   Inventor wait. **Said again on 25 December (D1):** SOLIDWORKS first;
   Onshape only if you or a customer needs it.
3. **Inspection (B3) is a first-class use** beside modelling: C1 offers it,
   and it has its own report.
4. **The A8 bench run goes ahead** (about $8 with GPT-6.1 Sol).
5. **A reader for E57 and LAS may be added** (B6): one with a permissive
   licence, named in the commit and the third-party notices.

## Sources

- [GoEngineer: Geomagic Design X features](https://www.goengineer.com/en-us/blog/geomagic-design-x-features-and-tutorials)
- [Hexagon: Geomagic Design X](https://hexagon.com/fi/products/geomagic-design-x)
- [MatterHackers: Design X plans compared](https://www.matterhackers.com/store/l/geomagic-design-x-software/sk/MPEWMVLJ)
- [3D Wonders: Design X, from entry level to pro](https://3dwonders.com/blogs/guides/a-complete-guide-to-geomagic-design-x-reverse-engineering-software-from-entry-level-to-pro)
- [3D Wonders: QuickSurface in 2026](https://3dwonders.com/blogs/case-studies/how-reverse-engineering-with-3d-scanning-quicksurface-works-in-2026)
- [Siemens: QuickSurface integrates Parasolid](https://blogs.sw.siemens.com/plm-components/quicksurface-integrates-siemens-parasolid-3d-scan-to-cad-and-beyond/)
- [Revopoint: Revo Design](https://www.revopoint3d.com/pages/revodesign)
- [MatterHackers: Revo Design Pro](https://www.matterhackers.com/store/l/revo-design-advanced-cad-software-for-reverse-engineering/sk/MPMSRKER)
- [80.lv: MIRACO 2 and automated scan-to-CAD](https://80.lv/articles/revopoint-s-miraco-2-combines-portable-3d-scanning-with-automated-scan-to-cad)
- [GoMeasure3D: affordable scan-to-CAD tools](https://gomeasure3d.com/blog/3-affordable-scan-to-cad-tools-not-just-for-cad-specialist/)
- [AlternativeTo: Geomagic Design X](https://alternativeto.net/software/geomagic-design-x)
- scan2stl's README and TODO, at github.com/Uname-a/scan2stl (private).
