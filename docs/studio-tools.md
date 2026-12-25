<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Studio's tools, each seen to work

Engine: Banana Scan 0d14595 (ScanRuler 0.15.11). Run of 2026-12-25: every answer
as on `a37e1fa`, to the last digit shown. The table joins runs made on two branches that
day; it has not been run whole since they were joined.

Eighty-four of the ribbon's tools were each run once to an OK on a made-up part,
and the part was then put back as it was. A tool that cannot do its work would
stand here with the reason; in this run there is none. The other 30 are not
tried here: aligning in one box, measuring, writing a STEP, selecting, the
regions, and what is made from them. They work in the page, or put several of the engine's tools together.

Run it again after the engine moves, or after a change to the ribbon or to a
tool's box:

    node server/scripts/studio-tools.mjs http://localhost:7410

The app must be running, with its engine started. The run takes some minutes
and calls no AI model. It makes two parts, removes them at the end, and prints
the table below. `--only=sweep,shell` runs some of the tools, `--keep` keeps the parts.
A tool fails if it gives no answer, or an answer that is not right for the
part: a wrong volume, radius or count.

## The parts

Both are made in `server/bench/toolpart.js`.

- **The plate**: 120 × 70 × 8 mm with a bore, a slot, one round corner, a ball, a cone,
  a threaded post (M12), a gear, a bent bar and a smooth lump. The finished
  part is only the plate and its bore, so there is something left to model.
- **The pebble**: a small smooth body, for the patch network alone.

## What each tool answered

