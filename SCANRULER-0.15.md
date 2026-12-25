<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: what ScanRuler 0.15.0 brings, the plan

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 12 December 2026. Banana Scan took in ScanRuler 0.11.3 to 0.15.0 (its
pull request 67), and the app's pin moved to that merge the same day
(`594abaf`, engine `6fe34e3`). This file is what the app does with ScanRuler's
scan-to-CAD work from those versions: what it has as it is, what it has to
change to use, and what is still to check. Ids `SR1` to `SR13`; `SR14` was
added on 23 December.

**Where it stands.** The pin is moved and benched (SR1, SR2), and SR3 and
SR4 are done and SR10 is checked: nothing to fix. SR5, SR6 and SR7 are built.
SR7 and SR12 are run (24 December). Left: SR9 and SR14 with `CLEANUP.md` K90;
SR5's run in the engine; a paid run for SR6, and SR13 with it. SR8 and SR11: not now (24
December).

How sure each item is: **run** (seen on the new engine), **read** (followed in
the engine's and the app's code, not run), **to check**.
Priorities: **P2** soon, **P3** when convenient. Nothing here holds a build.

## Done

- [x] **SR1 · run · The pin is at the merge.** `engine.json` names `6fe34e3`.
  On it: the engine tests, 24 pass; the built-in route on the plate, 8 of 8
  sizes and a 100 % fit; on the fridge bracket, 84.7 % within 0.1 mm
  (`594abaf`).
- [x] **SR2 · run · The engine's new tools are in the model's guard.** Nine
  tools the app had not reviewed are in `enginetools.js` `REVIEWED`:
  `deviation_pre_deform` (writes a file), Stretch, Magic extend, Smart scale,
  find patterns, and Mesh Doctor's four (`594abaf`).

## What the app has as it is

Nothing to change: these are in the engine the app now runs. All **read**.

- **A cone fits a chamfer** (0.13.0). The centre, radius and taper are solved
  together; on short chamfer arcs the old fit went far off. The face fits of
  `regions.js` and the cones of `facefeature.js` use it.
- **Rounds on a curved edge read true, and one radius fits on a curved foot**
  (0.12.0). `rounds.js` and `details.js` read rounds and chamfers through
  `reverse_body_fillet_read`: fewer "cannot be one number" refusals, and a
  radius within 0.3 % where it was up to 4 % off.
- **The kernel refuses a broken result** (occt-wasm 5.27.0). A fillet, a
  chamfer, a shell, an offset or a thickening that comes out broken or empty
  is refused; before, the broken body went on to the next step. The
  moulded-shell route and the rounds gain most.
- **A failed shell names the creases and slivers first**, and **a sketch's
  answer names joins a hair off tangent** (0.13.0). Both reach the AI model in
  the answers it already reads.
- **A cylinder too scattered to fit is read from slices**, and a hexagon taken
  for a round is said as one (0.12.1). `regions.js` asks for a cylinder where
  strips read as one; a refusal there is passed over as before (SR7 uses it).
- **Move face keeps a wall's draft** (0.14.0): a change in words that moves a
  face no longer leaves a step under it.
- **The guides** the model reads (`guide_read`) say all of the above, the
  extent *From a body* and a region's own tolerance included.

Cleared, with no change needed:

- **A change's answer lists 40 faces and edges in all**, not 20 a body. The
  built-in route adds with `detail: 'none'` and reads faces from
  `reverse_body_describe`; no code reads them off a change's answer.
- **The agent server keeps its folders per port.** The app's engine on 7417
  starts with none; each job opens its scan through it, and the engine tests
  and the bench wrote their files (SR1).

## To change in the app