| Tab | Tool | Engine tool or kind | Tried on | Answer |
|---|---|---|---|---|
| Scan | On a CAD part or scan | the page’s own | the plate’s own scan as the reference, turned a quarter about Z and 30 mm up: three pairs, then closely | RMS in mm 0 |
| Scan | On reference points | `align_references` | the ball held every way, two places on the top along Z, one on a side along Y | RMS in mm 0 |
| Scan | Zero, Z and X by hand | `align_frame` | the ball as the zero point, the plate’s top as Z | move along X in mm 44.999 |
| Scan | Check the scan | `scan_qa` | the plate’s scan | holes, noise and thickness read |
| Scan | Inspect the mesh | `mesh_inspect` | the plate’s scan | its triangles counted |
| Scan | Find faults | `mesh_doctor` | the plate’s scan | the kinds of fault counted |
| Scan | Thickness | `thickness_measure` | the plate’s scan | the walls measured |
| Scan | Flat regions | `scan_segment` | the plate’s scan | 271 flat faces found |
| Scan | Curvature | `scan_curvature` | the ball | the bend at a point read |
| Scan | Outline | `scan_outline` | the plate from above | 4 loops |
| Scan | Height map | `scan_heightmap` | the plate from above | a picture |
| Scan | Repeats round an axis | `scan_pattern` | the gear | count 18 |
| Scan | Draft of the walls | `scan_draft` | the plate’s scan | 12 walls |
| Scan | Gears | `scan_gear` | the gear | teeth 18 |
| Scan | Read a thread | `reverse_thread_read` | the threaded post | pitch 1.741 |
| Scan | Tube centreline | `reverse_scan_tube_trace` | the bent bar | bend radius 9.998 |
| Reference | Fit a plane | `element_fit` | the plate’s top | normal along Z 1 |
| Reference | Fit a cylinder | `element_fit` | the bore | radius 5 |
| Reference | Fit a cone | `element_fit` | the cone | half angle 19.656 |
| Reference | Fit a sphere | `element_fit` | the ball | radius 9 |
| Reference | Fit a slot | `element_fit` | the slot | length 18.001, width 6 |
| Reference | Fit a circle | `element_fit` | the bore’s rim | radius 5.2 |
| Reference | Line | `element_construct` | two fitted points | Line 1 |
| Reference | Point | `element_fit` | the plate’s top | Point 1 |
| Reference | Round by numbers | the page’s own (`element_construct`) | a cylinder, a cone and a ball by their numbers | half angle 15 |
| Reference | Curved patch | `scan_fit_surface` | the lump | read as a dome |
| Reference | Construct | `element_construct` | a fitted plane | Plane 2 |
| Reference | Curve | the page’s own | the middle of the bent bar, from two clicks | tube’s size 5.993, length 56.208 |
| Reference | Coordinate system | `align_system_add` | a name, zero at the fitted ball | zero along X in mm -44.999 |
| Reference | Dimension | `dimension_add` | the bore, from the underside and two sides | true position in mm 0.008 |
| Reference | Caliper | `dimension_caliper` | the slot, across | width 5.92 |
| Sketch | Sketch from the scan’s cut | the page’s own | the plate’s scan, cut at 4 mm | a sketch of 11 lines and arcs |
| Sketch | New sketch | kind `sketch` | the plate’s top | Sketch 3 |
| Sketch | Slices at several heights | `reverse_section_stack` | the plate’s scan | heights 3 |
| Sketch | Edit the sketch | the page’s own | the plate’s outline | a circle drawn in it |
| Sketch | Suggest relations | `reverse_sketch_candidates` | the plate’s scan, cut and fitted | 4 relations |
| Solid | Extrude | kind `extrude` | a circle on XY | volume in mm³ 67514.159 |
| Solid | Revolve | kind `revolve` | a rectangle beside Z | volume in mm³ 678.584 |
| Solid | Sweep | kind `sweep` | the bent bar: a circle and its path | volume in mm³ 1631.654 |
| Solid | Loft | kind `loft` | two circles, the cone’s ends | volume in mm³ 2565.634 |
| Solid | Hole | kind `hole` | the plate’s top | volume in mm³ 66345.487 |
| Solid | Screw hole | kinds `hole`, `chamfer`, `thread` | the block’s scan, then the block’s top | 2 × M6 counterbored read and made |
| Solid | Thin wall | kind `extrude` | two lines at a corner on the plate’s top | volume in mm³ 67251.682 |
| Solid | Rib | kind `rib` | a line from a block down to the plate | volume in mm³ 72763.682 |
| Solid | Thread | kind `thread` | a round post, Ø12 | an M12 thread cut |
| Solid | Gear | kind `gear` | the numbers read off the scan’s gear | a gear of 18 teeth |
| Solid | Sheet | kind `sheet` | a line across the plate | an open surface |
| Solid | Pattern | kind `pattern` | a small post | posts 4 |
| Solid | Mirror | kind `mirror` | a small post | posts 2 |
| Solid | Import a STEP | `reverse_import_step` | the plate’s own STEP | volume in mm³ 66571.682 |
| Solid | Variants | the page’s own | a flange with its bolt holes and thickness by parameters | three STEPs, volumes as by hand |
| Solid | Move onto the scan | the page’s own | the plate with a side 0.3 mm too far out | the farthest face moved, mm 0.299, volume in mm³ 66582.414 |
| Modify | Round | kind `fillet` | an upright edge of the plate | volume in mm³ 66528.761 |
| Modify | Round | kind `fillet` | a wall’s top, whole: 2 mm wide | volume in mm³ 565.699 |
| Modify | Round | kind `fillet` | where a block’s top meets two of its sides | volume in mm³ 6017.097 |
| Modify | Chamfer | kind `chamfer` | an upright edge of the plate | volume in mm³ 66471.682 |
| Modify | Shell | kind `shell` | a block, open at its top | volume in mm³ 2110.5 |
| Modify | Shell | kind `shell` | the same with a floor of 4 mm and a side of 3 | volume in mm³ 3123 |
| Modify | Draft angle | kind `draft` | a side of a block | volume in mm³ 5955.553 |
| Modify | Thicken | kind `thicken` | a surface fitted to the lump | a closed wall |
| Modify | Offset the body | kind `offsetBody` | a block | a larger block |
| Modify | Move a face | kind `moveFace` | the plate’s side | volume in mm³ 68491.682 |
| Modify | Delete a face | kind `deleteFace` | the bore | volume in mm³ 67200 |
| Modify | Replace a face | kind `replaceFace` | a block’s top, by a slope pulled from a line short of its sides | volume in mm³ 6480 |
| Modify | Split a face | kind `splitFace` | a block’s top, along a line across it | its larger half in mm² 288, volume in mm³ 6048 |
| Modify | Move the body | kind `moveBody` | a block | height in mm 18 |
| Modify | Combine bodies | kind `boolean` | the plate and a block | bodies 1 |
| Modify | Split | kind `split` | the plate, with an open surface across it | volume in mm³ 33600 |
| Modify | Cut by a plane | kind `cutPlane` | the plate, at 4 mm | volume in mm³ 33285.841 |
| Modify | Trim | kind `trim` | six fitted planes: the plate’s faces | volume in mm³ 67199.244 |
| Surface | Freeform body | `reverse_freeform_body` | the lump | a closed solid |
| Surface | Automatic surface | the page’s own (`reverse_network_auto`) | the pebble, evenly in 60 patches | 46 patches, closed |
| Surface | Fit a surface | the page’s own (kind `surface`) | the lump, its net turned by 30° | rms in mm 0.022 |
| Surface | Patch network by numbers | `reverse_network_create` | four curves on the plate’s top | 1 patch |
| Surface | Edit a patch network | `reverse_network_edit` | the network of four curves | a corner moved |
| Surface | Surface in a box | kind `surface` | the lump | rms in mm 0.017 |
| Surface | Extend | kind `extend` | an upright surface pulled from a line, its top edge | top in mm 25 |
| Surface | Untrim a face | kind `untrim` | the plate’s top, its bores closed, 5 mm past it | area in mm² 10400, holes closed 1 |
| Surface | Extract | kind `extract` | the ball’s fitted sphere | volume in mm³ 3053.666 |
| Surface | Wrap | kind `wrap` | a rectangle on the bent bar’s cylinder | a raised patch |
| Inspect | Fit against the scan | `reverse_body_compare` | the plate | the fit read |
| Inspect | Volume error | `reverse_body_volume_compare` | the plate | 8 places |
| Inspect | Review | `reverse_body_review` | the plate | the worst places, with a picture |
| Inspect | Read the rounds | `reverse_body_fillet_read` | the plate’s edge that is round on the scan | radius 4.994 |
| Inspect | Try a round’s sizes | `reverse_body_fillet_try` | a round on the plate | largest 5 |
| Inspect | Fit a feature again | `reverse_feature_refit` | a round of 3 mm where the scan has 5 | radius 4.994 |
| Inspect | Check the body | `reverse_body_check` | the plate | closed |
| Inspect | Cut at a plane | `reverse_body_section` | the plate | its outline |
| Inspect | Clearance | `reverse_body_clearance` | the plate and a block 4 mm over it | a gap of 4 mm |
| Inspect | Cutaway | the page’s own | the view | the view’s own, no tool of the engine’s: seen in the page |

80 of 80 answered, on Banana Scan 0.15.11.

"Tried on" says what the tool was given; what it needed first (a sketch, a
second body, a surface) was made for it.

## By hand in the page

The script sends what a tool's box would send, but it clicks nothing. These
were also run to OK in the page, on the same plate: Fit a sphere, Sweep, Shell,
Delete a face, Split, Trim, Thicken, Freeform body, Patch network by numbers,
Edit a patch network, Surface in a box, Wrap, Try a round's sizes, Fit a feature again.
Cutaway is the view's own and was switched on there.

What a click takes (`PARITY.md` X40) was tried on the bench bracket: the bar of
kinds, an edge's loop, windows both ways, the list of what lies under the
pointer, and seventeen edges given to one Round.

The accuracy panel (X29) was tried on the same part: a round and an extrude
dragged with it open, the tolerance and the range dragged on its bar, the worst
places, a face picked with "Only what I am working on".

The Shape panel (X30) was tried on a made-up cover with one round and one rib:
its six looks, the places it lists, the values under the pointer, a cutaway
through it, the round changed while it was open, and the accuracy panel opened in
its place and back. The wall read off the scan (X22) was tried in Shell and in
Thicken on the bench housing.

"Fit as meant" (X11) was tried on the bench flange: its twelve faces taken at
once, a wrong diameter typed, a relation left out, and what came of OK.