- [x] **SR3 · P2 · run · The CAD-script export refuses extrudes the engine
  now builds.** `server/src/cadscript.js:445-466` writes an extrude *between
  two planes* only when its sketch lies between them, and one *to a plane*
  only when the plane lies in front of the sketch: the old engine built the
  other cases wrong, so the export called them missed. The engine now keeps
  what lies between the two planes wherever the sketch is, and runs towards
  the plane whichever side it lies on (`engine/plugins/reverse/core/build.ts`,
  "seen from midway"). **Fix:** between two planes, the span is the two
  planes' distances from the sketch, whatever their signs; to a plane behind
  the sketch, from `from` back to the plane. Keep the refusals for a plane
  that runs along the extrusion and for two planes that are one. **Done
  when:** `cadscript.test.js` has a sketch on one of its two planes, one to
  the side of both, and a plane behind its sketch, each built in the engine
  and exported with the same ends.
  **Done 12 Dec:** between two planes the span is the two distances, whatever
  their signs; up to a plane behind the sketch, from the plane up to the
  start, which takes the start's expression at that end. Still left out,
  each as the engine leaves it without an end or without a side to see it
  from: a plane between the sketch and the start, a plane the extrude
  starts on, and the sketch's own plane. Five cases built in the engine
  with the same ends as the scripts (`engine.test.js`); `cadscript.test.js`.
- [x] **SR4 · P2 · run · A round has no time limit of its own.**
  `server/src/rounds.js:226` (`add`) and `mouldedboxes.js:204` add fillets
  with the engine's 300 s a step. `reverse_feature_add` now takes `limit`
  (seconds): past it the step is stopped and the feature suppressed, and the
  answer names the earlier rounds its edges ran into. **Fix:** give the
  built-in route's rounds a limit (start at 60 s; read the bench's longest
  round first), and take a stopped round as a failed one: removed, and said in
  the log with the rounds it met. **Done when:** a test with a round stopped
  at its limit, and the bench's times no worse.
  **Done 12 Dec:** rounds and chamfers of the built-in route are added with
  `limit: 90` (`rounds.js` `addEdgeFeature`, `EDGE_LIMIT_S`; the longest in
  the jobs kept here took 26 s), in `rounds.js`, `mouldedboxes.js` and
  `details.js`. Found on the way: the engine answers a stopped round by
  failing the call and leaving the feature in the tree suppressed, which the
  app took for a call refused and left there, at the engine's own 300 s too.
  It is now looked for and taken off. Tried with the engine: a round given
  1 ms is stopped and off the tree, the same round given its time builds
  (`engine.test.js`); `rounds.test.js`. Not run: the bench, since the limit
  changes nothing for a round that builds.