Extend (X21) was tried on the bench bracket in the window itself: a rim's edges
clicked in the view, its Loop, and an edge picked first and then the tool. The
engine's four new ways to construct (X10: a mean plane, the scan's furthest
point, a plane there, a line parallel through a point) were tried in the window
on the plate, by the menus of *Plane by…*, *Line by…* and *Point by…* and from
elements picked together, not through the Construct box.

"Cut and sew", "Fill an opening" and "Cut, keep a side" (X24) were tried in the
window on a made-up part of four planes, a cylinder and a domed top: six fitted
surfaces closed into a solid in one press, its STEP read back closed; the same
undone, done again and tried with nothing carried on; its top filled with a
patch; the solid cut by a surface, each side clicked in turn. Again with the
pieces shown: kept and dropped by clicks in the view and in the box; two sheets
sewn over a gap of 0.3 mm; an opening filled from its edges alone, touching and
tangent; a surface offset through *Offset the body*.

What holds a sketch, and *Size it all* (X14), were tried in Studio's window on an
outline fitted to the bench bracket: four pieces held by the scan alone, fully
held after two clicks, at 40 and 50 mm. The main window's editor has the same
code and was not run; Tab from size to size was tried by its tests alone.

The History's groups, dragging, *Hold the rebuild* and *Copy to a face* (X32) were
tried in the window on a disc with a pocket, its rounds and a hole: the four
copied to the other face, turned, the copy's depth changed alone; three changes
held and built once; a group dragged, and a drag the engine refuses.

The keys of the person's own (X42) and *Where is it here?* (X45) were tried in
both windows: a key given, one taken from another tool, S refused; saved, read by
Studio and by one open already; six of the two programs' names looked up on the
page and in the search.

*Align the scan* with a part modelled (X8) was tried in the window on a plate with
four holes: to a hole's centre and 45° round, by Quick, by symmetry, taken back and
done again, the part going along each time. *On a CAD part or scan* laid the scan on
a STEP of that plate with the part going along, then *Align the scan* took all
three along.

*On a CAD part or scan* (X9) was tried in the window after the engine came to hold
the reference. The M12's scan, turned by 50° and moved by 86 mm, was laid on its STEP by three
pairs clicked in the view, 0.022 mm at the most from the best fit; by three faces, 0.002 mm.
On the fridge bracket's scan with a block modelled, its CAD part as a mesh in
inches: the box asked for the unit, the reference moved to the scan and the scan to
the reference came to the same to 0.0001 mm, *On reference points* and *Quick* took the three along,
*Take it away* and Undo brought it back, and it was there when the part was kept and
opened again. A reference kept the old way, one with a part and one in a session left unsaved, stood
where it had, its faces still there to be picked. Cancel left nothing behind, while a file was read or the scan was being
laid too. With one of three pairs clicked 30 mm off the scan still came to lie within 0.01 mm of the best fit,
and the box says which pair it was; begun with every pair pulled 20 to 29 mm apart by the wrong one it lay wrong, and the box
says that less than half of what is near lies within the tolerance. On the M12 a mesh in metres, one a third of the part, one side of it as an open shell, one with
two more bodies beside it and a 3MF in inches were each laid where they belong; one forty times too large was laid
wrong with "only 18 % lies near", one of the wrong part or a thousand times too small was refused.

Whose fit is used where was settled on eight parts (four made ones, the M12 and the fridge bracket on their CAD parts,
the fridge bracket's scan and a fulcrum's on themselves), with 0.02 mm of noise, each whole, seen in a third, from one side,
changed in part and with clamps left on:

| Laid | Right, of 40 | Wrong and nothing said | Off the true place, mm: median, most | Time, median |
|---|---|---|---|---|
| By the engine alone (`mode: "auto"`) | 29 | 2 | 0.002, 0.97 | 7 s |
| By the app alone, as before | 38 | 1 | 0.004, 0.13 | 17 s |
| Which way round by the app, closely by the engine | 39 | 0 | 0.003, 0.14 | 16 s |
| The same again, with the app's rough search of 25 December | 40 | 0 | 0.003, 0.14 | 12 s |
| From four pairs a millimetre out, by the engine | 40 | 0 | 0.002, 0.14 | 0.9 s |
| From the same pairs, by the app, as before | 39 | 0 | 0.004, 0.13 | 4 s |

"Nothing said" is a wrong place with neither a second way round told nor little of the
scan on the reference. The one wrong of the third row is a bracket with a part of it changed: 40 % of it lay
near, and the box asks then whether it is the same part; it was right in the second run. The most is the fridge
bracket's own scan, a third of which lies 0.13 mm from where the whole does, by either fit. A scan in the
wrong unit was refused eight times of eight; the engine alone lays it somewhere.

The hand of the part is read place by place: how many lie within the tolerance in the mirror image alone,
and how many as the scan lies alone. Of eight parts laid on their mirror image, two are
their own mirror image and five are told. The eighth is the fridge bracket: its two hands differ by
less than 0.25 mm in a few percent of its places, and one place in twenty of its scan lies as far off its CAD part. The
points cannot tell it, laid right or wrong, so the box says for that part, either way round, that
the scan alone does not tell which hand it is. None of the parts laid right was called the other hand.

*Pattern of features* (X20) was tried in the window on a disc whose scan lacks
one of six holes, from "Repeats round an axis" to the pattern, the missing one
red and left out by a click in the view, and opened again to leave out another;
about a line pointing down; and on a pocket with its rounds, round an axis.

The *Mesh* tab (X34, X35) was tried in the window on two made-up scans, a block with a
dent, a boss and a rounded edge, and an open tube with a wavy rim: every tool of it,
the five new ones measured (`PARITY.md`, "Where it stands"); a sketch traced over the
dent, the dent brushed smooth, *Fit the sketch again*; the switch in the Accuracy
panel; undo and redo; *Update the part*, opened again, and Discard. Then on a
scanner's own mesh of 289 thousand triangles and on one of 3.4 million.

*Curve* (X15) was tried in the window on the plate, each of its seven ways: a place
dragged, put between and taken out, cancelled, undone, kept, opened again, saved and
opened again; and in the dark on a scanner's scan of a screw, five of them (places, a
sharp edge, a rim, two faces, a tube's middle). A tube's
middle from six clicks was swept with a circle; a bent duct, guides, a twist and
further sections by *Sweep*, guides and square ends by *Loft* (X17); holes and a post
along a curve; a surface and a face split along one, *Cut, keep a side* too. The six tools
it touches (curve, sweep, loft, pattern, split, split a face) were run by the script
on 25 December on Banana Scan `1aa1b48`: every answer as in the table.
Tried again that day on `a37e1fa`, by another hand: forty places, a drag over the scan,
undo with the box open, a curve that a sweep, a pattern and a split go by changed,
suppressed, moved and deleted, a part in inches, in the dark and in a small window, the
scan aligned again after, a part saved with all of it changed by its numbers and opened
again, and a sweep on a scanner's scan of a grip. What that found is under X15, X17 and
X20 in `PARITY.md`.