- [ ] **SR5 · P3 · read · An extrude to a body or from one is not in the
  CAD-script export.** `cadscript.js:467` writes extents `distance` and
  `symmetric` (and SR3's two) and lists every other as missed. *From a body*
  is new (0.12.1): a boss or a fitting that stays joined when the part under
  it changes, and the guide now tells the model to use it. *To a body* was
  missed before too. **Fix:** write both as the target program's own "to
  object" extent where it has one (Fusion, SOLIDWORKS), and as the distance
  the engine found at the last build where it has none. **Done when:** a part
  with one of each exports and builds in Fusion (the self-test script).
  **Built 13 Dec:** the engine keeps no number for the end it finds: it
  finds the body again each build. `readTree` reads it off the edges the
  extrude made, on the body as it stood just after it (`foundEnd`): up to a
  body, the far ends of its sides, which have to be one; from a body, the
  deepest, where the engine starts. Fusion: its own To object
  (`ToEntityExtentDefinition`, `runner.py` `up_to`) from the typed end.
  SOLIDWORKS: Up To Body (`ExtrudeTo`, end condition 7). Neither has an
  extrude *from* a body, so one is the same extrude turned round: from its
  typed end back to the body. FreeCAD: the distance found; where there is
  none (a curved or slanted skin, or not read), the step is named in its
  macro alone. `cadscript.test.js` (one of each in all three scripts, a
  distance not known, a curved skin); `fusion_addin_test.py` (the runner's
  calls). Not run: neither script was built in its program (Fusion is on this
  machine, `ROADMAP.md` D2; SOLIDWORKS is not), nor was the engine, whose
  edges `foundEnd` reads. Left: the part with one of each, built in Fusion.
- [ ] **SR6 · P2 · read · A region's own tolerance is not seen by the app.**
  A region of the plan can carry a `tolerance` and a share `withinT` of its
  own (0.12.1; a nut at ±0.3 mm on a form held to ±1), and
  `reverse_body_review` scores each under `regions`. The app keeps and
  reports the whole part's score alone (`agent.js` `keepBest`, the report).
  **Fix:** (1) the brief's step 3 (`agent.js:137`) says to give a region of
  small features its own tolerance; (2) the best part kept is the best by the
  plan's verdict, regions included, not by the one share; (3) the report
  lists the regions that fell short, each at its tolerance. **Done when:**
  one real-model run on the lock part with a region at its own tolerance, and
  the report shows it. Costs a run.
  **Built 13 Dec (f367db9):** (1) the brief's step 3; (2) `ownregions.js`
  `partBetter`, used by `keepBest` and `keepBestOfRun` (the last part read
  by a review with a 30 s volume compare); (3) the report's rows, one a
  region, the short ones in bold, in all ten languages. Left: the real-model
  run on the lock part (with SR13).
- [x] **SR7 · P3 · run · A hexagon is built as a round, or passed over.**
  `element_fit` now refuses a hexagon as *not round: 6 flats round the axis*,
  with its size across flats, its corners and its axis
  (`engine/src/core/fit/fitCylinderFromSeed.ts:165`). `regions.js:413` passes
  a refused cylinder over. **Fix:** read that refusal and build the hexagon: a
  polygon sketch across the flats on the axis' plane, extruded over the
  strips' length, a boss or a pocket by the side it faces. **Done when:** a
  test part with a hex boss and a hex socket builds both, within T.
  **Built 13 Dec (2a68b56):** `regions.js` `conesAndSpheres` asks a
  scattered round run for a cylinder first where its strips all face square
  to its axis (`couldBePrism`); the refusal's flats are read (`flatsIn`) and
  six of them are a hexagon face (`hexagonFace`), a boss or a socket by the
  way its strips face. Another count, or words that cannot be read, are
  passed over as before and logged. `facefeature.js` `hexagon` builds it:
  the sketch's polygon, six sides across the flats, on the plane square to
  the axis, extruded over the strips' length, joined or cut. The brief and
  the Regions tool say it (two new texts, ten languages); `regions.test.js`
  with the engine's answers faked. Not run: the engine. The test part built
  within T is left, and the polygon's arguments are read off the engine's
  schema, not tried.
  **Run 24 Dec** on a bench part of its own (`hexes`: a boss 13 across flats
  and a socket 8 across, both leaning 25°). On a clean scan the refusal never
  comes: each flat is a flat face of its own, and no hexagon was read. So six
  flat faces a sixth of a turn apart round one axis, as far from it, are read
  as the hexagon too (`regions.js` `hexagonsOfFlats`), its ends off the
  flats, a cap or a floor. Read: 13.0 and 8.0 across. Both built on a plain
  plate as the Regions tool builds them: 99.8 % of the scan's points within
  ±0.1 mm, the one place over it the marker dot. The tool's own button tried
  in the page for the socket. Left: the built-in route does not build
  them by itself (it drills the socket as a round hole and makes the boss a freeform
  piece, 3 of 6 sizes); the refusal's route, for a worn hexagon read as
  a round run, still has not met the real engine.

## New outputs

Decided 24 December: SR9 yes, built with `CLEANUP.md` K90; SR8 and SR11 not
now, as nothing waits on them.

- [ ] **SR8 · P3 · A pre-deformed STL.** `deviation_pre_deform` writes the
  part moved the opposite way to how a print of it came out, so the next
  print comes out as drawn. It needs a scan of the printed part beside the
  CAD: a second kind of job ("compare a print with its model"), not a step of
  scan-to-CAD. Worth building only if clients print the parts.
- [x] **SR9 · P3 · A printable copy at another scale with walls that print.**
  `mesh_smart_scale` scales a part and thickens the walls the scale took
  under a limit. **Built (24 December)** as a mesh step of the cleanup page
  (`CLEANUP.md` K90), not beside `printable.js`: it makes a file of its own
  (`…_scaled_50pct.stl`, a 3MF too where one is asked for), last, from the
  finished mesh, which stays the part's size and is what goes on to CAD. The
  scale is in the name and in the STL's header, so a copy taken in as a scan is
  told for one even renamed, on the page and in the run's warnings; a 3MF
  renamed is not. Over 5,000 triangles the mesh is first made lighter, to
  0.01 mm on the copy (99.9 % of the tray's came within 0.012 mm): the engine
  measures each wall against all others. *Measured on the pinned engine:* a tray 60 × 40 × 20 mm with walls of
  1.2 mm, at 50 %: 30 × 20 × 10 mm, closed, its walls 0.80 mm on average (0.60
  without thickening), 0.14 % of the readings under 0.78 mm; its faces moved by
  up to 0.2 mm; 13 to 20 s, on a mesh of 18,176 triangles that had no answer in
  over 6 minutes before it was made lighter. The copy has 657,000 triangles. Not tried: a
  real scan with thin walls, a print of one.
- [ ] **SR11 · P3 · A known diameter held in a fit.** A cylinder can be fitted
  with a diameter held (a dowel, a reamed bore). A hint that gives one
  (`hints.js`) could hold it. With SR13, part of "a part of known size" (K47).

- [x] **SR14 · P3 · read · The mesh tools reach no person.** Added 23
  December by a review of every open plan. Stretch, Magic extend, Smart
  scale, the mesh's offset, shell and boolean are in the model's guard
  (`enginetools.js` `REVIEWED`, SR2) and under Studio's All tools, where
  they act on the scan a part is measured against. Nobody cleaning a scan
  for a printed copy can use one: the cleanup page's mesh steps are eleven
  of its own. `CLEANUP.md` K90 makes each a mesh step there, and takes SR9
  with it. **To check first:** ScanRuler's later versions also find a
  mesh's bores and resize one (`mesh_find_bores`, `mesh_resize_bore`);
  neither name is in the app or in the engine checked out here. Whether
  the pinned engine has them is read off its own tool list, and the guard's
  test fails for a tool not reviewed, so they are reviewed before K90 uses
  them. **Built (24 December)** with K90. The pinned engine (e9fc3e7) lists
  both, and both are reviewed. They are used only where the engine has them:
  the form lists the round holes and bosses found on the finished mesh. On a
  made-up block meshed at 0.6 mm: a hole of 8 mm found at 8.000 mm, made 9,
  found again at 9.000 mm, the mesh closed. A CAD mesh cut into finer triangles
  (three times over) had none found.

## To check on the new engine

- [x] **SR10 · P2 · run · An open scan keeps the winding of its file.**
  The engine turned a scan over by the volume its triangles enclose, which an
  open scan does not have; it now turns only a closed mesh (0.12.2). A
  one-sided scan that used to be turned, rightly or wrongly, opens as its
  file says. **Check:** the open Revo scans in `testdata/revo` through the
  built-in route, against their runs on the old pin. **Done when:** none
  comes out inside-out, or `prepare.js` turns the ones that do.
  **Checked 12 Dec: nothing to fix, and nine scans the better for it.** Of
  the 82 mesh scans under `testdata` (59 open), the old rule turned nine
  over and the new one turns none: all nine are open Revo meshes. Each was
  read two ways that do not use the enclosed volume: its winding against the
  normals the scanner stored in the file (99.7 % of the area agrees, or
  more), and rays from 3,000 triangles along the winding normal and against
  it (fewer hit the part again along it in eight; the ninth is a sheet,
  1 % both ways). All nine are wound right in their files, so the old engine
  was turning them inside-out, and what was run on them before the pin moved
  was run on a part facing inward. The other 55 Revo meshes read the same
  way: none is wound wrong in its file. With the engine: the shoe scan of
  `fac429a2`, one of the nine, opened with 1,212 of 1,212 sampled normals
  agreeing with the stored ones. The nine: `28772269`, `2e8df7b4`,
  `476792f2`, `59c08636`, `63920be9`, `87d7cd26`, `b33f7c38` (both meshes)
  and `fac429a2`. The cap part (`cap(0.30mm).ply`) is closed and was not
  among them.
  **Two of the nine run again, 13 Dec**, on the built-in route in a scratch
  app on the new pin: each as its file winds it (as the new engine opens it)
  and turned inside-out (as the old engine did). Share of the scan within
  ±0.1 mm / ±0.25 mm by the deviation readings:
  - `63920be9` (long bar): 76.9 % / 82.0 % the right way out, 70.3 % / 79.9 %
    inside-out; the profile kept 70.4 % against 64 %. Better the right way out.
  - `2e8df7b4` (moulded tray): 15.1 % / 26.4 % the right way out, 17.7 % /
    35.6 % inside-out; the profile kept 8.7 % against 10.2 %. Both beyond the
    built-in route, and no better the right way out. What did change: right
    way out, the freeform body and the surface network are tried and each runs
    to the engine's 600 s (`reverse_freeform_body`, `reverse_network_auto`),
    and in a second run the review did too (`reverse_body_review`), so the job
    took 29 to 60 min against 15. Inside-out, the freeform body was refused at
    once (8 holes through the region).
  **A shorter limit from the app: tried 13 Dec, and not kept.** None of the
  three takes a limit; the engine gives each a fixed 600 s
  (`COMMAND_TIMEOUT_MS`). The app's only lever is `reverse_build_stop`, sent
  while the call runs. On the tray's checkpoint: the surface network is in a
  kernel build and stops, but its call still took 311 s with the stop at 30 s;
  a freeform slab caught at 15 s, while the kernel tessellated it, took 237 s,
  where left alone it finished at 50 s at 90 % within ±0.1 mm. A stop outside
  a build step suppresses nothing, so the kernel, started again, rebuilds the
  part with the same feature in it. While a freeform body fits (not builds)
  there is nothing to stop. The review only reads. So the fix is the engine's,
  in Banana Scan: `reverse.freeform.body` and `reverse.network.auto` taking a
  `limit` as `reverse.feature.add` does (the feature suppressed when stopped),
  and the review's sampling heeding the command's stop signal.
  **Made in Banana Scan, 13 Dec:** branch `feature/surface-limits`
  (d200446), merged since (pull request 71). `reverse.freeform.body` and `reverse.network.auto`
  take `limit`, which holds the build outside its steps too (the body
  suppressed when stopped); `reverse.body.volume_compare` takes `limit` and
  gives up inside the mesh worker; the review holds its volume compare to
  300 s or its `limit` and answers without it past that. On the tray: the
  network with limit 30 ended in 120 s (kernel restart included), the review
  with limit 60 in 92 s, `volume` null. Merged (banana-scan PR 71) and pinned 13 Dec at d0b9333 (a137340).
  **The app passes them, 13 Dec:** freeform bodies (whole, slabs, pieces on a
  base) and the network 180 s each (`SURFACE_LIMIT_S`, slabs within their
  12 min), a stopped body taken off (`limitedCall`); the looser-T review's
  volume compare 30 s; the final review keeps 300 s and logs `volumeWhy`.
  The open tray's checkpoint: surfaces left off in 564 s, against 1200 s
  and more. The to-do this closes: pass `limit` in `details.js` and `freeform.js` and to
  the reviews in `pipeline.js`, and take a stopped body off the tree as
  `addEdgeFeature` does.
- [x] **SR12 · P3 · run · New refusals in the built-in route.** A profile
  whose pieces do not meet end to end is refused, naming the pieces, where a
  sheet used to lose faces without a word; a shell that opens nothing is
  refused. The plate and the bracket pass (SR1). **Check:** the rest of the
  bench set once, reading the log for "do not meet" and "opens nothing".
  **Run 24 Dec** on engine 0.15.11: shaft, flange, bolt, wedge, corner, link,
  block, housing and the new `hexes`. Neither refusal in any log. `linklug`
  and `hexplate`, a link and a plate again, were not run.
- [ ] **SR13 · P3 · to check · The lock parts with the AI model.** test10-lock
  and test11-lock ran on the old pin on 12 December. One run on the new one
  says whether the new answers (the shell's creases, a round's limit, a
  region's tolerance) change what the model does. Costs a run: with SR6.