"Fit a surface" (X23) and "Draw a patch network" (X26) were tried on the bench
housing: a surface through its roof's region, the net and the reach dragged; six
patches clicked, changed and undone.

*Shell* with walls of their own, *Thin wall*, *Rib* and *Round* over a whole face and
between faces (X22, X19, X18) were tried in the window on a made-up tray (walls of
2, 4 and 5 mm, a rib with 1.5° of draft, a round of 3 mm at one corner, 0.015 mm of
noise): every size read off the scan and pressed, previewed, cancelled, kept, undone,
opened again from the History and changed; the part updated, and opened again after.
Again on a real scan, a folded sheet bracket: both its bends rounded between faces
at the R2.627 read, the sheet shelled to the 1.3 mm read, its end plate made as a
thin wall, 1.6 mm at its foot and leaning 0.85° as the scan's; and on a tray with
a hole in the scan of its floor.

## Worth knowing

- **Shell, Delete a face**: OK pressed while faces were still being picked used
  to lose the faces. It now takes them.
- **Smooth brush**: a dent goes best with *Bumps up to* about as wide as the dent
  and *Keep sharp edges* ticked. Far wider, points of it are left as on a sharp
  edge, and the box says how many. Unticked, the faces near it are pulled out of
  shape, more with each stroke. Brush well past the dent, as each stroke fades out
  to its edge.
- **Remove islands**: a piece is measured corner to corner of the box round it.
- **A large scan**: a stroke on 3.4 million triangles takes about half a minute,
  and an even remesh was stopped after ten: the box says so beforehand, and *Stop*
  then starts the engine afresh, with what was done before it kept. Reduce it first.
- **Fit the sketch again**: takes a sketch on a plane square to X, Y or Z; what was
  drawn or sized in it by hand goes, and the box says how much.
- **Fit a feature again**: the engine knows by itself only the numbers fitted
  since the part was opened. The box now names the number for a round, a
  chamfer, a draft and an extrusion.
- **Screw hole**: a hole that has a head goes together of two of the engine's
  features, folded under one name. A hole read off the scan begins where the
  scan has it; where the part has no flat face there, or a hole already, the box
  leaves that one out and says so. A tapped hole is not told from a plain one
  on a scan: choose Tapped for it.
- **Thin wall**: it follows its line when that is changed. The pieces that carry its
  ends on to the part are drawn in the same sketch, held to the line. The part made
  longer or shorter later does not redraw them: the History then says *ends free*
  beside the wall, and opened, its box has *Carry the ends on anew*. So does any
  other change of the wall in its box, by itself. The end of a curve is not carried
  on: draw a straight line on from it. A wall whose lean is all to one side is told
  as such, and *Lean it* pulls it that way. A wall made before 25 December stands on an
  outline of its own, folded under one name: it opens and changes as an extrusion,
  and does not follow its line.
- **Rib**: the ends of the line have to run into the part, or be drawn down to it: a
  line that ends in the air above it is refused. *Pattern of features* does not take
  a rib: a thin wall it does.
- **Round, between faces**: opened again, its radius is read on the part as it was
  before the round, for the edges it stood on are gone.
- **Variants**: the files lie in the part's folder under `variants/` until they
  are made again, and are saved from the box; they are not among the part's own
  results. A variant built before the part was changed is of the part as it was.
- **Patch network by numbers**: on a scan with no open edge the engine's "all
  regions" can leave out the only one, so the box asks for a point in each.
- **Automatic surface** (*Patch network* until 25 December): quick on the pebble, minutes
  on a part. It says how long before it starts, counts as it runs, and gives up after nine
  minutes with nothing changed. Take fewer patches, or make a large scan smaller first.
- **Fit a surface**: an edge is held to a face of a body that is there; model the wall first.
- **Fit a cylinder** on a threaded post needs a least and a greatest radius
  (under More).
